"use strict";
/** SM03C2A: unmounted, read-only integration candidate for isolated QA.
 * The trusted caller supplies an authenticated viewer and a read-only query
 * adapter. Never pass HTTP body as this argument. No pool import, no route,
 * no ranking/notification/criteria persistence. One bounded page per call.
 */
const {inspectSmartSearchPreviewBatch} = require('./src/services/smartSearchPreviewSM03C1.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const id=x=>typeof x==='string'&&UUID.test(x);
const PAGE=20;
const cats=new Set(['parking','storage','warehouse','shop','land','residential','villa','garden','other']);
const fields=['id','owner_id','listing_type','category','status','city','area','price','price_type','residential_details','villa_details','garden_details','shop_details','space_attributes','legal_hold'];
const SAVED_SQL='SELECT id, user_id, raw_text, is_active FROM smart_searches WHERE id=$1::uuid AND user_id=$2::uuid AND is_active IS TRUE LIMIT 1';
const PAGE_SQL=`SELECT ${fields.map(x=>'s.'+x).join(', ')} FROM spaces s WHERE s.category=$1 AND s.owner_id <> $2::uuid AND s.listing_type='offer' AND s.status='active' AND s.legal_hold IS FALSE AND ($3::uuid IS NULL OR s.id > $3::uuid) ORDER BY s.id LIMIT 21`;
const safeText=x=>typeof x==='string'&&x.length<=1000&&x.trim().length>=4;
const fail=()=>{throw new TypeError('SM03C2A invalid preview request or row contract');};
function result(state,extra={}){return {version:'SM03C2A-preview.1',state,scope:'single-page-not-global-results',scoreMeaning:'stated-criteria-only',eligible:false,autoNotify:false,rankIndex:null,results:[],hasMore:false,nextCursor:null,...extra};}
async function readSmartSearchPreview({viewerId,mode,rawText,searchId,after=null,read}={}){
 if(!id(viewerId)||typeof read!=='function'||(after!==null&&!id(after)))fail();
 const viewer=viewerId.toLowerCase(),cursor=after===null?null:after.toLowerCase();
 let text;
 if(mode==='instant'){
  if(searchId!==undefined||!safeText(rawText))fail();
  text=rawText;
 }else if(mode==='saved'){
  if(rawText!==undefined||!id(searchId))fail();
  const response=await read(SAVED_SQL,[searchId.toLowerCase(),viewer]);
  if(!Array.isArray(response?.rows)||response.rows.length>1)fail();
  if(!response.rows.length)return result('saved-unavailable');
  const row=response.rows[0];
  if(!row||!id(row.id)||row.id.toLowerCase()!==searchId.toLowerCase()||!id(row.user_id)||row.user_id.toLowerCase()!==viewer||row.is_active!==true)fail();
  if(!safeText(row.raw_text))return result('needs-clarification',{issues:['invalid-saved-text']});
  text=row.raw_text;
 }else fail();
 const {parsePersianSearchSM03A}=await import('../shared/match-v2/persian-search-sm03a.mjs');
 const intent=parsePersianSearchSM03A(text);
 if(intent.status!=='ready_for_confirmation'||!cats.has(intent.criteria.category))return result('needs-clarification',{issues:intent.issues});
 const category=intent.criteria.category;
 const response=await read(PAGE_SQL,[category,viewer,cursor]);
 const rows=response?.rows;
 if(!Array.isArray(rows)||rows.length>PAGE+1)fail();
 let previous=cursor;
 for(const row of rows){
  if(!row||!id(row.id)||!id(row.owner_id)||row.owner_id.toLowerCase()===viewer||row.category!==category||row.listing_type!=='offer'||row.status!=='active'||row.legal_hold!==false)fail();
  const current=row.id.toLowerCase();
  if(previous!==null&&current<=previous)fail();
  previous=current;
 }
 const page=rows.slice(0,PAGE), hasMore=rows.length>PAGE;
 const batch=await inspectSmartSearchPreviewBatch({viewerId:viewer,offerIds:page.map(x=>x.id),rawText:text,rows:page});
 // No full-set ranking/count and no authorization. The lookahead is not evaluated.
 return result('preview',{results:batch.results,hasMore,nextCursor:hasMore?page.at(-1).id.toLowerCase():null});
}
module.exports={readSmartSearchPreview};
