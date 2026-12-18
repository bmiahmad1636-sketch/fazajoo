import cities from '../data/iran-cities-official-1404.json' with {type:'json'};

export const categories=Object.freeze({
  parking:'پارکینگ',storage:'انبار',warehouse:'سوله و کارگاه',shop:'مغازه و فضای تجاری',
  land:'زمین',residential:'فضای مسکونی',villa:'ویلا',garden:'باغ',other:'سایر فضاها'
});
export const periods=Object.freeze({
  hour:'ساعتی',day:'روزانه',night:'شبانه',week:'هفتگی',month:'ماهانه',year:'سالانه',season:'فصلی'
});
export const terms=Object.freeze({short:'کوتاه‌مدت',long:'بلندمدت',seasonal:'فصلی'});
const official=new Set(cities.map(city=>city.name));
const exact=(obj,keys)=>obj!==null && typeof obj==='object' && !Array.isArray(obj) &&
  Object.getPrototypeOf(obj)===Object.prototype && Object.keys(obj).length===keys.length &&
  keys.every(k=>Object.hasOwn(obj,k));
const amount=n=>n===null || (Number.isSafeInteger(n) && n>0);
const validPhoto=value=>{
  if (value===null) return true;
  if (typeof value!=='string' || value.length>16384 || value.length%4 ||
      !/^[a-zA-Z0-9+/]+={0,2}$/.test(value)) return false;
  try {
    const bytes=atob(value);
    if (bytes.length<58 || btoa(bytes)!==value) return false;
    const u32=i=>((bytes.charCodeAt(i)*256+bytes.charCodeAt(i+1))*256+
      bytes.charCodeAt(i+2))*256+bytes.charCodeAt(i+3);
    return bytes.slice(0,8)==='\x89PNG\r\n\x1a\n' && u32(8)===13 && bytes.slice(12,16)==='IHDR' &&
      u32(16)===192 && u32(20)===108 && bytes.slice(24,29)==='\x08\x02\0\0\0' &&
      bytes.slice(37,41)==='IDAT' && u32(33)+57===bytes.length &&
      bytes.endsWith('\0\0\0\0IEND\xaeB\x60\x82');
  } catch { return false; }
};

function validCard(card) {
  return exact(card,['category','city','area','term','rate','unit','deposit','hold','photo']) &&
    typeof card.category==='string' && Object.hasOwn(categories,card.category) && official.has(card.city) &&
    (card.area===null || (Number.isFinite(card.area) && card.area>0 && card.area<1e10)) &&
    (card.term===null || (typeof card.term==='string' && Object.hasOwn(terms,card.term))) &&
    [card.rate,card.deposit,card.hold].every(amount) &&
    (card.rate===null ? card.unit===null : (typeof card.unit==='string' && Object.hasOwn(periods,card.unit))) &&
    validPhoto(card.photo);
}
const unavailable=()=>({kind:'unavailable'});
export function decodeCards(status,body) {
  if (status===401) return {kind:'auth'};
  if (status===429) return {kind:'busy'};
  if (status!==200 || !exact(body,['version','state','eligible','autoNotify','rankIndex','cards']) ||
      body.version!=='SM03C2B3.1' || body.eligible!==false || body.autoNotify!==false ||
      body.rankIndex!==null || !Array.isArray(body.cards) || body.cards.length>100) return unavailable();
  if (body.state==='needs-clarification' && !body.cards.length) return {kind:'clarify'};
  if (body.state==='scan-limit-reached' && !body.cards.length) return {kind:'limit'};
  if (body.state!=='complete' || !body.cards.every(validCard)) return unavailable();
  return {kind:'complete',cards:body.cards};
}

export function createCardRequest({origin,getToken,fetchImpl=globalThis.fetch}) {
  const local=new URL(origin);
  if (local.origin!==origin || local.protocol!=='http:' || local.hostname!=='127.0.0.1' ||
      !local.port || typeof getToken!=='function') throw new TypeError('isolated origin required');
  return async (text,signal)=>{
    if (typeof text!=='string' || text.trim().length<4 || text.length>1000) return {kind:'invalid'};
    const token=getToken();
    if (typeof token!=='string' || !token || signal?.aborted) return {kind:'auth'};
    try {
      const response=await fetchImpl(origin+'/on/cards',{
        method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({mode:'instant',rawText:text.trim()}),signal
      });
      if (signal?.aborted || getToken()!==token) return {kind:'auth'};
      const data=await response.json();
      if (signal?.aborted || getToken()!==token) return {kind:'auth'};
      return decodeCards(response.status,data);
    } catch { return unavailable(); }
  };
}
