import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {scoreAgencyPair,scoreAgencyNetworkPair,buildAgencyDashboardME04} from '../src/utils/agencyMatchME04.js';
import {evaluateRankedPair} from '../shared/match-v2/ranking-me02.mjs';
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

const consent=x=>({...x,agencyNetworkConsent:true,ownerIsApprovedAgent:false});
const sql=x=>({id:x.id,owner_id:x.ownerId,listing_type:x.listingType,status:x.status,category:x.category,city:x.city,area:x.area,price:x.price,price_type:x.priceType,description:x.description,space_attributes:x.spaceAttributes,residential_details:x.residentialDetails,villa_details:x.villaDetails,garden_details:x.gardenDetails,shop_details:x.shopDetails,agency_network_consent:x.agencyNetworkConsent,owner_is_approved_agent:x.ownerIsApprovedAgent,owner_active:true,legal_hold:false});
const require=createRequire(import.meta.url);
const {assertEligibleNetworkPair}=require('../backend/src/services/networkMatchME04.cjs');
for(const c of Object.keys(cases)) test(`${c}: adapter, network and SQL guard agree on form-generated pair`,async()=>{
 const [r,o]=pair(c).map(consent),v=scoreAgencyPair(r,o),n=scoreAgencyNetworkPair(r,o,'agent');
 assert.equal(v.status,evaluateRankedPair(r,o).status);assert.equal(n.status,v.status);
 assert.equal(v.score,null);assert.equal(n.rankIndex===null,!n.eligible);
 if(n.eligible) assert.equal((await assertEligibleNetworkPair(sql(r),sql(o),'agent')).status,'compatible');
 else await assert.rejects(assertEligibleNetworkPair(sql(r),sql(o),'agent'),{status:409});
});
const [r,o]=pair('parking').map(consent);
const dashboard=(parkings,currentUser={uid:'agent'})=>buildAgencyDashboardME04({parkings,currentUser});
test('positive parking fixture is genuinely compatible',()=>assert.equal(scoreAgencyNetworkPair(r,o,'agent').status,'compatible'));
test('network enumerates every eligible pair once, not just best five',()=>{const offers=Array.from({length:8},(_,i)=>({...o,id:`o${i}`,ownerId:`u${i}`}));const d=dashboard([r,...offers,...offers]);assert.equal(d.networkOpportunities.length,8);assert.equal(new Set(d.networkOpportunities.map(x=>x.candidates[0].offer.id)).size,8);});
test('own offers and own requests stay separate; network rejects consent and approved agent',()=>{const own={...o,id:'own',ownerId:'agent'},mine={...r,id:'mine',ownerId:'agent'},no={...o,id:'no',agencyNetworkConsent:false},other={...o,id:'other',ownerIsApprovedAgent:true};const d=dashboard([r,o,own,mine,no,other]);assert.equal(d.myOfferOpportunities.length,1);assert.equal(d.myRequestMatches.length,1);assert.deepEqual(d.networkOpportunities.map(x=>x.candidates[0].offer.id),['o']);});
test('review only appears in personal comparisons, never in network',()=>{const uncertain={...o,id:'review',spaceAttributes:{}};const d=dashboard([r,{...r,id:'mine',ownerId:'agent'},uncertain]);assert.equal(d.networkOpportunities.length,0);assert.equal(d.myRequestMatches[0].candidates[0].status,'needs_review');assert.equal(d.myRequestMatches[0].candidates[0].rankIndex,null);assert.ok(d.myRequestMatches[0].candidates[0].issues.length);});
test('incompatible city, contract, owners and inactive ads excluded',()=>{const [,long]=pair('parking','long');for(const bad of [{...o,city:'اصفهان'},{...o,ownerId:r.ownerId},{...o,status:'rented'},{...o,spaceAttributes:long.spaceAttributes},{...o,legalHold:true}])assert.equal(dashboard([r,bad]).networkOpportunities.length,0);});
test('no agent means no network opportunities',()=>assert.equal(dashboard([r,o],null).networkOpportunities.length,0));
test('ranking order invariant under input reversal',()=>{const a={...o,id:'a'},z={...o,id:'z'};const keys=d=>d.networkOpportunities.map(x=>x.candidates[0].offer.id);assert.deepEqual(keys(dashboard([r,z,a])),keys(dashboard([a,r,z])));});
test('server guard rejects missing owners, withdrawn consent, legal hold, amount, category and unknown terms',async()=>{for(const bad of [{...sql(o),owner_active:false},{...sql(o),agency_network_consent:false},{...sql(o),legal_hold:true},{...sql(o),space_attributes:{}},{...sql(o),category:'villa'},{...sql(o),space_attributes:{...o.spaceAttributes,values:{...o.spaceAttributes.values,shortRateRial:'1001'}}}])await assert.rejects(assertEligibleNetworkPair(sql(r),bad,'agent'),{status:409});});
// Run real service with a transaction double; no PostgreSQL credentials or data.
const poolPath=require.resolve('../backend/src/db/pool.js');
const {listingRevision}=require('../backend/src/services/networkRevisionME09.cjs');
const servicePath=require.resolve('../backend/src/services/networkOpportunity.service.js');
function transaction({request=sql(r),offer=sql(o),already=false,repeated=false,count=0,free=2,paid=1,failInsert=false,approved=true,seen}={}){
 request={...request,rowVersion:'1/100'};
 offer={...offer,rowVersion:'2/101'};
 const versions=seen===undefined ? {requestRevision:listingRevision('agent',request),offerRevision:listingRevision('agent',offer)} : seen;
 const events=[];let reads=0;const result=(rows=[])=>({rows,rowCount:rows.length});
 const client={async query(q){q=String(q).replace(/\s+/g,' ').trim();events.push(q);
 if(q==='SET TRANSACTION ISOLATION LEVEL READ COMMITTED')return result();
 if(q.startsWith('SELECT id FROM users WHERE id=$1 OR'))return result([{id:'agent'},{id:request.owner_id},{id:offer.owner_id}]);
 if(q.startsWith('SELECT global_chat_mode'))return result([{global_chat_mode:'active'}]);
 if(q.includes(' AS contact_clear'))return result([{contact_clear:true}]);
 if(q.startsWith('SELECT c.space_id'))return result();
 if(q==='BEGIN'||q==='COMMIT'||q==='ROLLBACK')return result();
 if(q.startsWith('SELECT id, account_type'))return result([{id:'agent',account_type:'agent',agency_status:approved?'approved':'rejected',is_active:true}]);
 if(q.startsWith('INSERT INTO agency_network_credits'))return result();
 if(q.startsWith('SELECT s.id'))return result([request,offer]);
 if(q.startsWith('SELECT credit_source'))return result((++reads===1?already:repeated)?[{credit_source:'free'}]:[]);
 if(q.startsWith('INSERT INTO agency_network_opportunities'))return result();
 if(q.startsWith('SELECT unlock_count'))return result([{unlock_count:count}]);
 if(q.startsWith('SELECT free_remaining'))return result([{free_remaining:free,paid_remaining:paid}]);
 if(q.startsWith('UPDATE agency_network_credits'))return result();
 if(q.startsWith('INSERT INTO agency_network_unlocks')){if(failInsert)throw Error('forced insert failure');return result();}
 if(q.startsWith('UPDATE agency_network_opportunities'))return result();throw Error('unexpected query '+q);
 },release(){events.push('RELEASE');}};
 require.cache[poolPath]={id:poolPath,filename:poolPath,loaded:true,exports:{pool:{query:async()=>result(),connect:async()=>client}}};delete require.cache[servicePath];
 const {unlockNetworkOpportunity}=require(servicePath);return {events,run:()=>unlockNetworkOpportunity('agent',request.id,offer.id,versions)};
}
const debit=events=>events.filter(x=>x.startsWith('UPDATE agency_network_credits'));
test('real service revalidates current rows before credit deduction and uses locks',async()=>{const t=transaction();assert.deepEqual(await t.run(),{alreadyUnlocked:false,creditSource:'free'});assert.equal(debit(t.events).length,1);assert.ok(t.events.find(x=>x.includes('FOR SHARE OF s, u')));assert.ok(t.events.find(x=>x.includes('FOR UPDATE')&&x.includes('agency_network_opportunities')));assert.ok(t.events.includes('COMMIT'));});
test('server rejects changed budget without any debit or opportunity creation',async()=>{const t=transaction({offer:{...sql(o),space_attributes:{}}});await assert.rejects(t.run(),{status:409});assert.equal(debit(t.events).length,0);assert.ok(!t.events.some(x=>x.startsWith('INSERT INTO agency_network_opportunities')));assert.ok(t.events.includes('ROLLBACK'));});
test('already unlocked pair returns idempotently',async()=>{const t=transaction({already:true});assert.equal((await t.run()).alreadyUnlocked,true);assert.equal(debit(t.events).length,0);});
test('duplicate arriving after pair lock rechecks and does not debit',async()=>{const t=transaction({repeated:true,count:3});assert.equal((await t.run()).alreadyUnlocked,true);assert.equal(debit(t.events).length,0);});
test('capacity full and empty credit reject without debit',async()=>{for(const [opts,status] of [[{count:3},409],[{free:0,paid:0},402]]){const t=transaction(opts);await assert.rejects(t.run(),{status});assert.equal(debit(t.events).length,0);assert.ok(t.events.includes('ROLLBACK'));}});
test('paid credit still works after free exhausted',async()=>{const t=transaction({free:0,paid:1});assert.equal((await t.run()).creditSource,'paid');assert.match(debit(t.events)[0],/paid_remaining=paid_remaining-1/);});
test('failed insert rolls back the debit and does not commit',async()=>{const t=transaction({failInsert:true});await assert.rejects(t.run(),/forced insert failure/);assert.equal(debit(t.events).length,1);assert.ok(t.events.includes('ROLLBACK'));assert.ok(!t.events.includes('COMMIT'));});
test('unapproved user and revoked consent fail before debit',async()=>{for(const opts of [{approved:false},{offer:{...sql(o),agency_network_consent:false}}]){const t=transaction(opts);await assert.rejects(t.run(),{status:403});assert.equal(debit(t.events).length,0);}});
test('UI explicitly distinguishes rank from percentage and does not use legacy matching',()=>{const d=readFileSync(new URL('../src/pages/AgencyDashboard.jsx',import.meta.url),'utf8'),a=readFileSync(new URL('../src/pages/AgencyApplicants.jsx',import.meta.url),'utf8'),s=readFileSync(new URL('../src/pages/AgencyWorkspaceAG01.jsx',import.meta.url),'utf8');assert.match(d,/buildAgencyDashboardME04/);assert.match(a,/scoreAgencyPair/);assert.match(s,/شاخص رتبه/);assert.match(s,/نیازمند بررسی/);assert.doesNotMatch(s,/agencyNumber\(score\)\}٪/);});

test('network unlock button requires ME04 server handshake',()=>{const d=readFileSync(new URL('../src/pages/AgencyDashboard.jsx',import.meta.url),'utf8'),s=readFileSync(new URL('../backend/src/services/networkOpportunity.service.js',import.meta.url),'utf8');assert.match(d,/ready: networkQuota\?\.matchingVersion === "ME04"/);assert.match(s,/matchingVersion: "ME04"/);});
