'use strict';

const { resolveCollaborationContact } = require('./agencyCollaborationME04B2.cjs');
const { authorizeAgencyContact } = require('./agencyContactME04B.cjs');

const isSpaceId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

function isWorkContact(user, listingType, requestedType, ownerIsApprovedAgent = false) {
  return requestedType === 'agency' || (user?.account_type === 'agent' && (listingType === 'wanted' || ownerIsApprovedAgent === true));
}

function reject(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

async function admitNewContact({ requesterId, spaceId, expectedOwnerId, requestedType, reuseHistory = false, query, chatId, preview = false }) {
  const { rows: [user] } = await query(
    'SELECT id, account_type, agency_status, is_active FROM users WHERE id=$1 FOR SHARE',
    [requesterId],
  );
  if (user?.is_active !== true) {
    reject(403, 'CONTACT_DENIED', 'حساب درخواست‌کننده برای شروع گفتگو فعال نیست.');
  }
  if (!spaceId) reject(404, 'CONTACT_NOT_FOUND', 'آگهی برای شروع گفتگو در دسترس نیست.');

  const { rows: [space] } = await query(
    `SELECT s.id, s.owner_id, s.listing_type, s.status, s.legal_hold, u.is_active AS owner_active,
       (u.account_type='agent' AND u.agency_status='approved') AS owner_is_approved_agent
     FROM spaces s JOIN users u ON u.id=s.owner_id WHERE s.id=$1 FOR SHARE OF s,u`,
    [spaceId],
  );
  if (!space || space.status === 'inactive' || (expectedOwnerId && space.owner_id !== expectedOwnerId)) {
    reject(404, 'CONTACT_NOT_FOUND', 'آگهی برای شروع گفتگو در دسترس نیست.');
  }
  if (space.owner_id === requesterId) {
    reject(400, 'CONTACT_SELF', 'نمی‌توانید با آگهی خودتان گفتگو ایجاد کنید.');
  }

  // Peer agents must never fall through to personal chat creation, even when
  // the client explicitly requests personal or opens the offer-side listing.
  if (user.account_type === 'agent' && space.owner_is_approved_agent === true) {
    if (user.agency_status !== 'approved' || space.status !== 'active' || space.legal_hold !== false || space.owner_active !== true) {
      reject(403, 'CONTACT_DENIED', 'امکان شروع همکاری با این مشاور وجود ندارد.');
    }
    const collaboration = await resolveCollaborationContact({query,user,target:space,chatId});
    if (collaboration.state === 'accepted') return {chatType:'agency',existingChatId:collaboration.chatId,canonicalSpaceId:collaboration.spaceId,collaboration:collaboration.state};
    if (preview) return {chatType:'agency',allowed:false,collaboration:collaboration.state};
    reject(403, 'CONTACT_COLLABORATION_REQUIRED', 'برای گفتگو با همکار، پیشنهاد همکاری را از بخش همکاری با مشاوران بررسی کنید.');
  }
  const work = isWorkContact(user, space.listing_type, requestedType);
  const chatType = work ? 'agency' : 'personal';
  if (reuseHistory && space.owner_active && !space.legal_hold) {
    const allowLegacyPersonal = work && user.account_type === 'agent' && space.listing_type === 'wanted';
    const { rows: [existing] } = await query(
      `SELECT c.id FROM chats c
       WHERE c.space_id=$1 AND c.requester_id=$2 AND c.owner_id=$3
         AND (c.chat_type=$4 OR ($5 AND c.chat_type='personal'))
         AND EXISTS (SELECT 1 FROM messages m WHERE m.chat_id=c.id)
       ORDER BY (c.chat_type=$4) DESC LIMIT 1`,
      [space.id, requesterId, space.owner_id, chatType, allowLegacyPersonal],
    );
    if (existing) return { chatType, existingChatId: existing.id };
  }
  if (work) {
    await authorizeAgencyContact({ user, spaceId, expectedOwnerId: space.owner_id, query, chatId });
  } else if (space.status !== 'active' || space.legal_hold !== false || space.owner_active !== true) {
    reject(403, 'CONTACT_DENIED', 'امکان شروع ارتباط با صاحب این آگهی وجود ندارد.');
  }

  return { chatType };
}

module.exports = { admitNewContact, isSpaceId, isWorkContact };
