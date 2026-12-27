import { API_BASE_URL } from "../config/api";
const TOKEN_STORAGE_KEY =
  "fazajoo_auth_token";

const USER_STORAGE_KEY =
  "fazajoo_auth_user";

const AUTH_EMAIL_DOMAIN =
  "auth.fazajoo.local";

const authListeners =
  new Set();

// Only a login response or a verified /me response can supply an identity.
// A token observed in another tab needs verification before this tab uses it.
let authSnapshot = { user: null, phase: "checking" };
let verifiedToken = "";
let verification = 0;

export function getAuthSnapshot() {
  return authSnapshot;
}


// ======================================================
// Phone helpers
// ======================================================

export const convertDigitsToEnglish =
  (value = "") =>
    String(value)
      .replace(
        /[۰-۹]/g,
        (digit) =>
          "۰۱۲۳۴۵۶۷۸۹".indexOf(
            digit
          )
      )
      .replace(
        /[٠-٩]/g,
        (digit) =>
          "٠١٢٣٤٥٦٧٨٩".indexOf(
            digit
          )
      );


export const normalizePhoneNumber =
  (value = "") => {
    const digits =
      convertDigitsToEnglish(
        value
      ).replace(
        /\D/g,
        ""
      );

    if (
      digits.startsWith(
        "0098"
      )
    ) {
      return `0${digits.slice(
        4,
        14
      )}`;
    }

    if (
      digits.startsWith(
        "98"
      )
    ) {
      return `0${digits.slice(
        2,
        12
      )}`;
    }

    if (
      digits.startsWith("9") &&
      digits.length <= 10
    ) {
      return `0${digits}`;
    }

    return digits.slice(
      0,
      11
    );
  };


export const isValidIranianPhoneNumber =
  (phone) =>
    /^09\d{9}$/.test(
      normalizePhoneNumber(
        phone
      )
    );


export const phoneToInternalEmail =
  (phone) => {
    const normalizedPhone =
      normalizePhoneNumber(
        phone
      );

    if (
      !isValidIranianPhoneNumber(
        normalizedPhone
      )
    ) {
      throw new Error(
        "شماره موبایل معتبر نیست."
      );
    }

    return `${normalizedPhone}@${AUTH_EMAIL_DOMAIN}`;
  };


// ======================================================
// Local session storage
// ======================================================

function getStoredToken() {
  try {
    return (
      localStorage.getItem(
        TOKEN_STORAGE_KEY
      ) || ""
    );
  } catch {
    return "";
  }
}


function checkUnchangedToken(expected) {
  if (getStoredToken() !== expected) {
    throw new Error("حساب فعال تغییر کرده است. دوباره تلاش کنید.");
  }
}

function saveSession(token, user) {
  if (!token || !user?.uid) throw new Error("پاسخ ورود از سرور کامل نیست.");
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    throw new Error("ذخیرهٔ نشست ممکن نشد. تنظیمات مرورگر را بررسی کنید.");
  }
  // Other tabs validate the token themselves. The legacy profile is never read for auth.
  try {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } catch {
    console.warn("Local profile cache is unavailable.");
  }
}


function clearStoredSession() {
  try {
    localStorage.removeItem(
      TOKEN_STORAGE_KEY
    );

    localStorage.removeItem(
      USER_STORAGE_KEY
    );
  } catch (error) {
    console.warn(
      "Clear auth storage warning:",
      error
    );
  }
}


// Invalidate only the exact token that received an authenticated 401.
// A late response from an old request must never log out a newer login.
export function invalidateRejectedSession(requestToken) {
  if (!requestToken || getStoredToken() !== requestToken) return false;
  clearStoredSession();
  notifyAuthListeners(null);
  return true;
}

// ======================================================
// Auth listeners
// ======================================================

function notifyAuthListeners(user, phase = "ready", token = "") {
  ++verification;
  verifiedToken = user ? token : "";
  authSnapshot = { user, phase };

  for (
    const listener
    of authListeners
  ) {
    try {
      listener(user);
    } catch (error) {
      console.error(
        "Auth listener error:",
        error
      );
    }
  }
}


export function subscribeToAuth(
  listener
) {
  authListeners.add(
    listener
  );

  return () => {
    authListeners.delete(
      listener
    );
  };
}


export function getCurrentSessionUser() {
  return getAuthToken() ? authSnapshot.user : null;
}

