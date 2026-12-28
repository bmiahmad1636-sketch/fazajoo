import { API_BASE_URL, API_SERVER_URL } from "../config/api";
import { io } from "socket.io-client";
import { getAuthToken } from "./authService";

const SOCKET_BASE_URL = API_SERVER_URL;
let socket = null;
let socketToken = "";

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
  if (!response.ok || data?.ok === false) throw Object.assign(new Error(data?.message || "ارتباط با پیام‌رسان فضاجو ناموفق بود."), { status:response.status, code:data?.code });
  return data;
}

function getSocket() {
  const token = getAuthToken();
  if (!token) return null;
  if (!socket || socketToken !== token) {
    if (socket) socket.disconnect();
    socketToken = token;
    socket = io(SOCKET_BASE_URL, { auth: { token }, transports: ["websocket", "polling"] });
  }
  if (!socket.connected) socket.connect();
  return socket;
}

export async function getChats(chatType = "personal") {
  const type = chatType === "agency" ? "agency" : "personal";
  return (await request(`/chats?type=${encodeURIComponent(type)}`)).chats || [];
}
export async function setChatArchive(id, archived) {
  return request(`/chats/${encodeURIComponent(id)}/archive`, {method:"POST",body:JSON.stringify({archived})});
}
export async function getContactPreview(spaceId, signal) {
  return request(`/chats/admission/${encodeURIComponent(spaceId)}?chatType=agency`, { signal, cache:"no-store" });
}
export async function getChat(id) { return (await request(`/chats/${id}`)).chat; }
export async function createOrGetChat(spaceId, chatType = "personal") {
  const type = chatType === "agency" ? "agency" : "personal";
  return (
    await request("/chats", {
      method: "POST",
      body: JSON.stringify({ spaceId, chatType: type }),
    })
  ).chat;
}
export async function getMessages(chatId, signal) { return (await request(`/chats/${chatId}/messages`, {cache:"no-store", signal})).messages || []; }
export async function getChatLegalStatus(chatId) {
  return await request(`/chats/${chatId}/legal-status`);
}
export async function sendMessage(chatId, text, submissionId) { return (await request(`/chats/${chatId}/messages`, { method: "POST", body: JSON.stringify({ text, submissionId }) })).message; }
export async function deleteMessageForAll(chatId, messageId) {
  return request(`/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}`, { method: "DELETE" });
}
export async function deleteMessageForMe(chatId, messageId) {
  return request(`/chats/${encodeURIComponent(chatId)}/messages/${encodeURIComponent(messageId)}/for-me`, { method: "DELETE" });
}
export async function markChatRead(chatId, messageIds) {
  const result = await request(`/chats/${chatId}/read`, { method: "POST", body: JSON.stringify({messageIds}) });
  // The header badge may miss the server socket event. Notify it locally after a confirmed read.
  if (typeof window !== "undefined") window.dispatchEvent(new Event("fazajoo:inbox-changed"));
  return result;
}
export async function getUnreadCount(chatType = "personal") {
  const type = chatType === "agency" ? "agency" : "personal";
  return Number(
    (await request(`/chats/unread-count?type=${encodeURIComponent(type)}`)).unreadCount || 0
  );
}

export function subscribeInboxChanged(handler) {
  const s = getSocket();
  if (!s) return () => {};
  s.on("inbox:changed", handler);
  return () => s.off("inbox:changed", handler);
}

export function subscribeChat(chatId, { onMessage, onRead, onDeleted, onJoined, onDisconnect, onConfirmed }) {
  const s = getSocket();
  if (!s || !chatId) return () => {};
  let live = true, retry, generation = 0;
  const events = {
    "chat:message":onMessage, "chat:read":onRead, "chat:deleted":onDeleted,
    "chat:confirmed":onConfirmed,
  };
  const handlers = Object.entries(events).map(([name, fn]) => [name, data => {
    if (live && data?.chatId === chatId) fn?.(data);
  }]);
  function join() {
    clearTimeout(retry);
    const current = ++generation;
    s.timeout(7000).emit("chat:join", chatId, (err, joined) => {
      if (!live || current !== generation || !s.connected) return;
      if (!err && joined === true) onJoined?.();
      else {
        onDisconnect?.();
        retry = setTimeout(join, 15000);
      }
    });
  }
  function disconnected() {
    ++generation;
    clearTimeout(retry);
    onDisconnect?.();
  }
  handlers.forEach(([event, fn]) => s.on(event, fn));
  s.on("connect", join);
  s.on("disconnect", disconnected);
  if (s.connected) join();
  return () => {
    live = false;
    clearTimeout(retry);
    s.off("connect", join);
    s.off("disconnect", disconnected);
    handlers.forEach(([event, fn]) => s.off(event, fn));
    if (s.connected) s.emit("chat:leave", chatId);
  };
}
