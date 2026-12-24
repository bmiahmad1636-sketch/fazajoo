const { randomUUID } = require("node:crypto");
const bcrypt = require("bcryptjs");
const { pool } = require("../db/pool");
const { generateOtpCode, hashOtpCode, verifyOtpCode, sendOtpSms } = require("./otp.service");
const { issueSessionToken } = require("./session.service");

const { checkPolicy, recordAcceptance, changedPolicy } = require("./registrationPolicy.cjs");

const PURPOSE = "registration";
const PENDING = "registration_sending";
const TTL = 120;
const COOLDOWN = 60;
const MAX_ATTEMPTS = 5;
const SMS_TIMEOUT_MS = 10000;
const WINDOW_LIMIT = 5;

function digits(value) {
  if (typeof value !== "string") return "";
  return value.trim().replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632));
}

function registrationPhone(input) {
  const phone = digits(input).replace(/[ -]/g, "");
  const parts = /^(?:0|(?:\+|00)?98)?(9\d{9})$/.exec(phone);
  return parts ? "0" + parts[1] : "";
}

function isAvailable() {
  return String(process.env.REGISTRATION_SMS_DISABLED || "").trim().toLowerCase() !== "true"
    && Boolean(process.env.OTP_HASH_SECRET?.trim() && process.env.KAVENEGAR_API_KEY?.trim());
}

const unavailable = () => ({
  status: 503,
  body: { ok: false, code: "SIGNUP_UNAVAILABLE",
    message: "تأیید پیامکی ثبت‌نام فعلاً در دسترس نیست. اگر حساب دارید، با رمز عبور وارد شوید." },
});
const invalid = () => ({
  status: 400,
  body: { ok: false, code: "SIGNUP_CODE_INVALID",
    message: "کد درست نیست یا اعتبار آن تمام شده است. آخرین کد ثبت‌نام را وارد کنید." },
});
const wait = seconds => ({
  status: 429,
  body: { ok: false, code: "SIGNUP_WAIT", retryAfter: seconds,
    message: "برای درخواست کد جدید کمی صبر کنید." },
});

function accepted(id) {
  return { status: 202, body: { ok: true, challengeId: id, expiresIn: TTL, retryAfter: COOLDOWN,
    message: "اگر این شماره عضو فضاجو نباشد، کد ثبت‌نام برای آن پیامک می‌شود." } };
}

function codeInput(id, phone, code) {
  return [PURPOSE, id, phone, code].join(":");
}

// Serialize the reservation and confirmation for a phone, including first use.
// The external SMS request never holds a database connection or a transaction.
async function withPhone(phone, fn) {
  const client = await pool.connect();
  let damaged = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(72401, hashtext($1))", [phone]);
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { damaged = true; }
    throw error;
  } finally {
    client.release(damaged);
  }
}

async function member(db, phone) {
  const existing = await db.query("SELECT 1 FROM users WHERE phone=$1 LIMIT 1", [phone]);
  return existing.rowCount > 0;
}

async function reserve(db, phone, id, code, policyVersion) {
  const { policy, failure } = await checkPolicy(db, policyVersion);
  if (failure) return failure;
  // Existing accounts (including disabled accounts) are never changed or sent a signup code.
  if (await member(db, phone)) return accepted(id);
  const recent = await db.query(
    `SELECT count(*)::int AS sends,
     ceil(extract(epoch FROM max(created_at) + $4 * interval '1 second' - clock_timestamp()))::int AS cooldown,
     ceil(extract(epoch FROM min(created_at) + interval '15 minutes' - clock_timestamp()))::int AS window_wait
     FROM auth_otp_codes WHERE phone=$1 AND purpose IN ($2,$3)
       AND created_at > clock_timestamp() - interval '15 minutes'`,
    [phone, PURPOSE, PENDING, COOLDOWN]);
  const { sends, cooldown, window_wait } = recent.rows[0];
  if (sends >= WINDOW_LIMIT) return wait(Math.max(1, window_wait));
  if (cooldown > 0) return wait(cooldown);

  // A resend supersedes earlier signup codes only. An interrupted send never becomes valid.
  await db.query(
    `UPDATE auth_otp_codes SET consumed_at=clock_timestamp()
     WHERE phone=$1 AND purpose IN ($2,$3) AND consumed_at IS NULL`,
    [phone, PURPOSE, PENDING]);
  await db.query(
    `INSERT INTO auth_otp_codes (id,phone,code_hash,purpose,created_at,expires_at,max_attempts,registration_policy_version)
     VALUES ($1,$2,$3,$4,clock_timestamp(),clock_timestamp()+interval '20 seconds',$5,$6)`,
    [id, phone, hashOtpCode(codeInput(id, phone, code)), PENDING, MAX_ATTEMPTS, policy.version]);
  return null;
}

