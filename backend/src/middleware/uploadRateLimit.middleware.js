const rateLimit = require("express-rate-limit");

function createUploadLimiter({
  windowMs,
  limit,
  message,
  keyGenerator,
  identifier,
}) {
  return rateLimit({
    windowMs,
    limit,
    ...(keyGenerator ? { keyGenerator } : {}),
    ...(identifier ? { identifier } : {}),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (request, response) => {
      return response.status(429).json({
        ok: false,
        message,
      });
    },
  });
}

const adImageUploadLimiter = createUploadLimiter({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  message:
    "تعداد آپلود تصاویر در مدت کوتاه بیش از حد مجاز است. لطفاً چند دقیقه دیگر دوباره تلاش کنید.",
});

const adVideoUploadLimiter = createUploadLimiter({
  windowMs: 30 * 60 * 1000,
  limit: 8,
  message: "تعداد آپلود ویدئو در مدت کوتاه بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.",
});

// Authenticate first; use the verified database user ID, never a body/header ID.
// Account-first ordering prevents an already-limited account from consuming
// the shared IP quota with further rejected attempts.
const agencyDocumentUploadLimiter = createUploadLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  identifier: "agency-document-account",
  keyGenerator: (request) => {
    const id = request.user?.id;
    if (typeof id !== "string" || !id) {
      throw new Error("Authenticated user required for agency upload limiter");
    }
    return `account:${id}`;
  },
  message:
    "تعداد تلاش‌های ارسال مدارک این حساب بیش از حد مجاز است. لطفاً حداکثر ۱۵ دقیقه دیگر دوباره تلاش کنید.",
});

// Keep the library's default IP key (including IPv6 subnet handling).
const agencyDocumentIpUploadLimiter = createUploadLimiter({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  identifier: "agency-document-ip",
  message:
    "تعداد تلاش‌های ارسال مدارک از این اتصال بیش از حد مجاز است. لطفاً حداکثر ۱۵ دقیقه دیگر دوباره تلاش کنید.",
});

module.exports = {
  adImageUploadLimiter,
  adVideoUploadLimiter,
  agencyDocumentUploadLimiter,
  agencyDocumentIpUploadLimiter,
};
