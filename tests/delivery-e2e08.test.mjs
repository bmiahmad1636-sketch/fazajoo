import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createTimeline, watchVisibleMessages } from "../src/utils/chatTimelineE2E08.js";
import { beginSubmission, confirmed, retryMessage } from "../src/utils/submissionE2E08.js";
import receipts from "../backend/src/services/submissionE2E08.cjs";

const check = (name, fn) => test("E2E08 " + name, fn);
function message(id, change={}) {
  return {id:String(id), chatId:"room", createdAt:new Date(1000*id).toISOString(),
    senderId:"speaker", text:"message "+id, ...change};
}
function timeline() {
  let items=[];
  const chat=createTimeline("room", rows=>{items=rows;});
  return {chat, items:()=>items, ids:()=>items.map(x=>x.id)};
}

check("a delayed history preserves incoming replies in order",()=>{
  const {chat,ids}=timeline(), start=chat.begin();
  chat.message(message(3));chat.history(start,[message(1),message(2)]);
  assert.deepEqual(ids(),["1","2","3"]);
});
check("overlapping history, live delivery and POST confirmation render once",()=>{
  const {chat,ids}=timeline(), start=chat.begin();
  chat.message(message(1));chat.history(start,[message(1)]);chat.message(message(1));
  assert.deepEqual(ids(),["1"]);
});
check("no event or history row crosses conversation boundaries",()=>{
  const {chat,ids}=timeline(), start=chat.begin();
  chat.message(message(2,{chatId:"away"}));chat.history(start,[message(1,{chatId:"away"})]);
  assert.deepEqual(ids(),[]);
});
check("late response from an earlier refresh is ignored",()=>{
  const {chat,ids}=timeline(), a=chat.begin(), b=chat.begin();
  chat.history(b,[message(3)]);chat.history(a,[message(2)]);
  assert.deepEqual(ids(),["3"]);
});
check("rejoin fills the missing interval and accepts later live events",()=>{
  const {chat,ids}=timeline();
  chat.message(message(1));const back=chat.begin();chat.message(message(3));
  chat.history(back,[message(1),message(2)]);chat.message(message(4));
  assert.deepEqual(ids(),["1","2","3","4"]);
});
check("a fresh history can remove a message hidden on another device",()=>{
  const {chat,ids}=timeline();chat.message(message(1));chat.history(chat.begin(),[]);
  assert.deepEqual(ids(),[]);
});
check("an in-flight response cannot restore a locally hidden row",()=>{
  const {chat,ids}=timeline(), a=chat.begin();
  chat.message(message(1));chat.hide("1");chat.history(a,[message(1)]);chat.message(message(1));
  assert.deepEqual(ids(),[]);
});
check("deletion arriving before history redacts late copies",()=>{
  const {chat,items}=timeline(), a=chat.begin();chat.remove("1","today");
  chat.history(a,[message(1)]);chat.message(message(1));
  assert.equal(items()[0].deletedForAllAt,"today");assert.equal(items()[0].text,"این پیام حذف شده است");
});
check("a live echo cannot undo a deletion in the snapshot",()=>{
  const {chat,items}=timeline();
  chat.history(chat.begin(),[message(1,{deletedForAllAt:"deleted"})]);chat.message(message(1));
  assert.equal(items()[0].text,"این پیام حذف شده است");
});
check("read acknowledgements cover specified rows only",()=>{
  const {chat,items}=timeline();chat.history(chat.begin(),[message(1),message(2)]);
  chat.receipt(["2"],"now");chat.receipt(undefined,"later");
  assert.deepEqual(items().map(m=>m.readAt),[null,"now"]);
});
check("a receipt arriving before its message survives a late response",()=>{
  const {chat,items}=timeline(),start=chat.begin();
  chat.receipt(["1"],"read");chat.message(message(1));chat.history(start,[message(1)]);
  assert.equal(items()[0].readAt,"read");
});

function visibility() {
  const events=new Map(), seen=[];
  let frame;
  const listen={
    addEventListener:(k,fn)=>events.set(k,fn),
    removeEventListener:(k,fn)=>{if(events.get(k)===fn) events.delete(k);}
  };
  const doc={...listen,hidden:false,defaultView:{...listen,innerWidth:375,innerHeight:667,
    requestAnimationFrame:fn=>{frame=fn;return 1;},cancelAnimationFrame:()=>{frame=null;}}};
  const rect=(top,bottom)=>({top,bottom,left:2,right:340,height:bottom-top,width:338});
  const el=(id,y)=>({dataset:{unreadId:id},isConnected:true,getBoundingClientRect:()=>rect(y,y+40)});
  const rows=[el("middle",260),el("above",100),el("below",600),el("partial",195),el("gone",315)];
  rows[4].isConnected=false;
  const pane={ownerDocument:doc,querySelectorAll:()=>rows,getBoundingClientRect:()=>rect(200,510)};
  const stop=watchVisibleMessages(pane,async ids=>seen.push(ids));
  return {seen,doc,rows,events,stop,paint:()=>frame?.()};
}
check("visible receipts exclude off-screen and detached rows",()=>{
  const {seen,paint,stop}=visibility();paint();assert.deepEqual(seen,[["middle","partial"]]);stop();
});
check("a row already acknowledged between render and paint never sends a null ID",()=>{
  const {rows,paint,seen,stop}=visibility();
  delete rows[0].dataset.unreadId;
  paint();assert.deepEqual(seen,[["partial"]]);stop();
});
check("hidden tab waits for visibility before acknowledging",()=>{
  const {doc,paint,seen,events,stop}=visibility();doc.hidden=true;paint();assert.deepEqual(seen,[]);
  doc.hidden=false;events.get("visibilitychange")();paint();assert.equal(seen.length,1);stop();
});
check("leaving before paint cancels reads and removes handlers",()=>{
  const {events,paint,seen,stop}=visibility();stop();paint();assert.deepEqual(seen,[]);assert.equal(events.size,0);
});
check("scroll and focus do not repeat pending read requests",()=>{
  const {seen,paint,events,stop}=visibility();paint();events.get("scroll")();paint();events.get("focus")();paint();
  assert.equal(seen.length,1);stop();
});

