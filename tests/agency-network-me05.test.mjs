import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {requiresWorkPreview} from '../src/utils/contactAdmissionME04B1C.js';
const {assertNetworkContact} = createRequire(import.meta.url)('../backend/src/services/networkContactME05.cjs');
const request={id:'r',owner_id:'one',listing_type:'wanted'};
const offer={id:'o',owner_id:'two',listing_type:'offer'};
const chat=(space,fields={})=>({space_id:space.id,owner_id:space.owner_id,chat_type:'agency',
  legal_mode:'active',moderation_mode:'active',has_messages:true,intro_pending:false,...fields});
const verify=({users=['a','one','two'],global=[{global_chat_mode:'active'}],policy=[{contact_clear:true}],threads=[]}={})=>
  assertNetworkContact({query:async sql=>{
    if(sql.includes('global_chat_mode'))return {rows:global};
    if(sql.includes('contact_clear'))return {rows:policy};
    if(sql.includes('FROM chats'))return {rows:threads};
    throw Error('unexpected query');
  }},new Set(users),'a',request,offer);
const denied=opts=>assert.rejects(verify(opts),{status:409,code:'NETWORK_CONTACT_UNAVAILABLE'});
test('ME05 requires positive evidence, including both locked owners',async()=>{
  await verify();
  for(const opts of [{global:[]},{global:[{}]},{global:[{global_chat_mode:'blocked'}]},
    {policy:[]},{policy:[{contact_clear:false}]},{policy:[{}]},{users:['a','one','old']}])await denied(opts);
});
for(const space of [request,offer]){
  test('ME05 protected '+space.listing_type+' work chat cannot consume quota',async()=>{
    for(const fields of [{legal_mode:'readonly'},{moderation_mode:'blocked'},{intro_pending:true},
      {intro_pending:null},{legal_mode:null},{owner_id:'stale'},{has_messages:false,legal_mode:'blocked'}])
      await denied({threads:[chat(space,fields)]});
  });
}
test('ME05 uses the same priority for existing wanted contact history as chat admission',async()=>{
  const legacy=chat(request,{chat_type:'personal',legal_mode:'blocked'});
  await denied({threads:[legacy]});
  await denied({threads:[chat(request,{has_messages:false}),legacy]});
  await verify({threads:[legacy,chat(request)]});
  await verify({threads:[{...legacy,has_messages:false}]});
});
test('ME05 network offer opens work preview while an ordinary private visit stays private',()=>{
  const agent={uid:'a',accountType:'agent'},listing={listingType:'offer',ownerId:'two',status:'active'};
  assert.equal(requiresWorkPreview(agent,listing,'agency'),true);
  assert.equal(requiresWorkPreview(agent,listing),false);
  assert.equal(requiresWorkPreview({...agent,accountType:'user'},listing,'agency'),false);
  assert.equal(requiresWorkPreview(agent,{...listing,ownerId:'a'},'agency'),false);
});
