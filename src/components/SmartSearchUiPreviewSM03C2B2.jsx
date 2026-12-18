import React from 'react';
import {createPreviewSession} from '../services/smartSearchUiPreviewSM03C2B2.mjs';
import './SmartSearchUiPreviewSM03C2B2.css';
const messages={idle:'درخواست خود را بنویسید.',loading:'در حال بررسی آزمایشی…',invalid:'درخواست باید بین ۴ تا ۱۰۰۰ نویسه باشد.',auth:'نشست آزمایشی معتبر نیست.',busy:'آزمایش دیگری در حال اجراست؛ دوباره تلاش کنید.',disabled:'مسیر آزمایشی غیرفعال است.',unavailable:'بررسی آزمایشی کامل نشد. نتیجه‌ای نمایش داده نمی‌شود.',clarify:'درخواست نیاز به توضیح روشن‌تر دارد. نوع فضا، شهر و شروط خود را دقیق‌تر بنویسید.',limit:'تعداد آگهی‌ها از ظرفیت آزمایشی بیشتر است. نتیجه ناقص نمایش داده نمی‌شود.'};
const number=n=>n.toLocaleString('fa-IR');
class PreviewForm extends React.Component{
 constructor(props){super(props);this.state={text:'',result:{kind:'idle'}};this.session=null;}
 componentDidMount(){this.session=createPreviewSession({request:(...args)=>this.props.request(...args),emit:result=>this.setState({result})});}
 componentWillUnmount(){this.session.dispose();}
 componentDidUpdate(previous){if(previous.request!==this.props.request){this.session.reset();this.setState({text:''});}}
 render(){const {text,result}=this.state,busy=result.kind==='loading';return <section className="sm03-ui-preview" dir="rtl" aria-label="آزمایش موتور جستجوی فضاجو">
  <div className="sm03-ui-preview__hero"><div><small>فضاجو / محیط آزمایشی مستقل</small><h1>فضای مناسب، نزدیک‌تر از همیشه</h1><p>ارزیابی شروط بیان‌شده؛ بدون ثبت پیگیری، اعلان یا رتبه‌بندی نهایی.</p></div>
  <form onSubmit={event=>{event.preventDefault();this.session.submit(text);}}><label htmlFor="sm03-preview-query">دنبال چه فضایی هستید؟</label><textarea id="sm03-preview-query" rows={3} maxLength={1000} value={text} onChange={event=>{this.session.reset();this.setState({text:event.target.value});}} placeholder="فضای موردنیاز خود را توصیف کنید…" disabled={busy}/><p>نوع فضا، شهر، متراژ و بودجه را در صورت امکان بنویسید.</p><button type="submit" disabled={busy}> {busy?'در حال بررسی…':'بررسی آزمایشی ←'}</button>{busy&&<button type="button" className="sm03-ui-preview__cancel" onClick={()=>this.session.reset()}>انصراف</button>}</form></div>
  <div className="sm03-ui-preview__result" aria-live="polite" aria-busy={busy} data-state={result.kind}>{result.kind==='complete'?<><h2>خلاصه ارزیابی آزمایشی</h2><p>{number(result.scanned)} آگهی در مجموعه بررسی‌شده ارزیابی شد.</p><div className="sm03-ui-preview__counts">{[['matched','سازگار با شروط بیان‌شده'],['review','نیازمند بررسی'],['incompatible','ناسازگار'],['excluded','خارج از دامنه ارزیابی']].map(([key,label])=><div key={key}><strong data-count={key}>{number(result[key])}</strong><span>{label}</span></div>)}</div><p>این خلاصه، رتبه‌بندی یا پیشنهاد قطعی نیست. کارت آگهی و درصد تطبیق نهایی هنوز فعال نشده‌اند.</p></>:<p>{messages[result.kind]||messages.unavailable}</p>}</div>
 </section>;}
}
// Caller supplies a trusted synthetic session key and a stable loopback transport.
// A different session remounts the whole form, discarding query and results.
export default function SmartSearchUiPreviewSM03C2B2({sessionKey,request}){
 if(typeof sessionKey!=='string'||!sessionKey||typeof request!=='function')return null;
 return <PreviewForm key={sessionKey} request={request}/>;
}
