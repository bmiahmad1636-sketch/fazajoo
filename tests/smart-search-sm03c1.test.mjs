import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';
import {makeStorageAttributes} from '../src/utils/storageOffer.js';
import {makeIndustrialAttributes} from '../src/utils/industrialOffer.js';
import {makeShopAttributes} from '../src/utils/shopOffer.js';
import {makeLandAttributes} from '../src/utils/landOffer.js';
import {makeResidentialAttributes} from '../src/utils/residentialOffer.js';
import {makeVillaAttributes} from '../src/utils/villaOffer.js';
import {makeGardenAttributes} from '../src/utils/gardenOffer.js';
import {makeOtherAttributes} from '../src/utils/otherOffer.js';
const require=createRequire(import.meta.url);
const {planSmartSearchPreviewRead:plan,inspectSmartSearchPreviewBatch:inspect}=require('../backend/src/services/smartSearchPreviewSM03C1.cjs');
// Execute the actual controller's pure clean/mapSpace helpers in a VM. All
// side-effect dependencies are explicitly stubbed; no request handler is called.
const controllerURL=new URL('../backend/src/controllers/spaces.controller.js',import.meta.url);
const localRequire=createRequire(controllerURL);
const blocked=()=>{throw new Error('test attempted side effect')};
const module={exports:{}};
vm.runInNewContext(readFileSync(controllerURL,'utf8')+'\nmodule.exports.__test = {clean,mapSpace};',{module,require(name){
 if(name==='crypto')return require('node:crypto');
 if(name==='../services/listingImagesE2E03.cjs')return {write:blocked};
 if(name==='../db/pool')return {query:blocked};
 if(name==='../services/smartSearch.service')return {createNotificationsForNewOffer:blocked};
 if(name==='../services/securityMonitoring.service')return {recordContactReveal:blocked};
 if(name==='../services/storage.service')return new Proxy({}, {get:()=>blocked});
 if(/^\.\.\/utils\/[A-Za-z]+$/.test(name))return localRequire(name);
 throw new Error('unexpected controller dependency');
}},{timeout:2000,filename:'spaces.controller.offline-test.js'});
const {clean,mapSpace}=module.exports.__test;
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const viewer=id(1), owner=id(2), baseId=id(3);
const short={rentalTerm:'short',shortRateUnit:'day',shortRateRial:'4000000',securityHoldRial:'',canNegotiateOtherTerm:false};
const long={rentalTerm:'long',financialMode:'deposit_rent',longRateUnit:'month',longMonthlyRentRial:'200000000',longDepositRial:'1000000000',canNegotiateOtherTerm:false};
const clone=x=>JSON.parse(JSON.stringify(x));
function persisted(category,attrs,details={},extra={}){
 const body={category,listingType:'offer',status:'active',title:'synthetic test',city:'تهران',area:100,price:'4000000',priceType:'daily',spaceAttributes:attrs,...details};
 const c=clean(body);
 return clone({id:baseId,owner_id:owner,listing_type:c.listingType,category:c.category,status:c.status,city:c.city,area:String(c.area),price:c.price,price_type:c.priceType,residential_details:c.residentialDetails,villa_details:c.villaDetails,garden_details:c.gardenDetails,shop_details:c.shopDetails,space_attributes:c.spaceAttributes,legal_hold:false,...extra});
}
const parking=(x={},extra={})=>persisted('parking',makeParkingAttributes({...short,cover:'covered',vehicleUsage:'both',access:'anytime',...x}),{},extra);
const apartment=(d={},attrs={})=>{const details={propertyType:'apartment',bedrooms:2,deposit:1e9,monthlyRent:2e8,...d};return persisted('residential',makeResidentialAttributes({...long,...attrs},details),{residentialDetails:details});};
const q='پارکینگ مسقف در تهران';
const run=(rawText,row)=>inspect({viewerId:viewer,offerIds:[row.id],rows:[row],rawText});
async function check(text,row,expected,score){const batch=await run(text,row);const z=batch.results[0];assert.equal(z.status,expected,JSON.stringify(z));if(score!==undefined)assert.equal(z.previewScore,score);if(expected!=='matches_stated_filters')assert.equal(z.previewScore,null);for(const x of [batch,z]){assert.equal(x.eligible,false);assert.equal(x.autoNotify,false);assert.equal(x.rankIndex,null);}return z;}
const M='matches_stated_filters',R='needs_review',N='incompatible',E='excluded';
const cases=[
 ['parking',q,parking(),M],
 ['storage','انبار سرپوشیده در تهران با رمپ بارگیری',persisted('storage',makeStorageAttributes({...short,spaceType:'indoor',loadingMethod:'ramp'})),M],
 ['warehouse','کارگاه نجاری در تهران برق سه فاز',persisted('warehouse',makeIndustrialAttributes({...short,spaceType:'workshop',allowedActivities:['wood'],power:'both'})),M],
 ['shop','مغازه همکف در تهران با ویترین',persisted('shop',makeShopAttributes({...long,transferType:'rent',spaceType:'street',floor:'ground',features:['showcase']})),M],
 ['land','زمین در تهران برای کشاورزی با چاه',persisted('land',makeLandAttributes({...long,landType:'agricultural',allowedPurposes:['agriculture'],waterSources:['well']})),M],
 ['residential','آپارتمان در تهران با آسانسور',apartment({elevator:true}),M],
 ['villa','ویلا در تهران با استخر',persisted('villa',makeVillaAttributes({rentalTerm:'short',accommodationType:'villa',privacy:'private'},{pool:true,capacity:8}),{villaDetails:{pool:true,capacity:8}}),M],
 ['garden','باغ تفریحی در تهران با آلاچیق',persisted('garden',makeGardenAttributes({...short,gardenType:'leisure',features:['gazebo']})),M],
 ['other','فضای خاص در تهران با اینترنت',persisted('other',makeOtherAttributes({layout:'indoor',features:['internet']})),R],
];
for(const [cat,text,row,state] of cases)test(`${cat}: actual form -> backend clean -> SQL-shaped fixture -> preview`,async()=>{assert.equal(row.space_attributes.schemaVersion,1);await check(text,row,state,state===M?100:null);});
for(const [name,row,state] of [
 ['open roof',parking({cover:'open'}),N],['missing roof',parking({cover:null}),R],['different city',parking({}, {city:'اصفهان'}),N],['empty city',parking({}, {city:''}),R],['own ad',parking({}, {owner_id:viewer}),E],['wanted',parking({}, {listing_type:'wanted'}),E],['rented',parking({}, {status:'rented'}),E],['inactive',parking({}, {status:'inactive'}),E],['legal hold',parking({}, {legal_hold:true}),E],['missing hold',parking({}, {legal_hold:null}),R],['false string hold',parking({}, {legal_hold:'false'}),R],['missing owner',parking({}, {owner_id:null}),R],['unknown side',parking({}, {listing_type:null}),R],['unknown status',parking({}, {status:'unexpected'}),R],['unknown category',parking({}, {category:'unknown'}),R],['legacy attrs',parking({}, {space_attributes:{}}),R],['malformed attributes',parking({}, {space_attributes:'{}'}),R],['invalid area shape',parking({}, {area:true}),R],['missing price period',parking({}, {price_type:null}),R],['mixed alias',parking({}, {legalHold:false}),R],['oversized JSON',parking({}, {space_attributes:{x:'x'.repeat(65537)}}),R]
])test(name,()=>check(q,row,state));
test('missing column from legacy reconcile SELECT is review, not inferred',async()=>{const r=parking();delete r.space_attributes;await check(q,r,R);});
test('actual cleaner turns absent elevator into false; negative query must remain unknown',async()=>{const r=apartment();assert.equal(r.residential_details.elevator,false);await check('آپارتمان در تهران بدون آسانسور',r,R);await check('آپارتمان در تهران با آسانسور',r,R);});
test('even explicit false stored with same shape as default is conservatively unknown',()=>check('آپارتمان در تهران بدون آسانسور',apartment({elevator:false}),R));
test('positive elevator conflicts with negative request',()=>check('آپارتمان در تهران بدون آسانسور',apartment({elevator:true}),N));
test('missing bedrooms become zero and must not prove no bedrooms',async()=>{const r=apartment({bedrooms:undefined});assert.equal(r.residential_details.bedrooms,0);await check('آپارتمان در تهران ۰ خوابه',r,R);});
test('contradictory typed feature and false detail remain unknown',async()=>{const row=apartment({elevator:false});row.space_attributes.values.features=['elevator'];await check('آپارتمان در تهران با آسانسور',row,R);});
test('API mapSpace fallback monthly is not trusted SQL provenance',async()=>{const row=parking();row.price_type=null;const mapped=clone(mapSpace(row));assert.equal(mapped.priceType,'monthly');await check(q,row,R);await check(q,mapped,R);});
test('saved raw text wins; client supplied criteria ignored',async()=>{const row=parking({cover:'open'});const r=await inspect({viewerId:viewer,offerIds:[row.id],rows:[row],rawText:q,criteria:{category:'parking',cover:'open'},threshold:1,autoNotify:true});assert.equal(r.results[0].status,N);assert.equal(r.autoNotify,false);});
test('preview never returns raw text, contact/location, owner or embedded notes',async()=>{const row=parking({}, {phone:'private-marker',description:'private-marker',location_lat:'private-marker'});row.space_attributes.values.usageNotes='private-marker';const original=clone(row),r=await run(q,row);assert.deepEqual(row,original);assert.equal(JSON.stringify(r).includes('private-marker'),false);assert.equal(JSON.stringify(r).includes(owner),false);assert.equal(JSON.stringify(r).includes(q),false);});
test('SQL plan is bounded, explicit, parameterized, read only; projected columns are in real controller FIELDS',()=>{const p=plan({viewerId:viewer,offerIds:[baseId]});assert.deepEqual(p.values,[[baseId],viewer]);assert.match(p.text,/^SELECT /);assert.match(p.text,/ANY\(\$1::uuid\[\]\)/);assert.match(p.text,/owner_id <> \$2::uuid/);assert.match(p.text,/legal_hold IS FALSE/);assert.doesNotMatch(p.text,/\b(?:INSERT|UPDATE|DELETE|ALTER|CREATE|phone|description|location_lat|image_url)\b/i);const controller=readFileSync(controllerURL,'utf8');const fields=controller.match(/const FIELDS = `([^`]+)`/)[1].split(',').map(x=>x.trim());for(const x of p.text.match(/^SELECT (.+?) FROM/)[1].split(', '))assert.ok(fields.includes(x.slice(2)),x);});
test('real schema + controller runtime column definitions cover projection',()=>{const schema=readFileSync(new URL('../backend/src/db/schema.sql',import.meta.url),'utf8')+readFileSync(controllerURL,'utf8');const p=plan({viewerId:viewer,offerIds:[baseId]});for(const x of p.text.match(/^SELECT (.+?) FROM/)[1].split(', '))assert.match(schema,new RegExp('\\b'+x.slice(2)+'\\b'));});
test('untrusted IDs, duplicate IDs and overlong batches reject before any evaluation',async()=>{for(const opts of [{viewerId:'x;DROP TABLE spaces',offerIds:[baseId]},{viewerId:viewer,offerIds:[baseId,baseId]},{viewerId:viewer,offerIds:Array.from({length:21},(_,i)=>id(i+10))}]){assert.throws(()=>plan(opts),TypeError);await assert.rejects(inspect({...opts,rawText:q,rows:[]}),TypeError);} });
test('out of scope or duplicate row rejects whole batch',async()=>{for(const rows of [[parking({}, {id:id(9)})],[parking(),parking()]])await assert.rejects(inspect({viewerId:viewer,offerIds:[baseId,id(8)],rawText:q,rows}),TypeError);});
test('text validation and empty result',async()=>{for(const rawText of [null,{},'abc','x'.repeat(1001)])await assert.rejects(inspect({viewerId:viewer,offerIds:[baseId],rawText,rows:[]}),TypeError);assert.deepEqual((await inspect({viewerId:viewer,offerIds:[baseId],rawText:q,rows:[]})).results,[]);});
test('no ranking: output retains input order; bounded 20-row batch deterministic',async()=>{const rows=Array.from({length:20},(_,i)=>parking({cover:i%2?'open':'covered'},{id:id(i+10)}));const opts={viewerId:viewer,offerIds:rows.map(x=>x.id),rawText:q,rows};const a=await inspect(opts),b=await inspect(opts);assert.deepEqual(a,b);assert.deepEqual(a.results.map(x=>x.offerId),opts.offerIds);assert.equal(a.results.filter(x=>x.status===M).length,10);});
test('source isolation: no runtime imports of C1 adapter; no database pool or mutation in C1',()=>{const dir=new URL('../backend/src/',import.meta.url);for(const name of readdirSync(dir,{recursive:true}).map(String)){if(!/\.(?:js|cjs|mjs)$/.test(name)||name.endsWith('smartSearchPreviewSM03C1.cjs'))continue;const content=readFileSync(new URL(name.replaceAll('\\','/'),dir),'utf8');assert.doesNotMatch(content,/smartSearchPreviewSM03C1/ ,name);}const s=readFileSync(new URL('../backend/src/services/smartSearchPreviewSM03C1.cjs',import.meta.url),'utf8');assert.doesNotMatch(s,/require\(|\.query\(|\b(?:INSERT INTO|UPDATE spaces|DELETE FROM)\b/);});
test('budget comparisons use cleaned contract and exact period',async()=>{const r=parking();await check('پارکینگ در تهران کوتاه مدت روزی تا ۴۰۰ هزار تومان',r,M,100);await check('پارکینگ در تهران کوتاه مدت روزی کمتر از ۴۰۰ هزار تومان',r,N);await check('پارکینگ در تهران کوتاه مدت هفته ای تا ۴۰۰ هزار تومان',r,R);});
test('long deposit and monthly rent stay separate after real server clean',async()=>{const r=parking(long);await check('پارکینگ در تهران بلندمدت، رهن تا ۱ میلیارد ریال، ماهی تا ۲۰ میلیون تومان',r,M,100);await check('پارکینگ در تهران بلندمدت، رهن تا ۱ میلیارد ریال، ماهی تا ۱۹ میلیون تومان',r,N);});
test('ambiguous and contradictory text stays unscored',async()=>{const r=parking();for(const t of ['پارکینگ در تهران نزدیک مترو','پارکینگ مسقف روباز در تهران','پارکینگ در نورآباد'])await check(t,r,R);});
test('preference is not mandatory and unknown evidence cannot gain a number',async()=>{const t='پارکینگ در تهران ترجیحا مسقف';await check(t,parking(),M,100);await check(t,parking({cover:'open'}),M,67);await check(t,parking({cover:null}),M,null);});
test('missing villa flags and conflicting typed pool flags stay unknown',async()=>{const r=persisted('villa',makeVillaAttributes({rentalTerm:'short',accommodationType:'villa',privacy:'private'},{}),{villaDetails:{}});assert.equal(r.villa_details.pool,false);await check('ویلا در تهران بدون استخر',r,R);r.space_attributes.values.features=['pool'];await check('ویلا در تهران با استخر',r,R);});
test('prove false/zero default protection is a deliberate stricter layer over SM03B',async()=>{const {inspectSmartSearchOfferSM03B:direct}=await import('../shared/match-v2/search-evaluation-sm03b.mjs');const row=apartment({bedrooms:undefined});for(const t of ['آپارتمان در تهران بدون آسانسور','آپارتمان در تهران ۰ خوابه']){assert.equal(direct(t,row,{viewerId:viewer}).status,M);await check(t,row,R);}});
