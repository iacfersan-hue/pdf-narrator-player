/* PDF Narrator Cloud — private Google Drive library; audio streamed through the owner's Worker. */
"use strict";
const S={token:null,tokenClient:null,files:[],book:null,progressId:null,progressLoaded:false,progressPending:false,progressRevision:0,lastSave:0,coverUrls:[],writeQueue:Promise.resolve(),switching:false,account:null,accountEpoch:0,streamToken:null,streamExpiry:0,streamPending:null,streamTicketExpires:0,streamSerial:0,streamLoading:false,mediaReady:false,playbackFailed:false,lastGood:null,lastCheckpoint:null,resumeTarget:null};
const $=id=>document.getElementById(id);
const SCOPE="https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly";
const STREAM_ORIGIN="https://shiny-flower-fefe.iacfersan.workers.dev";
const STREAM_SCOPE="https://www.googleapis.com/auth/drive.readonly";
const MIME_AUDIO=/^audio\//;
const AUDIO_EXT=/\.(m4b|mp3|m4a|wav|ogg|aac)$/i;
const PROGRESS_NAME="pdf-narrator-player-progress.json";
const fmt=s=>{s=Math.max(0,Math.floor(Number(s)||0));return Math.floor(s/3600)?[Math.floor(s/3600),String(Math.floor(s/60)%60).padStart(2,"0"),String(s%60).padStart(2,"0")].join(":"):[Math.floor(s/60),String(s%60).padStart(2,"0")].join(":");};
const status=t=>{$("status").textContent=t;};
const escapeHTML=t=>String(t||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function authorized(){if(!S.token)throw new Error("Conecta tu cuenta de Google.");}
async function request(path,opts={}){
 authorized();
 const token=S.token;const res=await fetch("https://www.googleapis.com"+path,{cache:"no-store",...opts,headers:{Authorization:"Bearer "+token,...(opts.headers||{})}});
 if(!res.ok){let detail=await res.text();if(res.status===401&&S.token===token){try{sessionStorage.removeItem("narratorSession71");}catch{}S.token=null;S.streamToken=null;S.streamExpiry=0;$("connect").disabled=false;$("disconnect").disabled=true;}throw new Error("Google Drive HTTP "+res.status+": "+detail.slice(0,250));}
 return res;
}
async function api(path,opts={}){return(await request(path,opts)).json();}
async function getBlob(id){
 // Only auxiliary assets may be fetched as complete blobs. All audiobook playback uses Range streaming.
 if(S.files.some(f=>f.id===id&&(f.libraryAudio||AUDIO_EXT.test(f.name||"")||MIME_AUDIO.test(f.mimeType||""))))throw Error("El audio solo se reproduce por streaming.");
 return(await request("/drive/v3/files/"+encodeURIComponent(id)+"?alt=media")).blob();
}
async function queryDrive(query){
 let files=[],pageToken;
 do{
 const q=new URLSearchParams({q:"trashed = false and ("+query+")",fields:"nextPageToken,files(id,name,mimeType,description,size,parents,appProperties,md5Checksum,isAppAuthorized)",pageSize:"1000"});
 if(pageToken)q.set("pageToken",pageToken);
 const v=await api("/drive/v3/files?"+q);files.push(...(v.files||[]));pageToken=v.nextPageToken;
 }while(pageToken);
 return files;
}
async function listFiles(){
 const folder="mimeType = 'application/vnd.google-apps.folder'";
 const children=id=>"'"+id+"' in parents";
 const roots=await queryDrive("'root' in parents and name = 'PDF Narrator' and "+folder);
 if(roots.length!==1)throw Error("No se encontró una única carpeta PDF Narrator en Mi unidad.");
 const libs=await queryDrive(children(roots[0].id)+" and name = 'Biblioteca' and "+folder);
 if(libs.length!==1)throw Error("No se encontró una única carpeta Biblioteca.");
 const lib=libs[0], files=[], seen=new Set();
 async function walk(id,depth,external=false){
 if(depth>8||seen.has(id))return;seen.add(id);
 const rows=await queryDrive(children(id));
 for(const row of rows){
 if(row.mimeType==="application/vnd.google-apps.folder"){
 if(depth===0||row.name==="export"||id===externalId||depth>=2)await walk(row.id,depth+1,external||row.id===externalId);
 }else if(AUDIO_EXT.test(row.name)&&(depth>=2))files.push({...row,libraryAudio:true,priority:external?1:2});
 }
 }
 const top=await queryDrive(children(lib.id)+" and "+folder);
 const externalId=top.find(x=>x.name==="external-audio")?.id;
 await walk(lib.id,0);
 const keys=new Set(files.map(cloudKey));
 const legacy=await queryDrive("'root' in parents and (mimeType contains 'audio/' or name contains '.m4b' or name contains '.mp3')");
 for(const row of legacy)if(keys.has(cloudKey(row))&&!files.some(x=>x.id===row.id))files.push({...row,priority:0,libraryAudio:false});
 const ids=new Set(files.map(x=>x.id));
 const assets=await queryDrive("'root' in parents and (name = '"+PROGRESS_NAME+"' or name contains 'narrator-cover-' or name contains 'narrator-text-')");
 for(const a of assets)if(a.name===PROGRESS_NAME||[...ids].some(id=>a.name==="narrator-cover-"+id||a.name==="narrator-text-"+id+".txt"))files.push(a);
 return files;
}
function cleanupUrls(){for(const u of S.coverUrls)URL.revokeObjectURL(u);S.coverUrls=[];}
function streamStatus(t){if($("streamState"))$("streamState").textContent=t;}
function closeStream(){
 window.Narrator10?.onClose();
 const a=$("audio");S.streamSerial++;S.streamLoading=false;S.mediaReady=false;S.lastGood=null;S.lastCheckpoint=null;S.resumeTarget=null;S.playbackFailed=false;S.streamTicketExpires=0;S.book=null;
 a.pause();a.onloadedmetadata=null;a.onseeked=null;a.removeAttribute("src");a.load();$("playPanel").classList.add("hidden");if($("miniPlayer"))$("miniPlayer").hidden=true;
 if("mediaSession" in navigator){try{navigator.mediaSession.metadata=null;}catch{}}
}
function resetStreamAccount(){window.Narrator10?.onLogout();S.accountEpoch++;S.account=null;S.streamToken=null;S.streamExpiry=0;S.streamPending=null;S.progressLoaded=false;S.progressPending=false;S.lastSave=0;closeStream();S.files=[];S.progress={version:1,items:{}};S.progressId=null;$("libraryPanel").classList.add("hidden");}
async function driveAccount(token){
 const res=await fetch("https://www.googleapis.com/drive/v3/about?fields=user(permissionId,emailAddress)",{headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!res.ok){if(res.status===401&&S.token===token){S.token=null;S.streamToken=null;S.streamExpiry=0;try{sessionStorage.removeItem("narratorSession71");}catch{}$("connect").disabled=false;$("disconnect").disabled=true;}throw Error("No se pudo verificar la cuenta de Google. Vuelve a conectar.");}
 const user=(await res.json()).user;
 if(!user?.permissionId)throw Error("No se pudo identificar tu cuenta de Drive.");
 return user;
}
function getStreamToken(){
 if(!S.token||!S.account) return Promise.reject(Error("Conecta o actualiza tu biblioteca de Google antes de escuchar."));
 if(S.streamToken&&S.streamExpiry>Date.now()+30000)return Promise.resolve(S.streamToken);
 if(S.streamPending)return S.streamPending;
 if(!window.google?.accounts?.oauth2)return Promise.reject(Error("No se pudo cargar Google. Recarga la página."));
 const account=S.account,epoch=S.accountEpoch,clientId=$("clientId").value.trim();
 streamStatus("Autorizando lectura para streaming…");
 status("Google puede pedir una autorización de solo lectura para escuchar en streaming.");
 const p=new Promise((resolve,reject)=>{
  try{
   const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:STREAM_SCOPE,include_granted_scopes:false,...(account.emailAddress?{login_hint:account.emailAddress}:{}),
   error_callback:()=>reject(Error("No se completó el inicio de sesión de streaming. Pulsa Escuchar para reintentar.")),
   callback:async r=>{
    try{
     if(r.error)throw Error("Google no autorizó el streaming. Reintenta.");
     const scopes=String(r.scope||"").trim().split(/\s+/).filter(Boolean);
     if(scopes.length!==1||scopes[0]!==STREAM_SCOPE||!r.access_token)throw Error("El servidor solo admite una autorización de lectura. Vuelve a conectar.");
     const u=await driveAccount(r.access_token);
     if(epoch!==S.accountEpoch||!S.token||S.account?.permissionId!==account.permissionId)throw Error("La sesión ha cambiado. Selecciona de nuevo el libro.");
     if(u.permissionId!==account.permissionId)throw Error("Selecciona la misma cuenta de Google que contiene tu biblioteca.");
     S.streamToken=r.access_token;S.streamExpiry=Date.now()+Math.max(0,Number(r.expires_in||0)-30)*1000;resolve(S.streamToken);
    }catch(e){reject(e);}
   }});
   client.requestAccessToken({prompt:""});
  }catch(e){reject(e);}
 });
 S.streamPending=p;
 p.then(()=>{if(S.streamPending===p)S.streamPending=null;},()=>{if(S.streamPending===p)S.streamPending=null;});
 return p;
}
async function requestStream(file,token){
 const res=await fetch(STREAM_ORIGIN+"/ticket",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({id:file.id}),cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!res.ok){
  if(res.status===401&&S.streamToken===token){S.streamToken=null;S.streamExpiry=0;}
  throw Error(res.status===401?"Tu permiso de streaming ha caducado. Pulsa Escuchar o Reproducir para reconectar.":"No se pudo abrir la transmisión (HTTP "+res.status+"). Reintenta.");
 }
 const ticket=await res.json(),u=new URL(ticket.url);
 if(u.origin!==STREAM_ORIGIN||!/^\/media\/[A-Za-z0-9_-]+$/.test(u.pathname)||u.search||u.hash||!Number.isFinite(ticket.expires)||ticket.expires<=Date.now())throw Error("Respuesta de streaming inválida.");
 return {url:u.href,expires:ticket.expires};
}
function localProgress(file){try{return JSON.parse(localStorage.getItem("narratorStreamPosition:"+file.id)||"null");}catch{return null;}}
function validProgress(rec){return rec&&Number.isFinite(rec.seconds)&&rec.seconds>=0&&typeof rec.updated_at==="string";}
function mergeLocalProgress(){
 if(!S.progress?.items)return;
 for(const f of S.files.filter(x=>x.libraryAudio)){
  const rec=localProgress(f);if(validProgress(rec)&&(!S.progress.items[f.id]||rec.updated_at>String(S.progress.items[f.id].updated_at||""))){S.progress.items[f.id]=rec;S.progressPending=true;S.progressRevision++;}
 }
}
function checkpoint(){
 const a=$("audio");if(!S.book||!S.mediaReady||S.switching||a.error||!Number.isFinite(a.currentTime))return;
 S.lastGood={seconds:a.currentTime,duration:Number.isFinite(a.duration)?a.duration:0};
}
function connect(){
 const id=$("clientId").value.trim();
 if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(id)){status("Introduce el ID OAuth de tipo Aplicación web.");return;}
 localStorage.setItem("pdfNarratorWebClientId",id);
 if(!window.google?.accounts?.oauth2){status("No se pudo cargar Google Identity Services. Comprueba la conexión o el bloqueador de contenido.");return;}
 S.tokenClient=google.accounts.oauth2.initTokenClient({client_id:id,scope:SCOPE,callback:async response=>{
  if(response.error){status("Google OAuth: "+response.error);return;} if(!google.accounts.oauth2.hasGrantedAllScopes(response,...SCOPE.split(" "))){status("Autoriza ambos permisos para continuar.");return;}
  if(S.book)saveProgress().catch(()=>{});resetStreamAccount();S.token=response.access_token;
  try{sessionStorage.setItem("narratorSession71",JSON.stringify({token:S.token,expires:Date.now()+Math.max(0,Number(response.expires_in||0)-60)*1000,client:id}));}catch{}
  $("connect").disabled=true;$("disconnect").disabled=false;
  await reload();
 }});
 S.tokenClient.requestAccessToken({prompt:""});
}
async function reload(){
 try{status("Consultando Google Drive…");const token=S.token;const account=await driveAccount(token);if(S.token!==token)return;S.account=account;S.files=await listFiles();if(S.token!==token)return;await loadProgress();mergeLocalProgress();if(S.progressPending&&S.progressLoaded)syncProgress().catch(()=>{});window.Narrator10?.onLibrary();await renderBooks();$("libraryPanel").classList.remove("hidden");if($("accountDetails"))$("accountDetails").open=false;status("Conectado. Archivos visibles: "+S.files.length+" · Streaming privado disponible.");}
 catch(e){status(String(e.message||e));}
}
async function loadProgress(){
 S.progressLoaded=false;S.progressPending=false;
 let file=S.files.find(f=>f.name===PROGRESS_NAME);
 if(!file){S.progressId=null;S.progress={version:1,items:{}};S.progressLoaded=true;return;}
 try{const b=await getBlob(file.id);const v=JSON.parse(await b.text());if(!v||typeof v.items!=="object"||!v.items)throw Error("Progreso no válido.");S.progress=v;S.progressId=file.id;S.progressLoaded=true;}catch(e){S.progress={version:1,items:{}};S.progressId=file.id;status("No se pudo leer el progreso: "+e.message);}
}
function saveProgress(){
 if(!S.book||S.switching||!S.lastGood||!S.progress?.items)return Promise.resolve(false);
 checkpoint();
 const book=S.book,state=S.progress,good=S.lastGood;
 const pos=good.seconds;
 if(!Number.isFinite(pos))return Promise.resolve(false);
 const changed=!S.lastCheckpoint||S.lastCheckpoint.id!==book.id||Math.abs(S.lastCheckpoint.seconds-pos)>0.05;
 if(changed){
  const rec={seconds:pos,updated_at:new Date().toISOString(),duration:good.duration,title:book.name};
  S.lastCheckpoint={id:book.id,seconds:pos};state.items[book.id]=rec;S.progressPending=true;S.progressRevision++;
  try{localStorage.setItem("narratorStreamPosition:"+book.id,JSON.stringify(rec));}catch{}
 }
 return syncProgress();
}
function syncProgress(){
 if(!S.token||!S.account||!S.progressLoaded)return Promise.resolve(false);
 if(!S.progressPending)return S.writeQueue.then(()=>true);
 const epoch=S.accountEpoch,state=S.progress;
 S.writeQueue=S.writeQueue.catch(()=>{}).then(async()=>{
  if(epoch!==S.accountEpoch||!S.token||S.progress!==state||!S.progressLoaded)return false;
  if(!S.progressPending)return true;
  const token=S.token;
  if(S.progressId){
   const b=await getBlob(S.progressId),remote=JSON.parse(await b.text());
   if(epoch!==S.accountEpoch||S.token!==token)return false;
   if(remote&&remote.items)for(const [id,entry] of Object.entries(remote.items)){
    const local=state.items[id];if(!local||String(entry.updated_at||"")>String(local.updated_at||""))state.items[id]=entry;
   }
  }
  if(epoch!==S.accountEpoch||S.token!==token)return false;
  const revision=S.progressRevision;const content=new Blob([JSON.stringify(state,null,2)],{type:"application/json"});
  if(S.progressId)await api("/upload/drive/v3/files/"+encodeURIComponent(S.progressId)+"?uploadType=media",{method:"PATCH",headers:{"Content-Type":"application/json"},body:content});
  else{
   const form=new FormData();
   form.append("metadata",new Blob([JSON.stringify({name:PROGRESS_NAME,mimeType:"application/json"})],{type:"application/json"}));
   form.append("file",content,PROGRESS_NAME);
   const created=await api("/upload/drive/v3/files?uploadType=multipart&fields=id,name",{method:"POST",body:form});
   if(epoch===S.accountEpoch&&S.token===token)S.progressId=created.id;
  }
  if(epoch===S.accountEpoch&&S.progress===state){S.lastSave=Date.now();if(revision===S.progressRevision)S.progressPending=false;}
  return true;
 });
 return S.writeQueue;
}

