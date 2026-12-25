import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { currentSmartItem, sameConversation, canVisitListing, onPageReturn } from '../src/utils/communicationE2E04.js';
import { compileSearchFilters } from '../shared/match-v2/search-evaluation-sm03b.mjs';
const require = createRequire(import.meta.url);
const {view,list}=require('../backend/src/services/agencyCollaborationME04B2.cjs');
const check=(label,fn)=>test('E2E04 '+label,fn);
const live={kind:'smart',id:'notice',space_id:'one'};
const link=(...items)=>currentSmartItem({items},'notice','/parking/one');
check('current notification can be opened',()=>assert.equal(link(live),true));
check('disappeared item has no cached destination',()=>assert.equal(link(),false));
check('unavailable target cannot be opened',()=>assert.equal(link({...live,space_id:null}),false));
check('matching UUID from another notice kind is insufficient',()=>assert.equal(link({...live,kind:'moderation'}),false));
check('replacement target requires a new click',()=>assert.equal(link({...live,space_id:'two'}),false));
check('unconfirmed response is not a destination',()=>assert.equal(currentSmartItem(null,'notice','/parking/one'),false));
const chat={id:'a',parkingId:'b',listingDeleted:false,listingUnavailable:false};
check('chat and space must both match the navigation',()=>{
  assert.equal(sameConversation(chat,'A','B'),true);
  assert.equal(sameConversation(chat,'c','b'),false);
  assert.equal(sameConversation(chat,'a','c'),false);
});
check('chat listing can reopen after confirmation',()=>assert.equal(canVisitListing(chat),true));
check('paused chat cannot open an advert',()=>assert.equal(canVisitListing({...chat,listingUnavailable:true}),false));
check('deleted listing keeps the thread only',()=>assert.equal(canVisitListing({...chat,listingDeleted:true}),false));
check('no link without explicit confirmation',()=>{
  assert.equal(canVisitListing({parkingId:'x',listingDeleted:false}),false);
  assert.equal(canVisitListing(null),false);
});
check('focus, visible tab and cached-page return are rechecked and cleaned up',()=>{
  const originals=[globalThis.window,globalThis.document];
  try {
    globalThis.window=new EventTarget();globalThis.document=new EventTarget();
    let count=0;const clear=onPageReturn(()=>count++);
    window.dispatchEvent(new Event('focus'));document.hidden=true;
    document.dispatchEvent(new Event('visibilitychange'));assert.equal(count,1);
    document.hidden=false;document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pageshow'));assert.equal(count,2);
    window.dispatchEvent(Object.assign(new Event('pageshow'),{persisted:true}));assert.equal(count,3);
    clear();window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));assert.equal(count,3);
  } finally {
    for(const [i,name] of ['window','document'].entries()){
      if(originals[i]===undefined)delete globalThis[name];else globalThis[name]=originals[i];
    }
  }
});
const row={id:'p',proposer_id:'actor',request_space_id:'r',offer_space_id:'o',chat_id:'room',
  status:'accepted',decided_at:'2026-01-02',available:true,city:'شهرضا',request_title:'درخواست',offer_title:'عرضه',phone:'private'};
check('active collaboration is identified by its participants and chat',()=>{
  assert.equal(view(row,'actor').incoming,false);assert.equal(view(row,'peer').incoming,true);
  assert.equal(view(row,'peer').chatId,'room');assert.equal(view(row,'peer').offerTitle,'عرضه');
});
check('ended history preserves dates without an actionable chat or listing details',()=>{
  const result=view({...row,status:'ended',ended_at:'2026-01-03'},'peer');
  assert.equal(result.endedAt,'2026-01-03');assert.equal(result.decidedAt,row.decided_at);
  assert.equal(result.available,false);assert.equal(result.chatId,null);
  assert.equal(result.requestTitle,null);assert.equal(result.offerTitle,null);assert.equal(result.city,null);
  assert.ok(!JSON.stringify(result).includes('private'));
});
check('withdrawn collaboration does not publish partially available fields',()=>{
  const result=view({...row,available:false},'peer');
  assert.equal(result.requestTitle,null);assert.equal(result.offerTitle,null);
  assert.equal(result.status,'accepted');
});
check('pending proposal cannot use the history chat id',()=>{
  assert.equal(view({...row,status:'pending'},'peer').chatId,null);
});
check('unapproved viewer has no collaboration history',async()=>{
  let reads=0;
  await assert.rejects(list(async()=>{reads++;return {rows:[{account_type:'user',is_active:true}]};},'user'),e=>e.status===403);
  assert.equal(reads,1);
});
check('special spaces still require manual clarification',()=>{
  const other=compileSearchFilters('سایر فضاها در شهرضا');
  assert.equal(other.ready,false);assert.equal(other.category,'other');
  assert.equal(compileSearchFilters('استودیو عکاسی در شهرضا').ready,false);
});
check('ordinary parking watch remains eligible',()=>assert.equal(compileSearchFilters('پارکینگ مسقف در شهرضا').ready,true));
