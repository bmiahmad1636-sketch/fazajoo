const crypto = require("crypto");
const { ensurePolicy, smartInbox } = require("../services/notificationPolicyNT03.service");
const { pool, query } = require("../db/pool");
const {
  ensureSmartSearchSchema,
  matchingCards,
  withInferredCategory,
  inferCityFromRawText,
  reconcileSmartSearchNotificationsForUser,
} = require("../services/smartSearch.service");

function cleanCriteria(value, rawText = "") {
  const criteria = value && typeof value === "object" ? value : {};
  const bedrooms = Math.max(
    0,
    Number(criteria?.villaDetails?.bedrooms || criteria?.residentialDetails?.bedrooms || 0) || 0
  );

  const cleaned = {
    listingType: "wanted",
    category: ["parking", "residential", "villa", "storage", "warehouse", "shop", "land", "garden", "other"].includes(criteria.category)
      ? criteria.category
      : "other",
    categoryLabel: String(criteria.categoryLabel || "").trim().slice(0, 80),
    customCategory: String(criteria.customCategory || "").trim().slice(0, 160),
    title: String(criteria.title || "").trim().slice(0, 500),
    description: String(criteria.description || "").trim().slice(0, 1000),
    city: String(criteria.city || inferCityFromRawText(rawText) || "").trim().slice(0, 100),
    area: Math.max(0, Number(criteria.area) || 0),
    price: String(criteria.price || "").trim().slice(0, 100),
    residentialDetails: bedrooms ? { bedrooms } : {},
    villaDetails: bedrooms ? { bedrooms } : {},
  };

  return withInferredCategory(cleaned, rawText);
}


function normalizeComparableText(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/\u200c/g, " ")
    .replace(/\s+/g, " ");
}

function normalizeComparableNumber(value) {
  const digits = String(value ?? "")
    .replace(/[۰-۹]/g, (char) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(char)))
    .replace(/[٠-٩]/g, (char) => String("٠١٢٣٤٥٦٧٨٩".indexOf(char)))
    .replace(/[^\d.]/g, "");
  const number = Number(digits || 0);
  return Number.isFinite(number) ? number : 0;
}

function smartSearchIdentity(criteria, rawText, parse) {
  const intent = parse(rawText);
  const value = criteria && typeof criteria === "object" ? criteria : {};
  return JSON.stringify({
    filters: intent.status === 'ready_for_confirmation' ? intent.criteria : rawText,
    category: normalizeComparableText(value.category),
    customCategory: normalizeComparableText(value.customCategory),
    city: normalizeComparableText(value.city),
    area: normalizeComparableNumber(value.area),
    price: normalizeComparableNumber(value.price),
    bedrooms: normalizeComparableNumber(
      value?.villaDetails?.bedrooms || value?.residentialDetails?.bedrooms || 0
    ),
  });
}

function mapSearch(row) {
  return {
    id: row.id,
    rawText: row.raw_text,
    criteria: row.criteria || {},
    threshold: Number(row.threshold || 70),
    isActive: Boolean(row.is_active),
    bestSeenScore: Number(row.best_seen_score || 0),
    lastNotifiedAt: row.last_notified_at,
    lastCheckedAt: row.last_checked_at,
    unreadCount: Number(row.unread_count || 0),
    resultCount: Number(row.result_count || 0),
    createdAt: row.created_at,
  };
}

function mapNotification(row) {
  return {
    id: row.id,
    smartSearchId: row.smart_search_id,
    spaceId: row.visible_id ?? null,
    matchScore: Number(row.match_score || 0),
    reasons: Array.isArray(row.reasons) ? row.reasons : [],
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
    space: row.visible_id
      ? {
          id: row.visible_id,
          title: row.space_title,
          city: row.space_city,
          category: row.space_category,
          price: row.space_price,
          imageUrl: row.space_image_url || "",
        }
      : null,
  };
}

function invalidIntent(res) {
  return res.status(400).json({ ok:false, message:"لطفاً نوع فضا، شهر و شرایط درخواست را روشن‌تر بنویسید." });
}

async function preview(req, res) {
  try {
    const raw = typeof req.body?.rawText === 'string' ? req.body.rawText.trim() : '';
    if (raw.length < 4 || raw.length > 1000) return invalidIntent(res);
    const result = await matchingCards({
      user_id: req.user.id, raw_text: raw, criteria: cleanCriteria(req.body.criteria,raw), threshold: 0
    }, false);
    res.set("Cache-Control", "no-store");
    return res.json({ok:true,...result});
  } catch {
    return res.status(500).json({ok:false,message:"دریافت نتیجه انجام نشد. دوباره تلاش کنید."});
  }
}

