import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {writeParkingRequestDetails} from '../src/utils/parkingRequestDetails.js';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';
import {collaborationCandidates} from '../src/utils/agencyCollaborationME04B2.js';
import {buildAgencyDashboardME04} from '../src/utils/agencyMatchME04.js';
const require=createRequire(import.meta.url);
const {validatePair,propose,decide,list,authorizeAccepted}=require('../backend/src/services/agencyCollaborationME04B2.cjs');
const {authorizeAgencyContact}=require('../backend/src/services/agencyContactME04B.cjs');
const uuid=n=>`${String(n).padStart(8,'0')}-0000-4000-8000-000000000000`;
const [a,b,c,rid,oid,pid,cid]=[1,2,3,4,5,6,7].map(uuid);
const common={category:'parking',city:'شهرضا',status:'active',area:100,price:'900',price_type:'daily',owner_active:true,owner_is_approved_agent:true,agency_network_consent:true,legal_hold:false};
const request={...common,id:rid,owner_id:a,listing_type:'wanted',title:'درخواست آزمایشی',description:writeParkingRequestDetails({rentalTerm:'short',shortRateUnit:'day',maxBudgetRial:'1000',maxSecurityHoldRial:'',minArea:'80',maxArea:'150',cover:'covered',access:'anytime'},'car','')};
const offer={...common,id:oid,owner_id:b,listing_type:'offer',title:'عرضه آزمایشی',space_attributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:'900',vehicleUsage:'both',cover:'covered',access:'anytime'})};
const user=(actor,extra={})=>({id:actor,account_type:'agent',agency_status:'approved',is_active:true,...extra});
const p={id:pid,request_space_id:rid,offer_space_id:oid,request_owner_id:a,offer_owner_id:b,proposer_id:a,status:'pending',expired:false,chat_id:null};
const unblock=async()=>({blocked:false});
function fixture(opts={}) {
 const calls=[];
 const rows=opts.pair||[request,offer];
 let proposal=opts.proposal===undefined?{...p}:opts.proposal;
 let chat=opts.chat||null;
 const result=rows=>({rows,rowCount:rows.length});
 async function query(sql,args=[]) {
  sql=String(sql).replace(/\s+/g,' ').trim();calls.push([sql,args]);
  if(sql.includes('FROM users WHERE'))return result([user(args[0],opts.user)]);
  if(sql.includes('s.id=ANY'))return result(rows);
  if(sql.includes('WHERE s.id=$1'))return result(rows.filter(s=>s.id===args[0]));
  if(sql.includes('global_chat_mode'))return result([{global_chat_mode:opts.legal||'active'}]);
  if(sql.includes('to_regclass'))return result([{ready:opts.ready!==false}]);
  if(sql.startsWith('SELECT 1 FROM agency_collaborations'))return result(proposal?.status==='accepted'&&proposal.chat_id?[{}]:[]);
  if(sql.startsWith('SELECT p.offer_space_id'))return result(proposal?.status==='accepted'&&proposal.chat_id&&(!args[3]||args[3]===proposal.chat_id)?[{offer_space_id:proposal.offer_space_id}]:[]);
  if(sql.startsWith('SELECT *,'))return result(proposal&&[proposal.request_owner_id,proposal.offer_owner_id].includes(args[1])?[proposal]:[]);
  if(sql.startsWith('SELECT p.*,'))return result(proposal&&[proposal.request_owner_id,proposal.offer_owner_id].includes(args[0])?[proposal]:[]);
  if(sql.startsWith('INSERT INTO agency_collaborations')){if(proposal)return result([]);proposal={...p,id:args[0],proposer_id:args[5]};return result([{id:args[0]}]);}
  if(sql.startsWith('INSERT INTO chats')){if(chat)return result([]);chat={id:args[0],space_id:args[1],owner_id:args[2],requester_id:args[3],legal_mode:'active',moderation_mode:'active',legal_hold:false};return result([chat]);}
  if(sql.startsWith('SELECT id,legal_mode'))return result(chat?[chat]:[]);
  if(sql.startsWith('UPDATE agency_collaborations')){proposal={...proposal,status:args[1],chat_id:args[2]};return result([]);}
  throw Error('unexpected SQL '+sql);
 }
 return {query,calls,block:async()=>({blocked:opts.blocked===true}),get proposal(){return proposal},get chat(){return chat}};
}
const camel=s=>({...s,ownerId:s.owner_id,listingType:s.listing_type,priceType:s.price_type,spaceAttributes:s.space_attributes,agencyNetworkConsent:s.agency_network_consent,ownerIsApprovedAgent:s.owner_is_approved_agent===true&&s.owner_active===true,legalHold:s.legal_hold});
test('real engine: eligible parking collaboration and both directions, no third party',async()=>{
 for(const actor of [a,b])assert.equal((await validatePair(request,offer,actor)).eligible,true);
 await assert.rejects(validatePair(request,offer,c),{status:403});
 const inputs=[camel(request),camel(offer),camel(offer)];assert.equal(collaborationCandidates(inputs,a).length,1);assert.equal(collaborationCandidates(inputs,b).length,1);assert.equal(collaborationCandidates(inputs,c).length,0);
 assert.equal(buildAgencyDashboardME04({parkings:inputs,currentUser:{uid:c}}).networkOpportunities.length,0);
});
test('no collaboration with ordinary, revoked, inactive, legal-held or nonconsenting listing',async()=>{for(const bad of [{owner_is_approved_agent:false},{owner_active:false},{status:'rented'},{legal_hold:true},{agency_network_consent:false},{owner_id:a},{listing_type:'wanted'}]){await assert.rejects(validatePair(request,{...offer,...bad},a),{status:403});assert.equal(collaborationCandidates([camel(request),camel({...offer,...bad})],a).length,0);}});
test('stale or uncertain fit refused by authoritative engine',async()=>{for(const bad of [{city:'اصفهان'},{category:'storage'},{space_attributes:{}},{space_attributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:'1100',vehicleUsage:'both',cover:'covered',access:'anytime'})}])await assert.rejects(validatePair(request,{...offer,...bad},a),{status:409});});
test('proposal uses stored owners, no quota or chat writes before acceptance',async()=>{for(const actor of [a,b]){const f=fixture({proposal:null});assert.ok((await propose(f.query,actor,rid,oid,f.block)).id);assert.equal(f.proposal.proposer_id,actor);assert.equal(f.chat,null);assert.ok(f.calls.every(([q])=>!/(agency_network_|wallet_|INSERT INTO chats)/.test(q.replace(/s.agency_network_consent/g,''))));}});
test('duplicate and invalid ids do not create a second proposal',async()=>{const f=fixture();await assert.rejects(propose(f.query,b,rid,oid,f.block),{status:409});await assert.rejects(propose(f.query,a,'bad',oid,f.block),{status:400});assert.equal(f.chat,null);});
test('blocked, suspended, nonparticipant or legal freeze prevent proposal',async()=>{for(const [opts,actor,status] of [[{blocked:true},a,403],[{user:{is_active:false}},a,403],[{user:{agency_status:'rejected'}},a,403],[{},c,403],[{legal:'stopped'},a,423]]){const f=fixture({...opts,proposal:null});await assert.rejects(propose(f.query,actor,rid,oid,f.block),{status});assert.equal(f.proposal,null);}});
test('only recipient accepts and creates canonical existing agency chat in same service transaction',async()=>{for(const proposer of [a,b]){const f=fixture({proposal:{...p,proposer_id:proposer}});const recipient=proposer===a?b:a;await assert.rejects(decide(f.query,proposer,pid,'accept',f.block),{status:403});const result=await decide(f.query,recipient,pid,'accept',f.block);assert.equal(result.status,'accepted');assert.equal(f.chat.owner_id,a);assert.equal(f.chat.requester_id,b);assert.equal(f.chat.space_id,rid);assert.equal(f.proposal.chat_id,f.chat.id);assert.ok(f.calls.some(([q])=>q.includes('FOR UPDATE')));await assert.rejects(decide(f.query,recipient,pid,'accept',f.block),{status:409});}});
test('reject or cancel creates no chat, only relevant actor may decide',async()=>{for(const [actor,action] of [[a,'cancel'],[b,'reject']]){const f=fixture();assert.equal((await decide(f.query,actor,pid,action,f.block)).status,action==='cancel'?'cancelled':'rejected');assert.equal(f.chat,null);await assert.rejects(decide(f.query,b,pid,'accept',f.block),{status:409});}const f=fixture();await assert.rejects(decide(f.query,c,pid,'accept',f.block),{status:404});await assert.rejects(decide(f.query,b,pid,'cancel',f.block),{status:403});});
test('acceptance revalidates consent, expiry, ownership, block and fit',async()=>{for(const opts of [{proposal:{...p,expired:true}},{pair:[request,{...offer,agency_network_consent:false}]},{pair:[request,{...offer,owner_id:c}]},{pair:[request,{...offer,city:'اصفهان'}]},{blocked:true}]){const f=fixture(opts);await assert.rejects(decide(f.query,b,pid,'accept',f.block));assert.equal(f.chat,null);assert.equal(f.proposal.status,'pending');}});
test('existing chat reused; legal-restricted history not bypassed',async()=>{const existing={id:cid,legal_mode:'active',moderation_mode:'active',legal_hold:false};const f=fixture({chat:existing});assert.equal((await decide(f.query,b,pid,'accept',f.block)).chatId,cid);for(const extra of [{legal_mode:'stopped'},{moderation_mode:'stopped'},{legal_hold:true}]){const g=fixture({chat:{...existing,...extra}});await assert.rejects(decide(g.query,b,pid,'accept',g.block),{status:423});assert.equal(g.proposal.status,'pending');}});
test('actual work admission: proposal alone not sufficient; accepted exact pair allows first contact',async()=>{const pending=fixture();await assert.rejects(authorizeAgencyContact({user:user(b),spaceId:rid,query:pending.query}),{status:403});const accepted=fixture({proposal:{...p,status:'accepted',chat_id:cid}});assert.equal(await authorizeAgencyContact({user:user(b),spaceId:rid,query:accepted.query}),'accepted-collaboration');const missing=fixture({ready:false,proposal:{...p,status:'accepted',chat_id:cid}});await assert.rejects(authorizeAgencyContact({user:user(b),spaceId:rid,query:missing.query}),{status:403});});
test('accepted grant fails closed for stale pair, absent chat link or wrong side',async()=>{for(const opts of [{proposal:{...p,status:'accepted',chat_id:null}},{proposal:{...p,status:'accepted',chat_id:cid},pair:[request,{...offer,legal_hold:true}]}]){const f=fixture(opts);assert.equal(await authorizeAccepted({query:f.query,user:user(b),target:request}),false);}const f=fixture();assert.equal(await authorizeAccepted({query:f.query,user:user(a),target:offer}),false);});
test('listing only exposes participant DTO and hides private fields and pending chat id',async()=>{const f=fixture({proposal:{...p,phone:'private',national_code:'private',chat_id:cid,expired:true}});const items=await list(f.query,a);assert.equal(items.length,1);assert.equal(items[0].status,'expired');assert.equal(items[0].chatId,null);assert.ok(!JSON.stringify(items).includes('private'));assert.deepEqual(await list(f.query,c),[]);});
test('route mounted behind existing authentication and rate limiter; additive schema, protected page',()=>{const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');const mount=read('backend/src/routes/agency.routes.js');assert.ok(mount.indexOf('router.use(requireAuth)')<mount.indexOf('router.use("/collaboration"'));const routes=read('backend/src/routes/agencyCollaborationME04B2.routes.js');assert.match(routes,/router.post\('\/',limiter/);assert.match(routes,/withAgencyContactTransaction\(pool/);assert.match(read('backend/src/db/agency-collaboration-me04b2.sql'),/UNIQUE \(request_space_id, offer_space_id\)/);assert.doesNotMatch(read('backend/src/db/agency-collaboration-me04b2.sql'),/DROP TABLE|ALTER TABLE|DELETE FROM/);assert.match(read('src/App.jsx'),/path="\/agency\/collaboration"[\s\S]*?<AgentRoute/);assert.match(read('src/pages/AgencyCollaborationME04B2.jsx'),/conversationId=\$\{p.chatId\}/);});

test('linked empty collaboration cannot become ordinary work admission after peer loses approval',async()=>{const f=fixture({proposal:{...p,status:'accepted',chat_id:cid},pair:[{...request,owner_is_approved_agent:false},offer]});await assert.rejects(authorizeAgencyContact({user:user(b),spaceId:rid,chatId:cid,query:f.query}),{status:403});});

test('accepted grant cannot activate a different empty chat for the same pair',async()=>{const f=fixture({proposal:{...p,status:'accepted',chat_id:cid}});assert.equal(await authorizeAccepted({query:f.query,user:user(b),target:request,chatId:cid}),true);assert.equal(await authorizeAccepted({query:f.query,user:user(b),target:request,chatId:uuid(8)}),false);});
