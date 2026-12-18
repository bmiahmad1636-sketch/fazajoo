'use strict';
// Trusted preparation step for the isolated B3 preview, never an HTTP endpoint.
// Supply the storage service and a bounded decoder explicitly. Only server-side
// approvals may enter prepare(). The listing, owner and exact bytes are bound.
const { createHash } = require('node:crypto');
const { Readable } = require('node:stream');
const { deflateSync } = require('node:zlib');
const { performance } = require('node:perf_hooks');

const MAX_BYTES = 10 * 1024 * 1024; // same ceiling as the upload route
const MAX_PIXELS = 25000000;
const W = 192, H = 108, STRIDE = W * 3;
const uuid = '[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}';
const id = new RegExp('^'+uuid+'$');
const file = new RegExp('^'+uuid+'\\.(?:jpg|webp|png)$');
const matches = (re,x) => typeof x==='string' && re.test(x);
function validApproval(a) {
  return a && Object.getPrototypeOf(a)===Object.prototype &&
    Object.keys(a).sort().join(',')==='filename,offerId,ownerId,sha256' &&
    matches(id,a.offerId) && matches(id,a.ownerId) && matches(file,a.filename) &&
    matches(/^[0-9a-f]{64}$/,a.sha256);
}
function format(bytes) {
  if (bytes.length<12) return null;
  if (bytes[0]===255 && bytes[1]===216 && bytes[2]===255) return 'jpeg';
  if (bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a') return 'png';
  if (bytes.toString('latin1',0,4)==='RIFF' && bytes.toString('latin1',8,12)==='WEBP' &&
      bytes.readUInt32LE(4)===bytes.length-8) return 'webp';
  return null;
}
function ensure(ok) { if (!ok) throw new Error('Photo rejected'); }

// Probe B3's exact PNG byte budget without changing its transport contract.
// Preserve original pixels when possible. For complex photos use progressively
// smaller box-filtered blocks. Only RGB reaches B3, never container metadata.
function fits(rgb) {
  const packed=Buffer.alloc((STRIDE+1)*H);
  for (let y=0;y<H;y++) rgb.copy(packed,y*(STRIDE+1)+1,y*STRIDE,(y+1)*STRIDE);
  return deflateSync(packed,{level:1}).length+57<=12288;
}
function reduce(rgb,block,levels) {
  const pixels=Buffer.alloc(STRIDE*H);
  for (let y=0;y<H;y+=block) for (let x=0;x<W;x+=block) {
    for (let c=0;c<3;c++) {
      let sum=0;
      for(let j=0;j<block;j++) for(let i=0;i<block;i++) sum+=rgb[(y+j)*STRIDE+3*(x+i)+c];
      const v=Math.round(Math.round(sum*levels/(block*block*255))*255/levels);
      for(let j=0;j<block;j++) for(let i=0;i<block;i++) pixels[(y+j)*STRIDE+3*(x+i)+c]=v;
    }
  }
  return pixels;
}
function fit(rgb) {
  ensure(Buffer.isBuffer(rgb) && rgb.length===STRIDE*H);
  if (fits(rgb)) return Buffer.from(rgb);
  for (const [block,levels] of [[1,31],[2,63],[2,31],[2,15],[3,63],[3,15]]) {
    const candidate=reduce(rgb,block,levels);
    if(fits(candidate)) return candidate;
  }
  return null;
}

// Optional Node adapter. No module installation and no ambient sharp import.
// The Windows QA host supplies a separate decoder for fixed local fixtures.
function createSharpDecoder(sharp) {
  ensure(typeof sharp==='function');
  return async (bytes,expected,signal)=>{
    signal.throwIfAborted();
    const pipeline=sharp(bytes,{limitInputPixels:MAX_PIXELS,failOn:'warning',pages:1});
    const meta=await pipeline.metadata();
    ensure(meta.format===expected && (meta.pages??1)===1 &&
      meta.width>0 && meta.height>0 && meta.width*meta.height<=MAX_PIXELS &&
      meta.width<=8192 && meta.height<=8192);
    signal.throwIfAborted();
    const result=await pipeline.rotate().resize(W,H,{fit:'cover',position:'centre'})
      .flatten({background:'#ffffff'}).toColourspace('srgb').removeAlpha()
      .raw().toBuffer({resolveWithObject:true});
    signal.throwIfAborted();
    ensure(result.info.width===W && result.info.height===H && result.info.channels===3);
    return result.data;
  };
}

async function obtain(storage,decode,approval,signal) {
  const {ownerId:userId,filename,sha256}=approval;
  signal.throwIfAborted();
  const response=await storage.getAdImage({userId,filename});
  const body=response?.Body;
  const stop=()=>{ if (body instanceof Readable && !body.destroyed) body.destroy(); };
  try {
    signal.throwIfAborted();
    const length=response.ContentLength;
    ensure(body instanceof Readable && Number.isSafeInteger(length) && length>=12 && length<=MAX_BYTES);
    ensure(!response.ContentEncoding && !response.ContentRange);
    signal.addEventListener('abort',stop,{once:true});
    const data=Buffer.alloc(length);
    let at=0;
    for await(const chunk of body) {
      signal.throwIfAborted();
      ensure(Buffer.isBuffer(chunk) && chunk.length>0 && chunk.length<=length-at);
      chunk.copy(data,at);
      at+=chunk.length;
    }
    signal.throwIfAborted();
    ensure(at===length && createHash('sha256').update(data).digest('hex')===sha256);
    // The existing upload service can retain a .jpg extension on WebP data.
    // Always check the object's actual type, declared MIME and decoder instead.
    const type=format(data);
    ensure(type && response.ContentType==='image/'+type);
    const rgb=await decode(data,type,signal);
    signal.throwIfAborted();
    return fit(rgb);
  } finally {
    signal.removeEventListener('abort',stop);
    stop();
  }
}

function createPhotoBank({storage,decode,timeoutMs=8000,ttlMs=300000,capacity=100}={}) {
  ensure(typeof storage?.getAdImage==='function' && typeof decode==='function');
  ensure(Number.isSafeInteger(capacity) && capacity>0 && capacity<=100);
  ensure(Number.isSafeInteger(timeoutMs) && timeoutMs>0 && timeoutMs<=30000);
  ensure(Number.isSafeInteger(ttlMs) && ttlMs>0 && ttlMs<=300000);
  const approvedPixels=new Map(), slots=new Map();
  let active=0;
  function revoke(offerId) {
    const entry=slots.get(offerId);
    if (!entry) return;
    slots.delete(offerId);
    approvedPixels.delete(entry.key);
    clearTimeout(entry.expire);
    entry.controller.abort();
  }
  function clear(){for (const offerId of slots.keys()) revoke(offerId);}
  // Enforce expiry on each access even if the timer queue is delayed.
  const read=approvedPixels.get.bind(approvedPixels);
  approvedPixels.get=key=>{
    if (typeof key!=='string') return undefined;
    const entry=slots.get(key.slice(0,36));
    if (!entry || entry.key!==key || entry.controller.signal.aborted) return undefined;
    if (entry.until<=performance.now()) {revoke(entry.offerId);return undefined;}
    const bytes=read(key);
    return bytes && Buffer.from(bytes);
  };
  async function prepare(record) {
    if (!validApproval(record)) return false;
    const approval={...record};
    const {offerId,ownerId,filename}=approval;
    revoke(offerId);
    if (slots.size>=capacity || active>=2) return false;
    const controller=new AbortController();
    const entry={offerId,key:offerId+'/'+ownerId+'/'+filename,controller,until:Infinity};
    slots.set(offerId,entry);
    const cutoff=performance.now()+timeoutMs;
    const timer=setTimeout(()=>controller.abort(),timeoutMs);
    const cancelled=new Promise(resolve=>{
      controller.signal.addEventListener('abort',()=>resolve(null),{once:true});
    });
    active++;
    // Keep a pending read charged until it really finishes. The existing
    // storage.getAdImage does not support cancellation before Body is ready.
    const work=obtain(storage,decode,approval,controller.signal)
      .catch(()=>null).finally(()=>{active--;});
    try {
      const rgb=await Promise.race([work,cancelled]);
      if (slots.get(offerId)!==entry) return false;
      if (!rgb || controller.signal.aborted || performance.now()>=cutoff) {
        revoke(offerId);
        return false;
      }
      entry.until=performance.now()+ttlMs;
      approvedPixels.set(entry.key,rgb);
      entry.expire=setTimeout(()=>{if(slots.get(offerId)===entry)revoke(offerId);},ttlMs);
      entry.expire.unref();
      return true;
    } finally { clearTimeout(timer); }
  }
  return Object.freeze({approvedPixels,prepare,revoke,clear});
}
module.exports={createPhotoBank,createSharpDecoder};
