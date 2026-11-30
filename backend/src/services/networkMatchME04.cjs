"use strict";
async function assertEligibleNetworkPair(request, offer, userId) {
  const reject = () => Object.assign(new Error("شرایط این فرصت به‌طور قطعی تأیید نشد؛ هیچ سهمیه‌ای کسر نشد. فهرست را دوباره بررسی کنید."), {status:409});
  if (request?.owner_active !== true || offer?.owner_active !== true) throw reject();
  const { evaluateRankedNetworkPair } = await import("../../../shared/match-v2/ranking-me02.mjs");
  const verdict = evaluateRankedNetworkPair(request, offer, {id:userId, approved:true, active:true});
  if (verdict.status !== "compatible" || verdict.eligible !== true) throw reject();
  return verdict;
}
module.exports = { assertEligibleNetworkPair };
