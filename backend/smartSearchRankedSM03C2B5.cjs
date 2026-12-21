'use strict';
// B5 is composed ONLY by the local QA host. The B3 route keeps its original contract.
const {createHash,randomBytes,createHmac,timingSafeEqual}=require('node:crypto');
const {performance}=require('node:perf_hooks');
const {setImmediate:yieldToIO}=require('node:timers/promises');
const {inspectSmartSearchPreviewBatch:inspect,planSmartSearchPreviewRead:plan}=
  require('./src/services/smartSearchPreviewSM03C1.cjs');

const PAGE=6, WINDOW=80, BATCH=20, TTL=300000;
const id=x=>typeof x==='string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
function check(ok){if(!ok)throw Error('Invalid search invariant');}
const allowed=row=>row?.eligible===false && row.autoNotify===false && row.rankIndex===null;
const savedSql=`SELECT id,user_id,raw_text,is_active FROM smart_searches
 WHERE id=$1::uuid AND user_id=$2::uuid AND is_active IS TRUE LIMIT 1`;
// Keyset scan. The limit controls transfer size, never total candidates.
// No WHERE on raw city strings: the official city matcher normalizes Persian spellings.
const scanSql=`SELECT s.id,s.owner_id,s.listing_type,s.category,s.status,s.city,s.area,s.price,s.price_type,
 s.residential_details,s.villa_details,s.garden_details,s.shop_details,s.space_attributes,s.legal_hold,
 (extract(epoch from s.created_at)*1000000)::bigint AS born,
 (extract(epoch from s.updated_at)*1000000)::bigint AS revision
 FROM spaces s
 JOIN users u ON u.id=s.owner_id AND u.is_active IS TRUE
 JOIN users v ON v.id=$2::uuid AND v.is_active IS TRUE
 WHERE s.category=$1 AND s.owner_id<>$2::uuid AND s.status='active'
 AND s.listing_type='offer' AND s.legal_hold IS FALSE
 AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
 (b.blocker_id=$2::uuid AND b.blocked_id=s.owner_id) OR
 (b.blocker_id=s.owner_id AND b.blocked_id=$2::uuid))
 AND ($3::uuid IS NULL OR s.id>$3::uuid) ORDER BY s.id LIMIT ${WINDOW}`;

// A target area is soft, a range is enforced by C1. Unknown evidence earns no bonus.
// Stable ties use creation (not edit) time, then the native UUID order.
function compare(a,b) {
  return b.hits-a.hits || a.gap-b.gap || b.born-a.born || (a.id<b.id?-1:a.id>b.id?1:0);
}
function rankOf(row,result,target) {
  const wins=new Set();
  for(const p of result.preferences){
    check(typeof p.code==='string' && ['match','unmet','unknown'].includes(p.state));
    if(p.state==='match' && p.code!=='target-area') wins.add(p.code);
  }
  const born=Number(row.born);
  check(row.born!=null && row.revision!=null && Number.isSafeInteger(born) &&
    Number.isSafeInteger(Number(row.revision)));
  let gap=0;
  if(target!==null){
    const area=Number(row.area);
    gap=Number.isFinite(area) && area>0 ?
      Math.abs(Math.round(area*100)-Math.round(target*100)) : Number.MAX_SAFE_INTEGER;
  }
  return {id:row.id,owner:row.owner_id,hits:wins.size,gap,born};
}

// Only six candidates on the requested side of the cursor are retained. The cursor
// stores no IDs or text in the browser. The server stores only a sort key,
// query binding, keyed result revision and expiration, never any cards.
function insert(best,entry,direction){
  if(best.length===PAGE && compare(entry,best.at(-1))*direction>=0)return;
  let at=0;
  while(at<best.length && compare(best[at],entry)*direction<0)at++;
  best.splice(at,0,entry);
  if(best.length>PAGE)best.pop();
}
function binder(key,...values){
  return createHmac('sha256',key).update(JSON.stringify(values)).digest('hex');
}
function cursors(){
  const pages=new Map();
  function put(context,revision,anchor,direction,page) {
    const now=performance.now();
    for(const [k,v] of pages)if(v.until<=now)pages.delete(k);
    while(pages.size>=512) pages.delete(pages.keys().next().value);
    const token=randomBytes(24).toString('hex');
    const {id,hits,gap,born}=anchor;
    pages.set(token,{context,revision,anchor:{id,hits,gap,born},direction,page,until:now+TTL});
    return token;
  }
  function get(token,context) {
    const item=pages.get(token);
    return item && item.until>performance.now() && item.context===context ? item : null;
  }
  return {put,get};
}
const response=(state,data={})=>({version:'SM03C2B5.1',state,eligible:false,autoNotify:false,rankIndex:null,
  cards:[],total:0,page:1,previous:null,next:null,...data});

