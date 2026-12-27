import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const tokenKey = "fazajoo_auth_token", userKey = "fazajoo_auth_user";
const reply = (status, data) => new Response(JSON.stringify(data), {status});
const me = id => reply(200, {ok:true, user:{id, fullName:"user-" + id}});
const tick = () => new Promise(resolve => setImmediate(resolve));
let seq = 0;

// The real ES modules run with per-test bindings. No browser, DB or network required.
async function load(name, scope) {
  const key = "e2e07_module_" + ++seq;
  globalThis[key] = scope;
  const body = read("src/services/" + name + ".js")
    .replace(/^import \{ API_BASE_URL \} from "\.\.\/config\/api";/m, 'const API_BASE_URL = "http://127.0.0.1/api";')
    .replace(/^import \{ getAuthToken \} from "\.\/authService";/m, "");
  const js = `const {window, localStorage, fetch${name==="authService"?"":", getAuthToken"}} = globalThis.${key};\n${body}`;
  try {
    return await import("data:text/javascript;base64," + Buffer.from(js).toString("base64"));
  } finally { delete globalThis[key]; }
}

async function client(token = "first") {
  const data = new Map([[userKey, JSON.stringify({id:"unverified"})]]);
  if (token) data.set(tokenKey, token);
  const localStorage = {
    getItem: key => data.get(key) ?? null,
    setItem: (key,v) => data.set(key,v),
    removeItem: key => data.delete(key),
  };
  const handlers = {}, calls = [];
  const scope = {
    localStorage,
    window: { addEventListener(name, fn) {handlers[name] = fn;} },
    fetch: (url, opts) => new Promise(resolve => calls.push({url, opts, resolve})),
  };
  const auth = await load("authService", scope);
  const storage = (key=tokenKey) => handlers.storage({key,storageArea:localStorage});
  const ready = async () => {
    const first = auth.initializeAuthSession();
    calls.at(-1).resolve(me("one"));
    await first;
    assert.equal(auth.getCurrentSessionUser().uid,"one");
  };
  return {auth,data,storage,calls,ready};
}

test("E2E07 cache alone never authenticates a guest", async () => {
  const {auth,calls} = await client("");
  assert.equal(await auth.initializeAuthSession(), null);
  assert.deepEqual(auth.getAuthSnapshot(), {phase:"ready", user:null});
  assert.equal(calls.length, 0);
});

test("E2E07 bootstrap hides stale cache until verified and never writes an old token", async () => {
  const {auth,calls,data} = await client();
  const before = [...data];
  const checking = auth.initializeAuthSession();
  assert.equal(auth.getCurrentSessionUser(), null);
  assert.equal(auth.getAuthToken(), "");
  assert.equal(calls[0].opts.headers.Authorization, "Bearer first");
  calls[0].resolve(me("one"));
  assert.equal((await checking).uid, "one");
  assert.deepEqual([...data],before);
  assert.equal(auth.getAuthToken(), "first");
});

test("E2E07 late successful restore cannot undo logout", async () => {
  const {auth,calls,data,storage} = await client();
  const pending = auth.initializeAuthSession();
  data.clear(); storage(null);
  calls[0].resolve(me("one"));
  assert.equal(await pending,null);
  assert.equal(data.size,0);
  assert.deepEqual(auth.getAuthSnapshot(), {phase:"ready",user:null});
});

for (const status of [200,401,503]) {
  test("E2E07 previous tab response " + status + " cannot replace another account", async () => {
    const {auth,calls,data,storage} = await client();
    const seen = [];
    const stop = auth.subscribeToAuth(user => seen.push(user?.uid));
    const pending = auth.initializeAuthSession();
    data.set(tokenKey,"second"); storage();
    assert.equal(calls[1].opts.headers.Authorization, "Bearer second");
    assert.equal(auth.getCurrentSessionUser(),null);
    calls[1].resolve(me("two")); await tick();
    calls[0].resolve(status===200 ? me("one") : reply(status,{ok:false}));
    await pending; stop();
    assert.equal(data.get(tokenKey),"second");
    assert.equal(auth.getCurrentSessionUser().uid,"two");
    assert.deepEqual(seen.filter(Boolean),["two"]);
  });
}

test("E2E07 only latest restore can publish for a single token", async () => {
  const {auth,calls} = await client();
  const a = auth.initializeAuthSession(), b = auth.initializeAuthSession();
  calls[1].resolve(me("fresh")); await b;
  calls[0].resolve(me("stale")); await a;
  assert.equal(auth.getCurrentSessionUser().uid,"fresh");
});

test("E2E07 a changed token is hidden immediately even before storage event delivery", async () => {
  const {auth,ready,calls,data,storage} = await client();
  await ready();
  data.set(tokenKey,"second");
  assert.equal(auth.getAuthToken(),"");
  assert.equal(auth.getCurrentSessionUser(),null);
  storage(userKey);
  assert.equal(calls.length,1);
  storage();
  assert.equal(auth.getAuthSnapshot().phase,"checking");
  calls.at(-1).resolve(me("two"));await tick();
  assert.equal(auth.getCurrentSessionUser().uid,"two");
});

