const verification=require("../services/agencyProofE2E05.cjs");
const express = require("express");
const router = express.Router();

const { pool } = require("../db/pool");
const { requireAuth } = require("../middleware/auth.middleware");
const { getNetworkQuota, unlockNetworkOpportunity } = require("../services/networkOpportunity.service");

// پروفایل عمومی مشاور تأییدشده؛ بدون افشای شماره تماس، آدرس، کد ملی یا مدارک
router.get("/public/:userId", async (req, res) => {
  try {
    const userId = clean(req.params?.userId);

    if (!userId) {
      return res.status(400).json({
        ok: false,
        message: "شناسه مشاور معتبر نیست.",
      });
    }

    const profileResult = await pool.query(
      `SELECT
         u.id,
         u.full_name,
         u.created_at AS member_since,
         avr.agency_name,
         avr.responsible_name,
         avr.city,
         avr.created_at AS verified_request_date
       FROM users u
       LEFT JOIN LATERAL (
         SELECT agency_name, responsible_name, city, created_at, status
         FROM agency_verification_requests
         WHERE user_id = u.id
           AND status = 'approved'
         ORDER BY updated_at DESC, created_at DESC
         LIMIT 1
       ) avr ON TRUE
       WHERE u.id = $1
         AND u.is_active = TRUE
         AND u.account_type = 'agent'
         AND u.agency_status = 'approved'
       LIMIT 1`,
      [userId]
    );

    const row = profileResult.rows[0];

    if (!row || !row.agency_name) {
      return res.status(404).json({
        ok: false,
        message: "پروفایل عمومی مشاور پیدا نشد.",
      });
    }

    const listingsResult = await pool.query(
      `SELECT
         id,
         listing_type,
         category,
         custom_category,
         category_label,
         title,
         city,
         area,
         price,
         price_type,
         image_url,
         image_urls,
         created_at
       FROM spaces
       WHERE owner_id = $1
         AND status = 'active'
       ORDER BY created_at DESC
       LIMIT 12`,
      [userId]
    );

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS active_count
       FROM spaces
       WHERE owner_id = $1
         AND status = 'active'`,
      [userId]
    );

    const listings = listingsResult.rows.map((item) => {
      const imageUrls = Array.isArray(item.image_urls)
        ? item.image_urls.filter(Boolean).slice(0, 8)
        : [];

      const storedMainImage = String(item.image_url || "").trim();
      const imageUrl = storedMainImage && imageUrls.includes(storedMainImage)
        ? storedMainImage
        : (imageUrls[0] || storedMainImage || "");

      return {
        id: item.id,
        listingType: item.listing_type,
        category: item.category,
        customCategory: item.custom_category || "",
        categoryLabel: item.category_label || "",
        title: item.title,
        city: item.city,
        area: Number(item.area || 0),
        price: item.price,
        priceType: item.price_type || "monthly",
        imageUrl,
        imageUrls,
        createdAt: item.created_at,
      };
    });

    return res.json({
      ok: true,
      profile: {
        userId: row.id,
        agencyName: row.agency_name,
        responsibleName: row.responsible_name || row.full_name || "مشاور فضاجو",
        city: row.city || "",
        memberSince: row.member_since,
        verified: true,
        activeListingsCount: Number(countResult.rows[0]?.active_count || 0),
        listings,
      },
    });
  } catch (error) {
    console.error("public agency profile error:", error);
    return res.status(500).json({
      ok: false,
      message: "دریافت پروفایل عمومی مشاور انجام نشد.",
    });
  }
});

router.use(requireAuth);

const { promisify } = require("node:util");
const gzipFeed = promisify(require("node:zlib").gzip);
router.get("/matching", agencyFeed(false));
router.get("/matching/revision", agencyFeed(true));

function agencyFeed(revisionOnly) {
 return async (req, res) => {
  res.set("Cache-Control", "private, no-store");
  const denied = () => res.status(403).json({ok:false, message:"دسترسی به پنل مشاور تأیید نشد."});
  if (req.user.account_type !== "agent" || req.user.agency_status !== "approved") return denied();
  try {
    const { readAgencyFeed } = require("../services/agencyVisibilityME06.cjs");
    const data = {ok:true, ...await readAgencyFeed(req.user.id,revisionOnly)};
    res.vary("Accept-Encoding");
    if (revisionOnly || data.spaces.length < 50 || !req.get("accept-encoding") ||
        !req.acceptsEncodings("gzip")) return res.json(data);
    const compressed = await gzipFeed(JSON.stringify(data), {level: 1});
    res.set("Content-Encoding","gzip");
    return res.type("application/json").send(compressed);
  } catch (error) {
    if (error.status === 403) return denied();
    console.error("agency matching unavailable", error.code || "unknown");
    return res.status(503).json({ok:false, message:"تأیید فرصت‌ها ممکن نشد. دوباره تلاش کنید."});
  }
 };
}

router.use("/collaboration", require("./agencyCollaborationME04B2.routes"));

// سهمیه فرصت‌های شبکه مشاور تأییدشده
// Explicitly local-only wallet purchase of network credits. No real payment gateway.
router.get("/network/purchase-config", (req, res) => {
  const { getConfig } = require("../services/networkCreditPurchase.service");
  return res.json({ ok: true, ...getConfig() });
});
router.post("/network/purchase-credits", async (req, res) => {
  try {
    const { purchaseNetworkCredits } = require("../services/networkCreditPurchase.service");
    const result = await purchaseNetworkCredits({
      userId: req.user.id,
      quantity: req.body?.quantity,
      idempotencyKey: req.body?.idempotencyKey,
    });
    return res.json({ ok: true, ...result });
  } catch (error) {
    const status = error.status || ({ INVALID_USER:400, INVALID_QUANTITY:400, INVALID_IDEMPOTENCY_KEY:400 }[error.message] || 500);
    if (status === 500) console.error("network wallet purchase error:", error);
    return res.status(status).json({ ok:false, message: status===500 ? "خطا در ثبت خرید سهمیه." : error.message });
  }
});

router.get("/network/quota", async (req, res) => {
  try {
    const data = await getNetworkQuota(req.user.id);
    return res.json({ ok: true, ...data });
  } catch (error) {
    console.error("agency network quota error:", error);
    return res.status(error.status || 500).json({
      ok: false,
      message: error.message || "دریافت سهمیه فرصت‌های شبکه انجام نشد.",
    });
  }
});

// باز کردن یک فرصت شبکه؛ فقط این عملیات یک سهمیه مصرف می‌کند
router.post("/network/unlock", async (req, res) => {
  try {
    const requestSpaceId = clean(req.body?.requestSpaceId);
    const offerSpaceId = clean(req.body?.offerSpaceId);

    if (!requestSpaceId || !offerSpaceId) {
      return res.status(400).json({
        ok: false,
        message: "شناسه فایل و متقاضی برای دریافت فرصت لازم است.",
      });
    }

    // Initialize before leasing the transaction client, using the chat routes' schema.
    await require("../controllers/chats.controller").ensureChatSchema();
    await require("../services/trustSafety.service").ensureTrustSafetySchema();
    const result = await unlockNetworkOpportunity(
      req.user.id,
      requestSpaceId,
      offerSpaceId,
      { requestRevision: req.body?.requestRevision, offerRevision: req.body?.offerRevision }
    );

    const quota = await getNetworkQuota(req.user.id);

    return res.json({
      ok: true,
      ...result,
      quota,
    });
  } catch (error) {
    if (error.code === "NETWORK_CONTACT_UNAVAILABLE" || error.code === "NETWORK_PAIR_CHANGED") {
      return res.status(409).json({ ok: false, code: error.code, message: error.message });
    }
    if ([400,402,403,409].includes(error.status)) {
      return res.status(error.status).json({ ok: false, message: error.message });
    }
    console.error("agency network unlock error", error.code || "unknown");
    return res.status(503).json({
      ok: false, message: "وضعیت فرصت قابل تأیید نیست. سهمیه و فهرست را دوباره بررسی کنید.",
    });
  }
});


function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}

function pickDocument(documents, keys) {
  if (!documents) return null;

  let found = null;

  if (Array.isArray(documents)) {
    for (const item of documents) {
      if (!item) continue;
      const type = String(item.type || item.name || item.key || "").toLowerCase();
      if (keys.some((key) => type.includes(key.toLowerCase()))) {
        found = item;
        break;
      }
    }
  } else if (typeof documents === "object") {
    for (const key of keys) {
      if (documents[key]) {
        found = documents[key];
        break;
      }
    }
  }

  if (!found) return null;
  if (typeof found === "string") return found.trim() || null;

  if (typeof found === "object") {
    const safeRecord = {
      key: found.key || "",
      url: found.url || found.path || found.value || found.secure_url || "",
      originalFilename: found.originalFilename || found.originalName || "",
      mimeType: found.mimeType || found.mimetype || "",
    };

    if (!safeRecord.key && !safeRecord.url) return null;
    return JSON.stringify(safeRecord);
  }

  return null;
}

// وضعیت احراز مشاور برای حساب لاگین‌شده
router.get("/status", async (req, res) => {
  try {
    const userResult = await pool.query(
      `SELECT id, phone, account_type, system_role, agency_status
       FROM users
       WHERE id = $1
       LIMIT 1`,
      [req.user.id]
    );

    const user = userResult.rows[0];

    if (!user) {
      return res.status(404).json({
        ok: false,
        message: "حساب کاربری پیدا نشد.",
      });
    }

    const requestResult = await pool.query(
      `SELECT id, agency_name, responsible_name, city, address,
              phone, license_number, status, rejection_reason,
              national_card_front,national_card_back,business_license,created_at, updated_at
       FROM agency_verification_requests
       WHERE user_id = $1
       ORDER BY created_at DESC,id DESC
       LIMIT 1`,
      [user.id]
    );

    const latest=requestResult.rows[0];
    const canComplete=user.agency_status==="pending" && !verification.proof(user.id,latest||{}).every(Boolean);
    if(latest)for(const col of ["national_card_front","national_card_back","business_license"])delete latest[col];
    return res.json({
      ok: true,canComplete,
      agencyStatus: user.agency_status || "none",
      accountType: user.account_type || "user",
      systemRole: user.system_role || "user",
      request: requestResult.rows[0] || null,
    });
  } catch (error) {
    console.error("agency status error:", error);
    return res.status(500).json({
      ok: false,
      message: "دریافت وضعیت درخواست مشاور انجام نشد.",
    });
  }
});

// ثبت درخواست احراز مشاور املاک در PostgreSQL
router.post("/request", async (req, res) => {
  const client = await pool.connect();

  try {
    const {
      agencyName,
      agentName,
      responsibleName,
      city,
      address,
      phone,
      nationalId,
      nationalCode,
      licenseNumber,
      documents,
      nationalCardFront,
      nationalCardBack,
      businessLicense,
    } = req.body || {};

    const normalized = {
      agencyName: clean(agencyName),
      responsibleName: clean(responsibleName || agentName),
      city: clean(city),
      address: clean(address),
      phone: clean(req.user?.phone || phone),
      nationalCode: clean(nationalCode || nationalId),
      licenseNumber: clean(licenseNumber),
    };

    if (
      !normalized.agencyName ||
      !normalized.responsibleName ||
      !normalized.city ||
      !normalized.address ||
      !normalized.phone ||
      !normalized.nationalCode ||
      !normalized.licenseNumber
    ) {
      return res.status(400).json({
        ok: false,
        message: "اطلاعات ضروری درخواست احراز کامل نیست.",
      });
    }

    const frontDoc =
      clean(nationalCardFront) ||
      pickDocument(documents, [
        "nationalCardFront",
        "national_card_front",
        "cardFront",
        "front",
      ]);

    const backDoc =
      clean(nationalCardBack) ||
      pickDocument(documents, [
        "nationalCardBack",
        "national_card_back",
        "cardBack",
        "back",
      ]);

    const licenseDoc =
      clean(businessLicense) ||
      pickDocument(documents, [
        "businessLicense",
        "business_license",
        "license",
        "permit",
      ]);

    await client.query("BEGIN");

    // درخواست فقط برای همان حساب لاگین‌شده ثبت می‌شود.
    const userResult = await client.query(
      `SELECT id, phone, account_type, system_role, agency_status
       FROM users
       WHERE id = $1
       LIMIT 1 FOR UPDATE`,
      [req.user.id]
    );

    if (userResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({
        ok: false,
        message: "حساب کاربری پیدا نشد.",
      });
    }

    const user = userResult.rows[0];

    if (user.system_role === "admin") {
      await client.query("ROLLBACK");
      return res.status(403).json({
        ok: false,
        message: "حساب مدیر نمی‌تواند برای خودش درخواست مشاور املاک ثبت کند.",
      });
    }

    // شماره تماس درخواست از حساب احراز‌شده گرفته می‌شود، نه از ورودی قابل تغییر فرم.
    const latest=(await client.query(`SELECT id,national_card_front,national_card_back,business_license
       FROM agency_verification_requests WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE`,[user.id])).rows[0];
    if(!user.id || user.account_type==="agent"||user.agency_status==="approved"||
       (user.agency_status==="pending"&&verification.proof(user.id,latest||{}).every(Boolean))){
      await client.query("ROLLBACK");
      return res.status(409).json({ok:false,message:"درخواست فعال یا تأییدشده دارید."});
    }
    await verification.check(user.id,{
      national_card_front:frontDoc,national_card_back:backDoc,business_license:licenseDoc
    });
    normalized.phone = user.phone;

    // اگر قبلاً درخواست ثبت شده، همان درخواست را به‌روز می‌کنیم تا رکورد تکراری نسازیم.
    let requestResult;

    if (latest) {
      requestResult = await client.query(
        `UPDATE agency_verification_requests
         SET agency_name = $1,
             responsible_name = $2,
             city = $3,
             phone = $4,
             address = $5,
             national_code = $6,
             license_number = $7,
             national_card_front = $8,
             national_card_back = $9,
             business_license = $10,
             status = 'pending',
             rejection_reason = NULL,
             updated_at = NOW()
         WHERE id = $11
         RETURNING *`,
        [
          normalized.agencyName,
          normalized.responsibleName,
          normalized.city,
          normalized.phone,
          normalized.address,
          normalized.nationalCode,
          normalized.licenseNumber,
          frontDoc,
          backDoc,
          licenseDoc,
          latest.id,
        ]
      );
    } else {
      requestResult = await client.query(
        `INSERT INTO agency_verification_requests (
           user_id,
           agency_name,
           responsible_name,
           city,
           phone,
           address,
           national_code,
           license_number,
           national_card_front,
           national_card_back,
           business_license,
           status
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending')
         RETURNING *`,
        [
          user.id,
          normalized.agencyName,
          normalized.responsibleName,
          normalized.city,
          normalized.phone,
          normalized.address,
          normalized.nationalCode,
          normalized.licenseNumber,
          frontDoc,
          backDoc,
          licenseDoc,
        ]
      );
    }

    await client.query(
      `UPDATE users
       SET agency_status = 'pending',
           updated_at = NOW()
       WHERE id = $1`,
      [user.id]
    );

    await client.query("COMMIT");

    return res.status(201).json({
      ok: true,
      message: "درخواست احراز مشاور با موفقیت ثبت شد و در انتظار بررسی مدیریت فضاجو است.",
      request: requestResult.rows[0],
      agencyStatus: "pending",
    });
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackError) {
      console.error("agency request rollback error:", rollbackError);
    }

    if(error.status)return res.status(error.status).json({ok:false,message:error.message});
    console.error("agency request error:", error);

    return res.status(500).json({
      ok: false,
      message: "خطای داخلی سرور هنگام ثبت درخواست احراز مشاور.",
    });
  } finally {
    client.release();
  }
});

module.exports = router;
