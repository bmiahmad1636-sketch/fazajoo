import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFileSync,readdirSync} from 'node:fs';
import {createCardsRouter} from '../backend/smartSearchCardsSM03C2B3.cjs';
import {decodeCards,createCardRequest} from '../src/services/smartSearchCardsSM03C2B3.mjs';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';
import {createPreviewSession} from '../src/services/smartSearchUiPreviewSM03C2B2.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const viewer=id(1), owner=id(2), searchId=id(3), photo=id(999)+'.jpg';
const rawText='پارکینگ مسقف در تهران', instant={mode:'instant',rawText};
const origin='https://photos.invalid', url=origin+'/api/uploads/ad-image/'+owner+'/'+photo;
const pixels=()=>new Map([[id(10)+'/'+owner+'/'+photo,Buffer.alloc(192*108*3,80)]]);
const sample=(n=10,change={},attrs={})=>({
  id:id(n),owner_id:owner,listing_type:'offer',category:'parking',city:'تهران',
  status:'active',legal_hold:false,area:'42.50',price:'4000000',price_type:'daily',
  space_attributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:4000000,
    cover:'covered',vehicleUsage:'both',access:'anytime',...attrs}),
  residential_details:{},villa_details:{},garden_details:{},shop_details:{},
  title:'PRIVATE',phone:'PRIVATE',location_lat:'PRIVATE',description:'PRIVATE',
  owner_active:true,viewer_active:true,image_url:url,image_urls:[url],...change
});
const card={category:'parking',city:'تهران',area:42.5,term:'short',unit:'day',rate:4000000,
  deposit:null,hold:null,photo:null};
