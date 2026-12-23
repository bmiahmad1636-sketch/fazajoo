import { selectedCity } from '../../shared/match-v2/city-me07.mjs';
import { normalizeListing } from '../../shared/match-v2/engine.mjs';
import { createRankingBatch, evaluateRankedPair, evaluateRankedNetworkPair } from '../../shared/match-v2/ranking-me02.mjs';
const LABELS = {
 'distinct-office-listings':'فایل و متقاضی دفتر شما',
 category:'نوع فضا',city:'شهر', 'rental-term':'مدت قرارداد','rent-period':'دوره پرداخت','rent-budget':'بودجه اجاره','lease-deposit-budget':'بودجه رهن','security-hold-budget':'ضمانت خسارت','financial-mode':'روش پرداخت','min-area':'حداقل مساحت','max-area':'حداکثر مساحت','parking-cover':'مسقف بودن','parking-vehicle':'نوع خودرو','parking-access':'دسترسی','storage-purpose':'کاربری انبار','storage-access':'دسترسی انبار','space-type':'نوع فضای تخصصی','industrial-activity':'نوع فعالیت صنعتی','industrial-min-height':'ارتفاع سوله','industrial-power':'نوع برق','industrial-power-capacity':'ظرفیت برق','industrial-vehicle-access':'ورود خودرو سنگین','shop-activity':'فعالیت تجاری','shop-transfer':'نوع واگذاری','shop-frontage':'عرض دهنه','shop-floor':'طبقه','shop-location':'موقعیت تجاری','land-purpose':'هدف اجاره زمین','land-legal-use':'کاربری زمین','land-location-type':'موقعیت زمین','land-frontage-review':'بر زمین','residential-type':'نوع ملک','bedrooms':'تعداد اتاق','capacity':'ظرفیت مهمان','villa-type':'نوع اقامتگاه','villa-stay':'نوع اقامت','villa-privacy':'حریم خصوصی','garden-purpose':'کاربری باغ','garden-privacy':'حریم خصوصی باغ','garden-water':'منبع آب','garden-duration':'مدت استفاده','free-text-review':'توضیحات آزاد متقاضی','structured-request':'مشخصات درخواست','structured-offer':'مشخصات عرضه','request-legal-hold':'محدودیت آگهی','offer-legal-hold':'محدودیت آگهی','distinct-owners':'مالکیت مستقل','request-active':'وضعیت درخواست','offer-active':'وضعیت عرضه','other-space-manual-review':'ماهیت فضای خاص',
};
const FEATURES={covered:'فضای سرپوشیده',open:'فضای روباز',pool:'استخر',heated_pool:'استخر گرم',parking:'پارکینگ',elevator:'آسانسور',storage:'انباری',private_yard:'حیاط خصوصی',furnished:'مبله',barbecue:'باربیکیو',wifi:'اینترنت',pet_friendly:'پذیرش حیوان خانگی'};
const label = code => LABELS[code] || (code.startsWith('feature:') ? FEATURES[code.slice(8)] || 'امکانات درخواستی' : null);
function adapt(verdict){
 // Show substantive criteria first; operational eligibility is secondary.
 const administrative=new Set(['category','request-active','offer-active','distinct-owners','distinct-office-listings','city','structured-request','structured-offer','agent-approved','request-network-consent','offer-network-consent','request-ordinary-owner','offer-ordinary-owner','request-third-party','offer-third-party']);
 const codes=[...verdict.matched.filter(c=>!administrative.has(c)),...verdict.matched.filter(c=>administrative.has(c))];
 const reasons = [...new Set(codes.map(label).filter(Boolean))];
 const issues = [...new Set([...verdict.conflicts,...verdict.unknown].map(c=>c==='city'&&verdict.unknown.includes(c)?'نیازمند تعیین شهر و استان':label(c)||'شرایط تخصصی یا اطلاعات تکمیلی'))];
 return {...verdict,reasons,issues};
}
export function scoreAgencyPair(request,offer){return adapt(evaluateRankedPair(request,offer));}
export function scoreAgencyOfficePair(request,offer,agentId){return adapt(evaluateRankedPair(request,offer,{officeAgentId:agentId??''}));}
export function scoreAgencyNetworkPair(request,offer,agentId){return adapt(evaluateRankedNetworkPair(request,offer,{id:agentId,approved:true,active:true}));}
const order={compatible:0,needs_review:1,incompatible:2};
export const compareAgencyCandidates=(a,b)=>order[a.status]-order[b.status]||(b.rankIndex??-1)-(a.rankIndex??-1)||b.evidenceCoverage-a.evidenceCoverage||String(a.offer.id).localeCompare(String(b.offer.id),'en');
const uniqueActive = listings => [...new Map(listings.filter(x=>x?.id&&x.ownerId&&x.status==='active'&&x.legalHold!==true&&x.legal_hold!==true&&x.ownerActive!==false&&x.owner_active!==false&&['offer','wanted'].includes(x.listingType)).map(x=>[x.id,x])).values()];
// Skip only certain conflicts. Unresolved old entries still go through ME07
// for private review. A network opportunity always requires confirmed city IDs.
const cityId = row => selectedCity(row.city,(row.spaceAttributes ?? row.space_attributes)?.cityId)?.id;
export function offerLookup(offers) {
  const groups = new Map();
  for (const offer of offers) {
    if (!groups.has(offer.category)) groups.set(offer.category,{all:[],unknown:[],cities:new Map()});
    const group = groups.get(offer.category);
    group.all.push(offer);
    const id = cityId(offer);
    if (id === undefined) group.unknown.push(offer);
    else {
      if (!group.cities.has(id)) group.cities.set(id,[]);
      group.cities.get(id).push(offer);
    }
  }
  return request => {
    const group = groups.get(request.category);
    if (!group) return [];
    const id = cityId(request);
    if (id === undefined) return group.all;
    const matches = group.cities.get(id) || [];
    return group.unknown.length ? matches.concat(group.unknown) : matches;
  };
}

