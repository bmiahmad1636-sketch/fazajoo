import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const code=read('backend/src/services/notificationPolicyNT03.service.js');
const center=read('backend/src/services/notificationCenterNT02.service.js');
const original={smart:30,moderation:90,smart_retention:90,moderation_retention:365,version:1,rollout_at:'2026-11-25',updated_at:'2026-11-25'};
function fixture({failAudit=false}={}){const calls=[];const module={exports:{}};const client={query:async(sql,args)=>{calls.push({sql,args});if(sql.includes('FOR UPDATE'))return {rows:[original]};if(sql.startsWith('UPDATE'))return {rows:[{...original,smart:31,version:2}]};if(failAudit&&sql.startsWith('INSERT INTO notification_policy_audit'))throw Error('audit failed');return {rows:[]};},release(){calls.push({sql:'release'});}};runInNewContext(code,{module,process:{env:{}},require:()=>({query:async(sql,args)=>{calls.push({sql,args});return {rows:[original]};},pool:{connect:async()=>client}})});return {api:module.exports,calls};}
const valid={smart:31,moderation:90,smartRetention:90,moderationRetention:365,version:1};
test('defaults and strict integer range',()=>{const {api}=fixture();assert.equal(api.defaults().smartRetention,90);assert.equal(api.defaults().moderationRetention,365);for(const n of [0,3651,1.5,'30',null])assert.throws(()=>api.validate({...valid,smart:n}));assert.equal(api.validate(valid).smart,31);});
test('schema and initial values persist without overwriting admin choices',async()=>{const f=fixture();await f.api.getPolicy();await f.api.getPolicy();assert.equal(f.calls.filter(c=>c.sql.startsWith('CREATE TABLE')).length,2);assert.ok(f.calls.some(c=>c.sql.includes('ON CONFLICT(id) DO NOTHING')));});
test('settings and audit are atomic, version increments',async()=>{const f=fixture();assert.equal((await f.api.savePolicy('admin',valid)).version,2);const sql=f.calls.map(c=>c.sql);assert.ok(sql.indexOf('BEGIN')<sql.findIndex(s=>s.includes('FOR UPDATE')));assert.ok(sql.findIndex(s=>s.startsWith('UPDATE'))<sql.findIndex(s=>s.startsWith('INSERT INTO notification_policy_audit')));assert.equal(sql.at(-2),'COMMIT');});
test('stale version cannot overwrite settings',async()=>{const f=fixture();await assert.rejects(f.api.savePolicy('admin',{...valid,version:2}),e=>e.status===409);assert.ok(f.calls.some(c=>c.sql==='ROLLBACK'));assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE')));});
test('audit failure rolls back settings',async()=>{const f=fixture({failAudit:true});await assert.rejects(f.api.savePolicy('admin',valid));assert.equal(f.calls.at(-2).sql,'ROLLBACK');});
test('unchanged policy does not generate audit',async()=>{const f=fixture();await f.api.savePolicy('admin',{...valid,smart:30});assert.ok(!f.calls.some(c=>c.sql.startsWith('UPDATE')));});
test('both lifecycle expressions use read guard, rollout grace, manual timestamp and retention',()=>{const {api}=fixture();for(const kind of ['smart','moderation']){const l=api.lifecycle(kind);assert.match(l.archived,/COALESCE\(n.archive_override/);assert.match(l.expired,kind==='smart'?/n.is_read/:/n.read_at IS NOT NULL/);assert.match(l.expires,/GREATEST\(p.rollout_at/);assert.match(l.expires,/nt03_archived_at/);assert.ok(l.expires.includes(`p.${kind}_retention`));assert.match(l.expired,/<= NOW\(\)/);}});
test('all views count and paginate same nonexpired records; archive preserves owner and time',()=>{assert.match(center,/visible AS \(SELECT \* FROM records WHERE NOT expired\)/);assert.match(center,/FROM visible/);assert.match(center,/NOT \$\{life.expired\}/);assert.match(center,/nt03_archived_at=CASE WHEN \$3 THEN NOW\(\) ELSE NULL END/);assert.match(center,/AND NOT \$\{m.archived\}/);assert.match(center,/AND NOT \$\{s.archived\}/);assert.doesNotMatch(center,/DELETE FROM/i);});
test('both feeds use the same nonexpired, scoped listing selection and keep read timestamps',()=>{
 const c=read('backend/src/controllers/smartSearch.controller.js');
 assert.ok([c,center].every(source=>source.includes('FROM (${smartInbox}) n')));
 const {api}=fixture();
 assert.match(api.smartInbox,/DISTINCT ON \(n.space_id\)/);
 assert.match(api.smartInbox,/WHERE n.user_id=\$1 AND p.id=1 AND NOT/);
 assert.ok(api.smartInbox.includes(api.lifecycle('smart').expired));
 assert.equal((c.match(/nt03_read_at=COALESCE/g)||[]).length,2);
});
test('admin endpoint uses existing admin guard and authenticated actor',()=>{const r=read('backend/src/routes/admin.routes.js');assert.ok(r.indexOf('router.use(')<r.indexOf('router.patch("/notification-policy"'));assert.match(r,/router.use\(\s*requireAuth,\s*requireAdmin/);assert.match(r,/savePolicy\(req.user.id,req.body\)/);});
test('user display expiry and admin panel are connected',()=>{assert.match(read('src/pages/Notifications.jsx'),/item.expiresAt/);assert.match(read('src/pages/AdminDashboard.jsx'),/to="\/admin\/notification-policy"/);assert.match(read('src/pages/AdminPolicyWorkspaceADM07.jsx'),/<AdminNotificationPolicyNT03\s*\/>/);assert.match(read('src/components/AdminNotificationPolicyNT03.jsx'),/version:data.policy.version/);});
