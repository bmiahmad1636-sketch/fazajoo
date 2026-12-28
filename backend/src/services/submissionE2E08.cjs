"use strict";
const { createHash } = require("node:crypto");
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

function conflict() {
  return Object.assign(new Error("نتیجهٔ ثبت قبلی تغییر کرده یا در دسترس نیست. صفحه را تازه کنید."),
    { statusCode:409, status:409, code:"CONTACT_SUBMISSION_CHANGED" });
}
function valid(key) {
  return typeof key === "string" && uuid.test(key);
}

// Call in the SAME transaction as the write, with a server-chosen result ID.
// PostgreSQL waits on a competing insert. A rollback leaves no reservation.
async function reserve(run, actor, scope, key, payload, resultId) {
  if (!valid(key)) throw Object.assign(new Error("شناسهٔ ثبت معتبر نیست."),
    { statusCode:400, status:400, code:"CONTACT_SUBMISSION_INVALID" });
  const fingerprint = createHash("sha256").update(JSON.stringify(payload, (_, value) => {
    if (!value || Array.isArray(value) || typeof value !== "object") return value;
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]]));
  })).digest();
  const identity = [actor, scope, key];
  const claim = await run(`INSERT INTO submission_receipts_e2e08
      (actor_id,scope,submission_id,fingerprint,result_id)
      VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (actor_id,scope,submission_id) DO NOTHING RETURNING result_id`,
      [...identity, fingerprint, resultId]);
  if (claim.rowCount) return null;
  const prior = await run(`SELECT result_id FROM submission_receipts_e2e08
      WHERE actor_id=$1 AND scope=$2 AND submission_id=$3 AND fingerprint=$4`,
      [...identity, fingerprint]);
  if (!prior.rows[0]) throw conflict();
  return prior.rows[0].result_id;
}
async function ready() {
  const { pool } = require("../db/pool");
  await pool.query("SELECT actor_id, scope, submission_id, fingerprint, result_id FROM submission_receipts_e2e08 LIMIT 0");
  // Check that the arbiter for concurrent requests is usable without inserting data.
  await pool.query("EXPLAIN INSERT INTO submission_receipts_e2e08 DEFAULT VALUES ON CONFLICT(actor_id,scope,submission_id) DO NOTHING");
}
module.exports = { valid, reserve, conflict, ready };
