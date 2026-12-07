'use strict';
// Explicit Windows development-only migration and real SQL smoke test.
// Real application data is never selected or copied. Synthetic records live only
// in transaction-scoped temp tables. The migration commits only if smoke passes.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const service=require('../backend/src/services/agencyCollaborationME04B2.cjs');
const {authorizeAgencyContact}=require('../backend/src/services/agencyContactME04B.cjs');
const loopback=new Set(['127.0.0.1','localhost','::1','::ffff:127.0.0.1']);
let pool,client,committed=false,step='safety';
(async()=>{
  assert.equal(process.platform,'win32');
  assert.ok(process.argv.includes('--apply-local'));
  assert.notEqual(process.env.NODE_ENV,'production');
  process.env.NODE_ENV='development';process.env.DOTENV_CONFIG_QUIET='true';
  const env=require('../backend/src/config/env');
  assert.ok(loopback.has(env.DB_HOST));assert.equal(env.DB_NAME,'fazajoo');assert.equal(env.DB_SSL,false);
  ({pool}=require('../backend/src/db/pool'));
  client=await pool.connect();
  const q=client.query.bind(client);
  const {rows:[db]}=await q('SELECT current_database() AS name,host(inet_server_addr()) AS address');
  assert.equal(db.name,env.DB_NAME);assert.ok(loopback.has(db.address));
  await q('BEGIN');await q("SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='30s'");
  step='migration';
  const {rows:[existing]}=await q("SELECT to_regclass('public.agency_collaborations_me04b2') IS NOT NULL AS ready");
  assert.equal(existing.ready,false,'Existing table requires review; no replacement');
  await q(fs.readFileSync(path.join(__dirname,'../backend/src/db/agency-collaboration-me04b2.sql'),'utf8'));
  const {rows:[grant]}=await q(`SELECT count(*)::int AS n FROM pg_class c CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid='public.agency_collaborations_me04b2'::regclass AND a.grantee=0`);
  assert.equal(grant.n,0);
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
  const block=async()=>({blocked:false});const user={id:b,account_type:'agent',agency_status:'approved',is_active:true};
  step='real PostgreSQL proposal/acceptance';
  const first=await service.propose(q,a,rid,oid,block);
  await assert.rejects(service.propose(q,b,rid,oid,block),{status:409});
  await assert.rejects(authorizeAgencyContact({user,spaceId:rid,query:q}),{status:403});
  await assert.rejects(service.decide(q,c,first.id,'accept',block),{status:404});
  const accepted=await service.decide(q,b,first.id,'accept',block);
  assert.equal(accepted.status,'accepted');assert.ok(accepted.chatId);
  assert.equal(await authorizeAgencyContact({user,spaceId:rid,query:q,chatId:accepted.chatId}),'accepted-collaboration');
  assert.equal((await service.list(q,a)).length,1);assert.equal((await service.list(q,c)).length,0);
  const second=await service.propose(q,b,rid,oid2,block);
  await q('UPDATE spaces SET agency_network_consent=false WHERE id=$1',[oid2]);
  await assert.rejects(service.decide(q,a,second.id,'accept',block),{status:403});
  await service.decide(q,a,second.id,'reject',block);
  await q('UPDATE spaces SET agency_network_consent=false WHERE id=$1',[oid]);
  await assert.rejects(authorizeAgencyContact({user,spaceId:rid,query:q,chatId:accepted.chatId}),{status:403});
  const {rows:[count]}=await q('SELECT count(*)::int AS n FROM chats');assert.equal(count.n,1);
  const {rows:[real]}=await q('SELECT count(*)::int AS n FROM public.agency_collaborations_me04b2');assert.equal(real.n,0);
  step='commit local empty table';await q('COMMIT');committed=true;
  console.log('LOCAL POSTGRESQL SMOKE: PASS');console.log('LOCAL MIGRATION: PASS (empty table, no synthetic rows persisted)');
})().catch(async e=>{if(client&&!committed)await client.query('ROLLBACK').catch(()=>{});console.error('LOCAL ME04B2 CHECK FAILED:',step,e.code||'CHECK_FAILED');process.exitCode=1;}).finally(async()=>{if(client)client.release();if(pool)await pool.end();});