async function renderBooks(){
 const target=$("books");target.replaceChildren();
 const audios=cloudUniqueAudio();
 if(!audios.length){target.innerHTML='<p class="muted">Todavía no hay audiolibros accesibles para esta aplicación. En la siguiente fase conectaremos la exportación de Windows.</p>';return;}
 const records=audios.map(f=>S.progress.items[f.id]).filter(Boolean);
 if($("countBooks")){$("countBooks").textContent=audios.length;$("countStarted").textContent=records.filter(p=>p.seconds>0&&!(p.duration>0&&p.seconds>=p.duration-2)).length;$("countFinished").textContent=records.filter(p=>p.duration>0&&p.seconds>=p.duration-2).length;}
 const query=($("searchBooks")?.value||"").toLocaleLowerCase("es");
 audios.sort((a,b)=>$("sortBooks")?.value==="name"?a.name.localeCompare(b.name,"es"):String(S.progress.items[b.id]?.updated_at||"").localeCompare(String(S.progress.items[a.id]?.updated_at||""))||a.name.localeCompare(b.name,"es"));
 const visible=window.Narrator10?window.Narrator10.filterBooks(audios,query):audios.filter(f=>cloudTitle(f).toLocaleLowerCase("es").includes(query));
 if(!visible.length){target.textContent="No hay libros que coincidan con el filtro.";return;}
 for(const f of visible){
  const div=document.createElement("div");div.className="book";
  const progress=S.progress.items[f.id];
  div.innerHTML='<div class="grow"><div class="title">'+escapeHTML(cloudTitle(f))+'</div><div class="muted small">'+(progress?'Continuar en '+fmt(progress.seconds):'Sin comenzar')+'</div></div>';
  const btn=document.createElement("button");btn.textContent=progress?"Continuar":"Escuchar";
  btn.addEventListener("click",()=>playFile(f).catch(e=>status(e.message)));
  const art=document.createElement("div");art.className="book-art";art.textContent=cloudTitle(f);div.prepend(art);loadCloudCover(f,art);
  const pct=progress?.duration>0?Math.max(0,Math.min(100,100*progress.seconds/progress.duration)):0;
  const track=document.createElement("div");track.className="progress-track";const fill=document.createElement("span");fill.style.width=pct+"%";track.append(fill);div.append(track);
  div.appendChild(btn);
  const versions=cloudVersions(f);
  if(versions.length>1){const info=document.createElement("small");info.className="muted";info.textContent="Copias idénticas agrupadas automáticamente";div.append(info);const merge=document.createElement("button");merge.className="cover-edit";merge.textContent="Ver copias";merge.onclick=async()=>{const locations=await Promise.all(versions.map(async x=>x.name+" — "+await describeDriveLocation(x)));alert("Copia principal: "+f.name+"\n\n"+locations.join("\n")+"\n\nNo se ha eliminado ningún archivo.");};div.append(merge);}
  const coverBtn=document.createElement("button");coverBtn.textContent="Cambiar carátula";coverBtn.className="cover-edit";coverBtn.onclick=()=>chooseCloudCover(f);div.append(coverBtn);const searchBtn=document.createElement("button");searchBtn.className="cover-edit";searchBtn.textContent="Buscar portada";searchBtn.onclick=()=>findOnlineCover(f);div.append(searchBtn);const del=document.createElement("button");del.className="cover-edit";del.textContent="Enviar audio a papelera";del.onclick=()=>status("Eliminación física desactivada durante la migración.");const menu=document.createElement("details");menu.className="book-menu";const summary=document.createElement("summary");summary.textContent="⋯";summary.setAttribute("aria-label","Opciones de "+cloudTitle(f));menu.append(summary);for(const item of [...div.querySelectorAll(".cover-edit")])menu.append(item);for(const item of [...div.querySelectorAll("small")])menu.append(item);div.append(menu);window.Narrator10?.decorateBook(f,div);target.appendChild(div);
 }
}
async function playFile(file,requestedPosition=null){
 if(!file)return;
 const n=++S.streamSerial;S.streamLoading=true;streamStatus("Abriendo transmisión…");
 try{
  // Start Google authorization from the user's click, before any asynchronous work.
  const readToken=await getStreamToken();if(n!==S.streamSerial)return;
  status("Abriendo streaming de "+cloudTitle(file)+"…");
  const ticket=await requestStream(file,readToken);if(n!==S.streamSerial)return;
  if(S.book)saveProgress().catch(()=>{});
  S.switching=true;S.mediaReady=false;S.lastGood=null;S.lastCheckpoint=null;S.resumeTarget=null;S.playbackFailed=false;
  const audio=$("audio");audio.pause();audio.onloadedmetadata=null;audio.onseeked=null;audio.removeAttribute("src");audio.load();
  S.book=file;S.streamTicketExpires=ticket.expires;
  $("nowTitle").textContent=cloudTitle(file);
  if($("nowArt")){$("nowArt").textContent=cloudTitle(file);loadCloudCover(file,$("nowArt"));}
  $("nowAuthor").textContent=/schopenhauer/i.test(file.name)?"Arthur Schopenhauer":"";
  $("playPanel").classList.remove("hidden");if($("navPlayer"))showCloudSection("player");
  const saved=requestedPosition===null?Number(S.progress.items[file.id]?.seconds||0):Number(requestedPosition);
  const markReady=()=>{
   if(n!==S.streamSerial||S.book?.id!==file.id)return;
   S.resumeTarget=null;S.mediaReady=true;checkpoint();
   // Loading/resuming metadata alone must not replace a previously saved position.
   if(S.lastGood)S.lastCheckpoint={id:file.id,seconds:S.lastGood.seconds};
   streamStatus("Streaming activo · Sin descarga del audiolibro");
  };
  audio.onloadedmetadata=()=>{
   if(n!==S.streamSerial)return;
   const duration=audio.duration;
   if(saved>0&&(!Number.isFinite(duration)||saved<duration-2||requestedPosition!==null)){
    try{S.resumeTarget=saved;audio.currentTime=saved;if(Math.abs(audio.currentTime-saved)<0.1&&!audio.seeking)markReady();}catch{S.resumeTarget=null;markReady();}
   }else markReady();
   audio.playbackRate=Number($("playSpeed").value);
  };
  audio.onseeked=()=>{if(n!==S.streamSerial)return;if(!S.mediaReady)markReady();else checkpoint();};
  audio.crossOrigin="anonymous";audio.src=ticket.url;audio.load();audio.playbackRate=Number($("playSpeed").value);
  S.switching=false;S.streamLoading=false;
  window.Narrator10?.onBook(file,ticket.url);
  if($("reader"))loadReader(file);
  if("mediaSession" in navigator&&typeof MediaMetadata!=="undefined"){try{navigator.mediaSession.metadata=new MediaMetadata({title:cloudTitle(file),artist:$("nowAuthor").textContent||"PDF Narrator"});}catch{}}
  try{await audio.play();if(n===S.streamSerial)status("Reproduciendo "+cloudTitle(file)+" por streaming.");}
  catch{if(n===S.streamSerial&&!audio.error){status("Audio preparado. Pulsa Reproducir.");streamStatus("Pulsa Reproducir para comenzar.");}}
 }catch(e){if(n===S.streamSerial){S.switching=false;streamStatus("No se pudo abrir el streaming. Reintenta.");status(e.message);}}
 finally{if(n===S.streamSerial)S.streamLoading=false;}
}
function toggleStreamPlayback(){
 const audio=$("audio");if(S.streamLoading)return;
 if(!audio.paused){audio.pause();return;}
 if(S.book&&(audio.error||S.playbackFailed||!audio.getAttribute("src")||Date.now()+1000>=S.streamTicketExpires)){playFile(S.book);return;}
 audio.play().catch(()=>{streamStatus("No se pudo iniciar. Pulsa Reproducir de nuevo.");});
}
function seekStream(delta){
 if(!S.book||S.streamLoading||!S.lastGood)return;
 const a=$("audio"),duration=S.lastGood.duration||a.duration;
 const target=Math.max(0,Math.min(Number.isFinite(duration)&&duration>0?duration:Infinity,S.lastGood.seconds+delta));
 if(a.error||S.playbackFailed||Date.now()+1000>=S.streamTicketExpires){playFile(S.book,target);return;}
 if(S.mediaReady){a.currentTime=target;checkpoint();}
}
function stopStream(){if(S.book)saveProgress().catch(()=>{});closeStream();status("Reproducción detenida. Posición conservada.");renderBooks().catch(()=>{});showCloudSection("library");}

