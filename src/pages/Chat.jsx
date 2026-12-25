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
  const parking = useMemo(
    () => parkings.find((item) => String(item.id) === String(parkingId)),
    [parkings, parkingId]
  );
  const userId = user?.backendId || user?.id || user?.uid || "";
  const isOwner = Boolean(parking?.ownerId && userId === parking.ownerId);
  const awaitingReply = introPending && chat?.requesterId === userId;

  useEffect(() => subscribeToAuth(setUser), []);

  useEffect(() => {
    let active = true;

    const prepare = async () => {
      if (!userId) {
        if (active) {
          setLoading(false);
          setError("برای گفتگو ابتدا وارد حساب شوید.");
        }
        return;
      }

      try {
        setLoading(true);
        setError("");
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
          if (!parking && requestedChatType !== "agency") throw new Error("آگهی پیدا نشد.");
          if (isOwner) throw new Error("برای پاسخ به متقاضی، گفتگو را از بخش «گفتگوهای من» باز کنید.");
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
        }

        if (!active) return;
        setChat(nextChat);
        setIntroPending(nextChat.introPending === true);
        const loaded = await getMessages(nextChat.id);
        if (!active) return;
        setMessages(loaded);
        await markChatRead(nextChat.id).catch(() => {});
      } catch (e) {
        if (active) {
          setChat(null);
          setMessages([]);
          setError(e.message || "آماده‌سازی گفتگو انجام نشد.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    prepare();
    return () => {
      active = false;
    };
  }, [userId, parkingId, requestedConversationId, requestedChatType, parking, isOwner, setSearchParams, navigate]);

  useEffect(() => {
    if (!chat?.id) return undefined;

    let active = true;
    const refreshLegalStatus = async () => {
      try {
        const status = await getChatLegalStatus(chat.id);
        if (!active) return;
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
      onMessage: async (message) => {
        if (typeof message.introPending === "boolean") setIntroPending(message.introPending);
        setMessages((current) =>
          current.some((item) => item.id === message.id) ? current : [...current, message]
        );
        if (message.senderId !== userId) await markChatRead(chat.id).catch(() => {});
      },
      onDeleted: ({ messageId, deletedAt }) => {
        setMessages((current) =>
          current.map((item) =>
            item.id === messageId
              ? { ...item, text: "این پیام حذف شده است", deletedForAllAt: deletedAt }
              : item
          )
        );
      },
      onRead: ({ readAt, readerId }) => {
        if (readerId === userId) return;
        setMessages((current) =>
          current.map((item) =>
            item.senderId === userId && !item.readAt ? { ...item, readAt } : item
          )
        );
      },
    });

    return () => {
      active = false;
      window.clearInterval(legalTimer);
      cleanupChat?.();
    };
  }, [chat?.id, userId]);

  useEffect(() => {
    if (loading || !messagesRef.current) return;
    const pane = messagesRef.current;
    pane.scrollTop = pane.scrollHeight;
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

    setSending(true);
    setSendError("");
    try {
      const message = await sendMessage(chat.id, text);
      if (typeof message.introPending === "boolean") setIntroPending(message.introPending);
      setMessageText("");
      setMessages((current) =>
        current.some((item) => item.id === message.id) ? current : [...current, message]
      );
    } catch (e) {
      const message = e.message || "ارسال پیام انجام نشد.";
      if (e.code === "CONTACT_AWAITING_REPLY") setIntroPending(true);
      if (/دستور مقام قضایی|دستور مدیریت حقوقی|مدیریت فضاجو|غیرفعال است|محدودیت گفتگو|مسدود کرده|امکان شروع یا ادامه گفتگو/.test(message)) {
        setChatBlocked(true);
        setChatBlockMessage(message);
      }
      setSendError(message);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (message) => {
    if (!chat?.id || deletingMessageId || message.deletedForAllAt) return;
    const accepted = await showInSiteConfirm("این پیام برای هر دو نفر حذف شود؟", "حذف پیام برای همه");
    if (!accepted) return;

    setDeletingMessageId(message.id);
    try {
      const result = await deleteMessageForAll(chat.id, message.id);
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id
            ? { ...item, text: "این پیام حذف شده است", deletedForAllAt: result.deletedAt }
            : item
        )
      );
    } catch (e) {
      showInSiteAlert(e.message || "حذف پیام انجام نشد.", "حذف پیام");
    } finally {
      setDeletingMessageId(null);
    }
  };

  const handleDeleteForMe = async (message) => {
    if (!chat?.id || deletingMessageId) return;
    const accepted = await showInSiteConfirm(
      "این پیام فقط از گفتگوی شما پنهان شود؟ طرف مقابل همچنان آن را می‌بیند.",
      "حذف برای من"
    );
    if (!accepted) return;

    setDeletingMessageId(message.id);
    try {
      await deleteMessageForMe(chat.id, message.id);
      setMessages((current) => current.filter((item) => item.id !== message.id));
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

  if (loading) {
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
                      <div className="chat-message-row">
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
