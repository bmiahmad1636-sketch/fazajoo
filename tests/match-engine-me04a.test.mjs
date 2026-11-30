import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {scoreAgencyOfficePair,scoreAgencyPair,scoreAgencyNetworkPair,buildAgencyDashboardME04} from '../src/utils/agencyMatchME04.js';
import {evaluateRankedPair,evaluateRankedNetworkPair} from '../shared/match-v2/ranking-me02.mjs';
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


const mine=x=>({...x,ownerId:'agent',ownerIsApprovedAgent:true,agencyNetworkConsent:false});
const ordinary=x=>({...x,agencyNetworkConsent:true,ownerIsApprovedAgent:false});
const db=(parkings,id='agent')=>buildAgencyDashboardME04({parkings,currentUser:id?{uid:id}:null});
for(const c of Object.keys(cases))test(`${c}: office uses identical substantive checks and rank as distinct-owner matching`,()=>{
 const [r,o]=pair(c),a=evaluateRankedPair(r,o),b=scoreAgencyOfficePair(mine(r),mine(o),'agent');
 assert.notEqual(a.status,'incompatible');assert.equal(a.status,b.status);assert.equal(a.rankIndex,b.rankIndex);assert.equal(a.evidenceCoverage,b.evidenceCoverage);
 assert.deepEqual(a.checks.filter(x=>x.code!=='distinct-owners'),b.checks.filter(x=>x.code!=='distinct-office-listings'));
 assert.equal(evaluateRankedPair(mine(r),mine(o)).status,'incompatible');
 assert.equal(db([mine(r),mine(o)]).officeMatches.length,1);
 assert.equal(db([mine(r),mine(o)],'third').officeMatches.length,0);
});
const [r,o]=pair('parking');const mr=mine(r),mo=mine(o);
test('office positive parking match and substantive reasons shown',()=>{const v=scoreAgencyOfficePair(mr,mo,'agent');assert.equal(v.status,'compatible');for(const t of ['مسقف بودن','بودجه اجاره','مدت قرارداد','حداقل مساحت','حداکثر مساحت','فایل و متقاضی دفتر شما'])assert.ok(v.reasons.includes(t),JSON.stringify(v.reasons));assert.ok(v.reasons.slice(0,5).includes('مسقف بودن'));});
test('office rejects foreign/ordinary/missing-owner accounts and missing identities',()=>{for(const [a,b,id] of [[mr,mo,'other'],[mr,{...mo,ownerId:'other'},'agent'],[mr,{...mo,ownerIsApprovedAgent:false},'agent'],[{...mr,ownerIsApprovedAgent:undefined},mo,'agent'],[mr,mo,null],[mr,{...mo,id:null},'agent'],[mr,{...mo,id:mr.id},'agent'],[{...mr,ownerId:null},mo,'agent']])assert.equal(scoreAgencyOfficePair(a,b,id).status,'incompatible');});
test('office rejects all independent substantive conflicts',()=>{for(const bad of [{...mo,city:'اصفهان'},{...mo,area:200},{...mo,status:'rented'},{...mo,legalHold:true},{...mo,spaceAttributes:pair('parking','long')[1].spaceAttributes},{...mo,spaceAttributes:pair('parking','short',{}, {cover:'open'})[1].spaceAttributes},{...mo,spaceAttributes:pair('parking','short',{}, {shortRateRial:'1001'})[1].spaceAttributes}])assert.equal(db([mr,bad]).officeMatches.length,0,JSON.stringify(bad));});
test('uncertain office match is retained only as review with no rank',()=>{const d=db([mr,{...mo,spaceAttributes:{}}]);assert.equal(d.officeMatches[0].candidates[0].status,'needs_review');assert.equal(d.officeMatches[0].candidates[0].rankIndex,null);});
test('office does not require public network consent; no changes to input',()=>{const a=Object.freeze(mr),b=Object.freeze(mo),before=JSON.stringify([a,b]);assert.equal(db([a,b]).officeMatches.length,1);assert.equal(JSON.stringify([a,b]),before);});
test('group all office candidates without duplicates; never double count in personal tabs',()=>{const a={...mo,id:'a'},b={...mo,id:'b'},d=db([mr,a,b,a]);assert.equal(d.officeMatches.length,1);assert.equal(d.officeMatches[0].candidates.length,2);assert.equal(d.myOfferOpportunities.length,0);assert.equal(d.myRequestMatches.length,0);assert.equal(d.networkOpportunities.length,0);});
test('both peer advisors see their external personal match; third does not see network pair',()=>{const a={...mr,ownerId:'A',agencyNetworkConsent:true},b={...mo,ownerId:'B',agencyNetworkConsent:true};assert.equal(db([a,b],'A').myRequestMatches.length,1);assert.equal(db([a,b],'B').myOfferOpportunities.length,1);assert.equal(db([a,b],'C').networkOpportunities.length,0);assert.equal(db([a,b],'A').officeMatches.length,0);});
test('single advisor and ordinary user remain personal only, both orientations',()=>{const a=ordinary(r),b=ordinary(o);assert.equal(db([mr,b]).myRequestMatches.length,1);assert.equal(db([a,mo]).myOfferOpportunities.length,1);assert.equal(db([{...mr,agencyNetworkConsent:true},b],'third').networkOpportunities.length,0);assert.equal(db([a,{...mo,agencyNetworkConsent:true}],'third').networkOpportunities.length,0);});
test('network same-owner ordinary pair remains incompatible; normal pair remains eligible',()=>{const a=ordinary(r),b=ordinary(o);assert.equal(scoreAgencyNetworkPair(a,b,'agent').eligible,true);assert.equal(scoreAgencyNetworkPair(a,{...b,ownerId:a.ownerId},'agent').eligible,false);assert.equal(evaluateRankedNetworkPair({...mr,agencyNetworkConsent:true},{...mo,agencyNetworkConsent:true},{id:'third',approved:true,active:true}).eligible,false);});
test('office does not bypass backend network guard',async()=>{const require=createRequire(import.meta.url),{assertEligibleNetworkPair}=require('../backend/src/services/networkMatchME04.cjs');await assert.rejects(assertEligibleNetworkPair({...mr,agencyNetworkConsent:true,owner_active:true},{...mo,agencyNetworkConsent:true,owner_active:true},'third'),{status:409});});
test('anonymous dashboard does not show office matches',()=>assert.equal(db([mr,mo],null).officeMatches.length,0));
test('dashboard scope: dedicated office tab and quota actions remain network-only',()=>{const s=readFileSync(new URL('../src/pages/AgencyDashboard.jsx',import.meta.url),'utf8');assert.match(s,/office: dashboardData.officeMatches/);assert.match(s,/تطبیق داخلی دفتر شما/);assert.match(s,/network && !unlocked && <button/);assert.match(s,/activeTab === "network" &&/);assert.doesNotMatch(s,/reasons.slice\(0,5\)/);});
