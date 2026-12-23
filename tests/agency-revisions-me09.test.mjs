import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {indexedNetworkME08} from '../src/utils/agencyMatchME04.js';
import {writeParkingRequestDetails} from '../src/utils/parkingRequestDetails.js';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';

const {assertSeenPair, listingRevision} = createRequire(import.meta.url)('../backend/src/services/networkRevisionME09.cjs');
const actor = 'agent-1';
const request = {id:'want',rowVersion:'42/1234'};
const offer = {id:'offer',rowVersion:'42/1234'};
const seen = {requestRevision:listingRevision(actor,request),offerRevision:listingRevision(actor,offer)};
const changed = {code:'NETWORK_PAIR_CHANGED',status:409};

test('ME09 unchanged card is stable, including across serialization',()=>{
  assertSeenPair(actor,request,offer,JSON.parse(JSON.stringify(seen)));
  assert.match(seen.offerRevision,/^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(seen.requestRevision,seen.offerRevision);
});
test('ME09 missing or malformed versions cannot authorize a new debit',()=>{
  for (const proof of [null,undefined,{},[],{...seen,offerRevision:null},{...seen,requestRevision:[seen.requestRevision]}])
    assert.throws(()=>assertSeenPair(actor,request,offer,proof),changed);
  assert.throws(()=>listingRevision(actor,{id:offer.id}),/Missing listing version/);
});
test('ME09 changes to either listing require a fresh selection',()=>{
  for (const rowVersion of ['43/1234','42/5678']){
    assert.throws(()=>assertSeenPair(actor,{...request,rowVersion},offer,seen),changed);
    assert.throws(()=>assertSeenPair(actor,request,{...offer,rowVersion},seen),changed);
  }
});
test('ME09 cannot reuse another agent, listing or reversed pair versions',()=>{
  assert.throws(()=>assertSeenPair('agent-2',request,offer,seen),changed);
  assert.throws(()=>assertSeenPair(actor,request,{...offer,id:'other'},seen),changed);
  assert.throws(()=>assertSeenPair(actor,offer,request,seen),changed);
});
test('ME09 compact network index retains each row version across equal scoring profiles and pages',()=>{
  const base={category:'parking',city:'شهرضا',area:20,status:'active',agencyNetworkConsent:true,ownerIsApprovedAgent:false,
    networkPending:false,networkNeedsStart:true,priceType:'daily'};
  const r={...base,id:'want',ownerId:'tenant',listingType:'wanted',price:'1000000',matchRevision:seen.requestRevision,
    description:writeParkingRequestDetails({rentalTerm:'short',shortRateUnit:'day',maxBudgetRial:'1000000',minArea:'15',maxArea:'30',cover:'covered',access:'anytime'},'car','')};
  const offers=Array.from({length:10},(_,i)=>{
    const id='offer-'+i;
    return {...base,id,listingType:'offer',ownerId:'landlord',price:'900000',matchRevision:listingRevision(actor,{...offer,id}),
      spaceAttributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:'900000',vehicleUsage:'both',cover:'covered',access:'anytime'},{})};
  });
  const result=indexedNetworkME08({spaces:[r,...offers],actorId:actor,allowedStarts:[true,true,true],full:[],quota:{unlocked:[]}});
  assert.equal(result.length,10);
  const rows=structuredClone([...result.slice(0,8),...result.slice(8,10)]);
  assert.equal(rows.length,10);
  assert.equal(new Set(rows.map(g=>g.candidates[0].offer.matchRevision)).size,10);
  for(const entry of rows){
    const row=entry.candidates[0].offer;
    assertSeenPair(actor,request,{...offer,id:row.id},{requestRevision:entry.request.matchRevision,offerRevision:row.matchRevision});
  }
});