const body=(cards=[card])=>({version:'SM03C2B3.1',state:'complete',cards,rankIndex:null,eligible:false,autoNotify:false});
function setup(rows=[sample()],opts={}) {
  const calls=[],released=[];
  let handlers,connections=0;
  const pool={async connect(){
    connections++;
    return {async query(sql,v){
      calls.push([sql,v]);
      if (opts.fail?.(sql)) throw Error('PRIVATE');
      if (sql.includes('FROM smart_searches')) return {rows:opts.saved??[{id:searchId,user_id:viewer,raw_text:rawText,is_active:true}]};
      if (sql.includes('FROM user_blocks')) {
        const list=rows.filter(x=>v[0].includes(x.id));
        return {rows:opts.project ? opts.project(list) : list};
      }
      if (sql.includes('FROM spaces')) {
        if (opts.delay) await opts.delay;
        return {rows:rows.filter(x=>!v[2]||x.id>v[2]).slice(0,21)};
      }
      return {rows:[]};
    },release(discard){released.push(discard);}};
  }};
  const Router=()=>({post(path,...args){assert.equal(path,'/cards');handlers=args;}});
  createCardsRouter({Router,requireAuth:(_req,_res,next)=>next(),pool,enabled:!opts.off,
    mediaOrigin:origin,approvedPixels:opts.pixels??pixels()});
  const run=async (input=instant,userId=viewer,address='127.0.0.1')=>{
    const req={body:input,user:{id:userId},socket:{remoteAddress:address}};
    const res={headers:{},set(k,v){this.headers[k]=v;return this;},
      status(code){this.code=code;return this;},json(data){this.body=data;return this;}};
    let i=0;
    const next=()=>handlers[i++](req,res,next);
    await next();
    assert.equal(res.headers['Cache-Control'],'no-store');
    return res;
  };
  return {run,calls,released,get connections(){return connections;}};
}
test('not registered in app, existing UI or jobs',()=>{
  for (const dir of ['../src/','../backend/src/']) {
    const root=new URL(dir,import.meta.url);
    for(const n of readdirSync(root,{recursive:true}).map(String)){
      if(!/\.(?:jsx?|mjs|cjs)$/.test(n)||/sm03c2b3/i.test(n))continue;
      assert.doesNotMatch(readFileSync(new URL(n.replaceAll('\\','/'),root),'utf8'),/SM03C2B3|createCardsRouter/i,n);
    }
  }
});
test('off or non-loopback stops before pool',async()=>{
  for(const [off,address] of [[true,'127.0.0.1'],[false,'192.0.2.1']]){
    const h=setup(undefined,{off});
    assert.equal((await h.run(instant,viewer,address)).code,404);
    assert.equal(h.connections,0);
  }
});
test('viewer comes from auth only',async()=>{
  const h=setup();
  assert.equal((await h.run(instant,null)).code,401); assert.equal(h.connections,0);
});
for (const [label,input] of Object.entries({
  owner:{...instant,ownerId:owner},ids:{...instant,offerIds:[id(10)]},viewer:{...instant,viewerId:viewer},
  url:{...instant,url},query:{mode:'instant',rawText:'  '},long:{mode:'instant',rawText:'x'.repeat(1001)},
  forged:{mode:'saved',searchId:'bogus'},mixed:{mode:'saved',searchId,rawText},array:[instant],empty:null
})) test('reject '+label+' input before pool',async()=>{
  const h=setup(); assert.equal((await h.run(input)).code,400);assert.equal(h.connections,0);
});
test('matches only, query uses matched IDs and authenticated viewer, redacted projection',async()=>{
  const h=setup([sample(),sample(11,{}, {cover:'open'}),sample(12,{city:'اصفهان'}),sample(13,{space_attributes:{}})]);
  const result=await h.run();assert.equal(result.code,200);
  const a=result.body;
  assert.equal(a.cards.length,1); assert.ok(a.cards[0].photo.startsWith('iVBOR'));
  assert.deepEqual(decodeCards(200,a),{kind:'complete',cards:a.cards});
  assert.deepEqual({...a.cards[0],photo:null},card);
  for (const secret of ['PRIVATE',rawText,viewer,owner,id(10),origin,photo,'ad-image','location','phone','image_url'])
    assert.ok(!JSON.stringify(a).includes(secret));
  const [sql,args]=h.calls.find(([s])=>s.includes('FROM user_blocks'));
  assert.deepEqual(args,[[id(10)],viewer]);
  for(const text of ['b.blocker_id=$2','b.blocked_id=$2','s.owner_id<>$2','u.is_active IS TRUE',
    'v.is_active IS TRUE','s.legal_hold IS FALSE',"s.listing_type='offer'","s.status='active'"])assert.ok(sql.includes(text));
  assert.doesNotMatch(sql,/phone|title|location|description|media_items|SELECT \*/i);
  assert.match(h.calls[0][0],/REPEATABLE READ READ ONLY/);assert.equal(h.calls.at(-1)[0],'COMMIT');
  assert.deepEqual(h.released,[false]);
});
test('own saved search and instant query give identical preview',async()=>{
  const h=setup();assert.deepEqual((await h.run({mode:'saved',searchId})).body,(await h.run()).body);
});
test('paused/foreign/missing saved search discloses no cards',async()=>{
  const h=setup(undefined,{saved:[]});const r=await h.run({mode:'saved',searchId});
  assert.equal(r.code,404); assert.deepEqual(r.body.cards,[]); assert.ok(!h.calls.some(([s])=>s.includes('FROM spaces')));
});
test('account or block policy can remove all confirmed candidates',async()=>{
  const r=await setup(undefined,{project:()=>[]}).run();assert.deepEqual(r.body,body([]));
});
for(const [field,value] of Object.entries({id:id(77),owner_id:viewer,owner_active:false,viewer_active:false,
  legal_hold:true,status:'inactive',listing_type:'wanted',category:'shop'}))
  test('inconsistent authorized row fails closed: '+field,async()=>{
    const h=setup(undefined,{project:([row])=>[{...row,[field]:value}]});
    assert.equal((await h.run()).code,503);assert.equal(h.calls.at(-1)[0],'ROLLBACK');
  });
test('duplicate authorized row cannot be returned',async()=>{
  const h=setup([sample(),sample(11)],{project:([a])=>[a,a]});assert.equal((await h.run()).code,503);
});
for(const [label,path] of Object.entries({foreign:url.replace('photos.invalid','outside.invalid'),
  owner:url.replace(owner,viewer),query:url+'?sig=PRIVATE',fragment:url+'#PRIVATE',relative:url.slice(origin.length),
  svg:url.replace('.jpg','.svg'),spoof:url.replace('photos.invalid','photos.invalid@outside.invalid'),
  path:url.replace('ad-image/','ad-image/../'),empty:'',percent:url.replace('.jpg','%2Ejpg')}))
  test('unapproved photo is absent: '+label,async()=>{
    const h=setup([sample(10,{image_url:path,image_urls:[path]})]);
    assert.deepEqual((await h.run()).body,body());
  });
