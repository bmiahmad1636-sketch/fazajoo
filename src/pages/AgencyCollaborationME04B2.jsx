import { onPageReturn } from '../utils/communicationE2E04';
import { cityCaption } from "../../shared/match-v2/city-me07.mjs";
import {useEffect,useMemo,useRef,useState} from 'react';
import {useAgencyFeed} from '../services/useAgencyFeedME06.js';
import {Link,useSearchParams} from 'react-router-dom';
import {AgencyShell,AgencySpace,AgencyScore,AgencyReasons,AgencyPager,agencyPage,agencyNumber} from './AgencyWorkspaceAG01.jsx';
import {collaborationCandidates} from '../utils/agencyCollaborationME04B2.js';
import {getAuthToken} from '../services/authService';
import {API_BASE_URL} from '../config/api';
import {getCategoryLabel} from '../utils/matchingEngine';
import './AgencyWorkspaceAG01.css';
import './AgencyCollaborationME04B2.css';
const tabs=[['opportunities','فرصت‌های همکاری'],['incoming','پیشنهادهای دریافتی'],['outgoing','پیشنهادهای ارسالی'],['accepted','همکاری‌های پذیرفته‌شده'],['ended','سوابق پایان‌یافته']];
const labels={ended:'همکاری پایان‌یافته',pending:'در انتظار پاسخ',accepted:'پذیرفته‌شده',rejected:'رد شده',cancelled:'لغو شده',expired:'منقضی شده'};
async function api(path='', options={}) {
  const token=getAuthToken();
  if (!token) throw new Error('ابتدا وارد حساب شوید.');
  const r=await fetch(`${API_BASE_URL}/agency/collaboration${path}`,{...options,cache:'no-store',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'}});
  const d=await r.json().catch(()=>null);
  if (!r.ok || !d?.ok) throw new Error(d?.message || 'ارتباط با بخش همکاری انجام نشد.');
  return d;
}
const pairKey=(r,o)=>`${r}:${o}`;
export default function AgencyCollaborationME04B2({currentUser}) {
  const actor=currentUser?.uid;
  const {parkings, refresh:refreshFeed, revalidate, failed, loading}=useAgencyFeed(actor);
  const [searchParams,setSearchParams]=useSearchParams();
  const spaceFilter=searchParams.get('spaceId')||'';
  const tabParam=searchParams.get('tab')||'';
  const [tab,setTab]=useState(()=>tabs.some(([key])=>key===tabParam)?tabParam:'opportunities');
  const [autoTab,setAutoTab]=useState(true);
  const [page,setPage]=useState(1);
  const [items,setItems]=useState([]);
  const [loaded,setLoaded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const [problem,setProblem]=useState('');
  const epoch=useRef(0);
  const refreshVersion=useRef(0);
  const running=useRef(false);
  async function refresh(generation=epoch.current) {
    const version=++refreshVersion.current;
    try {
      const data=await api();
      if (generation!==epoch.current || version!==refreshVersion.current) return;
      setItems(data.items||[]);setLoaded(true);setProblem('');
    } catch(e) {if (generation===epoch.current && version===refreshVersion.current){setLoaded(false);setProblem(e.message);}}
  }
  useEffect(()=>{
    const generation=++epoch.current;
    running.current=false;setBusy(false);setItems([]);setLoaded(false);setMessage('');setProblem('');
    refresh(generation);
    const onFocus=()=>{if(!running.current)refresh(generation);};
    const stop=onPageReturn(onFocus);
    return ()=>{epoch.current++;stop();};
  },[actor]);
  const all=useMemo(()=>collaborationCandidates(parkings,actor),[parkings,actor]);
  const known=useMemo(()=>new Set(items.map(p=>pairKey(p.requestId,p.offerId))),[items]);
  const opportunities=all.filter(p=>!known.has(pairKey(p.request.id,p.offer.id))&&(!spaceFilter||[p.request.id,p.offer.id].includes(spaceFilter)));
  const relevant=items.filter(p=>!spaceFilter||[p.requestId,p.offerId].includes(spaceFilter));
  const incoming=relevant.filter(p=>p.incoming&&p.status!=='accepted'&&p.status!=='ended');
  const outgoing=relevant.filter(p=>!p.incoming && p.status!=='accepted' && p.status!=='ended');
  const accepted=relevant.filter(p=>p.status==='accepted');
  const ended=relevant.filter(p=>p.status==='ended');
  useEffect(()=>{setAutoTab(true);setPage(1);setTab(tabs.some(([key])=>key===tabParam)?tabParam:'opportunities');},[spaceFilter,tabParam]);
  useEffect(()=>{
    if(loading||!loaded||!spaceFilter||tabParam||!autoTab)return;
    setTab(incoming.some(p=>p.status==='pending')?'incoming':outgoing.some(p=>p.status==='pending')?'outgoing':accepted.length?'accepted':opportunities.length?'opportunities':incoming.length?'incoming':outgoing.length?'outgoing':ended.length?'ended':'opportunities');
    setAutoTab(false);
  },[loading,loaded,spaceFilter,tabParam,autoTab,incoming,outgoing,accepted,opportunities,ended]);
  const lists={opportunities,incoming,outgoing,accepted,ended};
  const visible=agencyPage(lists[tab],page);
  async function act(path,body,success) {
    if (running.current || !loaded) return;
    const generation=epoch.current;
    running.current=true;setBusy(true);setProblem('');setMessage('');
    try {
      await api(path,{method:'POST',body:JSON.stringify(body)});
      if(generation!==epoch.current)return;
      setMessage(success);
      await refresh(generation);
    } catch(e) {
      if(generation===epoch.current){setProblem(e.message); await refresh(generation);if(generation===epoch.current)setProblem(e.message);}
    } finally {if(generation===epoch.current){running.current=false;setBusy(false);refreshFeed();}}
  }
  return <AgencyShell active="collaboration" title="همکاری با مشاوران" subtitle="فایل و متقاضی سازگار، همکاری با رضایت دوطرفه و بدون مصرف سهمیه" stats={[["فرصت همکاری",loaded?opportunities.length:0],["پیشنهاد در انتظار شما",incoming.filter(p=>p.status==='pending').length],["همکاری پذیرفته‌شده",accepted.length]]}>
    <section className="ag01-panel me04b2-collaboration">
      <header className="ag01-section-head"><div><h2>همکاری حرفه‌ای دفاتر</h2><p>برای هر زوج فایل و متقاضی یک پیشنهاد؛ بعد از پذیرش همکار، گفتگو برقرار می‌شود.</p></div><button type="button" className="ag01-secondary" disabled={busy} onClick={()=>{refresh();refreshFeed();}}>به‌روزرسانی</button></header>
      <p className="ag01-note">فقط فایل‌های فعال دو مشاور تأییدشده که گزینه اجازه ارتباط مشاوران را فعال کرده‌اند، قابل پیشنهاد هستند. برای شروع همکاری سهمیه‌ای مصرف نمی‌شود. پیشنهاد بی‌پاسخ پس از ۱۴ روز منقضی می‌شود و برای همان زوج امکان ارسال مجدد وجود ندارد.</p>
      {spaceFilter&&<p className="ag01-note">فقط پیشنهادهای مرتبط با آگهی انتخابی نمایش داده می‌شوند. <button type="button" className="ag01-secondary" onClick={()=>setSearchParams({})}>نمایش همه همکاری‌ها</button></p>}
      <nav className="me04b2-tabs" aria-label="بخش‌های همکاری">{tabs.map(([key,label])=><button type="button" key={key} aria-pressed={tab===key} onClick={()=>{if(key==="opportunities")refreshFeed();setAutoTab(false);setTab(key);setPage(1);}}>{label} <b>{agencyNumber(loaded?lists[key].length:0)}</b></button>)}</nav>
      {problem&&<p className="ag01-error" role="alert">{problem}</p>}{message&&<p className="me04b2-success" role="status">{message}</p>}
      {tab==='opportunities' && failed ? <div className="ag01-error" role="alert">فرصت‌های همکاری تأیید نشدند. به‌روزرسانی را بزنید.</div> :
       tab==='opportunities' && loading ? <p role="status">در حال بررسی فرصت‌های همکاری…</p> : !loaded?<div className="ag01-empty"><p>{problem?'دریافت اطلاعات همکاری انجام نشد.':'در حال دریافت اطلاعات همکاری…'}</p></div>:!visible.items.length?<div className="ag01-empty"><h3>{tab==='opportunities'?'فعلاً فرصت همکاری سازگار ندارید.':'در این بخش پیشنهادی وجود ندارد.'}</h3><p>{tab==='opportunities'?'فایل‌ها و درخواست‌های فعال دفتر خود و اجازه ارتباط مشاوران را بررسی کنید.':'پیشنهادهای ثبت‌شده پس از به‌روزرسانی اینجا نمایش داده می‌شوند.'}</p>{tab==='opportunities'&&<Link to="/my-parkings">مدیریت فایل‌های من</Link>}</div>:<div className="ag01-list">
      {tab==='opportunities'?visible.items.map(p=><article className="ag01-pair" key={pairKey(p.request.id,p.offer.id)}>
        <div className="ag01-pair-head"><span>{getCategoryLabel(p.request)} · {cityCaption(p.request)}</span><AgencyScore score={p.rankIndex} status={p.status}/></div>
        <div className="ag01-compare"><AgencySpace item={p.request} label={p.request.ownerId===actor?'متقاضی شما':'متقاضی همکار'} kind="wanted" canOpen workContact={p.request.ownerId!==actor}/><span className="ag01-connector" aria-hidden="true">↔</span><AgencySpace item={p.offer} label={p.offer.ownerId===actor?'فایل شما':'فایل همکار'} kind="offer" canOpen workContact={p.offer.ownerId!==actor}/></div>
        <div className="ag01-pair-foot"><AgencyReasons reasons={p.reasons}/><button type="button" className="ag01-primary" disabled={busy} onClick={()=>act('',{requestId:p.request.id,offerId:p.offer.id},'پیشنهاد همکاری ارسال شد.')}>ارسال پیشنهاد همکاری</button></div>
      </article>):visible.items.map(p=><article className="ag01-pair" key={p.id}>
        <div className="ag01-pair-head"><span>{p.city || ''}</span><span className="me04b2-status" data-state={p.status}>{labels[p.status]||p.status}</span></div>
        {p.status==='ended' ? (
          <div className="ag01-note">
            <p>همکاری قبلاً پذیرفته شده بود. یکی از طرفین یا آگهی‌های مرتبط دیگر در دسترس نیست.</p>
            <p>پذیرش در {new Date(p.decidedAt).toLocaleString('fa-IR')} · پایان در {new Date(p.endedAt).toLocaleString('fa-IR')}</p>
            <small>شناسهٔ سابقه <bdi>{p.id}</bdi></small>
          </div>
        ) : !p.available ? (
          <p className="ag01-note">یکی از آگهی‌های این پیشنهاد فعلاً در دسترس نیست.</p>
        ) : <div className="ag01-compare"><AgencySpace item={{id:p.requestId,title:p.requestTitle,city:p.city}} label="متقاضی" kind="wanted" canOpen workContact={!parkings.some(s=>s.id===p.requestId && s.ownerId===actor)}/><span className="ag01-connector" aria-hidden="true">↔</span><AgencySpace item={{id:p.offerId,title:p.offerTitle,city:p.city}} label="فایل عرضه" kind="offer" canOpen workContact={!parkings.some(s=>s.id===p.offerId && s.ownerId===actor)}/></div>}
        <div className="me04b2-actions">{p.status==='pending'&&(p.incoming?<><button className="ag01-primary" type="button" disabled={busy||!p.available} onClick={()=>act(`/${p.id}/decision`,{action:'accept'},'همکاری پذیرفته شد. از بخش همکاری‌های پذیرفته‌شده گفتگو را باز کنید.')}>پذیرش همکاری</button><button className="ag01-secondary" type="button" disabled={busy} onClick={()=>act(`/${p.id}/decision`,{action:'reject'},'پیشنهاد رد شد.')}>رد پیشنهاد</button></>:<button className="ag01-secondary" type="button" disabled={busy} onClick={()=>act(`/${p.id}/decision`,{action:'cancel'},'پیشنهاد لغو شد.')}>لغو پیشنهاد</button>)}{p.status==='accepted'&&p.chatId&&<Link className="ag01-primary" to={`/chat/${p.requestId}?conversationId=${p.chatId}&chatType=agency`}>ورود به گفتگوی کاری</Link>}</div>
      </article>)}
      </div>}
      {loaded && (tab !== "opportunities" || (!loading && !failed)) &&
        <AgencyPager data={visible} onPage={next => {
          if (tab === "opportunities") revalidate();
          setPage(next);
        }}/>}
    </section>
  </AgencyShell>;
}
