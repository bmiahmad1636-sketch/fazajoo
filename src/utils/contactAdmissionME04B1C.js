// Details UI is only a preview; server still checks on creation and first send.
export function requiresWorkPreview(user, listing, context = null) {
  return user?.accountType === "agent" && (listing?.listingType === "wanted" || listing?.ownerIsApprovedAgent === true || (context === "agency" && listing?.listingType === "offer")) && listing?.status === "active" && Boolean(user.uid || user.id) && (user.uid || user.id) !== listing.ownerId;
}
export function compatibleSearchPath(listing) {
  const params = new URLSearchParams({ listingType: "offer" });
  if (listing?.category) params.set("category", listing.category);
  if (listing?.city) params.set("city", listing.city);
  return `/parking?${params}`;
}

// One target listing can have several proposals. The server only supplies a
// direct chat link when the valid accepted destination is unambiguous.
export function collaborationContactAction(listingId, preview) {
  const state = preview?.collaboration;
  if (!state) return null;
  const base = `/agency/collaboration?spaceId=${encodeURIComponent(listingId)}`;
  const actions = {
    none: ["بررسی فرصت همکاری", "opportunities"],
    outgoing: ["در انتظار پذیرش همکاری — مشاهده پیشنهاد", "outgoing"],
    incoming: ["مشاهده و بررسی پیشنهاد همکاری", "incoming"],
    rejected: ["پیشنهاد همکاری رد شده — مشاهده وضعیت", ""],
    cancelled: ["پیشنهاد همکاری لغو شده — مشاهده وضعیت", ""],
    expired: ["پیشنهاد همکاری منقضی شده — مشاهده وضعیت", ""],
    unavailable: ["همکاری در حال حاضر قابل شروع نیست — بررسی وضعیت", ""],
    multiple: ["بررسی پیشنهادهای مرتبط با این آگهی", ""],
  };
  if (state === "accepted" && preview.allowed && preview.existingChatId && preview.canonicalSpaceId) {
    return {label:"ورود به گفتگوی کاری",href:`/chat/${encodeURIComponent(preview.canonicalSpaceId)}?conversationId=${encodeURIComponent(preview.existingChatId)}&chatType=agency`};
  }
  const [label,tab] = actions[state] || actions.unavailable;
  return {label,href:base+(tab?`&tab=${tab}`:"")};
}