$("clientId").value=localStorage.getItem("pdfNarratorWebClientId")||"656144632332-ok4qoi7qcanhnag5pfd5vcgjcrnl6gc7.apps.googleusercontent.com";
$("connect").addEventListener("click",connect);
$("disconnect").addEventListener("click",()=>{
 if(S.book)saveProgress().catch(()=>{});try{if(S.token)google.accounts.oauth2.revoke(S.token,()=>{});else if(S.streamToken)google.accounts.oauth2.revoke(S.streamToken,()=>{});}catch{}
 try{sessionStorage.removeItem("narratorSession71");}catch{}
 resetStreamAccount();S.token=null;cleanupUrls();$("libraryPanel").classList.add("hidden");$("connect").disabled=false;$("disconnect").disabled=true;status("Sesión finalizada.");
});
async function uploadAudio(file){
 authorized();
 if(!AUDIO_EXT.test(file.name)&&!MIME_AUDIO.test(file.type||""))throw new Error("Formato no compatible: "+file.name);
 // Google Drive multipart upload; files created via the web OAuth client remain visible with drive.file on other devices.
 const meta={name:file.name,mimeType:file.type||"audio/mp4"};
 const form=new FormData();
 form.append("metadata",new Blob([JSON.stringify(meta)],{type:"application/json"}));
 form.append("file",file,file.name);
 await api("/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType",{method:"POST",body:form});
}
$("uploadButton").addEventListener("click",async()=>{
 const files=Array.from($("uploadFiles").files||[]);
 if(!S.token){status("Primero inicia sesión.");return;}
 if(!files.length){status("Selecciona al menos un audiolibro.");return;}
 if(files.some(f=>f.size>50*1024*1024)&&!confirm("Hay archivos superiores a 50 MB. La subida puede utilizar bastante memoria. ¿Continuar?"))return;
 $("uploadButton").disabled=true;
 try{
  for(const [i,file] of files.entries()){status("Subiendo "+(i+1)+"/"+files.length+": "+file.name+" ("+(file.size/1048576).toFixed(1)+" MB)…");await uploadAudio(file);}
  $("uploadFiles").value="";await reload();status("Audiolibros cargados en Google Drive privado.");
 }catch(e){status("Error al subir: "+e.message);}finally{$("uploadButton").disabled=false;}
});
$("refresh").addEventListener("click",reload);
$("bookmark").addEventListener("click",()=>saveProgress().then(ok=>{status(ok?"Posición guardada en Google Drive.":(S.lastGood?"Posición conservada en este navegador. Conecta Google para sincronizar.":"Espera a que se cargue el audio."));renderBooks();}).catch(e=>status("Posición local conservada. "+e.message)));
$("audio").addEventListener("timeupdate",()=>{
 const a=$("audio");$("position").textContent=fmt(a.currentTime)+" / "+fmt(a.duration);if($("remaining"))$("remaining").textContent=Number.isFinite(a.duration)?"Restante: "+fmt((a.duration-a.currentTime)/a.playbackRate):"";
 checkpoint();if(S.book&&!a.paused&&S.mediaReady&&Date.now()-S.lastSave>20000&&a.currentTime>0){S.lastSave=Date.now();saveProgress().catch(e=>status("Posición local conservada. No se pudo sincronizar: "+e.message));}
});
$("audio").addEventListener("pause",()=>{if(S.book&&S.mediaReady&&!S.switching)saveProgress().catch(()=>{});});
$("audio").addEventListener("ended",()=>{if(S.book&&S.mediaReady)saveProgress().then(renderBooks).catch(()=>{});});
$("audio").addEventListener("playing",()=>{if(!S.book||S.switching)return;S.playbackFailed=false;checkpoint();window.Narrator10?.playing();streamStatus("Reproduciendo por streaming · Sin descarga del audiolibro");$("togglePlay").textContent="Pausar";});
$("audio").addEventListener("pause",()=>{$("togglePlay").textContent="Reproducir";});
$("audio").addEventListener("waiting",()=>{if(S.book&&!S.switching)streamStatus("Cargando el siguiente tramo…");});
$("audio").addEventListener("error",()=>{if(!S.book||S.switching||!$("audio").getAttribute("src"))return;saveProgress().catch(()=>{});S.mediaReady=false;S.playbackFailed=true;$("togglePlay").textContent="Reintentar";streamStatus("Transmisión interrumpida. Pulsa Reintentar para continuar desde tu posición.");if(window.Narrator10)window.Narrator10.recoverStream();else if(S.lastGood&&Date.now()>=S.streamTicketExpires&&S.token&&S.streamToken&&S.streamExpiry>Date.now()+30000&&!S.streamLoading){playFile(S.book); }});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden"&&S.book&&S.mediaReady)saveProgress().catch(()=>{});});

