/** ME01: pure, offline candidate engine. Never publishes, unlocks or notifies.
 * The public verdict distinguishes confirmed evidence from missing evidence.
 * Existing production call sites are deliberately not wired in this phase. */
import { toSpaceProfile, readDemandMetadata, SPACE_STANDARD_V1 } from '../../src/utils/spaceProfile.js';
import { compareSpaceProfiles } from '../../src/utils/spaceCompatibility.js';
import { readRentalTermSnapshot } from '../../src/utils/rentalTermBridge.js';
import { parseRialAmount } from '../rental-term-core.mjs';
import POLICY from '../rental-term-policy.v1.json' with {type:'json'};
import { cityDecision } from './city-me07.mjs';
export const VERSION = '2.0.0-candidate.1';
const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
const positive = x => {const n=parseRialAmount(x);return n!==null&&n>0?n:null;};
const declared = x => x!==null&&x!==undefined&&x!=='';
const MODE = new Set(['rent_only','deposit_rent','full_deposit']);
const FIVE = new Set(['parking','storage','warehouse','shop','land']);
const unitMap = {hour:'hour',hourly:'hour',day:'day',daily:'day',night:'night',nightly:'night',week:'week',weekly:'week',month:'month',monthly:'month',year:'year',yearly:'year',season:'season',seasonal:'season'};
const sideOf = x => x.listingType ?? x.listing_type;
const attrs = x => x.spaceAttributes?.schemaVersion===1&&x.spaceAttributes.category===x.category ? obj(x.spaceAttributes.values) : {};
// SQL row and browser object are projected into exactly the same fields; no PII output.
export function normalizeListing(input) {
 const x=obj(input);
 return {id:x.id,ownerId:x.ownerId??x.owner_id,listingType:sideOf(x),category:x.category,city:x.city,status:x.status,
 area:x.area,price:x.price,priceType:x.priceType??x.price_type,description:x.description,
 residentialDetails:obj(x.residentialDetails??x.residential_details),villaDetails:obj(x.villaDetails??x.villa_details),gardenDetails:obj(x.gardenDetails??x.garden_details),shopDetails:obj(x.shopDetails??x.shop_details),spaceAttributes:obj(x.spaceAttributes??x.space_attributes),
 agencyNetworkConsent:x.agencyNetworkConsent??x.agency_network_consent,ownerIsApprovedAgent:x.ownerIsApprovedAgent??x.owner_is_approved_agent,
 legalHold:x.legalHold??x.legal_hold,createdAt:x.createdAt??x.created_at};
}
export function requestFinance(c,m,term) {
 let mode=null,rate=null,deposit=null,hold=null,unit=null;
 if(term==='long') {
   mode=c==='residential'?({rent:'rent_only',deposit:'full_deposit',both:'deposit_rent'}[m.paymentType]??null):c==='garden'?m.longFinancialMode:m.financialMode;
   if(c==='residential'){rate=m.monthlyRent;deposit=m.deposit;}
   else if(c==='villa'||c==='garden'){rate=m.maxBudget;deposit=m.maxDeposit;}
   else if(c==='other'){rate=m.maxMonthlyRentRial;deposit=m.maxDepositRial;}
   else {rate=m.maxRentRial;deposit=m.maxDepositRial;}
   unit=FIVE.has(c)?unitMap[m.longRateUnit]: 'month';
   if(mode==='full_deposit'){rate=null;unit=null;} if(mode==='rent_only')deposit=null;
 } else if(term==='short'){
   if(FIVE.has(c)){rate=m.maxBudgetRial;hold=m.maxSecurityHoldRial;unit=unitMap[m.shortRateUnit];}
   else if(c==='residential'){rate=m.shortMaxBudgetRial;unit=unitMap[m.shortRateUnit];}
   else if(c==='garden'){rate=m.shortMaxBudgetRial;hold=m.shortMaxSecurityHoldRial;unit=unitMap[m.shortRateUnit];}
   else {rate=m.maxBudget;unit=unitMap[m.pricePeriod];if(c==='villa'){if(unit==='day')unit='night';hold=m.maxDeposit;}}
 } else if(term==='seasonal') {
   rate=c==='garden'?m.seasonalMaxBudgetRial:m.maxBudgetRial;hold=c==='garden'?m.seasonalMaxSecurityHoldRial:m.maxSecurityHoldRial;unit='season';
 }
 return {mode,rate:positive(rate),deposit:positive(deposit),hold:positive(hold),unit:unit??null};
}
// Score is a coverage measure, not a success probability. Only confirmed pairs
// have a match percentage. Review and rejected pairs must NOT be auto-notified/unlocked.
const result = checks => {
 const conflicts=checks.filter(x=>x.state==='conflict').map(x=>x.code);
 const unknown=checks.filter(x=>x.state==='unknown').map(x=>x.code);
 const matched=checks.filter(x=>x.state==='match').map(x=>x.code);
 const status=conflicts.length?'incompatible':unknown.length?'needs_review':'compatible';
 return {version:VERSION,status,eligible:status==='compatible',score:status==='compatible'?100:null,
   coverage:checks.length?Math.round(100*matched.length/checks.length):0,matched,conflicts,unknown,checks};
};
// Prepared profiles are read-only and local to one snapshot. Public one-off
// calls still project current input on every call, including server authorization.
function prepare(input) {
 const row=normalizeListing(input);
 let metadata,profile,term;
 return {row,
   get metadata() {
     if(metadata===undefined) metadata=readDemandMetadata(row.category,row.description) ?? null;
     return metadata;
   },
   get profile() {
     if(profile!==undefined) return profile;
     profile=toSpaceProfile(row);
     if(!profile) return profile;
     profile.city=null;
     if(row.listingType==='wanted'){
       profile.maxRentRial=null;
       profile.maxDepositRial=null;
     } else {
       const beds=row.category==='villa'?row.villaDetails.bedrooms:row.residentialDetails.bedrooms;
       if((row.category==='villa'||row.category==='residential')&&declared(beds)&&String(beds).trim()==='0') profile.bedrooms=0;
     }
     return profile;
   },
   get term() { return term ??= readRentalTermSnapshot(row); }
 };
}
export function createPairReader() {
 const cache=new WeakMap();
 function project(input) {
   if(!input || typeof input!=='object') return prepare(input);
   if(!cache.has(input)) cache.set(input,prepare(input));
   return cache.get(input);
 }
 return (request,offer,context)=>{
   const left=project(request),right=project(offer);
   return {left,right,base:comparePrepared(left,right,context)};
 };
}
export function evaluatePair(requestInput,offerInput,context) {
 return comparePrepared(prepare(requestInput),prepare(offerInput),context);
}
function comparePrepared(left,right,{officeAgentId=null}={}) {
 const r=left.row,o=right.row,checks=[];
 const record=(code,state)=>{if(!checks.some(x=>x.code===code))checks.push({code,state});};
 const compare=(code,need,actual,fn=(a,b)=>a===b)=>record(code,!declared(actual)?'unknown':fn(need,actual)?'match':'conflict');
 const checkOptional=(code,need,actual,fn)=>{if(declared(need)&&need!=='any')compare(code,need,actual,fn);};
 if(r.listingType!=='wanted'||o.listingType!=='offer')record('listing-direction','conflict');
 if(!Object.hasOwn(SPACE_STANDARD_V1.categories,r.category)||!Object.hasOwn(SPACE_STANDARD_V1.categories,o.category)||r.category!==o.category)record('category','conflict');else record('category','match');
 for(const [key,x] of [['request',r],['offer',o]])record(`${key}-active`,x.status==='active'?'match':declared(x.status)?'conflict':'unknown');
 // Office matching is an explicit, private recommendation context, never a network permission.
 if(officeAgentId!==null){
  const sameOffice=Boolean(officeAgentId&&r.id&&o.id&&r.id!==o.id&&r.ownerId===officeAgentId&&o.ownerId===officeAgentId&&r.ownerIsApprovedAgent===true&&o.ownerIsApprovedAgent===true);
  record('distinct-office-listings',sameOffice?'match':'conflict');
 }else if(!r.ownerId||!o.ownerId)record('distinct-owners','unknown');else record('distinct-owners',r.ownerId===o.ownerId?'conflict':'match');
 if(r.id&&o.id&&r.id===o.id)record('distinct-listings','conflict');
 if(checks.some(x=>x.state==='conflict'))return result(checks);
 record('city',cityDecision(r,o));
 const m=left.metadata,a=attrs(o),c=r.category;
 if(!m)record('structured-request','unknown');else record('structured-request','match');
 if(!Object.keys(a).length)record('structured-offer','unknown');else record('structured-offer','match');
 // Work on independent profiles, never mutate stored records. Monetary checks are
 // deliberately removed from the historical compatibility adapter: new finance below.
 const rp=left.profile,op=right.profile;
 if(!rp||!op){record('profile','unknown');return result(checks);}
 if(rp.minAreaSqm!==null&&rp.maxAreaSqm!==null&&rp.minAreaSqm>rp.maxAreaSqm)record('invalid-area-range','conflict');
 // Existing category-specific checks are reused, but term/finance handled centrally.
 // Free-text and ambiguous enumerations stay under review.
 const physical=compareSpaceProfiles(rp,op);
 const termCodes=new Set(['parking-rental-term','residential-term-unknown','residential-rental-term','residential-alternative-term-price-and-contract-review','other-term-unknown-or-negotiable','other-alternative-term-and-price-review','other-rental-term','industrial-alternative-term-price-and-contract-review','industrial-rental-term','shop-rental-term-unknown','shop-alternative-term-and-price-review','shop-rental-term','land-term-unknown','land-alternative-term-and-price-review','land-primary-term','garden-term-unknown','garden-rental-term','garden-alternative-term-and-pricing-review','garden-contract-pricing-not-comparable','villa-alternative-term-price-and-contract-review','villa-rental-term','villa-contract-mode']);
 for(const [list,state] of [[physical.matched,'match'],[physical.conflicts,'conflict'],[physical.unknown,'unknown']])for(const code of list)if(!termCodes.has(code)&&code!=='city')record(code,state);
 const meta=obj(m);
 const required={parking:['vehicleUsage'],storage:['purpose'],warehouse:['spaceType','activity'],shop:['spaceType','activity','transferType'],residential:['propertyType'],villa:['accommodationType','guests'],garden:['purpose'],land:['primaryPurpose'],other:['requestText']};
 for(const field of required[c]||[])if(!declared(meta[field]))record(`request-${field}-missing`,'unknown');
 // Explicit unknown values in selected owner enums must not masquerade as data.
 if(c==='parking'&&a.vehicleUsage==='other')record('parking-owner-special-use-review','unknown');
 if(c==='villa'&&meta.privacyRequired===true&&a.privacy==='unknown')record('villa-privacy-unknown','unknown');
 if(c==='garden'&&meta.purpose==='event'&&!positive(meta.eventGuests))record('event-capacity-unknown','unknown');
 if(c==='residential'&&a.otherType&&a.propertyType==='other')record('residential-other-type-review','unknown');
 if(c==='villa'&&a.accommodationType==='other')record('villa-other-type-review','unknown');
 if(c==='land'&&declared(meta.areaUnit)&&!['sqm','hectare'].includes(meta.areaUnit))record('land-area-unit-unknown','unknown');
 // Additional known constraints not modeled by the old adapter; uncertain legal
 // or free-text conditions cannot silently be marked as satisfied.
 const note=String(r.description??'').replace(/^\[کاربری پارکینگ: [^\]\n]*\]\n?/,'').replace(/^\[FAZAJOO_[^\]\n]*\]\n?/,'').trim();
 if(note||['requirements','treesNote','otherPurpose','otherType','otherActivity','otherSpaceType','legalNotes','soilNotes','cropShareNotes','requestText'].some(k=>typeof meta[k]==='string'&&meta[k].trim()))record('free-text-review','unknown');
 if(c==='land'){
   for(const k of ['purposes','crops','waterSources','agriFacilities'])if(Array.isArray(meta[k])&&meta[k].length)record(`land-${k}-review`,'unknown');
   for(const k of ['purposeDetails','landShape','frontage','agricultureType','waterRight','irrigation','season'])if((typeof meta[k]==='object'?Object.keys(obj(meta[k])).length:declared(meta[k]))&&meta[k]!=='any')record(`land-${k}-review`,'unknown');
   if(meta.partialAllowed===true||meta.openToOtherUses===true)record('land-alternative-use-area-review','unknown');
 }
 // Check explicit demand fields in the real metadata, never assume generic headline
 // price is the entire contract. For special transaction types, only manual review.
 const special=c==='shop'&&(meta.transferType==='key_money'||a.transferType==='key_money')||c==='land'&&(meta.transactionKind==='crop_share'||meta.paymentType==='crop_share'||a.transactionKind==='crop_share'||a.paymentType==='crop_share');
 if(special){record('special-transaction-review','unknown');return result(checks);}
 const rt=left.term,ot=right.term;
 const term=rt.profile.primaryTerm,ownerTerm=ot.profile.primaryTerm;
 if(!rt.ok||!ot.ok||!term||!ownerTerm){record('rental-term','unknown');return result(checks);}
 if(term!==ownerTerm){record('rental-term',ot.profile.canNegotiateOtherTerm===true&&['short','long'].includes(term)&&['short','long'].includes(ownerTerm)?'unknown':'conflict');return result(checks);}
 record('rental-term','match');
 const f=requestFinance(c,meta,term),p=ot.profile;
 if(term==='long'){
   const mode=a.financialMode;
   if(!MODE.has(f.mode)||!MODE.has(mode))record('financial-mode','unknown');
   else compare('financial-mode',f.mode,mode);
 }
 if(term!=='long'||f.mode!=='full_deposit'){
   if(f.rate===null||p.rateAmountRial===null)record('rent-budget','unknown');
   else if(!f.unit||!p.rateUnit||!POLICY.categories[c]?.rateUnitsByTerm[term]?.includes(f.unit)||f.unit!==p.rateUnit)record('rent-period','unknown');
   else {record('rent-period','match');compare('rent-budget',f.rate,p.rateAmountRial,(need,actual)=>actual<=need);}
 }
 if(term==='long'&&f.mode!=='rent_only'){
   if(f.deposit===null||p.leaseDepositRial===null)record('lease-deposit-budget','unknown');else compare('lease-deposit-budget',f.deposit,p.leaseDepositRial,(need,actual)=>actual<=need);
 }
 if(term!=='long'){
   if(f.hold!==null)checkOptional('security-hold-budget',f.hold,p.securityHoldRial,(need,actual)=>actual<=need);
   else if(p.securityHoldRial!==null)record('security-hold-unspecified-budget','unknown');
 }
 return result(checks);
}
// Shadow rankings are deterministic, contain no contact data, and never debit quota.
export function rankCandidates(request,offers=[]) {
 return offers.map(offer=>({offerId:offer.id, ...evaluatePair(request,offer)})).sort((a,b)=>{
  const rank={compatible:0,needs_review:1,incompatible:2};
  return rank[a.status]-rank[b.status]||b.coverage-a.coverage||String(a.offerId).localeCompare(String(b.offerId),'en');
 });
}
/** Candidate network policy, NOT authorization. A real server must obtain these
 * facts from its own transaction, including agent approval and listing locks. */
export function evaluateNetworkPair(request,offer,agent={}) {
 const r=normalizeListing(request),o=normalizeListing(offer),base=evaluatePair(r,o);
 return result([...base.checks,...networkChecks(r,o,agent)]);
}
// Both ranked and basic evaluations use exactly these additional policy checks.
export function networkChecks(r,o,agent) {
 const checks=[];
 const check=(code,state)=>checks.push({code,state});
 check('agent-approved',agent.id&&agent.approved===true&&agent.active===true?'match':'conflict');
 for(const [key,x] of [['request',r],['offer',o]]){
  check(`${key}-network-consent`,x.agencyNetworkConsent===true?'match':'conflict');
  check(`${key}-ordinary-owner`,x.ownerIsApprovedAgent===false?'match':x.ownerIsApprovedAgent===true?'conflict':'unknown');
  check(`${key}-third-party`,x.ownerId&&agent.id?x.ownerId!==agent.id?'match':'conflict':'unknown');
 }
 return checks;
}
