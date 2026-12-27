const {pool}=require("../db/pool");
const {randomUUID}=require("node:crypto");

function fail(status,message){throw Object.assign(new Error(message),{status,statusCode:status});}
async function ready() {
  await pool.query("SELECT s.enforcement_paused,e.effect,g.request_id FROM video_drafts_e2e05 v,spaces s,enforcement_e2e05 e,credit_grants_e2e05 g LIMIT 0");
}
async function transaction(adminId,work) {
  const client=await pool.connect();
  const q=client.query.bind(client);
  try {
    await q("BEGIN");
    if(adminId) {
      // Only management decisions share this lock. Ordinary reads and writes don't.
      await q("SELECT pg_advisory_xact_lock(502,5)");
      const admin=await q("SELECT id FROM users WHERE id=$1 AND system_role='admin' AND is_active IS TRUE FOR UPDATE",[adminId]);
      if(!admin.rowCount)fail(403,"مدیر فعال لازم است.");
    }
    const result=await work(q);
    await q("COMMIT");
    return result;
  } catch(e) {await q("ROLLBACK");throw e;} finally {client.release();}
}

const kinds={space:"space",listing:"space",video:"space",chat:"chat",global:"system",user:"user",pair:"pair"};
const releasing=action=>/_(restore|enable|unblock|off)$/.test(action);
async function enforce(q,{actor,source,ref,action,id,kind,owner,other,note,reason,prior}) {
  const hold=action.startsWith("legal_hold_");
  const expected=hold ? kind : kinds[action.split("_")[0]];
  if(!expected||!id||kind!==expected||(hold&&!["chat","space"].includes(kind)))fail(400,"نوع هدف با دستور مطابقت ندارد.");
  if(kind!=="system" && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
    fail(400,"شناسه هدف معتبر نیست.");
  const release=releasing(action);
  if(prior) {
    if(source!=="legal"||!release||note.length<3)fail(400,"رفع دستور بایگانی‌شده نیاز به توضیح دارد.");
    const archived=await q("SELECT id FROM legal_cases WHERE id=$1 AND status='archived' FOR UPDATE",[prior]);
    if(!archived.rowCount)fail(409,"پرونده مرجع بایگانی نشده است.");
    ref=archived.rows[0].id;
  }
  const domain=hold && kind==="chat" ? "chat_hold" : action.startsWith("video_") ? "video" :
    kind==="chat" && source!=="legal" ? "moderation" : kind;
  let row,baseline,video,pair;
  const one=async(sql,params)=>{
    const r=(await q(sql,params)).rows[0];
    if(!r)fail(404,"هدف این تصمیم پیدا نشد.");
    return r;
  };
  if(kind==="system"){
    if(!["global-chat","global","1"].includes(id))fail(400,"شناسه سراسری معتبر نیست.");
    row=await one("SELECT global_chat_mode FROM legal_system_settings WHERE id=1 FOR UPDATE");
    id="global-chat";baseline={mode:row.global_chat_mode};
  }else if(kind==="pair"){
    if(!other||String(id).toLowerCase()===String(other).toLowerCase())fail(400,"دو کاربر متفاوت لازم است.");
    const users=await q("SELECT id FROM users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",[[id,other]]);
    if(users.rowCount!==2)fail(404,"هر دو کاربر لازم‌اند.");
    pair=users.rows.map(x=>x.id);id=pair.join("/");
    baseline={blocked:!!(await q("SELECT 1 FROM moderation_pair_blocks WHERE user_a=$1 AND user_b=$2",pair)).rowCount};
  }else if(kind==="user"){
    row=await one("SELECT id,is_active,system_role FROM users WHERE id=$1 FOR UPDATE",[id]);
    if(row.id===actor||row.system_role==="admin")fail(403,"تعلیق یا فعال‌سازی مدیر مجاز نیست.");
    baseline={active:row.is_active};id=row.id;
  }else if(kind==="chat"){
    row=await one("SELECT * FROM chats WHERE id=$1 FOR UPDATE",[id]);
    if(owner&&![row.owner_id,row.requester_id].includes(owner))fail(400,"طرف گفتگو معتبر نیست.");
    baseline={mode:domain==="moderation"?row.moderation_mode:row.legal_mode,held:row.legal_hold};id=row.id;
  }else{
    row=await one("SELECT id,title,status,owner_id,legal_hold,enforcement_paused,media_items FROM spaces WHERE id=$1 FOR UPDATE",[id]);
    if(owner&&owner!==row.owner_id)fail(400,"مالک آگهی معتبر نیست.");
    id=row.id;
    if(domain==="video"){
      video=row.media_items?.find(item=>item?.type==="video");
      if(!video)fail(409,"ویدئویی ثبت نشده است.");
      baseline={status:video.status||"ready",key:video.key};
    }else baseline={status:row.status,held:row.legal_hold,paused:row.enforcement_paused};
  }
  const key=[domain,id];
  const rows=(await q("SELECT * FROM enforcement_e2e05 WHERE domain=$1 AND target=$2 FOR UPDATE",key)).rows;
  if(rows.length)baseline=rows[0].baseline;
  else if(!release && (baseline.paused||baseline.blocked||baseline.status==="blocked"||
     (domain==="user"&&!baseline.active)||(domain==="space"&&baseline.held)||
     (domain==="chat_hold"?baseline.held:baseline.mode&&baseline.mode!=="active")))
    fail(409,"محدودیت قبلی نیازمند بررسی جداگانه است.");
  if(video&&baseline.key!==video.key)fail(409,"ویدئو تغییر کرده است.");
  const effect=hold?"hold":action==="chat_readonly"?"readonly":action==="space_disable"?"legal_stop":"stop";
  const family=hold?"hold":"restriction";
  const sourceRef=String(ref).toLowerCase()+"/"+family;
  const match=rows.find(x=>x.source===source&&x.source_ref===sourceRef);
  if(release){
    if(!match)fail(409,"دستور فعالی از همین منبع برای رفع وجود ندارد.");
    await q("DELETE FROM enforcement_e2e05 WHERE domain=$1 AND target=$2 AND source=$3 AND source_ref=$4",[...key,source,sourceRef]);
  }else {
    if(match&&match.effect===effect)fail(409,"این دستور قبلاً ثبت شده است.");
    await q(`INSERT INTO enforcement_e2e05(domain,target,source,source_ref,effect,baseline,actor)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(domain,target,source,source_ref)
      DO UPDATE SET effect=excluded.effect,actor=excluded.actor,created_at=now()`,
      [...key,source,sourceRef,effect,baseline,actor]);
  }
  const active=rows.filter(x=>x!==match).map(x=>x.effect);
  if(!release)active.push(effect);
  const stopped=active.some(x=>x!=="hold");
  const mode=active.includes("stop")?"blocked":active.includes("readonly")?"readonly":baseline.mode;
  switch(domain){
    case "user":
      await q(`UPDATE users SET is_active=$2,auth_version=COALESCE(auth_version,1)+1,updated_at=now() WHERE id=$1`,[id,!stopped&&baseline.active]);
      await q("UPDATE auth_sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL",[id]);
      break;
    case "space":
      await q(`UPDATE spaces SET status=$2,legal_hold=$3,enforcement_paused=$4,updated_at=now() WHERE id=$1`,
        [id,stopped?"inactive":baseline.status,baseline.held||active.includes("hold")||active.includes("legal_stop"),stopped||baseline.paused]);
      break;
    case "video":{
      const status=stopped?"blocked":baseline.status;
      const next=row.media_items.map(x=>x!==video?x:{...x,status,moderatedAt:new Date().toISOString(),moderatedBy:actor});
      await q("UPDATE spaces SET media_items=$2::jsonb,updated_at=now() WHERE id=$1",[id,JSON.stringify(next)]);
      await q(`INSERT INTO video_action_history(id,space_id,video_url,action_type,source,source_ref,
        previous_status,new_status,reason_code,note,actor_id,video_snapshot)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [randomUUID(),id,video.url,action,{direct:"admin_direct",legal:"legal_case",report:"report"}[source],
         source==="direct"?null:ref,video.status||"ready",status,reason,note,actor,video]);
      break;
    }
    case "chat":await q("UPDATE chats SET legal_mode=$2 WHERE id=$1",[id,mode]);break;
    case "chat_hold":await q("UPDATE chats SET legal_hold=$2 WHERE id=$1",[id,baseline.held||active.length>0]);break;
    case "moderation":await q("UPDATE chats SET moderation_mode=$2,updated_at=now() WHERE id=$1",[id,mode]);break;
    case "system":await q("UPDATE legal_system_settings SET global_chat_mode=$1,updated_at=now() WHERE id=1",[mode]);break;
    case "pair":
      if(!stopped)await q("DELETE FROM moderation_pair_blocks WHERE user_a=$1 AND user_b=$2",pair);
      else if(!release)await q(`INSERT INTO moderation_pair_blocks(user_a,user_b,report_id,reason,created_by)
         VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_a,user_b) DO NOTHING`,[...pair,source==="report"?ref:null,note,actor]);
      break;
  }
  return {row,remaining:active.length,stopped};
}
async function moderate(q,{actor,report,action,owner,other,chat,space,note,reason}){
  if(["warning","refer_legal"].includes(action))return {};
  const kind=kinds[action.split("_")[0]];
  const id=kind==="space"?space:kind==="chat"?chat:owner;
  return enforce(q,{actor,source:report?"report":"direct",ref:report||"direct",kind,id,action,owner,other,note,reason});
}
module.exports={transaction,enforce,moderate,ready,fail};
