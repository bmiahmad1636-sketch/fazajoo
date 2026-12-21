import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createRankedCardsRouter} from '../backend/smartSearchCardsSM03C2B3.cjs';
import {decodeCards} from '../src/services/smartSearchCardsSM03C2B3.mjs';
import {decodeRanked,createRankedRequest} from '../src/services/smartSearchRankedSM03C2B5.mjs';
import {makeParkingAttributes} from '../src/utils/parkingOffer.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const viewer=id(1),owner=id(2),searchId=id(3),sid=id(950);
const rawText='پارکینگ در تهران';
const instant={mode:'instant',rawText};
const saved={mode:'saved',searchId};
const decodePage=cards=>decodeCards(200,{version:'SM03C2B3.1',state:'complete',eligible:false,autoNotify:false,rankIndex:null,cards});
const sample=(n,changes={},cover='covered')=>({
  id:id(1000+n),owner_id:owner,listing_type:'offer',category:'parking',city:'تهران',
  status:'active',legal_hold:false,area:String(n),price:'4000000',price_type:'daily',
  space_attributes:makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:4000000,
    cover,vehicleUsage:'both',access:'anytime'}),
  residential_details:{},villa_details:{},garden_details:{},shop_details:{},
  phone:'PRIVATE',description:'PRIVATE',image_url:null,image_urls:[],
  owner_active:true,viewer_active:true,born:'1000000',revision:'2000000',...changes
});
const list=n=>Array.from({length:n},(_,i)=>sample(i+1));
function fixture(rows,opts={}) {
  const calls=[],released=[];
  let handlers;
  const pool={async connect(){
    return {async query(sql,v){
      calls.push([sql,v]);
      if(opts.fail?.(sql,v))throw Error('PRIVATE');
      if(sql.includes('FROM smart_searches'))return {rows:opts.saved??[{id:searchId,user_id:viewer,raw_text:rawText,is_active:true}]};
      if(sql.includes(' AS born')){
        if(opts.delay)await opts.delay();
        return {rows:rows.filter(r=>r.category===v[0]&&(!v[2]||r.id>v[2])).slice(0,80)};
      }
      if(sql.includes('FROM spaces')){
        const chosen=rows.filter(x=>v[0].includes(x.id)).reverse();
        if(sql.includes('FROM user_blocks')&&opts.permit)return {rows:opts.permit(chosen)};
        return {rows:chosen};
      }
      return {rows:[]};
    },release(discard){released.push(discard);}};
  }};
  const Router=()=>({post(path,...args){assert.equal(path,'/ranked');handlers=args;}});
  createRankedCardsRouter({Router,requireAuth:(_req,_res,next)=>next(),pool,enabled:!opts.off,budgetMs:opts.budgetMs});
  async function run(body=instant,userId=viewer,sessionId=sid,address='127.0.0.1'){
    const req={body,user:{id:userId},sessionId,socket:{remoteAddress:address}};
    const res={headers:{},set(k,v){this.headers[k]=v;return this;},
      status(code){this.code=code;return this;},json(data){this.body=data;return this;}};
    let i=0;
    const next=()=>handlers[i++](req,res,next);
    await next();
    assert.equal(res.headers['Cache-Control'],'no-store');
    return res;
  }
  return {run,calls,released};
}
const areas=body=>body.cards.map(c=>c.area);
async function result(run,query=instant){
  const res=await run(query);
  assert.equal(res.code,200);
  assert.equal(decodeRanked(res.code,res.body,decodePage).kind,'complete');
  return res.body;
}
test('B5 remains unmounted in production UI, jobs and application',()=>{
  for(const d of ['../src/','../backend/src/']){
    const dir=new URL(d,import.meta.url);
    for(const f of readdirSync(dir,{recursive:true}).map(String)){
      if(!/\.(?:jsx?|mjs|cjs)$/.test(f)||/sm03c2b5/i.test(f))continue;
      assert.doesNotMatch(readFileSync(new URL(f.replaceAll('\\','/'),dir),'utf8'),/SM03C2B5|createRankedCardsRouter|\/on\/ranked/i,f);
    }
  }
});
for(const size of [0,1,6,7,79,80,81,99,100,101,160,161]){
  test('B5 complete scan, best at the end, size '+size,async()=>{
    const rows=list(size);
    const {run,calls,released}=fixture(rows);
    const res=await result(run,{...instant,rawText:'پارکینگ در تهران حدود ۲۵۰ متر'});
    assert.equal(res.total,size);
    assert.deepEqual(areas(res),rows.reverse().slice(0,6).map(x=>Number(x.area)));
    const windows=calls.filter(([q])=>q.includes(' AS born'));
    assert.equal(windows.length,Math.floor(size/80)+1);
    assert.deepEqual(windows.map(x=>x[1][2]),windows.map((_,i)=>i===0?null:id(1000+i*80)));
    assert.match(windows[0][0],/ORDER BY s.id LIMIT 80/);
    assert.match(windows[0][0],/NOT EXISTS .*user_blocks/);
    assert.match(calls[0][0],/REPEATABLE READ READ ONLY/);
    assert.equal(calls.at(-1)[0],'COMMIT');
    assert.deepEqual(released,[false]);
    for(const [sql,params] of calls)if(sql.includes('ANY('))assert.ok(params[0].length<=6);
    assert.doesNotMatch(JSON.stringify(res),/PRIVATE|00000000-|owner_id|rawText|previewScore/);
  });
}
test('B5 hard filters precede preferences, unknown earns no hit and approximate area is soft',async()=>{
  const rows=[sample(1,{area:'100'},'open'),sample(2,{area:'99'},null),sample(3,{area:'82'}),
    sample(4,{area:'115'}),sample(5,{area:'101',city:'اصفهان'}),sample(6,{area:'102',space_attributes:{}})];
  const {run}=fixture(rows);
  const a=await result(run,{...instant,rawText:'پارکینگ در تهران ترجیحا مسقف، حدود ۱۰۰ متر'});
  assert.deepEqual(areas(a),[115,82,100,99]);
  const b=await result(run,{...instant,rawText:'پارکینگ مسقف در تهران حداقل ۹۰ متر'});
  assert.deepEqual(areas(b),[115]);
  const c=await result(run,{...instant,rawText:'پارکینگ در تهران حداکثر ۹۹ متر'});
  assert.deepEqual(areas(c),[99,82]);
});
test('B5 stable creation time then UUID, later edits never get a boost',async()=>{
  const rows=list(7);rows[2].born='1100000';rows[5].born='1100000';rows[6].revision='9999999';
  const {run}=fixture(rows);
  assert.deepEqual(areas(await result(run)),[3,6,1,2,4,5]);
});
test('B5 forward/back across all 107 results, no gaps, duplicates or rearrangement',async()=>{
  const rows=list(107);
  for(const [i,row] of rows.entries())row.born=String((i*3)%7+1);
  const sorted=[...rows].sort((a,b)=>Number(b.born)-Number(a.born)||a.id.localeCompare(b.id));
  const {run}=fixture(rows);
  let page=await result(run);
  const all=[];
  for(;;){
    assert.equal(page.page,1+all.length);all.push(areas(page));
    if(!page.next)break;
    page=await result(run,{...instant,cursor:page.next});
  }
  assert.deepEqual(all.flat(),sorted.map(x=>Number(x.area)));
  while(page.previous){
    page=await result(run,{...instant,cursor:page.previous});
    assert.deepEqual(areas(page),all[page.page-1]);
  }
  assert.equal(page.page,1);
});
test('B5 opaque cursor bound to user, session, mode and query',async()=>{
  const {run}=fixture(list(9));
  const {next:cursor}=await result(run);
  for(const args of [[{...instant,cursor},id(9)],[{...instant,cursor},viewer,id(4)],
    [{...saved,cursor}],[{...instant,rawText:'انبار در تهران',cursor}],[{...instant,cursor:'a'.repeat(48)}]]){
    assert.equal((await run(...args)).code,409);
  }
  assert.deepEqual(areas(await result(run,{...instant,cursor})),[7,8,9]);
});
test('B5 insert, change, removal or loss of visibility invalidates page',async()=>{
  for(const modify of [r=>r.push(sample(50)),r=>r.pop(),r=>{r[0].revision='2000001';},r=>{r[2].city='اصفهان';}]){
    const rows=list(8),{run}=fixture(rows);
    const {next:cursor}=await result(run);modify(rows);
    const res=await run({...instant,cursor});
    assert.equal(res.code,409);assert.deepEqual(res.body,{code:'RESTART_SEARCH'});
  }
});
test('B5 saved and instant agree, missing, paused and wrong owner protected',async()=>{
  const {run,calls}=fixture(list(11));
  assert.deepEqual((await result(run,saved)).cards,(await result(run)).cards);
  assert.deepEqual(calls.find(([q])=>q.includes('FROM smart_searches'))[1],[searchId,viewer]);
  assert.equal((await fixture([],{saved:[]}).run(saved)).code,404);
  for(const props of [{is_active:false},{user_id:owner}]){
    const row={id:searchId,user_id:viewer,is_active:true,raw_text:rawText,...props};
    assert.equal((await fixture([],{saved:[row]}).run(saved)).code,503);
  }
});
test('B5 gated local preview, required session, strict input and clarification',async()=>{
  const {run,calls}=fixture([]);
  assert.equal((await fixture([],{off:true}).run()).code,404);
  assert.equal((await run(instant,viewer,sid,'::1')).code,404);
  assert.equal((await run(instant,viewer,null)).code,401);
  for(const input of [null,[],{...instant,cursor:''},{...instant,page:2},{...instant,viewerId:owner},{...instant,rawText:'x'.repeat(1001)}])
    assert.equal((await run(input)).code,400);
  assert.equal(calls.length,0);
  const res=await run({...instant,rawText:'فضایی می‌خواهم'});
  assert.equal(decodeRanked(res.code,res.body,decodePage).kind,'clarify');
  assert.ok(!calls.some(([q])=>q.includes('FROM spaces')));
});
test('B5 second window failure, bad projection, bad policy and deadline never return partial results',async()=>{
  for(const opts of [{fail:(q,v)=>q.includes(' AS born')&&v[2]!=null},{permit:r=>r.slice(1)},
    {permit:r=>r.map(x=>({...x,owner_active:false}))},{permit:r=>r.map(x=>({...x,owner_id:viewer}))},
    {budgetMs:20,delay:()=>new Promise(resolve=>setTimeout(resolve,35))}]){
    const {run,released,calls}=fixture(list(88),opts);
    const r=await run();
    assert.equal(r.code,503);assert.deepEqual(r.body,{code:'SEARCH_UNAVAILABLE'});
    assert.equal(released.length,1);assert.equal(calls.at(-1)[0],'ROLLBACK');
  }
});
test('B5 rejects duplicate scans while same account is busy',async()=>{
  let finish;
  const delay=new Promise(resolve=>{finish=resolve;});
  const {run}=fixture(list(4),{delay:()=>delay});
  const first=run();
  assert.equal((await run()).code,429);
  finish();assert.equal((await first).code,200);
  assert.equal((await run()).code,200);
});
test('B5 client rejects inconsistent pages, private fields, arbitrary photo URLs or scores',async()=>{
  const data=await result(fixture(list(8)).run);
  for(const diff of [{page:0},{page:2},{total:5},{total:6},{next:null},{next:'evil'},{previous:data.next},
    {extra:42},{rankIndex:1},{autoNotify:true},{eligible:true},{cards:[...data.cards,data.cards[0]]},
    {cards:data.cards.map(c=>({...c,phone:'PRIVATE'}))},{cards:data.cards.map(c=>({...c,photo:'https://outside.invalid/'}))}])
    assert.equal(decodeRanked(200,{...data,...diff},decodePage).kind,'unavailable');
  for(const [status,kind] of [[401,'auth'],[409,'restart'],[429,'busy'],[503,'unavailable']])
    assert.equal(decodeRanked(status,null,decodePage).kind,kind);
});
test('B5 transport sends only text and opaque cursor locally and rejects stale replies',async()=>{
  const {run}=fixture(list(8));let token='local';
  const data=await result(run);
  const options={getToken:()=>token,origin:'http://127.0.0.1:45450',decodePage};
  assert.throws(()=>createRankedRequest({...options,origin:'https://outside.invalid'}));
  const seen=[];
  const request=createRankedRequest({...options,fetchImpl:async(url,opt)=>{
    seen.push([url,opt]);const res=await run(JSON.parse(opt.body));return {status:res.code,json:async()=>res.body};
  }});
  const second=await request(rawText,undefined,data.next);
  assert.equal(second.page,2);
  assert.equal(seen[0][0],options.origin+'/on/ranked');
  assert.deepEqual(JSON.parse(seen[0][1].body),{...instant,cursor:data.next});
  assert.equal(seen[0][1].cache,'no-store');assert.equal(seen[0][1].redirect,'error');
  const late=request(rawText);token='other';assert.equal((await late).kind,'auth');
});

test('candidate rejects edits without a timestamp update and fresh card policy is checked',async()=>{
 const rows=list(163), f=fixture(rows);const query={...instant,rawText:'پارکینگ در تهران حدود ۱۶۳ متر'};
 let first=await result(f.run,query);
 rows[156].area='1';
 assert.equal((await f.run({...query,cursor:first.next})).code,409);
 rows[156].area='157';first=await result(f.run,query);
 rows.splice(156,1);
 assert.equal((await f.run({...query,cursor:first.next})).code,409);
});
test('candidate rereads permissions after a cached evaluation',async()=>{
 let block=false;
 const f=fixture(list(40),{permit:rows=>block?[]:rows});
 const first=await result(f.run);block=true;
 const res=await f.run({...instant,cursor:first.next});assert.equal(res.code,503);
 assert.equal(res.body.cards,undefined);
});
