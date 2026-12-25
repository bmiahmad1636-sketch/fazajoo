import test from 'node:test';
import assert from 'node:assert/strict';
import {mount,text} from './support/fix02-render.mjs';
import {listing} from './support/fix02-fixtures.mjs';
import {runnerImport} from 'vite';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const categories=['parking','storage','warehouse','shop','land','residential','villa','garden','other'];
for(const wanted of [false,true]) {
  const role=wanted?'wanted':'offer';
  test('E2E03 '+role+' closed badge and menu are consistent for 9 categories',async()=>{
    for (const category of categories) {
      const space={...listing('parking',wanted),category,status:'rented'};
      const ui=await mount('MyParkings',{space});
      const label=wanted?'فضا پیدا شد':'اجاره داده شد';
      assert.equal(text(ui.one(el=>el.type==='option' && el.props.value==='rented')),label);
      const badge=text(ui.one('my-parkings-status--rented'));
      assert.ok(badge.includes(label),category+' '+badge);
      assert.equal(ui.all(el=>el.props.to==='/parking/'+space.id).length,1);
    }
  });
  test('E2E03 '+role+' inactive has edit controls but no public dead link in all categories',async()=>{
    for (const category of categories) {
      const space={...listing('parking',wanted),category,status:'inactive'};
      const ui=await mount('MyParkings',{space});
      assert.equal(ui.all(el=>el.props.to==='/parking/'+space.id).length,0);
      assert.equal(ui.all(el=>el.props.to==='/edit-parking/'+space.id).length,1);
      assert.equal(ui.one(el=>el.props.id==='status-'+space.id).props.value,'inactive');
    }
  });
}
test('E2E03 save inactive listing returns to management with the listing still inactive',async()=>{
  const ui=await mount('EditParking',{space:{...listing('land'),status:'inactive'}});
  await ui.change('area','891');await ui.submit();
  assert.equal(ui.updates.length,1);
  assert.notEqual(ui.updates[0].body.status,'active');
  for(const t of ui.timers.filter(t=>!t.cancelled&&t.delay===1800)) t.run();
  assert.deepEqual(ui.routes,['/my-parkings']);
});
test('E2E03 cancel inactive edit returns to management without writing',async()=>{
  const ui=await mount('EditParking',{space:{...listing('land'),status:'inactive'}});
  await ui.act(()=>ui.one('edit-parking-button--cancel').props.onClick());
  assert.equal(ui.updates.length,0);
  assert.deepEqual(ui.routes,['/my-parkings']);
});
test('E2E03 upload preview only addresses the configured API',async()=>{
  const {module:{previewPath}}=await runnerImport('./src/components/OwnerImageE2E03.jsx',{envFile:false,logLevel:'error'});
  const path='/api/uploads/ad-image/11111111-2222-4333-8444-555555555555/99999999-2222-4333-8444-555555555555.webp';
  const safe=previewPath(path);
  assert.ok(safe.endsWith(path.slice(4).replace('ad-image/','ad-image-preview/')));
  assert.equal(previewPath('https://unrelated.invalid'+path+'?ignore=1'),safe);
  assert.equal(previewPath('/fazajoo-logo.png'),null);
  assert.equal(previewPath(path+'%2Fmore'),null);
});
const source=readFileSync(new URL('../backend/src/services/listingImagesE2E03.cjs',import.meta.url),'utf8');
const owner='11111111-2222-4333-8444-555555555555';
const file='99999999-2222-4333-8444-555555555555.webp';
const src='/api/uploads/ad-image/'+owner+'/'+file;
function service(rows) {
  const module={exports:{}};
  const pool={query:async()=>({rows})};
  runInNewContext(source,{URL,module,require:name=>{
    if(name==='../db/pool')return {pool};
    if(name==='./storage.service')return {};
    throw Error(name);
  }});
  return module.exports;
}
test('E2E03 canonical photo identifiers reject documents and paths outside the gallery',()=>{
  const {identifier}=service([]);
  assert.equal(identifier(src).file,file);
  assert.equal(identifier('https://example.invalid'+src).owner,owner);
  for(const path of [src+'%2fother',src+'.html',src.replace('ad-image','ad-video'),src.replace('ad-image','docs'),'/x'])assert.equal(identifier(path),null);
});
const active={is_active:true,status:'active',image_url:'',image_urls:[src],media_items:[]};
for(const [kind,refs,answer] of [
  ['gallery',[active],true],['legacy cover',[{...active,image_urls:[],image_url:src}],true],
  ['missing',[],false],['paused',[{...active,status:'inactive'}],false],
  ['suspended',[{...active,is_active:false}],false],
  ['closed',[{...active,status:'rented'}],true],
  ['blocked poster',[{...active,image_urls:[],media_items:[{type:'video',status:'blocked',posterUrl:src}]}],false],
  ['ready poster',[{...active,image_urls:[],media_items:[{type:'video',status:'ready',posterUrl:src}]}],true],
  ['shared',[{...active,status:'inactive'},active],true]
])test('E2E03 public access for '+kind,async()=>{
  const {mayRead}=service(refs);
  assert.equal(await mayRead(owner,file),answer);
  assert.equal(await mayRead(owner,file,{id:'not-owner'}),answer);
});
