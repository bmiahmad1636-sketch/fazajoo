'use strict';
// Windows development-only ME04B2A SQL smoke test. No real rows are read or changed.
// All test tables are transaction-local and ALWAYS rolled back.
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const service=require('../backend/src/services/agencyCollaborationME04B2.cjs');
const {admitNewContact}=require('../backend/src/services/chatAdmission.cjs');
const loopback=new Set(['127.0.0.1','localhost','::1','::ffff:127.0.0.1']);
let pool,client,transaction=false,step='safety';
(async()=>{
  assert.equal(process.platform,'win32');
  assert.ok(process.argv.includes('--check-local'));
  assert.notEqual(process.env.NODE_ENV,'production');
  process.env.NODE_ENV='development';process.env.DOTENV_CONFIG_QUIET='true';
  const env=require('../backend/src/config/env');
  assert.ok(loopback.has(env.DB_HOST));assert.equal(env.DB_NAME,'fazajoo');assert.equal(env.DB_SSL,false);
  ({pool}=require('../backend/src/db/pool'));
  client=await pool.connect();
  const q=client.query.bind(client);
  const {rows:[db]}=await q('SELECT current_database() AS name,host(inet_server_addr()) AS address');
  assert.equal(db.name,env.DB_NAME);assert.ok(loopback.has(db.address));
  await q('BEGIN');transaction=true;await q("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s'");
  step='existing schema check';
  const {rows:[existing]}=await q("SELECT to_regclass('public.agency_collaborations_me04b2') IS NOT NULL AS ready");
  assert.equal(existing.ready,true,'ME04B2 table required');
  // Match real service column types and uniqueness without reading actual rows.
  step='temporary fixtures';
  await q(`CREATE TEMP TABLE users(id uuid PRIMARY KEY,account_type text,agency_status text,is_active boolean) ON COMMIT DROP;
  CREATE TEMP TABLE spaces(id uuid PRIMARY KEY,owner_id uuid,listing_type text,status text,category text,city text,area numeric,price text,price_type text,description text,space_attributes jsonb,residential_details jsonb,villa_details jsonb,garden_details jsonb,shop_details jsonb,legal_hold boolean,agency_network_consent boolean,title text) ON COMMIT DROP;
  CREATE TEMP TABLE chats(id uuid PRIMARY KEY,space_id uuid,owner_id uuid,requester_id uuid,chat_type text,legal_mode text DEFAULT 'active',moderation_mode text DEFAULT 'active',legal_hold boolean DEFAULT false,UNIQUE(space_id,requester_id,chat_type)) ON COMMIT DROP;
  CREATE TEMP TABLE legal_system_settings(id int PRIMARY KEY,global_chat_mode text) ON COMMIT DROP;
  CREATE TEMP TABLE agency_collaborations_me04b2 (LIKE public.agency_collaborations_me04b2 INCLUDING ALL) ON COMMIT DROP;
  SET LOCAL search_path=pg_temp,public;`);
  for(const name of ['users','spaces','chats','legal_system_settings','agency_collaborations_me04b2']){
    const {rows:[r]}=await q('SELECT to_regclass($1)=to_regclass($2) AS shadowed',[name,'pg_temp.'+name]);assert.equal(r.shadowed,true);
  }
  const [a,b,c,rid,oid,oid2]=Array.from({length:6},()=>randomUUID());
  const {writeParkingRequestDetails}=await import('../src/utils/parkingRequestDetails.js');
  const {makeParkingAttributes}=await import('../src/utils/parkingOffer.js');
  const description=writeParkingRequestDetails({rentalTerm:'short',shortRateUnit:'day',maxBudgetRial:'1000',maxSecurityHoldRial:'',minArea:'80',maxArea:'150',cover:'covered',access:'anytime'},'car','');
  const attributes=makeParkingAttributes({rentalTerm:'short',shortRateUnit:'day',shortRateRial:'900',vehicleUsage:'both',cover:'covered',access:'anytime'});
  await q("INSERT INTO users SELECT x,'agent','approved',true FROM unnest($1::uuid[]) x",[[a,b,c]]);
  await q("INSERT INTO legal_system_settings VALUES(1,'active')");
  for(const [id,owner,side] of [[rid,a,'wanted'],[oid,b,'offer'],[oid2,b,'offer']]){
    await q(`INSERT INTO spaces VALUES($1,$2,$3,'active','parking','شهرضا',100,'900','daily',$4,$5::jsonb,'{}','{}','{}','{}',false,true,'synthetic')`,[id,owner,side,side==='wanted'?description:'',JSON.stringify(side==='offer'?attributes:{})]);
  }
  const block=async()=>({blocked:false});
  const old= randomUUID();
  await q("INSERT INTO chats(id,space_id,owner_id,requester_id,chat_type) VALUES($1,$2,$3,$4,'personal')",[old,oid,b,a]);
  const bothSides=[[a,oid],[b,rid]];
  const admission=(actor,spaceId,opts={})=>admitNewContact({requesterId:actor,spaceId,requestedType:'personal',query:q,...opts});
  step='no proposal';
  for(const [actor,spaceId] of bothSides){
    const preview=await admission(actor,spaceId,{preview:true});assert.equal(preview.collaboration,'none');assert.equal(preview.allowed,false);
    await assert.rejects(admission(actor,spaceId),{code:'CONTACT_COLLABORATION_REQUIRED'});
  }
  step='pending';
  const first=await service.propose(q,a,rid,oid,block);
  assert.equal((await admission(a,oid,{preview:true})).collaboration,'outgoing');
  assert.equal((await admission(b,rid,{preview:true})).collaboration,'incoming');
  for(const [actor,spaceId] of bothSides)await assert.rejects(admission(actor,spaceId),{code:'CONTACT_COLLABORATION_REQUIRED'});
  await assert.rejects(admission(a,oid,{chatId:old}),{code:'CONTACT_COLLABORATION_REQUIRED'});
  step='accepted canonical';
  const accepted=await service.decide(q,b,first.id,'accept',block);
  for(const [actor,spaceId] of bothSides){
    const result=await admission(actor,spaceId);assert.equal(result.existingChatId,accepted.chatId);assert.equal(result.canonicalSpaceId,rid);assert.equal(result.chatType,'agency');
  }
  await assert.rejects(admission(a,oid,{chatId:old}),{code:'CONTACT_COLLABORATION_REQUIRED'});
  assert.equal((await admission(b,rid,{chatId:accepted.chatId})).existingChatId,accepted.chatId);
  step='multiple and consent';
  const second=await service.propose(q,b,rid,oid2,block);
  assert.equal((await admission(b,rid,{preview:true})).collaboration,'multiple');
  await assert.rejects(admission(b,rid),{code:'CONTACT_COLLABORATION_REQUIRED'});
  assert.equal((await admission(b,rid,{chatId:accepted.chatId})).existingChatId,accepted.chatId);
  await service.decide(q,a,second.id,'reject',block);
  await q('UPDATE spaces SET agency_network_consent=false WHERE id=$1',[oid]);
  await assert.rejects(admission(a,oid),{code:'CONTACT_COLLABORATION_REQUIRED'});
  await assert.rejects(admission(b,rid,{chatId:accepted.chatId}),{code:'CONTACT_COLLABORATION_REQUIRED'});
  const {rows:[count]}=await q('SELECT count(*)::int AS n FROM chats');assert.equal(count.n,2);
  step='rollback temporary fixtures';await q('ROLLBACK');transaction=false;
  console.log('ME04B2A LOCAL POSTGRESQL SMOKE: PASS (temporary tables rolled back; no real records touched)');
})().catch(async e=>{if(client&&transaction)await client.query('ROLLBACK').catch(()=>{});console.error('ME04B2A LOCAL CHECK FAILED:',step,e.code||'CHECK_FAILED');process.exitCode=1;}).finally(async()=>{if(client)client.release();if(pool)await pool.end();});
