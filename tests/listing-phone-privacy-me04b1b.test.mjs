import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {runInNewContext} from 'node:vm';
const read = f => readFileSync(new URL('../'+f,import.meta.url),'utf8');
const controller = 'backend/src/controllers/spaces.controller.js';
const owner='11111111-1111-4111-8111-111111111111', viewer='22222222-2222-4222-8222-222222222222';
const id='33333333-3333-4333-8333-333333333333';
const phone='09120000000';
const base={id,owner_id:owner,listing_type:'offer',category:'other',custom_category:'انبار موقت',status:'active',title:'فضای آزمایشی',city:'شهرضا',area:20,price:'',price_type:'negotiable',phone,phone_visible:false,image_url:'test.jpg',image_urls:['test.jpg'],description:'توضیح آزمایشی کافی',agency_network_consent:false,legal_hold:false};
function fixture(overrides={}) {
  let row={...base,...overrides}, calls=[], reveals=0;
  const actualRequire=createRequire(new URL('../'+controller,import.meta.url));
  const module={exports:{}};
  const query=async (sql, args=[])=>{
    calls.push({sql,args});
    if (/^\s*ALTER TABLE|^\s*UPDATE spaces\s+SET image_urls/.test(sql)) return {rows:[]};
    if (/INSERT INTO spaces/.test(sql)) {row={...row,phone:args[11],phone_visible:args[25]};return {rows:[row]};}
    if (/UPDATE spaces SET listing_type/.test(sql)) {row={...row,phone:args[11],phone_visible:args[24]??row.phone_visible};return {rows:[row]};}
    return {rows:row?[row]:[]};
  };
  runInNewContext(read(controller)+'\nmodule.exports.__test={mapSpace,clean,validate};',{module,console,URL,Buffer,require:n=>n==='../db/pool'?{query}:n==='../services/listingImagesE2E03.cjs'?{write:(_owner,_old,_next,sql,args)=>query(sql,args)}:n==='../services/securityMonitoring.service'?{recordContactReveal:async()=>{reveals++}}:n==='../services/smartSearch.service'?{createNotificationsForNewOffer:()=>{}}:n.startsWith('../services/')?{}:actualRequire(n)});
  async function invoke(fn,who=viewer,body={},role='user') {
    const req={params:{id},user:{id:who,system_role:role},body,get:()=>'',ip:'127.0.0.1'};
    const res={code:200,headers:{},set(k,v){this.headers[k]=v;return this;},status(c){this.code=c;return this;},json(v){this.data=v;return this;}};
    await module.exports[fn](req,res);return res;
  }
  return {invoke,calls,get reveals(){return reveals;},...module.exports.__test};
}
test('private by default for all nine categories and both listing directions; only strict boolean true opts in',()=>{
 const f=fixture();
 for(const category of ['parking','storage','warehouse','shop','land','residential','villa','garden','other'])for(const listingType of ['offer','wanted']){
  assert.equal(f.clean({category,listingType,agencyNetworkConsent:true}).phoneVisible,false);
  assert.equal(f.clean({category,listingType,phoneVisible:'true'}).phoneVisible,false);
  assert.equal(f.clean({category,listingType,phoneVisible:true,agencyNetworkConsent:false}).phoneVisible,true);
 }
});
test('public list/details and mine do not return phone even when visibility is enabled',async()=>{
 const f=fixture({phone_visible:true});for(const fn of ['list','getOne','mine']){const r=await f.invoke(fn);assert.equal(r.code,200);assert.ok(!JSON.stringify(r.data).includes(phone));assert.ok(JSON.stringify(r.data).includes('"phoneVisible":true'));}
});
test('private contact is blocked even for owner via reveal route; no monitoring of successful reveal',async()=>{
 const f=fixture();for(const u of [viewer,owner]){const r=await f.invoke('getContact',u);assert.equal(r.code,403);assert.ok(!JSON.stringify(r.data).includes(phone));assert.equal(r.headers['Cache-Control'],'no-store');}assert.equal(f.reveals,0);
});
test('explicit opt-in permits valid authenticated contact and records successful reveal',async()=>{const f=fixture({phone_visible:true});const r=await f.invoke('getContact');assert.equal(r.code,200);assert.equal(r.data.phone,phone);assert.equal(f.reveals,1);assert.equal(r.headers['Cache-Control'],'no-store');});
test('inactive/rented listing still blocks reveal even with consent',async()=>{for(const status of ['inactive','rented']){const f=fixture({phone_visible:true,status});const r=await f.invoke('getContact');assert.equal(r.code,409);assert.equal(f.reveals,0);}});
test('owner-only editable data includes private phone and exact location; other user cannot access',async()=>{const f=fixture({location_lat:32.123456,location_lng:51.123456});const denied=await f.invoke('getForEdit');assert.equal(denied.code,403);assert.ok(!JSON.stringify(denied.data).includes(phone));const own=await f.invoke('getForEdit',owner);assert.equal(own.code,200);assert.equal(own.data.space.phone,phone);assert.equal(own.data.space.location.lat,32.123456);assert.equal(own.headers['Cache-Control'],'no-store');assert.equal((await f.invoke('getForEdit',viewer,{},'admin')).code,200);});
test('forged non-boolean consent is rejected and non-owner cannot change visibility',async()=>{const f=fixture();assert.equal((await f.invoke('create',owner,{phoneVisible:'true'})).code,400);assert.equal((await f.invoke('update',owner,{phoneVisible:null})).code,400);assert.equal((await f.invoke('update',viewer,{phoneVisible:true})).code,403);assert.equal(f.calls.filter(x=>/INSERT INTO spaces|UPDATE spaces SET listing_type/.test(x.sql)).length,0);});
test('real controller creates and updates consent, and omitted consent stays unchanged on status PATCH',async()=>{
 // A legacy generic parking offer uses the existing validation contract, not fabricated storage.
 const f=fixture({category:'parking',price:'100000',price_type:'monthly',custom_category:'',space_attributes:{}});
 const payload={listingType:'offer',category:'parking',title:'آگهی پارکینگ آزمایشی',city:'شهرضا',area:15,price:'100000',priceType:'monthly',phone,imageUrls:['test.jpg'],description:'توضیح آزمایشی کافی'};
 const c=await f.invoke('create',owner,payload);assert.equal(c.code,201,JSON.stringify(c.data));assert.equal(c.data.space.phoneVisible,false);
 const c2=await f.invoke('create',owner,{...payload,phoneVisible:true});assert.equal(c2.code,201,JSON.stringify(c2.data));assert.equal(c2.data.space.phoneVisible,true);
 const u=await f.invoke('update',owner,{status:'inactive'});assert.equal(u.code,200,JSON.stringify(u.data));assert.equal(u.data.space.phoneVisible,true);
 assert.equal(f.calls.findLast(x=>/UPDATE spaces SET listing_type/.test(x.sql)).args[24],null);
 const p=await f.invoke('update',owner,{phoneVisible:false});assert.equal(p.code,200,JSON.stringify(p.data));assert.equal(p.data.space.phoneVisible,false);
 assert.equal((await f.invoke('getContact')).code,403);
});
test('route authorization, additive migration and shared forms wired independently of agency consent',()=>{
 const routes=read('backend/src/routes/spaces.routes.js');assert.match(routes,/router\.get\("\/:id\/edit", requireAuth, c\.getForEdit\)/);assert.match(routes,/"\/:id\/contact",\s*requireAuth,\s*contactRevealLimiter/);
 const sql=read('backend/src/db/listing-phone-privacy-me04b1b.sql');assert.match(sql,/ADD COLUMN IF NOT EXISTS phone_visible BOOLEAN NOT NULL DEFAULT FALSE/);assert.doesNotMatch(sql,/DROP|DELETE|UPDATE\s+public/i);
 for(const file of ['AddParking','EditParking']){const s=read(`src/pages/${file}.jsx`);assert.match(s,/phoneVisible: form\.phoneVisible === true/);assert.match(s,/<ListingContactPrivacy visible=\{form\.phoneVisible\}/);assert.match(s,/agencyNetworkConsent: Boolean\(form\.agencyNetworkConsent\)/);}
 assert.match(read('src/pages/EditParking.jsx'),/getSpaceForEdit\(id\)/);assert.match(read('src/pages/ParkingDetails.jsx'),/\) : phoneVisible \? \(/);assert.match(read('src/pages/ParkingDetails.jsx'),/if \(!phoneVisible \|\| contactLoading\) return/);
});
test('chat participant label never falls back to account phone or uses a mobile-only full name',()=>{
 const s=read('backend/src/controllers/chats.controller.js');const match=s.match(/function userLabel\(row, prefix\) \{[\s\S]*?\n\}/);assert.ok(match);const label=runInNewContext(match[0]+';userLabel');for(const name of ['',phone,'۰۹۱۲۰۰۰۰۰۰۰','+98 912 000 0000'])assert.equal(label({owner_name:name,owner_phone:phone},'owner'),'کاربر فضاجو');assert.equal(label({owner_name:'کاربر آزمایشی'},'owner'),'کاربر آزمایشی');assert.doesNotMatch(s,/ou\.phone AS owner_phone|ru\.phone AS requester_phone/);
});
