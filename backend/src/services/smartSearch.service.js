const crypto = require("crypto");
const { pool, query } = require("../db/pool");

let schemaPromise = null;

function ensureSmartSearchSchema() {
  if (!schemaPromise) {
    schemaPromise = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS smart_searches (
          id UUID PRIMARY KEY,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          raw_text TEXT NOT NULL,
          criteria JSONB NOT NULL DEFAULT '{}'::jsonb,
          threshold INTEGER NOT NULL DEFAULT 70 CHECK (threshold BETWEEN 1 AND 100),
          is_active BOOLEAN NOT NULL DEFAULT TRUE,
          best_seen_score INTEGER NOT NULL DEFAULT 0,
          last_notified_at TIMESTAMPTZ,
          notify_after TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);

      await query(`
        ALTER TABLE smart_searches
        ADD COLUMN IF NOT EXISTS last_checked_at TIMESTAMPTZ
      `);

      await query(`
        CREATE INDEX IF NOT EXISTS idx_smart_searches_user_active
        ON smart_searches(user_id, is_active, created_at DESC)
      `);

      await query(`
        CREATE TABLE IF NOT EXISTS smart_search_notifications (
          id UUID PRIMARY KEY,
          smart_search_id UUID REFERENCES smart_searches(id) ON DELETE SET NULL,
          shared_delivery BOOLEAN NOT NULL DEFAULT TRUE,
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          space_id UUID NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
          match_score INTEGER NOT NULL CHECK (match_score BETWEEN 0 AND 100),
          reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
          is_read BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (smart_search_id, space_id)
        )
      `);

      await query(`ALTER TABLE smart_search_notifications ADD COLUMN IF NOT EXISTS archive_override BOOLEAN`);
      await query(`ALTER TABLE smart_search_notifications ADD COLUMN IF NOT EXISTS nt03_archived_at TIMESTAMPTZ`);
      await query(`ALTER TABLE smart_search_notifications ADD COLUMN IF NOT EXISTS nt03_read_at TIMESTAMPTZ`);

      await query(`
        CREATE INDEX IF NOT EXISTS idx_smart_notifications_user_read
        ON smart_search_notifications(user_id, is_read, created_at DESC)
      `);
      // Fail closed on a pre-B15 schema. Migration is an explicit offline step.
      await query(`SELECT shared_delivery FROM smart_search_notifications LIMIT 0`);
      await query(`-- Old rows keep all fields. Only deliveries from B15 participate in this index.
CREATE UNIQUE INDEX IF NOT EXISTS uq_smart_shared_delivery
  ON smart_search_notifications(user_id, space_id) WHERE shared_delivery;
CREATE INDEX IF NOT EXISTS idx_smart_legacy_delivery
  ON smart_search_notifications(user_id, space_id) WHERE NOT shared_delivery;

-- A search can be removed without erasing another search's delivery.
CREATE TABLE IF NOT EXISTS smart_search_notice_matches (
  notification_id UUID NOT NULL REFERENCES smart_search_notifications(id) ON DELETE CASCADE,
  smart_search_id UUID NOT NULL REFERENCES smart_searches(id) ON DELETE CASCADE,
  match_score INTEGER NOT NULL CHECK (match_score BETWEEN 0 AND 100),
  reasons JSONB NOT NULL,
  PRIMARY KEY (smart_search_id, notification_id)
);
CREATE INDEX IF NOT EXISTS idx_smart_matches_notification
  ON smart_search_notice_matches(notification_id);
`);
    })().catch((error) => {
      schemaPromise = null;
      throw error;
    });
  }

  return schemaPromise;
}

