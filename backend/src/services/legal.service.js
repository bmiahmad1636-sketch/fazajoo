const dates=require("./legalDatesE2E05.cjs");
const control=require("./enforcementE2E05.cjs");
const crypto = require('crypto');
const { query } = require('../db/pool');
const defaultQuery=query;

let ready;
async function ensureLegalSchema() {
  if (!ready) ready = (async () => {
    await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS legal_mode VARCHAR(20) NOT NULL DEFAULT 'active'`);
    await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE`);
    await query(`ALTER TABLE spaces ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE`);
    await query(`CREATE TABLE IF NOT EXISTS legal_system_settings (id SMALLINT PRIMARY KEY CHECK (id=1), global_chat_mode VARCHAR(20) NOT NULL DEFAULT 'active', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
    await query(`INSERT INTO legal_system_settings (id,global_chat_mode) VALUES (1,'active') ON CONFLICT (id) DO NOTHING`);
    await query(`
      CREATE TABLE IF NOT EXISTS legal_cases (
        id UUID PRIMARY KEY,
        case_number VARCHAR(120) NOT NULL,
        authority VARCHAR(255) NOT NULL,
        order_date DATE,
        subject TEXT NOT NULL,
        scope_text TEXT,
        order_document_ref TEXT,
        status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','archived')),
        created_by UUID NOT NULL REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    await query(`ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS order_notes TEXT`);
     await query(`ALTER TABLE legal_cases DROP CONSTRAINT IF EXISTS legal_cases_status_check`);
    await query(`UPDATE legal_cases SET status='archived' WHERE status='closed'`);
    await query(`ALTER TABLE legal_cases ADD CONSTRAINT legal_cases_status_check CHECK (status IN ('open','archived'))`);
    await query(`ALTER TABLE legal_cases ADD COLUMN IF NOT EXISTS order_date_jalali VARCHAR(10)`);
    await query(`
      CREATE TABLE IF NOT EXISTS legal_actions (
        id UUID PRIMARY KEY,
        case_id UUID NOT NULL REFERENCES legal_cases(id) ON DELETE CASCADE,
        action_type VARCHAR(40) NOT NULL,
        target_type VARCHAR(20) NOT NULL,
        target_id UUID,
        details JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_by UUID NOT NULL REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    await query(`
      CREATE TABLE IF NOT EXISTS legal_audit_log (
        id UUID PRIMARY KEY,
        case_id UUID REFERENCES legal_cases(id) ON DELETE SET NULL,
        admin_id UUID NOT NULL REFERENCES users(id),
        action VARCHAR(80) NOT NULL,
        target_type VARCHAR(30),
        target_id TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_legal_audit_created ON legal_audit_log(created_at DESC)`);
    await query(`ALTER TABLE legal_actions ALTER COLUMN target_id TYPE TEXT USING target_id::text`);
    await query(`CREATE INDEX IF NOT EXISTS idx_legal_actions_case ON legal_actions(case_id, created_at DESC)`);

    await query(`
      CREATE TABLE IF NOT EXISTS video_action_history (
        id UUID PRIMARY KEY,
        space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
        video_url TEXT,
        action_type VARCHAR(40) NOT NULL,
        source VARCHAR(30) NOT NULL,
        source_ref TEXT,
        previous_status VARCHAR(30),
        new_status VARCHAR(30),
        reason_code VARCHAR(120),
        note TEXT,
        actor_id UUID REFERENCES users(id),
        video_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
    await query(`CREATE INDEX IF NOT EXISTS idx_video_action_history_space ON video_action_history(space_id,created_at DESC)`);
  })().catch(e => { ready = null; throw e; });
  return ready;
}

async function audit({adminId, caseId=null, action, targetType=null, targetId=null, metadata={}}, query=defaultQuery) {
  await ensureLegalSchema();
  await query(`INSERT INTO legal_audit_log (id, case_id, admin_id, action, target_type, target_id, metadata) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
    [crypto.randomUUID(), caseId, adminId, action, targetType, targetId ? String(targetId) : null, JSON.stringify(metadata)]);
}

async function listCases() { await ensureLegalSchema(); return (await query(`SELECT lc.*, u.full_name AS created_by_name, u.phone AS created_by_phone FROM legal_cases lc LEFT JOIN users u ON u.id=lc.created_by ORDER BY lc.created_at DESC`)).rows; }
async function createCase(adminId, body) {
  await ensureLegalSchema();
  const id = crypto.randomUUID();
  const caseNumber = String(body.caseNumber||'').trim(); const authority = String(body.authority||'').trim(); const subject = String(body.subject||'').trim();
  let orderDateJalali = String(body.orderDateJalali||'').trim();
  if (!caseNumber || !authority || !subject) { const e=new Error('شماره پرونده، مرجع و موضوع الزامی است.'); e.status=400; throw e; }
  if(orderDateJalali)orderDateJalali=dates.day(orderDateJalali).label;
  return control.transaction(adminId, async query=>{
  const r=await query(`INSERT INTO legal_cases (id,case_number,authority,order_date_jalali,subject,scope_text,order_document_ref,order_notes,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [id,caseNumber,authority,orderDateJalali||null,subject,String(body.scopeText||'').trim()||null,String(body.orderDocumentRef||'').trim()||null,String(body.orderNotes||'').trim()||null,adminId]);
  await audit({adminId,caseId:id,action:'case_created',metadata:{caseNumber,authority}},query); return r.rows[0];
  });
}
async function archiveCase(adminId,id){ await ensureLegalSchema(); return control.transaction(adminId,async query=>{ await requireOpenCase(id,query); const r=await query(`UPDATE legal_cases SET status='archived',updated_at=NOW() WHERE id=$1 RETURNING *`,[id]); if(!r.rows[0]){const e=new Error('پرونده پیدا نشد.');e.status=404;throw e;} await audit({adminId,caseId:id,action:'case_archived'},query); return r.rows[0]; }); }
async function listAudit(caseId){ await ensureLegalSchema(); const r=await query(`SELECT l.*,u.full_name AS admin_name,u.phone AS admin_phone FROM legal_audit_log l LEFT JOIN users u ON u.id=l.admin_id WHERE ($1::uuid IS NULL OR l.case_id=$1) ORDER BY l.created_at DESC LIMIT 2000`,[caseId||null]); return r.rows; }


async function requireOpenCase(caseId,query=defaultQuery){
  await ensureLegalSchema();
  const c=(await query(`SELECT * FROM legal_cases WHERE id=$1 FOR UPDATE`,[caseId])).rows[0];
  if(!c){const e=new Error('ابتدا یک پرونده قضایی معتبر انتخاب کنید.');e.status=404;throw e;}
  if(c.status!=='open'){const e=new Error('پرونده انتخاب‌شده بایگانی شده است.');e.status=409;throw e;}
  return c;
}

async function applyAction(adminId, caseId, body){
  await ensureLegalSchema();
  const action=String(body.action||''); const targetType=String(body.targetType||''); const targetId=String(body.targetId||'').trim();
  const allowed=new Set(['chat_readonly','chat_block','chat_unblock','global_chat_block','global_chat_unblock','legal_hold_on','legal_hold_off','user_suspend','user_restore','space_disable','space_enable','video_disable','video_enable']);
  if(!allowed.has(action)||!['chat','user','space','system'].includes(targetType)||!targetId){const e=new Error('عملیات یا هدف معتبر نیست.');e.status=400;throw e;}
  return control.transaction(adminId,async query=>{
    const c=await requireOpenCase(caseId,query);
    const note=String(body.note||'').trim().slice(0,1000);
    const prior=body.releaseCaseId||null;
    const result=await control.enforce(query,{actor:adminId,source:"legal",ref:c.id,action,kind:targetType,id:targetId,note,prior});
    const metadata={note,releaseCaseId:prior,remaining:result.remaining};
    await query(`INSERT INTO legal_actions (id,case_id,action_type,target_type,target_id,details,created_by) VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7)`,[crypto.randomUUID(),caseId,action,targetType,targetId,JSON.stringify(metadata),adminId]);
    await audit({adminId,caseId,action,targetType,targetId,metadata},query);
    return {ok:true,remaining:result.remaining};
  });
}

async function getVideoEvidenceDownload(adminId, caseId, spaceId){
  await requireOpenCase(caseId);
  await ensureLegalSchema();
  const row=(await query(`SELECT id,owner_id,title,media_items,legal_hold FROM spaces WHERE id=$1 LIMIT 1`,[spaceId])).rows[0];
  if(!row){const e=new Error('آگهی پیدا نشد.');e.status=404;throw e;}
  const items=Array.isArray(row.media_items)?row.media_items:[];
  const video=items.find(item=>item?.type==='video');
  if(!video?.url){const e=new Error('برای این آگهی فایل ویدئو ثبت نشده است.');e.status=404;throw e;}
  let userId='',filename='';
  try{
    const parsed=new URL(String(video.url),'http://fazajoo.local');
    const marker='/api/uploads/ad-video/';
    const pos=parsed.pathname.indexOf(marker);
    if(pos<0)throw new Error('bad-url');
    const parts=parsed.pathname.slice(pos+marker.length).split('/').filter(Boolean).map(decodeURIComponent);
    if(parts.length!==2)throw new Error('bad-url');
    [userId,filename]=parts;
    if(userId!==row.owner_id||filename.includes("/")||filename.includes("..")||(video.key&&video.key!==`ad-videos/${userId}/${filename}`))throw Error("bad-video");
  }catch{
    const e=new Error('مسیر فایل اصلی ویدئو معتبر نیست.');e.status=409;throw e;
  }
  if(String(userId)!==String(row.owner_id) || !filename || filename.includes('..') || filename.includes('/') || filename.includes('\\')){
    const e=new Error('مالکیت یا مسیر فایل ویدئو قابل تأیید نیست.');e.status=403;throw e;
  }
  await audit({adminId,caseId,action:'legal_video_evidence_download',targetType:'space',targetId:spaceId,metadata:{videoUrl:video.url,status:video.status||'ready',filename}});
  return {userId:String(row.owner_id),filename,video,title:row.title||''};
}

async function exportUserData(adminId, caseId, userId, from, to, scope='both'){
  await requireOpenCase(caseId);
  await ensureLegalSchema();
  const caseRow=(await query(`SELECT id,case_number,authority,order_date_jalali,subject,scope_text,order_document_ref,order_notes FROM legal_cases WHERE id=$1`,[caseId])).rows[0];
  const user=(await query(`SELECT id,phone,full_name,account_type,system_role,agency_status,is_active,created_at FROM users WHERE id=$1`,[userId])).rows[0]; if(!user){const e=new Error('کاربر پیدا نشد.');e.status=404;throw e;}

  // Judicial exports must always have an explicit, valid time window.
  if(!from || !to){const e=new Error('برای خروجی قضایی، بازه «از تاریخ» و «تا تاریخ» الزامی است.');e.status=400;throw e;}
  const filters=dates.windowFor(from,to);
  ({from,to}=filters);
  const endComparison=filters.toExclusive?"<":"<=";
  if(!["messages","spaces","both"].includes(scope))control.fail(400,"دامنه خروجی معتبر نیست.");
  const messages=scope==='spaces'?[]:(await query(`SELECT m.id,m.chat_id,m.sender_id,m.text,m.created_at,m.read_at,COALESCE(c.space_id,c.original_space_id) AS space_id,c.owner_id,c.requester_id,c.chat_type
    FROM messages m JOIN chats c ON c.id=m.chat_id
    WHERE (c.owner_id=$1 OR c.requester_id=$1) AND m.created_at >= $2::timestamptz AND m.created_at ${endComparison} $3::timestamptz
    ORDER BY m.created_at ASC`,[userId,from,to])).rows;

  const spaceRows=scope==='messages'?[]:(await query(`SELECT to_jsonb(s) AS raw FROM spaces s
    WHERE s.owner_id=$1 AND s.created_at >= $2::timestamptz AND s.created_at ${endComparison} $3::timestamptz
    ORDER BY s.created_at ASC`,[userId,from,to])).rows;

  const imageKeys=new Set(['image','imageurl','image_url','images','image_urls','imageurls','gallery','photos','photo_urls','photourls','main_image','mainimage','main_image_url','mainimageurl']);
  const collectImageUrls=(value,out=new Set(),depth=0)=>{
    if(depth>5||value==null)return [...out];
    if(typeof value==='string'){const v=value.trim();if(/^https?:\/\//i.test(v)||/^\/api\/uploads\/ad-image\//i.test(v))out.add(v);return [...out];}
    if(Array.isArray(value)){for(const item of value)collectImageUrls(item,out,depth+1);return [...out];}
    if(typeof value==='object'){for(const [k,v] of Object.entries(value)){const key=String(k).toLowerCase().replace(/[\s-]/g,'_');if(imageKeys.has(key)||key.includes('image')||key.includes('photo')||key.includes('gallery'))collectImageUrls(v,out,depth+1);else if(depth<2&&typeof v==='object')collectImageUrls(v,out,depth+1);}}
    return [...out];
  };
  const spaces=spaceRows.map(({raw})=>{
    const images=collectImageUrls(raw);
    return {id:raw.id,title:raw.title,city:raw.city,category:raw.category,listing_type:raw.listing_type,status:raw.status,created_at:raw.created_at,updated_at:raw.updated_at,images,imageCount:images.length,mediaItems:Array.isArray(raw.media_items)?raw.media_items:[],video:(Array.isArray(raw.media_items)?raw.media_items:[]).find(item=>item?.type==='video')||null};
  });

  // History is filtered by the history event timestamp itself. This does not change video storage/download behavior.
  let videoHistory=[];
  if(scope!=='messages'){
    videoHistory=(await query(`SELECT vah.*,u.full_name AS actor_name,u.phone AS actor_phone
      FROM video_action_history vah
      JOIN spaces s ON s.id=vah.space_id
      LEFT JOIN users u ON u.id=vah.actor_id
      WHERE s.owner_id=$1 AND vah.created_at >= $2::timestamptz AND vah.created_at ${endComparison} $3::timestamptz
      ORDER BY vah.created_at ASC`,[userId,from,to])).rows;
  }

  const evidence={exportVersion:4,generatedAt:new Date().toISOString(),caseId,case:caseRow,user,filters:{...filters,scope},spaces,videoHistory,messages};
  const evidenceText=JSON.stringify(evidence,null,2);
  const sha256=crypto.createHash('sha256').update(evidenceText,'utf8').digest('hex');
  const payload={...evidence,integrity:{algorithm:'SHA-256',sha256,scope:'evidence payload without integrity field'}};
  const text=JSON.stringify(payload,null,2);
  await audit({adminId,caseId,action:'user_data_export',targetType:'user',targetId:userId,metadata:{...filters,scope,sha256,messageCount:messages.length,spaceCount:spaces.length,videoHistoryCount:videoHistory.length}});
  return {text,sha256};
}

function normalizePhone(value='') {
  const fa='۰۱۲۳۴۵۶۷۸۹', ar='٠١٢٣٤٥٦٧٨٩';
  let v=String(value).trim().replace(/[۰-۹]/g,d=>String(fa.indexOf(d))).replace(/[٠-٩]/g,d=>String(ar.indexOf(d))).replace(/\D/g,'');
  if(v.startsWith('98') && v.length===12) v='0'+v.slice(2);
  if(v.startsWith('9') && v.length===10) v='0'+v;
  return v;
}
async function exportUserDataByPhone(adminId, caseId, phone, from, to, scope='both'){
  await requireOpenCase(caseId);
  await ensureLegalSchema();
  const normalized=normalizePhone(phone);
  if(!/^09\d{9}$/.test(normalized)){const e=new Error('شماره موبایل معتبر وارد کنید.');e.status=400;throw e;}
  const r=await query(`SELECT id FROM users WHERE regexp_replace(COALESCE(phone,''),'[^0-9]','','g')=$1 LIMIT 1`,[normalized]);
  if(!r.rows[0]){const e=new Error('کاربری با این شماره موبایل پیدا نشد.');e.status=404;throw e;}
  return exportUserData(adminId,caseId,r.rows[0].id,from,to,scope);
}


async function lookupByPhone(adminId, caseId, phone){
  await requireOpenCase(caseId);
  const normalized=normalizePhone(phone);
  if(!/^09\d{9}$/.test(normalized)){const e=new Error('شماره موبایل معتبر وارد کنید.');e.status=400;throw e;}
  const user=(await query(`SELECT id,phone,full_name,account_type,system_role,agency_status,is_active FROM users WHERE regexp_replace(COALESCE(phone,''),'[^0-9]','','g')=$1 LIMIT 1`,[normalized])).rows[0];
  if(!user){const e=new Error('کاربری با این شماره موبایل پیدا نشد.');e.status=404;throw e;}
  const chats=(await query(`SELECT c.id,COALESCE(c.space_id,c.original_space_id) AS space_id,c.chat_type,c.legal_mode,c.legal_hold,COALESCE(s.title,c.deleted_space_title) AS space_title, GREATEST(MAX(m.created_at),c.created_at) AS last_activity FROM chats c LEFT JOIN spaces s ON s.id=c.space_id LEFT JOIN messages m ON m.chat_id=c.id WHERE c.owner_id=$1 OR c.requester_id=$1 GROUP BY c.id,s.title ORDER BY last_activity DESC NULLS LAST LIMIT 100`,[user.id])).rows;
  const spaces=(await query(`SELECT id,title,city,status,listing_type FROM spaces WHERE owner_id=$1 ORDER BY created_at DESC LIMIT 100`,[user.id])).rows;
  await audit({adminId,caseId,action:'legal_target_lookup',targetType:'user',targetId:user.id,metadata:{phone:normalized}});
  return {user,chats,spaces};
}

module.exports={ensureLegalSchema,listCases,createCase,archiveCase,listAudit,applyAction,exportUserData,exportUserDataByPhone,lookupByPhone,getVideoEvidenceDownload};