function bind(id,event,fn){$(id)?.addEventListener(event,fn);}
bind("searchBooks","input",()=>renderBooks());
bind("sortBooks","change",()=>renderBooks());
bind("continueLast","click",()=>{const f=S.files.filter(f=>AUDIO_EXT.test(f.name)||MIME_AUDIO.test(f.mimeType||"")).filter(f=>S.progress.items[f.id]).sort((a,b)=>String(S.progress.items[b.id].updated_at).localeCompare(String(S.progress.items[a.id].updated_at)))[0];if(f)playFile(f).catch(e=>status(e.message));else status("Todavía no hay una escucha guardada.");});
bind("back30","click",()=>seekStream(-30));
bind("forward30","click",()=>seekStream(30));
bind("togglePlay","click",toggleStreamPlayback);
bind("stopPlay","click",stopStream);
if("mediaSession" in navigator){
 for(const [action,handler] of [["play",()=>{if($("audio").paused)toggleStreamPlayback();}],["pause",()=>$("audio").pause()],["seekbackward",()=>seekStream(-30)],["seekforward",()=>seekStream(30)],["stop",stopStream]]){
  try{navigator.mediaSession.setActionHandler(action,handler);}catch{}
 }
}
bind("playSpeed","change",()=>{$("audio").playbackRate=Number($("playSpeed").value);});
let sleepTimeout;
bind("sleepTimer","change",()=>{clearTimeout(sleepTimeout);const m=Number($("sleepTimer").value);if(m)sleepTimeout=setTimeout(()=>{$("audio").pause();$("sleepTimer").value="0";status("Temporizador finalizado.");},m*60000);});
let readerSize=17;
bind("fontDown","click",()=>{$("reader").style.fontSize=(readerSize=Math.max(12,readerSize-2))+"px";});
bind("fontUp","click",()=>{$("reader").style.fontSize=(readerSize=Math.min(32,readerSize+2))+"px";});
function readerName(file){return "narrator-text-"+file.id+".txt";}
async function loadReader(file){
 const reader=$("reader");reader.textContent="Todavía no hay texto asociado.";window.Narrator10?.onReader(file,"");
 const match=[file,...cloudVersions(file)].map(v=>S.files.find(f=>f.name===readerName(v))).find(Boolean);
 if(match)try{const t=await(await getBlob(match.id)).text();if(S.book?.id===file.id){reader.textContent=t;window.Narrator10?.onReader(file,t);}}catch(e){if(S.book?.id===file.id)reader.textContent="No se pudo cargar el texto.";}
}
bind("attachText","click",async()=>{
 const file=$("textFile").files[0],book=S.book;if(!file||!book||!S.token){status("Selecciona un archivo TXT y un audiolibro.");return;}
 if(file.size>5*1024*1024){status("Selecciona un texto inferior a 5 MB.");return;}
 try{
 const name=readerName(book),existing=S.files.find(f=>f.name===name),blob=new Blob([await file.text()],{type:"text/plain"});
 if(existing){await api("/upload/drive/v3/files/"+encodeURIComponent(existing.id)+"?uploadType=media",{method:"PATCH",headers:{"Content-Type":"text/plain"},body:blob});}
 else{const form=new FormData();form.append("metadata",new Blob([JSON.stringify({name,mimeType:"text/plain"})],{type:"application/json"}));form.append("file",blob,name);await api("/upload/drive/v3/files?uploadType=multipart&fields=id,name",{method:"POST",body:form});}
 S.files=await listFiles();if(S.book?.id===book.id)await loadReader(book);status("Texto guardado en Google Drive.");
 }catch(e){status("Error al guardar texto: "+e.message);}
});

