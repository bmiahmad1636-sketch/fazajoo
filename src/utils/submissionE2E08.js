// Owned by one mounted composer/form. Never store drafts or tokens on disk.
function submissionId() {
  const api = globalThis.crypto;
  if (api.randomUUID) return api.randomUUID();
  const bytes = api.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  return Array.from(bytes, (n,i) => ([4,6,8,10].includes(i) ? "-" : "") +
    n.toString(16).padStart(2, "0")).join("");
}

export function beginSubmission(ref, scope, payload) {
  const value = JSON.stringify(payload);
  const old = ref.current;
  if (!old || old.scope !== scope || old.value !== value) {
    ref.current = {scope, value, id:submissionId()};
  }
  return ref.current;
}

export function confirmed(ref, attempt) {
  if (ref.current === attempt) ref.current = null;
}

export function retryMessage(error) {
  return /failed to fetch|networkerror|load failed|network request failed/i.test(error?.message || "")
    ? "پاسخ سرور نرسید. برای بررسی همین ثبت، دوباره تلاش کنید."
    : error?.message;
}
