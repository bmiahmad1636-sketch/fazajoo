import test from 'node:test';
import assert from 'node:assert/strict';
import { mount, one, text } from './support/fix02-render.mjs';
import { makeLandAttributes } from '../src/utils/landOffer.js';
import { writeLandRental } from '../src/utils/landRental.js';

const offer = {
  id:'land1',city:'شهرضا',title:'زمین کشاورزی',area:625,category:'land',listingType:'offer',
  phone:'09998880101',phoneVisible:false,price:18000000,priceType:'monthly',imageUrl:'/plot.jpg',
  spaceAttributes:makeLandAttributes({landType:'agricultural',allowedPurposes:['agriculture'],
    accessRoad:'asphalt',rentalTerm:'long',longRateUnit:'month',financialMode:'deposit_rent',
    longDepositRial:'250000000',longMonthlyRentRial:'18000000'})
};
const area = ui=>text(ui.one('edit-parking-preview__features').props.children[0]).replace('↔','').trim();
const money = ui=>text(one(ui.one('edit-parking-preview__price'),e=>e.type==='strong'));

test('FIX02 land offer: live area stays separate from deposit and rent',async()=>{
  const ui=await mount('EditParking',{space:offer});
  assert.match(area(ui),/^(625|۶۲۵) متر(مربع)?$/);
  const original=money(ui);
  assert.match(original,/۲۵۰٬۰۰۰٬۰۰۰/);
  assert.match(original,/۱۸٬۰۰۰٬۰۰۰/);
  await ui.change('area','810');
  assert.match(area(ui),/^(810|۸۱۰) متر(مربع)?$/);
  assert.equal(money(ui),original);
  await ui.change('area','');
  assert.match(area(ui),/متراژ (نامشخص|مشخص نشده|ثبت نشده)/);
  assert.equal(money(ui),original);
  await ui.change('area','810');
  await ui.submit();
  assert.equal(ui.updates.length,1,JSON.stringify(ui.alerts));
  const {id,body}=ui.updates[0];
  assert.equal(id,offer.id);
  assert.equal(body.area,810);
  assert.equal(Number(body.price),18000000);
  assert.equal(Number(body.spaceAttributes.values.longDepositRial),250000000);
});
for (const [areaUnit,minArea,maxArea,expected] of [
  ['sqm','100','700','۱۰۰ تا ۷۰۰ مترمربع'],['hectare','1','2','۱ تا ۲ هکتار'],
  ['sqm','100','','از ۱۰۰ مترمربع'],['hectare','','2','تا ۲ هکتار']
]) test('FIX02 land demand: '+expected,async()=>{
  const space={...offer,listingType:'wanted',area:10000,spaceAttributes:null,
    description:writeLandRental({areaUnit,minArea,maxArea,rentalTerm:'long',
      financialMode:'deposit_rent',longRateUnit:'month',maxRentRial:'20000000',maxDepositRial:'300000000'})};
  const ui=await mount('EditParking',{space});
  assert.equal(area(ui),expected);
  assert.match(money(ui),/۳۰۰٬۰۰۰٬۰۰۰/);
  assert.match(money(ui),/۲۰٬۰۰۰٬۰۰۰/);
});
