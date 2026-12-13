"use strict";
/** SM03C1: offline backend boundary, never imported by a route/job/service.
 * No pool, DB execution, writes, logs, network, authorization or notifications.
 * Plans a bounded SELECT for a future isolated harness; does not execute it.
 * Only trusted SQL-shaped rows are supported (not client criteria or mapSpace).
 */
const VERSION = "SM03C1-preview.1";
const MAX_ROWS = 20;
const MAX_TEXT = 1000; // same cap as current saved-search controller
const MAX_JSON_BYTES = 65536;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = x => typeof x === "string" && UUID.test(x);
const plain = x => x !== null && typeof x === "object" && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const fields = Object.freeze(["id","owner_id","listing_type","category","status","city","area","price","price_type","residential_details","villa_details","garden_details","shop_details","space_attributes","legal_hold"]);
const aliases = ["ownerId","listingType","priceType","residentialDetails","villaDetails","gardenDetails","shopDetails","spaceAttributes","legalHold"];
const jsonFields = ["residential_details","villa_details","garden_details","shop_details","space_attributes"];
const categories = new Set(["parking","storage","warehouse","shop","land","residential","villa","garden","other"]);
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
const result = (offerId, status, reason, extra={}) => ({offerId,status,reason,previewScore:null,checks:[],preferences:[],...extra,eligible:false,autoNotify:false,rankIndex:null});
function copyProjectedRow(row) {
  // Whitelist the SQL fields. Never read or log arbitrary contact/location data.
  const projected = {};
  for(const field of fields) {
    if (!Object.hasOwn(row,field)) return null;
    const value=row[field];
    if(jsonFields.includes(field)) {
      if(!plain(value)) return null;
      try {
        const encoded=JSON.stringify(value);
        if(typeof encoded!=="string"||Buffer.byteLength(encoded,"utf8")>MAX_JSON_BYTES) return null;
        projected[field]=JSON.parse(encoded);
        if(!plain(projected[field])) return null;
      } catch { return null; }
    } else projected[field]=value;
  }
  return projected;
}
function normalizeLegacyDefaults(row) {
  // The actual spaces controller coerces absent booleans to false and missing
  // bedroom/capacity numbers to zero. Persisted rows lack provenance. Do not
  // let those defaults prove an explicit negative or a zero-bedroom condition.
  for(const field of ["residential_details","villa_details"]) {
    const d=row[field];
    const features=Array.isArray(row.space_attributes.values?.features)?row.space_attributes.values.features:[];
    const flagNames={elevator:"elevator",parking:"parking",storage:"storage",balcony:"balcony",furnished:"furnished",pool:"pool",heatedPool:"heated_pool",yard:"private_yard",barbecue:"barbecue"};
    // Preserve a contradictory explicit feature so SM03B can flag conflict
    // as unknown rather than converting it into a positive match.
    for(const [k,feature] of Object.entries(flagNames)) if(d[k]===false&&!features.includes(feature)) delete d[k];
    for(const k of ["bedrooms","capacity"]) if(d[k]===0||d[k]==="0") delete d[k];
  }
  // The controller defaults residentialDetails.propertyType to apartment.
  // Only an explicitly typed category value can validate this subtype here.
  if(row.category==="residential" && !row.space_attributes.values?.propertyType) delete row.residential_details.propertyType;
  return row;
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
  const {inspectSmartSearchOfferSM03B}=await import("../../../shared/match-v2/search-evaluation-sm03b.mjs");
  const results=[];
  for(const row of rows) {
    const id=row.id.toLowerCase();
    if(aliases.some(k=>Object.hasOwn(row,k))) {results.push(result(id,"needs_review","mixed-row-shape"));continue;}
    // Re-check the SQL visibility boundary; a fabricated/mock query response
    // must not gain a preview score merely because the evaluator accepts it.
    if(isId(row.owner_id)&&row.owner_id.toLowerCase()===scope.viewerId || row.listing_type==="wanted" || ["inactive","rented","archived"].includes(row.status) || row.legal_hold===true) {results.push(result(id,"excluded","candidate-policy"));continue;}
    if(!isId(row.owner_id)||row.listing_type!=="offer"||row.status!=="active"||row.legal_hold!==false||!categories.has(row.category)||typeof row.city!=="string"||!row.city.trim()) {results.push(result(id,"needs_review","unverified-row-policy"));continue;}
    const data=copyProjectedRow(row);
    if(!data || !["string","number"].includes(typeof data.area) || !["string","number"].includes(typeof data.price) || typeof data.price_type!=="string" || !data.price_type.trim()) {results.push(result(id,"needs_review","incomplete-row-contract"));continue;}
    try {
      const v=inspectSmartSearchOfferSM03B(rawText,normalizeLegacyDefaults(data),{viewerId:scope.viewerId});
      // Project evaluator output deliberately. Neither user text nor row data
      // (other than listing ID) is returned, and no authorization is implied.
      results.push(result(id,v.status,"evaluated-preview",{previewScore:v.previewScore,checks:v.checks,preferences:v.preferences}));
    } catch {results.push(result(id,"needs_review","evaluation-failed"));}
  }
  return {version:VERSION,mode:"offline-preview-only",scoreMeaning:"stated-criteria-only",eligible:false,autoNotify:false,rankIndex:null,results};
}
module.exports={planSmartSearchPreviewRead,inspectSmartSearchPreviewBatch};
