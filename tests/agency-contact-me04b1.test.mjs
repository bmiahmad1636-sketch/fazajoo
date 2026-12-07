import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import { writeParkingRequestDetails } from '../src/utils/parkingRequestDetails.js';
import { writeWarehouseRequest } from '../src/utils/warehouseRequest.js';
import { writeShedRequest } from '../src/utils/shedRequest.js';
import { writeShopRequest } from '../src/utils/shopRequest.js';
import { writeLandRental } from '../src/utils/landRental.js';
import { writeGardenRequest } from '../src/utils/gardenRequest.js';
import { writeVillaRequest } from '../src/utils/villaRequest.js';
import { writeResidentialRequest } from '../src/utils/residentialRequest.js';
import { writeOtherRequest } from '../src/utils/otherRequest.js';
import { makeParkingAttributes } from '../src/utils/parkingOffer.js';
import { makeStorageAttributes } from '../src/utils/storageOffer.js';
import { makeIndustrialAttributes } from '../src/utils/industrialOffer.js';
import { makeShopAttributes } from '../src/utils/shopOffer.js';
import { makeLandAttributes } from '../src/utils/landOffer.js';
import { makeGardenAttributes } from '../src/utils/gardenOffer.js';
import { makeVillaAttributes } from '../src/utils/villaOffer.js';
import { makeResidentialAttributes } from '../src/utils/residentialOffer.js';
import { makeOtherAttributes } from '../src/utils/otherOffer.js';
const cases={
 parking:{write:m=>writeParkingRequestDetails(m,'car',''),make:makeParkingAttributes,r:{cover:'covered',access:'anytime'},o:{vehicleUsage:'both',cover:'covered',access:'anytime'}},
 storage:{write:m=>writeWarehouseRequest('',m),make:makeStorageAttributes,r:{purpose:'personal',spaceType:'indoor',access:'24h'},o:{spaceType:'indoor',allowedPurposes:['personal'],access:'24h'}},
 warehouse:{write:m=>writeShedRequest('',m),make:makeIndustrialAttributes,r:{spaceType:'shed',activity:'production',minHeight:'4',power:'three',powerCapacity:'20',access:'truck'},o:{spaceType:'shed',allowedActivities:['production'],heightM:'6',power:'both',powerCapacityKw:'30',vehicleAccess:'trailer'}},
 shop:{write:writeShopRequest,make:makeShopAttributes,r:{spaceType:'street',activity:'clothing',transferType:'rent'},o:{spaceType:'street',allowedActivities:['clothing'],transferType:'rent',floor:'ground'}},
 land:{write:writeLandRental,make:makeLandAttributes,r:{primaryPurpose:'parking',legalUse:'commercial',locationType:'urban'},o:{allowedPurposes:['parking'],legalUse:'commercial',locationType:'urban'}},
 garden:{write:writeGardenRequest,make:makeGardenAttributes,r:{purpose:'recreation',privacyRequired:true,waterPreference:'any'},o:{allowedPurposes:['recreation'],privacy:'private',gardenType:'recreational'}},
 villa:{write:writeVillaRequest,make:makeVillaAttributes,r:{accommodationType:'villa',guests:'4',minBedrooms:'2',amenities:['pool'],privacyRequired:true},o:{accommodationType:'villa',privacy:'private',availableStays:['daily']},details:{capacity:6,bedrooms:3,pool:true}},
 residential:{write:writeResidentialRequest,make:makeResidentialAttributes,r:{propertyType:'apartment',minBedrooms:'2',features:['elevator']},o:{},details:{propertyType:'apartment',bedrooms:3,elevator:true}},
 other:{write:writeOtherRequest,make:makeOtherAttributes,r:{requestText:'فضای اختصاصی برای نگهداری ابزار و تجهیزات'},o:{layout:'indoor'}}
};
function pair(c,term='short',rExtra={},oExtra={}){
 const x=cases[c],r={rentalTerm:term,shortRateUnit:'day',maxBudgetRial:'۱۰۰۰',maxSecurityHoldRial:'',financialMode:'deposit_rent',longRateUnit:'month',maxRentRial:'1000',maxDepositRial:'5000',minArea:'80',maxArea:'150',...x.r};
 const o={rentalTerm:term,shortRateUnit:'day',shortRateRial:'900',financialMode:'deposit_rent',longRateUnit:'month',longMonthlyRentRial:'900',longDepositRial:'4000',...x.o};
 if(c==='residential'){Object.assign(r,{shortRateUnit:'night',shortMaxBudgetRial:'1000',paymentType:'both',monthlyRent:'1000',deposit:'5000'});Object.assign(o,{shortRateUnit:'night'});}
 if(c==='garden'){Object.assign(r,{shortRateUnit:'daily',shortMaxBudgetRial:'1000',longFinancialMode:'deposit_rent',maxBudget:'1000',maxDeposit:'5000',seasonalMaxBudgetRial:'1000'});Object.assign(o,{shortRateUnit:'daily',depositRial:'4000',seasonalRateRial:'900'});}
 if(c==='villa'){Object.assign(r,{stayType:'daily',pricePeriod:term==='long'?'monthly':'daily',maxBudget:'1000',maxDeposit:term==='long'?'5000':''});}
 if(c==='other'){Object.assign(r,{pricePeriod:'daily',maxBudget:'1000',maxMonthlyRentRial:'1000'});Object.assign(o,{shortRateUnit:'daily'});}
 Object.assign(r,rExtra);Object.assign(o,oExtra);
 const base={category:c,city:'شهرضا',status:'active',area:100,price:'900',priceType:'daily'};
 const details={...x.details,monthlyRent:term==='long'?'900':'',deposit:term==='long'?'4000':''};
 return [{...base,id:'r',ownerId:'u',listingType:'wanted',description:x.write(r)},{...base,id:'o',ownerId:'v',listingType:'offer',spaceAttributes:x.make(o,details),residentialDetails:c==='residential'?details:{},villaDetails:c==='villa'?details:{}}];
}

