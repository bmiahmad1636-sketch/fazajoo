const bcrypt =
  require(
    "bcryptjs"
  );

const {
  query,
} = require(
  "../db/pool"
);

const { issueSessionToken, revokeSession, revokeAllSessions } = require("../services/session.service");


function normalizePhone(
  value = ""
) {
  let phone =
    String(value)
      .trim()
      .replace(
        /\D/g,
        ""
      );

  if (
    phone.startsWith(
      "0098"
    )
  ) {
    phone =
      `0${phone.slice(4)}`;
  }

  if (
    phone.startsWith(
      "98"
    ) &&
    phone.length === 12
  ) {
    phone =
      `0${phone.slice(2)}`;
  }

  if (
    phone.startsWith(
      "9"
    ) &&
    phone.length === 10
  ) {
    phone =
      `0${phone}`;
  }

  if (
    !/^09\d{9}$/.test(
      phone
    )
  ) {
    return "";
  }

  return phone;
}


function validatePassword(
  password
) {
  if (
    typeof password !==
    "string"
  ) {
    return false;
  }

  const length =
    Buffer.byteLength(
      password,
      "utf8"
    );

  return (
    length >= 8 &&
    length <= 72
  );
}


function safeUser(
  user
) {
  return {
    id:
      user.id,

    phone:
      user.phone,

    fullName:
      user.full_name,

    accountType:
      user.account_type,

    systemRole:
      user.system_role,

    agencyStatus:
      user.agency_status,

    isActive:
      user.is_active,

    createdAt:
      user.created_at,
  };
}


const signup = require("../services/registrationSms.cjs");

function signupHandler(confirm) {
  return async function registration(request, response) {
    response.set("Cache-Control", "no-store");
    const { phone: input, password, fullName, code, challengeId, acceptedRules, policyVersion } = request.body || {};
    const phone = signup.registrationPhone(input);
    if (!phone || acceptedRules !== true) {
      return response.status(400).json({ ok:false, message:"شماره موبایل و پذیرش قوانین را بررسی کنید." });
    }
    const name = typeof fullName === "string" ? fullName.trim() : "";
    if (confirm && (name.length < 2 || name.length > 60 || name.includes("\0") ||
        !validatePassword(password) || password.length < 8)) {
      return response.status(400).json({ ok:false, message:"نام، نام خانوادگی و رمز عبور را بررسی کنید." });
    }
    try {
      const result = confirm
        ? await signup.confirmRegistration({phone, fullName:name, password, code, challengeId, policyVersion})
        : await signup.requestCode(phone, policyVersion);
      if (result.status === 201) result.body.user = safeUser(result.body.user);
      if (result.status === 429) response.set("Retry-After", String(result.body.retryAfter));
      return response.status(result.status).json(result.body);
    } catch {
      console.error("Registration transaction unavailable");
      const failure = signup.unavailable();
      return response.status(failure.status).json(failure.body);
    }
  };
}

const requestRegistration = signupHandler(false);
const confirmRegistration = signupHandler(true);

async function login(
  request,
  response
) {
  try {
    const {
      phone,
      password,
    } =
      request.body || {};

    const normalizedPhone =
      normalizePhone(
        phone
      );

    if (
      !normalizedPhone ||
      typeof password !==
        "string"
    ) {
      return response
        .status(400)
        .json({
          ok: false,

          message:
            "شماره موبایل یا رمز عبور معتبر نیست.",
        });
    }

    const result =
      await query(
        `
          SELECT
            id,
            phone,
            password_hash,
            full_name,
            account_type,
            system_role,
            agency_status,
            is_active,
            auth_version,
            created_at
          FROM users
          WHERE phone = $1
          LIMIT 1
        `,
        [
          normalizedPhone,
        ]
      );

    const user =
      result.rows[0];

    if (!user) {
      return response
        .status(401)
        .json({
          ok: false,

          message:
            "شماره موبایل یا رمز عبور اشتباه است.",
        });
    }

    const passwordMatches =
      await bcrypt.compare(
        password,
        user.password_hash
      );

    if (!passwordMatches) {
      return response
        .status(401)
        .json({
          ok: false,

          message:
            "شماره موبایل یا رمز عبور اشتباه است.",
        });
    }

    if (!user.is_active) {
      try {
        const moderation =
          await query(
            `
              SELECT action_type
              FROM moderation_actions
              WHERE target_user_id = $1
                AND action_type IN (
                  'user_suspend',
                  'user_restore'
                )
              ORDER BY created_at DESC
              LIMIT 1
            `,
            [
              user.id,
            ]
          );

        if (
          moderation.rows[0]
            ?.action_type ===
          "user_suspend"
        ) {
          return response
            .status(423)
            .json({
              ok: false,

              code:
                "ACCOUNT_SUSPENDED",

              message:
                "حساب کاربری شما موقتاً تعلیق شده است. در حال حاضر امکان ورود به فضاجو را ندارید. برای اطلاع از علت یا پیگیری موضوع، با پشتیبانی فضاجو در ارتباط باشید.",
            });
        }
      } catch (
        moderationError
      ) {
        console.warn(
          "Moderation suspension lookup unavailable:",
          moderationError?.message ||
            moderationError
        );
      }

      try {
        const suspension =
          await query(
            `
              SELECT
                l.action
              FROM legal_audit_log l
              WHERE l.target_type = 'user'
                AND l.target_id = $1
                AND l.action IN (
                  'user_suspend',
                  'user_restore'
                )
              ORDER BY l.created_at DESC
              LIMIT 1
            `,
            [
              user.id,
            ]
          );

        if (
          suspension.rows[0]
            ?.action ===
          "user_suspend"
        ) {
          return response
            .status(423)
            .json({
              ok: false,

              code:
                "JUDICIAL_SUSPENSION",

              message:
                "حساب شما به موجب دستور مقام قضایی تعلیق شده است. برای پیگیری، با پشتیبانی فضاجو تماس بگیرید.",
            });
        }
      } catch (
        legalError
      ) {
        console.warn(
          "Judicial suspension lookup unavailable:",
          legalError?.message ||
            legalError
        );
      }

      return response
        .status(423)
        .json({
          ok: false,

          code:
            "ACCOUNT_INACTIVE",

          message:
            "حساب کاربری شما در حال حاضر غیرفعال است. برای پیگیری، با پشتیبانی فضاجو در ارتباط باشید.",
        });
    }

    const token =
      await issueSessionToken(user);

    return response.json({
      ok: true,

      message:
        "ورود موفق بود.",

      token,

      user:
        safeUser(
          user
        ),
    });

  } catch (error) {
    console.error(
      "Login error:",
      error
    );

    return response
      .status(500)
      .json({
        ok: false,

        message:
          "ورود به حساب انجام نشد.",
      });
  }
}


