import assert from 'node:assert/strict';
import { mount, one, all, text, component } from './fix02-render.mjs';
import { listing, draft } from './fix02-fixtures.mjs';

function amounts(wanted) {
  return wanted ? ['۳۰۰٬۰۰۰٬۰۰۰ ریال','۲۰٬۰۰۰٬۰۰۰ ریال'] : ['۲۵۰٬۰۰۰٬۰۰۰ ریال','۱۸٬۰۰۰٬۰۰۰ ریال'];
}
function checkHeadline(el,wanted,label) {
  const value=text(el);
  for(const amount of amounts(wanted)) assert.ok(value.includes(amount),label+' '+value+' missed '+amount);
}
function noGenericPrice(ui){
  assert.equal(ui.all(e=>e.type==='input' && (e.props.id==='price'||e.props.name==='price')).length,0);
}
export async function checkPreview(category,edit=false) {
  for(const wanted of [false,true]) {
    const ui=edit ? await mount('EditParking',{space:listing(category,wanted)}) :
      await mount('AddParking',{finalDraft:draft(category,wanted)});
    noGenericPrice(ui);
    const zone=ui.one(edit?'edit-parking-preview__price':'add-parking-preview__content');
    const headline=one(zone,e=>e.type==='strong');
    checkHeadline(headline,wanted,category+' '+(wanted?'request':'offer'));
  }
}
export async function checkPrices(category,{cards=false}={}) {
  for(const wanted of [false,true]) {
    const space=listing(category,wanted);
    const ui=await mount('ParkingDetails',{space});
    assert.equal(ui.all('parking-details-price-placement').length,2);
    for(const placement of ['hero','sidebar']){
      const zone=ui.one('parking-details-price-placement--'+placement);
      const rows=one(zone,component('ShopMoneyRows'));
      const content=rows.type(rows.props);
      const labels=all(content,'parking-details-shop-money__label').map(text);
      const values=all(content,'parking-details-shop-money__amount').map(text);
      assert.deepEqual(values,amounts(wanted),category+' '+placement+' '+space.listingType);
      assert.match(labels[0],/ودیعه|رهن/);
      assert.match(labels[1],/اجاره/);
      if(wanted) assert.match(labels[0],/حداکثر|سقف/);
    }
    if(cards){
      const card=await mount('ParkingCard',{space});
      const layout=card.one(component('UnifiedSpaceCard'));
      checkHeadline(layout.type(layout.props),wanted,category+' card');
    }
  }
}
