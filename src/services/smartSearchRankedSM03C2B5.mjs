// Local preview only. A trusted host supplies the existing strict card decoder.
const opaque=value=>typeof value==='string' && /^[a-f0-9]{48}$/.test(value);
const failed=()=>({kind:'unavailable'});
const keys='autoNotify,cards,eligible,next,page,previous,rankIndex,state,total,version';

export function decodeRanked(status,data,decodePage) {
  if(status===401)return {kind:'auth'};
  if(status===409)return {kind:'restart'};
  if(status===429)return {kind:'busy'};
  if(status!==200 || !data || Object.getPrototypeOf(data)!==Object.prototype ||
      Object.keys(data).sort().join(',')!==keys || data.version!=='SM03C2B5.1' ||
      data.rankIndex!==null || data.eligible!==false || data.autoNotify!==false)return failed();
  const {cards,state,page,total,previous,next}=data;
  if(!Array.isArray(cards)||!Number.isSafeInteger(total)||total<0 ||
     !Number.isSafeInteger(page)||page<1||page>Math.max(1,Math.ceil(total/6))||
     cards.length!==Math.min(6,total-(page-1)*6)||
     (page>1?!opaque(previous):previous!==null)||
     (page<Math.ceil(total/6)?!opaque(next):next!==null)||
     (next && previous===next))return failed();
  if(state==='needs-clarification' && total===0)return {kind:'clarify'};
  if(state!=='complete'||typeof decodePage!=='function')return failed();
  const parsed=decodePage(cards);
  if(parsed?.kind!=='complete')return failed();
  return {kind:'complete',cards:parsed.cards,page,total,previous,next};
}

export function createRankedRequest({origin,getToken,decodePage,fetchImpl=globalThis.fetch}) {
  const local=new URL(origin);
  if(local.origin!==origin||local.protocol!=='http:'||local.hostname!=='127.0.0.1'||
     !local.port||typeof getToken!=='function'||typeof decodePage!=='function')
    throw new TypeError('Isolated preview host required');
  return async (text,signal,cursor=null)=>{
    if(typeof text!=='string'||text.trim().length<4||text.length>1000 ||
       (cursor!==null&&!opaque(cursor)))return {kind:'invalid'};
    const token=getToken();
    if(typeof token!=='string'||!token||signal?.aborted)return {kind:'auth'};
    try {
      const body={mode:'instant',rawText:text.trim()};
      if(cursor!==null)body.cursor=cursor;
      const response=await fetchImpl(origin+'/on/ranked',{
        method:'POST',credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify(body),signal
      });
      if(signal?.aborted||getToken()!==token)return {kind:'auth'};
      const data=await response.json().catch(()=>null);
      if(signal?.aborted||getToken()!==token)return {kind:'auth'};
      return decodeRanked(response.status,data,decodePage);
    }catch{return failed();}
  };
}
