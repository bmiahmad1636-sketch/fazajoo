'use strict';
// Isolated preview only. No app, pool, storage SDK or environment imports.
const { readSmartSearchPreview } = require('./smartSearchReadPreviewSM03C2A.cjs');
const cities = require('../src/data/iran-cities-official-1404.json');
const { deflateSync, crc32 } = require('node:zlib');

const isId = x => typeof x === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const invariant = condition => { if (!condition) throw new Error('card contract'); };
const cityKey = x => x.trim().replace(/^(?:شهرستان|شهر)\s+/, '').replace(/[يى]/g,'ی')
  .replace(/ك/g,'ک').replace(/[\s\u200c\u200d]/g,'');
const names = new Map();
for (const city of cities) {
  const key = cityKey(city.name);
  names.set(key, names.has(key) ? null : city.name);
}

// Only IDs produced by the evaluator in this transaction reach this query.
// Do not use the wider listing controller. Missing schema or failed policy
// checks must never fall back to a public response.
const CARD_SQL = `SELECT s.id, s.owner_id, s.status, s.category, s.listing_type, s.legal_hold,
  u.is_active AS owner_active, v.is_active AS viewer_active,
  CASE WHEN octet_length(s.image_url) <= 512 THEN s.image_url END AS image_url,
  CASE WHEN pg_column_size(s.image_urls) <= 16384 AND octet_length(s.image_urls::text) <= 16384
       THEN s.image_urls END AS image_urls
 FROM spaces s
 JOIN users u ON u.id=s.owner_id AND u.is_active IS TRUE
 JOIN users v ON v.id=$2::uuid AND v.is_active IS TRUE
 WHERE s.id=ANY($1::uuid[]) AND s.owner_id<>$2::uuid AND s.status='active'
 AND s.listing_type='offer' AND s.legal_hold IS FALSE
 AND NOT EXISTS (SELECT 1 FROM user_blocks b
   WHERE (b.blocker_id=$2::uuid AND b.blocked_id=s.owner_id)
      OR (b.blocked_id=$2::uuid AND b.blocker_id=s.owner_id))
 ORDER BY s.id LIMIT 100`;

function parseInput(body) {
  if (!body || Object.getPrototypeOf(body)!==Object.prototype || Object.keys(body).length!==2 ||
      !Object.hasOwn(body,'mode')) return null;
  if (body.mode==='instant' && Object.hasOwn(body,'rawText') && typeof body.rawText==='string' &&
      body.rawText.length<=1000 && body.rawText.trim().length>=4)
    return {mode:'instant',rawText:body.rawText.trim()};
  if (body.mode==='saved' && Object.hasOwn(body,'searchId') && isId(body.searchId))
    return {mode:'saved',searchId:body.searchId.toLowerCase()};
  return null;
}

// Encode only trusted, already approved, fixed-size RGB pixels. No remote
// fetches or arbitrary file bytes, metadata, query strings or owner paths.
function chunk(type, bytes) {
  const data = Buffer.concat([Buffer.from(type,'ascii'), bytes]);
  const out = Buffer.alloc(data.length+8);
  out.writeUInt32BE(bytes.length);
  data.copy(out,4);
  out.writeUInt32BE(crc32(data),data.length+4);
  return out;
}
function encodePixels(rgb) {
  const width=192, height=108, stride=width*3;
  if (!Buffer.isBuffer(rgb) || rgb.length!==height*stride) return null;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width); header.writeUInt32BE(height,4);
  header[8]=8; header[9]=2;
  const bytes=Buffer.alloc(height*(stride+1));
  for (let i=0;i<height;i++) rgb.copy(bytes,i*(stride+1)+1,i*stride,(i+1)*stride);
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(bytes,{level:1})),chunk('IEND',Buffer.alloc(0))]);
  return png.length <= 12288 ? png.toString('base64') : null;
}

function thumbnail(row, origin, approved) {
  if (!origin || !approved || !Array.isArray(row.image_urls) || row.image_urls.length>10) return null;
  const main = row.image_urls.length && !row.image_urls.includes(row.image_url)
    ? row.image_urls[0] : row.image_url;
  if (typeof main!=='string') return null;
  const prefix=origin+'/api/uploads/ad-image/'+row.owner_id+'/';
  if (!main.startsWith(prefix)) return null;
  const filename=main.slice(prefix.length);
  const ext=filename.match(/\.(?:png|webp|jpg)$/)?.[0];
  if (!ext || !isId(filename.slice(0,-ext.length))) return null;
  // Approval binds the photo to this listing AND the storage owner.
  return encodePixels(approved.get(row.id+'/'+row.owner_id+'/'+filename));
}

const positive = x => Number.isSafeInteger(x) && x>0;
async function project(source, permitted, origin, approved) {
  const {normalizeListing} = await import('../shared/match-v2/engine.mjs');
  const {readRentalTermSnapshot} = await import('../src/utils/rentalTermBridge.js');
  const city = names.get(cityKey(source.city));
  if (!city) return null;
  const amount=Number(source.area);
  const area = /^\d{1,10}(?:\.\d{1,2})?$/.test(String(source.area)) && amount>0 ? amount : null;
  const snapshot=readRentalTermSnapshot(normalizeListing(source));
  const p = snapshot.ok ? snapshot.profile : null;
  const term=p?.primaryTerm ?? null;
  const rateOk=positive(p?.rateAmountRial) && ['hour','day','night','week','month','season','year'].includes(p.rateUnit);
  return {
    category:source.category, city, area, term,
    rate:rateOk ? p.rateAmountRial : null, unit:rateOk ? p.rateUnit : null,
    deposit:positive(p?.leaseDepositRial) ? p.leaseDepositRial : null,
    hold:positive(p?.securityHoldRial) ? p.securityHoldRial : null,
    photo:thumbnail(permitted,origin,approved)
  };
}

