import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { getCurrentSessionUser, subscribeToAuth } from "../services/authService";
import {
  createOrGetChat,
  getChat,
  getMessages,
  getChatLegalStatus,
  markChatRead,
  sendMessage,
  deleteMessageForAll,
  deleteMessageForMe,
  subscribeChat,
} from "../services/chatService";
import ChatMessage from "../components/chat/ChatMessage";
import TrustSafetyActions from "../components/TrustSafetyActions";
import { unblockUser } from "../services/trustSafetyService";
import { showInSiteAlert, showInSiteConfirm } from "../utils/inSiteDialog";
import { canVisitListing, sameConversation, onPageReturn } from "../utils/communicationE2E04";
import { beginSubmission, confirmed, retryMessage } from "../utils/submissionE2E08";
import { createTimeline, watchVisibleMessages } from "../utils/chatTimelineE2E08";
import "./Chat.css";

function Chat({ parkings = [] }) {
  const { parkingId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedConversationId = searchParams.get("conversationId") || "";
  const requestedChatType = searchParams.get("chatType") === "agency" ? "agency" : "personal";
  const [user, setUser] = useState(() => getCurrentSessionUser());
  const [chat, setChat] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [messageText, setMessageText] = useState("");
  const [sending, setSending] = useState(false);
  const [deletingMessageId, setDeletingMessageId] = useState(null);
  const [sendError, setSendError] = useState("");
  const [chatBlocked, setChatBlocked] = useState(false);
  const [introPending, setIntroPending] = useState(false);
  const [chatBlockMessage, setChatBlockMessage] = useState("");
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [unblocking, setUnblocking] = useState(false);
  const messagesRef = useRef(null);
  const timeline = useRef(null);
  const submission = useRef(null);
  const busy = useRef(false);
  const [disconnected, setDisconnected] = useState(false);
  const [loadedScope, setLoadedScope] = useState("");
  const parking = useMemo(
    () => parkings.find((item) => String(item.id) === String(parkingId)),
    [parkings, parkingId]
  );
  const userId = user?.backendId || user?.id || user?.uid || "";
  const isOwner = Boolean(parking?.ownerId && userId === parking.ownerId);
  const scope = JSON.stringify([userId, parkingId, requestedConversationId, requestedChatType]);
  const canStart = Boolean(requestedConversationId || parking || requestedChatType === "agency");
  const ownerStarting = !requestedConversationId && isOwner;
  const awaitingReply = introPending && chat?.requesterId === userId;

  useEffect(() => subscribeToAuth(setUser), []);

  useEffect(() => {
    let active = true;

    setChat(null);
    setMessages([]);
    setLoading(true);
    setError("");
    setLoadedScope(scope);
    setDisconnected(false);
    setSending(false);
    setDeletingMessageId(null);
    busy.current = false;
    submission.current = null;
    setMessageText("");
    setSendError("");
    setChatBlocked(false);
    setBlockedByMe(false);
    const prepare = async () => {
      if (!userId) {
        if (active) {
          setLoading(false);
          setError("برای گفتگو ابتدا وارد حساب شوید.");
        }
        return;
      }

      try {
        let nextChat;

        if (requestedConversationId) {
          nextChat = await getChat(requestedConversationId);
          if (String(nextChat.parkingId).toLowerCase() !== parkingId.toLowerCase()) {
            throw new Error("این گفتگو به آگهی انتخاب‌شده تعلق ندارد.");
          }
        }
        else {
          // New work matches can arrive before App refreshes its public list.
          // createOrGetChat re-checks status, owner and work admission server-side.
          if (!canStart) throw new Error("آگهی پیدا نشد.");
          if (ownerStarting) throw new Error("برای پاسخ به متقاضی، گفتگو را از بخش «گفتگوهای من» باز کنید.");
          nextChat = await createOrGetChat(parkingId, requestedChatType);
          if (!active) return;
          if (String(nextChat.parkingId).toLowerCase() !== parkingId.toLowerCase()) {
            navigate(`/chat/${encodeURIComponent(nextChat.parkingId)}?conversationId=${encodeURIComponent(nextChat.id)}&chatType=agency`, {replace:true});
            return;
          }
          setSearchParams(
            {
              conversationId: nextChat.id,
              ...(nextChat.chatType === "agency" ? { chatType: "agency" } : {}),
            },
            { replace: true }
          );
          return;
        }

        if (!active) return;
        setChat(nextChat);
        setIntroPending(nextChat.introPending === true);
      } catch (e) {
        if (active) {
          setChat(null);
          setMessages([]);
          setError(e.message || "آماده‌سازی گفتگو انجام نشد.");
          setLoading(false);
        }
      }
    };

    prepare();
    return () => {
      active = false;
    };
  }, [userId, parkingId, requestedConversationId, requestedChatType, canStart, ownerStarting, scope, setSearchParams, navigate]);

  useEffect(() => {
    if (!chat?.id || loadedScope !== scope || !requestedConversationId) return undefined;
    let active = true;
    const stream = createTimeline(chat.id, setMessages);
    timeline.current = stream;
    let fetching = false, again = false, retry, ready = false, joined = false, controller;
    // A GET made before admission may miss messages. Sync once more only after
    // the server confirms room membership, and never race two snapshots.
    async function sync() {
      if (!active) return;
      if (fetching) { again = true; return; }
      fetching = true;
      clearTimeout(retry);
      const start = stream.begin();
      controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const rows = await getMessages(chat.id, controller.signal);
        if (!active) return;
        stream.history(start, rows);
        ready = true;
        setLoading(false);
        setError("");
        setDisconnected(!joined);
      } catch (e) {
        if (!active) return;
        if ([401,403,404].includes(e.status)) {
          setMessages([]);
          setChat(null);
          setError(e.message);
          setLoading(false);
          again = false;
          return;
        }
        if (!ready) {
          setError("ارتباط با گفتگو برقرار نشد. در حال تلاش مجدد…");
          setLoading(false);
        }
        setDisconnected(true);
        retry = setTimeout(sync, 4500);
      } finally {
        clearTimeout(timeout);
        fetching = false;
        if (again && active) { again = false; void sync(); }
      }
    }
    let statusVersion = 0;
    const refreshLegalStatus = async () => {
      const version = ++statusVersion;
      try {
        const status = await getChatLegalStatus(chat.id);
        if (!active || version !== statusVersion) return;
        setIntroPending(status.introPending === true);
        setBlockedByMe(Boolean(status.blockedByMe));

        if (
          status.globalBlocked ||
          status.chatBlocked ||
          status.pairBlocked ||
          status.moderationBlocked ||
          status.blockedByMe ||
          status.blockedMe
        ) {
          setChatBlocked(true);

          if (status.globalBlocked) {
            setChatBlockMessage("ارسال پیام در فضاجو به دستور مقام قضایی موقتاً غیرفعال است.");
          } else if (status.chatBlocked) {
            setChatBlockMessage("ارسال پیام در این گفتگو به دستور مقام قضایی موقتاً غیرفعال است.");
          } else if (status.pairBlocked) {
            setChatBlockMessage("ارتباط بین شما و این کاربر به تصمیم مدیریت فضاجو محدود شده است. در حال حاضر امکان شروع یا ادامه گفتگو با این کاربر وجود ندارد.");
          } else if (status.moderationBlocked) {
            setChatBlockMessage("ارسال پیام در این گفتگو توسط مدیریت فضاجو موقتاً محدود شده است. در حال حاضر امکان ارسال پیام جدید در این گفتگو وجود ندارد.");
          } else if (status.blockedByMe) {
            setChatBlockMessage("شما این کاربر را مسدود کرده‌اید. برای ادامه گفتگو ابتدا مسدودسازی را بردارید.");
          } else {
            setChatBlockMessage("این کاربر ارتباط با شما را مسدود کرده است. در حال حاضر امکان ادامه گفتگو وجود ندارد.");
          }
        } else {
          setBlockedByMe(false);
          setChatBlocked(false);
          setChatBlockMessage("");
          setSendError((current) =>
            current && /دستور مقام قضایی|دستور مدیریت حقوقی|غیرفعال است|محدودیت گفتگو|مسدود کرده/.test(current)
              ? ""
              : current
          );
        }
      } catch {
        // وضعیت حقوقی فقط برای UI است؛ کنترل نهایی همچنان در سرور انجام می‌شود.
      }
    };

    refreshLegalStatus();
    const legalTimer = window.setInterval(refreshLegalStatus, 3000);

    const cleanupChat = subscribeChat(chat.id, {
      onJoined() {
        joined = true;
        sync();
        refreshLegalStatus();
      },
      onDisconnect() {
        joined = false;
        setDisconnected(true);
      },
      onMessage(message) {
        ++statusVersion;
        if (typeof message.introPending === "boolean") setIntroPending(message.introPending);
        stream.message(message);
      },
      onConfirmed({submissionId}) {
        const pending = submission.current;
        if (pending?.id !== submissionId) return;
        confirmed(submission, pending);
        setMessageText(value => JSON.stringify(value.trim()) === pending.value ? "" : value);
        setSendError("");
      },
      onDeleted: ({ messageId, deletedAt }) => stream.remove(messageId, deletedAt),
      onRead: ({ readAt, readerId, messageIds }) => {
        if (readerId !== userId) stream.receipt(messageIds, readAt);
      },
    });
    sync();
    const stop = onPageReturn(sync);
    window.addEventListener("online", sync);
    return () => {
      active = false;
      timeline.current = null;
      controller?.abort();
      clearTimeout(retry);
      window.clearInterval(legalTimer);
      window.removeEventListener("online", sync);
      stop();
      cleanupChat?.();
    };
  }, [chat?.id, userId, loadedScope, scope, requestedConversationId]);

  useEffect(() => {
    const stream = timeline.current;
    if (loading || !stream || !messagesRef.current || !chat?.id || loadedScope !== scope) return;
    return watchVisibleMessages(messagesRef.current, async ids => {
      if (timeline.current !== stream) return;
      const result = await markChatRead(chat.id, ids);
      if (timeline.current === stream) stream.receipt(ids, result.readAt);
    }, stream.pendingReads);
  }, [loading, messages, chat?.id, scope, loadedScope]);

  useEffect(() => {
    if (loading || !messagesRef.current) return;
    const pane = messagesRef.current;
    // Do not count off-screen history swept past by the initial auto-scroll.
    const behavior = pane.style.scrollBehavior;
    pane.style.scrollBehavior = "auto";
    pane.scrollTop = pane.scrollHeight;
    pane.style.scrollBehavior = behavior;
  }, [loading, chat?.id, messages.length, chatBlocked]);

  const formatDate = (value) =>
    value
      ? new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
          year: "numeric",
          month: "long",
          day: "numeric",
        }).format(new Date(value))
      : "";

  const sameDay = (a, b) => a && b && new Date(a).toDateString() === new Date(b).toDateString();

  const handleSubmit = async (event) => {
    event.preventDefault();
    const text = messageText.trim();
    if (!text || !chat?.id || sending || chatBlocked || awaitingReply) return;
    if (String(chat.parkingId).toLowerCase() !== parkingId.toLowerCase() ||
        chat.id !== requestedConversationId.toLowerCase()) return;

    const stream = timeline.current;
    if (!stream || busy.current) return;
    busy.current = true;
    setSending(true);
    setSendError("");
    let attempt;
    try {
      attempt = beginSubmission(submission, scope, text);
      const message = await sendMessage(chat.id, text, attempt.id);
      if (timeline.current !== stream) return;
      if (submission.current === attempt) {
        confirmed(submission, attempt);
        if (typeof message.introPending === "boolean") setIntroPending(message.introPending);
        setMessageText(value => value.trim() === text ? "" : value);
      }
      stream.message(message);
    } catch (e) {
      if (timeline.current !== stream || (attempt && submission.current !== attempt)) return;
      const message = retryMessage(e) || "ارسال پیام انجام نشد.";
      if (e.code === "CONTACT_AWAITING_REPLY") setIntroPending(true);
      if (/دستور مقام قضایی|دستور مدیریت حقوقی|مدیریت فضاجو|غیرفعال است|محدودیت گفتگو|مسدود کرده|امکان شروع یا ادامه گفتگو/.test(message)) {
        setChatBlocked(true);
        setChatBlockMessage(message);
      }
      setSendError(message);
    } finally {
      if (timeline.current === stream) {
        busy.current = false;
        setSending(false);
      }
    }
  };

  const handleDeleteMessage = async (message) => {
    if (!chat?.id || deletingMessageId || message.deletedForAllAt) return;
    const stream = timeline.current;
    const accepted = await showInSiteConfirm("این پیام برای هر دو نفر حذف شود؟", "حذف پیام برای همه");
    if (!accepted) return;

    setDeletingMessageId(message.id);
    try {
      const result = await deleteMessageForAll(chat.id, message.id);
      if (timeline.current === stream) stream?.remove(message.id, result.deletedAt);
    } catch (e) {
      showInSiteAlert(e.message || "حذف پیام انجام نشد.", "حذف پیام");
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleDeleteForMe = async (message) => {
    if (!chat?.id || deletingMessageId) return;
    const stream = timeline.current;
    const accepted = await showInSiteConfirm(
      "این پیام فقط از گفتگوی شما پنهان شود؟ طرف مقابل همچنان آن را می‌بیند.",
      "حذف برای من"
    );
    if (!accepted) return;

    setDeletingMessageId(message.id);
    try {
      await deleteMessageForMe(chat.id, message.id);
      if (timeline.current === stream) stream?.hide(message.id);
      window.dispatchEvent(new Event("fazajoo:inbox-changed"));
    } catch (e) {
      showInSiteAlert(e.message || "حذف پیام برای من انجام نشد.", "حذف برای من");
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleUnblockInsideChat = async () => {
    if (!chat?.otherUserId || unblocking) return;
    const accepted = await showInSiteConfirm(
      "مسدودسازی این کاربر برداشته شود؟",
      "رفع مسدودی کاربر"
    );
    if (!accepted) return;

    try {
      setUnblocking(true);
      const result = await unblockUser(chat.otherUserId);
      window.dispatchEvent(
        new CustomEvent("fazajoo:block-status-changed", {
          detail: { userId: chat.otherUserId },
        })
      );

      const status = await getChatLegalStatus(chat.id);
      setBlockedByMe(Boolean(status.blockedByMe));
      if (status.globalBlocked) {
        setChatBlocked(true);
        setChatBlockMessage("ارسال پیام در فضاجو به دستور مقام قضایی موقتاً غیرفعال است.");
      } else if (status.chatBlocked) {
        setChatBlocked(true);
        setChatBlockMessage("ارسال پیام در این گفتگو به دستور مقام قضایی موقتاً غیرفعال است.");
      } else if (status.pairBlocked) {
        setChatBlocked(true);
        setChatBlockMessage("ارتباط بین شما و این کاربر به تصمیم مدیریت فضاجو محدود شده است. در حال حاضر امکان شروع یا ادامه گفتگو با این کاربر وجود ندارد.");
      } else if (status.moderationBlocked) {
        setChatBlocked(true);
        setChatBlockMessage("ارسال پیام در این گفتگو توسط مدیریت فضاجو موقتاً محدود شده است. در حال حاضر امکان ارسال پیام جدید در این گفتگو وجود ندارد.");
      } else if (status.blockedMe) {
        setChatBlocked(true);
        setChatBlockMessage("این کاربر ارتباط با شما را مسدود کرده است. در حال حاضر امکان ادامه گفتگو وجود ندارد.");
      } else {
        setChatBlocked(false);
        setChatBlockMessage("");
        setSendError("");
      }

      showInSiteAlert(result?.message || "مسدودسازی کاربر برداشته شد.", "رفع مسدودی کاربر");
    } catch (e) {
      showInSiteAlert(e?.message || "رفع مسدودی انجام نشد.", "رفع مسدودی کاربر");
    } finally {
      setUnblocking(false);
    }
  };

  const checkVersion = useRef(0);
  const reviewListing = useCallback(async (visit = false) => {
    if (!requestedConversationId) return;
    const version = ++checkVersion.current;
    try {
      const fresh = await getChat(requestedConversationId);
      if (version !== checkVersion.current) return;
      if (!sameConversation(fresh, requestedConversationId, parkingId)) throw Error();
      setChat(fresh);
      if (visit && canVisitListing(fresh)) navigate("/parking/" + fresh.parkingId);
    } catch {
      if (version === checkVersion.current) {
        setChat(old => old && ({ ...old, listingUnavailable:true,
          parkingTitle:"آگهی در دسترس نیست", parkingImageUrl:"", parkingCity:"" }));
      }
    }
  }, [requestedConversationId, parkingId, navigate]);
  useEffect(() => {
    const stop = onPageReturn(() => reviewListing());
    return () => { stop(); checkVersion.current++; };
  },[reviewListing,userId]);
  const ad = chat ? {
    id: chat.parkingId,
    title: chat.parkingTitle,
    city: chat.parkingCity,
    imageUrl: chat.parkingImageUrl,
  } : null;

  const chatModeLabel = chat?.chatType === "agency" ? "گفتگوی کاری" : "گفتگوی شخصی";
  const chatHomePath = user?.accountType === "agent" && user?.agencyStatus === "approved" ? "/agency/inbox" : "/inbox";
  const safeMessageCount = messages.length.toLocaleString("fa-IR");

  if (loading || loadedScope !== scope) {
    return (
      <main className="chat-page fj-chat-cm02">
        <section className="chat-hero">
          <div className="container chat-hero__content">
            <div><Link className="chat-hero__back" to={chatHomePath}>→ گفتگوها</Link><h1>گفتگو</h1></div>
          </div>
        </section>
        <section className="chat-content"><div className="container"><div className="cm02-chat-loading" role="status">در حال دریافت پیام‌ها…<div aria-hidden="true" /><div aria-hidden="true" /><div aria-hidden="true" /></div></div></section>
      </main>
    );
  }

  if (error) {
    return (
      <main className="chat-page fj-chat-cm02">
        <section className="chat-content">
          <div className="container">
            <div className="chat-state-card">
              <div className="chat-box__error" role="alert">{error}</div>
              <Link className="chat-state-card__button" to={chatHomePath}>رفتن به گفتگوهای من</Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className="chat-page fj-chat-cm02">
      <section className="chat-hero">
        <div className="container chat-hero__content">
          <div>
            <Link className="chat-hero__back" to={chatHomePath}>→ گفتگوها</Link>
            <h1>گفتگو</h1>
          </div>

          <div className="chat-hero__security">
            <strong>{chatModeLabel}</strong>
            <small>پیام‌رسان فضاجو</small>
          </div>
        </div>
      </section>

      <section className="chat-content">
        <div className="container">
          <div className="chat-layout">
            <aside className={`chat-ad-card ${ad?.imageUrl ? "" : "chat-ad-card--no-image"}`}>
              <div className="chat-ad-card__image">
                {ad?.imageUrl ? (
                  <img src={ad.imageUrl} alt={ad.title || "تصویر آگهی"} />
                ) : (
                  <div className="chat-ad-card__placeholder">
                    <span>💬</span>
                    <div>
                      <strong>{chatModeLabel}</strong>
                      <small>اطلاعات آگهی مرتبط از داخل فضاجو</small>
                    </div>
                  </div>
                )}
              </div>

              <div className="chat-ad-card__body">
                <span>آگهی مرتبط</span>
                <h2>{ad?.title || "آگهی فضاجو"}</h2>
                <div className="chat-ad-card__meta">
                  <span>📍 {ad?.city || "شهر ثبت نشده"}</span>

                </div>
                {!chat?.listingDeleted && !canVisitListing(chat)
                  ? <p className="cm03-deleted-listing">این آگهی فعلاً در دسترس نیست. سابقهٔ گفتگو محفوظ است.</p>
                  : chat?.listingDeleted ? <p className="cm03-deleted-listing">آگهی حذف شده است؛ سابقه گفتگو محفوظ است.</p> : <Link to={`/parking/${ad?.id || parkingId}`} onClick={event => {event.preventDefault(); void reviewListing(true);}}>مشاهده آگهی ←</Link>}
              </div>

              <div className="chat-ad-card__notice">
                <p>برای حفظ امنیت، هماهنگی‌ها را فقط داخل فضاجو ادامه دهید تا سابقه گفتگو در دسترس بماند.</p>
              </div>
            </aside>

            <section className="chat-box">
              <header className="chat-box__header">
                <div className="chat-box__avatar">{(chat?.otherUserName || "ف").slice(0, 1)}</div>
                <div className="chat-box__identity">
                  <strong>{chat?.otherUserName || "کاربر فضاجو"}</strong>
                  <span>{chat?.otherUserRole || "طرف گفتگو"}</span>
                </div>
                <TrustSafetyActions
                  compact
                  targetType="chat"
                  targetId={chat?.id}
                  reportedUserId={chat?.otherUserId}
                  allowBlock
                />
              </header>

              <div className="chat-box__stats">
                {disconnected && <span className="chat-info-pill" role="status">در انتظار اتصال دوباره به گفتگو…</span>}
                <span className="chat-info-pill">{safeMessageCount} پیام در این گفتگو</span>
                {chatBlocked && <span className="chat-info-pill cm02-limited">ارسال پیام محدود است</span>}
              </div>

              <div ref={messagesRef} className={`chat-box__messages ${messages.length === 0 ? "chat-box__messages--empty" : ""}`} tabIndex={0} aria-label="پیام‌های گفتگو">
                {messages.length === 0 ? (
                  <div className="chat-box__empty">
                    <span>💬</span>
                    <h2>شروع گفتگو</h2>
                    <p>اولین پیام را برای این آگهی ارسال کنید. ادامه گفتگو پس از پاسخ طرف مقابل امکان‌پذیر است.</p>
                  </div>
                ) : (
                  messages.map((message, index) => (
                    <div key={message.id}>
                      {(index === 0 || !sameDay(messages[index - 1]?.createdAt, message.createdAt)) && (
                        <div className="chat-date-separator">
                          <span>{formatDate(message.createdAt)}</span>
                        </div>
                      )}
                      <div className="chat-message-row"
                        data-unread-id={message.senderId !== userId && !message.readAt && !message.deletedForAllAt
                          ? message.id : undefined}>
                        <ChatMessage
                          message={message}
                          isMine={message.senderId === userId}
                          isRead={Boolean(message.readAt)}
                          deleting={deletingMessageId === message.id}
                          onDeleteForMe={() => handleDeleteForMe(message)}
                          onDelete={
                            message.senderId === userId &&
                            !message.deletedForAllAt &&
                            Date.now() - new Date(message.createdAt).getTime() <= (message.readAt ? 15 : 1440) * 60000
                              ? () => handleDeleteMessage(message)
                              : undefined
                          }
                        />
                      </div>
                    </div>
                  ))
                )}

                {chatBlocked && (
                  <div className="chat-send-error" role="alert">
                    <strong>امکان ارسال پیام وجود ندارد</strong>
                    <span>{chatBlockMessage || "ارسال پیام در فضاجو موقتاً غیرفعال است."}</span>
                    {blockedByMe && (
                      <button
                        type="button"
                        className="chat-send-error__unblock"
                        onClick={handleUnblockInsideChat}
                        disabled={unblocking}
                      >
                        {unblocking ? "در حال رفع مسدودی..." : "رفع مسدودی این کاربر"}
                      </button>
                    )}
                  </div>
                )}
              </div>

              {awaitingReply && <div className="chat-send-error" role="status"><strong>پیام اولیه ارسال شد</strong><span>برای ادامه گفتگو منتظر پاسخ طرف مقابل باشید.</span></div>}
              <form className={`chat-form ${chatBlocked ? "chat-form--blocked" : ""}`} onSubmit={handleSubmit}>
                <textarea
                  value={messageText}
                  aria-label="متن پیام"
                  rows={2}
                  onChange={(e) => {
                    setMessageText(e.target.value);
                    if (sendError) setSendError("");
                  }}
                  placeholder={awaitingReply ? "در انتظار پاسخ طرف مقابل…" : chatBlocked ? "ارسال پیام موقتاً غیرفعال است" : "پیام خود را بنویسید..."}
                  maxLength={2000}
                  disabled={chatBlocked || awaitingReply}
                />
                {sendError && !chatBlocked ? <div className="chat-form__error" role="alert">{sendError}</div> : null}
                <div className="chat-form__footer">
                  <span>{messageText.length.toLocaleString("fa-IR")} / ۲۰۰۰</span>
                  <button type="submit" disabled={sending || !messageText.trim() || chatBlocked || awaitingReply}>
                    {sending ? "در حال ارسال..." : awaitingReply ? "در انتظار پاسخ" : chatBlocked ? "ارسال موقتاً غیرفعال است" : "ارسال پیام"}
                  </button>
                </div>
              </form>
            </section>
          </div>
        </div>
      </section>
    </main>
  );
}

export default Chat;