export function getAuthToken() {
  return verifiedToken && verifiedToken === getStoredToken() ? verifiedToken : "";
}


// ======================================================
// Backend user -> Fazajoo session user
// ======================================================

function makeSessionUser(
  backendUser
) {
  if (!backendUser) {
    return null;
  }

  return {
    ...backendUser,

    backendId:
      backendUser.id,

    uid:
      backendUser.id,

    displayName:
      backendUser.fullName ||
      backendUser.displayName ||
      "",

    phoneNormalized:
      backendUser.phone ||
      "",

    email:
      backendUser.email ||
      (
        backendUser.phone
          ? `${backendUser.phone}@${AUTH_EMAIL_DOMAIN}`
          : ""
      ),
  };
}


// ======================================================
// API
// ======================================================

class ApiError extends Error {
  constructor(
    message,
    status = 0,
    data = null
  ) {
    super(message);

    this.name =
      "ApiError";

    this.status =
      status;

    this.data =
      data;
  }
}


async function apiRequest(
  path,
  options = {},
  maxAttempts = 2
) {
  let response;
  let lastNetworkError = null;

  // A freshly-started local backend/browser connection can occasionally
  // fail on the first TCP request even though the API is already listening.
  // Retry only genuine network failures; HTTP errors are never retried.
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      response = await fetch(
        `${API_BASE_URL}${path}`,
        {
          ...options,
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            ...(options.headers || {}),
          },
        }
      );

      lastNetworkError = null;
      break;
    } catch (error) {
      lastNetworkError = error;

      if (attempt + 1 < maxAttempts) {
        await new Promise((resolve) =>
          setTimeout(resolve, 450)
        );
      }
    }
  }

  if (!response) {
    console.error(
      "Fazajoo API network error:",
      lastNetworkError
    );

    throw new Error(
      "ارتباط با سرور فضاجو برقرار نشد. لطفاً چند لحظه بعد دوباره تلاش کنید."
    );
  }

  // Only a request carrying our current bearer token may revoke local UI state.
  if (response.status === 401 && path !== "/auth/me") {
    const authHeader = options.headers?.Authorization || options.headers?.authorization || "";
    const requestToken = /^Bearer\s+(.+)$/i.exec(authHeader)?.[1];
    invalidateRejectedSession(requestToken);
  }

  let data =
    null;

  try {
    data =
      await response.json();
  } catch {
    throw new ApiError(
      "پاسخ سرور فضاجو قابل خواندن نیست.",
      response.status
    );
  }

  if (
    !response.ok ||
    data?.ok === false
  ) {
    throw new ApiError(
      data?.message ||
        "در انجام عملیات مشکلی پیش آمد.",

      response.status,

      data
    );
  }

  return data;
}


// ======================================================
// Backend password login
// ======================================================

async function backendLogin(
  phone,
  password
) {
  return apiRequest(
    "/auth/login",
    {
      method: "POST",

      body:
        JSON.stringify({
          phone,
          password,
        }),
    }
  );
}


// ======================================================
// Backend registration
// ======================================================

// Do not retry a non-idempotent signup request after an ambiguous network error.
export async function requestRegistrationCode({phone, acceptedRules, policyVersion}) {
  const data = await apiRequest("/auth/register/request", {
    method: "POST",
    body: JSON.stringify({phone:normalizePhoneNumber(phone), acceptedRules, policyVersion}),
  }, 1);
  if (!data?.challengeId || !Number.isInteger(data.expiresIn) || !Number.isInteger(data.retryAfter)) {
    throw new Error("درخواست کد ثبت‌نام انجام نشد.");
  }
  return data;
}

// ======================================================
// Restore stored session
// ======================================================

