import { cityCaption } from "../../shared/match-v2/city-me07.mjs";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import {
  getCategoryLabel,
} from "../utils/matchingEngine";

import { useAgencyFeed } from "../services/useAgencyFeedME06.js";
import { useAgencyNetwork } from "../services/useAgencyNetworkME08.js";
import { buildAgencyDashboardME04 } from "../utils/agencyMatchME04.js";
import { AgencyShell, AgencyPager, AgencySpace, AgencyScore, AgencyReasons, agencyPage } from "./AgencyWorkspaceAG01.jsx";
import "./AgencyWorkspaceAG01.css";
import { API_BASE_URL } from "../config/api";

const TAB_CONFIG = {
  "my-offers": {
    eyebrow: "فایل‌های شما",
    title: "متقاضیان مناسب آگهی‌های شما",
    description:
      "درخواست‌هایی که با فایل‌های ثبت‌شده شما هم‌خوانی دارند.",
    emptyTitle: "فعلاً متقاضی مناسبی برای آگهی‌های شما پیدا نشده",
    emptyText:
      "با ثبت درخواست‌های جدید، فضاجو دوباره فایل‌های شما را بررسی می‌کند.",
  },
  "my-requests": {
    eyebrow: "متقاضیان شما",
    title: "آگهی‌های مناسب متقاضیان شما",
    description:
      "فایل‌هایی که با نیازهای ثبت‌شده شما یا مشتریانتان هم‌خوانی دارند.",
    emptyTitle: "فعلاً آگهی مناسبی برای متقاضیان شما پیدا نشده",
    emptyText:
      "با اضافه‌شدن فایل‌های جدید، نتیجه‌های مناسب در همین بخش دیده می‌شوند.",
  },
  office: {
    eyebrow: "داخل دفتر · رایگان",
    title: "تطبیق داخلی دفتر شما",
    description: "فایل‌های خودتان را با درخواست‌های مشتریان ثبت‌شده در همین حساب مقایسه کنید؛ بدون مصرف سهمیه.",
    emptyTitle: "فعلاً تطبیق داخلی مناسبی پیدا نشده",
    emptyText: "با ثبت فایل و درخواست سازگار در همین حساب، پیشنهادهای داخلی اینجا نمایش داده می‌شوند.",
  },
  network: {
    eyebrow: "شبکه فضاجو",
    title: "فرصت‌های شبکه فضاجو برای شما",
    description:
      "تطبیق‌های ارزشمند بیرون از فایل‌ها و متقاضیان مستقیم شما.",
    emptyTitle: "فعلاً فرصت شبکه‌ای مناسبی آماده نیست",
    emptyText:
      "با رشد آگهی‌ها و درخواست‌های فضاجو، فرصت‌های جدید اینجا نمایش داده می‌شوند.",
  },
};

function faNumber(value) {
  return Number(value || 0).toLocaleString("fa-IR");
}

function getApiBase() {
  return API_BASE_URL;
}

function getAuthToken() {
  return localStorage.getItem("fazajoo_auth_token") || "";
}

function Alternatives({candidates,office,activeTab}) {
  const [open,setOpen]=useState(false);
  return <details className="ag01-alternatives" onToggle={event=>setOpen(event.currentTarget.open)}><summary>فایل‌های پیشنهادی دیگر ({faNumber(candidates.length-1)})</summary>{open && candidates.slice(1).map(candidate => <div className="ag01-alternative" key={candidate.offer.id}><AgencySpace item={candidate.offer} label={office ? "فایل دیگر دفتر شما" : "آگهی پیشنهادی"} kind="offer" canOpen workContact={activeTab === "my-requests"}/><AgencyScore score={candidate.rankIndex} status={candidate.status}/><AgencyReasons reasons={candidate.reasons || []} issues={candidate.issues}/></div>)}</details>;
}

