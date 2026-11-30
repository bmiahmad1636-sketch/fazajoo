/** ME03 preview adapter. Uses the same normalized listings and rental bridge as ME01/02.
 * Search intent is partial, not a saved demand ad. No scores or eligibility for live alerts. */
import {parsePersianSearch,normalizePersianSearch,VERSION} from './persian-search-me03.mjs';
import {normalizeListing} from './engine.mjs';
import {numericOrNull} from '../../src/utils/spaceProfile.js';
import {readRentalTermSnapshot} from '../../src/utils/rentalTermBridge.js';
const key=s=>normalizePersianSearch(s).replace(/^(?:شهر|شهرستان)\s+/,'').replace(/\s+/g,'');
const present=x=>x!==null&&x!==undefined&&x!=='';
const count=x=>{if(!present(x)||typeof x==='boolean')return null;const t=normalizePersianSearch(x);return /^\d{1,6}$/.test(t)?Number(t):null;};
const enumValues={cover:['covered','open'],vehicleUsage:['car','motorcycle','both','other'],spaceType:['indoor','container','outdoor'],power:['three','single','both','none'],vehicleAccess:['none','van','truck','trailer'],privacy:['private','shared'],propertyType:['apartment','house','villa','suite','penthouse','room','other'],accommodationType:['villa','garden_villa','cottage','rural','suite','other']};
const features={residential:{elevator:'elevator',parking:'parking',storage:'storage',balcony:'balcony',furnished:'furnished'},villa:{pool:'pool',heated_pool:'heatedPool',furnished:'furnished',private_yard:'yard'}};
function evaluateCriterion(c,a,o,req){
 const {key:k,op,value:v}=req;let actual=null;
 if(k.startsWith('feature:')){
  const f=k.slice(8),detailKey=features[c]?.[f],details=c==='villa'?o.villaDetails:c==='residential'?o.residentialDetails:{};
  const flag=detailKey?details[detailKey]:null,positive=Array.isArray(a.features)&&a.features.includes(f);
  // A copied positive that conflicts with explicit false is unknown. Absence
  // from a positive-only feature list is NOT proof of absence.
  if(positive&&flag===false)return 'unknown';
  if(positive||flag===true)actual=true;else if(flag===false)actual=false;
 }else if(k==='bedrooms')actual=count(c==='villa'?o.villaDetails.bedrooms:o.residentialDetails.bedrooms);
 else if(k==='capacity')actual=count(c==='villa'?o.villaDetails.capacity:a.eventCapacity);
 else if(['heightM','frontageM','powerCapacityKw'].includes(k))actual=numericOrNull(a[k]);
 else if(k==='propertyType'){
  if(present(a.propertyType)&&present(o.residentialDetails.propertyType)&&a.propertyType!==o.residentialDetails.propertyType)return 'unknown';
  actual=a.propertyType??o.residentialDetails.propertyType;
 }else actual=a[k];
 if(enumValues[k]&&!enumValues[k].includes(actual))return 'unknown';
 if(!present(actual)||actual==='unknown'||actual==='other'&&['vehicleUsage','propertyType','accommodationType'].includes(k))return 'unknown';
 let matches;
 if(k==='vehicleAccess'){const order=enumValues[k];matches=order.indexOf(actual)>=order.indexOf(v);}
 else if(['vehicleUsage','power'].includes(k))matches=actual===v||actual==='both';
 else if(op==='gte'||op==='gt')matches=op==='gte'?actual>=v:actual>v;
 else matches=actual===v;
 return (op==='neq'?!matches:matches)?'match':'conflict';
}
export function inspectPersianSearchOffer(text,offer,{viewerId}={}){
 const intent=parsePersianSearch(text),q=intent.criteria,o=normalizeListing(offer),checks=[],preferences=[];
 const check=(code,state)=>checks.push({code,state});
 const finish=()=>({version:VERSION,offerId:o.id??null,status:checks.some(x=>x.state==='conflict')?'incompatible':checks.some(x=>x.state==='unknown')?'needs_review':'matches_stated_filters',checks,preferences,eligible:false,autoNotify:false,rankIndex:null});
 // Never evaluate tentative facts as definitive if parsing was incomplete.
 if(intent.status!=='ready_for_confirmation'){check('search-intent-unconfirmed','unknown');return finish();}
 check('listing-direction',o.listingType==='offer'?'match':'conflict');
 check('category',q.category===o.category?'match':'conflict');
 check('offer-active',o.status==='active'?'match':present(o.status)?'conflict':'unknown');
 if(o.legalHold===true)check('offer-legal-hold','conflict');
 if(viewerId!=null)check('distinct-owners',!present(o.ownerId)?'unknown':String(viewerId)===String(o.ownerId)?'conflict':'match');
 check('city',!key(o.city)?'unknown':key(o.city)===key(q.city)?'match':'conflict');
 if(checks.some(x=>x.state==='conflict'))return finish();
 const a=o.spaceAttributes?.schemaVersion===1&&o.spaceAttributes.category===o.category&&o.spaceAttributes.values&&typeof o.spaceAttributes.values==='object'&&!Array.isArray(o.spaceAttributes.values)?o.spaceAttributes.values:{};
 if(!Object.keys(a).length)check('structured-offer','unknown');
 const area=numericOrNull(o.area);
 if(q.area.min!==null)check('min-area',area===null?'unknown':(q.area.minExclusive?area>q.area.min:area>=q.area.min)?'match':'conflict');
 if(q.area.max!==null)check('max-area',area===null?'unknown':(q.area.maxExclusive?area<q.area.max:area<=q.area.max)?'match':'conflict');
 if(q.area.target!==null)preferences.push({code:'target-area',state:area===null?'unknown':area===q.area.target?'match':'unmet'});
 const snapshot=readRentalTermSnapshot(o),p=snapshot.profile,f=q.finance;
 if(q.term){check('rental-term',!snapshot.ok||!p.primaryTerm?'unknown':p.primaryTerm===q.term?'match':p.canNegotiateOtherTerm===true?'unknown':'conflict');}
 if(f.rate||f.leaseDeposit||f.securityHold||f.mode){
  if(!snapshot.ok||p.primaryTerm!==q.term)check('contract-finance','unknown');
  else{
   if(f.mode)check('financial-mode',!['rent_only','deposit_rent','full_deposit'].includes(a.financialMode)?'unknown':f.mode===a.financialMode?'match':'conflict');
   if(q.term==='long'&&!['rent_only','deposit_rent','full_deposit'].includes(a.financialMode))check('offer-financial-mode-unknown','unknown');
   const amountCheck=(code,limit,actual)=>check(code,limit.bound!=='max'||actual===null?'unknown':(limit.exclusive?actual<limit.amountRial:actual<=limit.amountRial)?'match':'conflict');
   if(f.rate){if(p.rateUnit!==f.rate.unit)check('rent-period','unknown');else amountCheck('rent-budget',f.rate,p.rateAmountRial);}
   else if(p.rateAmountRial!==null)check('rent-budget-unspecified','unknown');
   if(f.leaseDeposit)amountCheck('lease-deposit-budget',f.leaseDeposit,p.leaseDepositRial);
   else if(p.leaseDepositRial!==null||q.term==='long'&&['full_deposit','deposit_rent'].includes(a.financialMode))check('lease-deposit-budget-unspecified','unknown');
   if(f.securityHold)amountCheck('security-hold-budget',f.securityHold,p.securityHoldRial);
   else if(p.securityHoldRial!==null)check('security-hold-budget-unspecified','unknown');
  }
 }
 for(const r of q.requirements)check(r.key,evaluateCriterion(q.category,a,o,r));
 for(const r of q.preferences){const state=evaluateCriterion(q.category,a,o,r);preferences.push({code:r.key,state:state==='conflict'?'unmet':state});}
 return finish();
}
