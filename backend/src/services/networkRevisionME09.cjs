'use strict';

const {createHash} = require('node:crypto');

// The read and the locked write query must observe the same listing version.
// xmin also catches status/consent writes that do not bump updated_at. Never
// return transaction IDs, or depend on the clock resolution of JS Dates.
const rowVersionSQL = `s.xmin::text || '/' || extract(epoch FROM s.updated_at)::text AS "rowVersion"`;

function listingRevision(actorId, row) {
  if (!actorId || !row?.id || typeof row.rowVersion !== 'string' || !row.rowVersion) {
    throw new Error('Missing listing version');
  }
  return createHash('sha256')
    .update(JSON.stringify(['ME09', actorId, row.id, row.rowVersion]))
    .digest('base64url');
}

// This precondition only detects stale views. Permissions, compatibility,
// contactability, capacity and credit checks remain authoritative in SQL.
function assertSeenPair(actorId, request, offer, seen) {
  if (seen?.requestRevision !== listingRevision(actorId, request) ||
      seen?.offerRevision !== listingRevision(actorId, offer)) {
    throw Object.assign(new Error(
      'اطلاعات این فرصت تغییر کرده یا نسخهٔ قبلی قابل تأیید نیست. سهمیه‌ای کسر نشد. شرایط تازه را بررسی کنید و در صورت تمایل دوباره «دریافت فرصت» را بزنید.'
    ), {status: 409, code: 'NETWORK_PAIR_CHANGED'});
  }
}

module.exports = {rowVersionSQL, listingRevision, assertSeenPair};
