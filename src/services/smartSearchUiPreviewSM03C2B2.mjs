/** Unmounted QA-only UI transport. Never reads the application's token or storage. */
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const gates=x=>x?.eligible===false&&x?.autoNotify===false&&x?.rankIndex===null;
const exact=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const base=['ok','version','state','scope','scoreMeaning','eligible','autoNotify','rankIndex','results'];
export const cleanQuery=value=>typeof value==='string'&&value.length<=1000&&value.trim().length>=4?value.trim():null;
export function summarizePreview(status,data){
 if(status===401)return {kind:'auth'};
 if(status===429)return {kind:'busy'};
 if(status===404&&data?.code==='PREVIEW_DISABLED')return {kind:'disabled'};
 if(status!==200)return {kind:'unavailable'};
 if(!gates(data)||data.ok!==true||data.version!=='SM03C2B1-preview.1'||data.scope!=='bounded-category-snapshot-preview'||data.scoreMeaning!=='stated-criteria-only'||!Array.isArray(data.results))return {kind:'unavailable'};
 if(data.state==='needs-clarification'&&exact(data,base)&&data.results.length===0)return {kind:'clarify'};
 if(data.state==='scan-limit-reached'&&exact(data,[...base,'scanned'])&&data.scanned===100&&data.results.length===0)return {kind:'limit'};
 if(data.state!=='preview-complete'||!exact(data,[...base,'scanned'])||!Number.isInteger(data.scanned)||data.scanned!==data.results.length||data.scanned>100)return {kind:'unavailable'};
 const counts={matched:0,review:0,incompatible:0,excluded:0},seen=new Set();
 const statusMap=new Map([['matches_stated_filters','matched'],['needs_review','review'],['incompatible','incompatible'],['excluded','excluded']]);
 for(const row of data.results){
  if(!exact(row,['offerId','status','previewScore','eligible','autoNotify','rankIndex'])||!gates(row)||typeof row.offerId!=='string'||!UUID.test(row.offerId)||seen.has(row.offerId.toLowerCase())||!statusMap.has(row.status))return {kind:'unavailable'};
  if(row.previewScore!==null&&(!Number.isInteger(row.previewScore)||row.previewScore<0||row.previewScore>100||row.status!=='matches_stated_filters'))return {kind:'unavailable'};
  seen.add(row.offerId.toLowerCase());counts[statusMap.get(row.status)]++;
 }
 // Deliberately discard offer IDs, scores, and any property data. No ranking or cards yet.
 return {kind:'complete',scanned:data.scanned,...counts};
}
export function createLocalPreviewTransport({origin,getToken,fetchImpl=globalThis.fetch}={}){
 const url=new URL(origin);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.origin!==origin||typeof getToken!=='function'||typeof fetchImpl!=='function')throw new TypeError('isolated loopback origin required');
 return async function request(text,signal){
  const rawText=cleanQuery(text);if(!rawText)return {kind:'invalid'};
  if(signal?.aborted)return {kind:'unavailable'};
  const token=getToken();if(typeof token!=='string'||!token)return {kind:'auth'};
  try{
   const response=await fetchImpl(`${origin}/on/preview`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({mode:'instant',rawText}),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
   if(signal?.aborted||getToken()!==token)return {kind:'auth'};
   const data=await response.json().catch(()=>null);
   if(signal?.aborted||getToken()!==token)return {kind:'auth'};
   return summarizePreview(response.status,data);
  }catch{return {kind:'unavailable'};}
 };
}
// Async lifecycle separated from React so cancellation/race behavior can be tested.
export function createPreviewSession({request,emit,timeoutMs=20000}){
 let active=null,disposed=false;
 function reset(){const old=active;active=null;if(old){clearTimeout(old.timer);old.controller.abort();}if(!disposed)emit({kind:'idle'});}
 async function submit(text){
  if(disposed||active)return;
  const value=cleanQuery(text);if(!value){emit({kind:'invalid'});return;}
  const task={controller:new AbortController(),timer:null};active=task;emit({kind:'loading'});
  task.timer=setTimeout(()=>{if(active!==task||disposed)return;active=null;task.controller.abort();emit({kind:'unavailable'});},timeoutMs);
  let result;try{result=await request(value,task.controller.signal);}catch{result={kind:'unavailable'};}
  if(disposed||active!==task)return;
  clearTimeout(task.timer);active=null;emit(result);
 }
 function dispose(){disposed=true;reset();}
 return {submit,reset,dispose};
}
