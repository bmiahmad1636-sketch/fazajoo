"use strict";

const { createHash } = require("node:crypto");
const { publicDocument } = require("./siteContentCMS01.validation");

const statement = "قوانین استفاده و حریم خصوصی فضاجو را می‌پذیرم.";

function readable(page) {
  return page?.status === "ready" && typeof page.body === "string" && /\p{L}/u.test(page.body);
}

// Draft saves and edits to unrelated pages must not invalidate registration.
function policyFromPublic(content) {
  const { terms, privacy } = content.pages;
  if (!readable(terms) || !readable(privacy)) return null;
  const version = createHash("sha256")
    .update(JSON.stringify([statement, terms.body, privacy.body]))
    .digest("hex");
  return { version, terms: terms.body, privacy: privacy.body, statement };
}

function changedPolicy() {
  return {
    status: 409,
    body: {
      ok: false, code: "SIGNUP_POLICY_CHANGED",
      message: "متن قوانین یا حریم خصوصی تغییر کرده است. لطفاً متن‌های فعلی را بخوانید و دوباره بپذیرید.",
    },
  };
}

function unavailablePolicy() {
  return {
    status: 503,
    body: {
      ok: false, code: "SIGNUP_POLICY_UNAVAILABLE",
      message: "متن قوانین یا حریم خصوصی فعلاً در دسترس نیست. کمی بعد دوباره تلاش کنید.",
    },
  };
}

// Called inside the phone transaction. CMS publication takes a conflicting row lock.
// Keep it through account creation, but never across the SMS provider call.
async function checkPolicy(db, submittedVersion) {
  if (typeof submittedVersion !== "string" || !/^[a-f0-9]{64}$/.test(submittedVersion)) {
    return { failure: {
      status: 400,
      body: { ok: false, code: "SIGNUP_POLICY_REQUIRED",
        message: "برای مطالعه و پذیرش قوانین و حریم خصوصی، صفحه ثبت‌نام را تازه کنید." },
    } };
  }
  const { rows } = await db.query(
    "SELECT published FROM site_content_cms01 WHERE id=1 AND published_at IS NOT NULL FOR SHARE"
  );
  const policy = rows.length ? policyFromPublic(publicDocument(rows[0].published)) : null;
  if (!policy) return { failure: unavailablePolicy() };
  if (policy.version !== submittedVersion) return { failure: changedPolicy() };
  // Check that receipt storage is installed before reserving an SMS.
  await db.query(
    "SELECT a.accepted_at, a.user_id, p.terms_body, p.privacy_body, p.statement " +
    "FROM registration_acceptances a JOIN registration_policy_versions p " +
    "ON p.version = a.policy_version LIMIT 0"
  );
  return { policy };
}

async function recordAcceptance(db, userId, policy) {
  const values = [policy.version, policy.terms, policy.privacy, policy.statement];
  await db.query(
    "INSERT INTO registration_policy_versions(version, terms_body, privacy_body, statement) " +
    "VALUES ($1, $2, $3, $4) ON CONFLICT (version) DO NOTHING", values
  );
  // A pre-existing snapshot must match exactly. A mismatch aborts the whole signup.
  const result = await db.query(
    "INSERT INTO registration_acceptances(user_id, policy_version) " +
    "SELECT $5, version FROM registration_policy_versions " +
    "WHERE version=$1 AND terms_body=$2 AND privacy_body=$3 AND statement=$4",
    [...values, userId]
  );
  if (result.rowCount !== 1) throw new Error("Policy snapshot mismatch");
}

module.exports = { policyFromPublic, checkPolicy, recordAcceptance, changedPolicy };