async function evaluate({query,viewer,request,position,secret,memo,context,tick,project,CARD_SQL,mediaOrigin,approvedPixels}){
  let text=request.rawText;
  if(request.mode==='saved'){
    const {rows}=await query(savedSql,[request.searchId,viewer]);
    if(!rows.length)return {error:'saved-unavailable'};
    const row=rows[0];
    check(rows.length===1 && row.user_id===viewer && row.id===request.searchId && row.is_active===true);
    text=row.raw_text;
  }
  if(typeof text!=='string'||text.trim().length<4||text.length>1000)return {error:'needs-clarification'};
  const {parsePersianSearchSM03A}=await import('../shared/match-v2/persian-search-sm03a.mjs');
  const intent=parsePersianSearchSM03A(text);
  if(intent.status!=='ready_for_confirmation')return {error:'needs-clarification'};
  const {category,area}=intent.criteria;
  const direction=position?.direction??1, page=position?.page??1, anchor=position?.anchor;
  const hash=createHmac('sha256',secret).update(JSON.stringify([viewer,text]));
  const cacheKey=binder(secret,context,text);
  const old=position ? memo.get(cacheKey) : undefined;
  const reusable=old && old.until>performance.now() ? old.windows : null;
  const windows=new Map();
  const best=[];
  let after=null,total=0;
  for(;;) {
    tick();
    const {rows}=await query(scanSql,[category,viewer,after]);
    check(Array.isArray(rows) && rows.length<=WINDOW);
    for(const row of rows){
      check(id(row.id) && id(row.owner_id) && row.owner_id.toLowerCase()!==viewer && (!after||row.id>after)
        && row.category===category && row.status==='active' && row.listing_type==='offer' && row.legal_hold===false);
      after=row.id;
    }
    const signature=windowSignature(rows);
    let ranks=signature && reusable?.get(signature);
    if(!ranks){
      ranks=[];
      for(let i=0;i<rows.length;i+=BATCH){
        tick();
        const part=rows.slice(i,i+BATCH);
        const scored=await inspect({viewerId:viewer,offerIds:part.map(r=>r.id),rawText:text,rows:part});
        check(allowed(scored) && scored.results.length===part.length);
        for(const [index,result] of scored.results.entries()){
          const row=part[index];
          check(allowed(result) && result.offerId===row.id);
          if(result.status==='matches_stated_filters'){
            ranks.push({...rankOf(row,result,area.target),revision:String(row.revision)});
          }else check(['needs_review','incompatible','excluded'].includes(result.status));
        }
        await yieldToIO();
      }
    }else await yieldToIO();
    if(signature && windows.size<128)windows.set(signature,ranks);
    for(const rank of ranks){
      hash.update(JSON.stringify([rank.id,rank.owner,rank.hits,rank.gap,rank.born,rank.revision]));
      total++;
      if(!anchor || compare(rank,anchor)*direction>0)insert(best,rank,direction);
    }
    if(rows.length<WINDOW)break;
  }
  tick();
  const revision=hash.digest();
  if(position && !timingSafeEqual(revision,position.revision))return {error:'changed'};
  if(direction<0)best.reverse();
  check(best.length===Math.min(PAGE,total-(page-1)*PAGE));
  if(!best.length)return {revision,page,total,best,cards:[]};

  // Fetch only the winning page and reapply B3's authorization inside this snapshot.
  const ids=best.map(x=>x.id);
  const statement=plan({viewerId:viewer,offerIds:ids});
  const data=await query(statement.text,statement.values);
  const permits=await query(CARD_SQL,[ids,viewer]);
  check(data.rows.length===ids.length && permits.rows.length===ids.length);
  const sources=new Map(data.rows.map(x=>[x.id,x]));
  const authorized=new Map(permits.rows.map(x=>[x.id,x]));
  const cards=[];
  for(const rank of best){
    const row=sources.get(rank.id), auth=authorized.get(rank.id);
    for(const value of [row,auth])check(value && value.owner_id===rank.owner && value.owner_id!==viewer &&
      value.category===category && value.listing_type==='offer' && value.status==='active' && value.legal_hold===false);
    check(auth.viewer_active===true && auth.owner_active===true);
    // C1 already proved equality by unique official city ID. Use the canonical spelling.
    const card=await project({...row,city:intent.criteria.city},auth,mediaOrigin,approvedPixels);
    check(card);cards.push(card);
  }
  return {revision,page,total,best,cards,windows,cacheKey};
}

