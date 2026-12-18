import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable,PassThrough} from 'node:stream';
import {createHash} from 'node:crypto';
import {deflateSync} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';
import {readFileSync,readdirSync} from 'node:fs';
import {createPhotoBank,createSharpDecoder} from '../backend/smartSearchPhotosSM03C2B4.cjs';
import {createCardsRouter} from '../backend/smartSearchCardsSM03C2B3.cjs';
import {decodeCards} from '../src/services/smartSearchCardsSM03C2B3.mjs';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const sha=x=>createHash('sha256').update(x).digest('hex');
const jpg=Buffer.concat([Buffer.from([255,216,255]),Buffer.from('metadata PRIVATE')]);
const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),Buffer.alloc(10)]);
const webp=Buffer.from('52494646080000005745425056503820','hex');
const offerId=id(20), ownerId=id(2), viewer=id(1), filename=id(99)+'.jpg';
const approval={offerId,ownerId,filename,sha256:sha(jpg)};
const itemKey=a=>a.offerId+'/'+a.ownerId+'/'+a.filename;
const key=itemKey(approval);
const rgb=Buffer.alloc(192*108*3,45);
const object=(bytes=jpg,type='image/jpeg',changes={})=>({
  ContentType:type,ContentLength:bytes.length,Body:Readable.from([bytes]),...changes
});
function mock(opts={}) {
  const calls=[],decoded=[];
  const storage={getAdImage:async x=>{calls.push(x);return opts.read ? opts.read(x) : object();}};
  const decode=async (bytes,type,signal)=>{
    decoded.push(type);
    if(opts.decode)return opts.decode(bytes,type,signal);
    return rgb;
  };
  return {bank:createPhotoBank({storage,decode,...opts.config}),calls,decoded};
}
test('only the authorized tuple reaches storage and the source buffer is not retained',async()=>{
  const {bank,calls,decoded}=mock();
  assert.equal(await bank.prepare(approval),true);
  assert.deepEqual(calls,[{userId:ownerId,filename}]);
  assert.deepEqual(decoded,['jpeg']);
  const out=bank.approvedPixels.get(key);
  assert.deepEqual(out,rgb);assert.notEqual(out,rgb);
  out.fill(0);assert.deepEqual(bank.approvedPixels.get(key),rgb);
  for(const other of [{offerId:id(21)},{ownerId:id(3)},{filename:id(8)+'.jpg'}])
    assert.equal(bank.approvedPixels.get(itemKey({...approval,...other})),undefined);
  bank.clear();assert.equal(bank.approvedPixels.size,0);
});
for (const [label,extra] of Object.entries({
  blank:{filename:''},url:{url:'https://example.invalid/x'},path:{filename:'../'+filename},
  svg:{filename:id(99)+'.svg'},query:{filename:filename+'?x'},fragment:{filename:filename+'#1'},
  encoded:{filename:id(99)+'%2ejpg'},suffix:{filename:filename+'\n'},noOwner:{ownerId:null},
  noOffer:{offerId:7},digest:{sha256:'bad'},key:{key:'ad-images/'+ownerId+'/'+filename},mixed:{filename:[filename]}
}))test('no read on invalid approved inputs: '+label,async()=>{
  const {bank,calls}=mock();
  assert.equal(await bank.prepare({...approval,...extra}),false);
  assert.equal(calls.length,0);
});
for(const [label,bytes,mime,ext] of [
  ['JPEG',jpg,'jpeg','jpg'],['PNG',png,'png','png'],['WebP',webp,'webp','webp'],
  ['WebP with source .jpg',webp,'webp','jpg']
])test('format is determined before decoding '+label,async()=>{
  const {bank,decoded}=mock({read:()=>object(bytes,'image/'+mime)});
  assert.equal(await bank.prepare({...approval,filename:id(99)+'.'+ext,sha256:sha(bytes)}),true);
  assert.deepEqual(decoded,[mime]);bank.clear();
});
for(const [label,overrides] of Object.entries({
  missingLength:{ContentLength:undefined},empty:{ContentLength:0},oversize:{ContentLength:10485761},
  truncated:{ContentLength:jpg.length+1},overflow:{ContentLength:jpg.length-1},
  range:{ContentRange:'bytes 0-5/100'},encoding:{ContentEncoding:'gzip'},
  mime:{ContentType:'image/png'},code:{ContentType:'text/html'},nullBody:{Body:null}
}))test('invalid object rejected: '+label,async()=>{
  const item=object(jpg,'image/jpeg',overrides);
  const {bank,decoded}=mock({read:()=>item});
  assert.equal(await bank.prepare(approval),false);assert.equal(decoded.length,0);
  assert.equal(bank.approvedPixels.size,0);
  if(item.Body)assert.equal(item.Body.destroyed,true);
});
test('unknown content is never decoded, including invalid RIFF length',async()=>{
  for (const data of [Buffer.from('not a PNG or JPEG!'),Buffer.concat([webp,Buffer.from('bad')])]){
    const {bank,decoded}=mock({read:()=>object(data,'image/webp')});
    assert.equal(await bank.prepare({...approval,sha256:sha(data)}),false);assert.deepEqual(decoded,[]);
  }
});
test('order and integrity on chunked stream',async()=>{
  const {bank}=mock({read:()=>object(jpg,'image/jpeg',{Body:Readable.from([jpg.subarray(0,5),jpg.subarray(5)])})});
  assert.equal(await bank.prepare(approval),true);bank.clear();
});
test('same-length changes invalidate approval before decoding',async()=>{
  const bad=Buffer.from(jpg);bad[5]++;
  const {bank,decoded}=mock({read:()=>object(bad)});
  assert.equal(await bank.prepare(approval),false);assert.deepEqual(decoded,[]);
});
test('read or decode errors and unexpected pixel layouts fail closed',async()=>{
  for(const opt of [{read:()=>{throw Error('PRIVATE');}},{decode:()=>{throw Error('PRIVATE');}},
    {decode:()=>Buffer.alloc(192*108*4)},{decode:()=>jpg},{decode:()=>null}]){
    const {bank}=mock(opt);assert.equal(await bank.prepare(approval),false);
    assert.equal(bank.approvedPixels.size,0);
  }
});
test('a stream error does not return a partial image',async()=>{
  const body=Readable.from((async function*(){yield jpg.subarray(0,5);throw Error('PRIVATE');})());
  const {bank}=mock({read:()=>object(jpg,'image/jpeg',{Body:body})});
  assert.equal(await bank.prepare(approval),false);assert.ok(body.destroyed);
});
test('deadline destroys stalled stream',async()=>{
  const body=new PassThrough();
  const {bank}=mock({read:()=>object(jpg,'image/jpeg',{Body:body}),config:{timeoutMs:25}});
  assert.equal(await bank.prepare(approval),false);
  assert.equal(body.destroyed,true);assert.equal(bank.approvedPixels.size,0);
});
test('late object after timeout is destroyed without decode',async()=>{
  let end;const {bank,decoded}=mock({read:()=>new Promise(r=>{end=r;}),config:{timeoutMs:25}});
  assert.equal(await bank.prepare(approval),false);const o=object();end(o);await delay(5);
  assert.ok(o.Body.destroyed);assert.deepEqual(decoded,[]);
});
test('revoke while decoding discards all late pixels',async()=>{
  let release,begin;
  const started=new Promise(resolve=>{begin=resolve;});
  const {bank}=mock({decode:()=>new Promise(r=>{release=r;begin();})});
  const task=bank.prepare(approval);await started;bank.revoke(offerId);release(rgb);
  assert.equal(await task,false);assert.equal(bank.approvedPixels.size,0);
});
test('two pending reads maximum and no revival after clear',async()=>{
  const releases=[];
  const {bank,calls}=mock({read:()=>new Promise(resolve=>releases.push(resolve))});
  const tasks=[20,21].map(n=>bank.prepare({...approval,offerId:id(n)}));
  assert.equal(await bank.prepare({...approval,offerId:id(22)}),false);
  assert.equal(calls.length,2);
  bank.clear();for(const release of releases)release(object());
  assert.deepEqual(await Promise.all(tasks),[false,false]);assert.equal(bank.approvedPixels.size,0);
});
test('bounded number of photos and expiry',async()=>{
  const {bank,calls}=mock({config:{capacity:1,ttlMs:100}});
  assert.ok(await bank.prepare(approval));
  assert.equal(await bank.prepare({...approval,offerId:id(21)}),false);
  assert.equal(calls.length,1);await delay(150);assert.equal(bank.approvedPixels.get(key),undefined);
  assert.ok(await bank.prepare({...approval,offerId:id(21)}));bank.clear();
});
test('replacement removes old approval even when new object fails verification',async()=>{
  const {bank}=mock();assert.ok(await bank.prepare(approval));
  assert.equal(await bank.prepare({...approval,sha256:'1'.repeat(64)}),false);
  assert.equal(bank.approvedPixels.get(key),undefined);
});
test('only bounded decoder results can enter the cache',async()=>{
  for (const meta of [{format:'png',width:80,height:80},{format:'jpeg',width:9000,height:2},
    {format:'jpeg',width:6200,height:6000},{format:'jpeg',pages:2,width:3,height:3}]){
    const decoder=createSharpDecoder(()=>({metadata:async()=>meta}));
    await assert.rejects(decoder(jpg,'jpeg',new AbortController().signal),/Photo rejected/);
  }
});
test('decoder requests rotation, cover crop and exactly three channels',async()=>{
  const ops=[];
  const decoder=createSharpDecoder((_bytes,settings)=>{
    assert.equal(settings.limitInputPixels,25000000);
    const api={metadata:async()=>({format:'jpeg',width:1000,height:666}),
      toBuffer:async()=>({data:rgb,info:{width:192,height:108,channels:3}})};
    for(const k of ['rotate','resize','flatten','toColourspace','removeAlpha','raw'])
      api[k]=(...args)=>{ops.push([k,...args]);return api;};
    return api;
  });
  assert.equal(await decoder(jpg,'jpeg',new AbortController().signal),rgb);
  assert.equal(ops[0][0],'rotate');assert.deepEqual(ops[1],['resize',192,108,{fit:'cover',position:'centre'}]);
  assert.equal(ops.at(-1)[0],'raw');
});
test('unmounted and independent from real storage config and live routes',()=>{
  const src=readFileSync(new URL('../backend/smartSearchPhotosSM03C2B4.cjs',import.meta.url),'utf8');
  assert.doesNotMatch(src,/fetch\(|process\.env|console\.|require\(['"]sharp/);
  for(const dir of ['../backend/src/','../src/']){
    const base=new URL(dir,import.meta.url);
    for(const name of readdirSync(base,{recursive:true}).map(String)){
      if(!/\.(?:jsx?|cjs|mjs)$/.test(name))continue;
      assert.doesNotMatch(readFileSync(new URL(name.replaceAll('\\','/'),base),'utf8'),/smartSearchPhotosSM03C2B4/);
    }
  }
});
test('detailed photo fits the unmodified B3 backend and UI, revocation restores fallback',async()=>{
  const detailed=Buffer.alloc(192*108*3);
  for(let i=0;i<detailed.length;i+=32)createHash('sha256').update(String(i)).digest().copy(detailed,i);
  assert.ok(deflateSync(detailed).length>12288);
  const {bank,calls}=mock({decode:()=>detailed});
  assert.ok(await bank.prepare(approval));
  const mediaOrigin='https://photos.invalid';
  const url=mediaOrigin+'/api/uploads/ad-image/'+ownerId+'/'+filename;
  const row={id:offerId,owner_id:ownerId,viewer_active:true,owner_active:true,
    image_url:url,image_urls:[url],listing_type:'offer',category:'parking',city:'تهران',
    status:'active',legal_hold:false,area:'42.50',price:'4000000',price_type:'daily',
    space_attributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:4000000,cover:'covered'}),
    residential_details:{},villa_details:{},garden_details:{},shop_details:{}};
  const pool={async connect(){return {async query(sql){return {rows:sql.includes('FROM spaces')?[row]:[]};},release(){}};}};
  let steps;const Router=()=>({post(_path,...args){steps=args;}});
  createCardsRouter({Router,requireAuth:(_req,_res,next)=>next(),pool,enabled:true,mediaOrigin,approvedPixels:bank.approvedPixels});
  const call=async()=>{
    let n=0;const req={body:{mode:'instant',rawText:'پارکینگ مسقف در تهران'},socket:{remoteAddress:'127.0.0.1'},user:{id:viewer}};
    const res={set(){},status(s){this.code=s;return this;},json(body){this.body=body;}};
    const next=()=>steps[n++](req,res,next);
    await next();
    const result=decodeCards(res.code,res.body);
    assert.equal(result.kind,'complete');
    for(const s of [ownerId,offerId,mediaOrigin,filename,'PRIVATE',approval.sha256])assert.ok(!JSON.stringify(result).includes(s));
    return result.cards[0].photo;
  };
  const b64=await call();assert.ok(b64);assert.ok(Buffer.from(b64,'base64').length<=12288);
  row.image_urls=[url+'?x'];assert.equal(await call(),null);
  row.image_urls=[url];bank.revoke(offerId);assert.equal(await call(),null);
  assert.equal(calls.length,1);
});
