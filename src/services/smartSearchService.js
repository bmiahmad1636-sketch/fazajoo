import { API_BASE_URL } from "../config/api";
import { getAuthToken, invalidateRejectedSession } from "./authService";

async function request(path, options = {}) {
  const token = getAuthToken();
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });

  const data = await response.json().catch(() => null);
  if (response.status === 401) invalidateRejectedSession(token);
  if (token !== getAuthToken()) throw new Error("نشست حساب تغییر کرد. صفحه را دوباره باز کنید.");
  if (!response.ok || data?.ok === false) {
    throw new Error(data?.message || "ارتباط با اعلان هوشمند فضاجو ناموفق بود.");
  }
  return data;
}

export function previewSmartSearch(rawText, criteria, signal) {
  return request("/smart-searches/preview", {
    method: "POST", signal, body: JSON.stringify({rawText, criteria}),
  });
}

export async function getSmartSearches() {
  return (await request("/smart-searches?cards=1")).searches || [];
}

export async function saveSmartSearch(payload) {
  const data = await request("/smart-searches", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  window.dispatchEvent(new Event("fazajoo:smart-notifications-changed"));
  return data;
}

export async function setSmartSearchActive(id, isActive) {
  const data = await request(`/smart-searches/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ isActive, follow: isActive === true }),
  });
  return data.search;
}

export async function deleteSmartSearch(id) {
  return request(`/smart-searches/${id}`, { method: "DELETE" });
}

export async function getSmartNotifications() {
  return request("/smart-searches/notifications");
}

export async function markSmartNotificationRead(id) {
  const data = await request(`/smart-searches/notifications/${id}/read`, { method: "PATCH" });
  window.dispatchEvent(new Event("fazajoo:smart-notifications-changed"));
  return data;
}

export async function markAllSmartNotificationsRead() {
  const data = await request("/smart-searches/notifications/read-all", { method: "PATCH" });
  window.dispatchEvent(new Event("fazajoo:smart-notifications-changed"));
  return data;
}


export async function updateSmartSearch(id, payload) {
  const data = await request(`/smart-searches/${id}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
  window.dispatchEvent(new Event("fazajoo:smart-notifications-changed"));
  return data.search;
}
