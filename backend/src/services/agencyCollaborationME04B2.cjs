'use strict';
const { randomUUID } = require('node:crypto');
const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const id = value => typeof value === 'string' && UUID.test(value);
const error = (status, message, code='COLLABORATION_DENIED') => Object.assign(new Error(message), {status, code});
const denied = () => error(403,'این زوج فایل و متقاضی برای همکاری معتبر نیست.');
const readyFields = `s.id,s.owner_id,s.listing_type,s.status,s.category,s.city,s.area,s.price,s.price_type,s.description,s.space_attributes,s.residential_details,s.villa_details,s.garden_details,s.shop_details,s.legal_hold,s.agency_network_consent,s.title,u.is_active AS owner_active,(u.account_type='agent' AND u.agency_status='approved') AS owner_is_approved_agent`;
const approved = u => u?.account_type === 'agent' && u.agency_status === 'approved' && u.is_active === true;
async function assertActor(query, actorId) {
  const {rows:[actor]} = await query('SELECT id,account_type,agency_status,is_active FROM users WHERE id=$1 FOR SHARE',[actorId]);
  if (!approved(actor)) throw error(403,'فقط مشاور فعال و تأییدشده می‌تواند همکاری کند.');
}
async function validatePair(request, offer, actorId) {
  const allowed = s => s?.status === 'active' && s.legal_hold === false && s.owner_active === true && s.owner_is_approved_agent === true && s.agency_network_consent === true;
  if (!allowed(request) || !allowed(offer) || request.listing_type !== 'wanted' || offer.listing_type !== 'offer' || request.id === offer.id || request.owner_id === offer.owner_id || ![request.owner_id,offer.owner_id].includes(actorId)) throw denied();
  const {evaluateRankedPair} = await import('../../../shared/match-v2/ranking-me02.mjs');
  const verdict = evaluateRankedPair(request,offer);
  if (verdict.eligible !== true || verdict.status !== 'compatible') throw error(409,'شرایط فایل و متقاضی دیگر تطبیق قطعی ندارد.','COLLABORATION_STALE');
  return verdict;
}
async function readPair(query, requestId, offerId, actorId) {
  if (!id(requestId) || !id(offerId) || requestId.toLowerCase() === offerId.toLowerCase()) throw error(400,'شناسه فایل و متقاضی معتبر نیست.');
  const {rows} = await query(`SELECT ${readyFields} FROM spaces s JOIN users u ON u.id=s.owner_id WHERE s.id=ANY($1::uuid[]) ORDER BY s.id FOR SHARE OF s,u`,[[requestId,offerId]]);
  const request = rows.find(s=>s.id.toLowerCase()===requestId.toLowerCase());
  const offer = rows.find(s=>s.id.toLowerCase()===offerId.toLowerCase());
  await validatePair(request,offer,actorId);
  return {request,offer};
}
async function checkPairSafety(query, request, offer, getBlockStatus) {
  const block = await getBlockStatus(request.owner_id,offer.owner_id,query);
  if (block.blocked) throw error(403,'ارتباط بین این دو حساب محدود شده است.');
  const {rows:[settings]} = await query('SELECT global_chat_mode FROM legal_system_settings WHERE id=1 FOR SHARE');
  if (settings?.global_chat_mode !== 'active') throw error(423,'ارتباط کاری موقتاً محدود است.');
}
function view(row, actorId) {
  const incoming = row.proposer_id !== actorId;
  const status = row.status === 'pending' && row.expired === true ? 'expired' : row.status;
  const available = status !== 'ended' && row.available === true;
  return {
    id:row.id, requestId:row.request_space_id, offerId:row.offer_space_id, incoming, status,
    chatId:status==='accepted' ? row.chat_id : null, createdAt:row.created_at,
    decidedAt:row.decided_at, endedAt:row.ended_at, available,
    requestTitle:available ? row.request_title : null, offerTitle:available ? row.offer_title : null,
    city:available ? row.city : null, category:available ? row.category : null
  };
}
async function list(query, actorId) {
  await assertActor(query,actorId);
  // Read live and ended decisions in one snapshot, scoped to the same participants.
  // Never use the archive for contact admission or a new message.
  const {rows} = await query(`
    SELECT p.*,r.title AS request_title,o.title AS offer_title,r.city,r.category,
      (p.created_at < now()-interval '14 days') AS expired,
      (r.id IS NOT NULL AND o.id IS NOT NULL) AS available
    FROM (
      SELECT id,request_space_id,offer_space_id,proposer_id,status,chat_id,
        created_at,decided_at,NULL::timestamptz AS ended_at
      FROM agency_collaborations_me04b2 WHERE request_owner_id=$1 OR offer_owner_id=$1
      UNION ALL
      SELECT id,request_space_id,offer_space_id,proposer_id,'ended',NULL::uuid,
        created_at,decided_at,ended_at
      FROM ended_collaborations_e2e04 WHERE request_owner_id=$1 OR offer_owner_id=$1
    ) p
    LEFT JOIN spaces r ON p.ended_at IS NULL AND r.id=p.request_space_id AND r.status='active'
      AND r.agency_network_consent IS TRUE AND r.legal_hold IS FALSE
      AND EXISTS (SELECT 1 FROM users ur WHERE ur.id=r.owner_id AND ur.is_active IS TRUE AND ur.account_type='agent' AND ur.agency_status='approved')
    LEFT JOIN spaces o ON p.ended_at IS NULL AND o.id=p.offer_space_id AND o.status='active'
      AND o.agency_network_consent IS TRUE AND o.legal_hold IS FALSE
      AND EXISTS (SELECT 1 FROM users uo WHERE uo.id=o.owner_id AND uo.is_active IS TRUE AND uo.account_type='agent' AND uo.agency_status='approved')
    ORDER BY p.created_at DESC,p.id DESC`,[actorId]);
  return rows.map(row=>view(row,actorId));
}
async function propose(query,actorId,requestId,offerId,getBlockStatus) {
  await assertActor(query,actorId);
  const {request,offer} = await readPair(query,requestId,offerId,actorId);
  await checkPairSafety(query,request,offer,getBlockStatus);
  const {rows:[inserted]} = await query(`INSERT INTO agency_collaborations_me04b2(id,request_space_id,offer_space_id,request_owner_id,offer_owner_id,proposer_id) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(request_space_id,offer_space_id) DO NOTHING RETURNING id`,[randomUUID(),request.id,offer.id,request.owner_id,offer.owner_id,actorId]);
  if (!inserted) throw error(409,'برای این زوج قبلاً پیشنهاد ثبت شده است. بخش پیشنهادها را بررسی کنید.','COLLABORATION_DUPLICATE');
  return {id:inserted.id};
}
async function decide(query,actorId,proposalId,action,getBlockStatus) {
  if (!id(proposalId) || !['accept','reject','cancel'].includes(action)) throw error(400,'درخواست معتبر نیست.');
  await assertActor(query,actorId);
  const {rows:[p]} = await query(`SELECT *,(created_at < now()-interval '14 days') AS expired FROM agency_collaborations_me04b2 WHERE id=$1 AND (request_owner_id=$2 OR offer_owner_id=$2) FOR UPDATE`,[proposalId,actorId]);
  if (!p) throw error(404,'پیشنهاد پیدا نشد.');
  if ((action==='cancel') !== (p.proposer_id===actorId)) throw error(403,'اجازه انجام این عملیات را ندارید.');
  if (p.status!=='pending' || p.expired) throw error(409,'این پیشنهاد دیگر در انتظار تصمیم نیست.');
  let chatId = null;
  if (action==='accept') {
    const {request,offer} = await readPair(query,p.request_space_id,p.offer_space_id,actorId);
    if (request.owner_id!==p.request_owner_id || offer.owner_id!==p.offer_owner_id) throw denied();
    await checkPairSafety(query,request,offer,getBlockStatus);
    // Reuse the canonical existing agency chat for this wanted listing and offer owner.
    const {rows:[created]} = await query(`INSERT INTO chats(id,space_id,owner_id,requester_id,chat_type) VALUES($1,$2,$3,$4,'agency') ON CONFLICT(space_id,requester_id,chat_type) DO NOTHING RETURNING id`,[randomUUID(),request.id,request.owner_id,offer.owner_id]);
    if (created) chatId=created.id;
    else {
      const {rows:[existing]} = await query(`SELECT id,legal_mode,moderation_mode,legal_hold FROM chats WHERE space_id=$1 AND owner_id=$2 AND requester_id=$3 AND chat_type='agency' FOR SHARE`,[request.id,request.owner_id,offer.owner_id]);
      if (!existing || existing.legal_mode!=='active' || existing.moderation_mode!=='active' || existing.legal_hold!==false) throw error(423,'گفتگوی موجود محدود شده است.');
      chatId=existing.id;
    }
  }
  const status = {accept:'accepted',reject:'rejected',cancel:'cancelled'}[action];
  await query(`UPDATE agency_collaborations_me04b2 SET status=$2,chat_id=$3,decided_at=now() WHERE id=$1`,[p.id,status,chatId]);
  return {id:p.id,status,chatId,requestId:p.request_space_id};
}
// Accepted grants only authorize the canonical wanted-side agency chat; all other
// admission paths remain unchanged. Absence of the migration fails closed.
async function authorizeAccepted({query,user,target,chatId}) {
  if (target.listing_type!=='wanted') return false;
  const {rows:[schema]} = await query("SELECT to_regclass('public.agency_collaborations_me04b2') IS NOT NULL AS ready");
  if (!schema?.ready) return false;
  const {rows} = await query(`SELECT p.offer_space_id FROM agency_collaborations_me04b2 p JOIN chats c ON c.id=p.chat_id AND c.space_id=p.request_space_id AND c.owner_id=p.request_owner_id AND c.requester_id=p.offer_owner_id AND c.chat_type='agency' WHERE p.request_space_id=$1 AND p.request_owner_id=$2 AND p.offer_owner_id=$3 AND p.status='accepted' AND ($4::uuid IS NULL OR c.id=$4) ORDER BY p.id`,[target.id,target.owner_id,user.id,chatId||null]);
  for (const p of rows) {
    try { await readPair(query,target.id,p.offer_space_id,user.id); return true; }
    catch(e) { if (!['COLLABORATION_DENIED','COLLABORATION_STALE'].includes(e.code)) throw e; }
  }
  return false;
}
async function hasAcceptedLink(query, chatId) {
  const {rows:[schema]} = await query("SELECT to_regclass('public.agency_collaborations_me04b2') IS NOT NULL AS ready");
  if (!schema?.ready) return false;
  const {rows} = await query("SELECT 1 FROM agency_collaborations_me04b2 WHERE chat_id=$1 AND status='accepted' LIMIT 1",[chatId]);
  return rows.length>0;
}
// Resolve both listing sides to the existing, canonical collaboration chat.
// A listing may participate in several proposals: never pick an arbitrary chat.
async function resolveCollaborationContact({query,user,target,chatId}) {
  const {rows:[schema]} = await query("SELECT to_regclass('public.agency_collaborations_me04b2') IS NOT NULL AS ready");
  if (!schema?.ready) return {state:'unavailable'};
  const {rows} = await query(`SELECT p.*,(p.created_at < now()-interval '14 days') AS expired,
    c.id AS canonical_chat_id,c.legal_mode,c.moderation_mode,c.legal_hold
    FROM agency_collaborations_me04b2 p LEFT JOIN chats c ON c.id=p.chat_id
      AND c.space_id=p.request_space_id AND c.owner_id=p.request_owner_id
      AND c.requester_id=p.offer_owner_id AND c.chat_type='agency'
    WHERE (p.request_space_id=$1 AND p.request_owner_id=$2 AND p.offer_owner_id=$3)
       OR (p.offer_space_id=$1 AND p.offer_owner_id=$2 AND p.request_owner_id=$3)
    ORDER BY p.created_at DESC,p.id DESC`,[target.id,target.owner_id,user.id]);
  const accepted = new Map();
  for (const p of rows) {
    if(p.status!=='accepted' || !p.canonical_chat_id || (chatId && p.canonical_chat_id!==chatId)) continue;
    if(p.legal_mode!=='active' || p.moderation_mode!=='active' || p.legal_hold!==false) continue;
    try {
      const {request,offer}=await readPair(query,p.request_space_id,p.offer_space_id,user.id);
      if(request.owner_id!==p.request_owner_id || offer.owner_id!==p.offer_owner_id) continue;
      accepted.set(p.canonical_chat_id,{state:'accepted',chatId:p.canonical_chat_id,spaceId:p.request_space_id});
    } catch(e) {if(!['COLLABORATION_DENIED','COLLABORATION_STALE'].includes(e.code)) throw e;}
  }
  if(accepted.size===1 && (chatId || rows.length===1)) return accepted.values().next().value;
  if(accepted.size===1) return {state:'multiple'};
  if(accepted.size>1) return {state:'multiple'};
  if(chatId) return {state:'unavailable'};
  const pending=rows.filter(p=>p.status==='pending'&&!p.expired);
  if(pending.length) {
    const directions=new Set(pending.map(p=>p.proposer_id===user.id?'outgoing':'incoming'));
    return {state:directions.size===1?[...directions][0]:'multiple'};
  }
  if(!rows.length) return {state:'none'};
  const states=new Set(rows.map(p=>p.status==='pending'?'expired':p.status==='accepted'?'unavailable':p.status));
  return {state:states.size===1?[...states][0]:'multiple'};
}
module.exports={list,propose,decide,authorizeAccepted,hasAcceptedLink,validatePair,readPair,view,resolveCollaborationContact};
