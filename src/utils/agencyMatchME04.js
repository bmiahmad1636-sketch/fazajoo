import { evaluateRankedPair, evaluateRankedNetworkPair } from '../../shared/match-v2/ranking-me02.mjs';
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
// Category index avoids comparing unrelated categories; exact city is checked in the engine.
function indexOffers(offers){const groups=new Map();for(const x of offers){const k=x.category; if(!groups.has(k))groups.set(k,[]);groups.get(k).push(x);}return groups;}
function rank(request,index,score){return (index.get(request.category)||[]).map(offer=>({offer,...score(request,offer)})).filter(x=>x.status!=='incompatible').sort(compareAgencyCandidates);}
function group(requests,offers,score,network=false){const index=indexOffers(offers);return requests.flatMap(request=>{const candidates=rank(request,index,score);return network?candidates.filter(x=>x.eligible).map(c=>({request,candidates:[c],bestScore:c.rankIndex})):candidates.length?[{request,candidates,bestScore:candidates[0].rankIndex}]:[];}).sort((a,b)=>compareAgencyCandidates(a.candidates[0],b.candidates[0])||String(a.request.id).localeCompare(String(b.request.id),'en'));}
export function buildAgencyDashboardME04({parkings=[],currentUser=null}={}){
 const id=currentUser?.uid;const active=uniqueActive(parkings);const offers=active.filter(x=>x.listingType==='offer'),requests=active.filter(x=>x.listingType==='wanted');
 const myOffers=id?offers.filter(x=>x.ownerId===id):[],myRequests=id?requests.filter(x=>x.ownerId===id):[];
 const external=x=>x.ownerId!==id && x.agencyNetworkConsent===true && typeof x.ownerIsApprovedAgent==='boolean';
 const publicOffers=id?offers.filter(external):[],publicRequests=id?requests.filter(external):[];
 // An ordinary party opts in on their own listing. A peer introduction requires both.
 const direct=(request,offer)=>{
   const [mine,other]=request.ownerId===id ? [request,offer] : [offer,request];
   if (other.ownerIsApprovedAgent && mine.agencyNetworkConsent!==true) return {status:'incompatible'};
   const result=scoreAgencyPair(request,offer);
   return other.ownerIsApprovedAgent && !result.eligible ? {status:'incompatible'} : result;
 };
 const network=x=>x.agencyNetworkConsent===true&&x.ownerIsApprovedAgent===false;
 return {offers,requests,myOffers,myRequests,myOfferOpportunities:group(publicRequests,myOffers,direct),myRequestMatches:group(myRequests,publicOffers,direct),officeMatches:group(myRequests,myOffers,(r,o)=>scoreAgencyOfficePair(r,o,id)),networkOpportunities:group(publicRequests.filter(network),publicOffers.filter(network),(r,o)=>scoreAgencyNetworkPair(r,o,id),true)};
}

// Capacity applies to one exact pair. It never removes the listing from other
// opportunities, direct matches, or a previous recipient's valid work links.
export function visibleNetworkME06(groups, feed) {
 if (!feed || !Array.isArray(feed.full) || !Array.isArray(feed.allowedStarts) || !Array.isArray(feed.quota?.unlocked)) return [];
 const full=new Set(feed.full);
 const received=new Set(feed.quota.unlocked.map(u=>u.requestSpaceId+':'+u.offerSpaceId));
 return groups.filter(({request,candidates})=>{
   const offer=candidates[0].offer;
   const key=request.id+':'+offer.id;
   if (received.has(key)) return true;
   if (full.has(key) || request.networkPending || offer.networkPending) return false;
   const starts=Number(request.networkNeedsStart)+Number(offer.networkNeedsStart);
   return feed.allowedStarts[starts]===true;
 });
}