function envelope(state,cards=[]) {
  return {version:'SM03C2B3.1',state,eligible:false,autoNotify:false,rankIndex:null,cards};
}

async function collect(client,viewerId,input,origin,approved) {
  const matched=new Map();
  let after=null;
  for (let page=0;page<5;page++) {
    // Capture only the current read page to pair the evaluated attributes
    // with an authorized row, in the same repeatable-read snapshot.
    const sources=new Map();
    const read=async (sql,values)=>{
      const result=await client.query(sql,values);
      for (const row of result.rows) {
        if (row.listing_type==='offer') sources.set(row.id.toLowerCase(),row);
      }
      return result;
    };
    const result=await readSmartSearchPreview({...input,viewerId,after,read});
    invariant(result.eligible===false && result.autoNotify===false && result.rankIndex===null);
    if (!page && ['needs-clarification','saved-unavailable'].includes(result.state))
      return envelope(result.state);
    invariant(result.state==='preview' && result.results.length<=20);
    for (const row of result.results) {
      invariant(row.eligible===false && row.autoNotify===false && row.rankIndex===null);
      if (row.status!=='matches_stated_filters') continue;
      const key=row.offerId.toLowerCase();
      invariant(isId(key) && sources.has(key) && !matched.has(key));
      matched.set(key,sources.get(key));
    }
    if (!result.hasMore) break;
    if (page===4) return envelope('scan-limit-reached');
    invariant(isId(result.nextCursor) && result.nextCursor===result.results.at(-1)?.offerId &&
      (!after || result.nextCursor>after));
    after=result.nextCursor;
  }
  if (!matched.size) return envelope('complete');
  const {rows}=await client.query(CARD_SQL,[[...matched.keys()],viewerId]);
  invariant(Array.isArray(rows) && rows.length<=matched.size);
  const cards=[];
  for (const row of rows) {
    const source=matched.get(row.id);
    invariant(source && source.owner_id===row.owner_id && source.category===row.category &&
      row.owner_id.toLowerCase()!==viewerId && row.owner_active===true && row.viewer_active===true &&
      row.legal_hold===false && row.status==='active' && row.listing_type==='offer');
    matched.delete(row.id);
    const card=await project(source,row,origin,approved);
    if (card) cards.push(card);
  }
  return envelope('complete',cards);
}

async function snapshot(pool,...args) {
  const client=await pool.connect();
  let started=false, discard=false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    started=true;
    await client.query("SET LOCAL statement_timeout = '1500ms'");
    await client.query("SET LOCAL lock_timeout = '1000ms'");
    await client.query("SET LOCAL idle_in_transaction_session_timeout = '5000ms'");
    const data=await collect(client,...args);
    await client.query('COMMIT');
    return data;
  } catch (error) {
    if (!started) discard=true;
    else try { await client.query('ROLLBACK'); } catch { discard=true; }
    throw error;
  } finally { client.release(discard); }
}

function createCardsRouter({Router,requireAuth,pool,enabled=false,mediaOrigin=null,approvedPixels=null}={}) {
  invariant(typeof Router==='function' && typeof requireAuth==='function');
  if (enabled===true) invariant(typeof pool?.connect==='function');
  if (mediaOrigin!==null) {
    const url=new URL(mediaOrigin);
    invariant(url.protocol==='https:' && url.origin===mediaOrigin && approvedPixels instanceof Map);
  }
  const router=Router(), active=new Set();
  router.post('/cards', (req,res,next)=>{
    res.set('Cache-Control','no-store');
    if (enabled!==true || req.socket?.remoteAddress!=='127.0.0.1')
      return res.status(404).json({code:'PREVIEW_DISABLED'});
    return next();
  }, requireAuth, async (req,res)=>{
    if (!isId(req.user?.id)) return res.status(401).json({code:'AUTH_REQUIRED'});
    const viewer=req.user.id.toLowerCase(), request=parseInput(req.body);
    if (!request) return res.status(400).json({code:'INVALID_REQUEST'});
    if (active.has(viewer) || active.size>=2) return res.status(429).json({code:'BUSY'});
    active.add(viewer);
    try {
      const result=await snapshot(pool,viewer,request,mediaOrigin,approvedPixels);
      return res.status(result.state==='saved-unavailable'?404:200).json(result);
    } catch {
      return res.status(503).json({code:'CARDS_UNAVAILABLE'});
    } finally { active.delete(viewer); }
  });
  return router;
}

module.exports={createCardsRouter};

// Share the exact card projection and authorization query with the isolated ranked route.
module.exports.createRankedCardsRouter = options =>
  require('./smartSearchRankedSM03C2B5.cjs').createRankedRouter(options,{parseInput,project,CARD_SQL});