function cloudTitle(f){
 const raw=f.name==="7.m4b"?"Doce pilares":f.name.replace(/\.(m4b|mp3|m4a|wav|ogg|aac)$/i,"").replace(/\s*\(z-lib\.org\)/gi,"").trim();
 return /el arte de tener la raz[oó]n.*schopenhauer/i.test(raw)?"El arte de tener razón":raw;
}
function cloudKey(f){return f.md5Checksum&&f.size?"md5:"+f.md5Checksum.toLowerCase()+":"+f.size:"id:"+f.id;}
function cloudVersions(f){return S.files.filter(x=>(MIME_AUDIO.test(x.mimeType||"")||AUDIO_EXT.test(x.name||""))&&cloudKey(x)===cloudKey(f));}
function cloudUniqueAudio(){
 const groups=new Map();
 for(const f of S.files.filter(x=>x.libraryAudio)){
 const key=cloudKey(f),old=groups.get(key);
 if(!old||f.priority>old.priority)groups.set(key,f);
 }
 for(const f of groups.values()){
 const latest=cloudVersions(f).map(x=>S.progress?.items?.[x.id]).filter(Boolean).sort((a,b)=>String(b.updated_at||"").localeCompare(String(a.updated_at||"")))[0];
 if(latest&&S.progress?.items)S.progress.items[f.id]={...latest};
 }
 return [...groups.values()];
}