const compareIds=(a,b)=>String(a.id).localeCompare(String(b.id),'en');
function privateGroups(requests,offers,agentId,office) {
  const lookup = offerLookup(offers);
  const batch = createRankingBatch();
  const result = [];
  for (const request of requests) {
    const candidates = [];
    for (const offer of lookup(request)) {
      const mine = request.ownerId === agentId ? request : offer;
      const other = mine === request ? offer : request;
      const peer = !office && other.ownerIsApprovedAgent;
      if (peer && mine.agencyNetworkConsent !== true) continue;
      const verdict = batch.direct(request,offer,office ? {officeAgentId:agentId} : undefined);
      if (verdict.status === 'incompatible' || (peer && !verdict.eligible)) continue;
      candidates.push({offer,...adapt(verdict)});
    }
    if (!candidates.length) continue;
    candidates.sort(compareAgencyCandidates);
    result.push({request,candidates,bestScore:candidates[0].rankIndex});
  }
  return result.sort((a,b)=>compareAgencyCandidates(a.candidates[0],b.candidates[0]) || compareIds(a.request,b.request));
}

function partition(parkings,id) {
  const active = uniqueActive(parkings);
  const offers = active.filter(x=>x.listingType==='offer');
  const requests = active.filter(x=>x.listingType==='wanted');
  const mine = x=>id && x.ownerId===id;
  const external = x=>id && x.ownerId!==id && x.agencyNetworkConsent===true && typeof x.ownerIsApprovedAgent==='boolean';
  return {offers,requests,myOffers:offers.filter(mine),myRequests:requests.filter(mine),
    publicOffers:offers.filter(external),publicRequests:requests.filter(external)};
}

export function buildAgencyDashboardME04({parkings=[],currentUser=null}={}) {
  const id = currentUser?.uid;
  const rows = partition(parkings,id);
  const {offers,requests,myOffers,myRequests,publicOffers,publicRequests} = rows;
  // Lazily expose the full arrays for existing callers. The UI never reads the
  // expensive network getter. The worker materializes only the requested page.
  let matches,applicants,office,network;
  return {offers,requests,myOffers,myRequests,
    get myOfferOpportunities(){ return applicants ??= privateGroups(publicRequests,myOffers,id,false); },
    get myRequestMatches(){ return matches ??= privateGroups(myRequests,publicOffers,id,false); },
    get officeMatches(){ return office ??= privateGroups(myRequests,myOffers,id,true); },
    get networkOpportunities(){
      if(!network) {
        const index=networkIndex(rows,id,()=>true);
        network=index.slice(0,index.length);
      }
      return network;
    }
  };
}

