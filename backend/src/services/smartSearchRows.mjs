// Pure checks shared by ranked search and the notification lab.
// No I/O or authorization. Rows must come from a server-side SQL projection.
import {compileSearchFilters} from '../../../shared/match-v2/search-evaluation-sm03b.mjs';

const MAX_JSON_BYTES = 65536;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = x => typeof x === "string" && UUID.test(x);
const plain = x => x !== null && typeof x === "object" && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const fields = Object.freeze(["id","owner_id","listing_type","category","status","city","area","price","price_type","residential_details","villa_details","garden_details","shop_details","space_attributes","legal_hold"]);
const aliases = ["ownerId","listingType","priceType","residentialDetails","villaDetails","gardenDetails","shopDetails","spaceAttributes","legalHold"];
const jsonFields = ["residential_details","villa_details","garden_details","shop_details","space_attributes"];
const categories = new Set(["parking","storage","warehouse","shop","land","residential","villa","garden","other"]);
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

export function prepareRowCheck(rawText) {
  const filters = compileSearchFilters(rawText);
  return {ready: filters.ready, city: filters.city, category: filters.category, inspect};

  function inspect(row, viewerId) {
    const id = row.id.toLowerCase();
    if (aliases.some(key => Object.hasOwn(row, key))) {
      return result(id, "needs_review", "mixed-row-shape");
    }
    if ((isId(row.owner_id) && row.owner_id.toLowerCase() === viewerId) ||
        row.listing_type === "wanted" || ["inactive","rented","archived"].includes(row.status) ||
        row.legal_hold === true) {
      return result(id, "excluded", "candidate-policy");
    }
    if (!isId(row.owner_id) || row.listing_type !== "offer" || row.status !== "active" ||
        row.legal_hold !== false || !categories.has(row.category) ||
        typeof row.city !== "string" || !row.city.trim()) {
      return result(id, "needs_review", "unverified-row-policy");
    }
    const data = copyProjectedRow(row);
    if (!data || !["string","number"].includes(typeof data.area) ||
        !["string","number"].includes(typeof data.price) ||
        typeof data.price_type !== "string" || !data.price_type.trim()) {
      return result(id, "needs_review", "incomplete-row-contract");
    }
    try {
      const {status, previewScore, checks, preferences} =
        filters.evaluate(normalizeLegacyDefaults(data), viewerId);
      return result(id, status, "evaluated-preview", {previewScore, checks, preferences});
    } catch {
      return result(id, "needs_review", "evaluation-failed");
    }
  }
}
