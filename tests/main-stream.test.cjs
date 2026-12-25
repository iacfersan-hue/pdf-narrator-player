const assert=require("node:assert/strict");const vm=require("node:vm");const fs=require("node:fs");
const elements=new Map();const local=new Map(),session=new Map();
const storage=m=>({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)});
function element(id){
 const listeners={},classes=new Set(),attrs={};
 const el={id,value:"",textContent:"",hidden:false,disabled:false,children:[],style:{},isConnected:true,paused:true,duration:3600,currentTime:0,seeking:false,error:null,playbackRate:1,
 classList:{add:x=>classes.add(x),remove:x=>classes.delete(x),contains:x=>classes.has(x)},addEventListener:(k,fn)=>(listeners[k]??=[]).push(fn),dispatch(k){for(const fn of listeners[k]||[])fn({});this["on"+k]?.({});},append(...x){this.children.push(...x);if(x[0]?.id)elements.set(x[0].id,x[0]);},appendChild(x){this.append(x)},replaceChildren(...x){this.children=x},prepend(){},querySelectorAll(){return[]},scrollIntoView(){},setAttribute(k,v){attrs[k]=v},removeAttribute(k){delete attrs[k];if(k==="src")this._src=""},getAttribute(k){return k==="src"?this._src??null:attrs[k]},
 load(){if(!this._src){this.currentTime=0;this.paused=true;this.error=null}},pause(){this.paused=true;this.dispatch("pause")},async play(){this.paused=false;this.dispatch("play");this.dispatch("playing")}};
 Object.defineProperty(el,"src",{get(){return this._src||""},set(v){this._src=v;attrs.src=v;this.error=null}});
 if(id==="playSpeed")el.value="1";if(id==="sortBooks")el.value="recent";return el;
}
const document={getElementById:id=>{if(!elements.has(id))elements.set(id,element(id));return elements.get(id)},createElement:()=>element(""),body:element("body"),addEventListener(){}};
const worker="https://shiny-flower-fefe.iacfersan.workers.dev";
const readScope="https://www.googleapis.com/auth/drive.readonly";
let scope=readScope,user="test-account",token="readonly-token",ticketCalls=0,writeCalls=0,googleCalls=0,lastSentBlob;
const google={accounts:{oauth2:{initTokenClient(cfg){googleCalls++;assert.equal(cfg.include_granted_scopes,false);assert.equal(cfg.scope,readScope);return{requestAccessToken(){queueMicrotask(()=>cfg.callback({scope,access_token:token,expires_in:3600}))}}},revoke(){}}}};
const context=vm.createContext({document,window:{google},google,navigator:{},localStorage:storage(local),sessionStorage:storage(session),URL,URLSearchParams,AbortSignal,Blob,FormData,Response,console,setTimeout,clearTimeout,Date,fetch:async(url,opts)=>{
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
(async()=>{
 run('S.token="primary-token";S.account={permissionId:"test-account",emailAddress:"test@example.invalid"};S.progressLoaded=true;S.progressId="progress-id";S.files=[{id:"book-1",name:"Un libro.m4b",mimeType:"audio/mp4",libraryAudio:true,priority:2},{id:"progress-id",name:PROGRESS_NAME,mimeType:"application/json"}];S.progress={version:1,items:{"book-1":{seconds:120,duration:3600,updated_at:"2020-01-01T00:00:00Z"}}};');
 await assert.rejects(run('getBlob("book-1")'),/solo se reproduce por streaming/);
 scope=readScope+" https://www.googleapis.com/auth/drive.file";
 await assert.rejects(run('getStreamToken()'),/solo admite/);
 scope=readScope;user="different-account";
 await assert.rejects(run('getStreamToken()'),/misma cuenta/);
 user="test-account";
 await run('playFile(S.files[0])');
 assert.equal(ticketCalls,1);assert.equal(googleCalls,3);assert.match(document.getElementById("audio").src,/^https:\/\/shiny-flower-fefe/);
 assert.equal(run("S.mediaReady"),false);
 assert.equal(await run("saveProgress()"),false);assert.equal(writeCalls,0);
 const audio=document.getElementById("audio");audio.dispatch("loadedmetadata");assert.equal(audio.currentTime,120);assert.equal(run("S.mediaReady"),true);
 audio.currentTime=155;audio.dispatch("timeupdate");await run("saveProgress()");
 assert.equal(JSON.parse(local.get("narratorStreamPosition:book-1")).seconds,155);
 assert.ok(writeCalls>=1);assert.equal(JSON.parse(lastSentBlob).items["book-1"].seconds,155);
 run("seekStream(30)");assert.equal(audio.currentTime,185);await run("saveProgress()");
 assert.equal(JSON.parse(lastSentBlob).items["book-1"].seconds,185);
 await run("playFile(S.files[0])");assert.equal(googleCalls,3);audio.dispatch("loadedmetadata");assert.equal(audio.currentTime,185);
 const prior=writeCalls;audio.error={code:2};audio.dispatch("error");await run("S.writeQueue");assert.equal(writeCalls,prior);assert.equal(run("S.playbackFailed"),true);
 run("stopStream()");assert.equal(run("S.book"),null);assert.equal(audio.src,"");
 console.log("PASS: audio blob blocked, read-only isolated, wrong account rejected, ticket validated, no bogus progress, resume, seek, Drive sync, error preservation, stop.");
})().catch(e=>{console.error(e);process.exitCode=1;});
