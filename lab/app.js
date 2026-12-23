/* PDF Narrator Player — no backend; all private content stays in Google Drive. */
"use strict";
const S={token:null,tokenClient:null,files:[],book:null,progressId:null,lastSave:0,objectUrl:null,coverUrls:[],writeQueue:Promise.resolve(),switching:false};
const $=id=>document.getElementById(id);
const SCOPE="https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive.readonly";
const MIME_AUDIO=/^audio\//;
const AUDIO_EXT=/\.(m4b|mp3|m4a|wav|ogg|aac)$/i;
const PROGRESS_NAME="pdf-narrator-player-progress.json";
const fmt=s=>{s=Math.max(0,Math.floor(Number(s)||0));return Math.floor(s/3600)?[Math.floor(s/3600),String(Math.floor(s/60)%60).padStart(2,"0"),String(s%60).padStart(2,"0")].join(":"):[Math.floor(s/60),String(s%60).padStart(2,"0")].join(":");};
const status=t=>{$("status").textContent=t;};
const escapeHTML=t=>String(t||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function authorized(){if(!S.token)throw new Error("Conecta tu cuenta de Google.");}
async function request(path,opts={}){
 authorized();
 const res=await fetch("https://www.googleapis.com"+path,{...opts,headers:{Authorization:"Bearer "+S.token,...(opts.headers||{})}});
 if(!res.ok){let detail=await res.text();if(res.status===401){try{sessionStorage.removeItem("narratorSession71");}catch{}S.token=null;$("connect").disabled=false;$("disconnect").disabled=true;}throw new Error("Google Drive HTTP "+res.status+": "+detail.slice(0,250));}
 return res;
}
async function api(path,opts={}){return(await request(path,opts)).json();}
async function getBlob(id){return(await request("/drive/v3/files/"+encodeURIComponent(id)+"?alt=media")).blob();}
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
function cleanupUrls(){if(S.objectUrl){URL.revokeObjectURL(S.objectUrl);S.objectUrl=null;}for(const u of S.coverUrls)URL.revokeObjectURL(u);S.coverUrls=[];}
function connect(){
 const id=$("clientId").value.trim();
 if(!/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(id)){status("Introduce el ID OAuth de tipo Aplicación web.");return;}
 localStorage.setItem("pdfNarratorWebClientId",id);
 if(!window.google?.accounts?.oauth2){status("No se pudo cargar Google Identity Services. Comprueba la conexión o el bloqueador de contenido.");return;}
 S.tokenClient=google.accounts.oauth2.initTokenClient({client_id:id,scope:SCOPE,callback:async response=>{
  if(response.error){status("Google OAuth: "+response.error);return;} if(!google.accounts.oauth2.hasGrantedAllScopes(response,...SCOPE.split(" "))){status("Autoriza ambos permisos para continuar.");return;}
  S.token=response.access_token;
  try{sessionStorage.setItem("narratorSession71",JSON.stringify({token:S.token,expires:Date.now()+Math.max(0,Number(response.expires_in||0)-60)*1000,client:id}));}catch{}
  $("connect").disabled=true;$("disconnect").disabled=false;
  await reload();
 }});
 S.tokenClient.requestAccessToken({prompt:""});
}
let refreshing=false;
async function reload(){
 if(refreshing)return;refreshing=true;
 try{status("Consultando Google Drive…");S.files=await listFiles();await loadProgress();mergePending();await renderBooks();$("libraryPanel").classList.remove("hidden");if($("accountDetails"))$("accountDetails").open=false;status("Conectado. Archivos visibles: "+S.files.length);}
 catch(e){status(String(e.message||e));}finally{refreshing=false;}
}
async function loadProgress(){
 let file=S.files.find(f=>f.name===PROGRESS_NAME);
 if(!file){S.progressId=null;S.progress={version:1,items:{}};return;}
 try{const b=await getBlob(file.id);const v=JSON.parse(await b.text());S.progress=v&&v.items?v:{version:1,items:{}};S.progressId=file.id;}catch(e){S.progress={version:1,items:{}};S.progressId=null;status("No se pudo leer el progreso: "+e.message);}
}
function saveProgress(){
 if(!S.book||S.switching)return Promise.resolve();
 const a=$("audio"),pos=a.currentTime,book=S.book;
 if(!Number.isFinite(pos)||a.readyState<1||a.error)return Promise.resolve();
 const rec={seconds:pos,updated_at:new Date().toISOString(),duration:Number.isFinite(a.duration)?a.duration:0,title:book.name};
 S.progress.items[book.id]=rec;
 try{localStorage.setItem("narratorPending:"+book.id,JSON.stringify(rec));}catch{}
 if(!S.token||!navigator.onLine)return Promise.resolve();
 S.writeQueue=S.writeQueue.catch(()=>{}).then(async()=>{
  // Merge remote state before writing to preserve progress made by another device.
  if(S.progressId){
   try{
    const b=await getBlob(S.progressId);
    const remote=JSON.parse(await b.text());
    if(remote&&remote.items)for(const [id,entry] of Object.entries(remote.items)){
     const local=S.progress.items[id];
     if(!local||String(entry.updated_at||"")>String(local.updated_at||""))S.progress.items[id]=entry;
    }
   }catch(e){status("No se pudo consultar el progreso remoto: "+e.message);throw e;}
  }
  const content=new Blob([JSON.stringify(S.progress,null,2)],{type:"application/json"});
  if(S.progressId){
   await api("/upload/drive/v3/files/"+encodeURIComponent(S.progressId)+"?uploadType=media",{method:"PATCH",headers:{"Content-Type":"application/json"},body:content});
  }else{
   const form=new FormData();
   form.append("metadata",new Blob([JSON.stringify({name:PROGRESS_NAME,mimeType:"application/json"})],{type:"application/json"}));
   form.append("file",content,PROGRESS_NAME);
   const created=await api("/upload/drive/v3/files?uploadType=multipart&fields=id,name",{method:"POST",body:form});
   S.progressId=created.id;
  }
  S.lastSave=Date.now();
 try{const p=JSON.parse(localStorage.getItem("narratorPending:"+book.id)||"null");if(p?.updated_at===rec.updated_at)localStorage.removeItem("narratorPending:"+book.id);}catch{}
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
 for(const f of audios.filter(f=>cloudTitle(f).toLocaleLowerCase("es").includes(query))){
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
  const coverBtn=document.createElement("button");coverBtn.textContent="Cambiar carátula";coverBtn.className="cover-edit";coverBtn.onclick=()=>chooseCloudCover(f);div.append(coverBtn);const searchBtn=document.createElement("button");searchBtn.className="cover-edit";searchBtn.textContent="Buscar portada";searchBtn.onclick=()=>findOnlineCover(f);div.append(searchBtn);const del=document.createElement("button");del.className="cover-edit";del.textContent="Enviar audio a papelera";del.onclick=()=>status("Eliminación física desactivada durante la migración.");const menu=document.createElement("details");menu.className="book-menu";const summary=document.createElement("summary");summary.textContent="⋯";summary.setAttribute("aria-label","Opciones de "+cloudTitle(f));menu.append(summary);for(const item of [...div.querySelectorAll(".cover-edit")])menu.append(item);for(const item of [...div.querySelectorAll("small")])menu.append(item);div.append(menu);target.appendChild(div);addDownload(f,menu);
 }
}
async function playFile(file){
 try{
  if(S.book)await saveProgress();
  S.switching=true;
  const audio=$("audio");audio.pause();audio.removeAttribute("src");
  cleanupUrls();
  status("Preparando "+file.name+"…");
  const cached=await localAudio(file.id);
  let url,streaming=false; status("Preparando prueba de streaming…");
  if(!cached&&S.token&&navigator.onLine){try{url=await streamURL(file);streaming=true;}catch(e){status(e.message);alert("Diagnóstico streaming: "+e.message);throw e;}}
  if(!url){status(cached?"Abriendo descarga local…":"Descargando audio completo…");url=URL.createObjectURL(cached?.blob||await getBlob(file.id));S.objectUrl=url;}
  S.book=file;S.switching=false;
  $("nowTitle").textContent=cloudTitle(file);if($("nowArt")){$("nowArt").textContent=cloudTitle(file);loadCloudCover(file,$("nowArt"));}$("nowAuthor").textContent=/schopenhauer/i.test(file.name)?"Arthur Schopenhauer":"";
  $("playPanel").classList.remove("hidden");if($("navPlayer"))showCloudSection("player");
  const saved=S.progress.items[file.id]?.seconds||0;
  audio.onloadedmetadata=()=>{if(saved>0&&saved<audio.duration-2)audio.currentTime=saved;};
  audio.src=url;
  if(streaming){audio.onerror=()=>{if(S.book?.id!==file.id)return;audio.onerror=null;status("Error de streaming: "+(audio.error?.code||"?")+" "+(audio.error?.message||"")+". Prueba otro navegador.");};}else audio.onerror=null;
  if($("reader"))loadReader(file);
  try{await audio.play();status((streaming?"STREAMING ACTIVO · ":"DESCARGA COMPLETA · ")+file.name);}catch(e){status("Audio preparado. Pulsa reproducir.");}
 }catch(e){S.switching=false;status("No se pudo iniciar: "+e.message);throw e;}
}
$("clientId").value=localStorage.getItem("pdfNarratorWebClientId")||"656144632332-ok4qoi7qcanhnag5pfd5vcgjcrnl6gc7.apps.googleusercontent.com";
$("connect").addEventListener("click",connect);
$("disconnect").addEventListener("click",()=>{
 try{if(S.token)google.accounts.oauth2.revoke(S.token,()=>{});}catch{}
 try{sessionStorage.removeItem("narratorSession71");}catch{}
 S.token=null;S.book=null;cleanupUrls();$("audio").pause();$("audio").removeAttribute("src");$("libraryPanel").classList.add("hidden");$("playPanel").classList.add("hidden");$("connect").disabled=false;$("disconnect").disabled=true;status("Sesión finalizada.");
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
$("bookmark").addEventListener("click",()=>saveProgress().then(()=>{status("Posición guardada.");renderBooks();}).catch(e=>status(e.message)));
$("audio").addEventListener("timeupdate",()=>{
 const a=$("audio");$("position").textContent=fmt(a.currentTime)+" / "+fmt(a.duration);if($("remaining"))$("remaining").textContent=Number.isFinite(a.duration)?"Restante: "+fmt((a.duration-a.currentTime)/a.playbackRate):"";
 if(S.book&&!a.paused&&Date.now()-S.lastSave>20000&&a.currentTime>0){S.lastSave=Date.now();saveProgress().catch(e=>status("No se pudo guardar: "+e.message));}
});
$("audio").addEventListener("pause",()=>{if(S.book)saveProgress().catch(e=>status(e.message));});
$("audio").addEventListener("ended",()=>{if(S.book)saveProgress().then(renderBooks).catch(e=>status(e.message));});
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden"&&S.book)saveProgress().catch(()=>{});});

function bind(id,event,fn){$(id)?.addEventListener(event,fn);}
bind("searchBooks","input",()=>renderBooks());
bind("sortBooks","change",()=>renderBooks());
bind("continueLast","click",()=>{const f=S.files.filter(f=>AUDIO_EXT.test(f.name)||MIME_AUDIO.test(f.mimeType||"")).filter(f=>S.progress.items[f.id]).sort((a,b)=>String(S.progress.items[b.id].updated_at).localeCompare(String(S.progress.items[a.id].updated_at)))[0];if(f)playFile(f).catch(e=>status(e.message));else status("Todavía no hay una escucha guardada.");});
bind("back30","click",()=>{$("audio").currentTime=Math.max(0,$("audio").currentTime-30);});
bind("forward30","click",()=>{const a=$("audio");if(Number.isFinite(a.duration))a.currentTime=Math.min(a.duration,a.currentTime+30);});
bind("togglePlay","click",()=>{const a=$("audio");if(a.paused)a.play().catch(e=>status(e.message));else a.pause();});
bind("playSpeed","change",()=>{$("audio").playbackRate=Number($("playSpeed").value);});
let sleepTimeout;
bind("sleepTimer","change",()=>{clearTimeout(sleepTimeout);const m=Number($("sleepTimer").value);if(m)sleepTimeout=setTimeout(()=>{$("audio").pause();$("sleepTimer").value="0";status("Temporizador finalizado.");},m*60000);});
let readerSize=17;
bind("fontDown","click",()=>{$("reader").style.fontSize=(readerSize=Math.max(12,readerSize-2))+"px";});
bind("fontUp","click",()=>{$("reader").style.fontSize=(readerSize=Math.min(32,readerSize+2))+"px";});
function readerName(file){return "narrator-text-"+file.id+".txt";}
async function loadReader(file){
 const reader=$("reader");reader.textContent="Todavía no hay texto asociado.";
 const match=[file,...cloudVersions(file)].map(v=>S.files.find(f=>f.name===readerName(v))).find(Boolean);
 if(match)try{const t=await(await getBlob(match.id)).text();if(S.book?.id===file.id)reader.textContent=t;}catch(e){if(S.book?.id===file.id)reader.textContent="No se pudo cargar el texto.";}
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
 if(S.book&&copies.some(x=>x.id===S.book.id)){ $("audio").pause();await saveProgress();S.book=null;$("audio").removeAttribute("src");$("audio").load();cleanupUrls();$("playPanel").classList.add("hidden");}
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
 const back=document.createElement("button");back.textContent="−15 s";back.onclick=()=>{audio.currentTime=Math.max(0,audio.currentTime-15);};
 const toggle=document.createElement("button");toggle.onclick=()=>{if(audio.paused)audio.play().catch(e=>status(e.message));else audio.pause();};
 const next=document.createElement("button");next.textContent="+30 s";next.onclick=()=>{if(Number.isFinite(audio.duration))audio.currentTime=Math.min(audio.duration,audio.currentTime+30);};
 mini.append(name,back,toggle,next);document.body.append(mini);
 function update(){mini.hidden=!S.book;if(mini.hidden)return;name.textContent=cloudTitle(S.book)+" · "+fmt(audio.currentTime);toggle.textContent=audio.paused?"Reproducir":"Pausa";}
 for(const event of ["loadedmetadata","play","pause","timeupdate","emptied"])audio.addEventListener(event,update);
 $("disconnect").addEventListener("click",()=>{mini.hidden=true;});
})();

function localDB(){return new Promise((ok,no)=>{const q=indexedDB.open("NarratorDownloads",1);q.onupgradeneeded=()=>q.result.createObjectStore("audio",{keyPath:"id"});q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error);});}
async function localOp(mode,fn){const db=await localDB();return new Promise((ok,no)=>{const tx=db.transaction("audio",mode),q=fn(tx.objectStore("audio"));tx.oncomplete=()=>{db.close();ok(q.result);};tx.onabort=tx.onerror=()=>{db.close();no(tx.error);};});}
async function localAudio(id){try{return await localOp("readonly",o=>o.get(id));}catch{return null;}}
function mergePending(){S.progress??={version:1,items:{}};for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(!k?.startsWith("narratorPending:"))continue;try{const id=k.slice(16),p=JSON.parse(localStorage.getItem(k));if(!S.progress.items[id]||p.updated_at>S.progress.items[id].updated_at)S.progress.items[id]=p;}catch{}}}
async function addDownload(f,menu){const b=document.createElement("button");b.className="cover-edit";menu.append(b);let cached=await localAudio(f.id);b.textContent=cached?"Quitar descarga":"Descargar para escuchar sin conexión";b.onclick=async()=>{b.disabled=true;try{if(cached){await localOp("readwrite",o=>o.delete(f.id));cached=null;}else{status("Descargando "+cloudTitle(f)+"…");const blob=await getBlob(f.id);cached={id:f.id,file:f,blob};await localOp("readwrite",o=>o.put(cached));}b.textContent=cached?"Quitar descarga":"Descargar para escuchar sin conexión";status(cached?"Descarga disponible en este dispositivo.":"Descarga eliminada. Google Drive intacto.");}catch(e){status(e.message);}finally{b.disabled=false;}};}
async function openDownloads(){try{const rows=await localOp("readonly",o=>o.getAll());if(!rows.length){status("No hay descargas locales.");return;}if(!S.token){S.files=rows.map(x=>x.file);mergePending();$("libraryPanel").classList.remove("hidden");await renderBooks();status("Biblioteca local. "+rows.length+" descargas.");}else{status("Descargas: "+rows.length+" · "+(rows.reduce((n,x)=>n+x.blob.size,0)/1048576).toFixed(1)+" MB");}}catch(e){status(e.message);}}
$("offlineBooks").onclick=openDownloads;
document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible"&&S.token&&navigator.onLine&&$("audio").paused&&!S.switching)reload();});
if("mediaSession" in navigator){const a=$("audio");a.addEventListener("loadedmetadata",()=>{if(S.book&&"MediaMetadata" in window)navigator.mediaSession.metadata=new MediaMetadata({title:cloudTitle(S.book),album:"PDF Narrator"});});for(const [action,fn] of Object.entries({play:()=>a.play(),pause:()=>a.pause(),seekbackward:()=>a.currentTime=Math.max(0,a.currentTime-15),seekforward:()=>a.currentTime=Math.min(a.duration,a.currentTime+30),seekto:e=>a.currentTime=e.seekTime})){try{navigator.mediaSession.setActionHandler(action,fn);}catch{}}}
async function streamURL(file){const worker=navigator.serviceWorker?.controller;if(!worker)throw Error("Streaming aún no preparado");await new Promise((ok,no)=>{const ch=new MessageChannel(),timer=setTimeout(()=>{ch.port1.close();no(Error("Streaming timeout"));},1500);ch.port1.onmessage=()=>{clearTimeout(timer);ch.port1.close();ok();};worker.postMessage({type:"stream",id:file.id,token:S.token},[ch.port2]);});const url="./stream-audio?id="+encodeURIComponent(file.id);const probe=await fetch(url,{headers:{Range:"bytes=0-31"},cache:"no-store"});const info="Proxy HTTP "+probe.status+" · MIME "+(probe.headers.get("Content-Type")||"ausente")+" · Range "+(probe.headers.get("Content-Range")||"ausente");await probe.body?.cancel();status(info);if(probe.status!==206)throw Error(info);return url;}
$("disconnect").addEventListener("click",()=>navigator.serviceWorker?.controller?.postMessage({type:"clear"}));
if("serviceWorker" in navigator)navigator.serviceWorker.register("./offline-sw.js").catch(()=>{});
