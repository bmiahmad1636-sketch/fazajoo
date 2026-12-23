import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAgencyDashboardME04, visibleNetworkME06, indexedNetworkME08, scoreAgencyNetworkPair, compareAgencyCandidates, offerLookup } from '../src/utils/agencyMatchME04.js';
import { writeParkingRequestDetails } from '../src/utils/parkingRequestDetails.js';
import { makeParkingAttributes } from '../src/utils/parkingOffer.js';
const common={category:'parking',city:'شهرضا',status:'active',area:20,price:'900000',priceType:'daily',
  ownerIsApprovedAgent:false,agencyNetworkConsent:true,networkNeedsStart:true,networkPending:false};
const r={...common,id:'r',listingType:'wanted',ownerId:'tenant',description:writeParkingRequestDetails({
  rentalTerm:'short',shortRateUnit:'day',maxBudgetRial:'1000000',minArea:'15',maxArea:'30',cover:'covered',access:'anytime'
},'car','')};
const o={...common,id:'o',listingType:'offer',ownerId:'owner',spaceAttributes:makeParkingAttributes({
  rentalTerm:'short',shortRateUnit:'day',shortRateRial:'900000',vehicleUsage:'both',cover:'covered',access:'anytime'
},{})};
const own=x=>({...x,id:'mine-'+x.id,ownerId:'agent',ownerIsApprovedAgent:true,agencyNetworkConsent:false});
const dash=(...parkings)=>buildAgencyDashboardME04({parkings,currentUser:{uid:'agent'}});
const feed={full:[],allowedStarts:[true,true,true],quota:{unlocked:[]}};
import {agencyPage} from '../src/utils/agencyWorkspaceAG01.js';
const snapshot=(spaces,extra={})=>({...feed,actorId:'agent',spaces,...extra});
const offers=Array.from({length:18},(_,i)=>({...o,id:'o'+i,ownerId:'x'+(i%4)}));
const requests=Array.from({length:9},(_,i)=>({...r,id:'r'+i,ownerId:'x'+(i%5)}));
function pages(data) {
  const idx=indexedNetworkME08(data);
  const items=[];
  for(let page=1; page<=agencyPage(idx,1).pages;page++)items.push(...agencyPage(idx,page).items);
  assert.equal(items.length,idx.length);
  return items;
}
// Independent unindexed reference: all ordinary pairs with the public scorer.
function reference(data) {
  const all=[];
  for (const request of data.spaces.filter(x=>x.listingType==='wanted')) {
    for(const offer of data.spaces.filter(x=>x.listingType==='offer')){
      const score=scoreAgencyNetworkPair(request,offer,data.actorId);
      if(score.eligible)all.push({request,candidates:[{offer,...score}],bestScore:score.rankIndex});
    }
  }
  all.sort((a,b)=>compareAgencyCandidates(a.candidates[0],b.candidates[0])||a.request.id.localeCompare(b.request.id,'en'));
  return visibleNetworkME06(all,data);
}
test('ME08 joins every ranked page with ties, repeated profiles and distinct owners',()=>{
 const data=snapshot([...offers,...requests]);
 assert.deepEqual(pages(data),reference(data));
 assert.deepEqual(pages({...data,spaces:[...data.spaces].reverse()}),reference(data));
});
test('ME08 final low price survives pagination and outranks earlier IDs',()=>{
 const cheap={...o,id:'zz',price:'90000',spaceAttributes:makeParkingAttributes({
   rentalTerm:'short',shortRateUnit:'day',shortRateRial:'90000',vehicleUsage:'both',cover:'covered',access:'anytime'
 },{})};
 const data=snapshot([...offers,r,cheap]);
 assert.equal(pages(data)[0].candidates[0].offer.id,'zz');
 assert.deepEqual(pages(data),reference(data));
});
test('ME08 receipts preserve only the full or pending pair, never withdrawn consent',()=>{
 const data=snapshot([...offers,{...r,networkPending:true}],{full:['r:o0','r:o1'],quota:{unlocked:[{requestSpaceId:'r',offerSpaceId:'o1'}]}});
 assert.deepEqual(pages(data),reference(data));
 assert.equal(pages(data).length,1);
 assert.equal(pages({...data,spaces:[{...offers[1],agencyNetworkConsent:false},r]}).length,0);
});
test('ME08 no cross-pair leakage between pending, at-capacity and free slots',()=>{
 const data=snapshot([...requests,...offers.map((x,i)=>({...x,networkPending:i===1,networkNeedsStart:i%2===0}))],
    {allowedStarts:[true,true,false],full:['r2:o3','r2:o7']});
 assert.deepEqual(pages(data),reference(data));
 assert.deepEqual(pages({...data,allowedStarts:null}),[]);
});
test('ME08 direct legacy and ambiguous entries keep review, never convert to network results',()=>{
 const a={...r,city:'اردکان'}, b={...o,city:'اردکان'};
 assert.equal(dash(a,own(b)).myOfferOpportunities[0].candidates[0].status,'needs_review');
 assert.deepEqual(pages(snapshot([a,b])),[]);
 const known={...a,spaceAttributes:{cityId:1070006001304}};
 const other={...b,spaceAttributes:{...o.spaceAttributes,cityId:1210001001551}};
 assert.deepEqual(offerLookup([other])(known),[]);
 assert.deepEqual(offerLookup([other])(a),[other]);
 assert.deepEqual(pages(snapshot([known,other])),[]);
});
test('ME08 network excludes office, peer, held, inactive and duplicate entries',()=>{
 const items=[own(o),own(r),o,r,{...o},{...o,id:'peer',ownerIsApprovedAgent:true},
    {...o,id:'blocked',legalHold:true},{...o,id:'dead',status:'inactive'},{...r,id:'suspended',ownerActive:false}];
 const groups=pages(snapshot(items));
 assert.equal(groups.length,1);
 assert.equal(groups[0].request.id,'r');assert.equal(groups[0].candidates[0].offer.id,'o');
 assert.equal(dash(...items).officeMatches.length,1);
});
test('ME08 isolated snapshots cannot reuse a verdict after price, owner, consent or capacity changes',()=>{
 assert.equal(pages(snapshot([r,o])).length,1);
 for(const variant of [{ownerId:r.ownerId},{ownerId:'agent'},{agencyNetworkConsent:false},{ownerIsApprovedAgent:true},{city:'اصفهان'},{area:90},
   {price:'2000000',spaceAttributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:'2000000',vehicleUsage:'both',cover:'covered',access:'anytime'},{})}]){
   assert.deepEqual(pages(snapshot([r,{...o,...variant}])),[]);
 }
 assert.equal(pages(snapshot([r,o],{full:['r:o']})).length,0);
 assert.equal(pages(snapshot([r,o])).length,1);
});
test('ME08 independent network identities and no fabricated opportunities at missing actor',()=>{
 const data=snapshot([o,r,{...r,id:'again',ownerId:o.ownerId}]);
 assert.equal(pages(data).length,1);
 assert.deepEqual(pages({...data,actorId:null}),[]);
});