for (const status of [429,503,200]) {
  test("E2E07 retry after unavailable or incomplete response " + status, async () => {
    const {auth,calls,data} = await client();
    const first = auth.initializeAuthSession();
    calls[0].resolve(reply(status, {ok:status===200}));await first;
    assert.deepEqual(auth.getAuthSnapshot(), {user:null,phase:"unavailable"});
    assert.equal(data.get(tokenKey),"first");
    assert.equal(auth.getAuthToken(),"");
    const retry = auth.revalidateActiveSession();
    calls[1].resolve(me("one"));await retry;
    assert.equal(auth.getCurrentSessionUser().uid,"one");
  });
}

test("E2E07 authenticated 401 clears both cached values even with unreadable body", async () => {
  const {auth,calls,data} = await client();
  const first = auth.initializeAuthSession();
  calls[0].resolve(new Response("invalid",{status:401}));await first;
  assert.equal(data.size,0);
  assert.deepEqual(auth.getAuthSnapshot(), {user:null,phase:"ready"});
});

test("E2E07 active revalidation preserves on outage and clears revoked token", async () => {
  const {auth,calls,data,ready} = await client();
  await ready();
  for (const code of [503,401]) {
    const p = auth.revalidateActiveSession();
    calls.at(-1).resolve(reply(code,{ok:false}));await p;
    assert.equal(data.has(tokenKey),code!==401);
    assert.equal(!!auth.getCurrentSessionUser(),code!==401);
  }
});

test("E2E07 current password validation preserves session while true rejection signs out", async () => {
  const {auth,calls,ready,data} = await client();
  await ready();
  for (const status of [400,401]) {
    const p = auth.changePassword({currentPassword:"bad",newPassword:"abcdefgh1234"});
    calls.at(-1).resolve(reply(status,{ok:false,message:"rejected"}));
    await assert.rejects(p, e=>e.status===status);
    assert.equal(data.has(tokenKey),status===400);
    assert.equal(!!auth.getCurrentSessionUser(),status===400);
  }
});

for (const action of ["logout","password","login"]) {
  test("E2E07 delayed " + action + " response cannot change a different session", async () => {
    const {auth,ready,calls,data} = await client();
    await ready();
    const p = action==="logout" ? auth.logoutUser() : action==="login"
      ? auth.loginWithPhoneAndPassword({phone:"09999999999",password:"test-password"})
      : auth.changePassword({currentPassword:"abc",newPassword:"abcdefgh1234"});
    data.set(tokenKey,"second");
    calls.at(-1).resolve(reply(200,{ok:true,user:{id:"one"},token:"new-first"}));
    await assert.rejects(p,/حساب فعال تغییر/);
    assert.equal(data.get(tokenKey),"second");
    assert.equal(auth.getAuthToken(),"");
  });
}

test("E2E07 account unblocks the returned user's id and preserves the other row", async () => {
  const calls = [];
  const api = await load("trustSafetyService", {
    getAuthToken:()=>"first",
    fetch:async (url,opts)=>{
      calls.push({url,opts});
      return reply(200,{ok:true,users:[{id:"A",maskedPhone:"***"},{userId:"B"}]});
    }
  });
  const rows = await api.getBlockedUsers();
  assert.deepEqual(rows.map(x=>x.userId),["A","B"]);
  await api.unblockUser(rows[0].userId);
  assert.equal(calls[1].opts.method,"DELETE");
  assert.ok(calls[1].url.endsWith("/trust/blocks/A"));
  assert.equal(calls[1].opts.headers.Authorization,"Bearer first");
  assert.deepEqual(rows.filter(x=>x.userId!==rows[0].userId),[{userId:"B"}]);
});

test("E2E07 invalid or conflicting blocked user ids stop before DELETE", async () => {
  for (const users of [[{}],[{id:"a",userId:"b"}],null]) {
    const api = await load("trustSafetyService", {
      getAuthToken:()=>"first",
      fetch:async (_,opts)=>{assert.notEqual(opts.method,"DELETE");return reply(200,{ok:true,users});}
    });
    await assert.rejects(api.getBlockedUsers(), /مسدود/);
  }
});

for (const mode of ["lookup","session","expired","revoked"]) {
  test("E2E07 middleware fails closed for " + mode, async () => {
    const module = {exports:{}};
    const deps = {
      "../utils/token": {verifyToken(){
        if(mode==="expired")throw Object.assign(Error(),{name:"TokenExpiredError"});
        return {authVersion:1,sid:"s",sub:"one"};
      }},
      "../db/pool":{query:async()=>{
        if(mode==="lookup")throw Error("unavailable");
        return {rows:[{id:"one",is_active:true,auth_version:1}]};
      }},
      "../services/session.service":{validSession:async()=>{
        if(mode==="session")throw Error("unavailable");
        return false;
      }},
    };
    runInNewContext(read("backend/src/middleware/auth.middleware.js"),{module,require:key=>deps[key]});
    let status, result;
    const req = {headers:{authorization:"Bearer first"}};
    await module.exports.requireAuth(req,{status(code){status=code;return this;},json(data){result=data;}},()=>assert.fail("unauthorized"));
    assert.equal(status,["expired","revoked"].includes(mode)?401:503);
    assert.equal(result.ok,false);
    assert.equal(req.user,undefined);
  });
}
