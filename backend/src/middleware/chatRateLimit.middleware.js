const rateLimit = require("express-rate-limit");
const { query } = require("../db/pool");
const { isSpaceId, isWorkContact } = require("../services/chatAdmission.cjs");

const sendMessageRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,

  // این middleware بعد از requireAuth اجرا می‌شود؛ بنابراین محدودیت
  // برای هر حساب کاربری مستقل اعمال می‌شود و کاربران پشت یک IP مشترک
  // بی‌دلیل روی یکدیگر اثر نمی‌گذارند.
  keyGenerator: (request) => String(request.user.id),

  handler: (request, response) => {
    return response.status(429).json({
      ok: false,
      code: "CHAT_RATE_LIMITED",
      message:
        "تعداد پیام‌های ارسالی شما در مدت کوتاه بیش از حد مجاز شده است. لطفاً کمی صبر کنید و دوباره تلاش کنید.",
    });
  },
});

// Scoped to work-chat creation; normal personal conversations are unchanged.
const agencyStartRateLimit = rateLimit({
  windowMs: 60 * 1000, limit: 12, standardHeaders: "draft-7", legacyHeaders: false,
  skip: async req => {
    if (isWorkContact(req.user, undefined, req.body?.chatType)) return false;
    const spaceId = typeof req.body?.spaceId === "string" ? req.body.spaceId.trim() : "";
    req.workRateLimitSkipped = true;
    if (req.user.account_type === "agent" && isSpaceId(spaceId)) {
      const { rows: [space] } = await query("SELECT s.listing_type, (u.account_type='agent' AND u.agency_status='approved') AS owner_is_approved_agent FROM spaces s JOIN users u ON u.id=s.owner_id WHERE s.id=$1", [spaceId]);
      req.workRateLimitSkipped = !isWorkContact(req.user, space?.listing_type, req.body?.chatType, space?.owner_is_approved_agent);
    }
    return req.workRateLimitSkipped;
  },
  keyGenerator: req => String(req.user.id),
  handler: (_req,res) => res.status(429).json({ok:false,code:"AGENCY_START_RATE_LIMITED",message:"تعداد تلاش‌های شروع گفتگوی کاری زیاد است. یک دقیقه دیگر تلاش کنید."}),
});
// Separate budget: viewing a listing must not consume message or work-start quotas.
const contactPreviewRateLimit = rateLimit({
  windowMs: 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false,
  keyGenerator: req => String(req.user.id),
  handler: (_req,res) => res.status(429).json({ok:false,code:"CONTACT_PREVIEW_RATE_LIMITED",message:"تعداد بررسی‌ها زیاد است. کمی بعد دوباره تلاش کنید."}),
});
module.exports = {
  contactPreviewRateLimit,
  agencyStartRateLimit,
  sendMessageRateLimit,
};
