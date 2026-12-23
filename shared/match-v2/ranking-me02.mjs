/** ME02: offline refinement of ME01; live call sites are deliberately untouched. */
import {createPairReader,requestFinance,networkChecks} from './engine.mjs';
import {numericOrNull} from '../../src/utils/spaceProfile.js';
import {CATEGORY_WEIGHTS,RANKING_POLICY,groupFor} from './policy-me02.mjs';
export const VERSION='2.0.0-candidate.2';
const object=v=>v&&typeof v==='object'&&!Array.isArray(v)?v:{};
const present=v=>v!==undefined&&v!==null&&v!=='';
const selected=v=>typeof v==='string'&&v.trim()!==''&&v!=='any';
const typed=o=>o.spaceAttributes?.schemaVersion===1&&o.spaceAttributes.category===o.category?object(o.spaceAttributes.values):{};
const integer=v=>{if(!present(v)||typeof v==='boolean')return null;const s=String(v).trim().replace(/[۰-۹]/g,x=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(x))).replace(/[٠-٩]/g,x=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(x)));if(!/^\d{1,3}$/.test(s))return null;return Number(s);};
const bounded=(v)=>Math.min(1,Math.max(0,v));
const floorPreference=(need,details)=>{
 const raw=String(details.floor??'').trim();const floor=/^(?:همکف|هم کف)$/.test(raw)?0:integer(raw);
 if(floor===null)return 'unknown';
 if(need==='ground')return floor===0?'match':'unmet';
 // No agreed definition of low/upper or whether totalFloors includes ground.
 // Never infer last-floor from an ambiguous building floor count.
 return 'unknown';
};
const weightedCoverage=(checks,category)=>{
 const weights=CATEGORY_WEIGHTS[category];if(!weights)return 0;
 // Classify each check once. Preserve the policy's weight iteration order.
 const counts=Object.create(null);
 for(const check of checks){
  const key=groupFor(check.code);
  const c=counts[key] ??= {total:0,met:0};
  c.total++;
  if(check.state==='match')c.met++;
 }
 let total=0,credit=0;
 for(const [group,weight] of Object.entries(weights)){
  const c=counts[group];if(!c)continue;
  total+=weight;credit+=weight*c.met/c.total;
 }
 return total?Math.round(100*credit/total):0;
};
function financialHeadroom(left,right,m,checks){
 const r=left.row,rt=left.term,ot=right.term;
 if(!rt.ok||!ot.ok||rt.profile.primaryTerm!==ot.profile.primaryTerm)return [];
 const f=requestFinance(r.category,m,rt.profile.primaryTerm),p=ot.profile;
 return [['rent-budget',f.rate,p.rateAmountRial],['lease-deposit-budget',f.deposit,p.leaseDepositRial],['security-hold-budget',f.hold,p.securityHoldRial]].flatMap(([code,limit,amount])=>
  checks.some(x=>x.code===code&&x.state==='match')&&Number.isFinite(limit)&&limit>0&&Number.isFinite(amount)&&amount>=0&&amount<=limit?[{code,value:bounded((limit-amount)/limit)}]:[]);
}
export function evaluateRankedPair(request,offer,context){
 return refine(createPairReader()(request,offer,context));
}
function refine({left,right,base},agent,confirmedOnly=false) {
 if(confirmedOnly && base.status==='incompatible')return null;
 const r=left.row,o=right.row;
 const checks=new Map(base.checks.map(x=>[x.code,{...x}])),preferences=[];
 const set=(code,state)=>checks.set(code,{code,state});
 const replaceReview=(code,state)=>{if(checks.get(code)?.state==='unknown')set(code,state);};
 const m=object(left.metadata),a=typed(o);
 // Do not reinterpret early invalid pairs; additional checks cannot resurrect them.
 if(base.status!=='incompatible'){
  if(r.category==='residential'&&['ground','low','upper','last'].includes(m.floorPreference)){
   if(checks.get('residential-floor-review')?.state==='unknown')checks.delete('residential-floor-review');
   preferences.push({code:'residential-floor-preference',state:floorPreference(m.floorPreference,o.residentialDetails)});
  }
  if(r.category==='land'){
   // Both forms label frontage as a minimum. Other multi-select semantics are
   // not fully explicit; positive evidence may resolve review, absence cannot.
   const n=numericOrNull(m.frontage),actual=numericOrNull(a.frontageM);
   if(present(m.frontage))replaceReview('land-frontage-review',n===null||actual===null?'unknown':actual>=n?'match':'conflict');
   for(const [key,ownerKey] of [['purposes','allowedPurposes'],['crops','crops'],['waterSources','waterSources']]){
    const wanted=m[key],available=a[ownerKey];
    if(Array.isArray(wanted)&&wanted.length&&Array.isArray(available)&&wanted.every(x=>typeof x==='string'&&x!=='other'&&available.includes(x)))replaceReview(`land-${key}-review`,'match');
    if(key==='waterSources'&&Array.isArray(wanted)&&wanted.some(x=>x!=='none')&&Array.isArray(available)&&available.length===1&&available[0]==='none')replaceReview('land-waterSources-review','conflict');
   }
   if(selected(m.irrigation)&&m.irrigation!=='other'&&m.irrigation===a.irrigation)replaceReview('land-irrigation-review','match');
  }
  if(r.category==='shop'&&present(m.frontage)&&numericOrNull(m.frontage)===null)set('shop-frontage-invalid','unknown');
  if(r.category==='garden'&&m.waterPreference==='available'&&checks.get('garden-water')?.state==='match'&&!['well','share','canal','network'].includes(o.gardenDetails.waterSource))set('garden-water','unknown');
  // ME01's numeric adapter drops zero or invalid request counts. Preserve invalid
  // explicit values as uncertainty rather than silently omitting the criterion.
  for(const key of ['minArea','maxArea','minHeight','powerCapacity'])if(present(m[key])&&numericOrNull(m[key])===null)set(`invalid-request-${key}`,'unknown');
  if(present(m.minBedrooms)){
   const need=integer(m.minBedrooms),actual=integer(r.category==='villa'?o.villaDetails.bedrooms:o.residentialDetails.bedrooms);
   if(need===null)set('invalid-request-minBedrooms','unknown');
   else if(need===0&&['villa','residential'].includes(r.category))set('bedrooms',actual===null?'unknown':'match');
  }
  if(r.category==='villa'&&present(m.guests)&&integer(m.guests)===null)set('invalid-request-guests','unknown');
 }
 // Villa attributes copy these flags from villaDetails at write time. A stale
 // positive copy must not override a contradictory explicit false in details.
 if(r.category==='villa'&&Array.isArray(m.amenities)&&Array.isArray(a.features)){
  const flags={pool:'pool',heated_pool:'heatedPool',parking:'parking',private_yard:'yard',furnished:'furnished',barbecue:'barbecue',wifi:'wifi',pet_friendly:'petFriendly'};
  for(const [feature,key] of Object.entries(flags))if(m.amenities.includes(feature)&&a.features.includes(feature)&&o.villaDetails[key]===false&&checks.get(`feature:${feature}`)?.state==='match')set(`feature:${feature}`,'unknown');
 }
 // Explicit legal hold is handled conservatively even in shadow recommendations.
 if(r.legalHold===true)set('request-legal-hold','conflict');if(o.legalHold===true)set('offer-legal-hold','conflict');
 const all=[...checks.values()];
 if(agent!==undefined) all.push(...networkChecks(r,o,agent));
 if(confirmedOnly && all.some(x=>x.state!=='match'))return null;
 return finalize(left,right,m,all,preferences);
}
function finalize(left,right,m,checks,preferences){
 const r=left.row;
 const matched=checks.filter(x=>x.state==='match').map(x=>x.code),conflicts=checks.filter(x=>x.state==='conflict').map(x=>x.code),unknown=checks.filter(x=>x.state==='unknown').map(x=>x.code);
 const status=conflicts.length?'incompatible':unknown.length?'needs_review':'compatible';
 const evidenceCoverage=status==='compatible' && checks.length && Object.hasOwn(CATEGORY_WEIGHTS,r.category)
   ? 100 : weightedCoverage(checks,r.category);
 const margins=status==='compatible'?financialHeadroom(left,right,m,checks):[];
 // Index is NOT a probability or eligibility threshold. Explicit soft preference
 // gets 20% when present; comparable price headroom gets at most 10%.
 const pWeight=preferences.length?RANKING_POLICY.preferenceWeight:0;
 const fWeight=margins.length?RANKING_POLICY.budgetHeadroomWeight*(CATEGORY_WEIGHTS[r.category]?.contract??0)/40:0;
 const pFit=preferences.length?preferences.reduce((s,p)=>s+(p.state==='match'?1:0),0)/preferences.length:0;
 const fFit=margins.length?margins.reduce((s,x)=>s+x.value,0)/margins.length:0;
 const rankIndex=status==='compatible'?Math.round(100*(1-pWeight-fWeight+pWeight*pFit+fWeight*fFit)):null;
 return {version:VERSION,status,eligible:status==='compatible',score:null,rankIndex,evidenceCoverage,matched,unknown,conflicts,checks,preferences,
  budgetHeadroom:margins.map(x=>({code:x.code,percent:Math.round(x.value*100)}))};
}
export function rankRefinedCandidates(request,offers=[]){
 const order={compatible:0,needs_review:1,incompatible:2};
 return offers.map(offer=>({offerId:offer?.id??null,...evaluateRankedPair(request,offer)})).sort((a,b)=>order[a.status]-order[b.status]||((b.rankIndex??-1)-(a.rankIndex??-1))||(a.status==='needs_review'?b.evidenceCoverage-a.evidenceCoverage:0)||String(a.offerId??'').localeCompare(String(b.offerId??''),'en'));
}
export function evaluateRankedNetworkPair(request,offer,agent={}){
 return refine(createPairReader()(request,offer),agent);
}

// Only callers holding an immutable set of display rows share preprocessing.
// A new feed creates a new reader. No verdict is shared across actors or edits.
export function createRankingBatch() {
 const read=createPairReader();
 return {
   direct:(r,o,context)=>refine(read(r,o,context)),
   confirmedNetwork:(r,o,agent)=>refine(read(r,o),agent,true)
 };
}
