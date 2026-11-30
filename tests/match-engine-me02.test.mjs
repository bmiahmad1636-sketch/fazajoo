import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluatePair, normalizeListing, rankCandidates } from '../shared/match-v2/engine.mjs';
import {evaluateRankedPair,rankRefinedCandidates,evaluateRankedNetworkPair} from '../shared/match-v2/ranking-me02.mjs';
import {CATEGORY_WEIGHTS} from '../shared/match-v2/policy-me02.mjs';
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
for(const c of Object.keys(cases)){
 test(`${c}: weights total 100 and immutable`,()=>{assert.equal(Object.values(CATEGORY_WEIGHTS[c]).reduce((a,b)=>a+b,0),100);assert.ok(Object.isFrozen(CATEGORY_WEIGHTS[c]));});
 for(const term of ['short','long'])test(`${c} ${term}: real form evidence and eligibility preserved`,()=>{
  const [r,o]=pair(c,term);const before=JSON.stringify([r,o]);const a=evaluatePair(r,o),b=evaluateRankedPair(r,o);assert.equal(b.status,a.status,JSON.stringify(b));assert.equal(b.eligible,a.eligible);assert.equal(b.score,null);assert.equal(before,JSON.stringify([r,o]));
  if(b.eligible){assert.ok(b.rankIndex>=70&&b.rankIndex<=100);assert.equal(b.evidenceCoverage,100);}else assert.equal(b.rankIndex,null);
 });
 test(`${c}: no weighted override for city, status, owner, term`,()=>{
  const [r,o]=pair(c,'long');const [,short]=pair(c,'short');
  for(const candidate of [{...o,city:'اصفهان'},{...o,status:'inactive'},{...o,ownerId:r.ownerId},short,{...o,legalHold:true}]){const v=evaluateRankedPair(r,candidate);assert.equal(v.status,'incompatible',JSON.stringify(v));assert.equal(v.rankIndex,null);assert.equal(v.eligible,false);}
 });
 test(`${c}: missing metadata or offer attributes is never confirmed`,()=>{const [r,o]=pair(c);assert.equal(evaluateRankedPair({...r,description:''},o).eligible,false);assert.equal(evaluateRankedPair(r,{...o,spaceAttributes:{}}).eligible,false);});
}
test('residential explicit ground-floor preference ranks but does not reject',()=>{
 const [r,o]=pair('residential','short',{floorPreference:'ground'});const make=(id,floor)=>({...o,id,residentialDetails:{...o.residentialDetails,floor}});
 const ranked=rankRefinedCandidates(r,[make('up','۳'),make('ground','همکف'),make('unknown','نامشخص')]);assert.equal(ranked[0].offerId,'ground');assert.ok(ranked.every(x=>x.eligible));assert.equal(ranked[0].preferences[0].state,'match');assert.equal(ranked.find(x=>x.offerId==='up').preferences[0].state,'unmet');assert.equal(ranked.find(x=>x.offerId==='unknown').preferences[0].state,'unknown');assert.ok(ranked[0].rankIndex>ranked[1].rankIndex);
});
test('low upper last not guessed from building floors',()=>{for(const floorPreference of ['low','upper','last']){const [r,o]=pair('residential','short',{floorPreference});const v=evaluateRankedPair(r,{...o,residentialDetails:{...o.residentialDetails,floor:'2',totalFloors:'2'}});assert.equal(v.preferences[0].state,'unknown');}});
test('residential necessary elevator never demoted to preference',()=>{const [r,o]=pair('residential','short',{floorPreference:'ground'});const v=evaluateRankedPair(r,{...o,residentialDetails:{...o.residentialDetails,floor:'همکف',elevator:false}});assert.equal(v.eligible,false);assert.ok(v.unknown.includes('feature:elevator'));assert.equal(v.rankIndex,null);});
test('comparable price margin sorts lower rent before exact ceiling and rejects excess',()=>{
 const [r,o]=pair('parking','short');const change=(id,amount)=>({...o,id,spaceAttributes:{...o.spaceAttributes,values:{...o.spaceAttributes.values,shortRateRial:amount}}});
 const a=rankRefinedCandidates(r,[change('expensive','1001'),change('ceiling','1000'),change('lower','500')]);assert.deepEqual(a.map(x=>x.offerId),['lower','ceiling','expensive']);assert.equal(a[0].budgetHeadroom[0].percent,50);assert.equal(a[1].budgetHeadroom[0].percent,0);assert.equal(a[2].rankIndex,null);
});
test('incomparable unit not credited or ranked as confirmed',()=>{const [r,o]=pair('parking','long',{}, {longRateUnit:'year',longYearlyRentRial:'900'});const v=evaluateRankedPair(r,o);assert.equal(v.status,'needs_review');assert.equal(v.rankIndex,null);assert.deepEqual(v.budgetHeadroom,[]);});
test('rent and deposit independent in ranking',()=>{const [r,o]=pair('parking','long');const v=evaluateRankedPair(r,o);assert.deepEqual(v.budgetHeadroom.map(x=>x.code),['rent-budget','lease-deposit-budget']);const [,bad]=pair('parking','long',{}, {longDepositRial:'5001'});assert.equal(evaluateRankedPair(r,bad).eligible,false);});
test('land frontage precise decimals, lower conflicts, absent stays review',()=>{const [r,o]=pair('land','short',{frontage:'۲۰٫۵'},{frontageM:'20.5'});const v=evaluateRankedPair(r,o);assert.ok(v.matched.includes('land-frontage-review'),JSON.stringify(v));const [,short]=pair('land','short',{}, {frontageM:'20.4'});assert.ok(evaluateRankedPair(r,short).conflicts.includes('land-frontage-review'));const [,missing]=pair('land');assert.ok(evaluateRankedPair(r,missing).unknown.includes('land-frontage-review'));});
test('land water and crops positive evidence but not proof of legal permission',()=>{const [r,o]=pair('land','short',{primaryPurpose:'agriculture',crops:['wheat'],waterSources:['well'],irrigation:'drip'},{allowedPurposes:['agriculture'],landType:'agricultural',crops:['wheat'],waterSources:['well'],irrigation:'drip'});const v=evaluateRankedPair(r,o);for(const c of ['land-crops-review','land-waterSources-review','land-irrigation-review'])assert.ok(v.matched.includes(c),JSON.stringify(v));assert.ok(v.unknown.includes('land-permit-review'));assert.equal(v.eligible,false);const [,dry]=pair('land','short',{}, {allowedPurposes:['agriculture'],landType:'agricultural',waterSources:['none']});assert.ok(evaluateRankedPair(r,dry).conflicts.includes('land-waterSources-review'));});
test('land unspecified crop cannot prove absence',()=>{const [r,o]=pair('land','short',{crops:['wheat']});assert.ok(evaluateRankedPair(r,o).unknown.includes('land-crops-review'));});
test('shop decimal minimum frontage is a hard condition',()=>{const [r,o]=pair('shop','short',{frontage:'4.5'},{frontageM:'4.4'});assert.ok(evaluateRankedPair(r,o).conflicts.includes('shop-frontage'));});
test('garden water source known vs unspecified',()=>{const [r,o]=pair('garden','short',{waterPreference:'available'});assert.ok(evaluateRankedPair(r,{...o,gardenDetails:{waterSource:'well'}}).matched.includes('garden-water'));assert.ok(evaluateRankedPair(r,{...o,gardenDetails:{waterSource:'unknown'}}).unknown.includes('garden-water'));});
test('network consent and agent approval remain required',()=>{const [r,o]=pair('parking');const a={...r,agencyNetworkConsent:true,ownerIsApprovedAgent:false},b={...o,agencyNetworkConsent:true,ownerIsApprovedAgent:false},agent={id:'agent',approved:true,active:true};assert.equal(evaluateRankedNetworkPair(a,b,agent).eligible,true);for(const candidate of [{...b,agencyNetworkConsent:false},{...b,ownerIsApprovedAgent:true},{...b,ownerId:'agent'},{...b,legalHold:true}])assert.equal(evaluateRankedNetworkPair(a,candidate,agent).eligible,false);assert.equal(evaluateRankedNetworkPair(a,b,{...agent,approved:false}).eligible,false);});
test('deterministic order, no contact data, review never ranked above compatible',()=>{const [r,o]=pair('parking');const candidates=[{...o,id:'z',phone:'PRIVATE'},{...o,id:'a'},{...o,id:'review',spaceAttributes:{}},{...o,id:'bad',city:'اصفهان'}];const x=rankRefinedCandidates(r,candidates);assert.deepEqual(x.map(v=>v.offerId),['a','z','review','bad']);assert.deepEqual(x,rankRefinedCandidates(r,[...candidates].reverse()));assert.ok(!JSON.stringify(x).includes('PRIVATE'));});
test('parking covered need not met by open space',()=>{const [r,o]=pair('parking','short',{}, {cover:'open'});assert.ok(evaluateRankedPair(r,o).conflicts.includes('parking-cover'));});
test('storage incompatible declared purpose cannot be rescued by price',()=>{const [r,o]=pair('storage','short',{}, {allowedPurposes:['commercial'],shortRateRial:'1'});assert.ok(evaluateRankedPair(r,o).conflicts.includes('storage-purpose'));});
test('industrial height, power and heavy vehicle access independent',()=>{const [r,o]=pair('warehouse','short',{}, {heightM:'3',power:'single',vehicleAccess:'van'});const v=evaluateRankedPair(r,o);for(const code of ['industrial-min-height','industrial-power','industrial-vehicle-access'])assert.ok(v.conflicts.includes(code),JSON.stringify(v));});
test('industrial capacity just below threshold is rejected',()=>{const [r,o]=pair('warehouse','short',{}, {powerCapacityKw:'19'});assert.ok(evaluateRankedPair(r,o).conflicts.includes('industrial-power-capacity'));});
test('villa insufficient guests and missing pool never confirmed',()=>{const [r,o]=pair('villa');const v=evaluateRankedPair(r,{...o,villaDetails:{...o.villaDetails,capacity:3,pool:false}});assert.ok(v.conflicts.includes('capacity'));assert.ok(v.unknown.includes('feature:pool'));});
test('garden event capacity remains subject to legal review even when sufficient',()=>{const [r,o]=pair('garden','short',{purpose:'event',eventGuests:'40'},{allowedPurposes:['event'],eventCapacity:'50'});const v=evaluateRankedPair(r,o);assert.ok(v.matched.includes('capacity'));assert.ok(v.unknown.includes('garden-event-legal-review'));assert.equal(v.eligible,false);});
test('other is not a wildcard even with fully matching budget',()=>{const [r,o]=pair('other');assert.equal(evaluateRankedPair(r,o).status,'needs_review');const [,villa]=pair('villa');assert.equal(evaluateRankedPair(r,villa).status,'incompatible');});
test('residential floor preference cannot offset excess rent',()=>{const [r,o]=pair('residential','short',{floorPreference:'ground'},{shortRateRial:'1001'});const v=evaluateRankedPair(r,{...o,residentialDetails:{...o.residentialDetails,floor:'همکف'}});assert.equal(v.eligible,false);assert.equal(v.rankIndex,null);});
test('SQL shaped record has same rank and evidence as browser record',()=>{const [r,o]=pair('parking');const row={id:o.id,owner_id:o.ownerId,listing_type:o.listingType,category:o.category,city:o.city,status:o.status,area:o.area,price:o.price,price_type:o.priceType,space_attributes:o.spaceAttributes};assert.deepEqual(evaluateRankedPair(r,row),evaluateRankedPair(r,o));});
test('stale copied villa feature must not override contradictory details',()=>{const [r,o]=pair('villa');const v=evaluateRankedPair(r,{...o,villaDetails:{...o.villaDetails,pool:false}});assert.equal(v.status,'needs_review');assert.ok(v.unknown.includes('feature:pool'));assert.equal(v.rankIndex,null);});