async function requestCode(phone, policyVersion) {
  if (!isAvailable()) return unavailable();
  const id = randomUUID();
  const code = generateOtpCode();
  const result = await withPhone(phone, db => reserve(db, phone, id, code, policyVersion));
  if (result) return result;
  let timer;
  try {
    await Promise.race([
      sendOtpSms(phone, code),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("SMS timeout")), SMS_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // Do not log provider replies. They may include the code or recipient.
    await pool.query(
      "UPDATE auth_otp_codes SET consumed_at=clock_timestamp() WHERE id=$1 AND purpose=$2 AND consumed_at IS NULL",
      [id, PENDING]);
    const failure = unavailable();
    failure.body.retryAfter = COOLDOWN;
    return failure;
  } finally {
    clearTimeout(timer);
  }
  const enabled = await pool.query(
    `UPDATE auth_otp_codes SET purpose=$3, created_at=clock_timestamp(),
       expires_at=clock_timestamp()+$4 * interval '1 second'
     WHERE id=$1 AND phone=$2 AND purpose=$5 AND consumed_at IS NULL AND expires_at>clock_timestamp()`,
    [id, phone, PURPOSE, TTL, PENDING]);
  return enabled.rowCount === 1 ? accepted(id) : unavailable();
}

async function confirmRegistration({phone, challengeId, code, fullName, password, policyVersion}) {
  if (!isAvailable()) return unavailable();
  const pin = digits(code);
  if (typeof challengeId !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(challengeId) ||
      !/^\d{6}$/.test(pin)) return invalid();

  return withPhone(phone, async db => {
    const { policy, failure } = await checkPolicy(db, policyVersion);
    if (failure) return failure;
    const params = [challengeId, phone, PURPOSE];
    const current = await db.query(
      `SELECT code_hash, registration_policy_version FROM auth_otp_codes WHERE id=$1 AND phone=$2 AND purpose=$3
       AND consumed_at IS NULL AND expires_at>clock_timestamp() AND attempts<max_attempts
       FOR UPDATE`, params);
    if (!current.rowCount) return invalid();
    if (current.rows[0].registration_policy_version !== policy.version) return changedPolicy();
    const stored = current.rows[0].code_hash;
    if (!stored.startsWith("hmac-sha256:") || !verifyOtpCode(stored, codeInput(challengeId, phone, pin))) {
      // Return normally so the failed attempt is committed.
      await db.query(
        `UPDATE auth_otp_codes SET attempts=attempts+1,
         consumed_at=CASE WHEN attempts+1>=max_attempts THEN clock_timestamp() ELSE NULL END WHERE id=$1`,
        [challengeId]);
      return invalid();
    }
    const used = await db.query(
      `UPDATE auth_otp_codes SET consumed_at=clock_timestamp() WHERE id=$1 AND phone=$2 AND purpose=$3
       AND consumed_at IS NULL AND expires_at>clock_timestamp() AND attempts<max_attempts`, params);
    if (used.rowCount !== 1 || await member(db, phone)) return invalid();
    const passwordHash = await bcrypt.hash(password, 12);
    const created = await db.query(
      `INSERT INTO users (id,phone,password_hash,full_name,account_type,system_role,agency_status,is_active,auth_version)
       VALUES ($1,$2,$3,$4,'user','user','none',TRUE,1) ON CONFLICT (phone) DO NOTHING
       RETURNING id,phone,full_name,account_type,system_role,agency_status,is_active,auth_version,created_at`,
      [randomUUID(),phone,passwordHash,fullName]);
    if (created.rowCount !== 1) return invalid();
    const user = created.rows[0];
    await recordAcceptance(db, user.id, policy);
    const token = await issueSessionToken(user, db);
    return { status: 201, body: { ok: true, token, user, message: "شماره تأیید شد و حساب شما ساخته شد." } };
  });
}
module.exports = { requestCode, confirmRegistration, registrationPhone, unavailable };
