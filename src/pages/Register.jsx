import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import {
  convertDigitsToEnglish,
  requestRegistrationCode,
  isValidIranianPhoneNumber,
  normalizePhoneNumber,
  registerWithPhoneAndPassword,
} from "../services/authService";

import { getPublishedSiteContent } from "../services/siteContentCMS01Service";
import RegistrationPolicy from "./RegistrationPolicy";
import "./Register.css";
import "./AuthWorkspaceAU01.css";

function Register() {
  const navigate = useNavigate();

  const [formData, setFormData] = useState({
    displayName: "",
    phone: "",
    password: "",
    confirmPassword: "",
  });

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] =
    useState(false);

  const [policySource, setPolicySource] = useState(null);
  const [policyRequest, setPolicyRequest] = useState(0);
  const [acceptedVersion, setAcceptedVersion] = useState(null);
  const policyVersion = policySource?.registrationVersion;
  const acceptedRules = Boolean(policyVersion && acceptedVersion === policyVersion);

  useEffect(() => {
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      controller.abort();
      setPolicySource({ failed:true });
    }, 12000);
    getPublishedSiteContent(controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setPolicySource(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setPolicySource({ failed:true });
      })
      .finally(() => clearTimeout(timeout));
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [policyRequest]);

  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [challenge, setChallenge] = useState(null);
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(null);
  const [now, setNow] = useState(0);
  const codeInput = useRef(null);
  const pending = useRef(false);
  const remaining = end => Math.max(0, Math.ceil(((end || 0) - now) / 1000));
  const resendSeconds = cooldown?.phone === formData.phone ? remaining(cooldown.until) : 0;
  const seconds = remaining(challenge?.expires);
  const ticking = seconds > 0 || resendSeconds > 0;

  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [ticking]);

  useEffect(() => {
    if (challenge && !loading) codeInput.current?.focus();
  }, [challenge, loading]);

  function reloadPolicy() {
    setPolicySource(null);
    setAcceptedVersion(null);
    setChallenge(null);
    setCode("");
    setShowPassword(false);
    setShowConfirmPassword(false);
    setPolicyRequest(value => value + 1);
  }

  function reviewPolicyFailure(failure) {
    if (failure.data?.code?.startsWith("SIGNUP_POLICY_")) reloadPolicy();
  }

  const handleChange = (event) => {
    const { name, value } = event.target;

    setError("");

    if (name === "phone") {
      setFormData((previousData) => ({
        ...previousData,
        phone: normalizePhoneNumber(value),
      }));

      return;
    }

    setFormData((previousData) => ({
      ...previousData,
      [name]: value,
    }));
  };

  const validateForm = () => {
    const {
      displayName,
      phone,
      password,
      confirmPassword,
    } = formData;

    if (displayName.trim().length < 2) {
      return "نام و نام خانوادگی را وارد کنید.";
    }

    if (!isValidIranianPhoneNumber(phone)) {
      return "شماره موبایل را به شکل 09123456789 وارد کنید.";
    }

    if (password.length < 8) {
      return "رمز عبور باید حداقل ۸ کاراکتر باشد.";
    }

    if (new TextEncoder().encode(password).length > 72) {
      return "رمز عبور طولانی است. حداکثر اندازه ۷۲ بایت است.";
    }

    if (password !== confirmPassword) {
      return "رمز عبور و تکرار آن یکسان نیستند.";
    }

    if (!acceptedRules) {
      return "برای ثبت‌نام باید قوانین فضاجو را بپذیرید.";
    }

    return "";
  };

  function waitBeforeResend(delay) {
    const time = Date.now();
    setNow(time);
    setCooldown({phone:formData.phone, until:time + delay * 1000});
  }

  async function sendCode() {
    if (pending.current || resendSeconds > 0) return;
    const issue = validateForm();
    if (issue) { setError(issue); return; }
    pending.current = true;
    setLoading(true);
    setError("");
    setCode("");
    try {
      const result = await requestRegistrationCode({phone:formData.phone, acceptedRules, policyVersion});
      waitBeforeResend(result.retryAfter);
      setChallenge({id:result.challengeId, expires:Date.now() + result.expiresIn * 1000});
    } catch (failure) {
      reviewPolicyFailure(failure);
      if (failure.data?.retryAfter) waitBeforeResend(failure.data.retryAfter);
      if (failure.status === 503) setChallenge(null);
      setError(failure.message || "ارسال کد انجام نشد.");
    } finally {
      pending.current = false;
      setLoading(false);
    }
  }

  function editNumber() {
    if (pending.current) return;
    setCode("");
    setError("");
    setChallenge(null);
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  const handleRegister = async (event) => {
    event.preventDefault();
    if (pending.current) return;
    if (!challenge) return sendCode();
    if (seconds === 0 || !/^\d{6}$/.test(code)) {
      setError("کد معتبر ۶ رقمی را وارد کنید.");
      return;
    }
    pending.current = true;
    setLoading(true);
    setError("");
    try {
      await registerWithPhoneAndPassword({
        displayName: formData.displayName,
        phone: formData.phone,
        password: formData.password,
        challengeId: challenge.id,
        code,
        acceptedRules,
        policyVersion,
      });
      navigate("/", { replace:true, state:{message:"حساب شما با موفقیت ساخته شد."} });
    } catch (failure) {
      setCode("");
      reviewPolicyFailure(failure);
      setError(failure.status ? failure.message :
        "ارتباط قطع شد. اگر تأیید انجام شده، با رمز عبور وارد شوید. در غیر این صورت دوباره تلاش کنید.");
    } finally {
      pending.current = false;
      setLoading(false);
    }
  };

  const passwordStrength = (() => {
    const password = formData.password;

    if (!password) {
      return {
        level: 0,
        label: "",
      };
    }

    let score = 0;

    if (password.length >= 8) score += 1;
    if (password.length >= 10) score += 1;
    if (/[A-Za-z]/.test(password) && /\d/.test(password)) {
      score += 1;
    }

    const labels = {
      1: "ضعیف",
      2: "متوسط",
      3: "مناسب",
    };

    return {
      level: score,
      label: labels[score] || "ضعیف",
    };
  })();

  return (
    <main className="register-page au01-page" dir="rtl">
      <div className="register-decoration register-decoration-one" />
      <div className="register-decoration register-decoration-two" />

      <section className="register-shell au01-shell">
        <aside className="register-intro au01-intro">
          <Link className="register-brand au01-brand" to="/" aria-label="بازگشت به صفحه اصلی فضاجو">
            <img className="au01-logo" src="/fazajoo-logo.png" alt="" width="48" height="48" />
            <span className="register-brand-text">
              <strong>فضاجو</strong>
              <small>هر فضا، یک فرصت</small>
            </span>
          </Link>
          <div className="register-intro-content au01-intro-content">
            <span className="au01-kicker">بازار اجاره فضا</span>
            <h1>یک قدم تا<span>فرصت‌های تازه.</span></h1>
            <p>حساب کاربری بسازید و برای عرضه یا پیدا کردن فضای مورد نیاز خود اقدام کنید.</p>
            <div className="au01-services" aria-label="خدمات فضاجو">
              <div><span aria-hidden="true">۰۱</span><p>جست‌وجوی فضای مناسب</p></div>
              <div><span aria-hidden="true">۰۲</span><p>ثبت عرضه و درخواست فضا</p></div>
              <div><span aria-hidden="true">۰۳</span><p>گفتگو و مدیریت آگهی‌ها</p></div>
            </div>
          </div>
          <div className="au01-side-foot"><span className="au01-mark" aria-hidden="true" />فضاجو، همراه شما در پیدا کردن فضای مناسب</div>
        </aside>

        <section className="register-card au01-card">
          <header className="register-card-header">
            <div className="au01-steps" aria-label="مراحل ثبت‌نام">
              <span className={challenge ? "is-complete" : "is-current"} aria-current={challenge ? undefined : "step"}><b>۱</b>اطلاعات حساب</span>
              <i aria-hidden="true" />
              <span className={challenge ? "is-current" : ""} aria-current={challenge ? "step" : undefined}><b>۲</b>تأیید شماره</span>
            </div>
            <h2>{challenge ? "تأیید شماره موبایل" : "ثبت‌نام در فضاجو"}</h2>
            <p>{challenge ? <>اگر با شمارهٔ <bdi dir="ltr">{formData.phone}</bdi> حسابی ندارید، کد ثبت‌نام را از پیامک وارد کنید.</> :
              "پس از تأیید شماره موبایل با کد پیامکی، حساب شما ساخته می‌شود."}</p>
          </header>

          {error && (
            <div
              className="register-alert register-alert-error"
              role="alert"
            >
              <span>!</span>
              <p>{error}</p>
            </div>
          )}

          <form
            className="register-form"
            onSubmit={handleRegister}
            noValidate
          >
            {challenge ? (
              <>
                <div className="register-field signup-pin">
                  <label htmlFor="signup-code">کد ۶ رقمی ثبت‌نام</label>
                  <input id="signup-code" inputMode="numeric" dir="ltr" autoComplete="one-time-code"
                    aria-describedby="signup-timer" type="text" ref={codeInput} maxLength={6}
                    value={code} disabled={loading || seconds === 0}
                    onChange={event => {
                      setCode(convertDigitsToEnglish(event.target.value).replace(/\D/g, "").slice(0,6));
                      setError("");
                    }} />
                </div>
                <div className="signup-time" id="signup-timer">
                  <span>{seconds > 0 ? <>اعتبار کد ‌ <bdi dir="ltr">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</bdi></> : "کد منقضی شد."}</span>
                  <button type="button" disabled={loading || resendSeconds > 0} onClick={sendCode}>
                    ارسال مجدد{resendSeconds > 0 ? " (" + resendSeconds.toLocaleString("fa-IR") + ")" : ""}
                  </button>
                </div>
                <button className="register-submit-button" type="submit"
                  disabled={loading || code.length !== 6 || seconds === 0}>
                  {loading ? "لطفاً صبر کنید…" : "تأیید و ساخت حساب"}
                </button>
                <button className="signup-edit" type="button" onClick={editNumber} disabled={loading}>ویرایش شماره و اطلاعات</button>
              </>
            ) : (
              <>
                <div className="register-field">
                  <label htmlFor="displayName">
                    نام و نام خانوادگی
                  </label>

                  <input
                    id="displayName"
                    name="displayName"
                    type="text"
                    autoComplete="name"
                    placeholder="مثلاً علی رضایی"
                    value={formData.displayName}
                    onChange={handleChange}
                    disabled={loading}
                    maxLength={60}
                  />
                </div>

                <div className="register-field">
                  <label htmlFor="phone">
                    شماره موبایل
                  </label>

                  <div className="register-phone-input">
                    <span className="au01-country">ایران</span>

                    <input
                      id="phone"
                      name="phone"
                      type="tel"
                      inputMode="numeric"
                      autoComplete="tel"
                      placeholder="09123456789"
                      value={formData.phone}
                      onChange={handleChange}
                      disabled={loading}
                      maxLength={11}
                    />
                  </div>

                  <small>
                    شماره موبایل را با ۰۹ شروع کنید.
                  </small>
                </div>

                <div className="register-field">
                  <label htmlFor="password">
                    رمز عبور
                  </label>

                  <div className="register-password-input">
                    <input
                      id="password"
                      name="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder="حداقل ۸ کاراکتر"
                      value={formData.password}
                      onChange={handleChange}
                      disabled={loading}
                      minLength={8}
                      maxLength={128}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setShowPassword((previousValue) => !previousValue)
                      }
                      disabled={loading}
                      aria-label={
                        showPassword
                          ? "مخفی کردن رمز عبور"
                          : "نمایش رمز عبور"
                      }
                    >
                      {showPassword ? "مخفی" : "نمایش"}
                    </button>
                  </div>

                  {formData.password && (
                    <div className="register-password-strength">
                      <div className="register-strength-bars">
                        {[1, 2, 3].map((level) => (
                          <span
                            key={level}
                            className={
                              passwordStrength.level >= level
                                ? "active"
                                : ""
                            }
                          />
                        ))}
                      </div>

                      <small>
                        قدرت رمز: {passwordStrength.label}
                      </small>
                    </div>
                  )}
                </div>

                <div className="register-field">
                  <label htmlFor="confirmPassword">
                    تکرار رمز عبور
                  </label>

                  <div className="register-password-input">
                    <input
                      id="confirmPassword"
                      name="confirmPassword"
                      type={
                        showConfirmPassword ? "text" : "password"
                      }
                      autoComplete="new-password"
                      placeholder="رمز عبور را دوباره وارد کنید"
                      value={formData.confirmPassword}
                      onChange={handleChange}
                      disabled={loading}
                      minLength={8}
                      maxLength={128}
                    />

                    <button
                      type="button"
                      onClick={() =>
                        setShowConfirmPassword(
                          (previousValue) => !previousValue
                        )
                      }
                      disabled={loading}
                      aria-label={
                        showConfirmPassword
                          ? "مخفی کردن تکرار رمز"
                          : "نمایش تکرار رمز"
                      }
                    >
                      {showConfirmPassword ? "مخفی" : "نمایش"}
                    </button>
                  </div>
                </div>

                <RegistrationPolicy source={policySource} retry={reloadPolicy}
                  consent={
                    <input type="checkbox" id="signup-consent" aria-labelledby="signup-consent-text"
                      checked={acceptedRules}
                      onChange={event => {
                        setAcceptedVersion(event.target.checked ? policyVersion : null);
                        setError("");
                      }}
                      disabled={loading}
                    />
                  }
                />

                <button className="register-submit-button" type="submit"
                  disabled={loading || !isValidIranianPhoneNumber(formData.phone) ||
                    formData.password.length < 8 || !acceptedRules || resendSeconds > 0}>
                  {loading ? "در حال درخواست کد…" : resendSeconds > 0 ?
                    "درخواست مجدد تا " + resendSeconds.toLocaleString("fa-IR") + " ثانیه دیگر" :
                    "دریافت کد تأیید"}
                </button>
              </>
            )}
          </form>

          <div className="register-login-link">
            <span>قبلاً ثبت‌نام کرده‌اید؟</span>
            <Link to="/login">وارد شوید</Link>
          </div>
        </section>
      </section>
    </main>
  );
}

export default Register;