test('a different listing of the same owner cannot reuse thumbnail approval',async()=>{
  assert.deepEqual((await setup([sample(11)]).run()).body,body());
});
test('no raw bytes are used as fallback',async()=>{
  const p=pixels();p.set(p.keys().next().value,Buffer.from('PRIVATE'));
  assert.deepEqual((await setup(undefined,{pixels:p}).run()).body,body());
});
test('removed main image cannot override current gallery',async()=>{
  const result=await setup([sample(10,{image_urls:['https://outside.invalid/x']})]).run();
  assert.deepEqual(result.body,body());
});
test('legitimate legacy main and selected cover photo work',async()=>{
  for (const image_urls of [[],['broken',url]]) assert.ok((await setup([sample(10,{image_urls})]).run()).body.cards[0].photo);
});
test('separate contract amounts, short term security is not a deposit',async()=>{
  const h=setup([sample(10,{image_urls:[],image_url:null},{securityHoldRial:500000}),
    sample(11,{price:'6000000',price_type:'monthly'},{rentalTerm:'long',financialMode:'deposit_rent',
      longMonthlyRentRial:6000000,longDepositRial:90000000,longRateUnit:'month'})]);
  const r=await h.run();
  assert.deepEqual(r.body.cards,[{...card,hold:500000},{...card,term:'long',rate:6000000,unit:'month',deposit:90000000}]);
});
test('unknown amount and zero area do not become free rent or zero area',async()=>{
  const r=await setup([sample(11,{area:'0.00'},{shortRateRial:null})]).run();
  assert.deepEqual(r.body.cards[0],{...card,area:null,rate:null,unit:null});
});
for (const text of ['پارکینگ مسقف روباز در تهران','فضای خاص در تهران با اینترنت'])
  test('manual clarification, no DB listing read: '+text,async()=>{
    const h=setup();const r=await h.run({...instant,rawText:text});
    assert.deepEqual(decodeCards(200,r.body),{kind:'clarify'});assert.ok(!h.calls.some(([s])=>s.includes('FROM spaces')));
  });
for (const n of [0,20,21,100,101]) test('bounded scan at '+n,async()=>{
  const h=setup(Array.from({length:n},(_,i)=>sample(i+10)));
  const r=await h.run();assert.equal(r.code,200);assert.equal(r.body.cards.length,n>100?0:n);
  assert.equal(r.body.state,n>100?'scan-limit-reached':'complete');
  assert.equal(h.calls.filter(([s])=>s.includes('FROM user_blocks')).length,n && n<=100?1:0);
});
test('SQL failure never exposes exception, unusable client discarded',async()=>{
  const h=setup(undefined,{fail:s=>s.includes('FROM user_blocks')||s==='ROLLBACK'});
  const result=await h.run();
  assert.equal(result.code,503);assert.doesNotMatch(JSON.stringify(result.body),/PRIVATE/);
  assert.deepEqual(h.released,[true]);
});
test('per-viewer and process concurrency bounded',async()=>{
  let done; const delay=new Promise(r=>{done=r;});const h=setup(undefined,{delay});
  const a=h.run(),b=h.run(instant,id(97));
  assert.equal((await h.run()).code,429);assert.equal((await h.run(instant,id(98))).code,429);
  done();await Promise.all([a,b]);assert.equal((await h.run()).code,200);
});
for(const [field,x] of Object.entries({owner:owner,title:'PRIVATE',photo:'https://outside.invalid',
  rate:-5,city:'تهران PRIVATE',category:'constructor',term:'MONTH',area:0,unit:null,hold:1.5}))
  test('reject malformed card '+field+' without partial rows',()=>{
    assert.deepEqual(decodeCards(200,body([card,{...card,[field]:x}])),{kind:'unavailable'});
  });
