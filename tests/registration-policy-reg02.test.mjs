import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { publicDocument, emptyDocument } = require("../backend/src/services/siteContentCMS01.validation.js");
const { policyFromPublic, checkPolicy, recordAcceptance } = require("../backend/src/services/registrationPolicy.cjs");

function documents() {
  const doc = emptyDocument();
  doc.pages.terms = { status:"ready", body:"قوانین عرضه و تقاضا" };
  doc.pages.privacy = { status:"ready", body:"اطلاعات شخصی" };
  return doc;
}

test("unpublished and visually empty pages cannot authorize signup", () => {
  for (const id of ["terms","privacy"]) {
    const doc = documents();
    doc.pages[id].status = "pending";
    assert.equal(policyFromPublic(publicDocument(doc)), null);
    doc.pages[id] = {status:"ready",body:"\u200c\u200f..."};
    assert.equal(policyFromPublic(publicDocument(doc)), null);
  }
});

test("the receipt version identifies both published texts", () => {
  const doc = documents();
  const first = policyFromPublic(publicDocument(doc));
  assert.match(first.version,/^[a-f0-9]{64}$/);
  for (const key of ["terms","privacy"]) {
    const next = documents();
    next.pages[key].body += "\nمتن جدید";
    assert.notEqual(policyFromPublic(publicDocument(next)).version,first.version);
  }
});

test("non-policy changes and hidden drafts do not version registration", () => {
  const doc = documents();
  const before = policyFromPublic(publicDocument(doc));
  doc.pages.about.body = "پیش‌نویس";
  doc.contacts.phone = {status:"ready",value:"03112345678"};
  assert.deepEqual(policyFromPublic(publicDocument(doc)),before);
  assert.deepEqual(Object.keys(before).sort(), ["privacy","statement","terms","version"]);
});

test("invalid submitted version rejected before storage", async () => {
  for (const value of [undefined, true, null, 1, [], {}, "old", "a".repeat(65)]) {
    const result = await checkPolicy({},value);
    assert.equal(result.failure.status,400);
  }
});

test("server reads only the publication, even with a matching draft", async () => {
  const draft = documents();
  const version = policyFromPublic(draft).version;
  const published = documents();
  published.pages.privacy.body += " تغییر";
  const db = {query: async () => ({rows:[{draft,published}]})};
  assert.equal((await checkPolicy(db,version)).failure.status,409);
  published.pages.terms.status="pending";
  assert.equal((await checkPolicy(db,version)).failure.status,503);
});

test("receipt write requires the exact archived policy", async () => {
  const policy = policyFromPublic(documents());
  const db = {query: async () => ({rowCount:0})};
  await assert.rejects(recordAcceptance(db,"user",policy),/Policy snapshot mismatch/);
});

test("receipt stores the verified actor and policy, without accepting a client timestamp", async () => {
  const policy = policyFromPublic(documents());
  const calls = [];
  const db = {query: async (_,params) => { calls.push(params); return {rowCount:1}; }};
  await recordAcceptance(db,"user",{...policy,acceptedAt:"1990-01-01",userId:"wrong"});
  const fields = [policy.version,policy.terms,policy.privacy,policy.statement];
  assert.deepEqual(calls,[fields,[...fields,"user"]]);
});