function normalizeText(value = "") {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/(?:\u200c|\u200d|\u200e|\u200f)/g, " ")
    .replace(/[يى]/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[ۀة]/g, "ه")
    .replace(/[ؤ]/g, "و")
    .replace(/[إأٱآ]/g, "ا")
    .replace(/[َُِّْٰ]/g, "")
    .replace(/[،,؛;:_–—/\\()[\]{}-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizePlace(value = "") {
  return normalizeText(value)
    .replace(/^(استان|شهرستان|شهر|بخش|منطقه)\s+/g, "")
    .replace(/\s+(استان|شهرستان|شهر)$/g, "")
    .trim();
}

function compactPlace(value = "") {
  return normalizePlace(value)
    .replace(/\b(استان|شهرستان|شهر|بخش|منطقه)\b/g, " ")
    .replace(/\s+/g, "");
}

function inferCityFromRawText(rawText = "") {
  const text = normalizeText(rawText);
  if (!text) return "";

  const patterns = [
    /(?:^|\s)در\s+([ا-ی][ا-ی\s]{1,60})$/,
    /(?:^|\s)توی\s+([ا-ی][ا-ی\s]{1,60})$/,
    /(?:^|\s)داخل\s+([ا-ی][ا-ی\s]{1,60})$/,
    /(?:^|\s)شهر\s+([ا-ی][ا-ی\s]{1,60})$/,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (!match?.[1]) continue;
    const city = normalizePlace(match[1]).trim();
    if (city.length >= 2) return city;
  }

  return "";
}

function sameCity(requestCity = "", offerCity = "", rawText = "") {
  const request = compactPlace(requestCity || inferCityFromRawText(rawText));
  const offer = compactPlace(offerCity);

  if (!request || !offer) return false;

  if (request === offer) return true;

  if (
    Math.min(request.length, offer.length) >= 4 &&
    (request.includes(offer) || offer.includes(request))
  ) {
    return true;
  }

  // حذف نام استان/پسوندهای رایج در صورت ذخیره‌شدن همراه شهر
  const provinceWords = [
    "گیلان","مازندران","گلستان","تهران","البرز","قزوین","زنجان","اردبیل",
    "اذربایجانشرقی","اذربایجانغربی","کردستان","کرمانشاه","همدان","مرکزی",
    "قم","اصفهان","یزد","کرمان","فارس","بوشهر","هرمزگان","خوزستان","ایلام",
    "لرستان","چهارمحالوبختیاری","کهگیلویهوبویراحمد","خراسانرضوی",
    "خراسانشمالی","خراسانجنوبی","سمنان","سیستانوبلوچستان"
  ];

  const stripProvince = (value) => {
    let result = value;
    for (const province of provinceWords) {
      result = result.replace(province, "");
    }
    return result;
  };

  const requestCore = stripProvince(request);
  const offerCore = stripProvince(offer);

  return (
    requestCore === offerCore ||
    (
      Math.min(requestCore.length, offerCore.length) >= 4 &&
      (requestCore.includes(offerCore) || offerCore.includes(requestCore))
    )
  );
}


const PRIMARY_CATEGORY_RULES = [
  { category: "villa", words: ["ویلا", "ویلای", "اقامتگاه"] },
  { category: "residential", words: ["آپارتمان", "خانه", "منزل", "مسکونی", "سوئیت", "پنت هاوس", "پنت‌هاوس"] },
  { category: "parking", words: ["پارکینگ", "جای پارک", "پارک خودرو"] },
  { category: "storage", words: ["انبار", "انباری"] },
  { category: "warehouse", words: ["سوله", "کارگاه", "صنعتی"] },
  { category: "shop", words: ["مغازه", "فروشگاه", "تجاری"] },
  { category: "garden", words: ["باغ", "باغچه", "باغ میوه", "باغ کشاورزی"] },
  { category: "land", words: ["قطعه زمین", "زمین"] },
];

function inferPrimaryCategory(rawText = "", fallback = "other") {
  const text = normalizeText(rawText);
  const candidates = [];

  for (const rule of PRIMARY_CATEGORY_RULES) {
    for (const word of rule.words) {
      const normalizedWord = normalizeText(word);
      const index = text.indexOf(normalizedWord);
      if (index >= 0) {
        candidates.push({ category: rule.category, index, length: normalizedWord.length });
      }
    }
  }

  candidates.sort((a, b) => a.index - b.index || b.length - a.length);
  return candidates[0]?.category || fallback || "other";
}

function withInferredCategory(criteria = {}, rawText = "") {
  const inferred = inferPrimaryCategory(rawText, criteria.category || "other");
  return inferred === criteria.category ? criteria : { ...criteria, category: inferred };
}

function toNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const persian = "۰۱۲۳۴۵۶۷۸۹";
  const arabic = "٠١٢٣٤٥٦٧٨٩";
  const normalized = String(value || "")
    .replace(/[۰-۹]/g, (digit) => persian.indexOf(digit))
    .replace(/[٠-٩]/g, (digit) => arabic.indexOf(digit))
    .replace(/[٬,]/g, "");
  const match = normalized.match(/\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

function getBedrooms(value = {}) {
  return Math.max(
    0,
    Number(
      value?.villaDetails?.bedrooms ??
        value?.villa_details?.bedrooms ??
        value?.residentialDetails?.bedrooms ??
        value?.residential_details?.bedrooms ??
        0
    ) || 0
  );
}

function scoreSmartCriteria(criteria = {}, offer = {}, rawText = "") {
  const requestCategory = String(criteria.category || "other");
  const offerCategory = String(offer.category || "other");

  if (requestCategory !== "other" && requestCategory !== offerCategory) {
    return { score: 0, reasons: [], eligible: false };
  }

  let score = 45;
  const reasons = ["نوع فضا مناسب"];

  const requestCity = normalizePlace(criteria.city) || inferCityFromRawText(rawText);
  const offerCity = normalizePlace(offer.city);
  const cityMatched = sameCity(requestCity, offerCity, rawText);
  if (offerCity) {
    if (cityMatched) {
      score += 30;
      reasons.push("شهر یکسان");
    } else if (requestCity) {
      score -= 10;
    }
  }

  const requestArea = toNumber(criteria.area);
  const offerArea = toNumber(offer.area);
  if (requestArea > 0 && offerArea > 0) {
    const diff = Math.abs(requestArea - offerArea) / Math.max(requestArea, 1);
    if (diff <= 0.25) {
      score += 10;
      reasons.push("متراژ نزدیک");
    } else if (diff <= 0.5) {
      score += 5;
      reasons.push("متراژ قابل قبول");
    } else {
      score -= 5;
    }
  }

  const budget = toNumber(criteria.price);
  const offerPrice = toNumber(offer.price);
  if (budget > 0 && offerPrice > 0) {
    if (offerPrice <= budget) {
      score += 10;
      reasons.push("در محدوده بودجه");
    } else if (offerPrice <= budget * 1.2) {
      score += 3;
      reasons.push("نزدیک به بودجه");
    } else {
      score -= 10;
    }
  }

  const requestBedrooms = getBedrooms(criteria);
  const offerBedrooms = getBedrooms(offer);
  if (requestBedrooms > 0 && offerBedrooms > 0) {
    if (offerBedrooms >= requestBedrooms) {
      score += 8;
      reasons.push("تعداد خواب مناسب");
    } else {
      score -= 5;
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  return { score, reasons: [...new Set(reasons)], eligible: true };
}

// Both entry points evaluate the saved text against a fresh SQL row. The
// preview decides stated filters only. Consent, visibility and the persisted
// notification threshold are separate requirements for sending an alert.
const offerFields = `
  s.id, s.owner_id, s.listing_type, s.category, s.status, s.city, s.area,
  s.price, s.price_type, s.residential_details, s.villa_details, s.garden_details,
  s.shop_details, s.space_attributes, s.legal_hold, s.xmin::text AS revision`;

const visiblePair = `
  ss.is_active IS TRUE AND s.owner_id <> ss.user_id
  AND s.status='active' AND s.listing_type='offer' AND s.legal_hold IS FALSE
  AND EXISTS (SELECT 1 FROM users WHERE id=s.owner_id AND is_active IS TRUE)
  AND EXISTS (SELECT 1 FROM users WHERE id=ss.user_id AND is_active IS TRUE)
  AND NOT EXISTS (
    SELECT 1 FROM user_blocks b
    WHERE (b.blocker_id=ss.user_id AND b.blocked_id=s.owner_id)
       OR (b.blocker_id=s.owner_id AND b.blocked_id=ss.user_id)
  )`;

// Notification-only condition. Keep catalog results and previous notices intact.
// Compare in SQL so microseconds are never lost in a JS Date conversion.
const newForFollow = "s.created_at > ss.notify_after";
// Never resurrect a historical delivery, including read or archived notices.
// For new shared alerts a later match still needs its own association.
const unreported = `NOT EXISTS (
  SELECT 1 FROM smart_search_notifications n
  WHERE n.user_id=ss.user_id AND n.space_id=s.id AND NOT n.shared_delivery
) AND NOT EXISTS (
  SELECT 1 FROM smart_search_notifications n
  JOIN smart_search_notice_matches link ON link.notification_id=n.id
  WHERE n.user_id=ss.user_id AND n.space_id=s.id AND n.shared_delivery
    AND link.smart_search_id=ss.id
)`;

async function prepareFollow(saved) {
  const { prepareRowCheck } = await import("./smartSearchRows.mjs");
  const checker = prepareRowCheck(saved.raw_text);
  if (!checker.ready) return null;
  const criteria = { ...saved.criteria, category: checker.category, city: checker.city };
  function assess(row) {
    if (row.category !== checker.category) return null;
    const result = checker.inspect(row, saved.user_id);
    if (result.offerId !== row.id || result.status !== "matches_stated_filters") return null;
    const scored = scoreSmartCriteria(criteria, row, saved.raw_text);
    if (!scored.eligible || scored.score < saved.threshold) return null;
    return {
      id: crypto.randomUUID(), space_id: row.id, revision: row.revision,
      score: scored.score, reasons: scored.reasons
    };
  }
  return {category: checker.category, assess};
}

// Recheck consent, request, offer revision and visibility at write time.
// A concurrent pause/edit or an already delivered pair must not advance stats.
const checkedMatches = `
  WITH current_search AS (
    SELECT * FROM smart_searches
    WHERE id=$1 AND user_id=$2 AND raw_text=$3 AND criteria=$4::jsonb
      AND threshold=$5 AND is_active IS TRUE
    FOR UPDATE
  ), checked AS (
    SELECT m.id, ss.id AS search_id, ss.user_id, s.id AS space_id, m.score, m.reasons
    FROM current_search ss
    CROSS JOIN jsonb_to_recordset($6::jsonb)
      AS m(id uuid, space_id uuid, revision text, score integer, reasons jsonb)
    JOIN spaces s ON s.id=m.space_id AND s.xmin::text=m.revision
    WHERE m.score >= ss.threshold AND ${visiblePair} AND ${newForFollow}
    ORDER BY s.id FOR SHARE OF s
  )`;

// One statement for the direct and reconciliation paths. The partial unique
// index serializes competing inserts even when neither sees the other yet.
// Do not reset the original id, creation time, read flag or archive fields.
const deliver = `${checkedMatches}, notices AS (
    INSERT INTO smart_search_notifications AS n
      (id, smart_search_id, user_id, space_id, match_score, reasons, shared_delivery)
    SELECT id, search_id, user_id, space_id, score, reasons, TRUE
    FROM checked ORDER BY space_id
    ON CONFLICT (user_id, space_id) WHERE shared_delivery DO UPDATE
    SET match_score=GREATEST(n.match_score, EXCLUDED.match_score),
        reasons=CASE WHEN EXCLUDED.match_score>n.match_score THEN EXCLUDED.reasons ELSE n.reasons END
    RETURNING id, user_id, space_id
  ), delivered AS (
    INSERT INTO smart_search_notice_matches
      (notification_id, smart_search_id, match_score, reasons)
    SELECT n.id, c.search_id, c.score, c.reasons FROM notices n
    JOIN checked c USING (user_id, space_id)
    ON CONFLICT (smart_search_id, notification_id) DO NOTHING
    RETURNING match_score
  )
  UPDATE smart_searches
  SET best_seen_score=GREATEST(best_seen_score, (SELECT max(match_score) FROM delivered)),
      last_notified_at=NOW(), last_checked_at=NOW(), updated_at=NOW()
  WHERE id=$1 AND EXISTS (SELECT 1 FROM delivered)`;

function deliveryValues(saved, matches) {
  return [saved.id, saved.user_id, saved.raw_text, JSON.stringify(saved.criteria),
    saved.threshold, JSON.stringify(matches)];
}

// Read-only snapshot. For saved cards take the identity and all criteria from
// the logged-in owner's saved row. Never take a saved id or user id from JSON.
async function matchingCards(saved, isSaved) {
  if (isSaved && !saved.is_active) return { ready: false, cards: [], total: 0 };
  const follow = await prepareFollow(saved);
  if (!follow) return { ready: false, cards: [], total: 0 };
  const limit = isSaved ? 3 : 12;
  const cards = [];
  let total = 0;
  const source = isSaved
    ? "SELECT user_id, is_active FROM smart_searches WHERE user_id=$1 AND id=$3 AND raw_text=$4 AND criteria=$5::jsonb AND threshold=$6"
    : "SELECT $1::uuid AS user_id, TRUE AS is_active";
  const params = [saved.user_id, follow.category];
  if (isSaved) params.push(saved.id, saved.raw_text, JSON.stringify(saved.criteria), saved.threshold);
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query("SET LOCAL statement_timeout = '5000ms'");
    await client.query(
      `DECLARE candidates NO SCROLL CURSOR FOR
       SELECT ${offerFields}, s.title FROM spaces s CROSS JOIN (${source}) ss
       WHERE s.category=$2 AND ${visiblePair} ORDER BY s.created_at DESC,s.id`, params);
    for (;;) {
      const {rows} = await client.query("FETCH 100 FROM candidates");
      for (const row of rows) {
        const hit = follow.assess(row);
        if (!hit) continue;
        total++;
        if (cards.length === limit && hit.score <= cards.at(-1).score) continue;
        const offer = isSaved ? {id:row.id, title:row.title, area:row.area, city:row.city} : {id:row.id};
        cards.push({offer, score:hit.score, reasons:hit.reasons});
        cards.sort((a,b) => b.score - a.score);
        if (cards.length > limit) cards.pop();
      }
      if (rows.length < 100) break;
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  return {ready:true, cards, total};
}

async function createNotificationsForNewOffer(offer, ownerId) {
  try {
    if (!offer?.id || !ownerId || (offer.listingType || offer.listing_type) === "wanted") return;
    if (offer.status && offer.status !== "active") return;
    await ensureSmartSearchSchema();
    let cursor = null;
    for (;;) {
      const { rows } = await query(
        `SELECT ss.id AS search_id, ss.user_id, ss.raw_text, ss.criteria, ss.threshold, ${offerFields}
         FROM smart_searches ss CROSS JOIN spaces s
         WHERE s.id=$1 AND s.owner_id=$2 AND ($3::uuid IS NULL OR ss.id>$3)
           AND ${visiblePair} AND ${newForFollow} AND ${unreported}
         ORDER BY ss.id LIMIT 40`, [offer.id, ownerId, cursor]
      );
      const checked = [];
      for (const {search_id, user_id, raw_text, criteria, threshold, ...row} of rows) {
        const saved = {id:search_id, user_id, raw_text, criteria, threshold};
        const follow = await prepareFollow(saved);
        const match = follow?.assess(row);
        if (!match) {
          checked.push({id:search_id, raw_text, criteria});
          continue;
        }
        await query(deliver, deliveryValues(saved, [match]));
      }
      if (checked.length) {
        await query(
          `UPDATE smart_searches ss SET last_checked_at=NOW(), updated_at=NOW()
           FROM jsonb_to_recordset($1::jsonb) AS c(id uuid, raw_text text, criteria jsonb)
           WHERE ss.id=c.id AND ss.raw_text=c.raw_text AND ss.criteria=c.criteria AND ss.is_active IS TRUE`,
          [JSON.stringify(checked)]
        );
      }
      if (rows.length < 40) break;
      cursor = rows.at(-1).search_id;
    }
  } catch (error) {
    console.error("Smart search notification error:", error.code || error.name);
  }
}

async function reconcileSmartSearchNotificationsForUser(userId) {
  await ensureSmartSearchSchema();
  const { rows: searches } = await query(
    `SELECT id, user_id, raw_text, criteria, threshold FROM smart_searches
     WHERE user_id=$1 AND is_active IS TRUE ORDER BY id`, [userId]
  );
  for (const saved of searches) {
    const follow = await prepareFollow(saved);
    if (!follow) continue;
    let cursor = null;
    for (;;) {
      const { rows } = await query(
        `SELECT ${offerFields} FROM spaces s CROSS JOIN smart_searches ss
         WHERE ss.id=$1 AND ss.user_id=$2 AND s.category=$4 AND ($3::uuid IS NULL OR s.id>$3)
           AND ${visiblePair} AND ${newForFollow} AND ${unreported}
         ORDER BY s.id LIMIT 20`, [saved.id, userId, cursor, follow.category]
      );
      const matches = rows.map(follow.assess).filter(Boolean);
      if (matches.length) {
        await query(deliver, deliveryValues(saved, matches));
      }
      if (rows.length < 20) break;
      cursor = rows.at(-1).id;
    }
    await query(
      `UPDATE smart_searches SET last_checked_at=NOW(), updated_at=NOW()
       WHERE id=$1 AND user_id=$2 AND is_active IS TRUE AND raw_text=$3 AND criteria=$4::jsonb`,
      [saved.id, userId, saved.raw_text, JSON.stringify(saved.criteria)]
    );
  }
}

module.exports = {
  matchingCards,
  ensureSmartSearchSchema,
  scoreSmartCriteria,
  createNotificationsForNewOffer,
  inferPrimaryCategory,
  inferCityFromRawText,
  withInferredCategory,
  reconcileSmartSearchNotificationsForUser,
};
