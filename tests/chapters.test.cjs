const assert=require("node:assert/strict");
const {discover}=require("../chapters.js");
const atom=(t,b)=>{const a=Buffer.alloc(8);a.writeUInt32BE(b.length+8);a.write(t,4);return Buffer.concat([a,b]);};
const c=(s,title)=>{const t=Buffer.from(title),b=Buffer.alloc(9);b.writeBigUInt64BE(BigInt(s*10000000));b[8]=t.length;return Buffer.concat([b,t]);};
const nero=atom("moov",atom("udta",atom("chpl",Buffer.concat([Buffer.from([1,0,0,0,0,0,0,0,2]),c(0,"Introducción"),c(15,"Capítulo 2")]))));
const mp4=Buffer.concat([atom("ftyp",Buffer.from("M4B ")),atom("mdat",Buffer.alloc(100000)),nero]);
const frame=(name,b)=>{const h=Buffer.alloc(10);h.write(name);h.writeUInt32BE(b.length,4);return Buffer.concat([h,b]);};
const ch=(s,title)=>{const time=Buffer.alloc(16);time.writeUInt32BE(s*1000);return frame("CHAP",Buffer.concat([Buffer.from("chapter\0"),time,frame("TIT2",Buffer.concat([Buffer.from([3]),Buffer.from(title)]))]));};
const frames=Buffer.concat([ch(0,"Introducción"),ch(15,"Capítulo 2")]),h=Buffer.from([73,68,51,3,0,0,0,0,frames.length>>7,frames.length&127]),mp3=Buffer.concat([h,frames,Buffer.alloc(100000)]);
async function test(name,buf){let bytes=0;const actual=await discover("https://example.invalid",{name,size:buf.length},undefined,async(_,o)=>{const [,start,end]=/bytes=(\d+)-(\d+)/.exec(o.headers.Range);const b=buf.subarray(+start,+end+1);bytes+=b.length;return new Response(b,{status:206,headers:{"Content-Range":`bytes ${start}-${end}/${buf.length}`}});});assert.deepEqual(actual,[{seconds:0,title:"Introducción"},{seconds:15,title:"Capítulo 2"}]);assert.ok(bytes<1000);}
(async()=>{await test("x.m4b",mp4);await test("x.mp3",mp3);await assert.rejects(discover("https://example.invalid",{name:"x.mp3",size:1000},undefined,async()=>new Response("bad",{status:200})),/rangos/);console.log("PASS: MP4 and MP3 chapters, no full file download, invalid ranges rejected.");})().catch(e=>{console.error(e);process.exit(1);});