const require=createRequire(import.meta.url);
const {authorizeAgencyContact,withAgencyContactTransaction}=require('../backend/src/services/agencyContactME04B.cjs');
const {evaluateRankedPair}=await import('../shared/match-v2/ranking-me02.mjs');
const actor={id:'agent',account_type:'agent',agency_status:'approved',is_active:true};
const sql=x=>({id:x.id,owner_id:x.ownerId,listing_type:x.listingType,status:x.status,category:x.category,city:x.city,area:x.area,price:x.price,price_type:x.priceType,description:x.description,space_attributes:x.spaceAttributes,residential_details:x.residentialDetails,villa_details:x.villaDetails,garden_details:x.gardenDetails,shop_details:x.shopDetails,agency_network_consent:true,owner_is_approved_agent:false,owner_active:true,legal_hold:false});
const [r,o]=pair('parking').map(sql);
const own=o=>({...o,owner_id:'agent',owner_is_approved_agent:true,agency_network_consent:false});
function fixture({target=r,owned=[own(o)],unlocked=[],user=actor,fresh=actor,expectedOwnerId=target?.owner_id}={}){
 const calls=[];
 const query=async(q,args)=>{calls.push([q,args]);if(q.includes('to_regclass'))return {rows:[{ready:true}]};if(q.includes('FROM users WHERE'))return {rows:fresh?[fresh]:[]};if(q.includes('FROM agency_collaborations_me04b2'))return {rows:[]};if(q.includes('FROM agency_network_unlocks'))return {rows:unlocked};if(q.includes('WHERE s.owner_id=$1'))return {rows:owned};if(q.includes('WHERE s.id=$1'))return {rows:target?[target]:[]};throw Error('unexpected query');};
 return {calls,run:()=>authorizeAgencyContact({user,spaceId:target?.id??'missing',expectedOwnerId,query})};
}
for(const c of Object.keys(cases))test(`${c}: work-chat admission agrees with form-generated ranking in both directions`,async()=>{
 const [a,b]=pair(c).map(sql);const v=evaluateRankedPair(a,b);
 for(const [target,owned] of [[a,own(b)],[b,own(a)]]){const f=fixture({target,owned:[owned]});if(v.eligible)assert.equal(await f.run(),'own-match');else await assert.rejects(f.run(),{code:'AGENCY_CONTACT_DENIED'});}
});
test('positive parking own match does not require network consent on own file and does not touch credits',async()=>{const f=fixture();assert.equal(await f.run(),'own-match');assert.equal(f.calls.length,3);assert.ok(f.calls.every(([q])=>q.includes('FOR SHARE')));assert.ok(f.calls.every(([q])=>!/(INSERT|UPDATE|DELETE)/.test(q)));});
test('no own compatible file and no unlock means no work conversation',async()=>{await assert.rejects(fixture({owned:[]}).run(),{status:403});await assert.rejects(fixture({owned:[own({...o,city:'شیراز'})]}).run(),{status:403});await assert.rejects(fixture({owned:[own({...o,space_attributes:{}})]}).run(),{status:403});});
test('valid unlocked network pair allowed in both directions without second credit',async()=>{for(const [target,other] of [[r,o],[o,r]]){const f=fixture({target,owned:[],unlocked:[other]});assert.equal(await f.run(),'unlocked-network');assert.deepEqual(f.calls.at(-1)[1],[actor.id,target.id,target.listing_type]);assert.match(f.calls.at(-1)[0],/FOR SHARE OF s,u,n/);}});
test('stale or invalid unlocked counterpart rejected',async()=>{for(const other of [{...o,agency_network_consent:false},{...o,owner_is_approved_agent:true},{...o,owner_active:false},{...o,legal_hold:true},{...o,status:'rented'},{...o,space_attributes:{}},{...o,owner_id:actor.id},{...o,city:'شیراز'}])await assert.rejects(fixture({owned:[],unlocked:[other]}).run(),{status:403});});
test('target consent, owner role, state and legal restrictions fail closed',async()=>{for(const target of [{...r,agency_network_consent:false},{...r,agency_network_consent:undefined},{...r,owner_is_approved_agent:true},{...r,owner_is_approved_agent:undefined},{...r,owner_active:false},{...r,legal_hold:true},{...r,status:'rented'},{...r,status:'inactive'},{...r,owner_id:actor.id},null])await assert.rejects(fixture({target}).run(),{status:403});});
test('server rejects forged owner and revoked/inactive agent',async()=>{for(const f of [fixture({expectedOwnerId:'other'}),fixture({user:{...actor,account_type:'user'}}),fixture({fresh:{...actor,agency_status:'rejected'}}),fixture({fresh:{...actor,is_active:false}}),fixture({fresh:null})])await assert.rejects(f.run(),{status:403});});
test('non-owned candidate cannot grant free communication',async()=>{await assert.rejects(fixture({owned:[o]}).run(),{status:403});});
test('transaction holds admission and insert together, commit and release',async()=>{const calls=[];const pool={connect:async()=>({query:async q=>{calls.push(q);return {rows:[]}},release:()=>calls.push('RELEASE')})};assert.equal(await withAgencyContactTransaction(pool,async run=>{await run('SELECT FOR SHARE');await run('INSERT');return 1}),1);assert.deepEqual(calls,['BEGIN','SELECT FOR SHARE','INSERT','COMMIT','RELEASE']);});
test('transaction failure rolls back before release',async()=>{const calls=[];const pool={connect:async()=>({query:async q=>{calls.push(q);return {rows:[]}},release:()=>calls.push('RELEASE')})};await assert.rejects(withAgencyContactTransaction(pool,async()=>{throw Error('rejected')}),/rejected/);assert.deepEqual(calls,['BEGIN','ROLLBACK','RELEASE']);});
const source=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('applicant bank lists only consenting ordinary applicants, not peer agents',()=>{const s=source('src/pages/AgencyApplicants.jsx');assert.match(s,/item.agencyNetworkConsent === true/);assert.match(s,/item.ownerIsApprovedAgent === false/);assert.match(s,/item.ownerId !== currentUser\?\.uid/);});
test('compact no-match card contains no chat link; review also cannot start',()=>{const s=source('src/pages/AgencyApplicants.jsx');assert.equal((s.match(/\?chatType=agency/g)||[]).length,1);assert.match(s,/eligible \? <Link className="ag01-primary"/);assert.match(s,/ag01-me04b-compact/);assert.match(s,/ثبت فایل جدید/);assert.match(source('src/pages/AgencyApplicantsME04B1.css'),/@media\(max-width:620px\)\{\.ag01 \.ag01-me04b-compact/);});
test('create and first message share admission inside their transactions and preserve established discussions',()=>{
  const controller=source('backend/src/controllers/chats.controller.js');
  assert.equal((controller.match(/await admitNewContact\(/g)||[]).length,3);
  assert.equal((controller.match(/withAgencyContactTransaction\(pool/g)||[]).length,3);
  const create = controller.slice(controller.indexOf('async function createOrGet'), controller.indexOf('async function messages('));
  const send = controller.slice(controller.indexOf('async function send('), controller.indexOf('async function hideForMe'));
  assert.match(create,/withAgencyContactTransaction\(pool, async run => \{[\s\S]*?await admitNewContact\([\s\S]*?query: run[\s\S]*?await run\([\s\S]*?INSERT INTO chats/);
  assert.match(send,/withAgencyContactTransaction\(pool, async run => \{[\s\S]*?pg_advisory_xact_lock[\s\S]*?await admitNewContact\([\s\S]*?query: run[\s\S]*?await insertMessage\(run\)/);
  assert.match(controller,/SELECT 1 FROM messages WHERE chat_id=\$1 LIMIT 1[\s\S]*?if \(!rows.length\) \{\s*const admission = await admitNewContact\(\{\s*requesterId: current.requester_id/);
  assert.match(controller,/await assertPairMayCommunicate\(req.user.id, space.owner_id, run\)/);
  assert.match(controller,/await assertPairMayCommunicate\(req.user.id, otherUserId, run\)/);
});
test('new-work-chat rate limiter runs after auth and classifies from the stored listing',()=>{
  const routes=source('backend/src/routes/chats.routes.js');
  const middleware=source('backend/src/middleware/chatRateLimit.middleware.js');
  assert.ok(routes.indexOf('router.use(requireAuth)')<routes.indexOf('router.post("/", agencyStartRateLimit'));
  assert.match(middleware,/SELECT s\.listing_type, .*owner_is_approved_agent FROM spaces s JOIN users u ON u\.id=s\.owner_id WHERE s\.id=\$1/);
  assert.match(middleware,/isWorkContact\(req.user, space\?\.listing_type, req.body\?\.chatType, space\?\.owner_is_approved_agent\)/);
  assert.match(middleware,/limit: 12/);
});