check("retry reuses an attempt and success permits an intentional identical post",()=>{
  const ref={}, a=beginSubmission(ref,"A","سلام");
  assert.ok(receipts.valid(a.id));
  assert.equal(beginSubmission(ref,"A","سلام"),a);
  confirmed(ref,a);assert.notEqual(beginSubmission(ref,"A","سلام").id,a.id);
});
check("a new photo or listing edit starts a new submission",()=>{
  const ref={}, body={title:"شهرضا",images:["1"]};
  const first=beginSubmission(ref,"user",body);
  assert.equal(beginSubmission(ref,"user",structuredClone(body)),first);
  body.images.push("2");
  assert.notEqual(beginSubmission(ref,"user",body).id,first.id);
});
check("a prior acknowledgement cannot clear the new conversation attempt",()=>{
  const ref={}, a=beginSubmission(ref,"first","سلام"), b=beginSubmission(ref,"second","سلام");
  assert.notEqual(a.id,b.id);confirmed(ref,a);assert.equal(ref.current,b);
});
check("network failure uses Persian guidance and preserves validation reasons",()=>{
  assert.match(retryMessage(new Error("Failed to fetch")),/پاسخ سرور/);
  assert.equal(retryMessage(new Error("مدت اجاره را مشخص کنید")),"مدت اجاره را مشخص کنید");
});
check("invalid submission identifiers cannot issue SQL",async()=>{
  for (const key of ["",[],{},null," ",randomUUID()+"x"]) {
    await assert.rejects(receipts.reserve(()=>assert.fail(),randomUUID(),"space",key,{},randomUUID()),{status:400});
  }
});
check("fingerprints ignore object order, preserve arrays, and never store a raw draft",async()=>{
  const args=[];
  const run=async (_sql,values)=>{args.push(values);return {rowCount:1};};
  const key=randomUUID(), actor=randomUUID(), a={a:1,b:[1,2],title:"private"};
  for(const payload of [a,{title:"private",b:[1,2],a:1},{...a,b:[2,1]}])
    await receipts.reserve(run,actor,"space",key,payload,randomUUID());
  assert.deepEqual(args[0][3],args[1][3]);assert.notDeepEqual(args[0][3],args[2][3]);
  assert.equal(args[0][3].length,32);assert.ok(!JSON.stringify(args).includes("private"));
});

// Import the actual service with in-memory transports to test subscription lifecycle.
async function transport() {
  const events=new Map(), sends=[], posts=[];
  const socket={
    connected:false, connect(){}, disconnect(){}, timeout(){return this;},
    on(k,fn){events.set(k,fn);},off(k,fn){if(events.get(k)===fn)events.delete(k);},
    emit(...args){sends.push(args);}
  };
  const source=readFileSync(new URL("../src/services/chatService.js",import.meta.url),"utf8")
    .replace(/^import .*;$/gm,"");
  const key="js"+randomUUID().replaceAll("-","");
  globalThis[key]={socket,posts};
  const body=`const {socket:mockSocket,posts}=globalThis.${key};const API_SERVER_URL="",API_BASE_URL="",io=()=>mockSocket,getAuthToken=()=>"test";
  const fetch=async (url,options)=>{posts.push({url,body:JSON.parse(options.body)});return {ok:true,json:async()=>({ok:true,message:{}})}};
  ${source}`;
  try {
    const api=await import("data:text/javascript;base64,"+Buffer.from(body).toString("base64"));
    return {events,sends,posts,api,socket};
  } finally {delete globalThis[key];}
}
check("every successful connection joins once and resync waits for admission",async()=>{
  const {api,socket,events,sends}=await transport();
  let joined=0;
  const stop=api.subscribeChat("c",{onJoined:()=>joined++});
  assert.equal(sends.length,0);
  socket.connected=true;events.get("connect")();
  assert.equal(joined,0);assert.deepEqual(sends[0].slice(0,2),["chat:join","c"]);
  sends[0][2](null,true);assert.equal(joined,1);
  socket.connected=false;events.get("disconnect")();
  socket.connected=true;events.get("connect")();
  sends[0][2](null,true);assert.equal(joined,1);
  sends[1][2](null,true);assert.equal(joined,2);
  stop();assert.equal(events.size,0);assert.deepEqual(sends.at(-1),["chat:leave","c"]);
});
check("foreign socket messages, receipts, deletions and sends are ignored",async()=>{
  const {api,events}=await transport();
  const got=[], record=payload=>got.push(payload.chatId);
  const stop=api.subscribeChat("current",{onMessage:record,onRead:record,onDeleted:record,onConfirmed:record});
  for(const k of ["chat:message","chat:read","chat:deleted","chat:confirmed"]){
    events.get(k)({chatId:"old"});events.get(k)({chatId:"current"});
  }
  stop();assert.deepEqual(got,Array(4).fill("current"));
});
check("wire contract carries the action ID and only selected read IDs",async()=>{
  const {api,posts}=await transport();
  const id=randomUUID();await api.sendMessage("c","سلام",id);await api.markChatRead("c",["m"]);
  assert.deepEqual(posts,[{url:"/chats/c/messages",body:{text:"سلام",submissionId:id}},
    {url:"/chats/c/read",body:{messageIds:["m"]}}]);
});
