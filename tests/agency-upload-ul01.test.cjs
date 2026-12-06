const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { createRequire } = Module;
const backend = path.resolve(__dirname, '../backend');
const requireBackend = createRequire(path.join(backend, 'package.json'));
const limiterPath = path.join(backend, 'src/middleware/uploadRateLimit.middleware.js');
const routerPath = path.join(backend, 'src/routes/uploads.routes.js');

test('UL01 configuration and route order (no external dependencies)', () => {
  const original = Module._load;
  const captured = [];
  delete require.cache[limiterPath];
  try {
    Module._load = function (id, parent, ...args) {
      if (id === 'express-rate-limit' && parent?.filename === limiterPath) {
        return options => { captured.push(options); return options; };
      }
      return original.call(this, id, parent, ...args);
    };
    const m = require(limiterPath);
    assert.equal(captured.length, 4);
    const {adImageUploadLimiter: image, adVideoUploadLimiter: video,
      agencyDocumentUploadLimiter: account, agencyDocumentIpUploadLimiter: ip} = m;
    assert.deepEqual([image.limit, image.windowMs, video.limit, video.windowMs], [30,600000,8,1800000]);
    assert.deepEqual([account.limit, account.windowMs, ip.limit, ip.windowMs], [30,900000,120,900000]);
    for (const options of [image,video,ip]) assert.equal(options.keyGenerator, undefined);
    assert.equal(account.keyGenerator({user:{id:'a'}, ip:'1.2.3.4'}), account.keyGenerator({user:{id:'a'}, ip:'5.6.7.8'}));
    assert.notEqual(account.keyGenerator({user:{id:'a'}}), account.keyGenerator({user:{id:'b'}}));
    assert.throws(() => account.keyGenerator({body:{id:'a'}}));
    assert.notEqual(account.identifier, ip.identifier);
    for (const options of [account,ip]) {
      assert.equal(options.skipFailedRequests, undefined);
      assert.equal(options.standardHeaders,'draft-8');
      let code, body;
      options.handler({}, {status(n){code=n;return this;},json(x){body=x;}});
      assert.equal(code,429);assert.equal(body.ok,false);
    }
    const route = fs.readFileSync(routerPath,'utf8');
    assert.match(route,/router\.post\(\s*"\/agency-document",\s*requireAuth,\s*agencyDocumentUploadLimiter,\s*agencyDocumentIpUploadLimiter,\s*agencyDocumentUpload\.single\("file"\),\s*controller\.uploadAgencyDocument\s*\)/);
    assert.match(route,/const agencyDocumentUpload = multer\(\{\s*storage: multer\.memoryStorage\(\),\s*limits: \{\s*fileSize: 5 \* 1024 \* 1024,\s*files: 1,/);
  } finally { Module._load=original; delete require.cache[limiterPath]; }
});

// Real Express, real express-rate-limit, real upload router, synthetic auth
// and controller ONLY. No DB, production server, credentials or object storage.
async function withRouter(fn) {
  const express = requireBackend('express');
  const original=Module._load;
  const fakeController = new Proxy({}, {get: () => (req,res) => res.status(req.get('x-test-fail') ? 400 : 201).json({ok:!req.get('x-test-fail')})});
  delete require.cache[limiterPath]; delete require.cache[routerPath];
  let router;
  try {
    Module._load = function (id,parent,...args) {
      if (parent?.filename === routerPath && id === '../middleware/auth.middleware') return {requireAuth(req,res,next){
        const id=req.get('x-test-user'); if (!id) return res.sendStatus(401);
        req.user={id}; next();
      }};
      if (parent?.filename === routerPath && id === '../controllers/uploads.controller') return fakeController;
      return original.call(this,id,parent,...args);
    };
    router=require(routerPath);
  } finally {Module._load=original;}
  const app=express(); app.set('trust proxy','loopback'); app.use('/api/uploads',router);
  const server=await new Promise((resolve,reject)=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));s.once('error',reject);});
  const url=`http://127.0.0.1:${server.address().port}/api/uploads/`;
  async function send(user,ip='192.0.2.1', fail=false, route='agency-document') {
    const headers={'X-Forwarded-For':ip};
    if(user)headers['X-Test-User']=user;
    if(fail)headers['X-Test-Fail']='1';
    const r=await fetch(url+route,{method:'POST',headers,signal:AbortSignal.timeout(5000)});
    const text=await r.text();return {status:r.status,headers:r.headers,text};
  }
  try {await fn(send);} finally {server.closeAllConnections();await new Promise((resolve,reject)=>server.close(e=>e?reject(e):resolve()));delete require.cache[limiterPath];delete require.cache[routerPath];}
}

test('UL01 HTTP: same IP independent accounts; same account across IPs; failed uploads count', async()=>withRouter(async send=>{
  for(let i=0;i<30;i++)assert.equal((await send('a','192.0.2.1',true)).status,400);
  const denied=await send('a','198.51.100.1');assert.equal(denied.status,429);assert.match(denied.text,/این حساب/);assert.ok(Number(denied.headers.get('retry-after'))>0);
  const b=await send('b');assert.equal(b.status,201);assert.match(b.headers.get('ratelimit-policy'),/agency-document-account/);assert.match(b.headers.get('ratelimit-policy'),/agency-document-ip/);
}));
test('UL01 HTTP: shared IP cap 120, other IP unaffected, rejected account does not drain IP quota', async()=>withRouter(async send=>{
  for(let i=0;i<30;i++)assert.equal((await send('a')).status,201);
  for(let i=0;i<10;i++)assert.equal((await send('a')).status,429);
  for(const user of ['b','c','d'])for(let i=0;i<30;i++)assert.equal((await send(user)).status,201);
  const blocked=await send('e');assert.equal(blocked.status,429);assert.match(blocked.text,/این اتصال/);
  assert.equal((await send('e','198.51.100.1')).status,201);
}));
test('UL01 HTTP: authentication precedes quota and ad image/video quotas unchanged', async()=>withRouter(async send=>{
  for(let i=0;i<31;i++)assert.equal((await send(null)).status,401);
  for(let i=0;i<30;i++)assert.equal((await send('a')).status,201);
  assert.equal((await send('a')).status,429);
  for(let i=0;i<30;i++)assert.equal((await send('a','192.0.2.1',false,'ad-image')).status,201);
  assert.equal((await send('a','192.0.2.1',false,'ad-image')).status,429);
  for(let i=0;i<8;i++)assert.equal((await send('a','192.0.2.1',false,'ad-video')).status,201);
  assert.equal((await send('a','192.0.2.1',false,'ad-video')).status,429);
}));
