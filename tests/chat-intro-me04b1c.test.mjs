import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { requiresWorkPreview, compatibleSearchPath } from '../src/utils/contactAdmissionME04B1C.js';
const require = createRequire(import.meta.url);
const { nextIntroPending } = require('../backend/src/services/chatIntroME04B1C.cjs');
const { admitNewContact, isSpaceId } = require('../backend/src/services/chatAdmission.cjs');
const read = p => readFileSync(new URL('../'+p,import.meta.url),'utf8');
const requester='11111111-1111-4111-8111-111111111111', owner='22222222-2222-4222-8222-222222222222', space='33333333-3333-4333-8333-333333333333', chatId='44444444-4444-4444-8444-444444444444';
const state={requester_id:requester,owner_id:owner,intro_pending:false};
test('new requester can send one introduction; owner reply accepts; then both can chat',()=>{
 assert.equal(nextIntroPending({chat:state,senderId:requester,hasMessages:false}),true);
 assert.throws(()=>nextIntroPending({chat:{...state,intro_pending:true},senderId:requester,hasMessages:true}),{status:409,code:'CONTACT_AWAITING_REPLY'});
 assert.equal(nextIntroPending({chat:{...state,intro_pending:true},senderId:owner,hasMessages:true}),false);
 assert.equal(nextIntroPending({chat:state,senderId:requester,hasMessages:true}),false);
});
test('old conversations and an owner initiating an empty chat are unaffected',()=>{
 for(const senderId of [requester,owner]) assert.equal(nextIntroPending({chat:state,senderId,hasMessages:true}),false);
 assert.equal(nextIntroPending({chat:state,senderId:owner,hasMessages:false}),false);
});
test('pending marker survives hiding or deletion of intro',()=>{
 for(const hasMessages of [false,true]) assert.throws(()=>nextIntroPending({chat:{...state,intro_pending:true},senderId:requester,hasMessages}),{code:'CONTACT_AWAITING_REPLY'});
});
function fixture({agent=false,history=false,blocked=false}={}) {
 const listing={id:space,owner_id:owner,listing_type:agent?'wanted':'offer',status:'active',legal_hold:false,owner_active:true,owner_is_approved_agent:false,agency_network_consent:true,category:'parking'};
 const users = id => ({id,account_type:id===requester&&agent?'agent':'user',agency_status:id===requester&&agent?'approved':'none',is_active:true});
 const chat={...state,id:chatId,space_id:space,chat_type:agent?'agency':'personal',legal_mode:'active',moderation_mode:'active'};
 const messages=history?[{id:'previous',sender_id:requester}]:[];
 const calls=[];
 const result=rows=>({rows});
 async function query(sql,args=[]) {
  calls.push([sql,args]);
  if (/^\s*(ALTER|CREATE|DO\s|INSERT INTO legal_system_settings)/.test(sql)) return result([]);
  if(sql.startsWith('SELECT owner_id FROM spaces'))return result([listing]);
  if(sql.includes('FROM users WHERE id=$1'))return result([users(args[0])]);
  if(sql.includes('WHERE s.id=$1'))return result([listing]);
  if(sql.includes('SELECT c.id FROM chats'))return result(history?[{id:chatId}]:[]);
  if(sql.includes('to_regclass'))return result([{ready:false}]);
  if(sql.includes('WHERE s.owner_id=$1'))return result([]);
  if(sql.includes('LEFT JOIN LATERAL'))return result([chat]);
  if(sql.includes('pg_advisory_xact_lock'))return result([]);
  if(sql.includes('SELECT space_id, owner_id, requester_id, chat_type'))return result([chat]);
  if(sql.includes('SELECT 1 FROM messages'))return result(messages.length?[{}]:[]);
  if(sql.includes('SELECT legal_mode, moderation_mode, intro_pending FROM chats'))return result([chat]);
  if(sql.includes('SELECT global_chat_mode'))return result([{global_chat_mode:'active'}]);
  if(sql.includes('INSERT INTO messages')) {const row={id:args[0],chat_id:args[1],sender_id:args[2],text:args[3]};messages.push(row);return result([row]);}
  if(sql.includes('UPDATE chats SET updated_at=NOW(), intro_pending=$2')){chat.intro_pending=args[1];return result([]);}
  throw Error('unexpected SQL '+sql);
 }
 // Serialize test transactions to model the existing database advisory lock; no live PostgreSQL in this test.
 let tail=Promise.resolve();
 const transaction=(_pool,fn)=>{const p=tail.then(()=>fn(query));tail=p.catch(()=>{});return p;};
 const module={exports:{}};
 const deps={crypto:require('node:crypto'),'../db/pool':{query,pool:{}},'../services/agencyContactME04B.cjs':{withAgencyContactTransaction:transaction},'../services/chatAdmission.cjs':{admitNewContact,isSpaceId},'../services/chatIntroME04B1C.cjs':{nextIntroPending},'../services/trustSafety.service':{ensureTrustSafetySchema:async()=>{},getBlockStatus:async()=>({blocked})},'../services/chatLifecycleCM03.service':{}};
 runInNewContext(read('backend/src/controllers/chats.controller.js'),{module,require:key=>{assert.ok(key in deps,key);return deps[key];},console:{error(){}}});
 async function invoke(fn,sender=requester,override={}) {
  const req={user:users(sender),params:{id:chatId,spaceId:space},query:{chatType:agent?'agency':'personal'},body:{text:'hello'},app:{get:()=>null},...override};
  const res={code:200,headers:{},set(k,v){this.headers[k]=v;},status(c){this.code=c;return this;},json(data){this.data=data;return this;}};
  await module.exports[fn](req,res);return res;
 }
 return {invoke,chat,messages,calls};
}
test('actual send handler: one intro across simultaneous attempts, reply unlocks',async()=>{
 const f=fixture();const results=await Promise.all([f.invoke('send'),f.invoke('send')]);assert.deepEqual(results.map(r=>r.code).sort(),[201,409]);assert.equal(f.messages.length,1);assert.equal(f.chat.intro_pending,true);
 assert.equal((await f.invoke('legalStatus')).data.introPending,true);
 assert.equal((await f.invoke('send',owner)).code,201);assert.equal(f.chat.intro_pending,false);assert.equal((await f.invoke('send')).code,201);
});
test('actual send handler: existing history remains open, blocked pair still denied',async()=>{
 const old=fixture({history:true});assert.equal((await old.invoke('send')).code,201);assert.equal(old.chat.intro_pending,false);
 const blocked=fixture({blocked:true});assert.equal((await blocked.invoke('send')).code,403);assert.equal(blocked.messages.length,0);
});
test('actual preview: denied agent with no compatible file; no chat or credit write',async()=>{
 const f=fixture({agent:true});const r=await f.invoke('contactPreview');assert.equal(r.code,403);assert.equal(r.data.code,'AGENCY_CONTACT_DENIED');assert.equal(r.headers['Cache-Control'],'no-store');assert.ok(!f.calls.some(([s])=>/INSERT INTO chats|INSERT INTO messages|UPDATE agency_network/.test(s)));
});
test('actual preview: established work history is available, invalid IDs rejected',async()=>{
 const f=fixture({agent:true,history:true});const r=await f.invoke('contactPreview');assert.equal(r.code,200);assert.equal(r.data.existingChatId,chatId);
 assert.equal((await f.invoke('contactPreview',requester,{params:{spaceId:'bad'}})).code,400);
});
test('work preview only on active demand for agents, all nine categories get filtered supply link',()=>{
 const u={uid:requester,accountType:'agent'};for(const category of ['parking','storage','warehouse','shop','land','garden','villa','residential','other']){
  const l={ownerId:owner,status:'active',listingType:'wanted',category,city:'شهرضا'};assert.equal(requiresWorkPreview(u,l),true);assert.equal(requiresWorkPreview({...u,accountType:'user'},l),false);assert.equal(requiresWorkPreview(u,{...l,listingType:'offer'}),false);assert.equal(requiresWorkPreview(u,{...l,ownerId:requester}),false);assert.equal(requiresWorkPreview(u,{...l,status:'rented'}),false);
  const params=new URL(compatibleSearchPath(l),'https://example.test').searchParams;assert.equal(params.get('category'),category);assert.equal(params.get('city'),'شهرضا');assert.equal(params.get('listingType'),'offer');
 }
});
test('migration additive, preview authenticated and independently limited, UI wired',()=>{
 assert.match(read('backend/src/db/chat-intro-me04b1c.sql'),/ADD COLUMN IF NOT EXISTS intro_pending BOOLEAN NOT NULL DEFAULT FALSE/);
 const routes=read('backend/src/routes/chats.routes.js');assert.ok(routes.indexOf('router.use(requireAuth)')<routes.indexOf('router.get("/admission/:spaceId"'));
 assert.match(routes,/"\/admission\/:spaceId", contactPreviewRateLimit, controller.contactPreview/);
 const details=read('src/pages/ParkingDetails.jsx');assert.match(details,/needsWorkPreview && !currentPreview\?\.allowed/);assert.match(details,/getContactPreview\(id, abort.signal\)/);assert.match(details,/compatibleSearchPath\(parking\)/);
 const catalog=read('src/pages/parking.jsx');assert.match(catalog,/searchParams.get\("city"\)/);assert.match(catalog,/searchParams.get\("listingType"\)/);
 const chat=read('src/pages/Chat.jsx');assert.match(chat,/chatBlocked \|\| awaitingReply/);assert.match(chat,/setIntroPending\(status.introPending === true\)/);
});
