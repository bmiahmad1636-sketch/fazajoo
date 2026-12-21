import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const src=readFileSync(new URL('../src/pages/FindForMe.jsx',import.meta.url),'utf8').replace(/\r\n/g,'\n');
const css=readFileSync(new URL('../src/pages/FindForMe.css',import.meta.url),'utf8');
const hash=s=>createHash('sha256').update(s).digest('hex');
import vm from 'node:vm';
import {compileSearchFilters} from '../shared/match-v2/search-evaluation-sm03b.mjs';
const section=(a,b)=>{const i=src.indexOf(a);const j=src.indexOf(b,i);assert.ok(i>=0&&j>i);return src.slice(i,j);};
test('B12 original parser and account key preserved, mandatory conditions precede guest scores',()=>{
  assert.equal(hash(section('const ALERT_THRESHOLD','function buildMatches(')), '981d8538cf4916a4bde3b481fe6da16ea3e78b8bc222181deb0c0c50275ab6f5');
  const rank=vm.runInNewContext(section('const ALERT_THRESHOLD','const EMPTY_CATALOG')+';buildMatches',{normalizeText:x=>String(x).trim()});
  const request={category:'parking',city:'شهرضا'};
  const row=(cover,i)=>({...request,id:i,listingType:'offer',status:'active',spaceAttributes:{schemaVersion:1,category:'parking',values:{cover}}});
  const many=Array.from({length:20},(_,i)=>row('open',i+1));
  const found=rank(request,[...many,row(null,21),row('covered',22)],compileSearchFilters('پارکینگ مسقف در شهرضا'));
  assert.equal(found.length,1);assert.equal(found[0].offer.id,22);
});
test('B12 saved cards and counts come from the server decision, not a fresh browser score',()=>{
  const panel=section('  const groupedTrackings =','  const tracked =');
  assert.doesNotMatch(panel,/buildMatches|parseNaturalRequest/);
  const group=vm.runInNewContext('(savedSearches)=>{'+panel+'return groupedTrackings;}');
  const card={offer:{id:'A'},score:75};
  const [allowed,missing]=group([{preview:{cards:[card],total:21}},{}]);
  assert.equal(allowed.results[0],card);assert.equal(allowed.total,21);
  assert.equal(missing.results.length,0);assert.equal(missing.total,0);
});
test('B12 search saves only local text, and editing does not activate a follow',async()=>{
  const calls=[];
  const submit=vm.runInNewContext(section('  const handleSubmit =','  function followSubmitted')+';handleSubmit',{
    text:'  پارکینگ مسقف در شهرضا ',writePending:{current:false},editingSearchId:null,
    setAlertMessage(){},setAttempt(){},setSubmittedText(t){calls.push(t)},setLastSubmissionKind(){},
    lastFindStorageKey:'test',window:{localStorage:{setItem(k,v){calls.push(k,v)}}},
    write(){calls.push('write')},saveSmartSearch(){calls.push('auto')},
  });
  await submit({preventDefault(){}});
  assert.deepEqual(calls,['پارکینگ مسقف در شهرضا','test','پارکینگ مسقف در شهرضا']);
  assert.doesNotMatch(section('  const handleSubmit =','  function followSubmitted'),/isActive|saveSmartSearch|setSmartSearchActive/);
  assert.match(src,/window.cancelAnimationFrame/);
});
test('form and results retain original action bindings',()=>{for(const x of ['onSubmit={handleSubmit}','onClick={cancelEditSearch}','onClick={handleReadAll}','handleEditSearch(search)','handleToggle(search)','handleDelete(search.id)','<ParkingCard parking={item.offer} />','id="fazajoo-smart-results"'])assert.ok(src.includes(x),x);});
test('visual score stays separate from shared card',()=>{assert.match(src,/<div className="find-for-me__score">[\s\S]*?<\/div>\s*<ParkingCard parking=\{item.offer\} \/>/);assert.ok(css.includes('find-for-me__score-meter'));});
test('route-local styles only',()=>{for(const line of css.split('\n')){const t=line.trim();if(t.includes('{')&&!t.startsWith('@media')&&!t.startsWith('/*'))assert.ok(t.startsWith('.find-for-me'),t);}});