test('no accidental ranking, notification, excess rows or incomplete preview',()=>{
  for (const x of [{eligible:true},{autoNotify:true},{rankIndex:1},{state:'scan-limit-reached'},
    {cards:Array(101).fill(card)},{savedId:searchId}])
    assert.equal(decodeCards(200,{...body(),...x}).kind,'unavailable');
});
test('no off-device fetch or credentials in browser storage',()=>{
  for (const x of ['https://outside.invalid','http://127.0.0.1:8080/path','http://localhost:5173'])
    assert.throws(()=>createCardRequest({origin:x,getToken:()=>''}));
});
test('token rotation during decode drops results',async()=>{
  let token='one';
  const request=createCardRequest({origin:'http://127.0.0.1:8080',getToken:()=>token,
    fetchImpl:async(_url,options)=>{assert.equal(options.redirect,'error');assert.equal(options.credentials,'omit');
      return {status:200,json:async()=>{token='two';return body();}};}});
  assert.equal((await request(rawText)).kind,'auth');
});
test('late response after reset is not rendered',async()=>{
  let end;const out=[];const s=createPreviewSession({request:()=>new Promise(r=>{end=r;}),emit:x=>out.push(x.kind)});
  const pending=s.submit(rawText);s.reset();end(decodeCards(200,body()));await pending;
  assert.deepEqual(out,['loading','idle']);s.dispose();
});
test('real loopback HTTP request through router with synthetic auth and pool',async()=>{
  const h=setup();const server=createServer(async(req,res)=>{
    let data='';for await (const part of req)data+=part;
    assert.equal(req.url,'/on/cards');assert.equal(req.headers.authorization,'Bearer fake');
    const r=await h.run(JSON.parse(data));res.writeHead(r.code,r.headers);res.end(JSON.stringify(r.body));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const req=createCardRequest({origin:'http://127.0.0.1:'+server.address().port,getToken:()=> 'fake'});
    const r=await req(rawText);assert.equal(r.kind,'complete');assert.equal(r.cards.length,1);assert.ok(r.cards[0].photo);
  } finally {server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('controller limit: allow ten images with the last one selected, reject oversized lists',async()=>{
  const text=readFileSync(new URL('../backend/src/controllers/spaces.controller.js', import.meta.url),'utf8');
  assert.match(text,/const MAX_IMAGES\s*=\s*10\b/);
  const gallery=Array.from({length:9},(_,i)=>origin+'/api/uploads/ad-image/'+owner+'/'+id(i+210)+'.png');
  const valid=await setup([sample(10,{image_urls:[...gallery,url]})]).run();
  const invalid=await setup([sample(10,{image_urls:[...gallery,url,'extra']})]).run();
  assert.ok(valid.body.cards[0].photo);assert.equal(invalid.body.cards[0].photo,null);
});
test('withdrawn or rented between discovery and authorization is not projected',async()=>{
  for (const status of ['rented','inactive','archived']){
    const h=setup(undefined,{project:([a])=>[{...a,status}]});const r=await h.run();
    assert.equal(r.code,503);assert.ok(!r.body.cards);
  }
});
test('a foreign saved-search result returned by a faulty reader is refused',async()=>{
  const h=setup(undefined,{saved:[{id:searchId,user_id:owner,raw_text:rawText,is_active:true}]});
  const r=await h.run({mode:'saved',searchId});assert.equal(r.code,503);assert.ok(!r.body.cards);
});
test('a typed full deposit never becomes monthly rent',async()=>{
  const r=await setup([sample(11,{price:'',price_type:'negotiable'},{rentalTerm:'long',financialMode:'full_deposit',
    longMonthlyRentRial:null,longDepositRial:1000000000,longRateUnit:'month'})]).run();
  assert.deepEqual(r.body.cards,[{...card,rate:null,term:'long',unit:null,deposit:1000000000}]);
});
test('non-local or malformed origin is refused by the transport',()=>{
  for (const origin of ['http://127.0.0.1:8080?x','http://[::1]:8080','http://127.0.0.1:8080#ignored',
    'https://127.0.0.1:8080','http://127.0.0.1:8080@outside.invalid'])
    assert.throws(()=>createCardRequest({origin,getToken:()=>null}));
});
