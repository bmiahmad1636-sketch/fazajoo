// One catalogue for the browser and the server. An ambiguous key is a set,
// never an arbitrary first city. All IDs fit inside the JS safe integer range.
import catalog from '../../src/data/iran-cities-official-1404.json' with {type:'json'};

export function cityText(value) {
  return typeof value === 'string' ? value.replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[\u200c-\u200f\s]+/gu,' ').trim() : '';
}
const compact = name => name.replaceAll(' ','');
const groups = new Map();
for (const row of catalog) {
  const key = compact(cityText(row.name));
  if (!groups.has(key)) groups.set(key,[]);
  groups.get(key).push(row);
}

const provinces = [
  'مرکزی','گیلان','مازندران','آذربایجان شرقی','آذربایجان غربی','کرمانشاه','خوزستان',
  'فارس','کرمان','خراسان رضوی','اصفهان','سیستان و بلوچستان','کردستان','همدان',
  'چهارمحال و بختیاری','لرستان','ایلام','کهگیلویه و بویراحمد','بوشهر','زنجان',
  'سمنان','یزد','هرمزگان','تهران','اردبیل','قم','قزوین','گلستان','خراسان شمالی','خراسان جنوبی','البرز'
];
// The catalogue has same-name cities even within some provinces.
const countyNames = {
  1020002:'بابل',10200022:'گلوگاه',1080001:'بافت',1080004:'رفسنجان',
  1080003:'جیرفت',10800023:'ارزوئیه'
};
export function regionOf(row) {
  const province = provinces[row.province_id - 100];
  const county = countyNames[row.county_id];
  return county ? province + '، شهرستان ' + county : province;
}
function lookup(text) {
  let name = cityText(text);
  let rows = groups.get(compact(name));
  // Try the entire name before treating "شهر" as a prefix (شهر ضا, شهر امام).
  if (!rows && /^(?:شهرستان|شهر) /.test(name)) {
    name = name.slice(name.indexOf(' ')+1);
    rows = groups.get(compact(name));
  }
  if (!rows) return {rows:[],ambiguous:false};
  if (rows.length === 1) return {rows,ambiguous:false};
  // Keep the distinction between the two official spellings of هادی شهر.
  const exact = rows.filter(row=>cityText(row.name)===name);
  return {rows:exact.length ? exact : rows,ambiguous:true};
}

export const requiresCityChoice = name => lookup(name).ambiguous;
export function selectedCity(name, id) {
  const {rows,ambiguous} = lookup(name);
  if (id == null) return ambiguous ? null : rows[0] ?? null;
  if (!Number.isSafeInteger(id)) return null;
  return rows.find(row=>row.id===id) ?? null;
}
export function cityDecision(left,right) {
  const a = selectedCity(left.city,left.spaceAttributes?.cityId);
  const b = selectedCity(right.city,right.spaceAttributes?.cityId);
  if (a && b) return a.id===b.id ? 'match' : 'conflict';
  // Inconsistent IDs cannot be repaired by a looser comparison.
  if ((!a && left.spaceAttributes?.cityId!=null) || (!b && right.spaceAttributes?.cityId!=null)) return 'unknown';
  const l = a ? [a] : lookup(left.city).rows;
  const r = b ? [b] : lookup(right.city).rows;
  if (l.length && r.length && !l.some(row=>r.some(other=>other.id===row.id))) return 'conflict';
  const x = compact(cityText(left.city)), y = compact(cityText(right.city));
  if ((!l.length || !r.length) && x && y && x!==y) return 'conflict';
  return 'unknown';
}
export function cityCaption(item) {
  const name = cityText(item?.city);
  // Some history cards only include a title and city, not a full listing.
  if (!name || !item.spaceAttributes || !requiresCityChoice(name)) return name;
  const row = selectedCity(name,item.spaceAttributes?.cityId);
  return name + ' · ' + (row ? regionOf(row) : 'نیازمند تعیین شهر');
}
