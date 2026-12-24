const express =
  require(
    "express"
  );

const {
  requestRegistration,
  confirmRegistration,
  login,
  me,
  logout,
  logoutAll,
  changePassword,
} = require(
  "../controllers/auth.controller"
);

const {
  requestOtp,
  verifyOtp,
} = require(
  "../controllers/otp.controller"
);

const {
  requestPasswordReset,
  confirmPasswordReset,
} = require(
  "../controllers/passwordReset.controller"
);

const {
  requireAuth,
} = require(
  "../middleware/auth.middleware"
);

const {
  passwordResetRequestLimiter,
  passwordResetConfirmLimiter,
  changePasswordLimiter,
} = require(
  "../middleware/accountSecurityRateLimit.middleware"
);

const {
  otpRequestLimiter,
  otpPhoneRequestLimiter,
  otpVerifyLimiter,
  otpPhoneVerifyLimiter,
} = require(
  "../middleware/otpRateLimit.middleware"
);

const router =
  express.Router();


const rateLimit = require("express-rate-limit");
const signupVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 50, standardHeaders: "draft-7", legacyHeaders: false,
  message: {ok:false, message:"تعداد تلاش‌های تأیید زیاد است. کمی بعد دوباره تلاش کنید."},
});

// Cached clients cannot create a session by submitting credentials alone.
router.post("/register", (_req, res) => res.status(400).json({
  ok:false, code:"SIGNUP_VERIFICATION_REQUIRED",
  message:"برای تأیید شماره موبایل، صفحه را تازه کنید و دوباره ثبت‌نام کنید.",
}));
router.post("/register/request", requestRegistration);
router.post("/register/confirm", signupVerifyLimiter, confirmRegistration);

router.post(
  "/login",
  login
);


/*
 * ورود پیامکی
 */
router.post(
  "/otp/request",
  otpRequestLimiter,
  otpPhoneRequestLimiter,
  requestOtp
);


router.post(
  "/otp/verify",
  otpVerifyLimiter,
  otpPhoneVerifyLimiter,
  verifyOtp
);


/*
 * بازیابی امن رمز عبور با کد پیامکی مستقل
 */
router.post(
  "/password-reset/request",
  passwordResetRequestLimiter,
  requestPasswordReset
);

router.post(
  "/password-reset/confirm",
  passwordResetConfirmLimiter,
  confirmPasswordReset
);


router.get(
  "/me",
  requireAuth,
  me
);


router.post(
  "/change-password",
  requireAuth,
  changePasswordLimiter,
  changePassword
);


router.post(
  "/logout",
  requireAuth,
  logout
);


router.post("/logout-all",requireAuth,logoutAll);

module.exports =
  router;