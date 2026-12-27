import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import dates from "../backend/src/services/legalDatesE2E05.cjs";

const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8").replace(/\r\n/g,"\n");
const check=(name,fn)=>test("E2E05 "+name,fn);
const services="backend/src/services/";
const backend=p=>read(services+p);
const enforcement=backend("enforcementE2E05.cjs");
const ui=read("src/pages/LegalCenterJalali.jsx");
const dashboard=read("src/pages/AdminDashboard.jsx");
check("inclusive Tehran day uses exclusive midnight",()=>{
 const w=dates.windowFor("۱۴۰۵/۱۰/۰۶","١٤٠٥/١٠/٠٦");
 assert.equal(w.from,"2026-12-26T20:30:00.000Z");
 assert.equal(w.to,"2026-12-27T20:30:00.000Z");
 assert.equal(w.toExclusive,true);
});
check("Esfand valid only for a leap day",()=>{
 assert.equal(dates.day("1403/12/30").end,dates.day("1404/01/01").start);
 assert.throws(()=>dates.day("1404/12/30"),{status:400});
});
for(const value of ["1405/13/45","1405/00/01","1405/07/31","1405/01/00","1405/10/06 12:99"])
 check("invalid calendar "+value,()=>assert.throws(()=>dates.day(value),{status:400}));
check("reverse date range rejected",()=>assert.throws(()=>dates.windowFor("1405/1/2","1405/1/1"),{status:400}));
check("legacy timestamp range including final instant",()=>{
 const t="2026-12-27T12:15:00+03:30";
 assert.equal(dates.windowFor(t,t).toExclusive,false);
 assert.throws(()=>dates.windowFor("2026-02-30T00:00:00Z",t),{status:400});
});
check("day transitions across all twelve months",()=>{
 for(let m=1;m<=12;m++){
   const last=m<7?31:m<12?30:29;
   const next=m===12?"1406/01/01":"1405/"+(m+1)+"/1";
   assert.equal(dates.day("1405/"+m+"/"+last).end,dates.day(next).start);
 }
});
check("all judicial result sets share one boundary",()=>{
 const code=backend("legal.service.js");
 assert.equal(code.split("created_at ${endComparison} $3::timestamptz").length-1,3);
 assert.ok(code.includes('toExclusive?"<":"<="'));
});
check("manager role guarded and sessions revoked",()=>{
 assert.match(enforcement,/row.id===actor\|\|row.system_role==="admin"/);
 assert.match(enforcement,/auth_version=COALESCE\(auth_version,1\)\+1/);
 assert.match(enforcement,/UPDATE auth_sessions SET revoked_at=now\(\)/);
});
check("three management channels commit decisions together",()=>{
 for(const file of ["trustSafety.service.js","legal.service.js","adminDirect.service.js"]){
   assert.match(backend(file),/control.transaction\(adminId,/);
   assert.match(backend(file),/control\.(?:enforce|moderate)\(query,/);
 }
 assert.match(enforcement,/ROLLBACK/);
});
check("owner cannot override management",()=>{
 assert.match(read("src/pages/MyParkings.jsx"),/parking.managementLocked/);
 assert.match(read("backend/src/controllers/spaces.controller.js"),/legal_hold \|\| existing.rows\[0\].enforcement_paused/);
});
check("hold and normal message policy use separate domains",()=>{
 for(const k of ["legal_hold_on","legal_hold_off"])assert.ok(ui.includes('value="'+k+'"'));
 assert.match(enforcement,/case "chat_hold":await q\("UPDATE chats SET legal_hold/);
});
check("archived source must be cited",()=>{
 assert.match(ui,/releaseCaseId:action.releaseCaseId/);
 assert.match(enforcement,/status='archived' FOR UPDATE/);
 assert.match(enforcement,/!release\|\|note.length<3/);
});
check("one active decision per target and source",()=>{
 assert.match(read("backend/src/db/enforcement-e2e05.sql"),/PRIMARY KEY\(domain,target,source,source_ref\)/);
 assert.match(enforcement,/if\(!match\)fail\(409/);
 assert.match(enforcement,/baseline.status/);
});
check("video visibility and private responses",()=>{
 const code=read("backend/src/controllers/uploads.controller.js").split("async function getAdVideo(")[1].split("async function deleteAdVideo")[0];
 for(const rule of ["private, no-store","!link?.visible","link.blocked","u.is_active IS TRUE","s.owner_id::text=$2","'active','rented'"])assert.ok(code.includes(rule));
 assert.ok(!code.includes("immutable"));
});
check("video publication consumes an owned draft in the listing transaction",()=>{
 const source=backend("listingImagesE2E03.cjs");
 assert.match(source,/DELETE FROM video_drafts_e2e05 WHERE object_key=\$1 AND owner=\$2/);
 assert.match(source,/!attached.rowCount\|\|newVideo.status!=="ready"/);
});
check("agency proof binds three objects with owner and type",()=>{
 const req=createRequire(import.meta.url);
 const file=req.resolve("../backend/src/services/agencyProofE2E05.cjs");
 const storage=req.resolve("../backend/src/services/storage.service.js");
 const control=req.resolve("../backend/src/services/enforcementE2E05.cjs");
 const saved=[file,storage,control].map(k=>req.cache[k]);
 try{
   req.cache[storage]={exports:{}};
   req.cache[control]={exports:{}};
   const {proof}=req(file);
   const fields=["national_card_front","national_card_back","business_license"];
   const data=Object.fromEntries(fields.map(f=>[f,{key:"agency-documents/u/"+f+"/11111111-2222-4333-8444-555555555555.jpg"}]));
   assert.ok(proof("u",data).every(Boolean));
   assert.ok(!proof("other",data).some(Boolean));
   assert.ok(!proof("u",{...data,business_license:data.national_card_back}).every(Boolean));
   assert.ok(!proof("u",{}).some(Boolean));
 }finally{[file,storage,control].forEach((k,i)=>{if(saved[i])req.cache[k]=saved[i];else delete req.cache[k];});}
});
check("pending application and document checks required",()=>{
 assert.match(dashboard,/user.agencyDocumentsStatus!=="uploaded"/);
 assert.match(read("backend/src/controllers/admin.controller.js"),/if\(approve\)await proofs.check\(id,last\)/);
 assert.match(read("backend/src/routes/agency.routes.js"),/verification\.check\(user.id/);
});
check("manual credit receipt is distinct from a spent opportunity",()=>{
 const sql=read("backend/src/db/enforcement-e2e05.sql");
 assert.match(sql,/request_id uuid PRIMARY KEY/);
 assert.match(sql,/after_balance = before_balance \+ amount/);
 assert.match(dashboard,/grantRequests.current\[key\] \|\|= crypto.randomUUID/);
});
check("case lookup and archived release shown at confirmation",()=>{
 assert.match(ui,/action.releaseCaseId&&<p>/);
 assert.match(ui,/lookup\?\.user\?\.system_role==="admin"/);
});
check("rejected and approved outcomes update the same locked application",()=>{
 const code=read("backend/src/controllers/admin.controller.js");
 assert.match(code,/last\?\.status!=="pending"/);
 assert.match(code,/ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE/);
 assert.match(code,/request.body.revision!==last.revision/);
});