async function me(
  request,
  response
) {
  return response.json({
    ok: true,

    user:
      safeUser(
        request.user
      ),
  });
}


async function logout(request,response) {
  try {
    await revokeSession(request.user.id,request.sessionId);
    return response.json({ok:true,message:"خروج از این دستگاه انجام شد."});
  } catch(error) {
    console.error("Logout error:",error);
    return response.status(500).json({ok:false,message:"خروج امن انجام نشد."});
  }
}

async function logoutAll(request,response) {
  try {
    await revokeAllSessions(request.user.id);
    return response.json({ok:true,message:"خروج از همه دستگاه‌ها انجام شد."});
  } catch(error) {
    console.error("Logout all error:",error);
    return response.status(500).json({ok:false,message:"خروج امن انجام نشد."});
  }
}


async function changePassword(
  request,
  response
) {
  try {
    const {
      currentPassword,
      newPassword,
    } = request.body || {};

    if (
      typeof currentPassword !== "string" ||
      typeof newPassword !== "string"
    ) {
      return response
        .status(400)
        .json({
          ok: false,
          message: "رمز عبور فعلی و رمز عبور جدید را وارد کنید.",
        });
    }

    if (
      !validatePassword(
        newPassword
      )
    ) {
      return response
        .status(400)
        .json({
          ok: false,
          message: "رمز عبور جدید باید حداقل 8 کاراکتر و حداکثر 72 بایت باشد.",
        });
    }

    const result =
      await query(
        `
          SELECT
            id,
            phone,
            password_hash,
            full_name,
            account_type,
            system_role,
            agency_status,
            is_active,
            auth_version,
            created_at
          FROM users
          WHERE id = $1
          LIMIT 1
        `,
        [
          request.user.id,
        ]
      );

    const user =
      result.rows[0];

    if (
      !user ||
      !user.is_active
    ) {
      return response
        .status(401)
        .json({
          ok: false,
          message: "حساب کاربری معتبر نیست.",
        });
    }

    const currentMatches =
      await bcrypt.compare(
        currentPassword,
        user.password_hash
      );

    if (!currentMatches) {
      // The session is valid. Only the submitted current password failed.
      return response.status(400).json({
        ok: false,
        code: "CURRENT_PASSWORD_INCORRECT",
        message: "رمز عبور فعلی صحیح نیست.",
      });
    }

    const sameAsCurrent =
      await bcrypt.compare(
        newPassword,
        user.password_hash
      );

    if (sameAsCurrent) {
      return response
        .status(400)
        .json({
          ok: false,
          message: "رمز عبور جدید باید با رمز فعلی متفاوت باشد.",
        });
    }

    const passwordHash =
      await bcrypt.hash(
        newPassword,
        12
      );

    const updated =
      await query(
        `
          UPDATE users
          SET
            password_hash = $2,
            auth_version = auth_version + 1,
            updated_at = NOW()
          WHERE id = $1
            AND is_active = TRUE
          RETURNING
            id,
            phone,
            full_name,
            account_type,
            system_role,
            agency_status,
            is_active,
            auth_version,
            created_at
        `,
        [
          user.id,
          passwordHash,
        ]
      );

    if (updated.rowCount !== 1) {
      return response
        .status(401)
        .json({
          ok: false,
          message: "حساب کاربری معتبر نیست.",
        });
    }

    const updatedUser =
      updated.rows[0];

    const token =
      await issueSessionToken(updatedUser);

    return response.json({
      ok: true,
      message: "رمز عبور با موفقیت تغییر کرد. نشست‌های قبلی حساب باطل شدند.",
      token,
      user: safeUser(
        updatedUser
      ),
    });
  } catch (error) {
    console.error(
      "Change password error:",
      error
    );

    return response
      .status(500)
      .json({
        ok: false,
        message: "تغییر رمز عبور انجام نشد.",
      });
  }
}


module.exports = {
  requestRegistration,
  confirmRegistration,
  login,
  me,
  logout,
  logoutAll,
  changePassword,
};