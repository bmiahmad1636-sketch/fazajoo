import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePair, normalizeListing, rankCandidates } from '../shared/match-v2/engine.mjs';
import { scoreMatch, buildMatchingDashboard } from '../src/utils/matchingEngine.js';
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
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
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
for(const c of Object.keys(cases)){
 for(const term of ['short','long']){
 test(`${c} ${term}: real form serialization, aligned contract and budget evidence`,()=>{
  const [r,o]=pair(c,term);const v=evaluatePair(r,o);
  assert.ok(v.matched.includes('rental-term'),JSON.stringify(v));
  assert.ok(v.matched.includes('rent-budget'),JSON.stringify(v));
  if(term==='long')assert.ok(v.matched.includes('lease-deposit-budget'),JSON.stringify(v));
  assert.equal(v.status,['shop','land','other'].includes(c)?'needs_review':'compatible',JSON.stringify(v));
 });
 }
 test(`${c}: incompatible explicit rental term never auto-matches (old scorer can accept)`,()=>{
  const [r]=pair(c,'long');const [,o]=pair(c,'short');const v=evaluatePair(r,o);
  assert.equal(v.status,'incompatible',JSON.stringify(v));assert.equal(v.eligible,false);assert.ok(v.conflicts.includes('rental-term'));
  if(c!=='other')assert.equal(scoreMatch(r,o).eligible,true);
 });
 test(`${c}: opposite contract with owner's agreement is not automatically confirmed`,()=>{
  const [r]=pair(c,'long');const [,o]=pair(c,'short',{}, {canNegotiateOtherTerm:true});const v=evaluatePair(r,o);
  assert.equal(v.eligible,false);assert.equal(v.score,null);assert.ok(v.unknown.includes('rental-term'),JSON.stringify(v));assert.ok(!v.matched.includes('rent-budget'));
 });
 test(`${c}: out of range, wrong city, inactive demand and same owner excluded`,()=>{
  const [r,o]=pair(c);for(const offer of [{...o,area:200},{...o,city:'اصفهان'},{...o,ownerId:r.ownerId}])assert.equal(evaluatePair(r,offer).status,'incompatible');
  assert.equal(evaluatePair({...r,status:'rented'},o).status,'incompatible');
 });
}
test('parking hourly headline negotiable must not hide typed budget or hold',()=>{
 const [r,o]=pair('parking','short',{shortRateUnit:'hour',maxBudgetRial:'۱٬۰۰۰',maxSecurityHoldRial:'3000'},{shortRateUnit:'hour',shortRateRial:'1500',securityHoldRial:'4000'});
 o.price='';o.priceType='negotiable';const v=evaluatePair(r,o);assert.ok(v.conflicts.includes('rent-budget'));assert.ok(v.conflicts.includes('security-hold-budget'));assert.equal(v.eligible,false);
});
test('storage monthly short vs monthly long are not identical',()=>{const [r]=pair('storage','short',{shortRateUnit:'month'});const [,o]=pair('storage','long');assert.equal(evaluatePair(r,o).status,'incompatible');});
test('annual price never silently compared to monthly',()=>{const [r,o]=pair('parking','long',{}, {longRateUnit:'year',longYearlyRentRial:'900'});const v=evaluatePair(r,o);assert.ok(v.unknown.includes('rent-period'));assert.equal(v.score,null);});
test('full deposit uses only deposit, ignores stale headline',()=>{const [r,o]=pair('parking','long',{financialMode:'full_deposit',maxRentRial:'1'},{financialMode:'full_deposit'});o.price='999999999';const v=evaluatePair(r,o);assert.equal(v.status,'compatible');assert.ok(!v.checks.some(x=>x.code==='rent-budget'));});
test('garden seasonal price and damage hold independent',()=>{const [r,o]=pair('garden','seasonal',{seasonalMaxSecurityHoldRial:'2000'},{seasonalSecurityHoldRial:'3000'});const v=evaluatePair(r,o);assert.ok(v.matched.includes('rent-budget'));assert.ok(v.conflicts.includes('security-hold-budget'));});
test('villa short hold is not lease deposit',()=>{const [r,o]=pair('villa','short',{maxDeposit:'2000'},{depositRial:'3000'});const v=evaluatePair(r,o);assert.ok(v.conflicts.includes('security-hold-budget'));assert.ok(!v.checks.some(x=>x.code==='lease-deposit-budget'));});
test('villa guest capacity and amenities not inferred from price',()=>{const [r,o]=pair('villa');const v=evaluatePair(r,{...o,villaDetails:{capacity:2,bedrooms:3}});assert.ok(v.conflicts.includes('capacity'));});
test('unknown feature is not credited',()=>{const [r,o]=pair('storage','short',{features:['guard']});const v=evaluatePair(r,o);assert.ok(v.unknown.includes('feature:guard'));assert.equal(v.eligible,false);});
test('missing metadata or malformed numeric budget is not a confirmed match',()=>{const [r,o]=pair('storage');for(const rr of [{...r,description:''},{...r,description:'[FAZAJOO_WAREHOUSE_REQUEST:%bad]'}])assert.equal(evaluatePair(rr,o).eligible,false);});
test('city normalization exact, not substring or deleting provinces',()=>{const [r,o]=pair('parking');assert.equal(evaluatePair({...r,city:'شهر شهرضا'},o).status,'compatible');assert.equal(evaluatePair({...r,city:'رضا'},o).status,'incompatible');});
test('SQL and browser projections have identical verdict, no contact data or mutation',()=>{const [r,o]=pair('parking');const row={id:o.id,owner_id:o.ownerId,listing_type:o.listingType,category:o.category,city:o.city,status:o.status,area:o.area,price:o.price,price_type:o.priceType,space_attributes:o.spaceAttributes,phone:'PRIVATE'};const before=JSON.stringify([r,o,row]);assert.deepEqual(evaluatePair(r,row),evaluatePair(r,o));assert.equal(before,JSON.stringify([r,o,row]));assert.ok(!JSON.stringify(normalizeListing(row)).includes('PRIVATE'));});
test('deterministic ranking never returns phone or owner id',()=>{const [r,o]=pair('parking');const a=rankCandidates(r,[{...o,id:'z'},{...o,id:'a'},{...o,id:'bad',city:'اصفهان'}]);assert.deepEqual(a.map(x=>x.offerId),['a','z','bad']);assert.equal(a[2].eligible,false);assert.ok(!Object.hasOwn(a[0],'ownerId'));});
test('actual old backend scoring: city and budget mismatches are not hard rejects; other is wildcard',()=>{const code=readFileSync(new URL('../backend/src/services/smartSearch.service.js',import.meta.url),'utf8');const module={exports:{}};const require=createRequire(import.meta.url);vm.runInNewContext(code,{module,exports:module.exports,require:n=>n==='../db/pool'?{query:()=>{throw Error('DB disabled');}}:require(n)});const score=module.exports.scoreSmartCriteria;assert.equal(score({category:'storage',city:'شهرضا',area:100,price:1000},{category:'storage',city:'اصفهان',area:100,price:900}).eligible,true);assert.ok(score({category:'other',city:'شهرضا'},{category:'villa',city:'شهرضا'}).score>=70);assert.ok(score({category:'parking',city:'شهرضا',area:100,price:100},{category:'parking',city:'شهرضا',price:1000000,area:100}).score>=70);});
test('network candidate requires both explicit consents, ordinary owners and approved independent agent',async()=>{
 const {evaluateNetworkPair}=await import('../shared/match-v2/engine.mjs');const [r,o]=pair('parking');
 const a={...r,agencyNetworkConsent:true,ownerIsApprovedAgent:false},b={...o,agencyNetworkConsent:true,ownerIsApprovedAgent:false},agent={id:'agent',approved:true,active:true};
 assert.equal(evaluateNetworkPair(a,b,agent).eligible,true);
 for(const candidate of [{...b,agencyNetworkConsent:false},{...b,ownerIsApprovedAgent:true},{...b,ownerIsApprovedAgent:undefined},{...b,ownerId:a.ownerId},{...b,ownerId:agent.id},{...b,status:'inactive'}])assert.equal(evaluateNetworkPair(a,candidate,agent).eligible,false);
 assert.equal(evaluateNetworkPair(a,b,{...agent,approved:false}).eligible,false);
});
test('explicitly unpriced alternate agreement does not receive a budget match',()=>{const [r]=pair('parking','short');const [,o]=pair('parking','long',{}, {canNegotiateOtherTerm:true});const v=evaluatePair(r,o);assert.equal(v.status,'needs_review');assert.equal(v.score,null);assert.ok(!v.matched.includes('rent-budget'));});
test('villa with insufficient beds and parking with wrong vehicle type are rejected',()=>{const [r,o]=pair('villa');assert.ok(evaluatePair(r,{...o,villaDetails:{...o.villaDetails,bedrooms:0}}).conflicts.includes('bedrooms'));const [a,b]=pair('parking','short',{}, {vehicleUsage:'motorcycle'});assert.ok(evaluatePair(a,b).conflicts.includes('parking-vehicle'));});
test('land hectare metadata uses sqm, not raw hectare count',()=>{const [r,o]=pair('land','short',{minArea:'1',maxArea:'2',areaUnit:'hectare'});const v=evaluatePair(r,{...o,area:15000});assert.ok(v.matched.includes('min-area'));assert.ok(v.matched.includes('max-area'));assert.ok(evaluatePair(r,{...o,area:1500}).conflicts.includes('min-area'));});
test('unsupported category and wrong direction never treated as parking',()=>{const [r,o]=pair('parking');assert.equal(evaluatePair({...r,category:'toString'},o).eligible,false);assert.equal(evaluatePair(o,r).eligible,false);});
test('no automatic score for free-text special transaction or missing city',()=>{const [r,o]=pair('parking');assert.equal(evaluatePair({...r,description:r.description+'\nشرایط خاص باید بررسی شود'},o).score,null);assert.equal(evaluatePair({...r,city:''},o).score,null);});
