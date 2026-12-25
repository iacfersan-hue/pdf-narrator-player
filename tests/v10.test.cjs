const assert=require("node:assert/strict");const vm=require("node:vm");const fs=require("node:fs");
const elements=new Map();const local=new Map(),session=new Map();
const storage=m=>({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)});
function element(id){
 const listeners={},classes=new Set(),attrs={};
 const el={id,value:"",textContent:"",options:[],hidden:false,disabled:false,children:[],style:{},isConnected:true,paused:true,duration:3600,currentTime:0,seeking:false,error:null,playbackRate:1,
 classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},addEventListener:(k,fn)=>(listeners[k]??=[]).push(fn),dispatch(k){for(const fn of listeners[k]||[])fn({});this["on"+k]?.({});},append(...x){this.children.push(...x);if(id==="v10Category")this.options.push(...x);if(x[0]?.id)elements.set(x[0].id,x[0]);},appendChild(x){this.append(x)},replaceChildren(...x){this.children=x;if(id==="v10Category")this.options=x},prepend(){},querySelectorAll(){return[]},scrollIntoView(){},setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k];if(k==="src")this._src=""},getAttribute(k){return k==="src"?this._src??null:attrs[k]},
 load(){if(!this._src){this.currentTime=0;this.paused=true;this.error=null}},pause(){this.paused=true;this.dispatch("pause")},async play(){this.paused=false;this.dispatch("play");this.dispatch("playing")}};
 Object.defineProperty(el,"src",{get(){return this._src||""},set(v){this._src=v;attrs.src=v;this.error=null}});
 if(id==="playSpeed")el.value="1";if(id==="sortBooks")el.value="recent";return el;
}
const document={getElementById:id=>{if(!elements.has(id))elements.set(id,element(id));return elements.get(id)},createElement:()=>element(""),body:element("body"),addEventListener(){}};
const worker="https://shiny-flower-fefe.iacfersan.workers.dev";
const readScope="https://www.googleapis.com/auth/drive.readonly";
let scope=readScope,user="test-account",token="readonly-token",ticketCalls=0,writeCalls=0,googleCalls=0,lastSentBlob;
const google={accounts:{oauth2:{initTokenClient(cfg){googleCalls++;assert.equal(cfg.include_granted_scopes,false);assert.equal(cfg.scope,readScope);return{requestAccessToken(){queueMicrotask(()=>cfg.callback({scope,access_token:token,expires_in:3600}))}}},revoke(){}}}};
const context=vm.createContext({document,window:{google,NarratorChapters:{clean:x=>x.sort((a,b)=>a.seconds-b.seconds),discover:async()=>[]}},crypto:require("node:crypto").webcrypto,Option:function(text,value){this.textContent=text;this.value=value},prompt:()=>"Prueba",confirm:()=>true,performance,AbortController,google,navigator:{},localStorage:storage(local),sessionStorage:storage(session),URL,URLSearchParams,AbortSignal,Blob,FormData,Response,console,setTimeout,clearTimeout,Date,fetch:async(url,opts)=>{
 if(url.startsWith(worker+"/ticket")){
  assert.equal(opts.headers.Authorization,"Bearer readonly-token");assert.equal(opts.credentials,"omit");assert.equal(opts.cache,"no-store");ticketCalls++;
  assert.equal(JSON.parse(opts.body).id,"book-1");return Response.json({url:worker+"/media/"+("A".repeat(90)),expires:Date.now()+45*60000});
 }
 if(url.includes("/about?")){assert.equal(opts.headers.Authorization,"Bearer "+token);return Response.json({user:{permissionId:user,emailAddress:"test@example.invalid"}})}
 if(url.includes("/files/progress-id?alt=media")){assert.equal(opts.headers.Authorization,"Bearer primary-token");return Response.json({version:1,items:{"book-1":{seconds:120,duration:3600,updated_at:"2020-01-01T00:00:00Z"}}});}
 if(url.includes("/upload/drive/v3/files/progress-id")){assert.equal(opts.headers.Authorization,"Bearer primary-token");writeCalls++;lastSentBlob=await opts.body.text();return Response.json({id:"progress-id"});}
 throw Error("Unexpected request "+url);
}});
vm.runInContext(fs.readFileSync(process.argv[2]||"app.js","utf8"),context);
const run=x=>vm.runInContext(x,context);

vm.runInContext(fs.readFileSync("v10.js","utf8"),context);
(async()=>{
 run(`let testRemote=null,testWrites=0;queryDrive=async()=>testRemote?[{id:"v10-data",size:JSON.stringify(testRemote).length}]:[];getBlob=async()=>new Blob([JSON.stringify(testRemote)]);api=async(path,opts)=>{testWrites++;testRemote=JSON.parse(await (opts.body instanceof FormData?opts.body.get("file"):opts.body).text());return {id:"v10-data"}};
 S.token="test";S.account={permissionId:"account-1"};S.files=[{id:"book1",name:"Mi libro.wav",size:"5000",libraryAudio:true,priority:2,mimeType:"audio/wav"}];S.progress={version:1,items:{}};S.progressLoaded=true;$("v10Filter").value="all";$("v10Category").value="";$("playSpeed").options=[{value:"1"},{value:"1.25"}];window.Narrator10.onLibrary();`);
 await new Promise(r=>setTimeout(r,20));
 run(`var card=document.createElement("div");window.Narrator10.decorateBook(S.files[0],card);card.children[0].children[0].onclick();`);
 await new Promise(r=>setTimeout(r,1500));
 assert.ok(run('testWrites')>=1);
 assert.ok(run('Object.values(testRemote.entries).some(e=>e.kind==="book"&&e.value.favorite)'));
 assert.equal(run('$("v10Filter").value="favorite";window.Narrator10.filterBooks(S.files,"").length'),1);
 await run('S.book=S.files[0];S.lastGood={seconds:60,duration:200};S.mediaReady=true;window.Narrator10.onBook(S.book,"https://example.invalid/media")');
 run('$("v10AddChapter").dispatch("click");$("v10AddMark").dispatch("click")');
 await new Promise(r=>setTimeout(r,1550));
 assert.ok(run('Object.values(testRemote.entries).some(e=>e.kind==="mark"&&e.value.seconds===60)'));
 assert.ok(run('Object.values(testRemote.entries).some(e=>e.kind==="chapter"&&e.value.seconds===60)'));
 run('$("v10OpenAi").dispatch("click");$("v10AiRun").dispatch("click")');
 assert.match(run('$("v10AiOutput").textContent'),/Introduce tu clave/);
 run('window.Narrator10.onLogout()');
 console.log("PASS: v10 favorites, filters, Drive metadata writes, manual chapters, markers, Gemini input validation, logout.");
})().catch(e=>{console.error(e);process.exit(1)});