// A receipt overrides fullness or a pending introduction only for the same
// exact pair. It never substitutes for consent or a compatible verdict.
function visibility(feed) {
  if(!Array.isArray(feed?.full)||!Array.isArray(feed?.allowedStarts)||!Array.isArray(feed?.quota?.unlocked))return ()=>false;
  const full = new Set(feed.full);
  const received = new Set(feed.quota.unlocked.map(u=>u.requestSpaceId+':'+u.offerSpaceId));
  return (request,offer)=>{
    const key=(received.size || full.size) ? request.id+':'+offer.id : '';
    if (received.has(key)) return true;
    if (full.has(key) || request.networkPending || offer.networkPending) return false;
    return feed.allowedStarts[Number(request.networkNeedsStart)+Number(offer.networkNeedsStart)]===true;
  };
}
export function visibleNetworkME06(groups,feed) {
  const allowed=visibility(feed);
  return groups.filter(({request,candidates})=>allowed(request,candidates[0].offer));
}
export function indexedNetworkME08(feed) {
  return networkIndex(partition(feed.spaces,feed.actorId),feed.actorId,visibility(feed));
}

// Intern equal matching inputs within this snapshot, not listing identities.
// Only unique, active, ordinary, consenting third-party listings reach this
// step. Distinct owners and per-ID availability are checked on EVERY pair.
// Full JSON keys preserve all normalized scoring inputs (including free text).
function classes(list) {
  const inputs=new Map();
  return list.map(row=>{
    const normalized=normalizeListing(row);
    delete normalized.id;
    delete normalized.ownerId;
    delete normalized.createdAt;
    const key=JSON.stringify(normalized);
    if (!inputs.has(key)) inputs.set(key,{count:0});
    const type=inputs.get(key);
    type.count++;
    return {row,type};
  });
}
function networkIndex({publicRequests,publicOffers},id,allowed) {
  const ordinary=x=>x.ownerIsApprovedAgent===false && cityId(x)!==undefined;
  const requests=classes(publicRequests.filter(ordinary).sort(compareIds));
  const offers=classes(publicOffers.filter(ordinary).sort(compareIds));
  const byCity=new Map();
  const bucket=x=>x.category+'|'+cityId(x);
  requests.forEach(({row},i)=>{
    const key=bucket(row);
    if(!byCity.has(key)) byCity.set(key,[]);
    byCity.get(key).push(i);
  });
  const batch=createRankingBatch();
  const agent={id,approved:true,active:true};
  let memoSize=0;
  const labels=new WeakMap();
  function verdict(request,offer) {
    const group=offer.type;
    const saved=group.memo?.get(request.type);
    if(saved!==undefined)return saved;
    const result=batch.confirmedNetwork(request.row,offer.row,agent);
    // Keep only repeated profiles, with a bound even on highly diverse feeds.
    if((group.count>1 || request.type.count>1) && memoSize<4096) {
      (group.memo ??= new Map()).set(request.type,result);
      memoSize++;
    }
    return result;
  }

  // Compatible only. Rank and coverage descending, then offer ID, then
  // request ID ascending. One compact run per offer/score, not a full tree of
  // reasons and checks for every result. No input limit or page-local ranking.
  const runs=[];
  for(const offer of offers) {
    const bands=new Map();
    for(const i of byCity.get(bucket(offer.row)) || []) {
      const request=requests[i];
      if(request.row.ownerId===offer.row.ownerId || !allowed(request.row,offer.row)) continue;
      const score=verdict(request,offer);
      if(!score) continue;
      const key=score.rankIndex*101+score.evidenceCoverage;
      if(!bands.has(key)) bands.set(key,[]);
      bands.get(key).push(i);
    }
    for (const [key,indexes] of bands) runs.push({key,offer,indexes:Uint32Array.from(indexes)});
  }
  runs.sort((a,b)=>b.key-a.key || compareIds(a.offer.row,b.offer.row));
  let length=0;
  for(const run of runs){run.start=length;length+=run.indexes.length;}
  return {length,slice(start,end){
    const result=[];
    let low=0,high=runs.length;
    while(low<high) {
      const mid=(low+high)>>>1;
      if(runs[mid].start+runs[mid].indexes.length<=start) low=mid+1;
      else high=mid;
    }
    for(let n=low;n<runs.length && runs[n].start<end;n++){
      const {offer,indexes,start:base}=runs[n];
      for(let j=Math.max(0,start-base);j<indexes.length && base+j<end;j++){
        const request=requests[indexes[j]];
        const baseScore=verdict(request,offer);
        if (!labels.has(baseScore)) labels.set(baseScore,adapt(baseScore));
        const score=labels.get(baseScore);
        result.push({request:request.row,candidates:[{offer:offer.row,...score}],bestScore:score.rankIndex});
      }
    }
    return result;
  }};
}
