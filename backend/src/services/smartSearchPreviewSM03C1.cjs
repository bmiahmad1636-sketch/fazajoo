"use strict";
/** SM03C1: offline backend boundary, never imported by a route/job/service.
 * No pool, DB execution, writes, logs, network, authorization or notifications.
 * Plans a bounded SELECT for a future isolated harness; does not execute it.
 * Only trusted SQL-shaped rows are supported (not client criteria or mapSpace).
 */
const VERSION = "SM03C1-preview.1";
const MAX_ROWS = 20;
const MAX_TEXT = 1000; // same cap as current saved-search controller
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = x => typeof x === "string" && UUID.test(x);
const plain = x => x !== null && typeof x === "object" && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const fields = Object.freeze(["id","owner_id","listing_type","category","status","city","area","price","price_type","residential_details","villa_details","garden_details","shop_details","space_attributes","legal_hold"]);
function validateScope(viewerId, offerIds) {
  if (!isId(viewerId) || !Array.isArray(offerIds) || offerIds.length > MAX_ROWS || !offerIds.every(isId)) throw new TypeError("SM03C1 invalid preview scope");
  const ids = offerIds.map(x => x.toLowerCase());
  if (new Set(ids).size !== ids.length) throw new TypeError("SM03C1 duplicate preview IDs");
  return {viewerId:viewerId.toLowerCase(), ids};
}
function planSmartSearchPreviewRead({viewerId, offerIds} = {}) {
  const scope = validateScope(viewerId, offerIds);
  return {text:`SELECT ${fields.map(x=>`s.${x}`).join(", ")} FROM spaces s WHERE s.id = ANY($1::uuid[]) AND s.owner_id <> $2::uuid AND s.listing_type = 'offer' AND s.status = 'active' AND s.legal_hold IS FALSE ORDER BY s.id`,values:[scope.ids,scope.viewerId]};
}
async function inspectSmartSearchPreviewBatch({viewerId,offerIds,rawText,rows}={}) {
  const scope=validateScope(viewerId,offerIds);
  if(typeof rawText!=="string"||rawText.length>MAX_TEXT||rawText.trim().length<4||!Array.isArray(rows)||rows.length>MAX_ROWS||rows.length>scope.ids.length) throw new TypeError("SM03C1 invalid preview input");
  const allowed=new Set(scope.ids), seen=new Set();
  // Reject the whole batch for a row outside the requested IDs or duplicates.
  for(const row of rows) {
    if(!plain(row)||!isId(row.id)||!allowed.has(row.id.toLowerCase())||seen.has(row.id.toLowerCase())) throw new TypeError("SM03C1 invalid preview rows");
    seen.add(row.id.toLowerCase());
  }
  const {prepareRowCheck} = await import("./smartSearchRows.mjs");
  const checker = prepareRowCheck(rawText);
  const results = rows.map(row => checker.inspect(row, scope.viewerId));
  return {version:VERSION,mode:"offline-preview-only",scoreMeaning:"stated-criteria-only",eligible:false,autoNotify:false,rankIndex:null,results};
}
module.exports={planSmartSearchPreviewRead,inspectSmartSearchPreviewBatch};
