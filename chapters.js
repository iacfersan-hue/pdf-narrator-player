/* Bounded chapter metadata reader. No full audio downloads. */
(function(root){
"use strict";
const LIMIT=6*1024*1024, decoder=new TextDecoder();
const dv=b=>new DataView(b.buffer,b.byteOffset,b.byteLength), u32=(b,p)=>dv(b).getUint32(p), u64=(b,p)=>Number(dv(b).getBigUint64(p));
const str=(b,p,n)=>decoder.decode(b.subarray(p,p+n)), sync=(b,p)=>((b[p]&127)<<21)|((b[p+1]&127)<<14)|((b[p+2]&127)<<7)|(b[p+3]&127);
function atoms(b,start=0,end=b.length){const out=[];for(let p=start;p+8<=end&&out.length<10000;){let len=u32(b,p),head=8;if(len===1){if(p+16>end)break;len=u64(b,p+8);head=16;}if(!len)len=end-p;if(!Number.isSafeInteger(len)||len<head||p+len>end)break;out.push({type:str(b,p+4,4),start:p+head,end:p+len});p+=len;}return out;}
const kids=(b,a)=>a?atoms(b,a.start,a.end):[], atom=(b,a,t)=>kids(b,a).find(x=>x.type===t);
function clean(items){return items.filter(x=>Number.isFinite(x.seconds)&&x.seconds>=0&&x.title).sort((a,b)=>a.seconds-b.seconds).filter((x,i,arr)=>!i||Math.abs(x.seconds-arr[i-1].seconds)>0.01).slice(0,1000);}
function nero(b,a){if(!a)return[];let p=a.start+4+(b[a.start]===1?4:0);const n=b[p++],out=[];for(let i=0;i<n&&p+9<=a.end;i++){const seconds=u64(b,p)/1e7;const len=b[p+8];p+=9;if(p+len>a.end)break;out.push({seconds,title:str(b,p,len)||"Capítulo "+(i+1)});p+=len;}return clean(out);}
function id3(b){const out=[];if(b.length<10||str(b,0,3)!=="ID3"||![3,4].includes(b[3])||(b[5]&0xc0))return out;const version=b[3],end=Math.min(b.length,10+sync(b,6));let p=10;while(p+10<=end){const type=str(b,p,4),len=version===4?sync(b,p+4):u32(b,p+4);p+=10;if(!len||p+len>end)break;if(type==="CHAP"&&!(b[p-1]&0x4f)){let z=p;while(z<p+len&&b[z])z++;if(z+17<=p+len){const seconds=u32(b,z+1)/1000;let title="Capítulo "+(out.length+1),q=z+17;while(q+10<=p+len){const t=str(b,q,4),l=version===4?sync(b,q+4):u32(b,q+4);q+=10;if(!l||q+l>p+len)break;if(t==="TIT2"&&l>1){try{const enc=["windows-1252","utf-16","utf-16be","utf-8"][b[q]]||"utf-8";title=new TextDecoder(enc).decode(b.subarray(q+1,q+l)).replace(/\0/g,"").trim()||title;}catch{}break;}q+=l;}out.push({seconds,title});}}p+=len;}return clean(out);}
async function quicktime(b,moov,read){
 const tracks=kids(b,moov).filter(x=>x.type==="trak"),ids=new Set();
 for(const t of tracks){const c=atom(b,atom(b,t,"tref"),"chap");if(c)for(let p=c.start;p+4<=c.end;p+=4)ids.add(u32(b,p));}
 for(const t of tracks){const tk=atom(b,t,"tkhd");if(!tk)continue;const idp=tk.start+(b[tk.start]===1?20:12);if(idp+4>tk.end||!ids.has(u32(b,idp)))continue;
 const md=atom(b,t,"mdia"), mh=atom(b,md,"mdhd"), st=atom(b,atom(b,md,"minf"),"stbl");if(!mh||!st)continue;
 const tp=mh.start+(b[mh.start]===1?20:12);if(tp+4>mh.end)continue;const scale=u32(b,tp);if(!scale)continue;
 const ts=atom(b,st,"stts"),sz=atom(b,st,"stsz"),sc=atom(b,st,"stsc"),co=atom(b,st,"stco")||atom(b,st,"co64");if(!ts||!sz||!sc||!co||sz.start+12>sz.end)continue;
 const count=u32(b,sz.start+8),fixed=u32(b,sz.start+4);if(!count||count>250||(!fixed&&sz.start+12+4*count>sz.end))continue;
 const rows=(a,width)=>{if(a.start+8>a.end)return[];const n=u32(b,a.start+4);if(n>10000||a.start+8+n*width>a.end)return[];return Array.from({length:n},(_,i)=>a.start+8+i*width);};
 const timing=[];let tick=0;for(const p of rows(ts,8)){const n=u32(b,p),delta=u32(b,p+4);if(n>count||timing.length+n>count)break;for(let i=0;i<n;i++){timing.push(tick/scale);tick+=delta;}}
 const mapping=rows(sc,12),chunks=rows(co,co.type==="co64"?8:4);if(timing.length!==count||!mapping.length||!chunks.length)continue;
 const samples=[];let idx=0,m=0;for(let j=0;j<chunks.length&&idx<count;j++){while(m+1<mapping.length&&u32(b,mapping[m+1])<=j+1)m++;if(u32(b,mapping[m])>j+1)break;let pos=co.type==="co64"?u64(b,chunks[j]):u32(b,chunks[j]);const n=u32(b,mapping[m]+4);for(let k=0;k<n&&idx<count;k++,idx++){const len=fixed||u32(b,sz.start+12+idx*4);if(len<2||len>65536)return[];samples.push({pos,len,seconds:timing[idx]});pos+=len;}}
 if(samples.length!==count)continue;
 const result=[];for(let i=0;i<samples.length;i+=6){const batch=await Promise.all(samples.slice(i,i+6).map(async s=>{const x=await read(s.pos,s.len),n=dv(x).getUint16(0);return {seconds:s.seconds,title:n<=x.length-2?str(x,2,n).replace(/\0/g,"").trim():""};}));result.push(...batch);}return clean(result);
 }return[];
}
async function discover(url,file,signal,fetcher=fetch){
 const size=Number(file.size);if(!Number.isSafeInteger(size)||size<10)return[];let budget=LIMIT;
 async function read(p,len){if(!Number.isSafeInteger(p)||p<0||len<1||p+len>size||len>budget)throw Error("Límite de metadatos alcanzado.");budget-=len;const res=await fetcher(url,{headers:{Range:"bytes="+p+"-"+(p+len-1)},signal,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer"});const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(res.headers.get("Content-Range")||"");if(res.status!==206||!match||+match[1]!==p||+match[2]!==p+len-1||+match[3]!==size){await res.body?.cancel();throw Error("El servidor no permite leer metadatos por rangos.");}const reader=res.body.getReader(),out=new Uint8Array(len);let off=0;try{for(;;){const {done,value}=await reader.read();if(done)break;if(off+value.length>len)throw Error("Rango excesivo.");out.set(value,off);off+=value.length;}}finally{await reader.cancel().catch(()=>{});}if(off!==len)throw Error("Rango incompleto.");return out;}
 if(/\.mp3$/i.test(file.name)){const h=await read(0,10);if(str(h,0,3)!=="ID3")return[];const len=10+sync(h,6);return len<=size&&len<=budget?id3(await read(0,len)):[];}
 if(!/\.(m4b|m4a|mp4)$/i.test(file.name))return[];
 for(let p=0,k=0;p+8<=size&&k<64;k++){const h=await read(p,Math.min(16,size-p));let len=u32(h,0),head=8;if(len===1){if(h.length<16)return[];len=u64(h,8);head=16;}if(!len)len=size-p;if(!Number.isSafeInteger(len)||len<head||p+len>size)return[];if(str(h,4,4)==="moov"){if(len-head>budget)return[];const b=await read(p+head,len-head),moov={start:0,end:b.length};const c=nero(b,atom(b,atom(b,moov,"udta"),"chpl")||atom(b,moov,"chpl"));return c.length?c:quicktime(b,moov,read);}p+=len;}return[];
}
const api={discover,nero,id3,atoms,clean};if(typeof module!=="undefined")module.exports=api;else root.NarratorChapters=api;
})(typeof window!=="undefined"?window:globalThis);