async function list(req, res) {
  try {
    await ensureSmartSearchSchema();
    await reconcileSmartSearchNotificationsForUser(req.user.id);
    const result = await query(
      `SELECT ss.*,
              COUNT(n.id)::int AS result_count,
              COUNT(n.id) FILTER (WHERE n.is_read=FALSE)::int AS unread_count
       FROM smart_searches ss
       LEFT JOIN (
         SELECT id, smart_search_id, is_read FROM smart_search_notifications
         WHERE user_id=$1 AND NOT shared_delivery
         UNION ALL
         SELECT d.id, link.smart_search_id, d.is_read
         FROM smart_search_notifications d
         JOIN smart_search_notice_matches link ON link.notification_id=d.id
         WHERE d.user_id=$1 AND d.shared_delivery
       ) n ON n.smart_search_id=ss.id
       WHERE ss.user_id=$1
       GROUP BY ss.id
       ORDER BY ss.created_at DESC`,
      [req.user.id]
    );
    const searches = result.rows.map(mapSearch);
    if (req.query.cards === '1') {
      res.set("Cache-Control", "no-store");
      for (const [i, row] of result.rows.entries()) {
        searches[i].preview = await matchingCards(row, true);
      }
    }
    return res.json({ ok: true, searches });
  } catch (error) {
    console.error("List smart searches error:", error);
    return res.status(500).json({ ok: false, message: "دریافت پیگیری‌های هوشمند انجام نشد." });
  }
}

async function create(req, res) {
  try {
    await ensureSmartSearchSchema();
    // Reject legacy automatic saves, even from an out-of-date client.
    if (req.body?.follow !== true) return res.status(400).json({ok:false,message:"برای پیگیری، «خبرم کن» را بزنید."});
    const rawText = typeof req.body.rawText === 'string' ? req.body.rawText.trim() : '';
    if (rawText.length > 1000) return invalidIntent(res);
    const criteria = cleanCriteria(req.body?.criteria, rawText);
    const threshold = Math.max(70, Math.min(100, Number(req.body?.threshold) || 70));

    if (rawText.length < 4) {
      return res.status(400).json({ ok: false, message: "درخواست جستجو خیلی کوتاه است." });
    }

    const { parsePersianSearchSM03A } = await import("../../../shared/match-v2/persian-search-sm03a.mjs");
    if (parsePersianSearchSM03A(rawText).status !== 'ready_for_confirmation') return invalidIntent(res);
    const requestedIdentity = smartSearchIdentity(criteria, rawText, parsePersianSearchSM03A);
    const client = await pool.connect();
    let created;
    try {
      await client.query("BEGIN");
      // Serialize two simultaneous follow clicks for this account, just as in B7.
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
      const existing = await client.query(
        `SELECT * FROM smart_searches WHERE user_id=$1
         ORDER BY is_active DESC, created_at DESC, id FOR UPDATE`, [req.user.id]
      );
      const duplicate = existing.rows.find(row =>
        smartSearchIdentity(row.criteria, row.raw_text, parsePersianSearchSM03A) === requestedIdentity
      );
      if (duplicate && !duplicate.is_active) {
        const resumed = await client.query(
          "UPDATE smart_searches SET is_active=TRUE, notify_after=statement_timestamp(), updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING *",
          [duplicate.id, req.user.id]);
        await client.query("COMMIT");
        return res.json({ok:true, search:mapSearch(resumed.rows[0])});
      }
      if (duplicate) {
        await client.query("COMMIT");
        return res.json({
          ok: true,
          message: "این پیگیری از قبل فعال است.",
          search: mapSearch(duplicate),
        });
      }
      const result = await client.query(
        `INSERT INTO smart_searches
          (id,user_id,raw_text,criteria,threshold,is_active,best_seen_score,notify_after)
         VALUES ($1,$2,$3,$4::jsonb,$5,TRUE,$6,statement_timestamp())
         RETURNING *`,
        [crypto.randomUUID(), req.user.id, rawText, JSON.stringify(criteria), threshold,
         Math.max(0, Math.min(100, Number(req.body?.bestSeenScore) || 0))]
      );
      created = result.rows[0];
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }

    return res.status(201).json({
      ok: true,
      message: `پیگیری آگهی‌های جدید با حداقل ${threshold}٪ تطابق فعال شد.`,
      search: mapSearch(created),
    });
  } catch (error) {
    console.error("Create smart search error:", error);
    return res.status(500).json({ ok: false, message: "فعال‌کردن پیگیری هوشمند انجام نشد." });
  }
}

