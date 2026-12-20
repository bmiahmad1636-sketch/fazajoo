import React from 'react';

const number=n=>n.toLocaleString('fa-IR');
const messages={
  idle:'',loading:'در حال بررسی و مرتب‌سازی آگهی‌ها…',
  invalid:'بین ۴ تا ۱۰۰۰ نویسه بنویسید.',auth:'نشست آزمایشی معتبر نیست.',
  busy:'بررسی دیگری در حال اجراست. کمی بعد دوباره تلاش کنید.',
  unavailable:'بررسی آگهی‌ها کامل نشد. دوباره تلاش کنید.',
  restart:'نتایج تغییر کرده‌اند یا زمان مرور تمام شده. دوباره «برام پیدا کن» را بزنید.',
  clarify:'نوع فضا، شهر و شرایط موردنظرتان را روشن‌تر بنویسید.'
};

class RankedForm extends React.Component {
  constructor(props) {
    super(props);
    this.state={text:'',result:{kind:'idle'}};
    this.title=React.createRef();
    this.cursor=null;
  }
  componentDidMount(){
    this.session=this.props.createSession({
      request:(text,signal)=>this.props.request(text,signal,this.cursor),
      emit:result=>this.setState({result})
    });
  }
  componentWillUnmount(){this.session.dispose();}
  componentDidUpdate(previous,oldState){
    if(previous.request!==this.props.request){
      this.session.reset();
      this.setState({text:''});
    }else if(oldState.result.kind==='loading'&&this.state.result.kind==='complete'){
      this.title.current?.focus();
    }
  }
  search(cursor=null){
    if(this.state.result.kind==='loading')return;
    this.cursor=cursor;
    this.session.submit(this.state.text);
  }
  render(){
    const {Space}=this.props;
    const {text,result}=this.state;
    const busy=result.kind==='loading';
    const {kind,cards,total,page,next,previous}=result;
    return <section className="fjc3" lang="fa" dir="rtl" aria-label="پیش‌نمایش جستجوی فضاجو">
      <header>
        <span className="fjc3-tag">فضاجو · پیش‌نمایش آزمایشی</span>
        <h1>دنبال چه فضایی هستید؟</h1>
        <form onSubmit={e=>{e.preventDefault();this.search();}}>
          <textarea aria-label="درخواست شما" rows={2} maxLength={1000} value={text} disabled={busy}
            onChange={e=>{this.session.reset();this.setState({text:e.target.value});}}
            placeholder="نوع فضا، شهر و شرایط موردنظرتان را بنویسید"/>
          {busy ? <button type="button" key="cancel" onClick={()=>this.session.reset()}>انصراف</button>
            : <button type="submit" key="start">برام پیدا کن</button>}
        </form>
      </header>
      <div className="fjc3-results" data-state={kind} aria-busy={busy} data-page={page}>
        {kind!=='complete'?<div role="status">{messages[kind]}</div>:
          total===0?<p role="status">برای این جستجو آگهی قابل نمایشی پیدا نشد.</p>:<>
            <div className="fjc3-heading">
              <h2 tabIndex="-1" ref={this.title}>{number(total)} آگهی سازگار</h2>
              <span>به‌ترتیب ترجیح‌های شما، نزدیکی به متراژ دلخواه و تازگی آگهی</span>
            </div>
            <div key={page} className="fjc3-grid">
              {cards.map((card,i)=><Space key={i} card={card}/>)}
            </div>
            {total>6 && <nav aria-label="صفحه‌های نتیجه">
              <button type="button" disabled={!previous} onClick={()=>this.search(previous)}>قبلی</button>
              <span aria-live="polite">صفحهٔ {number(page)} از {number(Math.ceil(total/6))}</span>
              <button type="button" disabled={!next} onClick={()=>this.search(next)}>بعدی</button>
            </nav>}
          </>}
      </div>
    </section>;
  }
}

export default function Ranked({sessionKey,createSession,request,Space}) {
  if(!sessionKey||![createSession,request,Space].every(f=>typeof f==='function'))return null;
  return <RankedForm key={sessionKey} request={request} createSession={createSession} Space={Space}/>;
}
