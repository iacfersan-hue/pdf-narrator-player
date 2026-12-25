"use strict";
const $=id=>document.getElementById(id);
const audio=$("audio"), scope="https://www.googleapis.com/auth/drive.readonly";
const clientDefault="656144632332-ok4qoi7qcanhnag5pfd5vcgjcrnl6gc7.apps.googleusercontent.com";
const S={worker:null,token:null,expires:0,files:[],current:null,serial:0,ready:false,pending:null,remote:{},lastSave:0};
const supported=/\.(m4b|m4a|mp3|wav|aac|ogg)$/i;
const storage={get(k){try{return localStorage.getItem(k);}catch{return null;}},set(k,v){try{localStorage.setItem(k,v);}catch{}}};
$("worker").value="https://shiny-flower-fefe.iacfersan.workers.dev";
$("client").value=storage.get("pdfNarratorWebClientId")||clientDefault;
const status=t=>{$("error").textContent=t;};
const playerStatus=t=>{$("playStatus").textContent=t;};
const fmt=s=>{s=Math.max(0,Math.floor(Number(s)||0));return [Math.floor(s/3600),String(Math.floor(s/60)%60).padStart(2,"0"),String(s%60).padStart(2,"0")].join(":");};
function workerURL(){const u=new URL($("worker").value.trim());if(u.protocol!=="https:"||u.hostname!=="shiny-flower-fefe.iacfersan.workers.dev"||u.port||u.username||u.password||u.search||u.hash||u.pathname!=="/")throw Error("Introduce la URL HTTPS del Worker shiny-flower-fefe.iacfersan.workers.dev.");return u.origin;}
async function check(){
 S.worker=null;$("connect").disabled=true;
 try{
  const w=workerURL();const r=await fetch(w+"/health",{cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(10000)});
  const v=await r.json();if(!r.ok||v.service!=="pdf-narrator-stream"||v.version!==1||!v.ready)throw Error("Servidor no preparado.");
  if(workerURL()!==w)return;
  S.worker=w;storage.set("narratorStreamWorker",w);$("serverStatus").textContent="Servidor de streaming disponible.";$("connect").disabled=!!S.token;
 }catch(e){$("serverStatus").textContent="No se pudo conectar. Verifica la activación del Worker y STREAM_SECRET.";}
}
$("check").onclick=check;
$("worker").oninput=()=>{closeAudio();S.token=null;S.worker=null;$("connect").disabled=true;$("disconnect").disabled=true;$("library").hidden=true;$("serverStatus").textContent="Pulsa Comprobar para activar esta dirección.";};
async function drive(path){
 if(!S.token||Date.now()>=S.expires)throw Error("La sesión de Google ha caducado. Vuelve a conectar.");
 const r=await fetch("https://www.googleapis.com/drive/v3/"+path,{headers:{Authorization:"Bearer "+S.token},cache:"no-store",redirect:"error"});
 if(!r.ok)throw Error("Google Drive: "+r.status+". Comprueba la sesión y los permisos.");
 return r.json();
}
async function query(q){
 const items=[];let pageToken;
 do{
 const p=new URLSearchParams({q:"trashed = false and ("+q+")",fields:"nextPageToken,files(id,name,mimeType,size,md5Checksum)",pageSize:"1000"});
 if(pageToken)p.set("pageToken",pageToken);
 const v=await drive("files?"+p);items.push(...(v.files||[]));pageToken=v.nextPageToken;
 }while(pageToken);
 return items;
}
const isFolder=f=>f.mimeType==="application/vnd.google-apps.folder";
const inside=id=>"'"+id+"' in parents";
function title(f){return f.name==="7.m4b"?"Doce pilares":f.name.replace(supported,"").replace(/\s*\(z-lib\.org\)/gi,"").trim();}
function rec(f){let l;try{l=JSON.parse(storage.get("narratorStreamPosition:"+f.id)||"null");}catch{}const r=S.remote[f.id];return l&&(String(l.updated_at)>String(r?.updated_at||""))?l:r||{};}
async function loadLibrary(){
 try{
 status("Consultando tu biblioteca privada…");
 const roots=await query("'root' in parents and name = 'PDF Narrator' and mimeType = 'application/vnd.google-apps.folder'");
 if(roots.length!==1)throw Error("No se encontró una única carpeta PDF Narrator en Mi unidad.");
 const libs=await query(inside(roots[0].id)+" and name = 'Biblioteca' and mimeType = 'application/vnd.google-apps.folder'");
 if(libs.length!==1)throw Error("No se encontró una única carpeta Biblioteca.");
 const seen=new Set(), files=[];
 async function walk(id,depth,priority){
 if(depth>8||seen.has(id))return;seen.add(id);
 for(const x of await query(inside(id))){
 if(isFolder(x)){if(depth===0||x.name==="export"||depth>=2||priority===1)await walk(x.id,depth+1,depth===0&&x.name==="external-audio"?1:priority);}
 else if(depth>=2&&supported.test(x.name))files.push({...x,priority});
 }
 }
 await walk(libs[0].id,0,2);
 const unique=new Map();for(const f of files){const k=f.md5Checksum&&f.size?f.md5Checksum+":"+f.size:f.id;if(!unique.has(k)||unique.get(k).priority<f.priority)unique.set(k,f);}
 S.files=[...unique.values()];
 S.remote={};
 try{const p=await query("'root' in parents and name = 'pdf-narrator-player-progress.json'");if(p.length===1&&Number(p[0].size)<2e6){const v=await drive("files/"+encodeURIComponent(p[0].id)+"?alt=media");S.remote=v.items||{};}}catch{}
 render();$("library").hidden=false;status("Biblioteca conectada. "+S.files.length+" audiolibros.");
 }catch(e){status(e.message);}
}
function render(){
 const list=$("books");list.replaceChildren();
 const q=$("search").value.toLocaleLowerCase("es");
 for(const f of S.files.filter(x=>title(x).toLocaleLowerCase("es").includes(q)).sort((a,b)=>title(a).localeCompare(title(b),"es"))){
 const item=document.createElement("article");item.className="book";
 const info=document.createElement("div");info.className="grow";const h=document.createElement("h3");h.textContent=title(f);const p=document.createElement("div");p.className="muted";const pos=rec(f).seconds;p.textContent=pos>0?"Continuar en "+fmt(pos):"Sin comenzar";info.append(h,p);
 const btn=document.createElement("button");btn.className="primary";btn.textContent=pos>0?"Continuar":"Escuchar";btn.onclick=()=>select(f);item.append(info,btn);list.append(item);
 }
 if(!list.children.length){const p=document.createElement("p");p.textContent="No hay audiolibros que mostrar.";list.append(p);}
}
function save(){
 if(!S.current||!S.ready||audio.error||!Number.isFinite(audio.currentTime))return;
 storage.set("narratorStreamPosition:"+S.current.id,JSON.stringify({seconds:audio.currentTime,duration:Number.isFinite(audio.duration)?audio.duration:0,updated_at:new Date().toISOString()}));S.lastSave=Date.now();
}
function closeAudio(){
 save();S.serial++;S.ready=false;S.current=null;S.pending=null;audio.pause();audio.removeAttribute("src");audio.load();$("player").hidden=true;
}
function connect(){
 const w=S.worker; if(!w)return;
 const client=$("client").value.trim();if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(client)){status("ID OAuth incorrecto.");return;}
 if(!window.google?.accounts?.oauth2){status("No se ha cargado Google. Recarga la página.");return;}
 google.accounts.oauth2.initTokenClient({client_id:client,scope,include_granted_scopes:false,callback:async r=>{
  if(r.error){status("Google: "+r.error);return;}
  if(w!==S.worker||!google.accounts.oauth2.hasGrantedAllScopes(r,scope)){status("Autoriza el permiso de lectura y comprueba el Worker.");return;}
  S.token=r.access_token;S.expires=Date.now()+Math.max(0,Number(r.expires_in||0)-30)*1000;
  $("connect").disabled=true;$("disconnect").disabled=false;
  await loadLibrary();
  if(S.pending){const p=S.pending;S.pending=null;select(p);}
 }}).requestAccessToken({prompt:""});
}
$("connect").onclick=connect;
$("disconnect").onclick=()=>{closeAudio();S.token=null;S.expires=0;S.files=[];S.remote={};$("library").hidden=true;$("connect").disabled=!S.worker;$("disconnect").disabled=true;status("Sesión finalizada.");};
$("refresh").onclick=loadLibrary;$("search").oninput=render;
async function select(f){
 if(!S.worker||!S.token||Date.now()>=S.expires){S.pending=f;$("connect").disabled=!S.worker;status("Conecta de nuevo con Google para continuar.");return;}
 closeAudio();const n=S.serial;S.current=f;
 $("player").hidden=false;$("nowTitle").textContent=title(f);$("player").scrollIntoView({behavior:"smooth"});playerStatus("Abriendo transmisión…");$("play").disabled=true;
 try{
 const r=await fetch(S.worker+"/ticket",{method:"POST",headers:{Authorization:"Bearer "+S.token,"Content-Type":"application/json"},body:JSON.stringify({id:f.id}),cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(15000)});
 const v=await r.json();if(!r.ok){if(r.status===401){S.token=null;$("connect").disabled=false;}throw Error(v.error||"No se pudo abrir la transmisión.");}
 if(n!==S.serial)return;
 const u=new URL(v.url);if(u.origin!==S.worker||!/^\/media\/[A-Za-z0-9_-]+$/.test(u.pathname)||u.search||u.hash)throw Error("Respuesta de servidor inválida.");
 const pos=Number(rec(f).seconds)||0;
 audio.onloadedmetadata=()=>{if(n!==S.serial)return;if(pos>0&&pos<audio.duration-2)audio.currentTime=pos;S.ready=true;playerStatus("Listo para escuchar por streaming.");};
 audio.src=u.href;audio.playbackRate=Number($("speed").value);audio.load();$("play").disabled=false;
 try{await audio.play();}catch{if(n===S.serial&&!audio.error)playerStatus("Pulsa Reproducir para comenzar.");}
 }catch(e){if(n===S.serial){playerStatus(e.message);$("play").disabled=false;}}
}
$("play").onclick=()=>{if(audio.paused){if(!audio.getAttribute("src")||audio.error){if(S.current)select(S.current);}else audio.play().catch(()=>playerStatus("Pulsa de nuevo Reproducir o reconecta Google."));}else audio.pause();};
$("stop").onclick=()=>{closeAudio();render();};
$("back").onclick=()=>{if(S.ready)audio.currentTime=Math.max(0,audio.currentTime-30);};
$("forward").onclick=()=>{if(S.ready&&Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+30);};
$("speed").onchange=()=>{audio.playbackRate=Number($("speed").value);};
audio.onplaying=()=>{S.ready=true;playerStatus("Reproduciendo por streaming.");$("play").textContent="Pausar";};
audio.onpause=()=>{save();$("play").textContent="Reproducir";};
audio.onwaiting=()=>{if(S.current)playerStatus("Cargando el siguiente tramo…");};
audio.onerror=()=>{if(!S.current)return;S.ready=false;$("play").textContent="Reintentar";$("connect").disabled=!S.worker;playerStatus("Se interrumpió la transmisión. Pulsa Reintentar; si caducó la sesión, conecta Google de nuevo.");};
audio.ontimeupdate=()=>{$("time").textContent=fmt(audio.currentTime)+" / "+fmt(audio.duration);if(!audio.paused&&Date.now()-S.lastSave>10000)save();};
audio.onended=()=>{save();render();playerStatus("Audiolibro terminado.");};
document.addEventListener("visibilitychange",()=>{if(document.hidden)save();});
if($("worker").value)check();