async function toggle(req, res) {
  try {
    await ensureSmartSearchSchema();

    const client = await pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [req.user.id]);
      const duplicateError = () => res.status(409).json({ok:false,message:"پیگیری مشابهی از قبل فعال است."});
      async function alreadyActive(criteria, text) {
        const {parsePersianSearchSM03A:parse} = await import("../../../shared/match-v2/persian-search-sm03a.mjs");
        const existing = await client.query(
          "SELECT criteria,raw_text FROM smart_searches WHERE user_id=$1 AND id<>$2 AND is_active IS TRUE",
          [req.user.id,req.params.id]);
        const identity = smartSearchIdentity(criteria,text,parse);
        return existing.rows.some(r => smartSearchIdentity(r.criteria,r.raw_text,parse) === identity);
      }
      const current = await client.query(
        `SELECT * FROM smart_searches WHERE id=$1 AND user_id=$2 LIMIT 1 FOR UPDATE`,
        [req.params.id, req.user.id]
      );
      if (!current.rows[0]) {
        return res.status(404).json({ ok: false, message: "پیگیری پیدا نشد." });
      }

      const row = current.rows[0];
      const hasEditPayload =
        Object.prototype.hasOwnProperty.call(req.body || {}, "rawText") ||
        Object.prototype.hasOwnProperty.call(req.body || {}, "criteria");

      if (hasEditPayload) {
        const rawText = String(req.body?.rawText ?? row.raw_text).trim();
        const {parsePersianSearchSM03A} = await import("../../../shared/match-v2/persian-search-sm03a.mjs");
        if (rawText.length > 1000 || parsePersianSearchSM03A(rawText).status !== 'ready_for_confirmation') return invalidIntent(res);
        if (rawText.length < 4) {
          return res.status(400).json({ ok: false, message: "درخواست جستجو خیلی کوتاه است." });
        }

        const criteria = cleanCriteria(req.body?.criteria ?? row.criteria, rawText);
        const threshold = Math.max(
          70,
          Math.min(100, Number(req.body?.threshold ?? row.threshold) || 70)
        );
        // Editing must preserve the active flag, including a concurrent pause.
        if (row.is_active && await alreadyActive(criteria, rawText)) return duplicateError();
        // Only a material change starts a fresh window. Replaying an edit
        // must not skip a pending notification. A paused edit stays paused.
        const changed = threshold !== row.threshold ||
          smartSearchIdentity(criteria, rawText, parsePersianSearchSM03A) !==
          smartSearchIdentity(row.criteria, row.raw_text, parsePersianSearchSM03A);
        const result = await client.query(
          `UPDATE smart_searches
           SET raw_text=$3,
               criteria=$4::jsonb,
               threshold=$5,
               notify_after=CASE WHEN is_active AND $7 THEN statement_timestamp() ELSE notify_after END,
               best_seen_score=CASE WHEN $7 THEN $6 ELSE best_seen_score END,
               last_checked_at=CASE WHEN $7 THEN NULL ELSE last_checked_at END,
               updated_at=NOW()
           WHERE id=$1 AND user_id=$2
           RETURNING *`,
          [
            req.params.id,
            req.user.id,
            rawText,
            JSON.stringify(criteria),
            threshold,
            Math.max(0, Math.min(100, Number(req.body?.bestSeenScore) || 0)),
            changed,
          ]
        );

        if (!result.rowCount) return res.status(404).json({ok:false, message:"پیگیری پیدا نشد."});
        await client.query("COMMIT");
        committed = true;
        return res.json({
          ok: true,
          message: "پیگیری ویرایش شد.",
          search: mapSearch(result.rows[0]),
        });
      }

      const isActive = req.body?.isActive;
      if (typeof isActive !== "boolean" || (isActive && req.body.follow !== true)) {
        return res.status(400).json({ok:false, message:"وضعیت پیگیری را تأیید کنید."});
      }
      if (isActive) {
        const {parsePersianSearchSM03A} = await import("../../../shared/match-v2/persian-search-sm03a.mjs");
        if (parsePersianSearchSM03A(row.raw_text).status !== 'ready_for_confirmation') return invalidIntent(res);
      }
      if (isActive && await alreadyActive(row.criteria, row.raw_text)) return duplicateError();
      const result = await client.query(
        `UPDATE smart_searches SET is_active=$3,
           notify_after=CASE WHEN $3 AND NOT is_active THEN statement_timestamp() ELSE notify_after END,
           updated_at=NOW()
         WHERE id=$1 AND user_id=$2 RETURNING *`,
        [req.params.id, req.user.id, isActive]
      );
      if (!result.rowCount) return res.status(404).json({ok:false, message:"پیگیری پیدا نشد."});
      await client.query("COMMIT");
      committed = true;
      return res.json({ ok: true, search: mapSearch(result.rows[0]) });
    } finally {
      try { if (!committed) await client.query("ROLLBACK"); }
      finally { client.release(); }
    }
  } catch (error) {
    console.error("Update smart search error:", error);
    return res.status(500).json({ ok: false, message: "به‌روزرسانی پیگیری انجام نشد." });
  }
}

