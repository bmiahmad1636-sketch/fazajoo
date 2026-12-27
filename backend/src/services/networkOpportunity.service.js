const { randomUUID } = require("crypto");
const { pool } = require("../db/pool");
const { assertEligibleNetworkPair } = require("./networkMatchME04.cjs");

const { canContactBothOwners } = require("../middleware/chatRateLimit.middleware");
const { lockParticipants, assertNetworkContact } = require("./networkContactME05.cjs");

const { rowVersionSQL, assertSeenPair } = require("./networkRevisionME09.cjs");

let schemaReady = false;

async function ensureNetworkOpportunitySchema() {
  if (schemaReady) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS agency_network_credits (
      user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      free_remaining INTEGER NOT NULL DEFAULT 10 CHECK (free_remaining >= 0),
      paid_remaining INTEGER NOT NULL DEFAULT 0 CHECK (paid_remaining >= 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS agency_network_opportunities (
      request_space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      offer_space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      unlock_count INTEGER NOT NULL DEFAULT 0 CHECK (unlock_count BETWEEN 0 AND 3),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (request_space_id, offer_space_id),
      CHECK (request_space_id <> offer_space_id)
    );

    CREATE TABLE IF NOT EXISTS agency_network_unlocks (
      id UUID PRIMARY KEY,
      agent_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      request_space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      offer_space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
      credit_source VARCHAR(10) NOT NULL CHECK (credit_source IN ('free','paid')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (agent_user_id, request_space_id, offer_space_id)
    );

    CREATE INDEX IF NOT EXISTS idx_agency_network_unlocks_agent
      ON agency_network_unlocks(agent_user_id, created_at DESC);
  `);

  schemaReady = true;
}

async function assertApprovedAgent(client, userId, lock = false) {
  const result = await client.query(
    `SELECT id, account_type, agency_status, is_active
     FROM users
     WHERE id=$1
     LIMIT 1 ${lock ? "FOR SHARE" : ""}`,
    [userId]
  );

  const user = result.rows[0];
  if (!user || !user.is_active || user.account_type !== "agent" || user.agency_status !== "approved") {
    const error = new Error("این بخش فقط برای مشاور تأییدشده فضاجو فعال است.");
    error.status = 403;
    throw error;
  }
}

async function ensureCreditRow(client, userId) {
  await client.query(
    `INSERT INTO agency_network_credits (user_id)
     VALUES ($1)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId]
  );
}

async function readNetworkQuota(client, userId) {
    const quota = await client.query(
      `SELECT free_remaining, paid_remaining
       FROM agency_network_credits
       WHERE user_id=$1`,
      [userId]
    );

    const unlocked = await client.query(
      `SELECT request_space_id, offer_space_id, created_at
       FROM agency_network_unlocks
       WHERE agent_user_id=$1
       ORDER BY created_at DESC`,
      [userId]
    );

    // Merely opening the dashboard must not issue credit or create a row.
    const row = quota.rows[0] ?? { free_remaining: 10, paid_remaining: 0 };
    return {
      matchingVersion: "ME04",
      contactGuard: "ME05",
      freeRemaining: Number(row.free_remaining || 0),
      paidRemaining: Number(row.paid_remaining || 0),
      totalRemaining: Number(row.free_remaining || 0) + Number(row.paid_remaining || 0),
      unlocked: unlocked.rows.map((item) => ({
        requestSpaceId: item.request_space_id,
        offerSpaceId: item.offer_space_id,
        createdAt: item.created_at,
      })),
    };
}

async function getNetworkQuota(userId) {
  await ensureNetworkOpportunitySchema();
  const client = await pool.connect();

  try {
    await assertApprovedAgent(client, userId);
    await ensureCreditRow(client, userId);

    return await readNetworkQuota(client, userId);
  } finally {
    client.release();
  }
}

async function unlockNetworkOpportunity(userId, requestSpaceId, offerSpaceId, seen) {
  await ensureNetworkOpportunitySchema();
  const client = await pool.connect();

  try {
    await client.query("BEGIN");
    await client.query("SET TRANSACTION ISOLATION LEVEL READ COMMITTED");
    const locked = await lockParticipants(client, userId, requestSpaceId, offerSpaceId);
    await assertApprovedAgent(client, userId, true);
    await ensureCreditRow(client, userId);

    const spaces = await client.query(
      `SELECT s.id, s.listing_type, s.status, s.owner_id, s.agency_network_consent,
              s.category, s.city, s.area, s.price, s.price_type, s.description,
              s.space_attributes, s.residential_details, s.villa_details,
              s.garden_details, s.shop_details, s.legal_hold, ${rowVersionSQL},
              u.is_active AS owner_active,
              (u.is_active AND u.account_type = 'agent' AND u.agency_status = 'approved') AS owner_is_approved_agent
       FROM spaces s JOIN users u ON u.id=s.owner_id
       WHERE s.id = ANY($1::uuid[])
       ORDER BY s.id FOR SHARE OF s, u`,
      [[requestSpaceId, offerSpaceId]]
    );

    const requestSpace = spaces.rows.find((row) => row.id === requestSpaceId);
    const offerSpace = spaces.rows.find((row) => row.id === offerSpaceId);

    if (
      !requestSpace || !offerSpace ||
      requestSpace.listing_type !== "wanted" ||
      offerSpace.listing_type === "wanted" ||
      requestSpace.status !== "active" ||
      offerSpace.status !== "active"
    ) {
      const error = new Error("این فرصت شبکه دیگر فعال یا معتبر نیست.");
      error.status = 400;
      throw error;
    }

    if (!requestSpace.agency_network_consent || !offerSpace.agency_network_consent) {
      const error = new Error("صاحب آگهی یا متقاضی اجازه معرفی این فرصت به شبکه مشاوران را نداده است.");
      error.status = 403;
      throw error;
    }

    if (requestSpace.owner_id === userId || offerSpace.owner_id === userId) {
      const error = new Error("فرصت شبکه باید بین فایل‌ها و متقاضیان دیگر کاربران باشد.");
      error.status = 400;
      throw error;
    }

    if (requestSpace.owner_is_approved_agent || offerSpace.owner_is_approved_agent) {
      const error = new Error("این تطبیق متعلق به یک مشاور تأییدشده است و فرصت اختصاصی همان مشاور محسوب می‌شود.");
      error.status = 403;
      throw error;
    }

    const existing = await client.query(
      `SELECT credit_source
       FROM agency_network_unlocks
       WHERE agent_user_id=$1 AND request_space_id=$2 AND offer_space_id=$3
       LIMIT 1`,
      [userId, requestSpaceId, offerSpaceId]
    );

    if (existing.rowCount) {
      await client.query("COMMIT");
      return { alreadyUnlocked: true, creditSource: existing.rows[0].credit_source };
    }

    // Already paid pairs above stay idempotent. Both listings are locked
    // until commit, so neither can change between this check and the debit.
    await assertEligibleNetworkPair(requestSpace, offerSpace, userId);
    assertSeenPair(userId, requestSpace, offerSpace, seen);

    await client.query(
      `INSERT INTO agency_network_opportunities
        (request_space_id, offer_space_id, unlock_count)
       VALUES ($1,$2,0)
       ON CONFLICT (request_space_id, offer_space_id) DO NOTHING`,
      [requestSpaceId, offerSpaceId]
    );

    const opportunity = await client.query(
      `SELECT unlock_count
       FROM agency_network_opportunities
       WHERE request_space_id=$1 AND offer_space_id=$2
       FOR UPDATE`,
      [requestSpaceId, offerSpaceId]
    );

    // Serialize duplicate requests for this pair, including requests from the same agent.
    const repeated = await client.query(
      `SELECT credit_source FROM agency_network_unlocks
       WHERE agent_user_id=$1 AND request_space_id=$2 AND offer_space_id=$3 LIMIT 1`,
      [userId, requestSpaceId, offerSpaceId]
    );
    if (repeated.rowCount) {
      await client.query("COMMIT");
      return { alreadyUnlocked: true, creditSource: repeated.rows[0].credit_source };
    }

    if (Number(opportunity.rows[0]?.unlock_count || 0) >= 3) {
      const error = new Error("ظرفیت این فرصت تکمیل شده است.");
      error.status = 409;
      throw error;
    }

    const quota = await client.query(
      `SELECT free_remaining, paid_remaining
       FROM agency_network_credits
       WHERE user_id=$1
       FOR UPDATE`,
      [userId]
    );

    const credit = quota.rows[0];
    let source = null;

    if (Number(credit.free_remaining || 0) > 0) source = "free";
    else if (Number(credit.paid_remaining || 0) > 0) source = "paid";

    if (!source) {
      const error = new Error("سهمیه فرصت‌های شبکه شما تمام شده است.");
      error.status = 402;
      throw error;
    }

    // Successful retries above return a receipt only. Only a new debit needs
    // the prospective two-sided contact check. Failure rolls back the entire pair.
    const starts = await assertNetworkContact(client, locked, userId, requestSpace, offerSpace);
    if (!await canContactBothOwners(userId, starts)) {
      throw Object.assign(new Error("محدودیت موقت گفتگو برقرار است. سهمیه‌ای کسر نشد. یک دقیقه دیگر تلاش کنید."), {
        status: 409, code: "NETWORK_CONTACT_UNAVAILABLE"
      });
    }

    await client.query(
      source === "free"
        ? `UPDATE agency_network_credits
           SET free_remaining=free_remaining-1, updated_at=NOW()
           WHERE user_id=$1`
        : `UPDATE agency_network_credits
           SET paid_remaining=paid_remaining-1, updated_at=NOW()
           WHERE user_id=$1`,
      [userId]
    );

    await client.query(
      `INSERT INTO agency_network_unlocks
        (id, agent_user_id, request_space_id, offer_space_id, credit_source)
       VALUES ($1,$2,$3,$4,$5)`,
      [randomUUID(), userId, requestSpaceId, offerSpaceId, source]
    );

    await client.query(
      `UPDATE agency_network_opportunities
       SET unlock_count=unlock_count+1, updated_at=NOW()
       WHERE request_space_id=$1 AND offer_space_id=$2`,
      [requestSpaceId, offerSpaceId]
    );

    await client.query("COMMIT");
    return { alreadyUnlocked: false, creditSource: source };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}


async function getApprovedAgentNetworkCredits() {
  await ensureNetworkOpportunitySchema();

  const result = await pool.query(`
    SELECT
      u.id AS user_id,
      (SELECT json_agg(g) FROM (SELECT request_id,actor,reason,amount,before_balance,after_balance,created_at
        FROM credit_grants_e2e05 WHERE agent=u.id ORDER BY created_at DESC LIMIT 10) g) AS grants,
      COALESCE(c.free_remaining, 10) AS free_remaining,
      COALESCE(c.paid_remaining, 0) AS paid_remaining,
      COALESCE(x.unlock_count, 0) AS unlock_count,
      COALESCE(x.paid_count, 0) AS paid_count,
      COALESCE(x.live_count, 0) AS live_count
    FROM users u
    LEFT JOIN agency_network_credits c ON c.user_id = u.id
    LEFT JOIN (
      SELECT h.agent_user_id, COUNT(*)::int AS unlock_count,
        (COUNT(*) FILTER (WHERE h.credit_source='paid'))::int AS paid_count,
        COUNT(l.id)::int AS live_count
      FROM network_receipts_e2e04 h
      LEFT JOIN agency_network_unlocks l ON l.id=h.id
      GROUP BY h.agent_user_id
    ) x ON x.agent_user_id = u.id
    WHERE u.account_type='agent'
      AND u.agency_status='approved'
      AND u.is_active=TRUE
    ORDER BY u.created_at DESC
  `);

  return result.rows.map((row) => ({
    userId: row.user_id,
    freeRemaining: Number(row.free_remaining || 0),
    paidRemaining: Number(row.paid_remaining || 0),
    totalRemaining: Number(row.free_remaining || 0) + Number(row.paid_remaining || 0),
    unlockCount: Number(row.unlock_count || 0),
    paidUnlockCount: Number(row.paid_count || 0),
    linkedUnlockCount: Number(row.live_count || 0),
    grants:row.grants||[],
  }));
}

async function grantPaidNetworkCredits(userId, amount, actor, reason, requestId) {
  await ensureNetworkOpportunitySchema();

  const {fail}=require("./enforcementE2E05.cjs");
  if(!actor||typeof requestId!=="string"||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId)||
     typeof reason!=="string"||reason.trim().length<3||reason.trim().length>500)
    fail(400,"شناسه و علت شارژ لازم است.");
  reason=reason.trim();
  const parsedAmount = typeof amount==="number"?amount:NaN;
  if (!Number.isInteger(parsedAmount) || parsedAmount < 1 || parsedAmount > 10000) {
    const error = new Error("تعداد سهمیه باید عددی بین ۱ تا ۱۰۰۰۰ باشد.");
    error.status = 400;
    throw error;
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended(lower($1),505))",[requestId]);
    const old=(await client.query("SELECT * FROM credit_grants_e2e05 WHERE request_id=$1",[requestId])).rows[0];
    if(old && (old.agent!==userId||old.actor!==actor||old.amount!==parsedAmount||old.reason!==reason))
      fail(409,"شناسه شارژ تکراری با اطلاعات متفاوت است.");
    await assertApprovedAgent(client, userId, true);
    await ensureCreditRow(client, userId);

    const result = old?await client.query("SELECT free_remaining,paid_remaining FROM agency_network_credits WHERE user_id=$1",[userId]):await client.query(
      `UPDATE agency_network_credits
       SET paid_remaining=paid_remaining+$2, updated_at=NOW()
       WHERE user_id=$1
       RETURNING free_remaining, paid_remaining`,
      [userId, parsedAmount]
    );

    const row = result.rows[0];
    if(!old)await client.query(`INSERT INTO credit_grants_e2e05(request_id,actor,agent,reason,amount,before_balance,after_balance)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,[requestId,actor,userId,reason,parsedAmount,Number(row.paid_remaining)-parsedAmount,row.paid_remaining]);
    const grants=(await client.query("SELECT * FROM credit_grants_e2e05 WHERE agent=$1 ORDER BY created_at DESC,request_id LIMIT 10",[userId])).rows;
    await client.query("COMMIT");
    return {
      grants,replayed:Boolean(old),
      freeRemaining: Number(row.free_remaining || 0),
      paidRemaining: Number(row.paid_remaining || 0),
      totalRemaining: Number(row.free_remaining || 0) + Number(row.paid_remaining || 0),
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  assertApprovedAgent, readNetworkQuota,
  ensureNetworkOpportunitySchema,
  getNetworkQuota,
  unlockNetworkOpportunity,
  getApprovedAgentNetworkCredits,
  grantPaidNetworkCredits,
};
