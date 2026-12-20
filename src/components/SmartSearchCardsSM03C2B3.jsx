import React from 'react';
import {categories,periods,terms} from '../services/smartSearchCardsSM03C2B3.mjs';
import './SmartSearchCardsSM03C2B3.css';

const number=n=>n.toLocaleString('fa-IR');
const pageSize=6;
const messages={
  idle:'', loading:'در حال بررسی آگهی‌ها…', invalid:'بین ۴ تا ۱۰۰۰ نویسه بنویسید.',
  auth:'نشست آزمایشی معتبر نیست.', busy:'بررسی دیگری در حال اجراست. دوباره تلاش کنید.',
  unavailable:'بررسی آگهی‌ها کامل نشد. دوباره تلاش کنید.',
  clarify:'نوع فضا، شهر و شرایط موردنظرتان را روشن‌تر بنویسید.',
  limit:'تعداد آگهی‌های این دسته از ظرفیت پیش‌نمایش بیشتر است. نتیجهٔ ناقص نمایش داده نمی‌شود.'
};

function Photo({photo}) {
  const [failed,setFailed]=React.useState(false);
  if (photo && !failed) return <img alt="" width="192" height="108" decoding="async"
    referrerPolicy="no-referrer" src={'data:image/png;base64,'+photo} onError={()=>setFailed(true)}/>;
  return <div className="fjc3-blank">
    <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round">
      <rect x="3" y="5" width="26" height="22" rx="4"/><circle cx="11" cy="12" r="2.5"/>
      <path d="m4 23 7-5 5 4 6-8 7 9"/>
    </svg>
    تصویر در دسترس نیست
  </div>;
}

function Space({card}) {
  const rows=[];
  if (card.deposit) rows.push(['ودیعه',card.deposit]);
  if (card.rate) rows.push(['اجارهٔ '+periods[card.unit],card.rate]);
  if (card.hold) rows.push(['ضمانت',card.hold]);
  return <article className="fjc3-card">
    <div className="fjc3-visual"><Photo photo={card.photo}/></div>
    <div className="fjc3-body">
      <h3>{categories[card.category]} در {card.city}</h3>
      <div className="fjc3-meta">
        {card.area && <span>{number(card.area)} مترمربع</span>}
        {card.term && <span>{terms[card.term]}</span>}
      </div>
      {rows.length ? <dl>{rows.map(([label,amount])=><div key={label}>
        <dt>{label}</dt><dd><bdi>{number(amount)}</bdi> ریال</dd>
      </div>)}</dl> : <p className="fjc3-missing">مبلغ قابل تأیید نیست</p>}
    </div>
  </article>;
}

function Results({cards}) {
  const [page,setPage]=React.useState(0);
  const title=React.useRef(null);
  const pages=Math.ceil(cards.length/pageSize);
  if (!cards.length) return <p role="status">برای این جستجو آگهی قابل نمایشی پیدا نشد.</p>;
  const change=next=>{setPage(next);title.current?.focus();};
  return <>
    <div className="fjc3-heading">
      <h2 tabIndex="-1" ref={title}>{number(cards.length)} آگهی سازگار</h2>
      <span>ترتیب نمایش بیانگر رتبه نیست</span>
    </div>
    <div key={page} className="fjc3-grid">
      {cards.slice(page*pageSize,page*pageSize+pageSize).map((card,i)=><Space key={i} card={card}/>)}
    </div>
    {pages>1 && <nav aria-label="صفحه‌های نتیجه">
      <button type="button" disabled={!page} onClick={()=>change(page-1)}>قبلی</button>
      <span aria-live="polite">صفحهٔ {number(page+1)} از {number(pages)}</span>
      <button type="button" disabled={page+1>=pages} onClick={()=>change(page+1)}>بعدی</button>
    </nav>}
  </>;
}

// The isolated host injects the tested cancellable session implementation.
// A new session key remounts the entire subtree, including all images.
class CardForm extends React.Component {
  constructor(props) {
    super(props);
    this.state={text:'',result:{kind:'idle'}};
  }
  componentDidMount() {
    this.session=this.props.createSession({
      request:(...args)=>this.props.request(...args),
      emit:result=>this.setState({result})
    });
  }
  componentWillUnmount(){this.session.dispose();}
  componentDidUpdate(previous) {
    if (previous.request!==this.props.request) {
      this.session.reset();
      this.setState({text:''});
    }
  }
  render() {
    const {text,result}=this.state;
    const busy=result.kind==='loading';
    return <section className="fjc3" lang="fa" dir="rtl" aria-label="پیش‌نمایش جستجوی فضاجو">
      <header>
        <span className="fjc3-tag">فضاجو · پیش‌نمایش آزمایشی</span>
        <h1>دنبال چه فضایی هستید؟</h1>
        <form onSubmit={e=>{e.preventDefault();this.session.submit(text);}}>
          <textarea aria-label="درخواست شما" rows={2} maxLength={1000} value={text} disabled={busy}
            onChange={e=>{this.session.reset();this.setState({text:e.target.value});}}
            placeholder="نوع فضا، شهر و شرایط موردنظرتان را بنویسید"/>
          {busy ? <button type="button" onClick={()=>this.session.reset()}>انصراف</button>
            : <button type="submit">برام پیدا کن</button>}
        </form>
      </header>
      <div className="fjc3-results" data-state={result.kind} aria-busy={busy}>
        {result.kind==='complete' ? <Results cards={result.cards}/> :
          <div role="status">{messages[result.kind]}</div>}
      </div>
    </section>;
  }
}
export default function CardsPreview({sessionKey,createSession,request}) {
  if (!sessionKey || typeof createSession!=='function' || typeof request!=='function') return null;
  return <CardForm key={sessionKey} request={request} createSession={createSession}/>;
}

// The independent ranking preview reuses the same non-interactive card.
export {Space};
