import test from 'node:test';
import assert from 'node:assert/strict';
import catalog from '../src/data/iran-cities-official-1404.json' with {type:'json'};
import {cityCaption, cityDecision, cityText, regionOf, requiresCityChoice, selectedCity} from '../shared/match-v2/city-me07.mjs';
import {evaluateRankedNetworkPair} from '../shared/match-v2/ranking-me02.mjs';
import {getKnownCityCenter} from '../src/utils/mapCityView.js';
import {writeParkingRequestDetails} from '../src/utils/parkingRequestDetails.js';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';
import {writeGardenRequest} from '../src/utils/gardenRequest.js';
import {makeGardenAttributes} from '../src/utils/gardenOffer.js';
import {writeOtherRequest} from '../src/utils/otherRequest.js';
import {makeOtherAttributes} from '../src/utils/otherOffer.js';

const agent={id:'advisor',active:true,approved:true};
const short={rentalTerm:'short',shortRateUnit:'day',shortRateRial:'900'};
function score(category,description,attributes,request={},offer={}) {
  const base={category,status:'active',city:'شهرضا',area:100,price:'900',priceType:'daily',
    agencyNetworkConsent:true,ownerIsApprovedAgent:false};
  const r={...base,id:'a',ownerId:'x',listingType:'wanted',description,...request};
  const o={...base,id:'b',ownerId:'y',listingType:'offer',...offer,spaceAttributes:{...attributes,...offer.spaceAttributes}};
  return evaluateRankedNetworkPair(r,o,agent);
}
const city=(name,cityId)=>({city:name,spaceAttributes:cityId==null?{}:{cityId}});
const parking=(r,o)=>score('parking',
  writeParkingRequestDetails({rentalTerm:'short',shortRateUnit:'day',maxBudgetRial:'1000',cover:'covered',access:'anytime'},'car',''),
  makeParkingAttributes({...short,cover:'covered',vehicleUsage:'both',access:'anytime'}),r,o);
const ard='اردکان',fars=1070006001304,yazd=1210001001551;
test('ME07 every ID round trips and each option has a distinct province or county label',()=>{
  const keys=new Set();
  for(const row of catalog){
    assert.equal(selectedCity(row.name,row.id)?.id,row.id);
    assert.ok(regionOf(row));
    keys.add(cityText(row.name)+' '+regionOf(row));
  }
  assert.equal(keys.size,catalog.length);
});
test('ME07 names with spaces do not collapse across provinces',()=>{
  const pair=parking(city('هادی شهر'),city('هادیشهر'));
  assert.ok(pair.conflicts.includes('city'));assert.equal(pair.eligible,false);
  assert.equal(parking(city('هادی شهر',10200016002394),city('هادیشهر',10300019001226)).status,'incompatible');
});
test('ME07 whole names precede prefix stripping, including official names starting with شهر',()=>{
  for(const [a,b] of [['شهرضا','شهر‌ضا'],['شهرضا','شهر ضا'],['شهرکرد','شهر کرد'],['شهر شهرضا','شهرضا'],
    ['شهر امام','شهر امام'],['كیش','کیش'],['شهرستان شهرضا','شهرضا']]){
    assert.equal(parking(city(a),city(b)).eligible,true,a);
  }
  assert.equal(parking(city('رضا'),city('شهرضا')).eligible,false);
});
test('ME07 homonyms need explicit IDs on both sides, including the same province',()=>{
  assert.equal(parking(city(ard),city(ard)).status,'needs_review');
  assert.equal(parking(city(ard,fars),city(ard)).status,'needs_review');
  assert.equal(parking(city(ard,yazd),city(ard,fars)).status,'incompatible');
  assert.equal(parking(city(ard,fars),city(ard,fars)).status,'compatible');
  assert.equal(parking(city('گلوگاه',1020002002390),city('گلوگاه',10200022001157)).status,'incompatible');
  assert.match(cityCaption(city(ard,yazd)),/یزد/);
  assert.match(cityCaption(city('گلوگاه',1020002002390)),/بابل/);
});
test('ME07 invalid IDs, missing names and unidentified legacy strings cannot unlock',()=>{
  for(const id of [-1,0,'1100009001422',[],true,fars]){
    assert.equal(parking(city('شهرضا',id),city('شهرضا')).eligible,false);
  }
  for(const s of ['','نام موجود نیست','‌'])assert.equal(cityDecision(city(s),city(s)),'unknown');
});
test('ME07 map never chooses the first homonym from a name-only list',()=>{
  const coords=[{cityName:ard,lat:31,lng:53},{cityName:ard,lat:32,lng:54}];
  assert.ok(requiresCityChoice(ard));assert.equal(getKnownCityCenter(ard,coords),null);
  assert.deepEqual(getKnownCityCenter('شهرضا',[{cityName:'شهرضا',lat:32,lng:51}]),[51,32]);
});
function garden(waterPreference,waterSource,water=true){
  const attributes=makeGardenAttributes({...short,shortRateUnit:'daily',allowedPurposes:['recreation'],gardenType:'leisure',privacy:'private',accessRoad:'asphalt'});
  return score('garden',writeGardenRequest({purpose:'recreation',rentalTerm:'short',shortRateUnit:'daily',shortMaxBudgetRial:'1000',waterPreference}),
    attributes,{}, {gardenDetails:{water,waterSource}});
}
test('ME07 unspecified water source remains unknown, even with access checked',()=>{
  for(const pref of ['available','well','right','network'])for(const name of ['none','',undefined,'unknown']) {
    const verdict=garden(pref,name);
    assert.ok(verdict.unknown.includes('garden-water'));assert.equal(verdict.status,'needs_review');
  }
});
test('ME07 positive water sources and conflicting specific requirements remain distinct',()=>{
  assert.ok(garden('right','share').matched.includes('garden-water'));
  assert.ok(garden('available','canal').matched.includes('garden-water'));
  assert.ok(garden('well','network').conflicts.includes('garden-water'));
});
for (const [feature,layout,expected] of [
  ['covered','indoor','matched'],['covered','outdoor','conflicts'],['open','indoor','conflicts'],['open','outdoor','matched'],
  ['open','mixed','unknown'],['covered','mixed','unknown'],['open','','unknown'],['covered','','unknown']
]) test('ME07 other space '+feature+' vs '+(layout||'legacy')+' is '+expected,()=>{
  const r=writeOtherRequest({requestText:'استودیوی عکاسی محصول برای اجاره می‌خواهم',features:[feature],rentalTerm:'short',pricePeriod:'daily',maxBudget:'1000'});
  const o=makeOtherAttributes({...short,shortRateUnit:'daily',usage:'عکاسی محصول',layout});
  const result=score('other',r,o);
  assert.ok(result[expected].includes('feature:'+feature));
  assert.equal(result.eligible,false);
  assert.equal(result.status,expected==='conflicts'?'incompatible':'needs_review');
  assert.equal(result.rankIndex,null);
});
