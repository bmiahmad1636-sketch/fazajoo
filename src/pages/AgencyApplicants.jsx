import { cityCaption } from "../../shared/match-v2/city-me07.mjs";
import { useMemo, useState } from "react";
import { useAgencyFeed } from "../services/useAgencyFeedME06.js";
import { Link } from "react-router-dom";

import {
  getCategoryLabel,
} from "../utils/matchingEngine";

import { scoreAgencyPair, compareAgencyCandidates, offerLookup } from "../utils/agencyMatchME04.js";
import { AgencyShell, AgencyPager, AgencySpace, AgencyScore, AgencyReasons, agencyPage } from "./AgencyWorkspaceAG01.jsx";
import { agencyRequestSummary } from "../utils/agencyRequestSummaryAG01.js";
import "./AgencyWorkspaceAG01.css";
import "./AgencyApplicantsME04B1.css";

function AgencyApplicants({
  currentUser = null,
}) {
  const { parkings, refresh, revalidate, failed, loading } = useAgencyFeed(currentUser?.uid);
  const [page, setPage] = useState(1);
  const [selectedCity, setSelectedCity] =
    useState("");
  const [selectedCategory, setSelectedCategory] =
    useState("");
  const [minimumScore, setMinimumScore] =
    useState(0);

  const myOffers = useMemo(() => {
    if (!currentUser?.uid) {
      return [];
    }

    return parkings.filter(
      (item) =>
        (item.listingType || "offer") !==
          "wanted" &&
        item.status === "active" &&
        item.ownerId === currentUser.uid
    );
  }, [parkings, currentUser]);

  const applicants = useMemo(() => {
    const requests = parkings.filter(
      (item) =>
        item.listingType === "wanted" &&
        item.status === "active" &&
        item.ownerId !== currentUser?.uid &&
        item.agencyNetworkConsent === true &&
        item.ownerIsApprovedAgent === false
    );

    const matchingOffers = offerLookup(myOffers);
    return requests
      .map((request) => {
        const ranked = matchingOffers(request)
          .map((offer) => ({
            offer,
            ...scoreAgencyPair(request, offer),
          }))
          .filter(item => item.status !== "incompatible")
          .sort(compareAgencyCandidates);

        const bestMatch = ranked[0] || null;

        return {
          request,
          bestMatch,
          eligible:
            Boolean(bestMatch?.eligible),
        };
      })
      .sort(
        (a, b) =>
          (b.bestMatch?.rankIndex ?? -1) -
          (a.bestMatch?.rankIndex ?? -1) ||
          String(a.request.id).localeCompare(String(b.request.id), "en")
      );
  }, [parkings, currentUser, myOffers]);

  const cities = useMemo(
    () => [
      ...new Set(
        applicants
          .map((item) =>
            cityCaption(item.request)
          )
          .filter(Boolean)
      ),
    ],
    [applicants]
  );

  const filteredApplicants = useMemo(
    () =>
      applicants.filter((item) => {
        const request = item.request;
        const category =
          request.category || "parking";
        const score =
          item.bestMatch?.rankIndex ?? -1;

        return (
          (!selectedCity ||
            cityCaption(request) === selectedCity) &&
          (!selectedCategory ||
            category === selectedCategory) &&
          (Number(minimumScore || 0) === 0 || score >= Number(minimumScore))
        );
      }),
    [
      applicants,
      selectedCity,
      selectedCategory,
      minimumScore,
    ]
  );

  const matchedCount = applicants.filter(
    (item) => item.eligible
  ).length;

  const categories = [
    { value: "residential", label: "مسکونی" },
    { value: "villa", label: "ویلا" },
    { value: "parking", label: "پارکینگ" },
    { value: "storage", label: "انبار" },
    { value: "warehouse", label: "سوله" },
    { value: "shop", label: "مغازه" },
    { value: "land", label: "زمین" },
    { value: "garden", label: "باغ" },
    { value: "other", label: "سایر فضاها" },
  ];

  const clearFilters = () => {
    setPage(1);
    setSelectedCity("");
    setSelectedCategory("");
    setMinimumScore(0);
  };

  const visible = agencyPage(filteredApplicants, page);
  return <AgencyShell active="applicants" title="متقاضیان فضا" subtitle="متقاضیان مایل به همکاری با مشاوران؛ فایل مناسب خود را پیدا کنید."
    stats={[["درخواست‌ها",applicants.length],["فایل‌های فعال من",myOffers.length],["تطبیق مناسب",matchedCount]]}>
    <section className="ag01-panel">
      <header className="ag01-section-head"><div><h2>جستجوی متقاضیان</h2><p>فیلتر شهر، نوع فضا و حداقل شاخص رتبه</p></div><button type="button" className="ag01-secondary" onClick={refresh} disabled={loading}>به‌روزرسانی متقاضیان</button></header>
      <p className="ag01-note">فقط درخواست‌های کاربران عادی دارای رضایت نمایش داده می‌شوند. شروع گفتگوی کاری از این صفحه نیازمند فایل سازگار دفتر شماست؛ دریافت فرصت شبکه از مسیر اختصاصی آن انجام می‌شود.</p>
      <div className="ag01-filters">
        <label>شهر<select value={selectedCity} onChange={e=>{setSelectedCity(e.target.value);setPage(1);}}><option value="">همه شهرها</option>{cities.map(city=><option key={city} value={city}>{city}</option>)}</select></label>
        <label>نوع فضا<select value={selectedCategory} onChange={e=>{setSelectedCategory(e.target.value);setPage(1);}}><option value="">همه فضاها</option>{categories.map(category=><option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
        <label>حداقل شاخص رتبه<select value={minimumScore} onChange={e=>{setMinimumScore(e.target.value);setPage(1);}}><option value="0">همه نتایج</option><option value="45">۴۵ به بالا</option><option value="60">۶۰ به بالا</option><option value="75">۷۵ به بالا</option><option value="90">۹۰ به بالا</option></select></label>
        <button type="button" className="ag01-secondary" onClick={clearFilters}>پاک‌کردن فیلترها</button>
      </div>
      {failed ? <div className="ag01-error" role="alert">فهرست متقاضیان تأیید نشد. دوباره تلاش کنید.</div> :
        loading ? <p role="status">در حال بررسی متقاضیان…</p> : visible.items.length ? <div className="ag01-list">{visible.items.map(({request,bestMatch,eligible})=>{
        const summary = agencyRequestSummary(request);
        const { area, budget } = summary;
        return <article className="ag01-pair" key={request.id}>
          <div className="ag01-pair-head"><span>{getCategoryLabel(request)} · {cityCaption(request) || "شهر ثبت نشده"}</span>{bestMatch && <AgencyScore score={bestMatch.rankIndex} status={bestMatch.status}/>}</div>
          {bestMatch ? <>
            <div className="ag01-compare"><AgencySpace item={request} kind="wanted" label="درخواست متقاضی" canOpen workContact area={area} budget={budget}/><span className="ag01-connector" aria-hidden="true">↔</span><AgencySpace item={bestMatch.offer} kind="offer" label={eligible ? "بهترین فایل پیشنهادی شما" : "فایل نیازمند بررسی"} canOpen/></div>
            <div className="ag01-pair-foot"><AgencyReasons reasons={bestMatch.reasons} issues={bestMatch.issues}/>{eligible ? <Link className="ag01-primary" to={`/chat/${request.id}?chatType=agency`}>شروع گفتگوی کاری</Link> : <span className="ag01-me04b-status">ابتدا شرایط فایل را تکمیل و بررسی کنید.</span>}</div>
          </> : <div className="ag01-me04b-compact">
            <AgencySpace item={request} kind="wanted" label="درخواست متقاضی" canOpen workContact area={area} budget={budget}/>
            <div className="ag01-me04b-action"><strong>در انتظار فایل مناسب</strong><p>در دفتر شما فایل سازگار پیدا نشد.</p><Link className="ag01-secondary" to="/add-parking">ثبت فایل جدید</Link></div>
          </div>}
          {summary?.description && <details className="ag01-alternatives"><summary>توضیحات درخواست</summary><p>{summary.description}</p></details>}
        </article>;
      })}</div> : <div className="ag01-empty"><span aria-hidden="true">⌕</span><h3>متقاضی مطابق این فیلتر پیدا نشد</h3><p>فیلترها را تغییر دهید یا همه متقاضیان را ببینید.</p><button className="ag01-secondary" type="button" onClick={clearFilters}>نمایش همه متقاضیان</button></div>}
      {!loading && !failed && <AgencyPager data={visible} onPage={next => { revalidate(); setPage(next); }}/> }
    </section>
  </AgencyShell>;
}
export default AgencyApplicants;