(function restoreSession(){
 try{
 const saved=JSON.parse(sessionStorage.getItem("narratorSession71")||"null");
 if(saved&&saved.client===$("clientId").value.trim()&&saved.expires>Date.now()&&typeof saved.token==="string"){
 S.token=saved.token;$("connect").disabled=true;$("disconnect").disabled=false;reload();
 }else sessionStorage.removeItem("narratorSession71");
 }catch{}
})();

function showCloudSection(which){
 const panel=which==="player"?$("playPanel"):which==="account"?$("accountPanel"):$("libraryPanel");
 if(panel.classList.contains("hidden")){status(which==="player"?"Selecciona un audiolibro primero.":"Conecta tu cuenta de Google.");$("accountPanel").scrollIntoView({behavior:"smooth"});return;}
 if(which==="account")$("accountDetails").open=true;
 for(const [id,key] of [["navLibrary","library"],["navPlayer","player"],["navAccount","account"]]){const el=$(id);if(el){if(key===which)el.setAttribute("aria-current","page");else el.removeAttribute("aria-current");}}
 panel.scrollIntoView({behavior:"smooth",block:"start"});
}
bind("navLibrary","click",()=>showCloudSection("library"));
bind("navPlayer","click",()=>showCloudSection("player"));
bind("navAccount","click",()=>showCloudSection("account"));

