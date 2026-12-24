import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { publicPage, toFooterContent } from "../utils/siteContentCMS01";
import { resolveFooterContent } from "../config/footerContent";
import "./RegistrationPolicy.css";

function Reader({ page, onClose, contacts }) {
  const ref = useRef(null);
  useEffect(() => {
    const node = ref.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog ref={ref} className="registration-reader" dir="rtl" aria-labelledby="reader-title"
      onCancel={event => { event.preventDefault(); onClose(); }}>
      <header>
        <h2 id="reader-title">{page.label}</h2>
        <button type="button" onClick={onClose}>بازگشت به فرم</button>
      </header>
      <section tabIndex={0} aria-label={page.label}>
        <div>{page.body}</div>
        {contacts.map(item => (
          <p key={item.id}>{item.label} <a dir="ltr" href={item.href}>{item.value}</a></p>
        ))}
      </section>
    </dialog>
  );
}

export default function RegistrationPolicy({ source, consent, retry }) {
  const { hash, state } = useLocation();
  const navigate = useNavigate();
  const content = source?.content;
  const terms = publicPage(content, "terms");
  const privacy = publicPage(content, "privacy");
  const support = publicPage(content, "contact");
  const contacts = resolveFooterContent({content:toFooterContent(content)}).contacts.filter(item => item.href);
  const pages = [terms, privacy, support].filter(Boolean);
  const page = pages.find(item => hash === "#" + item.id);

  function open(event, item) {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (typeof HTMLDialogElement === "undefined" || !HTMLDialogElement.prototype.showModal) return;
    event.preventDefault();
    navigate("#" + item.id, { state:{ policyReader:true }, preventScrollReset:true });
  }

  function close() {
    if (state?.policyReader) navigate(-1);
    else navigate({hash:""}, {replace:true});
  }

  function link(item, label) {
    return <a href={item.path} target="_blank" rel="noopener noreferrer"
      onClick={event => open(event, item)}>{label}</a>;
  }

  if (!source) return <div className="signup-policy" role="status">در حال دریافت قوانین و حریم خصوصی…</div>;

  return (
    <div className="signup-policy">
      {terms && privacy && source.registrationVersion ? (
        <div className="register-rules">
          {consent}
          <span id="signup-consent-text">
            {link(terms, "قوانین استفاده")} و {link(privacy, "حریم خصوصی")}
            <label htmlFor="signup-consent"> فضاجو را می‌پذیرم.</label>
          </span>
        </div>
      ) : (
        <div className="signup-policy-wait" role="status">
          <span>{source.failed ? "دریافت قوانین و حریم خصوصی انجام نشد." :
            "ثبت‌نام تا انتشار قوانین و حریم خصوصی در دسترس نیست."}</span>
          <button type="button" onClick={retry}>تلاش دوباره</button>
        </div>
      )}
      {support ? link(support,"تماس با پشتیبانی") : contacts.map(item =>
        <a key={item.id} href={item.href}>{item.label}</a>
      )}
      {page && <Reader key={page.id} page={page} onClose={close}
        contacts={page.id === "contact" ? contacts : []} />}
    </div>
  );
}
