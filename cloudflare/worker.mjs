const ORIGIN = "https://iacfersan-hue.github.io";
const MAX_AGE = 45 * 60;
const FILE_ID = /^[A-Za-z0-9_-]{1,200}$/;
const enc = new TextEncoder();
const dec = new TextDecoder();
const mime = {m4b:"audio/mp4",m4a:"audio/mp4",mp3:"audio/mpeg",wav:"audio/wav",aac:"audio/aac",ogg:"audio/ogg"};
function headers(extra={}) {
  return new Headers({
    "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Methods":"GET, HEAD, POST, OPTIONS",
    "Access-Control-Allow-Headers":"Authorization, Content-Type, Range",
    "Access-Control-Expose-Headers":"Content-Length, Content-Range, Accept-Ranges",
    "Cache-Control":"private, no-store, max-age=0",
    "Referrer-Policy":"no-referrer",
    "X-Content-Type-Options":"nosniff",
    ...extra
  });
}
function json(value,status=200) { return new Response(JSON.stringify(value),{status,headers:headers({"Content-Type":"application/json; charset=utf-8"})}); }
function b64(bytes){ return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); }
function unb64(value){return Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));}
async function key(env){
  const secret=env.STREAM_SECRET;
  if(typeof secret!=="string"||!/^[a-fA-F0-9]{64}$/.test(secret)) throw Error("secret");
  const raw=Uint8Array.from(secret.match(/../g),v=>parseInt(v,16));
  return crypto.subtle.importKey("raw",raw,"AES-GCM",false,["encrypt","decrypt"]);
}
async function seal(value,k){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv},k,enc.encode(JSON.stringify(value))));
  return b64(new Uint8Array([...iv,...data]));
}
async function open(ticket,k){
  if(!/^[A-Za-z0-9_-]{50,10000}$/.test(ticket))throw Error("ticket");
  const raw=unb64(ticket);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:raw.slice(0,12)},k,raw.slice(12))));
}
const drive = id => "https://www.googleapis.com/drive/v3/files/"+encodeURIComponent(id);
const upstream = (url, token, range) => fetch(url,{
  headers:{Authorization:"Bearer "+token,"Accept-Encoding":"identity",...(range?{Range:range}:{})},
  redirect:"manual",cache:"no-store"
});
async function issue(req,env){
  const auth=req.headers.get("Authorization")||"";
  if(!/^Bearer [A-Za-z0-9_~.+/=-]{10,4096}$/.test(auth))return json({error:"Autorización requerida"},401);
  const k=await key(env);
  const reader=req.body?.getReader();
  if(!reader)return json({error:"Solicitud vacía"},400);
  let length=0, chunks=[];
  while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;
    if(length>1024){await reader.cancel();return json({error:"Solicitud demasiado grande"},413);}
    chunks.push(value);
  }
  let body;try{body=JSON.parse(await new Blob(chunks).text());}catch{return json({error:"Solicitud inválida"},400);}
  if(typeof body?.id!=="string"||!FILE_ID.test(body.id))return json({error:"Archivo inválido"},400);
  const token=auth.slice(7);
  const meta=await upstream(drive(body.id)+"?fields=id,name,mimeType,size,trashed,capabilities(canDownload)",token);
  if(!meta.ok)return json({error:"Google Drive: no se pudo abrir el archivo"},meta.status===401?401:403);
  const f=await meta.json();
  const ext=f.name?.split(".").pop().toLowerCase();
  const type=mime[ext], size=Number(f.size);
  if(f.id!==body.id||f.trashed||f.capabilities?.canDownload===false||!type||!Number.isSafeInteger(size)||size<=0)
    return json({error:"Archivo de audio no compatible"},415);
  const expires=Date.now()+MAX_AGE*1000;
  // El token de Google nunca aparece en claro en URL, almacenamiento o logs.
  // El ticket cifrado solo permite leer el archivo seleccionado y caduca.
  const ticket=await seal({id:f.id,token,type,size,expires},k);
  return json({url:new URL("/media/"+ticket,req.url).href,expires});
}
async function media(req,env,ticket){
  let s;try{s=await open(ticket,await key(env));}catch{return json({error:"Sesión de audio inválida"},401);}
  if(!FILE_ID.test(s.id)||s.expires<=Date.now()||!Object.values(mime).includes(s.type)||!Number.isSafeInteger(s.size)||s.size<=0)
    return json({error:"Sesión de audio caducada"},401);
  const range=req.headers.get("Range");
  if(range&&!/^bytes=(?:\d+-\d*|-\d+)$/.test(range))return new Response(null,{status:416,headers:headers({"Content-Range":"bytes */"+s.size})});
  if(req.method==="HEAD")return new Response(null,{headers:headers({"Content-Type":s.type,"Content-Length":String(s.size),"Accept-Ranges":"bytes"})});
  const response=await upstream(drive(s.id)+"?alt=media",s.token,range);
  if(response.status===416){await response.body?.cancel();return new Response(null,{status:416,headers:headers({"Content-Range":"bytes */"+s.size})});}
  if(!response.ok||!response.body||(range&&response.status!==206)){
    await response.body?.cancel();
    return json({error:"Google Drive no entregó el tramo de audio"},response.status===401?401:502);
  }
  const h=headers({"Content-Type":s.type,"Accept-Ranges":"bytes","Content-Disposition":"inline"});
  const cr=response.headers.get("Content-Range"),cl=response.headers.get("Content-Length");
  if(response.status===206){
    const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(cr||"");
    const start=m?Number(m[1]):-1,end=m?Number(m[2]):-1,total=m?Number(m[3]):-1;
    if(!m||total!==s.size||start<0||end<start||end>=total||(cl&&Number(cl)!==end-start+1)){
      await response.body.cancel();return json({error:"Tramo de audio inválido"},502);
    }
    h.set("Content-Range",cr);h.set("Content-Length",String(end-start+1));
  } else h.set("Content-Length",String(s.size));
  return new Response(response.body,{status:response.status,headers:h});
}
export default {async fetch(req,env){
  const origin=req.headers.get("Origin"),path=new URL(req.url).pathname;
  if(origin&&origin!==ORIGIN)return json({error:"Origen no autorizado"},403);
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers()});
  try{
    if(path==="/health"&&req.method==="GET"){await key(env);return json({service:"pdf-narrator-stream",version:1,ready:true});}
    if(path==="/ticket"&&req.method==="POST"){if(origin!==ORIGIN)return json({error:"Origen no autorizado"},403);return await issue(req,env);}
    if(path.startsWith("/media/")&&["GET","HEAD"].includes(req.method))return await media(req,env,path.slice(7));
    return json({error:"Ruta no disponible"},404);
  }catch{return json({error:"Servicio de streaming no disponible"},503);}
}};
