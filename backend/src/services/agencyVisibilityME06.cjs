'use strict';
const { pool } = require('../db/pool');
const { ensureNetworkOpportunitySchema, assertApprovedAgent, readNetworkQuota } = require('./networkOpportunity.service');
const { workThread, threadPermitted } = require('./networkContactME05.cjs');
const { canContactBothOwners } = require('../middleware/chatRateLimit.middleware');

// The dashboard is a snapshot, never an authorization. All writes still use
// their own current admission, locks, consent, quota and capacity checks.
const { createHash } = require('node:crypto');
const { rowVersionSQL, listingRevision } = require('./networkRevisionME09.cjs');
const details = `
  s.title,s.custom_category AS "customCategory",s.category_label AS "categoryLabel",
  s.city,s.status,s.area,s.price,s.price_type AS "priceType",s.description,
  s.space_attributes AS "spaceAttributes",s.residential_details AS "residentialDetails",
  s.shop_details AS "shopDetails",s.villa_details AS "villaDetails",s.garden_details AS "gardenDetails",
`;
// The revision query deliberately uses the same visibility predicate. xmin
// changes on edits, even when a title or a price is edited in place.
const listings = revisionOnly => `SELECT s.id,s.owner_id AS "ownerId",s.listing_type AS "listingType",
  ${revisionOnly ? '' : details}
  s.category,${rowVersionSQL},s.agency_network_consent AS "agencyNetworkConsent",
  (u.account_type='agent' AND u.agency_status='approved') AS "ownerIsApprovedAgent"
 FROM spaces s JOIN users u ON u.id=s.owner_id AND u.is_active IS TRUE
 WHERE s.status='active' AND s.legal_hold IS FALSE AND s.listing_type IN ('wanted','offer')
 AND (s.owner_id=$1 OR (
    s.agency_network_consent IS TRUE
    AND EXISTS (SELECT 1 FROM legal_system_settings WHERE id=1 AND global_chat_mode='active')
    AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
      (b.blocker_id=$1 AND b.blocked_id=s.owner_id) OR (b.blocked_id=$1 AND b.blocker_id=s.owner_id))
    AND NOT EXISTS (SELECT 1 FROM moderation_pair_blocks b WHERE
      (b.user_a=$1 AND b.user_b=s.owner_id) OR (b.user_b=$1 AND b.user_a=s.owner_id))
 )) ORDER BY s.id`;

function eligibleRows(rows, threads, actorId) {
  const index = new Map();
  for (const chat of threads) {
    if (!index.has(chat.space_id)) index.set(chat.space_id, []);
    index.get(chat.space_id).push(chat);
  }
  const visible = [];
  const ownConsent = new Set(rows.filter(r => r.ownerId === actorId && r.agencyNetworkConsent === true)
    .map(r => r.category + ':' + r.listingType));
  for (const row of rows) {
    if (row.ownerId === actorId) { visible.push(row); continue; }
    if (row.agencyNetworkConsent !== true || typeof row.ownerIsApprovedAgent !== 'boolean') continue;
    if (row.ownerIsApprovedAgent) {
      const opposite = row.listingType === 'wanted' ? 'offer' : 'wanted';
      if (ownConsent.has(row.category + ':' + opposite)) visible.push(row);
      continue;
    }
    const space = { id: row.id, listing_type: row.listingType, owner_id: row.ownerId };
    const thread = workThread(index.get(row.id) || [], space);
    if (!threadPermitted(thread, space)) continue;
    // Keep an already received opportunity accessible while awaiting a reply.
    visible.push({...row, networkPending: Boolean(thread && thread.intro_pending !== false),
      networkNeedsStart: !thread?.has_messages});
  }
  return visible;
}

async function readAgencyFeed(actorId, revisionOnly=false) {
  // Same one-time schema initialization as the existing unlock route.
  await require('../controllers/chats.controller').ensureChatSchema();
  await require('./trustSafety.service').ensureTrustSafetySchema();
  await ensureNetworkOpportunitySchema();
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await assertApprovedAgent(client, actorId);
    const rows = (await client.query(listings(revisionOnly), [actorId])).rows;
    const threads = (await client.query(`SELECT c.space_id,c.owner_id,c.chat_type,c.legal_mode,
        c.moderation_mode,c.intro_pending,EXISTS(SELECT 1 FROM messages m WHERE m.chat_id=c.id) AS has_messages
      FROM chats c WHERE c.requester_id=$1 AND c.space_id IS NOT NULL
      AND c.chat_type IN ('agency','personal')`, [actorId])).rows;
    const spaces = eligibleRows(rows, threads, actorId);
    const ids = spaces.filter(x => x.ownerId !== actorId && x.ownerIsApprovedAgent === false).map(x=>x.id);
    const full = ids.length < 2 ? [] : (await client.query(`
      SELECT o.request_space_id || ':' || o.offer_space_id AS key
      FROM agency_network_opportunities o WHERE o.unlock_count >= 3
        AND o.request_space_id=ANY($1::uuid[]) AND o.offer_space_id=ANY($1::uuid[])
        AND NOT EXISTS (SELECT 1 FROM agency_network_unlocks u WHERE u.agent_user_id=$2
          AND u.request_space_id=o.request_space_id AND u.offer_space_id=o.offer_space_id)`,
        [ids, actorId])).rows.map(r=>r.key);
    const quota = await readNetworkQuota(client, actorId);
    await client.query('COMMIT');
    const allowedStarts = await Promise.all([0,1,2].map(n => canContactBothOwners(actorId,n)));
    const visible = new Set(ids);
    quota.unlocked = quota.unlocked.filter(u => visible.has(u.requestSpaceId) && visible.has(u.offerSpaceId));
    // A fingerprint of this actor's visible rows, current chat capability,
    // capacity and receipts. No server cache or reusable authorization token.
    const hash = createHash('sha256');
    hash.update(JSON.stringify([actorId,allowedStarts,quota,full.sort()]));
    for (const row of spaces) {
      hash.update(JSON.stringify([row.id,row.rowVersion,row.ownerId,row.ownerIsApprovedAgent,
        row.agencyNetworkConsent,row.networkPending,row.networkNeedsStart]));
      if (!revisionOnly && visible.has(row.id)) row.matchRevision = listingRevision(actorId, row);
      row.rowVersion = undefined;
    }
    const meta = {version:'ME06',actorId,revision:hash.digest('hex')};
    return revisionOnly ? meta : {...meta,spaces,full,allowedStarts,quota};
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally { client.release(); }
}
module.exports = { readAgencyFeed };