function MatchGroup({ items = [], activeTab, networkState = {} }) {
  const config = TAB_CONFIG[activeTab];
  if (!items.length) return <div className="ag01-empty"><span aria-hidden="true">↔</span><h3>{config.emptyTitle}</h3><p>{config.emptyText}</p></div>;
  return <div className="ag01-list">{items.map(({ request, candidates }) => {
    const first = candidates?.[0];
    if (!first?.offer) return null;
    const { offer, reasons = [], issues = [], status, rankIndex } = first;
    const network = activeTab === "network";
    const unlocked = !network || networkState.isUnlocked(request.id, offer.id);
    const myFile = activeTab === "my-offers";
    const office = activeTab === "office";
    const key = `${request.id}:${offer.id}`;
    return <article className="ag01-pair" key={key}>
      <div className="ag01-pair-head"><span>{getCategoryLabel(request)} · {cityCaption(request) || "شهر ثبت نشده"}</span><AgencyScore score={rankIndex} status={status}/>{network && <span className="ag01-lock" data-open={unlocked}>{unlocked ? "فرصت دریافت‌شده" : "فرصت دریافت‌نشده"}</span>}</div>
      <div className="ag01-compare">
        <AgencySpace item={myFile ? offer : request} label={myFile ? "فایل شما" : network ? "متقاضی شبکه" : "متقاضی شما"} kind={myFile ? "offer" : "wanted"} canOpen={unlocked} workContact={network}/>
        <span className="ag01-connector" aria-hidden="true">↔</span>
        <AgencySpace item={myFile ? request : offer} label={myFile ? "متقاضی مناسب" : network ? "فایل شبکه" : office ? "فایل مناسب دفتر شما" : "بهترین فایل پیشنهادی"} kind={myFile ? "wanted" : "offer"} canOpen={unlocked} workContact={!office}/>
      </div>
      <div className="ag01-pair-foot"><AgencyReasons reasons={reasons} issues={issues}/>{!network && !office && (myFile ? request.ownerIsApprovedAgent : offer.ownerIsApprovedAgent) === true && <Link className="ag01-secondary" to={`/agency/collaboration?spaceId=${encodeURIComponent(myFile ? request.id : offer.id)}`}>بررسی همکاری با همکار</Link>}{network && !unlocked && <button className="ag01-primary" type="button" disabled={Boolean(networkState.unlockingKey) || !networkState.ready || !request.matchRevision || !offer.matchRevision} onClick={() => networkState.unlock(request, offer)}>{networkState.unlockingKey === key ? "در حال دریافت..." : "دریافت فرصت"}</button>}</div>
      {!network && candidates.length > 1 && <Alternatives candidates={candidates} office={office} activeTab={activeTab}/>}
    </article>;
  })}</div>;
}