function coverName(f){return "narrator-cover-"+f.id;}
async function loadCloudCover(f,el){
 const match=[f,...cloudVersions(f)].map(v=>S.files.find(x=>x.name===coverName(v)&&/^image\//.test(x.mimeType||""))).find(Boolean);
 if(!match)return;
 try{const blob=await getBlob(match.id);if(!el.isConnected||!S.token)return;const url=URL.createObjectURL(blob);const img=document.createElement("img");img.alt="Carátula de "+cloudTitle(f);img.onload=img.onerror=()=>URL.revokeObjectURL(url);img.src=url;el.replaceChildren(img);}catch(e){status("No se pudo cargar una carátula: "+e.message);}
}
function chooseCloudCover(f){
 const input=document.createElement("input");input.type="file";input.accept="image/jpeg,image/png,image/webp";
 input.onchange=async()=>{
 const file=input.files[0];if(!file)return;
 if(!["image/jpeg","image/png","image/webp"].includes(file.type)||file.size>5*1024*1024){status("Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.");return;}
 try{
 const name=coverName(f),existing=S.files.find(x=>x.name===name);
 if(existing){await api("/upload/drive/v3/files/"+encodeURIComponent(existing.id)+"?uploadType=media",{method:"PATCH",headers:{"Content-Type":file.type},body:file});}
 else{const form=new FormData();form.append("metadata",new Blob([JSON.stringify({name,mimeType:file.type})],{type:"application/json"}));form.append("file",file,file.name);await api("/upload/drive/v3/files?uploadType=multipart&fields=id,name",{method:"POST",body:form});}
 S.files=await listFiles();await renderBooks();if(S.book?.id===f.id&&$("nowArt"))loadCloudCover(f,$("nowArt"));status("Carátula guardada en Google Drive.");
 }catch(e){status("Error al guardar carátula: "+e.message);}
 };input.click();
}

function hasCloudCover(f){return [f,...cloudVersions(f)].some(v=>S.files.some(x=>x.name===coverName(v)&&/^image\//.test(x.mimeType||"")));}
async function findOnlineCover(f){
 const dlg=$("coverSearch"),results=$("coverResults"),query=$("coverQuery"),note=$("coverNote");
 query.value=cloudTitle(f)+( /schopenhauer/i.test(f.name)?" Arthur Schopenhauer":"");
 results.replaceChildren();note.textContent="Busca por título y autor. Se enviará esta consulta a Google Books y Open Library.";
 if(!dlg.open)dlg.showModal();
 $("coverRun").onclick=async()=>{
 const q=query.value.trim();if(!q)return;
 results.replaceChildren();note.textContent="Buscando…";
 const run=$("coverRun");run.disabled=true;
 try{
 const jobs=await Promise.allSettled([
 fetch("https://www.googleapis.com/books/v1/volumes?maxResults=12&langRestrict=es&q="+encodeURIComponent(q)).then(r=>{if(!r.ok)throw Error("Google Books "+r.status);return r.json();}).then(j=>(j.items||[]).filter(v=>v.volumeInfo?.imageLinks?.thumbnail).map(v=>({title:v.volumeInfo.title,author:(v.volumeInfo.authors||[]).join(", "),url:v.volumeInfo.imageLinks.thumbnail.replace(/^http:/,"https:"),source:"Google Books"}))),
 fetch("https://openlibrary.org/search.json?limit=12&fields=title,author_name,cover_i,language&q="+encodeURIComponent(q)).then(r=>{if(!r.ok)throw Error("Open Library "+r.status);return r.json();}).then(j=>(j.docs||[]).filter(v=>v.cover_i).map(v=>({title:v.title,author:(v.author_name||[]).join(", "),url:"https://covers.openlibrary.org/b/id/"+v.cover_i+"-M.jpg?default=false",source:"Open Library"})))
 ]);
 const items=jobs.flatMap(j=>j.status==="fulfilled"?j.value:[]);
 note.textContent=items.length?"Selecciona la edición correcta.":"No se encontraron portadas o los servicios no respondieron. Prueba otro título o usa Cambiar carátula.";
 for(const item of items){
 const tile=document.createElement("div");tile.className="cover-result";
 const img=document.createElement("img");img.src=item.url;img.alt=item.title;img.loading="lazy";img.referrerPolicy="no-referrer";
 const label=document.createElement("p");label.textContent=item.title+" — "+item.author+" ("+item.source+")";
 const btn=document.createElement("button");btn.textContent="Usar portada";btn.onclick=async()=>{
 btn.disabled=true;note.textContent="Guardando portada…";
 try{
 const r=await fetch(item.url,{referrerPolicy:"no-referrer"});if(!r.ok)throw Error("No se pudo descargar la imagen");
 const blob=await r.blob();if(!["image/jpeg","image/png","image/webp"].includes(blob.type)||blob.size>5*1024*1024)throw Error("Formato de imagen no admitido");
 const name=coverName(f),existing=S.files.find(x=>x.name===name);
 if(existing)await api("/upload/drive/v3/files/"+encodeURIComponent(existing.id)+"?uploadType=media",{method:"PATCH",headers:{"Content-Type":blob.type},body:blob});
 else{const form=new FormData();form.append("metadata",new Blob([JSON.stringify({name,mimeType:blob.type})],{type:"application/json"}));form.append("file",blob,"cover");await api("/upload/drive/v3/files?uploadType=multipart&fields=id,name",{method:"POST",body:form});}
 S.files=await listFiles();await renderBooks();if(S.book&&cloudKey(S.book)===cloudKey(f))loadCloudCover(S.book,$("nowArt"));dlg.close();status("Portada guardada en Google Drive.");
 }catch(e){note.textContent="No se pudo guardar: "+e.message+". Puedes guardar la imagen manualmente y usar Cambiar carátula.";btn.disabled=false;}
 };tile.append(img,label,btn);results.append(tile);
 }
 }finally{run.disabled=false;}
 };
}
$("coverClose").onclick=()=>$("coverSearch").close();
$("completeLibrary").onclick=()=>{const f=cloudUniqueAudio().find(x=>!hasCloudCover(x));if(f)findOnlineCover(f);else status("Todos los audiolibros tienen carátula.");};

async function linkDriveFiles(){
 try{
 authorized();
 const key=$("pickerKey").value.trim();
 if(!key)throw Error("Introduce la clave API de Google Picker.");
 localStorage.setItem("narratorPickerKey",key);
 if(!window.gapi)throw Error("Google Picker todavía no ha cargado. Recarga la página.");
 await new Promise((resolve,reject)=>gapi.load("picker",{callback:resolve,onerror:reject,timeout:15000,ontimeout:reject}));
 const project=$("clientId").value.trim().split("-")[0];
 if(!/^\d+$/.test(project))throw Error("ID OAuth incorrecto.");
 const view=new google.picker.DocsView().setIncludeFolders(true).setSelectFolderEnabled(false);
 const picker=new google.picker.PickerBuilder().setAppId(project).setDeveloperKey(key).setOAuthToken(S.token).setOrigin(location.origin).addView(view).enableFeature(google.picker.Feature.MULTISELECT_ENABLED).setTitle("Autorizar archivos de PDF Narrator").setCallback(async data=>{
 if(data.action!==google.picker.Action.PICKED)return;
 await reload();
 status("Selección autorizada. Archivos visibles: "+S.files.length+". No se ha copiado ni eliminado ningún archivo.");
 }).build();
 picker.setVisible(true);
 }catch(e){status("Picker: "+(e?.message||"No se pudo cargar Google Picker."));}
}
$("pickerKey").value=localStorage.getItem("narratorPickerKey")||"";
$("linkDrive").onclick=linkDriveFiles;

async function trashAudioGroup(f){
 const copies=cloudVersions(f);
 if(copies.some(x=>!x.isAppAuthorized)){status("Autoriza los archivos con Vincular archivos antes de eliminarlos.");return;}
 if(!confirm("Enviar a la papelera de Google Drive "+copies.length+" archivo(s) de audio de «"+cloudTitle(f)+"»? Los documentos originales, carátulas y progreso se conservarán. Windows podría volver a publicar el audio si sincronizas con la versión anterior."))return;
 try{
 if(S.book&&copies.some(x=>x.id===S.book.id)){ await saveProgress();closeStream();cleanupUrls();}
 for(const x of copies)await api("/drive/v3/files/"+encodeURIComponent(x.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({trashed:true})});
 await reload();status("Audio enviado a la papelera. Documentos y progreso conservados.");
 }catch(e){await reload();status("Eliminación incompleta: "+e.message);}
}

async function mergeAudioCopies(f){
 const copies=cloudVersions(f);
 if(copies.length<2)return;
 if(copies.some(x=>!x.isAppAuthorized)){status("Autoriza las copias con Vincular archivos antes de unificar.");return;}
 const dlg=document.createElement("dialog"), heading=document.createElement("h2");heading.textContent="Conservar una copia de "+cloudTitle(f);dlg.append(heading);
 const note=document.createElement("p");note.textContent="Selecciona el archivo de la biblioteca principal. Se conservará el progreso más reciente y se enviarán las otras copias de audio a la papelera.";dlg.append(note);
 for(const keep of copies){
 const btn=document.createElement("button");btn.textContent="Conservar "+keep.name+" · "+(keep.parents?.length?"Comprobando ubicación…":"Ubicación no disponible");
 describeDriveLocation(keep).then(loc=>{btn.textContent="Conservar "+keep.name+" — "+loc;});btn.style.display="block";btn.style.margin="10px 0";dlg.append(btn);
 btn.onclick=async()=>{
 const loc=await describeDriveLocation(keep);if(!confirm("Conservar "+keep.name+" en "+loc+" y enviar las otras "+(copies.length-1)+" copias de audio a la papelera? Comprueba la ubicación antes de aceptar."))return;
 if(S.book&&copies.some(x=>x.id===S.book.id)){note.textContent="Cierra la reproducción recargando la página antes de unificar.";return;}
 for(const b of dlg.querySelectorAll("button"))b.disabled=true;
 try{
 await S.writeQueue;
 if(!S.progressId)throw Error("No se encontró el archivo de progreso; no se eliminará nada.");
 const remote=JSON.parse(await (await getBlob(S.progressId)).text());
 if(!remote.items)throw Error("Progreso no válido");
 const latest=copies.map(x=>remote.items[x.id]).filter(Boolean).sort((a,b)=>String(b.updated_at).localeCompare(String(a.updated_at)))[0];
 if(latest)remote.items[keep.id]={...latest,title:keep.name};
 await api("/upload/drive/v3/files/"+encodeURIComponent(S.progressId)+"?uploadType=media",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(remote)});
 for(const prefix of ["narrator-cover-","narrator-text-"]){
 const target=prefix+keep.id+(prefix==="narrator-text-"?".txt":"");
 if(S.files.some(x=>x.name===target))continue;
 const source=copies.map(x=>S.files.find(y=>y.name===prefix+x.id+(prefix==="narrator-text-"?".txt":""))).find(Boolean);
 if(source)await api("/drive/v3/files/"+encodeURIComponent(source.id)+"/copy",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({name:target})});
 }
 if(keep.name==="7.m4b"){/* Keep original filename because Windows book.json references it. */}
 for(const x of copies.filter(x=>x.id!==keep.id))await api("/drive/v3/files/"+encodeURIComponent(x.id),{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({trashed:true})});
 dlg.close();await reload();status("Copias unificadas. Progreso conservado; audio redundante en papelera.");
 }catch(e){note.textContent="Operación incompleta: "+e.message;await reload();for(const b of dlg.querySelectorAll("button"))b.disabled=false;}
 };
 }
 const cancel=document.createElement("button");cancel.textContent="Cancelar";cancel.onclick=()=>dlg.close();dlg.append(cancel);dlg.addEventListener("close",()=>dlg.remove());document.body.append(dlg);dlg.showModal();
}

async function describeDriveLocation(file){
 const names=[];let id=file.parents?.[0];const seen=new Set();
 try{
 const root=await api("/drive/v3/files/root?fields=id");
 while(id&&id!==root.id&&!seen.has(id)&&names.length<15){
 seen.add(id);
 const p=await api("/drive/v3/files/"+encodeURIComponent(id)+"?fields=id,name,parents");
 names.unshift(p.name);id=p.parents?.[0];
 }
 if(id===root.id)return "Mi unidad"+(names.length?" / "+names.join(" / "):" (raíz)");
 }catch{}
 return "Ubicación no autorizada"+(names.length?" / "+names.join(" / "):"")+" · ID "+file.id.slice(-8);
}

(function miniPlayer(){
 const audio=$("audio"), mini=document.createElement("div");mini.id="miniPlayer";mini.hidden=true;
 const name=document.createElement("button");name.className="mini-name";name.onclick=()=>showCloudSection("player");
 const back=document.createElement("button");back.textContent="−15 s";back.onclick=()=>seekStream(-15);
 const toggle=document.createElement("button");toggle.onclick=toggleStreamPlayback;
 const next=document.createElement("button");next.textContent="+30 s";next.onclick=()=>seekStream(30);
 mini.append(name,back,toggle,next);document.body.append(mini);
 function update(){mini.hidden=!S.book||!S.token;if(mini.hidden)return;name.textContent=cloudTitle(S.book)+" · "+fmt(audio.currentTime);toggle.textContent=S.playbackFailed?"Reintentar":audio.paused?"Reproducir":"Pausa";}
 for(const event of ["loadedmetadata","play","pause","timeupdate","emptied","error"])audio.addEventListener(event,update);
 $("disconnect").addEventListener("click",()=>{mini.hidden=true;});
})();

if("serviceWorker" in navigator)navigator.serviceWorker.getRegistrations().then(rs=>Promise.all(rs.filter(r=>r.scope===new URL("./",location.href).href).map(r=>r.unregister()))).catch(()=>{});

