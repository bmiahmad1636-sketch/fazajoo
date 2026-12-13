import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectSmartSearchOfferSM03B as inspect} from '../shared/match-v2/search-evaluation-sm03b.mjs';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';
import {makeStorageAttributes} from '../src/utils/storageOffer.js';
import {makeIndustrialAttributes} from '../src/utils/industrialOffer.js';
import {makeShopAttributes} from '../src/utils/shopOffer.js';
import {makeLandAttributes} from '../src/utils/landOffer.js';
import {makeResidentialAttributes} from '../src/utils/residentialOffer.js';
import {makeVillaAttributes} from '../src/utils/villaOffer.js';
import {makeGardenAttributes} from '../src/utils/gardenOffer.js';
import {makeOtherAttributes} from '../src/utils/otherOffer.js';
const base={id:'sample',ownerId:'owner',listingType:'offer',city:'تهران',status:'active',area:100,legalHold:false};
const offer=(category,spaceAttributes,extra={})=>({...base,category,spaceAttributes,...extra});
const short={rentalTerm:'short',shortRateUnit:'day',shortRateRial:'4000000',securityHoldRial:'',canNegotiateOtherTerm:false};
const long={rentalTerm:'long',financialMode:'deposit_rent',longRateUnit:'month',longMonthlyRentRial:'200000000',longDepositRial:'1000000000',canNegotiateOtherTerm:false};
const parking=(x={},extra={})=>offer('parking',makeParkingAttributes({...short,cover:'covered',vehicleUsage:'both',access:'anytime',...x}),extra);
const res=(d={},extra={})=>{const details={propertyType:'apartment',bedrooms:2,elevator:true,...d};return offer('residential',makeResidentialAttributes(long,details),{residentialDetails:details,...extra});};
const villa=(d={},a={})=>{const details={pool:true,capacity:8,bedrooms:3,...d};return offer('villa',makeVillaAttributes({rentalTerm:'short',accommodationType:'villa',privacy:'private',...a},details),{villaDetails:details,price:'4000000',priceType:'daily'});};
const MATCH='matches_stated_filters', REVIEW='needs_review', NO='incompatible';
function expect(q,x,status,options){const z=inspect(q,x,options);assert.equal(z.status,status,JSON.stringify(z));assert.equal(z.eligible,false);assert.equal(z.autoNotify,false);assert.equal(z.rankIndex,null);if(status!==MATCH)assert.equal(z.previewScore,null);return z;}
const cases=[
 ['پارکینگ مسقف در تهران',parking(),MATCH],['پارکینگ روباز در تهران',parking(),NO],['پارکینگ مسقف در تهران',parking({cover:null}),REVIEW],
 ['پارکینگ در تهران با دوربین مداربسته',parking({securityFeatures:['camera']}),MATCH],['پارکینگ در تهران بدون دوربین مداربسته',parking({securityFeatures:[]}),REVIEW],['پارکینگ در تهران بدون دوربین مداربسته',parking({securityFeatures:['camera']}),NO],
 ['پارکینگ خودرو در تهران',parking(),MATCH],['پارکینگ در تهران شبانه روزی',parking({access:'scheduled'}),REVIEW],
 ['انبار سرپوشیده در تهران با رمپ بارگیری',offer('storage',makeStorageAttributes({...short,spaceType:'indoor',loadingMethod:'ramp'})),MATCH],
 ['انبار در تهران با کنترل دما',offer('storage',makeStorageAttributes({...short,features:['temperature']})),MATCH],
 ['انبار در تهران با کنترل دما',offer('storage',makeStorageAttributes({...short,features:[]})),REVIEW],
 ['انبار در تهران برای اثاثیه',offer('storage',makeStorageAttributes({...short,allowedPurposes:['personal']})),MATCH],
 ['کارگاه نجاری در تهران برق سه فاز',offer('warehouse',makeIndustrialAttributes({...short,spaceType:'workshop',allowedActivities:['wood'],power:'both'})),MATCH],
 ['کارگاه نجاری در تهران برق سه فاز',offer('warehouse',makeIndustrialAttributes({...short,spaceType:'workshop',allowedActivities:['wood'],power:'single'})),NO],
 ['سوله در تهران ارتفاع بیشتر از ۶ متر',offer('warehouse',makeIndustrialAttributes({...short,spaceType:'shed',heightM:'6'})),NO],
 ['سوله در تهران ارتفاع حداقل ۶ متر',offer('warehouse',makeIndustrialAttributes({...short,spaceType:'shed',heightM:'6'})),MATCH],
 ['مغازه همکف در تهران با ویترین',offer('shop',makeShopAttributes({...long,transferType:'rent',spaceType:'street',floor:'ground',features:['showcase']})),MATCH],
 ['مغازه همکف در تهران',offer('shop',makeShopAttributes({...long,transferType:'rent',spaceType:'street',floor:'first'})),NO],
 ['مغازه در تهران',offer('shop',makeShopAttributes({transferType:'key_money',rightsType:'goodwill'})),REVIEW],
 ['زمین در تهران برای کشاورزی با چاه',offer('land',makeLandAttributes({...long,landType:'agricultural',allowedPurposes:['agriculture'],waterSources:['well']})),MATCH],
 ['زمین در تهران با چاه',offer('land',makeLandAttributes({...long,landType:'agricultural',waterSources:['none']})),REVIEW],
 ['آپارتمان در تهران بدون آسانسور',res({elevator:false}),MATCH],['آپارتمان در تهران بدون آسانسور',res(),NO],['آپارتمان در تهران بدون آسانسور',res({elevator:undefined}),REVIEW],
 ['ویلا در تهران ۶ نفر',villa(),MATCH],['ویلا در تهران ۹ نفر',villa(),NO],['ویلا در تهران با استخر سرپوشیده',villa({}, {extraFeatures:['indoor_pool']}),MATCH],
 ['ویلا در تهران با استخر',villa({pool:false}),NO],
 ['باغ تفریحی در تهران با آلاچیق',offer('garden',makeGardenAttributes({...short,gardenType:'leisure',features:['gazebo']})),MATCH],
 ['باغ در تهران برای مراسم',offer('garden',makeGardenAttributes({...short,allowedPurposes:['event']})),MATCH],
 ['فضای خاص در تهران با اینترنت',offer('other',makeOtherAttributes({layout:'indoor',features:['internet']})),REVIEW],
 ['پارکینگ مسقف روباز در تهران',parking(),REVIEW],['پارکینگ در تهران نزدیک مترو',parking(),REVIEW],
 ['پارکینگ در اصفهان',parking(),NO],['پارکینگ در تهران',parking({}, {city:'اصفهان'}),NO],['پارکینگ در تهران',parking({}, {city:'شهر تهران'}),MATCH],['پارکینگ در تهران',parking({}, {city:''}),REVIEW],
 ['پارکینگ در تهران',parking({}, {city:'نورآباد'}),REVIEW],['پارکینگ در تهران',parking({}, {listingType:'wanted'}),NO],['پارکینگ در تهران',parking({}, {status:'archived'}),NO],['پارکینگ در تهران',parking({}, {legalHold:true}),NO],
 ['پارکینگ در تهران',parking({}, {status:undefined}),REVIEW],['پارکینگ در تهران',parking({}, {spaceAttributes:{}}),REVIEW],
 ['پارکینگ در تهران بیشتر از ۱۰۰ متر',parking(),NO],['پارکینگ در تهران حداقل ۱۰۰ متر',parking(),MATCH],['پارکینگ در تهران حداقل ۱۰۰ متر',parking({}, {area:true}),REVIEW],
 ['پارکینگ در تهران کوتاه مدت روزی تا ۴۰۰ هزار تومان',parking(),MATCH],['پارکینگ در تهران کوتاه مدت روزی کمتر از ۴۰۰ هزار تومان',parking(),NO],['پارکینگ در تهران کوتاه مدت هفته ای تا ۴۰۰ هزار تومان',parking(),REVIEW],
 ['پارکینگ در تهران کوتاه مدت روزی تا ۴۰۰ هزار تومان',parking({securityHoldRial:'1000000'}),REVIEW],
 ['پارکینگ در تهران کوتاه مدت روزی تا ۴۰۰ هزار تومان، ضمانت تا ۱ میلیون ریال',parking({securityHoldRial:'1000000'}),MATCH],
 ['پارکینگ در تهران بلندمدت، رهن تا ۱ میلیارد ریال، ماهی تا ۲۰ میلیون تومان',parking(long),MATCH],
 ['پارکینگ در تهران بلندمدت، رهن تا ۱ میلیارد ریال، ماهی تا ۱۹ میلیون تومان',parking(long),NO],
 ['پارکینگ در تهران بلندمدت',parking({canNegotiateOtherTerm:true}),REVIEW],['پارکینگ در تهران بلندمدت',parking(),NO],
];
for(const [i,[q,x,state]] of cases.entries())test(`${i+1}: ${q} => ${state}`,()=>expect(q,x,state));
test('owner exclusion is explicit, missing owner unknown',()=>{expect('پارکینگ در تهران',parking(),NO,{viewerId:'owner'});expect('پارکینگ در تهران',parking({}, {ownerId:null}),REVIEW,{viewerId:'viewer'});});
test('SQL row normalized the same, no private data leaked',()=>{const x=parking();const sql={id:x.id,listing_type:'offer',owner_id:'owner',city:x.city,category:x.category,status:x.status,area:x.area,space_attributes:x.spaceAttributes,legal_hold:false,phone:'private'};assert.deepEqual(inspect('پارکینگ مسقف در تهران',sql,{viewerId:'viewer'}),inspect('پارکینگ مسقف در تهران',x,{viewerId:'viewer'}));});
test('preference does not block; unknown preference prevents numeric score',()=>{const q='پارکینگ در تهران ترجیحا مسقف';assert.equal(expect(q,parking(),MATCH).previewScore,100);assert.equal(expect(q,parking({cover:'open'}),MATCH).previewScore,67);assert.equal(expect(q,parking({cover:null}),MATCH).previewScore,null);});
test('typed vs legacy contradictory evidence is unknown',()=>{const x=villa({pool:false});x.spaceAttributes.values.features=['pool'];expect('ویلا در تهران با استخر',x,REVIEW);});
test('duplicate criteria cannot inflate score',()=>{const q='پارکینگ در تهران ترجیحا مسقف، ترجیحا مسقف';const z=expect(q,parking({cover:'open'}),MATCH);assert.equal(z.previewScore,67);assert.equal(z.preferences.length,1);});
test('malformed enum and typed category are unknown',()=>{expect('پارکینگ مسقف در تهران',parking({cover:'xyz'}),REVIEW);expect('پارکینگ در تهران',parking({}, {spaceAttributes:{schemaVersion:1,category:'storage',values:{cover:'covered'}}}),REVIEW);});
test('immutable inputs and deterministic output',()=>{const x=parking(),before=JSON.stringify(x);const q='پارکینگ مسقف در تهران';assert.deepEqual(inspect(q,x),inspect(q,x));assert.equal(JSON.stringify(x),before);});
test('untrusted empty input cannot yield authorization',()=>{for(const t of [null,{},'','x'.repeat(1201)])expect(t,null,REVIEW);});
test('malformed declared hold does not disappear into missing optional hold',()=>{expect('پارکینگ در تهران کوتاه مدت روزی تا ۴۰۰ هزار تومان',parking({securityHoldRial:'bad'}),REVIEW);});
test('legal hold conflict in mixed shape is never hidden',()=>{expect('پارکینگ در تهران',parking({}, {legalHold:false,legal_hold:true}),NO);});
test('land crop sharing requires review even with matching location',()=>{expect('زمین در تهران',offer('land',makeLandAttributes({transactionKind:'crop_share',landType:'agricultural'})),REVIEW);});
test('a requested budget cannot be inferred from unspecified period',()=>{expect('پارکینگ در تهران تا ۴۰۰ هزار تومان',parking(),REVIEW);});