function AgencyDashboard({ currentUser = null }) {
  const [activeTab, setActiveTab] = useState("my-offers");
  const [page, setPage] = useState(1);
  const { feed, snapshot, parkings, refresh, revalidate, failed, loading } = useAgencyFeed(currentUser?.uid);
  const network = useAgencyNetwork(snapshot,activeTab === "network" ? page : 1);
  const networkBusy = activeTab === "network" && !network.visible;
  const networkQuota = feed?.quota;
  const [networkError, setNetworkError] = useState("");
  const [unlockingKey, setUnlockingKey] = useState("");
  const [purchaseConfig, setPurchaseConfig] = useState(null);
  const [purchaseQuantity, setPurchaseQuantity] = useState(1);
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const [purchaseMessage, setPurchaseMessage] = useState("");
  const [walletBalance, setWalletBalance] = useState(null);
  const [pendingPurchaseKey, setPendingPurchaseKey] = useState(null);

  const loadPurchaseData = async () => {
    try {
      const token = getAuthToken();
      if (!token) return;
      const headers = { Authorization: `Bearer ${token}` };
      const [configResponse, balanceResponse] = await Promise.all([
        fetch(`${getApiBase()}/wallet/network-purchase/config`, { headers, cache: "no-store" }),
        fetch(`${getApiBase()}/wallet/balance`, { headers, cache: "no-store" }),
      ]);
      const configData = await configResponse.json().catch(() => ({}));
      const balanceData = await balanceResponse.json().catch(() => ({}));
      setPurchaseConfig(configResponse.ok && configData.ok ? configData : { enabled: false });
      setWalletBalance(balanceResponse.ok && balanceData.ok ? balanceData.balanceRial : null);
    } catch {
      setPurchaseConfig({ enabled: false });
      setWalletBalance(null);
    }
  };

  useEffect(() => { loadPurchaseData(); }, []);

  const buyNetworkCredits = async () => {
    if (purchaseBusy || !purchaseConfig?.enabled) return;
    const unit = BigInt(purchaseConfig.unitPriceRial);
    const total = unit * BigInt(purchaseQuantity);
    if (walletBalance === null || BigInt(walletBalance) < total) {
      setPurchaseMessage("موجودی کیف پول برای این خرید کافی نیست.");
      return;
    }
    if (!window.confirm(`خرید آزمایشی ${faNumber(purchaseQuantity)} سهمیه با هزینه ${faNumber(total.toString())} ریال تأیید می‌شود؟`)) return;
    const key = pendingPurchaseKey || `ui_${crypto.randomUUID()}`;
    setPendingPurchaseKey(key);
    setPurchaseBusy(true);
    setPurchaseMessage("");
    try {
      const response = await fetch(`${getApiBase()}/wallet/network-purchase`, {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getAuthToken()}` },
        body: JSON.stringify({ quantity: purchaseQuantity, idempotencyKey: key }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) {
        if (response.status === 409) setPendingPurchaseKey(null);
        throw new Error(data.message || "خرید آزمایشی انجام نشد.");
      }
      setPendingPurchaseKey(null);
      setPurchaseMessage(data.alreadyPurchased ? "این خرید قبلاً ثبت شده بود؛ برداشت مجدد انجام نشد." : "خرید آزمایشی با موفقیت ثبت شد.");
      refresh();
      await loadPurchaseData();
    } catch (error) {
      setPurchaseMessage(error.message || "خطا در ثبت خرید. پیش از تلاش دوباره، سوابق کیف پول را بررسی کنید.");
    } finally {
      setPurchaseBusy(false);
    }
  };

  const unlockedKeys = useMemo(
    () =>
      new Set(
        (networkQuota?.unlocked || []).map(
          (item) => `${item.requestSpaceId}:${item.offerSpaceId}`
        )
      ),
    [networkQuota]
  );

  const isNetworkUnlocked = (requestId, offerId) =>
    unlockedKeys.has(`${requestId}:${offerId}`);

  const unlockNetworkOpportunity = async (request, offer) => {
    // Capture the exact rows rendered by this card, never a later feed.
    const { id: requestId, matchRevision: requestRevision } = request;
    const { id: offerId, matchRevision: offerRevision } = offer;
    const key = `${requestId}:${offerId}`;
    try {
      setUnlockingKey(key);
      setNetworkError("");
      const response = await fetch(`${getApiBase()}/agency/network/unlock`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getAuthToken()}`,
        },
        body: JSON.stringify({ requestSpaceId: requestId, offerSpaceId: offerId, requestRevision, offerRevision }),
      });
      const data = await response.json();
      if (!response.ok || !data?.ok) throw new Error(data?.message || "دریافت فرصت انجام نشد.");
      // Re-read quota and opportunities together even after a stale attempt.
    } catch (error) {
      setNetworkError(error.message || "دریافت فرصت انجام نشد.");
    } finally {
      refresh();
      setUnlockingKey("");
    }
  };

  const dashboardData = useMemo(
    () => buildAgencyDashboardME04({ parkings, currentUser }),
    [parkings, currentUser]
  );
  const tabItems = {
    "my-offers": dashboardData.myOfferOpportunities,
    "my-requests": dashboardData.myRequestMatches,
    office: dashboardData.officeMatches,
  };
  const tabCounts = {
    "my-offers": tabItems["my-offers"].length,
    "my-requests": tabItems["my-requests"].length,
    office: tabItems.office.length,
    network: network.total,
  };
  function openTab(key) {
    if (key === activeTab) return;
    setActiveTab(key);
    setPage(1);
    setNetworkError("");
    if (feed) revalidate();
  }

  function openPage(next) {
    // Same render hides the current list and requests a revision check.
    // The worker can prepare the next page, but cannot publish it yet.
    setNetworkError("");
    revalidate();
    setPage(next);
  }

  const activeConfig = TAB_CONFIG[activeTab];
  const displayName =
    currentUser?.displayName ||
    currentUser?.fullName ||
    currentUser?.name ||
    "مشاور فضاجو";

  const visible = loading || failed ? null : activeTab === "network" ?
    network.visible : agencyPage(tabItems[activeTab], page);
  return <AgencyShell active="dashboard" title="میز کار مشاور" subtitle={`سلام ${displayName}؛ فایل‌ها و فرصت‌های مناسب را یکجا مدیریت کنید.`}
    stats={!feed ? [] : [["فایل‌های من", dashboardData.myOffers.length], ["درخواست‌های من", dashboardData.myRequests.length]]}>
    <nav className="ag01-tabs ag01-tabs--office" aria-label="بخش‌های تطبیق مشاور">
      {Object.entries(TAB_CONFIG).map(([key,item]) => <button key={key} type="button" aria-pressed={activeTab === key} onClick={() => openTab(key)}><span><small>{item.eyebrow}</small><strong>{item.title}</strong></span><b>{!feed || tabCounts[key] == null ? "…" : faNumber(tabCounts[key])}</b></button>)}
    </nav>
    <section className="ag01-panel">
      <header className="ag01-section-head"><div><h2>{activeConfig.title}</h2><p>{activeConfig.description}</p></div><button type="button" className="ag01-secondary" onClick={()=>{setNetworkError(""); refresh();}} disabled={loading || !!unlockingKey}>به‌روزرسانی فرصت‌ها</button></header>
      {activeTab === "network" && <>
        <div className="ag01-quota"><div><small>سهمیه فرصت‌های شبکه</small><strong>{networkQuota ? `${faNumber(networkQuota.totalRemaining)} فرصت باقی‌مانده` : failed ? "سهمیه نامشخص" : "در حال دریافت سهمیه..."}</strong><p>{networkQuota ? `${faNumber(networkQuota.freeRemaining)} رایگان${networkQuota.paidRemaining ? ` + ${faNumber(networkQuota.paidRemaining)} خریداری‌شده` : ""}` : "مشاهده خلاصه، سهمیه مصرف نمی‌کند."}</p></div></div>
        <p className="ag01-note">مشاهده خلاصه رایگان است. برای دریافت هر فرصت جدید، ابتدا امکان گفتگوی کاری با هر دو طرف بررسی می‌شود. در صورت تأیید یک سهمیه مصرف می‌شود؛ هر فرصت حداکثر برای سه مشاور قابل دریافت است. ظرفیت و اجازهٔ ارتباط هنگام دریافت دوباره بررسی می‌شوند.</p>
      </>}
              {activeTab === "network" && (
                <details className="ag01-purchase agency-dashboard__quota-purchase">
                  <summary>خرید آزمایشی سهمیه با کیف پول</summary>
                  <p>خرید سهمیه فقط در محیط آزمایشی فعال می‌شود؛ پرداخت بانکی انجام نمی‌شود.</p>
                  {purchaseConfig?.enabled ? (
                    <div className="agency-dashboard__quota-purchase-controls">
                      <label htmlFor="network-purchase-count">تعداد سهمیه</label>
                      <select id="network-purchase-count" value={purchaseQuantity} onChange={(e) => { setPurchaseQuantity(Number(e.target.value)); setPendingPurchaseKey(null); setPurchaseMessage(""); }}>
                        {[1, 3, 5, 10].map((n) => <option key={n} value={n}>{faNumber(n)}</option>)}
                      </select>
                      <span>قیمت هر سهمیه: {faNumber(purchaseConfig.unitPriceRial)} ریال</span>
                      <span>جمع: {faNumber((BigInt(purchaseConfig.unitPriceRial) * BigInt(purchaseQuantity)).toString())} ریال</span>
                      <span>موجودی کیف پول: {walletBalance === null ? "نامشخص" : `${faNumber(walletBalance)} ریال`}</span>
                      <button type="button" disabled={purchaseBusy || walletBalance === null || BigInt(walletBalance) < BigInt(purchaseConfig.unitPriceRial) * BigInt(purchaseQuantity)} onClick={buyNetworkCredits}>
                        {purchaseBusy ? "در حال ثبت..." : "خرید آزمایشی از کیف پول"}
                      </button>
                    </div>
                  ) : <small>خرید تا تعیین قیمت آزمایشی و فعال‌سازی امن در لوکال غیرفعال است.</small>}
                  {purchaseMessage && <p role="status">{purchaseMessage}</p>}
                  <Link to="/wallet">مشاهده کیف پول و سوابق تراکنش‌ها</Link>
                </details>
              )}

      {activeTab === "network" && networkQuota && (networkQuota.matchingVersion !== "ME04" || networkQuota.contactGuard !== "ME05") && <div className="ag01-error" role="alert">نسخه جدید کنترل تطبیق در سرور تأیید نشده است؛ دریافت فرصت موقتاً غیرفعال است.</div>}
      {activeTab === "network" && feed && !feed.allowedStarts[2] && <p role="status">برخی فرصت‌های جدید به‌دلیل محدودیت موقت گفتگو نمایش داده نمی‌شوند. کمی بعد فهرست را به‌روز کنید.</p>}
      {activeTab === "network" && networkError && <div className="ag01-error" role="alert">{networkError}</div>}
      <p className="ag01-note">شاخص رتبه، احتمال موفقیت معامله نیست. موارد نیازمند بررسی در تطبیق‌های شخصی نمایش داده می‌شوند ولی وارد فرصت سهمیه‌دار نمی‌شوند.</p>
      {failed || (activeTab === "network" && network.failed) ? <div className="ag01-error" role="alert">فرصت‌ها تأیید نشدند. به‌روزرسانی فرصت‌ها را بزنید.</div> :
        loading || networkBusy ? <p role="status">در حال بررسی فرصت‌ها…</p> :
        <MatchGroup items={visible.items} activeTab={activeTab} networkState={{ isUnlocked: isNetworkUnlocked, unlock: unlockNetworkOpportunity, unlockingKey, ready: networkQuota?.matchingVersion === "ME04" && networkQuota.contactGuard === "ME05" && networkQuota.totalRemaining > 0 }}/> }
      {activeTab === "network" && networkQuota?.totalRemaining === 0 && <p role="status">سهمیهٔ جدیدی باقی نمانده است. فرصت‌های معتبر قبلی همچنان در دسترس‌اند.</p>}
      {visible && <AgencyPager data={visible} onPage={openPage}/>}
    </section>
  </AgencyShell>;
}

export default AgencyDashboard;
