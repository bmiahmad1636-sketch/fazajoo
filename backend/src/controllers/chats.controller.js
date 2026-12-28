const crypto = require("crypto");
const { query, pool } = require("../db/pool");
const { withAgencyContactTransaction } = require("../services/agencyContactME04B.cjs");
const { admitNewContact, isSpaceId } = require("../services/chatAdmission.cjs");
const { nextIntroPending } = require("../services/chatIntroME04B1C.cjs");
const { ensureTrustSafetySchema, getBlockStatus } = require("../services/trustSafety.service");

const { getPolicy, ACTIVITY_JOIN, ARCHIVE_JOIN, ARCHIVED_SQL, SET_ARCHIVE_SQL } = require("../services/chatLifecycleCM03.service");

async function assertPairMayCommunicate(senderId, otherId, run) {
  const block = await getBlockStatus(senderId, otherId, run);
  if (!block.blocked) return;
  let code = "USER_BLOCKED_BY_OTHER";
  let message = "این کاربر ارتباط با شما را مسدود کرده است.";
  if (block.blockedByModeration) {
    code = "MODERATION_PAIR_BLOCKED";
    message = "ارتباط بین شما و این کاربر به تصمیم مدیریت فضاجو محدود شده است.";
  } else if (block.blockedByMe) {
    code = "USER_BLOCKED_BY_ME";
    message = "شما این کاربر را مسدود کرده‌اید.";
  }
  throw Object.assign(new Error(message), { status: 403, code });
}

function isAdmissionError(error) {
  return ["USER_BLOCKED_BY_ME","USER_BLOCKED_BY_OTHER","MODERATION_PAIR_BLOCKED","AGENCY_CONTACT_DENIED"].includes(error.code) || error.code?.startsWith("CONTACT_");
}

let chatSchemaPromise = null;

