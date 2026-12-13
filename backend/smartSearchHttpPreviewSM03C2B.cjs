'use strict';
/** SM03C2B1: unmounted, disabled-by-default HTTP preview candidate.
 * No app/pool/auth imports. Trusted composition must inject the actual Express
 * Router, requireAuth and pool. Never enable on a public server at this stage.
 * No save/notification, no ranking authority. Category-wide scan is bounded.
 */
const {readSmartSearchPreview}=require('./smartSearchReadPreviewSM03C2A.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=x=>typeof x==='string'&&UUID.test(x);
const MAX_PAGES=5, MAX_ACTIVE=2;
const states=new Set(['matches_stated_filters','incompatible','needs_review','excluded']);
const VERSION='SM03C2B1-preview.1';
const envelope=(state,extra={})=>({version:VERSION,state,scope:'bounded-category-snapshot-preview',scoreMeaning:'stated-criteria-only',eligible:false,autoNotify:false,rankIndex:null,results:[],...extra});
function input(body){
 if(!body||Object.getPrototypeOf(body)!==Object.prototype)return null;
 const keys=Object.keys(body);
 if(body.mode==='instant'&&keys.length===2&&keys.includes('rawText')&&typeof body.rawText==='string'&&body.rawText.length<=1000&&body.rawText.trim().length>=4)return {mode:'instant',rawText:body.rawText.trim()};
 if(body.mode==='saved'&&keys.length===2&&keys.includes('searchId')&&id(body.searchId))return {mode:'saved',searchId:body.searchId.toLowerCase()};
 return null;
}
function project(row){
 if(!id(row.offerId)||!states.has(row.status)||row.eligible!==false||row.autoNotify!==false||row.rankIndex!==null)throw new Error('preview contract');
 const score=row.previewScore;
 if(score!==null&&(!Number.isInteger(score)||score<0||score>100||row.status!=='matches_stated_filters'))throw new Error('preview score contract');
 // Deliberately omit raw text, criteria, evidence, account ids and all property
 // data. A later UI must fetch a separately authorized public card projection.
 return {offerId:row.offerId.toLowerCase(),status:row.status,previewScore:score,eligible:false,autoNotify:false,rankIndex:null};
}
async function scan(read,viewerId,request){
 let after=null;const results=[],seen=new Set();
 for(let page=0;page<MAX_PAGES;page++){
  const r=await readSmartSearchPreview({...request,viewerId,after,read});
  if(r.eligible!==false||r.autoNotify!==false||r.rankIndex!==null)throw new Error('preview gates');
  if(r.state==='needs-clarification'||r.state==='saved-unavailable'){
   if(page!==0)throw new Error('snapshot contract');
   // Do not echo arbitrary parser output or stored text at the HTTP boundary.
   return envelope(r.state);
  }
  if(r.state!=='preview'||!Array.isArray(r.results)||r.results.length>20)throw new Error('preview page contract');
  for(const row of r.results){const item=project(row);if(seen.has(item.offerId))throw new Error('duplicate result');seen.add(item.offerId);results.push(item);}
  if(!r.hasMore)return envelope('preview-complete',{results,scanned:results.length});
  if(r.results.length!==20||!id(r.nextCursor)||r.nextCursor!==results.at(-1)?.offerId||(after!==null&&r.nextCursor<=after))throw new Error('cursor contract');
  after=r.nextCursor;
 }
 // Never present a prefix as the best results or a global no-match.
 return envelope('scan-limit-reached',{scanned:results.length});
}
async function inSnapshot(pool,work){
 const client=await pool.connect();let begun=false,discard=false;
 try{
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');begun=true;
  await client.query("SET LOCAL statement_timeout = '1500ms'");
  await client.query("SET LOCAL lock_timeout = '1000ms'");
  await client.query("SET LOCAL idle_in_transaction_session_timeout = '5000ms'");
  const result=await work((sql,values)=>client.query(sql,values));
  await client.query('COMMIT');begun=false;return result;
 }catch(error){
  if(begun){try{await client.query('ROLLBACK');}catch{discard=true;}}else discard=true;
  throw error;
 }finally{client.release(discard);}
}
function createPreviewHandler({pool,enabled=false}={}){
 if(enabled===true&&typeof pool?.connect!=='function')throw new TypeError('preview pool required');
 const active=new Set();
 return async function preview(req,res){
  res.set('Cache-Control','no-store');
  if(enabled!==true)return res.status(404).json({ok:false,code:'PREVIEW_DISABLED'});
  if(!id(req.user?.id))return res.status(401).json({ok:false,code:'AUTH_REQUIRED'});
  const viewer=req.user.id.toLowerCase(),request=input(req.body);
  if(!request)return res.status(400).json({ok:false,code:'INVALID_PREVIEW_REQUEST'});
  if(active.has(viewer)||active.size>=MAX_ACTIVE)return res.status(429).json({ok:false,code:'PREVIEW_BUSY'});
  active.add(viewer);
  try{
   const result=await inSnapshot(pool,read=>scan(read,viewer,request));
   return res.status(result.state==='saved-unavailable'?404:200).json({ok:result.state!=='saved-unavailable',...result});
  }catch{
   // No internal errors, SQL, stack traces, text or fallback to legacy search.
   return res.status(503).json({ok:false,code:'PREVIEW_UNAVAILABLE'});
  }finally{active.delete(viewer);}
 };
}
function createPreviewRouter({Router,requireAuth,pool,enabled=false}={}){
 if(typeof Router!=='function'||typeof requireAuth!=='function')throw new TypeError('trusted router/auth required');
 const router=Router(),handler=createPreviewHandler({pool,enabled});
 // Disabled requests never reach auth or database. Mounted only by isolated QA.
 router.post('/preview',(req,res,next)=>{res.set('Cache-Control','no-store');return enabled===true?next():res.status(404).json({ok:false,code:'PREVIEW_DISABLED'});},requireAuth,handler);
 return router;
}
module.exports={createPreviewHandler,createPreviewRouter};
