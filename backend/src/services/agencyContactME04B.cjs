'use strict';
// ME04B1: server-side admission for NEW work conversations; no credit writes.
const { authorizeAccepted, hasAcceptedLink } = require('./agencyCollaborationME04B2.cjs');
const denied = (message) => Object.assign(new Error(message), { status: 403, code: 'AGENCY_CONTACT_DENIED' });
const fields = `s.id,s.owner_id,s.listing_type,s.status,s.category,s.city,s.area,s.price,s.price_type,s.description,s.space_attributes,s.residential_details,s.villa_details,s.garden_details,s.shop_details,s.legal_hold,s.agency_network_consent,u.is_active AS owner_active,(u.account_type='agent' AND u.agency_status='approved') AS owner_is_approved_agent`;
async function withAgencyContactTransaction(pool, callback) {
  const client=await pool.connect();
  try { await client.query('BEGIN'); const result=await callback(client.query.bind(client)); await client.query('COMMIT'); return result; }
  catch(error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
  finally { client.release(); }
}
async function authorizeAgencyContact({ user, spaceId, query, expectedOwnerId, chatId }) {
  if (user?.account_type !== 'agent' || user.agency_status !== 'approved' || user.is_active !== true) throw denied('فقط مشاور تأییدشده و فعال می‌تواند گفتگوی کاری را آغاز کند.');
  const fresh=(await query(`SELECT id,account_type,agency_status,is_active FROM users WHERE id=$1 FOR SHARE`,[user.id])).rows[0];
  if (fresh?.account_type!=='agent'||fresh.agency_status!=='approved'||fresh.is_active!==true) throw denied('تأیید یا فعالیت حساب مشاور معتبر نیست.');
  if (!spaceId) throw denied('آگهی برای شروع گفتگو در دسترس نیست.');
  const target = (await query(`SELECT ${fields} FROM spaces s JOIN users u ON u.id=s.owner_id WHERE s.id=$1 FOR SHARE OF s,u`, [spaceId])).rows[0];
  if (!target || target.owner_id===user.id || (expectedOwnerId && target.owner_id!==expectedOwnerId) || target.owner_active!==true || target.status!=='active' || target.legal_hold!==false || !['wanted','offer'].includes(target.listing_type)) throw denied('این آگهی برای شروع گفتگوی کاری در دسترس نیست.');
  if (target.owner_is_approved_agent===true) {
    if (await authorizeAccepted({query,user,target,chatId})) return 'accepted-collaboration';
    throw denied('برای ارتباط کاری با همکار، ابتدا از بخش همکاری با مشاوران پیشنهاد ثبت کنید و منتظر پذیرش بمانید.');
  }
  if (target.owner_is_approved_agent!==false) throw denied('وضعیت صاحب آگهی معتبر نیست.');
  if (chatId && await hasAcceptedLink(query,chatId)) throw denied('تأیید مشاور مقابل برای شروع همکاری معتبر نیست.');
  if (target.agency_network_consent!==true) throw denied('صاحب آگهی اجازه ارتباط کاری مشاوران را نداده است.');
  const {evaluateRankedPair,evaluateRankedNetworkPair}=await import('../../../shared/match-v2/ranking-me02.mjs');
  const side=target.listing_type==='wanted'?'offer':'wanted';
  const own=(await query(`SELECT ${fields} FROM spaces s JOIN users u ON u.id=s.owner_id WHERE s.owner_id=$1 AND s.category=$2 AND s.listing_type=$3 AND s.status='active' AND s.legal_hold=FALSE AND u.is_active=TRUE ORDER BY s.id FOR SHARE OF s,u`,[user.id,target.category,side])).rows;
  const pair=other=>target.listing_type==='wanted'?[target,other]:[other,target];
  if (own.some(other=>other.owner_id===user.id && other.owner_active===true && evaluateRankedPair(...pair(other)).eligible===true)) return 'own-match';
  const { rows: [schema] } = await query("SELECT to_regclass('agency_network_unlocks') IS NOT NULL AS ready");
  if (!schema.ready) throw denied('برای آغاز گفتگوی کاری، فایل سازگار خودتان یا فرصت معتبر دریافت‌شده از شبکه لازم است.');
  const counterparts=(await query(`SELECT ${fields} FROM agency_network_unlocks n JOIN spaces s ON s.id=CASE WHEN $3='wanted' THEN n.offer_space_id ELSE n.request_space_id END JOIN users u ON u.id=s.owner_id WHERE n.agent_user_id=$1 AND (CASE WHEN $3='wanted' THEN n.request_space_id ELSE n.offer_space_id END)=$2 ORDER BY s.id FOR SHARE OF s,u,n`,[user.id,target.id,target.listing_type])).rows;
  if(counterparts.some(other=>other.owner_active===true && evaluateRankedNetworkPair(...pair(other),{id:user.id,approved:true,active:true}).eligible===true)) return 'unlocked-network';
  throw denied('برای آغاز گفتگوی کاری، فایل سازگار خودتان یا فرصت معتبر دریافت‌شده از شبکه لازم است.');
}
module.exports={authorizeAgencyContact,withAgencyContactTransaction};