async function remove(req, res) {
  try {
    await ensureSmartSearchSchema();
    const result = await query(`DELETE FROM smart_searches WHERE id=$1 AND user_id=$2`, [req.params.id, req.user.id]);
    if (!result.rowCount) return res.status(404).json({ ok: false, message: "پیگیری پیدا نشد." });
    return res.json({ ok: true, message: "پیگیری حذف شد." });
  } catch (error) {
    console.error("Remove smart search error:", error);
    return res.status(500).json({ ok: false, message: "حذف پیگیری انجام نشد." });
  }
}

async function notifications(req, res) {
  res.set("Cache-Control", "private, no-store");
  try {
    await ensureSmartSearchSchema();
    await ensurePolicy();
    await reconcileSmartSearchNotificationsForUser(req.user.id);
    const result = await query(
      `SELECT n.*,s.id AS visible_id,
              s.title AS space_title,
              s.city AS space_city,
              s.category AS space_category,
              s.price AS space_price,
              s.image_url AS space_image_url
       FROM (${smartInbox}) n
       LEFT JOIN spaces s ON s.id=n.space_id AND s.status='active'
       AND EXISTS (SELECT 1 FROM users owner WHERE owner.id=s.owner_id AND owner.is_active IS TRUE)
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 50`,
      [req.user.id]
    );
    const countResult = await query(`SELECT COUNT(DISTINCT space_id)::int AS unread_count FROM smart_search_notifications WHERE user_id=$1 AND NOT is_read`, [req.user.id]);
    const unreadCount = Number(countResult.rows[0].unread_count || 0);
    return res.json({ ok: true, unreadCount, notifications: result.rows.map(mapNotification) });
  } catch (error) {
    console.error("Smart notifications error:", error);
    return res.status(500).json({ ok: false, message: "دریافت اعلان‌های هوشمند انجام نشد." });
  }
}

async function markRead(req, res) {
  try {
    await ensureSmartSearchSchema();
    await query(
      `UPDATE smart_search_notifications SET is_read=TRUE, nt03_read_at=COALESCE(nt03_read_at,NOW()) WHERE user_id=$2 AND NOT is_read
         AND space_id=(SELECT space_id FROM smart_search_notifications WHERE id=$1 AND user_id=$2)`,
      [req.params.id, req.user.id]
    );
    return res.json({ ok: true });
  } catch (error) {
    console.error("Mark smart notification read error:", error);
    return res.status(500).json({ ok: false, message: "ثبت مشاهده اعلان انجام نشد." });
  }
}

async function markAllRead(req, res) {
  try {
    await ensureSmartSearchSchema();
    await query(`UPDATE smart_search_notifications SET is_read=TRUE, nt03_read_at=COALESCE(nt03_read_at,NOW()) WHERE user_id=$1 AND is_read=FALSE`, [req.user.id]);
    return res.json({ ok: true });
  } catch (error) {
    console.error("Mark all smart notifications read error:", error);
    return res.status(500).json({ ok: false, message: "ثبت مشاهده اعلان‌ها انجام نشد." });
  }
}

module.exports = { preview, list, create, toggle, remove, notifications, markRead, markAllRead };
