import { mount, one, component, setCity } from './support/fix02-render.mjs';
import { listing } from './support/fix02-fixtures.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8').replace(/\r\n/g,'\n');
const css = read('src/pages/EditParkingPremiumED11.css');
test('ED11 edit layout preserves the ED14 city and map interactions', async () => {
  const point={lat:32.01,lng:51.86};
  const ui=await mount('EditParking',{space:{...listing('land'),location:point}});
  const map=()=>one(ui.one('fj-edit-city-map-ed14'),component('NeshanLocationPicker')).props;
  assert.equal(map().city,'شهرضا');
  assert.deepEqual(map().value,point);
  await setCity(ui,'فیروزآباد',1070009001313);
  assert.equal(map().city,'فیروزآباد');
  assert.deepEqual(map().value,point,'city selection must not relocate the property');
  const next={lat:28.84,lng:52.57};
  await ui.act(()=>map().onChange(next));
  assert.deepEqual(map().value,next);
  assert.equal(ui.updates.length,0);
  await ui.submit();
  assert.equal(ui.updates.length,1);
  assert.deepEqual(ui.updates[0].body.location,next);
  assert.equal(ui.updates[0].body.cityId,1070009001313);
});
test('stylesheet only applies to the dedicated edit page root', () => {
 const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
 for(const line of stripped.split('\n').map(s=>s.trim()).filter(s=>s.startsWith('.'))) assert.ok(line.startsWith('.edit-parking-page.edit-parking-ed11'),line);
 assert.doesNotMatch(css,/\.add-parking-page/);
});
test('direct child finance and technical panels receive styling',()=>{
 assert.match(css,/\.edit-parking-form > \.fj-pr > \.fj-pr-heading/);
 assert.match(css,/\.edit-parking-form > \.fj-po \.fj-po-header/);
 assert.match(css,/\.fj-pr-money input/);
});
test('sticky preview and narrow layout are not replaced by a fixed panel',()=>{
 assert.match(css,/@media\(max-width:1050px\)/);
 assert.doesNotMatch(css,/position:\s*fixed/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\)/);
});
test('focus and invalid fields remain visibly distinguishable',()=>{
 assert.match(css,/\[aria-invalid="true"\]/);
 assert.match(css,/:focus-visible/);
 assert.doesNotMatch(css,/\.edit-parking-error\s*\{[^}]*display:\s*none/);
});
