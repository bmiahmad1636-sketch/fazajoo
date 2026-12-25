import test from 'node:test';
import assert from 'node:assert/strict';
import {runnerImport} from 'vite';
import {fileURLToPath} from 'node:url';
import {mount, text} from './support/fix02-render.mjs';
import {draft, listing} from './support/fix02-fixtures.mjs';
import {writeOtherRequest} from '../src/utils/otherRequest.js';
import {writeShedRequest} from '../src/utils/shedRequest.js';
import {writeShopRequest} from '../src/utils/shopRequest.js';
import {writeResidentialRequest} from '../src/utils/residentialRequest.js';
import {writeParkingRequestDetails} from '../src/utils/parkingRequestDetails.js';
import {writeLandRental} from '../src/utils/landRental.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const {AgencySpace}=(await runnerImport('/src/pages/AgencyWorkspaceAG01.jsx',
  {root,envFile:false,publicDir:false,logLevel:'error'})).module;
const advisor=item=>text(AgencySpace({item,label:'متقاضی',kind:'wanted',canOpen:false}));
const additional={
  warehouse:d=>writeShedRequest('',{...d.shedRequest,spaceType:'shed',activity:'production',power:'three'}),
  residential:d=>writeResidentialRequest({...d.residentialRequest,propertyType:'apartment',minArea:'100',maxArea:'700'}),
  shop:d=>writeShopRequest({...d.shopRequest,spaceType:'street',activity:'clothing'}),
  other:d=>writeOtherRequest({...d.otherRequest,requestText:'آتلیه برای عکاسی خانوادگی'})
};
for(const category of ['parking','storage','land','garden','villa',...Object.keys(additional)]){
  test('E2E01 '+category+' preserves requested interval in owner and agent cards and both owner budget fields',async()=>{
    const space=additional[category] ?
      {...listing('land',true),category,area:0,description:additional[category](draft(category,true))} :
      listing(category,true);
    const ui=await mount('MyParkings',{space});
    const area=text(ui.one('my-parking-card__area'));
    const price=text(ui.one('my-parking-card__price'));
    assert.match(area,category==='parking'?/۱۶ تا ۲۴ مترمربع/:/۱۰۰ تا ۷۰۰ مترمربع/);
    assert.ok(advisor(space).includes(area));
    assert.match(price,/بودجه درخواست/);
    for(const amount of ['۲۰٬۰۰۰٬۰۰۰','۳۰۰٬۰۰۰٬۰۰۰'])assert.ok(price.includes(amount+' ریال'),price);
    assert.doesNotMatch(text(ui.tree)+advisor(space),/FAZAJOO_/);
  });
}
for(const [minArea,maxArea,expected] of [
  ['16','','از ۱۶ مترمربع'],['','24','تا ۲۴ مترمربع'],['20','20','۲۰ مترمربع']
]){
  test('E2E01 requested parking area '+expected,async()=>{
    const description=writeParkingRequestDetails({minArea,maxArea},'car','');
    const space={...listing('parking',true),description,area:998};
    const ui=await mount('MyParkings',{space});
    assert.equal(text(ui.one('my-parking-card__area')),expected);
    assert.ok(advisor(space).includes(expected));
    assert.doesNotMatch(advisor(space),/۹۹۸/);
  });
}
test('E2E01 original hectares, scalar legacy record and offer remain distinct',async()=>{
  const land={...listing('land',true),area:10000,description:writeLandRental({minArea:1,maxArea:2,areaUnit:'hectare'})};
  const legacy={...listing('parking',true),description:'متن قدیمی',area:27};
  for(const [space,expected] of [[land,'۱ تا ۲ هکتار'],[legacy,'۲۷ مترمربع']]){
    const ui=await mount('MyParkings',{space});
    assert.equal(text(ui.one('my-parking-card__area')),expected);
    assert.ok(advisor(space).includes(expected));
  }
  const offer=await mount('MyParkings',{space:listing('parking')});
  assert.equal(text(offer.one('my-parking-card__area')),'20 متر');
  assert.match(text(offer.one('my-parking-card__price')),/قیمت آگهی/);
});
async function saved(){
  const ui=await mount('EditParking',{space:listing('land')});
  await ui.change('area','810');
  await ui.submit();
  assert.equal(ui.updates.length,1);
  const timers=ui.timers.filter(t=>t.delay===1800);
  assert.equal(timers.length,1);
  const flush=()=>{ for(const t of timers) if(!t.cancelled)t.run(); };
  return {ui,flush};
}
test('E2E01 save stays on the intended details path when idle',async()=>{
  const {ui,flush}=await saved();
  flush();assert.deepEqual(ui.routes,['/parking/'+ui.space.id]);
});
test('E2E01 leaving for home cancels the previous redirect',async()=>{
  const {ui,flush}=await saved();
  ui.navigate('/');ui.unmount();flush();
  assert.deepEqual(ui.routes,['/']);
});
test('E2E01 another edit route cancels the previous redirect',async()=>{
  const {ui,flush}=await saved();
  ui.space=listing('parking');await ui.flush();flush();
  assert.deepEqual(ui.routes,[]);
});
test('E2E01 further changes in the same form cancel the previous redirect',async()=>{
  const {ui,flush}=await saved();
  await ui.change('area','840');flush();
  assert.deepEqual(ui.routes,[]);
});
