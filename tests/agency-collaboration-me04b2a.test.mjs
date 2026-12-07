import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {writeParkingRequestDetails} from '../src/utils/parkingRequestDetails.js';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';
import {requiresWorkPreview,collaborationContactAction} from '../src/utils/contactAdmissionME04B1C.js';
const require=createRequire(import.meta.url);
const {admitNewContact,isWorkContact,isSpaceId}=require('../backend/src/services/chatAdmission.cjs');
const {nextIntroPending}=require('../backend/src/services/chatIntroME04B1C.cjs');
const {resolveCollaborationContact}=require('../backend/src/services/agencyCollaborationME04B2.cjs');
const uuid=n=>`${String(n).padStart(8,'0')}-0000-4000-8000-000000000000`;
const [a,b,c,rid,oid,pid,cid,oldid,rid2,cid2]=Array.from({length:10},(_,i)=>uuid(i+1));
const common={category:'parking',city:'شهرضا',status:'active',area:100,price:'900',price_type:'daily',owner_active:true,owner_is_approved_agent:true,agency_network_consent:true,legal_hold:false};
const request={...common,id:rid,owner_id:a,listing_type:'wanted',title:'درخواست',description:writeParkingRequestDetails({rentalTerm:'short',shortRateUnit:'day',maxBudgetRial:'1000',maxSecurityHoldRial:'',minArea:'80',maxArea:'150',cover:'covered',access:'anytime'},'car','')};
const offer={...common,id:oid,owner_id:b,listing_type:'offer',title:'عرضه',space_attributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:'900',vehicleUsage:'both',cover:'covered',access:'anytime'})};
const user=id=>({id,account_type:id===c?'user':'agent',agency_status:id===c?'none':'approved',is_active:true});
const pending={id:pid,request_space_id:rid,offer_space_id:oid,request_owner_id:a,offer_owner_id:b,proposer_id:a,status:'pending',expired:false,chat_id:null};
const accepted={...pending,status:'accepted',chat_id:cid,canonical_chat_id:cid,legal_mode:'active',moderation_mode:'active',legal_hold:false};
const canonical={id:cid,space_id:rid,owner_id:a,requester_id:b,chat_type:'agency',legal_mode:'active',moderation_mode:'active',legal_hold:false,intro_pending:false};
const personal={...canonical,id:oldid,space_id:oid,owner_id:b,requester_id:a,chat_type:'personal'};
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
function fixture({proposals=[pending],spaces=[request,offer],chats=[canonical,personal],history=[],blocked=false,ready=true}={}) {
 const calls=[],messages=[...history];chats=chats.map(x=>({...x}));
 const result=rows=>({rows,rowCount:rows.length});
 async function query(sql,args=[]) {
  sql=String(sql).replace(/\s+/g,' ').trim();calls.push([sql,args]);
  if (/^(ALTER|CREATE|DO\s|INSERT INTO legal_system_settings)/.test(sql))return result([]);
  if(sql.includes('FROM users WHERE id=$1'))return result([user(args[0])]);
  if(sql.includes('WHERE s.id=$1')||sql.startsWith('SELECT owner_id FROM spaces')||sql.startsWith('SELECT id, owner_id FROM spaces'))return result(spaces.filter(s=>s.id===args[0]));
  if(sql.includes('to_regclass'))return result([{ready}]);
  if(sql.includes('canonical_chat_id'))return result(proposals.filter(p=>(p.request_space_id===args[0]&&p.request_owner_id===args[1]&&p.offer_owner_id===args[2])||(p.offer_space_id===args[0]&&p.offer_owner_id===args[1]&&p.request_owner_id===args[2])));
  if(sql.includes('s.id=ANY'))return result(spaces.filter(s=>args[0].includes(s.id)));
  if(sql.includes('SELECT c.id FROM chats'))return result(chats.filter(x=>x.space_id===args[0]&&x.requester_id===args[1]&&x.owner_id===args[2]&&x.chat_type===args[3]&&messages.some(m=>m.chat_id===x.id)));
  if(sql.includes('LEFT JOIN LATERAL'))return result(chats.filter(x=>x.id===args[1]&&[x.owner_id,x.requester_id].includes(args[0])));
  if(sql.includes('pg_advisory_xact_lock'))return result([]);
  if(sql.includes('SELECT space_id, owner_id, requester_id, chat_type'))return result(chats.filter(x=>x.id===args[0]&&[x.owner_id,x.requester_id].includes(args[1])));
  if(sql.includes('SELECT 1 FROM messages'))return result(messages.filter(m=>m.chat_id===args[0]).slice(0,1));
  if(sql.includes('SELECT legal_mode, moderation_mode, intro_pending FROM chats'))return result(chats.filter(x=>x.id===args[0]));
  if(sql.includes('SELECT global_chat_mode'))return result([{global_chat_mode:'active'}]);
  if(sql.includes('INSERT INTO messages')) {const row={id:args[0],chat_id:args[1],sender_id:args[2],text:args[3]};messages.push(row);return result([row]);}
  if(sql.includes('UPDATE chats SET updated_at=NOW(), intro_pending=$2')){chats.find(x=>x.id===args[0]).intro_pending=args[1];return result([]);}
  if(sql.includes('INSERT INTO chats')){const row={id:args[3],space_id:args[0],requester_id:args[1],chat_type:args[2],owner_id:args[4]};chats.push(row);return result([row]);}
  throw Error('unexpected SQL '+sql);
 }
 const transaction=(_pool,fn)=>fn(query);
 const module={exports:{}};
 const deps={crypto:require('node:crypto'),'../db/pool':{query,pool:{}},'../services/agencyContactME04B.cjs':{withAgencyContactTransaction:transaction},'../services/chatAdmission.cjs':{admitNewContact,isSpaceId},'../services/chatIntroME04B1C.cjs':{nextIntroPending},'../services/trustSafety.service':{ensureTrustSafetySchema:async()=>{},getBlockStatus:async()=>({blocked})},'../services/chatLifecycleCM03.service':{}};
 const events=[];
 runInNewContext(read('backend/src/controllers/chats.controller.js'),{module,require:key=>{assert.ok(key in deps,key);return deps[key];},console:{error(){}}});
 async function invoke(fn,actor,spaceId=oid,chatId=cid,chatType='personal') {
  const req={user:user(actor),params:{id:chatId,spaceId},query:{chatType},body:{spaceId,chatType,text:'synthetic'},app:{get:()=>({to:room=>({emit:(event,data)=>events.push({room,event,data})})})}};
  const res={code:200,headers:{},set(k,v){this.headers[k]=v;},status(c){this.code=c;return this;},json(data){this.data=data;return this;}};
  await module.exports[fn](req,res);return res;
 }
 return {query,invoke,calls,events,messages,chats};
}
const sides=[[a,oid],[b,rid]];
for(const [actor,spaceId] of sides) {
 test(`peer ${spaceId}: both requested chat types blocked before acceptance`,async()=>{
  for(const proposals of [[],[pending],[{...pending,status:'rejected'}],[{...pending,status:'cancelled'}],[{...pending,expired:true}]]){
   const f=fixture({proposals});for(const type of ['personal','agency']){
    const r=await f.invoke('createOrGet',actor,spaceId,cid,type);assert.equal(r.code,403);assert.equal(r.data.code,'CONTACT_COLLABORATION_REQUIRED');
   }assert.ok(!f.calls.some(([s])=>s.includes('INSERT INTO chats')));assert.equal(f.events.length,0);
  }
 });
 test(`peer ${spaceId}: actual preview and create use same canonical chat after acceptance`,async()=>{
  const f=fixture({proposals:[accepted]});const p=await f.invoke('contactPreview',actor,spaceId);assert.equal(p.code,200);assert.equal(p.data.allowed,true);assert.equal(p.data.existingChatId,cid);assert.equal(p.data.canonicalSpaceId,rid);
  for(const type of ['personal','agency']){const r=await f.invoke('createOrGet',actor,spaceId,cid,type);assert.equal(r.code,201);assert.equal(r.data.chat.id,cid);assert.equal(r.data.chat.parkingId,rid);assert.equal(r.data.chat.chatType,'agency');}
  assert.ok(!f.calls.some(([s])=>s.includes('INSERT INTO chats')));
 });
}
test('preview distinguishes pending incoming/outgoing, no proposal and terminal states',async()=>{
 for(const [proposals,stateA,stateB] of [[[],'none','none'],[[pending],'outgoing','incoming'],[[{...pending,expired:true}],'expired','expired'],[[{...pending,status:'cancelled'}],'cancelled','cancelled'],[[{...pending,status:'rejected'}],'rejected','rejected']]){
  const f=fixture({proposals});for(const [actor,spaceId,state] of [[a,oid,stateA],[b,rid,stateB]]){const r=await f.invoke('contactPreview',actor,spaceId);assert.equal(r.code,200);assert.equal(r.data.allowed,false);assert.equal(r.data.collaboration,state);assert.equal(r.data.existingChatId,null);}
 }
});
test('empty personal chat cannot send either before or after acceptance; no message or inbox event',async()=>{
 for(const proposals of [[pending],[accepted]]) {const f=fixture({proposals});for(const actor of [a,b]){const r=await f.invoke('send',actor,oid,oldid);assert.equal(r.code,403);}assert.equal(f.messages.length,0);assert.equal(f.events.length,0);}
});
test('accepted canonical chat allows normal first and second sends, only one inbox event per recipient per message',async()=>{
 const f=fixture({proposals:[accepted]});for(const actor of [b,b,a]){const r=await f.invoke('send',actor,rid,cid);assert.equal(r.code,201);assert.equal(r.data.message.introPending,false);}
 assert.equal(f.messages.length,3);assert.ok(f.messages.every(m=>m.chat_id===cid));assert.equal(f.events.filter(e=>e.event==='inbox:changed'&&e.room===`user:${a}`).length,3);assert.ok(f.events.every(e=>(e.data.chatId||e.data.chat_id)===cid));
});
test('old personal history survives; new entry after acceptance still goes to canonical chat',async()=>{
 const f=fixture({proposals:[accepted],history:[{chat_id:oldid,sender_id:a}]});assert.equal((await f.invoke('send',b,oid,oldid)).code,201);assert.equal((await f.invoke('createOrGet',a,oid)).data.chat.id,cid);assert.equal(f.messages.length,2);
});
test('missing schema, stale fit, revoked consent, absent or restricted chat do not allow creation',async()=>{
 for(const opts of [{ready:false},{proposals:[{...accepted,canonical_chat_id:null}]},{proposals:[{...accepted,legal_mode:'stopped'}]},{spaces:[request,{...offer,agency_network_consent:false}]},{spaces:[request,{...offer,city:'اصفهان'}]},{blocked:true}]){const f=fixture({proposals:[accepted],...opts});for(const [actor,spaceId] of sides)assert.equal((await f.invoke('createOrGet',actor,spaceId)).code,403);}
});
test('multiple proposals require explicit selection; explicit canonical chat id only authorizes its own link',async()=>{
 const second={...accepted,id:uuid(20),request_space_id:rid2,chat_id:cid2,canonical_chat_id:cid2};const f=fixture({proposals:[accepted,second],spaces:[request,{...request,id:rid2},offer]});
 const p=await f.invoke('contactPreview',a,oid);assert.equal(p.data.collaboration,'multiple');assert.equal(p.data.allowed,false);assert.equal((await f.invoke('createOrGet',a,oid)).code,403);
 assert.equal((await resolveCollaborationContact({query:f.query,user:user(a),target:offer,chatId:cid2})).chatId,cid2);
 const mixed=fixture({proposals:[accepted,{...second,status:'pending',chat_id:null,canonical_chat_id:null}],spaces:[request,{...request,id:rid2},offer]});assert.equal((await mixed.invoke('contactPreview',a,oid)).data.collaboration,'multiple');
});
test('ordinary visitor can still start personal chat on approved agent offer',async()=>{const f=fixture();const r=await f.invoke('createOrGet',c,oid);assert.equal(r.code,201);assert.equal(r.data.chat.chatType,'personal');});
test('details use collaboration state for both sides, no arbitrary link or pending send',()=>{
 for(const listingType of ['wanted','offer']){const l={ownerId:b,listingType,status:'active',ownerIsApprovedAgent:true};assert.equal(requiresWorkPreview({uid:a,accountType:'agent'},l),true);assert.equal(requiresWorkPreview({uid:c,accountType:'user'},l),false);assert.equal(isWorkContact(user(a),listingType,'personal',true),true);}
 for(const state of ['none','outgoing','incoming','rejected','cancelled','expired','unavailable','multiple']){const action=collaborationContactAction(oid,{collaboration:state});assert.ok(action.href.startsWith('/agency/collaboration?spaceId='));assert.ok(!action.href.includes('/chat/'));}
 assert.equal(collaborationContactAction(oid,{collaboration:'accepted',allowed:true,existingChatId:cid,canonicalSpaceId:rid}).href,`/chat/${rid}?conversationId=${cid}&chatType=agency`);
 assert.ok(collaborationContactAction(oid,{collaboration:'accepted',allowed:true}).href.startsWith('/agency/collaboration'));
 assert.match(read('src/pages/ParkingDetails.jsx'),/needsWorkPreview && collaborationAction/);assert.match(read('src/pages/Chat.jsx'),/navigate\(`\/chat\/\$\{encodeURIComponent\(nextChat.parkingId\)/);
});
