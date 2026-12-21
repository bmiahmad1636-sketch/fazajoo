import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8').replace(/\r\n/g,'\n');
const hash=s=>createHash('sha256').update(s).digest('hex');
const css=read('src/pages/FindForMe.css');
const split=css.indexOf('/* SM02 —');
const patch=css.slice(split);
test('SM02A verified composer-only CSS cleanup; remaining SM01 prefix protected',()=>{assert.ok(split>0);assert.equal(hash(css.slice(0,12426)),'df124286056f166b5be236bcf6d83f8c8ba57a6573adad86dda26c09e584f0f0');});
test('B12 only the explicit button can save the submitted query and a verified preview is required',async()=>{
  assert.equal((source.match(/saveSmartSearch\(/g)||[]).length,1);
  assert.match(source,/type="button"[^>]*onClick=\{followSubmitted\}>خبرم کن/);
  const body=source.slice(source.indexOf('  function followSubmitted'),source.indexOf('  const handleEditSearch'));
  const writes=[];
  const ctx={user:{id:'U'},ready:true,current:{cards:[]},tracked:false,editingSearchId:null,panelLoading:false,
    submittedText:'query A',text:'draft B',parsed:{request:{city:'شهرضا'}}, ALERT_THRESHOLD:70,
    write:fn=>fn(),saveSmartSearch:async p=>{writes.push(p);return {search:{id:'X',isActive:true}}},setFollowedText(){},setSavedSearches(){}};
  const follow=vm.runInNewContext(body+';followSubmitted',ctx);
  for(const [field,value] of Object.entries({current:null,user:null,ready:false,tracked:true,editingSearchId:'X',panelLoading:true})){
    const before=ctx[field];ctx[field]=value;await follow();ctx[field]=before;
  }
  assert.equal(writes.length,0);await follow();
  assert.equal(writes.length,1);assert.equal(writes[0].rawText,'query A');assert.equal(writes[0].follow,true);
});
test('SM02 selectors are confined to route results',()=>{for(const line of patch.split('\n')){const s=line.trim();if(s.includes('{')&&!s.startsWith('@media')&&!s.startsWith('/*')){for(const selector of s.split('{')[0].split(','))assert.match(selector.trim(),/^\.find-for-me\s+\.find-for-me__(grid|match|score|reasons)\b/,s);}}});
test('both current card branches share the scoped compact presentation',()=>{for(const p of ['src/components/UnifiedSpaceCard.jsx','src/components/IndustrialCardPilot.jsx']){const card=read(p);for(const token of ['fj-industrial-card__media','fj-industrial-card__money-amount','fj-industrial-card__button','fj-industrial-card__favorite'])assert.ok(card.includes(token),p+': '+token);}assert.match(patch,/\.find-for-me__match \.fj-industrial-card__media\s*\{[^}]*aspect-ratio:\s*16 \/ 9/);});
test('responsive result grid retains three, two and one column breakpoints',()=>{assert.match(patch,/repeat\(3,minmax\(0,1fr\)\)/);assert.match(patch,/@media \(max-width: 1050px\)[\s\S]*repeat\(2,minmax\(0,1fr\)\)/);assert.match(patch,/@media \(max-width: 660px\)[\s\S]*grid-template-columns: minmax\(0,1fr\)/);});

const source=read('src/pages/FindForMe.jsx');
test('SM02A removes examples entirely and retains accessible query form',()=>{assert.doesNotMatch(source,/find-for-me__examples|برای شروع امتحان کنید/);assert.doesNotMatch(css,/find-for-me__examples/);assert.ok(source.includes('placeholder="فضای موردنیاز خود را توصیف کنید..."'));for(const token of ['htmlFor="smart-search-query"','aria-describedby="smart-search-hint"','value={text}','onChange={(event) => setText(event.target.value)}','onSubmit={handleSubmit}','onClick={cancelEditSearch}','disabled={savingAlert}'])assert.ok(source.includes(token),token);});
test('SM02 compact result styles remain byte-for-byte unchanged',()=>assert.equal(hash(patch),'0295ae8233314a8bbf07151640d200a7bb7f3aa57f18dc654aa9e744bde363b9'));

// Directly execute the real storage-key and restoration effect with isolated localStorage.
import vm from 'node:vm';
const keySource=source.slice(source.indexOf('function getLastFindStorageKey('),source.indexOf('function buildMatches('));
const keyFor=vm.runInNewContext(keySource+';getLastFindStorageKey');
const effectStart=source.indexOf('  useEffect(() => {\n    if (!lastFindStorageKey) return;');
const effectEnd=source.indexOf('  const parsed = useMemo(',effectStart);
const restoreSource=source.slice(effectStart,effectEnd);
function restore(user, value, fail=false) {
  const calls=[]; const key=keyFor(user);
  vm.runInNewContext(restoreSource,{lastFindStorageKey:key,useEffect:fn=>fn(),window:{localStorage:{getItem:k=>{calls.push(['read',k]);if(fail)throw Error('disabled');return value;}}},setSubmittedText:v=>calls.push(['query',v]),setLastSubmissionKind:v=>calls.push(['kind',v])});
  return calls;
}
test('SM02B restores existing account search without side effects',()=>assert.deepEqual(restore({id:'A'},'  parking  '),[['read','fazajoo:last-find-for-me:A'],['query','parking'],['kind','restore']]));
test('SM02B does not restore for guests or accounts without known identity',()=>{assert.deepEqual(restore(null,'parking'),[]);assert.deepEqual(restore({},'parking'),[]);});
test('SM02B new account, short value and blocked storage stay empty',()=>{for(const v of [null,'','abc'])assert.deepEqual(restore({id:'B'},v),[['read','fazajoo:last-find-for-me:B']]);assert.deepEqual(restore({id:'B'},'parking',true),[['read','fazajoo:last-find-for-me:B']]);});
test('SM02B key boundary resets component state for different accounts',()=>{assert.notEqual(keyFor({id:'A'}),keyFor({id:'B'}));assert.equal(keyFor({uid:'A'}),keyFor({id:'A'}));assert.match(source,/<FindForMe key=\{accountKey \?\? "guest"\} \{\.\.\.props\} \/>/);});
test('SM02B restored results render but do not trigger search scroll or submit',()=>{assert.ok(source.includes('{parsed && lastSubmissionKind && ('));assert.ok(source.includes('lastSubmissionKind !== "search"'));assert.ok(source.includes('lastSubmissionKind === "restore"'));assert.doesNotMatch(restoreSource,/saveSmartSearch|updateSmartSearch|handleSubmit|scrollTo|setText\(/);});
test('SM02B explicit deletion clears the saved matching query; guest writes disabled',()=>{assert.ok(source.includes('deletedSearch.rawText.trim() === submittedText.trim()'));assert.ok(source.includes('if (lastFindStorageKey) window.localStorage.removeItem(lastFindStorageKey)'));assert.ok(source.includes('if (lastFindStorageKey) window.localStorage.setItem(lastFindStorageKey, value)'));});
