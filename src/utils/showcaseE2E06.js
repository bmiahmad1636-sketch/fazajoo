export function placementWindow(result, elapsed = 0) {
  const expiry = Date.parse(result.placement?.expiresAt) - Date.parse(result.serverTime);
  const remaining = Number.isFinite(expiry) ? Math.max(0,expiry - Math.max(0,elapsed)) : 0;
  const refresh = Math.max(1000,Math.min(60000,Number(result.refreshAfterMs) || 60000));
  return {remaining, delay: Math.min(refresh,Math.max(1000,remaining || refresh))};
}