export async function initializeAuthSession() {
  const token = getStoredToken();
  if (!token) {
    notifyAuthListeners(null);
    return null;
  }

  if (token !== verifiedToken) notifyAuthListeners(null, "checking");
  const attempt = ++verification;
  const isCurrent = () => attempt === verification && token === getStoredToken();
  try {
    const data = await apiRequest("/auth/me", {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!isCurrent()) return null;
    if (!data?.ok || !data.user?.id) throw new Error("Incomplete session response");

    // Restoring is read-only. Never put a previously issued token back in storage.
    const user = makeSessionUser(data.user);
    notifyAuthListeners(user, "ready", token);
    return user;
  } catch (error) {
    if (!isCurrent()) return null;
    if (error?.status === 401) {
      invalidateRejectedSession(token);
    } else if (verifiedToken !== token) {
      notifyAuthListeners(null, "unavailable");
    }
    return null;
  }
}


// ======================================================
// Register with phone + password
// ======================================================

export async function registerWithPhoneAndPassword({
  phone, password, displayName, challengeId, code, acceptedRules, policyVersion,
}) {
  const priorToken = getStoredToken();
  const data = await apiRequest("/auth/register/confirm", {
    method: "POST",
    body: JSON.stringify({
      phone:normalizePhoneNumber(phone), password, fullName:displayName.trim(),
      challengeId, code:convertDigitsToEnglish(code), acceptedRules, policyVersion,
    }),
  }, 1);
  if (!data?.ok || !data.token || !data.user?.id || data.user.phone !== normalizePhoneNumber(phone)) {
    throw new Error("تأیید ثبت‌نام کامل نشد. در صورت ساخت حساب، با رمز عبور وارد شوید.");
  }
  const sessionUser = makeSessionUser(data.user);
  checkUnchangedToken(priorToken);
  saveSession(data.token, sessionUser);
  notifyAuthListeners(sessionUser, "ready", data.token);
  return sessionUser;
}

// ======================================================
// Login with phone + password
// ======================================================

export const loginWithPhoneAndPassword =
  async ({
    phone,
    password,
  }) => {
    const normalizedPhone =
      normalizePhoneNumber(
        phone
      );

    if (
      !isValidIranianPhoneNumber(
        normalizedPhone
      )
    ) {
      throw new Error(
        "شماره موبایل را به شکل 09123456789 وارد کنید."
      );
    }

    const priorToken = getStoredToken();
    const data =
      await backendLogin(
        normalizedPhone,
        password
      );

    const sessionUser =
      makeSessionUser(
        data.user
      );

    checkUnchangedToken(priorToken);
    saveSession(data.token, sessionUser);
    notifyAuthListeners(sessionUser, "ready", data.token);

    return sessionUser;
  };


// ======================================================
// Request OTP
// ======================================================

export const requestOtpCode =
  async ({
    phone,
  }) => {
    const normalizedPhone =
      normalizePhoneNumber(
        phone
      );

    if (
      !isValidIranianPhoneNumber(
        normalizedPhone
      )
    ) {
      throw new Error(
        "شماره موبایل را به شکل 09123456789 وارد کنید."
      );
    }

    const data =
      await apiRequest(
        "/auth/otp/request",
        {
          method: "POST",

          body:
            JSON.stringify({
              phone:
                normalizedPhone,
            }),
        }
      );

    return {
      ok: true,

      message:
        data.message ||
        "کد ورود فضاجو ارسال شد.",

      expiresIn:
        Number(
          data.expiresIn ||
            120
        ),

      retryAfter:
        Number(
          data.retryAfter ||
            60
        ),
    };
  };


// ======================================================
// Verify OTP + create normal Fazajoo session
// ======================================================

export const verifyOtpCode =
  async ({
    phone,
    code,
  }) => {
    const normalizedPhone =
      normalizePhoneNumber(
        phone
      );

    const normalizedCode =
      convertDigitsToEnglish(
        code
      )
        .replace(
          /\D/g,
          ""
        )
        .slice(
          0,
          6
        );

    if (
      !isValidIranianPhoneNumber(
        normalizedPhone
      )
    ) {
      throw new Error(
        "شماره موبایل معتبر نیست."
      );
    }

    if (
      !/^\d{6}$/.test(
        normalizedCode
      )
    ) {
      throw new Error(
        "کد ورود باید ۶ رقمی باشد."
      );
    }

    const priorToken = getStoredToken();
    const data =
      await apiRequest(
        "/auth/otp/verify",
        {
          method: "POST",

          body:
            JSON.stringify({
              phone:
                normalizedPhone,

              code:
                normalizedCode,
            }),
        }
      );

    if (
      !data.token ||
      !data.user
    ) {
      throw new Error(
        "پاسخ ورود از سرور کامل نیست."
      );
    }

    const sessionUser =
      makeSessionUser(
        data.user
      );

    checkUnchangedToken(priorToken);
    saveSession(data.token, sessionUser);
    notifyAuthListeners(sessionUser, "ready", data.token);

    return {
      user:
        sessionUser,

      token:
        data.token,

      message:
        data.message ||
        "با موفقیت وارد حساب شدید.",
    };
  };


// ======================================================
// Password reset with SMS OTP
// ======================================================

export const requestPasswordResetCode =
  async ({ phone }) => {
    const normalizedPhone =
      normalizePhoneNumber(phone);

    if (!isValidIranianPhoneNumber(normalizedPhone)) {
      throw new Error(
        "شماره موبایل را به شکل 09123456789 وارد کنید."
      );
    }

    const data = await apiRequest(
      "/auth/password-reset/request",
      {
        method: "POST",
        body: JSON.stringify({
          phone: normalizedPhone,
        }),
      }
    );

    return {
      ok: true,
      message:
        data.message ||
        "اگر این شماره در فضاجو ثبت شده باشد، کد بازیابی برای آن ارسال می‌شود.",
      expiresIn: Number(data.expiresIn || 120),
      retryAfter: Number(data.retryAfter || 60),
    };
  };


export const confirmPasswordReset =
  async ({ phone, code, newPassword }) => {
    const normalizedPhone =
      normalizePhoneNumber(phone);

    const normalizedCode =
      convertDigitsToEnglish(code)
        .replace(/\D/g, "")
        .slice(0, 6);

    if (!isValidIranianPhoneNumber(normalizedPhone)) {
      throw new Error("شماره موبایل معتبر نیست.");
    }

    if (!/^\d{6}$/.test(normalizedCode)) {
      throw new Error("کد بازیابی باید ۶ رقمی باشد.");
    }

    const passwordBytes =
      new TextEncoder().encode(newPassword).length;

    if (passwordBytes < 8 || passwordBytes > 72) {
      throw new Error(
        "رمز عبور جدید باید حداقل ۸ کاراکتر و حداکثر ۷۲ بایت باشد."
      );
    }

    return apiRequest(
      "/auth/password-reset/confirm",
      {
        method: "POST",
        body: JSON.stringify({
          phone: normalizedPhone,
          code: normalizedCode,
          newPassword,
        }),
      }
    );
  };


// ======================================================
// Change password
// ======================================================

export const changePassword =
  async ({
    currentPassword,
    newPassword,
  }) => {
    const token = getAuthToken();

    if (!token) {
      throw new Error(
        "برای تغییر رمز باید وارد حساب شوید."
      );
    }

    if (
      new TextEncoder()
        .encode(
          newPassword
        )
        .length < 8
    ) {
      throw new Error(
        "رمز عبور جدید باید حداقل ۸ کاراکتر باشد."
      );
    }

    const data =
      await apiRequest(
        "/auth/change-password",
        {
          method: "POST",

          headers: {
            Authorization:
              `Bearer ${token}`,
          },

          body:
            JSON.stringify({
              currentPassword,
              newPassword,
            }),
        }
      );

    const sessionUser =
      makeSessionUser(
        data.user
      );

    checkUnchangedToken(token);
    saveSession(data.token, sessionUser);
    notifyAuthListeners(sessionUser, "ready", data.token);

    return {
      user:
        sessionUser,

      message:
        data.message ||
        "رمز عبور با موفقیت تغییر کرد.",
    };
  };


// Check a session when a browser tab becomes active again.
// Do not sign out on offline/network/server errors; only an authenticated 401.
export async function revalidateActiveSession() {
  const token = getStoredToken();
  if (!token || token !== verifiedToken) {
    if (authSnapshot.phase !== "checking" && (token || verifiedToken)) {
      await initializeAuthSession();
    }
    return;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/auth/me`, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (response.status === 401) {
      invalidateRejectedSession(token);
    }
  } catch {
    // Transient connectivity problems must not log the user out.
  }
}


// ======================================================
// Logout
// ======================================================

export const logoutUser = async (allDevices = false) => {
  const token = getAuthToken();
  checkUnchangedToken(token);
  if (token) {
    // Do not claim logout succeeded if the server did not revoke the session.
    await apiRequest(allDevices ? "/auth/logout-all" : "/auth/logout", {
      method: "POST", headers: { Authorization: `Bearer ${token}` },
    });
  }
  checkUnchangedToken(token);
  clearStoredSession();
  notifyAuthListeners(null);
};

// Keep tabs of the same browser synchronized after logout/login.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.storageArea && event.storageArea !== localStorage) return;
    if (event.key !== null && event.key !== TOKEN_STORAGE_KEY) return;
    const token = getStoredToken();
    if (token && token === verifiedToken) return;
    void initializeAuthSession();
  });
}
