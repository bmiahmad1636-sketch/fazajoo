import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAgencyDashboardME04, visibleNetworkME06 } from '../src/utils/agencyMatchME04.js';
import { collaborationCandidates } from '../src/utils/agencyCollaborationME04B2.js';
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
const net=(rows,opts={})=>visibleNetworkME06(dash(...rows).networkOpportunities,{...feed,...opts});
test('ME06 office remains free and separate without either consent',()=>{
 const d=dash(own(r),own(o));
 assert.equal(d.officeMatches.length,1);
 assert.deepEqual([d.myOfferOpportunities,d.myRequestMatches,d.networkOpportunities],[[],[],[]]);
});
test('ME06 direct matches require explicit external consent in both directions',()=>{
 for (const [request,offer] of [[r,own(o)],[own(r),o]]) {
   const group=(a,b)=>{const d=dash(a,b);return [...d.myRequestMatches,...d.myOfferOpportunities];};
   assert.equal(group(request,offer).length,1);
   for(const flag of [false,null,undefined,1,'true']) {
     const change=x=>x.ownerId==='agent'?x:{...x,agencyNetworkConsent:flag};
     assert.deepEqual(group(change(request),change(offer)),[]);
   }
 }
});
test('ME06 blocked and incomplete alternatives are excluded before grouping',()=>{
 const variants=[{agencyNetworkConsent:false},{ownerActive:false},{owner_active:false},{legalHold:true},
  {legal_hold:true},{status:'inactive'},{ownerIsApprovedAgent:null}].map((x,i)=>({...o,id:String(i),...x}));
 const other={...o,id:'second'};
 const d=dash(own(r),...variants,o,other,o);
 assert.deepEqual(d.myRequestMatches[0].candidates.map(c=>c.offer.id),['o','second']);
 assert.equal(net([r,...variants]).length,0);
});
test('ME06 peers require consent on both listings and stay outside network',()=>{
 for(const a of [false,true])for(const b of [false,true]){
   const mine={...own(r),agencyNetworkConsent:a},peer={...o,ownerIsApprovedAgent:true,agencyNetworkConsent:b};
   const expected=Number(a&&b);
   assert.equal(dash(mine,peer).myRequestMatches.length,expected);
   assert.equal(dash({...mine,ownerId:'peer'},{...peer,ownerId:'agent'}).myOfferOpportunities.length,expected);
   assert.equal(collaborationCandidates([mine,peer],'agent').length,expected);
   assert.equal(net([r,peer]).length,0);
 }
});
test('ME06 capacity removes only the exact full pair, not other opportunities or valid receipts',()=>{
 const rows=[r,o,{...o,id:'o2'},{...r,id:'r2'}];
 assert.equal(net(rows).length,4);
 const full=['r:o'];
 const denied=net(rows,{full});
 assert.equal(denied.length,3);
 assert.ok(!denied.some(x=>x.request.id==='r'&&x.candidates[0].offer.id==='o'));
 const quota={unlocked:[{requestSpaceId:'r',offerSpaceId:'o'}]};
 assert.equal(net(rows,{full,quota}).length,4);
 assert.equal(net([{...r,agencyNetworkConsent:false},o],{quota}).length,0);
});
test('ME06 pending replies and depleted contact windows limit only new network unlocks',()=>{
 assert.equal(net([r,o],{allowedStarts:[true,true,false]}).length,0);
 assert.equal(net([{...r,networkNeedsStart:false},o],{allowedStarts:[true,true,false]}).length,1);
 const pending={...o,networkPending:true};
 assert.equal(net([r,pending]).length,0);
 assert.equal(net([r,pending],{quota:{unlocked:[{requestSpaceId:'r',offerSpaceId:'o'}]}}).length,1);
 assert.equal(dash(own(r),pending).myRequestMatches.length,1);
});
test('ME06 missing availability cannot yield new network matches',()=>{
 for(const data of [null,{}, {...feed,full:null},{...feed,quota:null},{...feed,allowedStarts:[]}]){
   assert.deepEqual(visibleNetworkME06(dash(r,o).networkOpportunities,data),[]);
 }
});