async function transaction(pool,params) {
  const client=await pool.connect();
  let active=false,discard=false;
  try {
    params.tick();
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');active=true;
    await client.query("SET LOCAL statement_timeout = '1500ms'");
    await client.query("SET LOCAL lock_timeout = '1000ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '5000ms'");
    const query=(sql,args)=>{params.tick();return client.query(sql,args);};
    const result=await evaluate({...params,query});
    params.tick();
    await client.query('COMMIT');active=false;
    return result;
  }catch(e){
    if(active)try{await client.query('ROLLBACK');}catch{discard=true;}
    else discard=true;
    throw e;
  }finally{client.release(discard);}
}
// Only database-selected inputs enter this digest, in native UUID order.
function windowSignature(rows){
  if(!rows.length)return null;
  const digest=createHash('sha256');
  for(const row of rows){
    const encoded=JSON.stringify(row);
    if(encoded.length>65536)return null;
    digest.update(encoded).update('\n');
  }
  return digest.digest('hex');
}
function createRankedRouter({Router,requireAuth,pool,enabled=false,mediaOrigin=null,
  approvedPixels=null,budgetMs=7000}={},tools) {
  check(typeof Router==='function' && typeof requireAuth==='function');
  if(enabled===true)check(typeof pool?.connect==='function');
  if(mediaOrigin!==null){
    const url=new URL(mediaOrigin);
    check(url.protocol==='https:' && url.origin===mediaOrigin && approvedPixels instanceof Map);
  }
  check(Number.isInteger(budgetMs) && budgetMs>=1 && budgetMs<=10000);
  const router=Router(),tokens=cursors(),active=new Set(),secret=randomBytes(32);
  const memo=new Map();
  router.post('/ranked',(req,res,next)=>{
    res.set('Cache-Control','no-store');
    if(enabled!==true||req.socket?.remoteAddress!=='127.0.0.1')return res.status(404).json({code:'PREVIEW_DISABLED'});
    return next();
  },requireAuth,async(req,res)=>{
    const error=(code,name)=>res.status(code).json({code:name});
    if(!id(req.user?.id)||!id(req.sessionId))return error(401,'AUTH_REQUIRED');
    if(!req.body||Object.getPrototypeOf(req.body)!==Object.prototype)return error(400,'INVALID_REQUEST');
    const {cursor,...body}=req.body;
    const input=tools.parseInput(body);
    if(!input || (cursor!==undefined && (typeof cursor!=='string'||!/^[0-9a-f]{48}$/.test(cursor))))
      return error(400,'INVALID_REQUEST');
    const viewer=req.user.id.toLowerCase();
    const binding=binder(secret,viewer,req.sessionId,input);
    const position=cursor && tokens.get(cursor,binding);
    if(cursor && !position)return error(409,'RESTART_SEARCH');
    if(active.has(viewer)||active.size>=2)return error(429,'BUSY');
    const deadline=performance.now()+budgetMs;
    const tick=()=>check(!req.aborted && !res.destroyed && performance.now()<deadline);
    active.add(viewer);
    try {
      const result=await transaction(pool,{viewer,request:input,position,secret,tick,memo,context:binding,
        mediaOrigin,approvedPixels,project:tools.project,CARD_SQL:tools.CARD_SQL});
      tick();
      if(result.error==='saved-unavailable')return error(404,'SAVED_UNAVAILABLE');
      if(result.error==='changed')return error(409,'RESTART_SEARCH');
      if(result.error)return res.status(200).json(response(result.error));
      const {revision,total,page,best,cards}=result;
      if(result.windows && total>PAGE){
        memo.delete(result.cacheKey);
        while(memo.size>=4)memo.delete(memo.keys().next().value);
        memo.set(result.cacheKey,{windows:result.windows,until:performance.now()+TTL});
      }
      const previous=page>1 ? tokens.put(binding,revision,best[0],-1,page-1):null;
      const next=page*PAGE<total ? tokens.put(binding,revision,best.at(-1),1,page+1):null;
      return res.status(200).json(response('complete',{cards,page,total,previous,next}));
    }catch{
      if(!res.destroyed)return error(503,'SEARCH_UNAVAILABLE');
    }finally{active.delete(viewer);}
  });
  return router;
}
module.exports={createRankedRouter};
