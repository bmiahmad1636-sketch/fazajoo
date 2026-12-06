// Details UI is only a preview; server still checks on creation and first send.
export function requiresWorkPreview(user, listing) {
  return user?.accountType === "agent" && listing?.listingType === "wanted" && listing?.status === "active" && Boolean(user.uid || user.id) && (user.uid || user.id) !== listing.ownerId;
}
export function compatibleSearchPath(listing) {
  const params = new URLSearchParams({ listingType: "offer" });
  if (listing?.category) params.set("category", listing.category);
  if (listing?.city) params.set("city", listing.city);
  return `/parking?${params}`;
}
