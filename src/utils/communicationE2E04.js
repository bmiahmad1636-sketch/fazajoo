// A previously rendered card is not evidence that the listing is still public.
export function currentSmartItem(result, id, href) {
  const match = result?.items?.find?.(n => n.kind === "smart" && n.id === id);
  return Boolean(match?.space_id && href === "/parking/" + match.space_id);
}

export function sameConversation(chat, conversationId, spaceId) {
  return Boolean(chat?.id && chat.parkingId && conversationId && spaceId &&
    chat.id.toLowerCase() === conversationId.toLowerCase() &&
    chat.parkingId.toLowerCase() === spaceId.toLowerCase());
}

export function canVisitListing(chat) {
  return Boolean(chat?.parkingId && chat.listingDeleted === false && chat.listingUnavailable === false);
}

export function onPageReturn(refresh) {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  const run = () => { if (!document.hidden) refresh(); };
  const page = event => { if (event.persisted) run(); };
  window.addEventListener("focus", run);
  window.addEventListener("pageshow", page);
  document.addEventListener("visibilitychange", run);
  return () => {
    window.removeEventListener("focus", run);
    window.removeEventListener("pageshow", page);
    document.removeEventListener("visibilitychange", run);
  };
}
