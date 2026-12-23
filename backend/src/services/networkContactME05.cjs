'use strict';

// One shared rejection. The agent must not learn which person or rule stopped contact.
function unavailable() {
  return Object.assign(new Error('در حال حاضر امکان گفتگوی کاری با هر دو طرف تأیید نشد. سهمیه‌ای کسر نشد.'), {
    status: 409, code: 'NETWORK_CONTACT_UNAVAILABLE'
  });
}

// Take all three user locks in a stable order before taking any other row locks.
// PostgreSQL checks FKs on new blocks, moderation blocks and chats with KEY SHARE
// on these users. FOR UPDATE conflicts with those checks, including when there is
// no block row yet. Read the policy in a later READ COMMITTED statement so that
// a concurrent block which committed while we waited is visible.
async function lockParticipants(client, agent, requestId, offerId) {
  const { rows } = await client.query(
    `SELECT id FROM users
     WHERE id=$1 OR id IN (SELECT owner_id FROM spaces WHERE id=ANY($2::uuid[]))
     ORDER BY id FOR UPDATE`, [agent, [requestId, offerId]]);
  return new Set(rows.map(r => r.id));
}

// Mirror admitNewContact(reuseHistory:true,requestedType:'agency').
// A personal thread is reusable only for a wanted listing with actual history.
// A restricted unrelated private conversation is not a work conversation.
function workThread(rows, space) {
  const same = rows.filter(c => c.space_id === space.id);
  const agency = same.find(c => c.chat_type === 'agency');
  if (agency?.has_messages || space.listing_type !== 'wanted') return agency;
  return same.find(c => c.chat_type === 'personal' && c.has_messages) || agency;
}

function threadPermitted(thread, space) {
  return !thread || (thread.owner_id === space.owner_id &&
    thread.legal_mode === 'active' && thread.moderation_mode === 'active');
}

async function assertNetworkContact(client, locked, agent, request, offer) {
  const owners = [request.owner_id, offer.owner_id];
  if (locked.size !== 3 || !locked.has(agent) || owners.some(id => !locked.has(id))) throw unavailable();
  const settings = await client.query(
    'SELECT global_chat_mode FROM legal_system_settings WHERE id=1 FOR SHARE');
  if (settings.rows[0]?.global_chat_mode !== 'active') throw unavailable();

  const safety = await client.query(
    `SELECT NOT EXISTS (
       SELECT 1 FROM user_blocks
       WHERE (blocker_id=$1 AND blocked_id=ANY($2::uuid[]))
          OR (blocked_id=$1 AND blocker_id=ANY($2::uuid[]))
     ) AND NOT EXISTS (
       SELECT 1 FROM moderation_pair_blocks
       WHERE (user_a=$1 AND user_b=ANY($2::uuid[]))
          OR (user_b=$1 AND user_a=ANY($2::uuid[]))
     ) AS contact_clear`, [agent, owners]);
  if (safety.rows[0]?.contact_clear !== true) throw unavailable();

  const { rows } = await client.query(
    `SELECT c.space_id,c.owner_id,c.chat_type,c.legal_mode,c.moderation_mode,c.intro_pending,
            EXISTS(SELECT 1 FROM messages m WHERE m.chat_id=c.id) AS has_messages
       FROM chats c WHERE c.requester_id=$1
        AND ((c.space_id=$2 AND c.chat_type IN ('agency','personal'))
          OR (c.space_id=$3 AND c.chat_type='agency'))
      ORDER BY c.id FOR SHARE OF c`, [agent, request.id, offer.id]);
  let newStarts = 0;
  for (const space of [request, offer]) {
    const thread = workThread(rows, space);
    if (!thread?.has_messages) newStarts++;
    if (!threadPermitted(thread, space) || (thread && thread.intro_pending !== false)) throw unavailable();
  }
  return newStarts;
}

module.exports = { workThread, threadPermitted, lockParticipants, assertNetworkContact };