function ensureChatSchema() {
  if (!chatSchemaPromise) {
    chatSchemaPromise = (async () => {
      await query(`
        ALTER TABLE chats
        ADD COLUMN IF NOT EXISTS chat_type VARCHAR(20) NOT NULL DEFAULT 'personal'
      `);

      await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS intro_pending BOOLEAN NOT NULL DEFAULT FALSE`);
      await query(`ALTER TABLE messages ADD COLUMN IF NOT EXISTS deleted_for_all_at TIMESTAMPTZ`);
      // Per-user visibility only. Original messages remain untouched for legal records.
      await query(`CREATE TABLE IF NOT EXISTS message_hidden_for_user (
        message_id UUID NOT NULL,
        chat_id UUID NOT NULL,
        user_id UUID NOT NULL,
        hidden_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (message_id, user_id)
      )`);
      await query(`CREATE INDEX IF NOT EXISTS idx_message_hidden_user_chat ON message_hidden_for_user (user_id, chat_id)`);
      await query(`CREATE TABLE IF NOT EXISTS message_deletion_audit (
        id UUID PRIMARY KEY,
        message_id UUID NOT NULL,
        chat_id UUID NOT NULL,
        actor_id UUID NOT NULL,
        original_text TEXT NOT NULL,
        original_read_at TIMESTAMPTZ,
        deleted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`);
      await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS legal_mode VARCHAR(20) NOT NULL DEFAULT 'active'`);
      await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE`);
      await query(`ALTER TABLE chats ADD COLUMN IF NOT EXISTS moderation_mode VARCHAR(20) NOT NULL DEFAULT 'active'`);
      await query(`CREATE TABLE IF NOT EXISTS legal_system_settings (id SMALLINT PRIMARY KEY CHECK (id=1), global_chat_mode VARCHAR(20) NOT NULL DEFAULT 'active', updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
      await query(`INSERT INTO legal_system_settings (id,global_chat_mode) VALUES (1,'active') ON CONFLICT (id) DO NOTHING`);

      await query(`
        ALTER TABLE chats
        DROP CONSTRAINT IF EXISTS chats_space_requester_unique
      `);

      await query(`
        DO $$
        BEGIN
          IF NOT EXISTS (
            SELECT 1
            FROM pg_constraint
            WHERE conname = 'chats_space_requester_type_unique'
              AND conrelid = 'chats'::regclass
          ) THEN
            ALTER TABLE chats
            ADD CONSTRAINT chats_space_requester_type_unique
            UNIQUE (space_id, requester_id, chat_type);
          END IF;
        END
        $$;
      `);
    })().catch((error) => {
      chatSchemaPromise = null;
      throw error;
    });
  }

  return chatSchemaPromise;
}

function normalizeChatType(value) {
  return value === "agency" ? "agency" : "personal";
}

function userLabel(row, prefix) {
  const name = String(row[`${prefix}_name`] || "").trim();
  // Account numbers must never become public chat display names.
  const digits = name.replace(/[۰-۹]/g, c => String(c.charCodeAt(0) - 1776)).replace(/[٠-٩]/g, c => String(c.charCodeAt(0) - 1632)).replace(/[^0-9]/g, "");
  return name && !(/^(?:0|98|0098)?9[0-9]{9}$/.test(digits)) ? name : "کاربر فضاجو";
}

function mapChat(row, currentUserId) {
  const isOwner = row.owner_id === currentUserId;
  return {
    id: row.id,
    parkingId: row.space_id || row.original_space_id,
    listingDeleted: !row.space_id,
    listingUnavailable: Boolean(row.space_id && !row.visible_space_id),
    archived: Boolean(row.archived),
    parkingTitle: row.space_title || "آگهی فضاجو",
    parkingCity: row.space_city || "",
    parkingImageUrl: row.space_image_url || "",
    ownerId: row.owner_id,
    requesterId: row.requester_id,
    chatType: row.chat_type || "personal",
    introPending: row.intro_pending === true,
    otherUserId: isOwner ? row.requester_id : row.owner_id,
    otherUserName: isOwner ? userLabel(row, "requester") : userLabel(row, "owner"),
    otherUserRole:
      (row.chat_type || "personal") === "agency"
        ? isOwner
          ? "مشاور املاک"
          : row.space_listing_type === "wanted"
            ? "متقاضی فضا"
            : "آگهی‌دهنده"
        : isOwner
          ? "متقاضی آگهی"
          : "آگهی‌دهنده",
    lastMessage: row.last_message || "",
    lastMessageSenderId: row.last_message_sender_id || "",
    unreadCount: Number(row.unread_count || 0),
    updatedAt: row.last_message_at || row.updated_at || row.created_at,
    createdAt: row.created_at,
    legalMode: row.legal_mode || 'active',
    legalHold: Boolean(row.legal_hold),
    moderationMode: row.moderation_mode || 'active',
  };
}

const CHAT_SELECT = (withArchive = false) => `
  SELECT
    c.id, c.space_id, c.original_space_id, c.owner_id, c.requester_id, c.chat_type, c.intro_pending, c.legal_mode, c.legal_hold, c.moderation_mode, c.created_at, c.updated_at,
    s.id AS visible_space_id,
    CASE WHEN c.space_id IS NULL AND c.deleted_space_was_public THEN c.deleted_space_title ELSE s.title END AS space_title,
    CASE WHEN c.space_id IS NULL AND c.deleted_space_was_public THEN c.deleted_space_city ELSE s.city END AS space_city,
    s.image_url AS space_image_url,
    COALESCE(s.listing_type,c.deleted_space_listing_type) AS space_listing_type,
    ou.full_name AS owner_name,
    ru.full_name AS requester_name,
    CASE WHEN lm.deleted_for_all_at IS NOT NULL THEN 'این پیام حذف شده است' ELSE lm.text END AS last_message,
    lm.sender_id AS last_message_sender_id,
    lm.created_at AS last_message_at,
    COALESCE(uc.unread_count, 0) AS unread_count
    ${withArchive ? `, ${ARCHIVED_SQL} AS archived` : ""}
  FROM chats c
  LEFT JOIN spaces s ON s.id = c.space_id AND s.status IN ('active','rented')
    AND EXISTS (SELECT 1 FROM users owner WHERE owner.id=s.owner_id AND owner.is_active IS TRUE)
  JOIN users ou ON ou.id = c.owner_id
  JOIN users ru ON ru.id = c.requester_id
  LEFT JOIN LATERAL (
    SELECT m.text, m.sender_id, m.created_at, m.deleted_for_all_at
    FROM messages m
    WHERE m.chat_id = c.id
      AND NOT EXISTS (SELECT 1 FROM message_hidden_for_user h WHERE h.message_id=m.id AND h.user_id=$1)
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 1
  ) lm ON TRUE
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS unread_count
    FROM messages m
    WHERE m.chat_id = c.id
      AND m.sender_id <> $1
      AND m.read_at IS NULL
      AND m.deleted_for_all_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM message_hidden_for_user h WHERE h.message_id=m.id AND h.user_id=$1)
  ) uc ON TRUE
  ${withArchive ? `${ACTIVITY_JOIN} ${ARCHIVE_JOIN}` : ""}
`;

async function getChatRow(chatId, userId) {
  if (!isSpaceId(chatId)) return null;
  await ensureChatSchema();

  const result = await query(
    `${CHAT_SELECT()}
     WHERE c.id = $2
       AND (c.owner_id = $1 OR c.requester_id = $1)
     LIMIT 1`,
    [userId, chatId]
  );
  return result.rows[0] || null;
}

async function list(req, res) {
  res.set("Cache-Control", "private, no-store");
  try {
    await ensureChatSchema();

    const chatType = normalizeChatType(req.query?.type);
    const currentUserId = String(req.user.id);

    const isApprovedAgent =
      req.user.account_type === "agent" &&
      req.user.agency_status === "approved";

    let typeCondition;

    if (chatType === "agency") {
      if (!isApprovedAgent) {
        return res.status(403).json({
          ok: false,
          message: "دسترسی مشاور تأییدشده لازم است.",
        });
      }

      // برای مشاور تأییدشده فقط یک صندوق پیام وجود دارد:
      // همه گفتگوهای واقعی او، چه قدیمی چه جدید، گفتگوی کاری محسوب می‌شوند.
      typeCondition = `c.chat_type IN ('personal', 'agency')`;
    } else {
      // صندوق کاربران عادی شامل تمام گفتگوهایی است که خودشان طرف آن هستند.
      if (isApprovedAgent) {
        return res.json({
          ok: true,
          chatType: "personal",
          chats: [],
        });
      }

      typeCondition = `c.chat_type IN ('personal', 'agency')`;
    }

    const policy = await getPolicy();
    const result = await query(
      `${CHAT_SELECT(true)}
       WHERE (c.owner_id = $1 OR c.requester_id = $1)
         AND ${typeCondition}
         AND EXISTS (
           SELECT 1
           FROM messages visible_message
           WHERE visible_message.chat_id = c.id
         )
       ORDER BY COALESCE(lm.created_at, c.updated_at, c.created_at) DESC`,
      [currentUserId, isApprovedAgent ? policy.agencyDays : policy.personalDays]
    );

    const safeRows = result.rows.filter((row) => {
      return (
        String(row.owner_id || "") === currentUserId ||
        String(row.requester_id || "") === currentUserId
      );
    });

    return res.json({
      ok: true,
      chatType,
      chats: safeRows.map((row) => mapChat(row, currentUserId)),
    });
  } catch (error) {
    console.error("Inbox load error:", error);
    return res.status(500).json({
      ok: false,
      message: "دریافت گفتگوها انجام نشد.",
    });
  }
}

async function setArchive(req, res) {
  try {
    if (typeof req.body?.archived !== "boolean") return res.status(400).json({ok:false,message:"وضعیت آرشیو معتبر نیست."});
    const chat = await getChatRow(req.params.id, req.user.id);
    if (!chat) return res.status(404).json({ok:false,message:"گفتگو پیدا نشد."});
    const result = await query(SET_ARCHIVE_SQL,[req.user.id,req.params.id,req.body.archived]);
    if (!result.rowCount) return res.status(409).json({ok:false,message:"گفتگوی خوانده‌نشده، تحت محدودیت یا بدون پیام قابل آرشیو نیست."});
    const io = req.app.get("io");
    if (io) io.to(`user:${req.user.id}`).emit("inbox:changed",{chatId:req.params.id});
    return res.json({ok:true});
  } catch (error) {
    console.error("Chat archive error:", error.code || error.name);
    return res.status(500).json({ok:false,message:"تغییر آرشیو انجام نشد."});
  }
}

async function legalStatus(req, res) {
  try {
    await ensureChatSchema();
    const chat = await getChatRow(req.params.id, req.user.id);
    if (!chat) return res.status(404).json({ ok: false, message: "گفتگو پیدا نشد." });
    const globalMode = (await query(`SELECT global_chat_mode FROM legal_system_settings WHERE id=1`)).rows[0]?.global_chat_mode || "active";
    const otherUserId = chat.owner_id === req.user.id ? chat.requester_id : chat.owner_id;
    const blockStatus = await getBlockStatus(req.user.id, otherUserId);

    return res.json({
      ok: true,
      introPending: chat.intro_pending === true,
      globalBlocked: globalMode !== "active",
      chatBlocked: (chat.legal_mode || "active") !== "active",
      moderationBlocked: (chat.moderation_mode || "active") !== "active",
      pairBlocked: Boolean(blockStatus.blockedByModeration),
      blockedByMe: Boolean(blockStatus.blockedByMe),
      blockedMe: Boolean(blockStatus.blockedMe),
    });
  } catch (error) {
    console.error("Chat legal status error:", error);
    return res.status(500).json({ ok: false, message: "وضعیت حقوقی گفتگو دریافت نشد." });
  }
}

async function getOne(req, res) {
  res.set("Cache-Control", "private, no-store");
  try {
    const row = await getChatRow(req.params.id, req.user.id);
    if (!row) return res.status(404).json({ ok: false, message: "گفتگو پیدا نشد." });
    return res.json({ ok: true, chat: mapChat(row, req.user.id) });
  } catch (error) {
    console.error("Chat load error:", error);
    return res.status(500).json({ ok: false, message: "دریافت گفتگو انجام نشد." });
  }
}

// Preview uses the same server-side admission as create/first send. No chat or credit is created.
async function contactPreview(req, res) {
  res.set("Cache-Control", "no-store");
  const spaceId = req.params.spaceId;
  if (!isSpaceId(spaceId)) return res.status(400).json({ ok:false, message:"شناسه معتبر آگهی لازم است." });
  try {
    await ensureChatSchema();
    await ensureTrustSafetySchema();
    const result = await withAgencyContactTransaction(pool, async run => {
      const { rows: [space] } = await run("SELECT owner_id FROM spaces WHERE id=$1", [spaceId]);
      if (!space) throw Object.assign(new Error("آگهی پیدا نشد."), {status:404, code:"CONTACT_NOT_FOUND"});
      const admission = await admitNewContact({ requesterId:req.user.id, spaceId, expectedOwnerId:space.owner_id,
        requestedType:normalizeChatType(req.query?.chatType), reuseHistory:true, query:run, preview:true });
      await assertPairMayCommunicate(req.user.id, space.owner_id, run);
      return { allowed:admission.allowed !== false, chatType:admission.chatType, existingChatId:admission.existingChatId || null, canonicalSpaceId:admission.canonicalSpaceId || null, collaboration:admission.collaboration || null };
    });
    return res.json({ok:true, ...result});
  } catch (error) {
    if (isAdmissionError(error)) return res.status(error.status).json({ok:false, code:error.code, message:error.message});
    console.error("Contact preview error:", error);
    return res.status(500).json({ok:false, message:"بررسی امکان گفتگو انجام نشد."});
  }
}

async function createOrGet(req, res) {
  try {
    await ensureChatSchema();

    const spaceId = typeof req.body?.spaceId === "string" ? req.body.spaceId.trim() : "";
    const requestedType = normalizeChatType(req.body?.chatType);

    if (!isSpaceId(spaceId)) {
      return res.status(400).json({ ok: false, message: "شناسه معتبر آگهی لازم است." });
    }

    const spaceResult = await query(
      `SELECT id, owner_id FROM spaces WHERE id = $1 AND status <> 'inactive' LIMIT 1`,
      [spaceId]
    );

    const space = spaceResult.rows[0];

    if (!space) {
      return res.status(404).json({ ok: false, message: "آگهی پیدا نشد." });
    }

    if (space.owner_id === req.user.id) {
      return res.status(400).json({
        ok: false,
        message: "نمی‌توانید با آگهی خودتان گفتگو ایجاد کنید.",
      });
    }

    await ensureTrustSafetySchema();
    const chatId = await withAgencyContactTransaction(pool, async run => {
      const { chatType, existingChatId } = await admitNewContact({
        requesterId: req.user.id, spaceId: space.id, expectedOwnerId: space.owner_id,
        requestedType, reuseHistory: true, query: run,
      });
      if (chatType === "agency" && req.workRateLimitSkipped) {
        throw Object.assign(new Error("وضعیت آگهی یا حساب تغییر کرده است. دوباره تلاش کنید."), { status: 409, code: "CONTACT_CHANGED" });
      }
      await assertPairMayCommunicate(req.user.id, space.owner_id, run);
      if (existingChatId) return existingChatId;
      const values = [space.id, req.user.id, chatType];
      const { rows: [inserted] } = await run(
        `INSERT INTO chats (id, space_id, requester_id, chat_type, owner_id)
         VALUES ($4, $1, $2, $3, $5)
         ON CONFLICT (space_id, requester_id, chat_type) DO NOTHING RETURNING id`,
        [...values, crypto.randomUUID(), space.owner_id]
      );
      if (inserted) return inserted.id;
      const { rows: [existing] } = await run(
        `SELECT id FROM chats WHERE space_id=$1 AND requester_id=$2 AND chat_type=$3 AND owner_id=$4`,
        [...values, space.owner_id]
      );
      if (!existing) throw new Error("Chat conflict could not be resolved");
      return existing.id;
    });

    const row = await getChatRow(chatId, req.user.id);

    return res.status(201).json({
      ok: true,
      chat: mapChat(row, req.user.id),
    });
  } catch (error) {
    if (isAdmissionError(error)) return res.status(error.status).json({ok:false,code:error.code,message:error.message});
    console.error("Prepare chat error:", error);
    return res.status(500).json({ ok: false, message: "آماده‌سازی گفتگو انجام نشد." });
  }
}

async function messages(req, res) {
  try {
    const chat = await getChatRow(req.params.id, req.user.id);
    if (!chat) return res.status(404).json({ ok: false, message: "گفتگو پیدا نشد." });

    await ensureChatSchema();
    const result = await query(
      `SELECT id, chat_id, sender_id, text, created_at, read_at, deleted_for_all_at
       FROM messages
       WHERE chat_id = $1
         AND NOT EXISTS (SELECT 1 FROM message_hidden_for_user h WHERE h.message_id=messages.id AND h.user_id=$2)
       ORDER BY created_at ASC`,
      [req.params.id, req.user.id]
    );

    return res.json({
      ok: true,
      messages: result.rows.map((row) => ({
        id: row.id,
        chatId: row.chat_id,
        senderId: row.sender_id,
        text: row.deleted_for_all_at ? "این پیام حذف شده است" : row.text,
        deletedForAllAt: row.deleted_for_all_at,
        createdAt: row.created_at,
    legalMode: row.legal_mode || 'active',
    legalHold: Boolean(row.legal_hold),
    moderationMode: row.moderation_mode || 'active',
        readAt: row.read_at,
      })),
    });
  } catch (error) {
    console.error("Messages load error:", error);
    return res.status(500).json({ ok: false, message: "دریافت پیام‌ها انجام نشد." });
  }
}

async function send(req, res) {
  try {
    const text = String(req.body?.text || "").trim().slice(0, 2000);
    if (!text) return res.status(400).json({ ok: false, message: "متن پیام خالی است." });

    const chat = await getChatRow(req.params.id, req.user.id);
    if (!chat) return res.status(404).json({ ok: false, message: "گفتگو پیدا نشد." });

    if ((chat.legal_mode || 'active') !== 'active') {
      return res.status(423).json({ ok: false, message: 'ارسال پیام در این گفتگو به دستور مقام قضایی غیرفعال است.' });
    }
    if ((chat.moderation_mode || 'active') !== 'active') {
      return res.status(423).json({ ok: false, code: 'MODERATION_RESTRICTED', message: 'ارسال پیام در این گفتگو به تصمیم مدیریت فضاجو موقتاً محدود شده است.' });
    }

    const otherUserId = chat.owner_id === req.user.id ? chat.requester_id : chat.owner_id;
    await ensureTrustSafetySchema();

    const id = crypto.randomUUID();
    const insertMessage = (run) => run(
      `INSERT INTO messages (id, chat_id, sender_id, text)
       VALUES ($1, $2, $3, $4)
       RETURNING id, chat_id, sender_id, text, created_at, read_at`,
      [id, req.params.id, req.user.id, text]
    );
    const result = await withAgencyContactTransaction(pool, async run => {
      await run("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", ['chat-message:' + chat.id]);
      const { rows: [current] } = await run(
        `SELECT space_id, owner_id, requester_id, chat_type
         FROM chats WHERE id=$1 AND (owner_id=$2 OR requester_id=$2)`,
        [chat.id, req.user.id]
      );
      if (!current) throw Object.assign(new Error("گفتگو پیدا نشد."), { status: 404, code: "CONTACT_NOT_FOUND" });
      const { rows } = await run(`SELECT 1 FROM messages WHERE chat_id=$1 LIMIT 1`, [chat.id]);
      let acceptedCollaboration = false;
      if (!rows.length) {
        const admission = await admitNewContact({
          requesterId: current.requester_id, spaceId: current.space_id,
          expectedOwnerId: current.owner_id, requestedType: current.chat_type, query: run, chatId: chat.id,
        });
        acceptedCollaboration = admission.collaboration === "accepted" && admission.existingChatId === chat.id;
      }
      const { rows: [locked] } = await run(
        `SELECT legal_mode, moderation_mode, intro_pending FROM chats
         WHERE id=$1 AND owner_id=$2 AND requester_id=$3 FOR UPDATE`,
        [chat.id, current.owner_id, current.requester_id]
      );
      if (!locked) throw Object.assign(new Error("گفتگو پیدا نشد."), { status: 404, code: "CONTACT_NOT_FOUND" });
      if ((locked.legal_mode || "active") !== "active" || (locked.moderation_mode || "active") !== "active") {
        throw Object.assign(new Error("ارسال پیام در این گفتگو محدود شده است."), { status: 423, code: "CONTACT_RESTRICTED" });
      }
      const { rows: [settings] } = await run("SELECT global_chat_mode FROM legal_system_settings WHERE id=1 FOR SHARE");
      if (settings?.global_chat_mode !== "active") {
        throw Object.assign(new Error("ارسال پیام در فضاجو به دستور مقام قضایی موقتاً غیرفعال است."), {status:423, code:"CONTACT_RESTRICTED"});
      }
      const { rows: [sender] } = await run("SELECT is_active FROM users WHERE id=$1 FOR SHARE", [req.user.id]);
      if (!sender?.is_active) throw Object.assign(new Error("حساب کاربری فعال نیست."), {status:403, code:"CONTACT_DENIED"});
      await assertPairMayCommunicate(req.user.id, otherUserId, run);
      // Recheck all current restrictions first. An acknowledged introduction
      // must not run through nextIntroPending a second time on retry.
      if (req.body.submissionId !== undefined) {
        const submissions = require("../services/submissionE2E08.cjs");
        const prior = await submissions.reserve(run, req.user.id, "chat:" + chat.id,
          req.body.submissionId, {text}, id);
        if (prior) {
          const saved = await run(`SELECT id,chat_id,sender_id,text,created_at,read_at
            FROM messages m WHERE id=$1 AND chat_id=$2 AND sender_id=$3
              AND deleted_for_all_at IS NULL
              AND NOT EXISTS (SELECT 1 FROM message_hidden_for_user h WHERE h.message_id=m.id AND h.user_id=$3)
            FOR SHARE OF m`, [prior, chat.id, req.user.id]);
          if (!saved.rowCount) throw submissions.conflict();
          return {rows:saved.rows, introPending:locked.intro_pending, replayed:true};
        }
      }
      const introPending = acceptedCollaboration ? false : nextIntroPending({chat: {...current, intro_pending:locked.intro_pending}, senderId:req.user.id, hasMessages:rows.length > 0});
      const message = await insertMessage(run);
      await run(`UPDATE chats SET updated_at=NOW(), intro_pending=$2 WHERE id=$1`, [chat.id, introPending]);
      return { ...message, introPending };
    });

    const row = result.rows[0];
    const message = {
      id: row.id,
      chatId: row.chat_id,
      senderId: row.sender_id,
      text: row.text,
      createdAt: row.created_at,
    legalMode: row.legal_mode || 'active',
    legalHold: Boolean(row.legal_hold),
    moderationMode: row.moderation_mode || 'active',
      readAt: row.read_at,
      introPending: result.introPending,
    };

    const io = req.app.get("io");
    if (result.replayed) return res.status(200).json({ok:true, replayed:true, message});
    if (io) {
      io.to(`chat:${chat.id}`).emit("chat:message", message);
      if (req.body.submissionId) {
        io.to(`user:${req.user.id}`).emit("chat:confirmed", {
          chatId:chat.id, submissionId:req.body.submissionId, messageId:row.id,
        });
      }
      io.to(`user:${chat.owner_id}`).emit("inbox:changed", { chatId: req.params.id });
      io.to(`user:${chat.requester_id}`).emit("inbox:changed", { chatId: req.params.id });
    }

    return res.status(201).json({ ok: true, message });
  } catch (error) {
    if (isAdmissionError(error)) return res.status(error.status).json({ok:false,code:error.code,message:error.message});
    console.error("Send message error:", error);
    return res.status(500).json({ ok: false, message: "ارسال پیام انجام نشد." });
  }
}

async function hideForMe(req, res) {
  try {
    await ensureChatSchema();
    const chat = await getChatRow(req.params.id, req.user.id);
    if (!chat) return res.status(404).json({ ok: false, message: "گفتگو پیدا نشد." });
    const result = await query(
      `INSERT INTO message_hidden_for_user (message_id, chat_id, user_id)
       SELECT id, chat_id, $3 FROM messages WHERE id=$1 AND chat_id=$2
       ON CONFLICT (message_id, user_id) DO NOTHING
       RETURNING message_id`,
      [req.params.messageId, req.params.id, req.user.id]
    );
    // Distinguish an already-hidden message from an invalid message.
    if (!result.rowCount) {
      const exists = await query(`SELECT 1 FROM messages WHERE id=$1 AND chat_id=$2`, [req.params.messageId, req.params.id]);
      if (!exists.rowCount) return res.status(404).json({ ok: false, message: "پیام پیدا نشد." });
    }
    const io = req.app.get("io");
    if (io) io.to(`user:${req.user.id}`).emit("inbox:changed", { chatId: req.params.id });
    return res.json({ ok: true, messageId: req.params.messageId });
  } catch (error) {
    console.error("Hide message for user error:", error);
    return res.status(500).json({ ok: false, message: "حذف پیام برای من انجام نشد." });
  }
}

async function deleteForAll(req, res) {
  try {
    await ensureChatSchema();
    const chat = await getChatRow(req.params.id, req.user.id);
    if (!chat) return res.status(404).json({ ok: false, message: "گفتگو پیدا نشد." });
    // A transaction and row lock make read/delete races deterministic.
    const { pool } = require("../db/pool");
    const client = await pool.connect();
    let deletedAt;
    try {
      await client.query("BEGIN");
      // Lock the chat first: coordinate with read updates and legal-hold changes.
      const chatLock = await client.query("SELECT legal_hold FROM chats WHERE id=$1 FOR UPDATE", [req.params.id]);
      if (chatLock.rows[0]?.legal_hold) {
        const err = new Error("به دلیل نگهداری حقوقی، حذف این پیام مجاز نیست."); err.status = 423; throw err;
      }
      const found = await client.query(
        `SELECT id, chat_id, sender_id, text, created_at, read_at, deleted_for_all_at
         FROM messages WHERE id=$1 AND chat_id=$2 FOR UPDATE`,
        [req.params.messageId, req.params.id]
      );
      const m = found.rows[0];
      if (!m) { const err = new Error("پیام پیدا نشد."); err.status = 404; throw err; }
      if (String(m.sender_id) !== String(req.user.id)) {
        const err = new Error("فقط فرستنده می‌تواند پیام را حذف کند."); err.status = 403; throw err;
      }
      if (m.deleted_for_all_at) {
        const err = new Error("این پیام قبلاً حذف شده است."); err.status = 409; throw err;
      }
      const maxMinutes = m.read_at ? 15 : 1440;
      if (Date.now() - new Date(m.created_at).getTime() > maxMinutes * 60000) {
        const err = new Error("مهلت حذف این پیام برای همه به پایان رسیده است."); err.status = 409; throw err;
      }
      const auditId = crypto.randomUUID();
      await client.query(
        `INSERT INTO message_deletion_audit (id,message_id,chat_id,actor_id,original_text,original_read_at)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [auditId, m.id, m.chat_id, req.user.id, m.text, m.read_at]
      );
      const updated = await client.query(
        `UPDATE messages SET text='این پیام حذف شده است', deleted_for_all_at=NOW()
         WHERE id=$1 RETURNING deleted_for_all_at`, [m.id]
      );
      deletedAt = updated.rows[0].deleted_for_all_at;
      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally { client.release(); }
    const payload = { chatId: req.params.id, messageId: req.params.messageId, deletedAt };
    const io = req.app.get("io");
    if (io) {
      io.to(`chat:${req.params.id}`).emit("chat:deleted", payload);
      io.to(`user:${chat.owner_id}`).emit("inbox:changed", { chatId: req.params.id });
      io.to(`user:${chat.requester_id}`).emit("inbox:changed", { chatId: req.params.id });
    }
    return res.json({ ok: true, ...payload });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ ok: false, message: error.message });
    console.error("Delete message error:", error);
    return res.status(500).json({ ok: false, message: "حذف پیام انجام نشد." });
  }
}

async function markRead(req, res) {
  try {
    const chat = await getChatRow(req.params.id, req.user.id);
    if (!chat) return res.status(404).json({ ok: false, message: "گفتگو پیدا نشد." });

    const ids = req.body?.messageIds;
    if (!Array.isArray(ids) || !ids.length || ids.length > 200 || !ids.every(isSpaceId)) {
      return res.status(400).json({ok:false, message:"پیام‌های نمایش‌داده‌شده مشخص نیستند."});
    }
    const readAt = new Date();
    const result = await query(
      `UPDATE messages
       SET read_at = $3
       WHERE chat_id = $1 AND id = ANY($4::uuid[])
         AND sender_id <> $2
         AND read_at IS NULL
         AND deleted_for_all_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM message_hidden_for_user h WHERE h.message_id=messages.id AND h.user_id=$2)
       RETURNING id`,
      [chat.id, req.user.id, readAt, ids]
    );

    const io = req.app.get("io");
    if (io && result.rowCount > 0) {
      io.to(`chat:${chat.id}`).emit("chat:read", {
        chatId: chat.id,
        messageIds: result.rows.map(row => row.id),
        readerId: req.user.id,
        readAt,
      });
      io.to(`user:${chat.owner_id}`).emit("inbox:changed", { chatId: req.params.id });
      io.to(`user:${chat.requester_id}`).emit("inbox:changed", { chatId: req.params.id });
    }

    return res.json({ ok: true, readCount: result.rowCount, readAt });
  } catch (error) {
    console.error("Mark read error:", error);
    return res.status(500).json({ ok: false, message: "ثبت وضعیت خوانده‌شدن انجام نشد." });
  }
}

async function unreadCount(req, res) {
  try {
    await ensureChatSchema();

    const chatType = normalizeChatType(req.query?.type);
    const isApprovedAgent =
      req.user.account_type === "agent" &&
      req.user.agency_status === "approved";

    let typeCondition;

    if (chatType === "agency") {
      if (!isApprovedAgent) {
        return res.status(403).json({
          ok: false,
          message: "دسترسی مشاور تأییدشده لازم است.",
        });
      }

      typeCondition = `c.chat_type IN ('personal', 'agency')`;
    } else {
      if (isApprovedAgent) {
        return res.json({
          ok: true,
          chatType: "personal",
          unreadCount: 0,
        });
      }

      typeCondition = `c.chat_type IN ('personal', 'agency')`;
    }

    const result = await query(
      `SELECT COUNT(*)::int AS count
       FROM messages m
       JOIN chats c ON c.id = m.chat_id
       WHERE (c.owner_id = $1 OR c.requester_id = $1)
         AND ${typeCondition}
         AND m.sender_id <> $1
         AND m.read_at IS NULL
      AND m.deleted_for_all_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM message_hidden_for_user h WHERE h.message_id=m.id AND h.user_id=$1)`,
      [req.user.id]
    );

    return res.json({
      ok: true,
      chatType,
      unreadCount: Number(result.rows[0]?.count || 0),
    });
  } catch {
    return res.status(500).json({
      ok: false,
      message: "دریافت تعداد پیام‌های خوانده‌نشده انجام نشد.",
    });
  }
}

module.exports = { ensureChatSchema, list, getOne, contactPreview, createOrGet, messages, send, deleteForAll, hideForMe, markRead, unreadCount, legalStatus, setArchive };
