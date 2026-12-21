/** SM03B offline evidence evaluator. No live routing, authorization, persistence or alerts.
 * Score is coverage of stated criteria, not probability, not ME agent score. */
import {parsePersianSearchSM03A,normalizePersianSearch} from './persian-search-sm03a.mjs';
import {normalizeListing} from './engine.mjs';
import {readRentalTermSnapshot} from '../../src/utils/rentalTermBridge.js';
import CITIES from '../../src/data/iran-cities-official-1404.json' with {type:'json'};
import * as p from '../../src/utils/parkingOffer.js';
import * as s from '../../src/utils/storageOffer.js';
import * as w from '../../src/utils/industrialOffer.js';
import {shedActivitiesFor} from '../../src/utils/shedRequest.js';
import * as sh from '../../src/utils/shopOffer.js';
import * as l from '../../src/utils/landOffer.js';
import * as r from '../../src/utils/residentialOffer.js';
import * as v from '../../src/utils/villaOffer.js';
import * as g from '../../src/utils/gardenOffer.js';
import * as o from '../../src/utils/otherOffer.js';
export const VERSION='SM03B-preview.1';
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const present=x=>x!==null&&x!==undefined&&x!=='';
const key=x=>typeof x==='string'?normalizePersianSearch(x).replace(/^(?:شهر|شهرستان)\s+/,'').replace(/\s+/g,''):'';
const cities=new Map();
for(const c of CITIES){const k=key(c.name);if(!cities.has(k))cities.set(k,[]);cities.get(k).push(c.id);}
const allowed={parking:{cover:p.PARKING_OFFER_COVER,vehicleUsage:p.PARKING_OFFER_USAGE,access:p.PARKING_OFFER_ACCESS,parkingStyle:p.PARKING_OFFER_STYLE},storage:{spaceType:s.STORAGE_TYPES,access:s.STORAGE_ACCESS,vehicleAccess:s.STORAGE_VEHICLES,loadingMethod:s.STORAGE_LOADING},warehouse:{spaceType:w.INDUSTRIAL_TYPES,power:w.INDUSTRIAL_POWER,vehicleAccess:w.INDUSTRIAL_VEHICLES,operationHours:w.INDUSTRIAL_HOURS},shop:{spaceType:sh.SHOP_OFFER_TYPES,floor:sh.SHOP_OFFER_FLOORS,locationPreference:sh.SHOP_OFFER_LOCATIONS},land:{landType:l.LAND_OFFER_TYPES,accessRoad:l.LAND_OFFER_ROADS,locationType:l.LAND_OFFER_LOCATION,irrigation:l.LAND_OFFER_IRRIGATION},residential:{propertyType:r.RESIDENTIAL_OFFER_TYPES},villa:{accommodationType:v.VILLA_OFFER_TYPES,privacy:v.VILLA_OFFER_PRIVACY},garden:{gardenType:g.GARDEN_OFFER_TYPES,privacy:g.GARDEN_OFFER_PRIVACY,accessRoad:g.GARDEN_OFFER_ROADS},other:{layout:o.OTHER_LAYOUTS,access:o.OTHER_ACCESS}};
const lists={parking:{securityFeatures:p.PARKING_OFFER_SECURITY},storage:{allowedPurposes:s.STORAGE_PURPOSES,features:s.STORAGE_FEATURES},shop:{allowedActivities:sh.SHOP_OFFER_ACTIVITIES,features:sh.SHOP_OFFER_FEATURES},land:{allowedPurposes:l.LAND_OFFER_PURPOSES,waterSources:l.LAND_OFFER_WATER,features:l.LAND_OFFER_FEATURES},garden:{allowedPurposes:g.GARDEN_OFFER_PURPOSES,features:g.GARDEN_OFFER_FEATURES},other:{features:o.OTHER_FEATURES}};
const flags={residential:{elevator:'elevator',parking:'parking',storage:'storage',balcony:'balcony',furnished:'furnished'},villa:{pool:'pool',heated_pool:'heatedPool',furnished:'furnished',private_yard:'yard',barbecue:'barbecue'}};
const has=(opts,x)=>Array.isArray(opts)&&opts.some(([id])=>id===x);
const unknownEnum=x=>!present(x)||['unknown','other','any','flexible','scheduled'].includes(x);
const numeric=(x,{integer=false,zero=false}={})=>{if(typeof x!=='string'&&typeof x!=='number')return null;const t=normalizePersianSearch(x);if(!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(t))return null;const n=Number(t.replace(/,/g,''));return Number.isFinite(n)&&n<=1e12&&(zero?n>=0:n>0)&&(!integer||Number.isSafeInteger(n))?n:null;};
const verdict=(actual,req)=>actual===null?'unknown':(req.op==='gte'?actual>=req.value:req.op==='gt'?actual>req.value:req.op==='neq'?actual!==req.value:actual===req.value)?'match':'conflict';
function criterion(c,a,n,req){
 const {key:k,value,op}=req;
 if(k.startsWith('feature:')||k.startsWith('contains:')){
  const feature=k.startsWith('feature:'), f=feature?k.slice(8):value, field=feature?'features':k.slice(9);
  const detailKey=feature?flags[c]?.[f]:null;
  const details=c==='villa'?n.villaDetails:c==='residential'?n.residentialDetails:{};
  const flag=detailKey?details[detailKey]:undefined;
  const arr=a[field];
  let opts=lists[c]?.[field];
  if(c==='warehouse')opts=field==='features'?w.industrialFeaturesFor(a.spaceType):field==='allowedActivities'?shedActivitiesFor(a.spaceType):null;
  if(c==='villa'&&field==='features')opts=[...v.VILLA_OFFER_EXTRAS,...Object.keys(flags.villa).map(x=>[x])];
  if(c==='residential'&&field==='features')opts=Object.keys(flags.residential).map(x=>[x]);
  if(!has(opts,f))return 'unknown';
  if(c==='land'&&field==='waterSources'&&Array.isArray(arr)&&arr.includes('none')&&arr.some(x=>x!=='none'))return 'unknown';
  const positive=Array.isArray(arr)&&arr.includes(f);
  if(positive&&flag===false)return 'unknown';
  // Positive-only checkbox arrays: omitted values do not prove absence.
  const actual=positive||flag===true?true:flag===false?false:null;
  return verdict(actual,{op,value:true});
 }
 if(['heightM','frontageM','powerCapacityKw','bedrooms','capacity'].includes(k)){
  if(k==='heightM'&&c==='storage'&&a.spaceType==='outdoor')return 'unknown';
  if(k==='frontageM'&&c==='shop'&&['mall','complex','booth'].includes(a.spaceType))return 'unknown';
  if(k==='powerCapacityKw'&&a.power==='none')return 'unknown';
  const raw=k==='bedrooms'?(c==='villa'?n.villaDetails.bedrooms:n.residentialDetails.bedrooms):k==='capacity'?(c==='villa'?n.villaDetails.capacity:a.eventCapacity):a[k];
  return verdict(numeric(raw,{integer:['bedrooms','capacity'].includes(k),zero:k==='bedrooms'}),req);
 }
 let actual=a[k];
 if(k==='propertyType'){
  const d=n.residentialDetails.propertyType;
  if(present(actual)&&present(d)&&actual!==d)return 'unknown';
  actual=actual??d;
 }
 const opts=allowed[c]?.[k];
 if(!has(opts,actual)||!has(opts,value)||unknownEnum(actual))return 'unknown';
 // A dual-use declaration explicitly includes both single capabilities.
 if(['power','vehicleUsage'].includes(k)&&actual==='both'&&value!=='both')return op==='neq'?'conflict':'match';
 // Larger vehicle access is not proof of suitability for every smaller vehicle.
 // Similarly no inference between opening-hour categories.
 if(k==='vehicleAccess'&&actual!==value&&actual!=='none'&&value!=='none')return 'unknown';
 return verdict(actual,req);
}
function evaluateParsed(intent,raw,viewerId){
 const q=intent.criteria,n=normalizeListing(raw),checks=[],preferences=[];
 const check=(code,state,scope='criterion')=>{if(!checks.some(x=>x.code===code&&x.state===state&&x.scope===scope))checks.push({code,state,scope});};
 const pref=(code,state)=>{const normalized=state==='conflict'?'unmet':state;if(!preferences.some(x=>x.code===code&&x.state===normalized))preferences.push({code,state:normalized});};
 const finish=()=>{
  const status=checks.some(x=>x.state==='conflict')?'incompatible':checks.some(x=>x.state==='unknown')?'needs_review':'matches_stated_filters';
  // No score on missing mandatory evidence or unknown preference; 100 means only
  // the expressed checks matched, never full listing suitability or authorization.
  const relevant=checks.filter(x=>x.scope==='criterion');
  const count=relevant.length+preferences.length;
  const previewScore=status==='matches_stated_filters'&&count>0&&!preferences.some(x=>x.state==='unknown')?Math.round(100*(relevant.length+preferences.filter(x=>x.state==='match').length)/count):null;
  return {version:VERSION,offerId:typeof n.id==='string'||typeof n.id==='number'?n.id:null,status,checks,preferences,previewScore,scoreMeaning:'stated-criteria-only',eligible:false,autoNotify:false,rankIndex:null};
 };
 if(intent.status!=='ready_for_confirmation'){check('intent-needs-clarification','unknown','gate');return finish();}
 check('direction',n.listingType==='offer'?'match':present(n.listingType)?'conflict':'unknown','gate');
 check('active',n.status==='active'?'match':present(n.status)?'conflict':'unknown','gate');
 if(n.legalHold===true||raw?.legal_hold===true||raw?.legalHold===true)check('legal-hold','conflict','gate');else if(present(n.legalHold)&&n.legalHold!==false)check('legal-hold','unknown','gate');
 if(viewerId!==undefined&&viewerId!==null)check('distinct-owner',!present(n.ownerId)?'unknown':String(viewerId)===String(n.ownerId)?'conflict':'match','gate');
 check('category',!present(n.category)?'unknown':q.category===n.category?'match':'conflict');
 const ids=cities.get(key(n.city));
 check('city',ids?.length===1?ids[0]===q.cityId?'match':'conflict':'unknown');
 if(checks.some(x=>x.state==='conflict'))return finish();
 const attrs=n.spaceAttributes;
 if(attrs.schemaVersion!==1||attrs.category!==q.category||!obj(attrs.values)||!Object.keys(attrs.values).length){check('typed-offer','unknown','gate');return finish();}
 const a=attrs.values;
 if(q.category==='shop'&&a.transferType==='key_money'||q.category==='land'&&(a.paymentType==='crop_share'||a.transactionKind==='crop_share'))check('special-transaction','unknown','gate');
 const area=numeric(n.area);
 if(q.area.min!==null)check('min-area',area===null?'unknown':(q.area.minExclusive?area>q.area.min:area>=q.area.min)?'match':'conflict');
 if(q.area.max!==null)check('max-area',area===null?'unknown':(q.area.maxExclusive?area<q.area.max:area<=q.area.max)?'match':'conflict');
 if(q.area.target!==null)pref('target-area',area===null?'unknown':area===q.area.target?'match':'unmet');
 const f=q.finance, snapshot=readRentalTermSnapshot(n), t=snapshot.profile;
 if(q.term)check('term',!snapshot.ok||!t.primaryTerm?'unknown':t.primaryTerm===q.term?'match':t.canNegotiateOtherTerm===true?'unknown':'conflict');
 if(f.rate||f.leaseDeposit||f.securityHold||f.mode){
  if(!snapshot.ok||!q.term||t.primaryTerm!==q.term)check('finance-contract','unknown','gate');
  else{
   const mode=a.financialMode, validMode=['rent_only','deposit_rent','full_deposit'].includes(mode);
   if(q.term==='long'&&!validMode)check('financial-mode','unknown','gate');
   if(f.mode)check('financial-mode',!validMode?'unknown':mode===f.mode?'match':'conflict');
   const amount=(code,limit,actual)=>check(code,limit.bound!=='max'||!Number.isSafeInteger(actual)||actual<0?'unknown':(limit.exclusive?actual<limit.amountRial:actual<=limit.amountRial)?'match':'conflict');
   if(f.rate){if(q.term==='long'&&mode==='full_deposit')check('rent-budget','conflict');else if(t.rateUnit!==f.rate.unit)check('rent-period','unknown');else amount('rent-budget',f.rate,t.rateAmountRial);}
   else if(t.rateAmountRial!==null||q.term!=='long'||['rent_only','deposit_rent'].includes(mode))check('rent-budget-unspecified','unknown','gate');
   if(f.leaseDeposit){if(mode==='rent_only')check('deposit-budget','conflict');else amount('deposit-budget',f.leaseDeposit,t.leaseDepositRial);}
   else if(t.leaseDepositRial!==null||q.term==='long'&&['deposit_rent','full_deposit'].includes(mode))check('deposit-budget-unspecified','unknown','gate');
   if(f.securityHold)amount('hold-budget',f.securityHold,t.securityHoldRial);
   else if(t.securityHoldRial!==null)check('hold-budget-unspecified','unknown','gate');
   const rawHold=q.term==='seasonal'?a.seasonalSecurityHoldRial:q.term==='short'?(q.category==='villa'?a.depositRial:a.securityHoldRial):null;
   if(present(rawHold)&&t.securityHoldRial===null)check('hold-invalid-or-unverified','unknown','gate');
  }
 }
 for(const req of q.requirements)check(`${req.key}:${req.op}:${req.value}`,criterion(q.category,a,n,req));
 for(const req of q.preferences)if(!q.requirements.some(x=>x.key===req.key&&x.op===req.op&&x.value===req.value))pref(`${req.key}:${req.op}:${req.value}`,criterion(q.category,a,n,req));
 return finish();
}
// Raw text is parsed internally. Never accept caller-supplied "confirmed" criteria.
export function inspectSmartSearchOfferSM03B(text,offer,{viewerId}={}){return evaluateParsed(parsePersianSearchSM03A(text),offer,viewerId);}

// Parse one server-supplied query once per scan, keeping the parsed intent private.
export function compileSearchFilters(text) {
  const intent = parsePersianSearchSM03A(text);
  return {
    ready: intent.status === 'ready_for_confirmation',
    category: intent.criteria.category,
    city: intent.criteria.city,
    evaluate: (row, viewerId) => evaluateParsed(intent, row, viewerId)
  };
}
