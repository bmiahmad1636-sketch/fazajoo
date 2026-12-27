export function persianText(value) {
  return String(value ?? "").normalize("NFKC").toLowerCase()
    .replace(/[يى]/g,"ی").replace(/ك/g,"ک")
    .replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) & 15))
    .replace(/[\u0640\u064b-\u065f\u200e\u200f]/g,"")
    .replace(/[\s\u200c\u200d]+/g," ").trim();
}

export function matchQuery(query, cities) {
  const tokens = persianText(query).split(" ").filter(Boolean);
  const cityNames = new Set(cities.map(persianText));
  return (fields, city) => {
    const text = persianText(fields.join(" "));
    const place = persianText(city);
    return tokens.every(word => cityNames.has(word) ? word === place : text.includes(word));
  };
}

export function priceRange(low, high) {
  function rial(value) {
    const text = persianText(value);
    if (!text) return null;
    if (!/^(?:\d+|\d{1,3}(?:[,،٬ ]\d{3})+)$/.test(text)) return NaN;
    const amount = Number(text.replace(/[,،٬ ]/g, ""));
    return Number.isSafeInteger(amount) ? amount : NaN;
  }
  const minimum = rial(low), maximum = rial(high);
  let error = "";
  if (Number.isNaN(minimum) || Number.isNaN(maximum))
    error = "قیمت را به ریال، با عدد صحیح و جداکنندهٔ درست هزارگان وارد کنید.";
  else if (minimum !== null && maximum !== null && minimum > maximum)
    error = "حداقل قیمت نمی‌تواند بیشتر از حداکثر قیمت باشد.";
  return {minimum, maximum, error};
}

const keys = ["listingType","city","category","propertyType","minBedrooms","minPrice","maxPrice","sort","search"];
export function updateCatalog(params, key, value) {
  const next = new URLSearchParams(params);
  if (!key) keys.forEach(name => next.delete(name));
  else if (keys.includes(key)) {
    if (value) next.set(key,value);
    else next.delete(key);
  }
  if (next.get("category") !== "residential") {
    next.delete("propertyType");
    next.delete("minBedrooms");
  }
  return next;
}

export function resultTitle(shown, total) {
  const n = shown.toLocaleString("fa-IR");
  if (!shown) return "هنوز آگهی مناسبی پیدا نشد";
  if (!Number.isSafeInteger(total) || total < shown) return `${n} پیشنهاد برتر`;
  if (total > shown) return `${n} پیشنهاد برتر از ${total.toLocaleString("fa-IR")} آگهی مناسب`;
  return `${n} آگهی مناسب پیدا شد`;
}

export function hydrateResults(data, rows, evaluate, viewerId) {
  if (data?.ready !== true || !Array.isArray(data.cards) || data.cards.length > 12)
    throw new Error("Invalid preview");
  const {total} = data;
  if (total != null && (!Number.isSafeInteger(total) || total < 0 || data.cards.length !== Math.min(total,12)))
    throw new Error("Inconsistent match count");
  const index = new Map(rows.map(row => [row.id,row]));
  const cards = data.cards.map(item => {
    const offer = index.get(item?.offer?.id);
    if (!offer || offer.status !== "active" || offer.listingType !== "offer" ||
        evaluate(offer,viewerId).status !== "matches_stated_filters" ||
        !Number.isFinite(item.score) || !Array.isArray(item.reasons))
      throw new Error("Offer changed during preview");
    index.delete(offer.id);
    return {...item,offer};
  });
  return {cards,total};
}
