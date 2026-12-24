import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parkingRequestAreaText, writeParkingRequestDetails, readParkingRequestDetails } from '../src/utils/parkingRequestDetails.js';
import { sessionProfile } from '../src/utils/sessionProfile.js';
import { shouldUseAdminHeader } from '../src/components/adminHeaderCMS02.js';

import { landRequestAreaText, displayedSpaceArea } from '../src/utils/displayedSpaceArea.js';
import { writeLandRental } from '../src/utils/landRental.js';
import { storageRequestAreaText } from '../src/utils/warehouseRequest.js';
import { shedRequestAreaText } from '../src/utils/shedRequest.js';
import { shopRequestAreaText } from '../src/utils/shopRequest.js';
import { residentialRequestAreaText } from '../src/utils/residentialRequest.js';
import { gardenRequestAreaText } from '../src/utils/gardenRequest.js';
import { villaRequestAreaText } from '../src/utils/villaRequest.js';
import { otherRequestAreaText } from '../src/utils/otherRequest.js';

const source = path => readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');
for (const [label, minArea, maxArea, expected] of [
  ['range', '16','24','از ۱۶ تا ۲۴ مترمربع'],
  ['lower bound only', '16','','از ۱۶ مترمربع'],
  ['upper bound only', '','24','تا ۲۴ مترمربع'],
  ['no bound', '','','متراژ مشخص نشده'],
  ['same bounds', '20','20','۲۰ مترمربع'],
]) {
  test('FIX01 parking area survives description round trip: '+label, () => {
    const input=Object.freeze({minArea,maxArea,cover:'covered',requirements:'شهرضا',rentalTerm:'short'});
    assert.equal(parkingRequestAreaText(input), expected);
    const saved=readParkingRequestDetails(writeParkingRequestDetails(input,'car',''));
    assert.equal(saved.hasMetadata,true);
    assert.equal(saved.data.cover,'covered');
    assert.equal(saved.data.requirements,input.requirements);
    assert.equal(parkingRequestAreaText(saved.data),expected);
  });
}
test('FIX01 legacy scalar, malformed values and numeric bounds',()=>{
  const legacy=readParkingRequestDetails('درخواست پارکینگ');
  assert.equal(legacy.hasMetadata,false);
  assert.equal(parkingRequestAreaText(legacy.data,20),'۲۰ مترمربع');
  assert.equal(parkingRequestAreaText({minArea:16,maxArea:24},16),'از ۱۶ تا ۲۴ مترمربع');
  assert.equal(parkingRequestAreaText({minArea:0,maxArea:'NaN'}),'متراژ مشخص نشده');
  assert.equal(parkingRequestAreaText({maxArea:24}),'تا ۲۴ مترمربع');
});
test('FIX01 input, edit, list and both detail locations share one formatter',()=>{
  for (const name of ['pages/AddParking.jsx','pages/EditParking.jsx','components/ParkingCard.jsx','pages/ParkingDetails.jsx'])
    assert.match(source(name),/parkingRequestAreaText\(/);
  const details=source('pages/ParkingDetails.jsx');
  assert.match(details,/parkingAreaText \|\| shopAreaText/);
  assert.ok(details.includes('["متراژ موردنیاز", parkingAreaText]'));
});
test('FIX01 first valid session renders an admin profile without waiting for another effect',()=>{
  const user=Object.freeze({backendId:'current',systemRole:'admin',fullName:'مدیر'});
  const userProfile=sessionProfile(user);
  assert.equal(userProfile.id,'current');
  assert.equal(userProfile.displayName,'مدیر');
  for(const path of ['/admin','/admin/legal','/admin/site-content']){
    assert.equal(shouldUseAdminHeader(path,{user,userProfile,authLoading:false,profileLoading:false}),true);
    assert.equal(shouldUseAdminHeader(path,{user,userProfile,authLoading:true,profileLoading:true}),false);
  }
  const app=source('App.jsx');
  assert.match(app,/useMemo\(\(\) => sessionProfile\(user\), \[user\]\)/);
  assert.doesNotMatch(app,/setUserProfile\(/);
});
test('FIX01 logout, role change and approved agents never retain previous admin state',()=>{
  assert.equal(sessionProfile(null),null);
  const agent={uid:'a',agencyStatus:'approved',accountType:'agent',agencyName:'دفتر'};
  for(const user of [{id:'a',systemRole:'user'},{id:'a'},agent,null]){
    const userProfile=sessionProfile(user);
    assert.equal(shouldUseAdminHeader('/admin',{user,userProfile}),false);
  }
  assert.equal(sessionProfile(agent).agencyStatus,'approved');
  assert.equal(sessionProfile(agent).accountType,'agent');
  assert.equal(sessionProfile(agent).agencyName,'دفتر');
});

const formats = {
  storage: storageRequestAreaText, warehouse: shedRequestAreaText,
  shop: shopRequestAreaText, land: landRequestAreaText, other: otherRequestAreaText,
  residential: residentialRequestAreaText, villa: villaRequestAreaText, garden: gardenRequestAreaText
};
for (const [category,format] of Object.entries(formats)) {
  test('FIX01 request preview bounds and wiring: '+category,()=>{
    const range=format({minArea:'16',maxArea:'24'});
    assert.match(range,/۱۶ تا ۲۴ مترمربع/);
    assert.match(format({minArea:'16'}),/^(از|حداقل) ۱۶ مترمربع$/);
    assert.match(format({maxArea:'24'}),/^(تا|حداکثر) ۲۴ مترمربع$/);
    assert.equal(format({minArea:'',maxArea:''}),'');
    for (const screen of ['AddParking','EditParking']) {
      const code=source('pages/'+screen+'.jsx');
      assert.ok(code.includes(format.name+'(form.'),screen+' area missing for '+category);
    }
  });
}
test('FIX01 hectare display uses original units without changing scalar offer fallback',()=>{
  const values={minArea:'1',maxArea:'2',areaUnit:'hectare'};
  assert.equal(landRequestAreaText(values),'۱ تا ۲ هکتار');
  const description=writeLandRental(values);
  const space={area:10000,category:'land',description};
  assert.equal(displayedSpaceArea({...space,listingType:'wanted'}),'۱ تا ۲ هکتار');
  assert.equal(displayedSpaceArea({...space,listingType:'offer'}),'10000 متر');
});
