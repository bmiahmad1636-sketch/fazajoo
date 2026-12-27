import { API_BASE_URL } from "../config/api";
import { getAuthToken } from "./authService";

async function request(path, options = {}) {
  const token = getAuthToken();

  const response = await fetch(
    `${API_BASE_URL}${path}`,
    {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(token
          ? {
              Authorization: `Bearer ${token}`,
            }
          : {}),
        ...(options.headers || {}),
      },
    }
  );

  const data = await response
    .json()
    .catch(() => null);

  if (!response.ok || data?.ok === false) {
    throw new Error(
      data?.message ||
      "خطا در ارتباط با سرور مدیریت فضاجو"
    );
  }

  return data;
}

// دریافت همه کاربران برای پنل مدیریت
export async function getAdminUsers() {
  const data = await request(
    "/admin/users"
  );

  return data.users || [];
}

// تأیید مشاور
export async function approveAgent(userId, requestId, revision) {
  return request(
    `/admin/users/${userId}/approve-agent`,
    {
      method: "PATCH",
      body:JSON.stringify({requestId,revision}),
    }
  );
}

// رد درخواست مشاور
export async function rejectAgent(userId, requestId, revision) {
  return request(
    `/admin/users/${userId}/reject-agent`,
    {
      method: "PATCH",
      body:JSON.stringify({requestId,revision}),
    }
  );
}

export async function getAdminDocumentBlob(userId, documentType, download = false) {
  const token = getAuthToken();

  const response = await fetch(
    `${API_BASE_URL}/admin/users/${encodeURIComponent(userId)}/documents/${encodeURIComponent(documentType)}${download ? "?download=1" : ""}`,
    {
      headers: {
        ...(token
          ? {
              Authorization: `Bearer ${token}`,
            }
          : {}),
      },
    }
  );

  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new Error(
      data?.message ||
        "دریافت مدرک از سرور مدیریت فضاجو انجام نشد."
    );
  }

  return {
    blob: await response.blob(),
    contentDisposition: response.headers.get("Content-Disposition") || "",
  };
}


// سهمیه فرصت‌های شبکه مشاوران تأییدشده
export async function getAdminNetworkAgents() {
  const data = await request("/admin/network/agents");
  return data.agents || [];
}

// شارژ دستی بسته فرصت شبکه برای یک مشاور
export async function grantAdminNetworkCredits(userId, amount, reason, requestId) {
  return request(`/admin/network/agents/${encodeURIComponent(userId)}/grant`, {
    method: "POST",
    body: JSON.stringify({ amount, reason, requestId }),
  });
}

export function getNotificationPolicyNT03() { return request('/admin/notification-policy'); }
export function saveNotificationPolicyNT03(policy) { return request('/admin/notification-policy', {method:'PATCH',body:JSON.stringify(policy)}); }

export function getChatPolicyCM03() { return request('/admin/chat-policy'); }
export function saveChatPolicyCM03(policy) { return request('/admin/chat-policy',{method:'PATCH',body:JSON.stringify(policy)}); }
