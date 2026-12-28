"use strict";

// Keep the public decision tied to an actual listing, never to possession of a URL.
// No eager scan, rewrite or deletion of historical objects.
const { pool } = require("../db/pool");
const storage = require("./storage.service");
const ownerPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const filenamePattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\.(?:jpe?g|png|webp)$/i;
const marker = "/api/uploads/ad-image/";
let ready;
function ensureRegistry() {
  if (!ready) ready = pool.query(`
    CREATE TABLE IF NOT EXISTS listing_images_e2e03 (
      owner_id UUID NOT NULL, filename TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('draft','attached','retired','deleting')),
      protected BOOLEAN NOT NULL DEFAULT FALSE,
      due_at TIMESTAMPTZ, PRIMARY KEY(owner_id,filename)
    );
    CREATE INDEX IF NOT EXISTS idx_listing_images_due_e2e03
      ON listing_images_e2e03(due_at) WHERE due_at IS NOT NULL AND NOT protected
  `).catch(error => { ready = null; throw error; });
  return ready;
}
function conflict() {
  return Object.assign(new Error("عکس معتبر نیست یا دیگر در دسترس نیست. آن را دوباره بارگذاری کنید."), {statusCode:409});
}
function identifier(src) {
  if (!src || typeof src !== "string") return null;
  let path;
  try { path = decodeURIComponent(new URL(src, "http://localhost").pathname); }
  catch { return null; }
  const i = path.lastIndexOf(marker);
  if (i < 0) return null;
  const [owner, file, ...extra] = path.slice(i+marker.length).split("/");
  if (!ownerPattern.test(owner) || !filenamePattern.test(file) || extra.length) return null;
  return {owner,file};
}
function values(row, posters = true) {
  const images = [row.image_url, ...(Array.isArray(row.image_urls) ? row.image_urls : [])];
  if (Array.isArray(row.media_items)) {
    for (const v of row.media_items) {
      if (v?.type === "video" && (posters || v.status === "ready")) images.push(v.posterUrl);
    }
  }
  return images.filter(Boolean);
}
function names(row, owner, strict = false) {
  const keys = new Set();
  for (const src of values(row)) {
    const item = identifier(src);
    if (!item) continue; // bundled artwork or a legacy external URL
    if (item.owner !== owner) {
      if (strict) throw conflict();
      continue;
    }
    keys.add(item.file);
  }
  return keys;
}
async function transaction(fn) {
  await ensureRegistry();
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const result = await fn(c);
    await c.query("COMMIT");
    return result;
  } catch (e) {
    await c.query("ROLLBACK").catch(()=>{});
    throw e;
  } finally { c.release(); }
}
// Lock before checking references. Also serializes a legacy file's first registration.
async function lock(c,owner,file) {
  await c.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ["ad-images/"+owner+"/"+file]);
  const result = await c.query(`SELECT state, protected, due_at>NOW() AS valid
    FROM listing_images_e2e03 WHERE owner_id=$1 AND filename=$2 FOR UPDATE`,[owner,file]);
  return result.rows[0];
}
function referenced(row, owner, file, all=true) {
  return values(row, all).some(url=>{
    const ref=identifier(url);
    return ref && ref.owner === owner && ref.file === file;
  });
}
async function references(c,owner,file,includeForeign=false) {
  const {rows}=await c.query(`SELECT s.owner_id,s.status,s.legal_hold,s.image_url,s.image_urls,s.media_items,u.is_active
    FROM spaces s JOIN users u ON u.id=s.owner_id
    WHERE ($1::uuid IS NULL OR s.owner_id=$1)
    AND (strpos(s.image_url,$2)>0 OR strpos(s.image_urls::text,$2)>0 OR strpos(s.media_items::text,$2)>0
      OR strpos(s.image_url,'%')>0 OR strpos(s.image_urls::text,'%')>0 OR strpos(s.media_items::text,'%')>0)`,
    [includeForeign ? null : owner,file]);
  return rows.filter(r=>referenced(r,owner,file));
}
async function mayRead(owner,file,viewer) {
  if (!ownerPattern.test(owner) || !filenamePattern.test(file)) return false;
  const own = viewer?.id === owner;
  const refs = await references(pool,owner,file);
  if (refs.some(r=>r.is_active && (own || viewer?.system_role==="admin" ||
     (r.status !== "inactive" && referenced(r,owner,file,false))))) return true;
  if (!own) return false;
  await ensureRegistry();
  return (await pool.query(`SELECT 1 FROM listing_images_e2e03
    WHERE owner_id=$1 AND filename=$2 AND state='draft' AND due_at>NOW()`,[owner,file])).rowCount===1;
}
async function register(owner,file) {
  if (!ownerPattern.test(owner) || !filenamePattern.test(file)) throw conflict();
  await ensureRegistry();
  await pool.query(`INSERT INTO listing_images_e2e03(owner_id,filename,state,due_at)
    VALUES($1,$2,'draft',NOW()+interval '24 hours')`,[owner,file]);
}
async function discardDraft(url,owner) {
  const item = identifier(url);
  if (!item || item.owner!==owner) throw conflict();
  return transaction(async c=>{
    const r=await lock(c,owner,item.file);
    if (!r || r.protected || r.state!=="draft") return {deleted:false};
    await c.query(`UPDATE listing_images_e2e03 SET state='retired',due_at=NOW()
      WHERE owner_id=$1 AND filename=$2`,[owner,item.file]);
    return {deleted:false,queued:true};
  });
}
// The same transaction writes the listing and transfers or withdraws its references.
// Lock the listing version that the controller actually validated.
async function write(owner, prior, next, sql, args, beforeCreate) {
  const old=names(prior || {},owner);
  const added=names(next || {},owner,true);
  const keys=[...new Set([...old,...added])].sort();
  const newVideo=next?.media_items?.find(item=>item?.type==="video");
  const oldVideo=prior?.media_items?.find(item=>item?.type==="video");
  if (!prior && !keys.length && !newVideo && !beforeCreate) return pool.query(sql,args);
  return transaction(async c=>{
    // Resolve a previous success before consuming any photo/video drafts.
    if (!prior && beforeCreate) {
      const earlier = await beforeCreate(c.query.bind(c));
      if (earlier) return earlier;
    }
    if (prior) {
      const current=await c.query("SELECT 1 FROM spaces WHERE id=$1 AND xmin::text=$2 AND owner_id=$3 FOR UPDATE",
        [prior.id,prior.revision,owner]);
      if (!current.rowCount) throw Object.assign(new Error("آگهی تغییر کرده است. صفحه را تازه کنید."),{statusCode:409});
    }
    if(newVideo && (!oldVideo || oldVideo.key!==newVideo.key || oldVideo.url!==newVideo.url)){
      const attached=await c.query("DELETE FROM video_drafts_e2e05 WHERE object_key=$1 AND owner=$2 RETURNING object_key",[newVideo.key,owner]);
      if(!attached.rowCount||newVideo.status!=="ready") throw conflict();
    }
    for (const file of keys) {
      const row=await lock(c,owner,file);
      if (row && ["retired","deleting"].includes(row.state)) throw conflict();
      if (added.has(file) && !old.has(file)) {
        if (row?.state==="draft") {
          if (!row.valid) throw conflict();
        } else if (!(await references(c,owner,file)).length) throw conflict();
      }
    }
    const result=await c.query(sql,args);
    if (result.rowCount!==1) throw conflict();
    for (const file of keys) {
      const attached=added.has(file) || (await references(c,owner,file)).length>0;
      await c.query(`INSERT INTO listing_images_e2e03 AS f(owner_id,filename,state,protected,due_at)
        VALUES($1,$2,$3,$4,CASE WHEN $3='attached' THEN NULL ELSE NOW()+interval '1 hour' END)
        ON CONFLICT (owner_id,filename) DO UPDATE SET state=EXCLUDED.state,
          protected=f.protected OR EXCLUDED.protected,due_at=EXCLUDED.due_at`,
        [owner,file,attached?"attached":"retired",Boolean(prior?.legal_hold)]);
    }
    return result;
  });
}
// Claim a short lease before contacting object storage. Retries survive restarts.
// Only managed objects can be swept. A retained or shared reference wins.
async function sweep() {
  await ensureRegistry();
  const {rows}=await pool.query(`SELECT owner_id,filename FROM listing_images_e2e03
    WHERE due_at<=NOW() AND NOT protected ORDER BY due_at LIMIT 24`);
  for (const {owner_id:owner,filename:file} of rows) {
    if (!ownerPattern.test(owner) || !filenamePattern.test(file)) continue;
    const leased=await transaction(async c=>{
      const r=await lock(c,owner,file);
      if (!r || r.protected || r.valid!==false || r.state==="attached") return false;
      const refs=await references(c,owner,file,true);
      if (refs.length) {
        await c.query(`UPDATE listing_images_e2e03 SET state='attached',due_at=NULL,protected=protected OR $3
          WHERE owner_id=$1 AND filename=$2`,[owner,file,refs.some(x=>x.legal_hold)]);
        return false;
      }
      await c.query(`UPDATE listing_images_e2e03 SET state='deleting',due_at=NOW()+interval '10 minutes'
        WHERE owner_id=$1 AND filename=$2`,[owner,file]);
      return true;
    });
    if (!leased) continue;
    try {
      const result=await storage.deleteAdImage({url:marker+owner+"/"+file,userId:owner});
      if (!result.deleted) throw new Error("storage declined");
      await pool.query("DELETE FROM listing_images_e2e03 WHERE owner_id=$1 AND filename=$2 AND state='deleting'",[owner,file]);
    } catch { console.warn("Listing image cleanup deferred"); }
  }
}
function schedule() {
  let running=false;
  const t=setInterval(async ()=>{
    if (running) return;
    running=true;
    try { await sweep(); }
    catch { console.warn("Listing image maintenance deferred"); }
    finally { running=false; }
  },60000);
  t.unref();
}
module.exports={identifier,values,register,mayRead,write,discardDraft,sweep,schedule};
