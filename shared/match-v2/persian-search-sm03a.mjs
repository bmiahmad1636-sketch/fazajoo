/** SM03A candidate derived from unchanged ME03. Offline only; not a persisted wanted listing.
 * Extracted facts are proposals for user confirmation, never authorization to notify. */
import CITIES from '../../src/data/iran-cities-official-1404.json' with {type:'json'};
import POLICY from '../rental-term-policy.v1.json' with {type:'json'};
import {vocabulary} from './search-vocabulary-sm03a.mjs';
export const VERSION='SM03A-preview.1';
const MAX=1200;
export function normalizePersianSearch(text){
 return String(text??'').normalize('NFKC').replace(/[۰-۹]/g,c=>String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c))).replace(/[٠-٩]/g,c=>String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))).replace(/[يى]/g,'ی').replace(/ك/g,'ک').replace(/[\u064b-\u065f\u0670\u0640]/g,'').replace(/[\u200c\u200d]/g,' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g,'').replace(/٫/g,'.').replace(/٬/g,',').replace(/\s+/g,' ').trim();
}
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const token=(s)=>`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`;
const re=s=>new RegExp(token(s),'gu');
const group=xs=>xs.slice().sort((a,b)=>b.length-a.length).map(escape).join('|');
const cityKey=s=>normalizePersianSearch(s).replace(/\s+/g,'');
const cities=new Map();
for(const row of CITIES){const k=cityKey(row.name);if(!cities.has(k))cities.set(k,[]);cities.get(k).push({id:row.id,name:row.name,provinceId:row.province_id});}
// Only explicit location cues or a standalone location clause. Do not treat
// every dictionary word (e.g. نور، بهار، آب) as a city mention.
// Numbered municipal names in the official dataset must not consume a nearby
// capacity/area/price number (e.g. تهران ۶ نفر). Only a future explicit city selector
// may select those entries.
const cityNames=group([...new Set(CITIES.filter(x=>!/[0-9۰-۹٠-٩]/.test(x.name)).flatMap(x=>[normalizePersianSearch(x.name),cityKey(x.name)]))]);
const cityRegex=re(`(?:در|تو|توی|شهر|شهرستان)\\s+(?:شهر\\s+)?(${cityNames})`);
const categories={parking:['پارکینگ','جای پارک'],storage:['انبار','انباری'],warehouse:['سوله صنعتی','سوله','کارگاه'],shop:['مغازه','فروشگاه','فضای تجاری','ملک تجاری'],land:['زمین خالی','قطعه زمین','زمین'],residential:['خانه ویلایی','آپارتمان','اپارتمان','خانه','منزل','مسکونی','سوئیت','سوییت','پنت هاوس','پنتهاوس'],villa:['اقامتگاه روستایی','باغ ویلا','باغویلا','ویلا','ویلای','اقامتگاه','کلبه'],garden:['باغ درختان میوه','باغ چندمنظوره','باغ تفریحی','باغچه','باغ'],other:['سایر فضاها','فضای دیگر','فضای خاص']};
const categoryByWord=new Map(Object.entries(categories).flatMap(([k,v])=>v.map(w=>[w,k])));
const categoryRegex=re(group([...categoryByWord.keys()]));
const wordNumbers={صفر:0,یک:1,یه:1,دو:2,سه:3,چهار:4,پنج:5,شش:6,هفت:7,هشت:8,نه:9,ده:10,یازده:11,دوازده:12,سیزده:13,چهارده:14,پانزده:15,شانزده:16,هفده:17,هجده:18,نوزده:19,بیست:20,سی:30,چهل:40,پنجاه:50,شصت:60,هفتاد:70,هشتاد:80,نود:90,صد:100,یکصد:100,دویست:200,سیصد:300,چهارصد:400,پانصد:500,ششصد:600,هفتصد:700,هشتصد:800,نهصد:900};
const NUM=`(?:\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|(?:${group(Object.keys(wordNumbers))})(?:\\s+و\\s+(?:${group(Object.keys(wordNumbers))})){0,2})`;
const SCALE='میلیارد|میلیون|هزار'; const CUR='تومان|تومن|تومون|ریال';
const PART=`${NUM}(?:\\s*(?:${SCALE}))?`;
const MONEY=`${PART}(?:\\s+و\\s+${PART}){0,2}\\s*(?:${CUR})`;
const LOW='حداقل|دست کم|کمتر از|زیر|بیشتر از|بالای|بالاتر از|حداکثر|تا|نهایتا|نهایت|حدود|تقریبا';
const PERIOD='ماهانه|ماهیانه|ماهی|هر ماه|سالانه|سالی|هر سال|هفتگی|هفته ای|هر هفته|روزانه|روزی|هر روز|شبانه|شبی|هر شب|ساعتی|هر ساعت|فصلی|هر فصل';
const rateUnits={ماهانه:'month',ماهیانه:'month',ماهی:'month','هر ماه':'month',سالانه:'year',سالی:'year','هر سال':'year',هفتگی:'week','هفته ای':'week','هر هفته':'week',روزانه:'day',روزی:'day','هر روز':'day',شبانه:'night',شبی:'night','هر شب':'night',ساعتی:'hour','هر ساعت':'hour',فصلی:'season','هر فصل':'season'};
const number=s=>{if(/^\d+(?:,\d{3})*(?:\.\d+)?$/.test(s))return Number(s.replace(/,/g,''));const words=s.split(/\s+و\s+/);let prev=Infinity,sum=0;for(const word of words){const v=wordNumbers[word];if(v===undefined||v>=prev||prev!==Infinity&&(prev<20||prev<100&&v>9||v===0))return null;sum+=v;prev=v;}return sum;};
function money(raw){const currency=raw.match(new RegExp(`(${CUR})$`))?.[1];if(!currency)return null;const body=raw.slice(0,-currency.length).trim();const matches=[...body.matchAll(new RegExp(`(${NUM})(?:\\s*(${SCALE}))?`,'gu'))];let total=0,last=Infinity,end=0;for(const m of matches){if(body.slice(end,m.index).trim()!==(end?'و':''))return null;const n=number(m[1]);const scale={میلیارد:1e9,میلیون:1e6,هزار:1e3}[m[2]]??1;if(n===null||!Number.isFinite(n)||scale>=last)return null;total+=n*scale;last=scale;end=m.index+m[0].length;}if(end!==body.length)return null;total*=currency==='ریال'?1:10;return Number.isSafeInteger(total)&&total>=0?total:null;}
const blank=()=>({category:null,city:null,cityId:null,term:null,area:{min:null,max:null,target:null,minExclusive:false,maxExclusive:false},finance:{rate:null,leaseDeposit:null,securityHold:null,mode:null},requirements:[],preferences:[]});
export function parsePersianSearchSM03A(input){
 const criteria=blank(),issues=[],evidence=[],cityOptions=[];
 const issue=code=>{if(!issues.includes(code))issues.push(code);};
 if(typeof input!=='string'||input.length>MAX||!input.trim()){issue('invalid-text');return {version:VERSION,status:'needs_clarification',criteria,issues,evidence,cityOptions,unparsed:'',autoNotify:false,eligible:false,rankIndex:null};}
 const text=normalizePersianSearch(input);if(!text||text.length>MAX){issue('invalid-text');return {version:VERSION,status:'needs_clarification',criteria,issues,evidence,cityOptions,unparsed:'',autoNotify:false,eligible:false,rankIndex:null};}const claimed=new Uint8Array(text.length);
 const available=m=>!claimed.subarray(m.index,m.index+m[0].length).some(Boolean);
 const take=(m,field)=>{claimed.fill(1,m.index,m.index+m[0].length);evidence.push({field,text:m[0],start:m.index,end:m.index+m[0].length});};
 const scan=(rx,fn)=>{for(const m of text.matchAll(rx)){if(available(m)){fn(m);}}};
 const put=(obj,key,val,code=key)=>{if(val===null||val===undefined){issue(`invalid-${code}`);return;}if(obj[key]!==null&&JSON.stringify(obj[key])!==JSON.stringify(val)){issue(`ambiguous-${code}`);return;}obj[key]=val;};
 const addCity=(m,name)=>{const options=cities.get(cityKey(name))??[];for(const c of options)if(!cityOptions.some(x=>x.id===c.id))cityOptions.push(c);take(m,'city');};
 scan(cityRegex,m=>addCity(m,m[1]));
 // Standalone city after comma, only if an exact dictionary name.
 scan(/(?:^|[،؛;])\s*([^،؛;]+?)(?=[،؛;]|$)/gu,m=>{if(!/\d/.test(m[1])&&cities.has(cityKey(m[1].trim())))addCity(m,m[1].trim());});
 if(cityOptions.length===1){criteria.city=cityOptions[0].name;criteria.cityId=cityOptions[0].id;}else if(cityOptions.length>1)issue('ambiguous-city');
 scan(categoryRegex,m=>{
  // In a residential query, later parking/storage nouns may denote amenities.
  // Do not consume them as categories when explicit feature context is present.
  const prior=text.slice(0,m.index),after=text.slice(m.index+m[0].length);
  const contextualAmenity=(vocabulary[criteria.category]??[]).some(([phrase])=>phrase===m[0]||phrase.startsWith(m[0]+' '));
  if(contextualAmenity&&(/(?:با|بدون|ترجیحا|حتما|[،؛,])\s*$/.test(prior)||/^\s+(?:داشته|نداشته|باشه|باشد|نباشه|نباشد|اختصاصی|داخل واحد)/.test(after)))return;
  const c=categoryByWord.get(m[0]);put(criteria,'category',c,'category');take(m,'category');
  const sub={آپارتمان:'apartment',اپارتمان:'apartment','خانه ویلایی':'villa',سوئیت:'suite',سوییت:'suite','پنت هاوس':'penthouse',پنتهاوس:'penthouse'}[m[0]];
  if(sub)criteria.requirements.push({key:'propertyType',op:'eq',value:sub});
  const villaSub={'اقامتگاه روستایی':'rural','باغ ویلا':'garden_villa',باغویلا:'garden_villa',کلبه:'cottage'}[m[0]];
  if(villaSub)criteria.requirements.push({key:'accommodationType',op:'eq',value:villaSub});
  const industrialSub={'سوله':'shed','سوله صنعتی':'shed','کارگاه':'workshop'}[m[0]];
  if(industrialSub)criteria.requirements.push({key:'spaceType',op:'eq',value:industrialSub});
  const gardenSub={'باغ تفریحی':'leisure','باغ چندمنظوره':'mixed','باغ درختان میوه':'orchard'}[m[0]];
  if(gardenSub)criteria.requirements.push({key:'gardenType',op:'eq',value:gardenSub});
  if(m[0]==='زمین خالی')criteria.requirements.push({key:'landType',op:'eq',value:'vacant'});
  if(/(?:بدون|ترجیحا|نه|غیر از)\s*$/.test(prior))issue('category-scope-review');
 });
 if(!criteria.category)issue('category-unspecified');
 if(!criteria.city&&cityOptions.length===0)issue('city-unspecified');
 scan(re('(کوتاه مدت|کوتاهمدت|بلند مدت|بلندمدت|مقطعی|طولانی مدت|طولانیمدت|فصلی)(?:\\s+مدت)?'),m=>{ // فصلی may be a price period; do not consume it next to money.
  if(m[1]==='فصلی'&&!/(?:اجاره|قرارداد)\s*$/.test(text.slice(0,m.index))&& !/^\s*(?:می خوام|میخوام|باشه)/.test(text.slice(m.index+m[0].length)))return;
  put(criteria,'term',m[1]==='فصلی'?'seasonal':['بلند مدت','بلندمدت','طولانی مدت','طولانیمدت'].includes(m[1])?'long':'short','term');take(m,'term');
 });
 // Rates and lease/hold budgets are independent; roles and periods are never guessed.
 const ROLE='رهن کامل|ودیعه|رهن|پول پیش|ضمانت خسارت|ضمانت|اجاره';
 const bound='حداکثر|حداقل|بیشتر از|کمتر از|زیر|تا|نهایتا|نهایت|حدود|تقریبا';
 const moneyRx=re(`(?:(?:(${ROLE})\\s+)?(${PERIOD})?\\s*(?:(${bound})\\s+)?(${MONEY})(?:\\s+(${ROLE}))?(?:\\s+(${PERIOD}))?(?:\\s+(نباشه|نباشد|نشود|نشه))?)`);
 scan(moneyRx,m=>{
  const [,preRole,prePeriod,b,raw,postRole,postPeriod,neg]=m;
  const role=preRole??postRole,period=prePeriod??postPeriod,amount=money(raw);take(m,'finance');
  if(amount===null){issue('invalid-money');return;}
  if(preRole&&postRole&&preRole!==postRole||prePeriod&&postPeriod&&prePeriod!==postPeriod){issue('ambiguous-money-role');return;}
  if(['حداقل','حدود','تقریبا'].includes(b)||b==='بیشتر از'&&!neg||neg&&b!=='بیشتر از'){issue('ambiguous-money-bound');return;}
  const exclusive=['کمتر از','زیر'].includes(b);const ceiling=!!b;
  // Bare amounts are targets until user confirms they are ceilings.
  const value={amountRial:amount,bound:ceiling?'max':'target',exclusive};
  if(!ceiling)issue('money-ceiling-unconfirmed');
  if(role&&['رهن کامل','رهن','ودیعه','پول پیش'].includes(role)){
   if(period){issue('deposit-with-period');return;}if(amount===0){issue('zero-deposit-review');return;}
   put(criteria.finance,'leaseDeposit',value,'lease-deposit');if(role==='رهن کامل')put(criteria.finance,'mode','full_deposit','financial-mode');
  }else if(role&&['ضمانت','ضمانت خسارت'].includes(role)){
   if(period){issue('hold-with-period');return;}put(criteria.finance,'securityHold',value,'security-hold');
  }else if(period||role==='اجاره'){
   if(!period){issue('rate-period-unspecified');return;}if(amount===0){issue('zero-rate-review');return;}put(criteria.finance,'rate',{...value,unit:rateUnits[period]},'rate');
  }else issue('money-purpose-unspecified');
 });
 scan(re('(بدون رهن|بدون ودیعه|بدون پول پیش|فقط اجاره|فقط رهن کامل|رهن کامل)'),m=>{put(criteria.finance,'mode',m[0].includes('رهن کامل')?'full_deposit':'rent_only','financial-mode');take(m,'financial-mode');});
 // Area: a bare number is a target, never a guessed min/max or tolerance.
 scan(re(`(?:از\\s+)?(${NUM})\\s*(?:تا|الی)\\s*(${NUM})\\s*(متر مربع|مترمربع|متر|متری|هکتار)`),m=>{const scale=m[3]==='هکتار'?10000:1;const a=number(m[1]),b=number(m[2]);if(a===null||b===null||a<=0||b<a||!Number.isFinite(b*scale))issue('invalid-area-range');else{put(criteria.area,'min',a*scale,'min-area');put(criteria.area,'max',b*scale,'max-area');}take(m,'area');});
 const measure=(m,field)=>{const [,prefix,raw,unit]=m;const n=number(raw);const val=n===null?null:n*(unit==='هکتار'?10000:1);const key=['حداقل','دست کم','بیشتر از','بالای','بالاتر از'].includes(prefix)?'min':['حداکثر','تا','کمتر از','زیر'].includes(prefix)?'max':'target';const exclusive=['بیشتر از','بالای','بالاتر از','کمتر از','زیر'].includes(prefix);if(val===null||!Number.isFinite(val)||val<=0||val>1e12)issue('invalid-'+field);else if(field==='area'){put(criteria.area,key,val,`${key}-area`);if(key!=='target')criteria.area[key+'Exclusive']||=exclusive;}else {if(key==='target'||key==='max')issue('ambiguous-'+field+'-bound');else criteria.requirements.push({key:field,op:exclusive?'gt':'gte',value:val});}take(m,field);};
 scan(re(`(?:ارتفاع(?:ش)?|ارتفاع سقف)\\s*(?:(${LOW})\\s+)?(${NUM})\\s*(متر)`),m=>measure(m,'heightM'));
 scan(re(`(?:عرض دهنه|عرض دهانه|بر زمین)\\s*(?:(${LOW})\\s+)?(${NUM})\\s*(متر)`),m=>measure(m,'frontageM'));
 scan(re(`(?:ظرفیت برق|توان برق)\\s*(?:(${LOW})\\s+)?(${NUM})\\s*(کیلو وات|کیلووات)`),m=>measure(m,'powerCapacityKw'));
 scan(re(`(?:(${LOW})\\s+)?(${NUM})\\s*(متر مربع|مترمربع|متر|متری|هکتار)`),m=>measure(m,'area'));
 scan(re(`(?:(${LOW})\\s+)?(${NUM})\\s*(اتاق خواب|خوابه|خواب|اتاق|نفر)`),m=>{const n=number(m[2]),key=m[3]==='نفر'?'capacity':'bedrooms';if(n===null||!Number.isSafeInteger(n)||n<0||n>100000||m[1]&& !['حداقل','دست کم','بیشتر از','بالای','بالاتر از'].includes(m[1]))issue('ambiguous-'+key);else criteria.requirements.push({key,op:['بیشتر از','بالای','بالاتر از'].includes(m[1])?'gt':m[1]||key==='capacity'?'gte':'eq',value:n});take(m,key);});
 // One longest-first scan prevents a generic phrase from stealing a longer one.
 const rules=new Map((vocabulary[criteria.category]??[]).map(([phrase,k,v])=>[phrase,{key:k,value:v}]));
 if(rules.size){
  const fr=re(`(?:(ترجیحا|حتما|بدون|با)\\s+)?(${group([...rules.keys()])})(?:\\s+(داشته باشه|داشته باشد|نداشته باشه|نداشته باشد|نباشه|نباشد|باشه|باشد))?`);
  scan(fr,m=>{const negative=m[1]==='بدون'||['نداشته باشه','نداشته باشد','نباشه','نباشد'].includes(m[3]);take(m,rules.get(m[2]).key);
   const target=m[1]==='ترجیحا'?criteria.preferences:criteria.requirements;target.push({...rules.get(m[2]),op:negative?'neq':'eq'});
   if((m[1]==='بدون'&&m[3]&&!['نداشته باشه','نداشته باشد','نباشه','نباشد'].includes(m[3]))||m[2]==='بدون سقف'&&negative)issue('ambiguous-feature-negation');
  });
 }
 // Scope of joined clauses with modifiers is not guessed (e.g. بدون X و Y).
 if(/(?:ترجیحا|بدون|حتما)[^،؛;.!؟?]*\s+و\s+/u.test(text))issue('modifier-scope-review');
 if(/(?:^|\s)(?:فقط|نه|نمی|غیر|مگر|نباید|نیست)(?:\s|$)/u.test(text)&&!/(?:فقط اجاره|فقط رهن کامل)/u.test(text))issue('negation-or-exclusivity-review');
 if(criteria.category==='warehouse'){
  const subtype=criteria.requirements.find(x=>x.key==='spaceType')?.value;
  if(criteria.requirements.some(x=>x.key==='contains:allowedActivities'&&(subtype==='shed'&&['wood','metal'].includes(x.value)||subtype==='workshop'&&['heavy','production'].includes(x.value))))issue('activity-subtype-review');
  if(criteria.requirements.some(x=>subtype==='workshop'&&x.key==='feature:crane'||subtype==='shed'&&x.key==='feature:soundproof'))issue('feature-subtype-review');
 }
 // A list of known criteria is not a proof that all text was understood.
 const residual=text.split('').map((c,i)=>claimed[i]?' ':c).join('');
 const unparsed=residual.replace(/[،؛,;.!؟?]+/g,' ').replace(re('می خوام|میخوام|می خواهم|میخواهم|لازم دارم|نیاز دارم|دنبال|می گردم|میگردم|برای اجاره|اجاره|باشه|باشد|هستم|لطفا|لطفاً|یه|یک|و|که'),' ').replace(/\s+/g,' ').trim();
 if(unparsed)issue('unparsed-text');
 if(/(?:^|\s)(?:یا|نه|نمی خوام|نمیخوام|نمی خواهم|نمیخواهم|نمی شود|به جز|غیر از)(?:\s|$)/u.test(text))issue('alternative-or-negation-review');
 if(criteria.area.min!==null&&criteria.area.max!==null&&(criteria.area.min>criteria.area.max||criteria.area.min===criteria.area.max&&(criteria.area.minExclusive||criteria.area.maxExclusive)))issue('invalid-area-range');
 if(criteria.area.target!==null&&(criteria.area.min!==null||criteria.area.max!==null))issue('ambiguous-area');
 const f=criteria.finance;
 if(f.rate&&f.leaseDeposit&&!f.mode)f.mode='deposit_rent';
 if(f.mode==='full_deposit'&&f.rate||f.mode==='rent_only'&&f.leaseDeposit)issue('conflicting-finance');
 if((f.rate||f.leaseDeposit||f.securityHold||f.mode)&&!criteria.term)issue('rental-term-unspecified');
 if(criteria.term==='long'&&f.securityHold||criteria.term&&criteria.term!=='long'&&(f.leaseDeposit||f.mode))issue('deposit-kind-conflict');
 const policy=POLICY.categories[criteria.category];
 if(criteria.term&&policy&&!policy.terms.includes(criteria.term))issue('unsupported-term');
 if(f.rate&&criteria.term&&policy&&!policy.rateUnitsByTerm[criteria.term]?.includes(f.rate.unit))issue('unsupported-rate-unit');
 if(criteria.category==='other')issue('other-manual-review');
 if(criteria.category==='garden'&&criteria.requirements.some(x=>x.key==='capacity'))issue('garden-capacity-purpose-review');
 const allowed={heightM:['warehouse','storage'],frontageM:['land','shop'],powerCapacityKw:['warehouse'],capacity:['villa','garden'],bedrooms:['residential','villa']};
 for(const x of [...criteria.requirements,...criteria.preferences])if(allowed[x.key]&&!allowed[x.key].includes(criteria.category))issue('unsupported-specialized-criterion');
 for(const x of criteria.requirements)if(criteria.requirements.some(y=>x!==y&&x.key===y.key&&(!x.key.startsWith('contains:')&&x.op==='eq'&&y.op==='eq'&&x.value!==y.value||x.value===y.value&&[x.op,y.op].includes('eq')&&[x.op,y.op].includes('neq'))))issue('conflicting-requirements');
 for(const x of criteria.requirements)if(criteria.preferences.some(y=>x.key===y.key&&(x.value===y.value&&x.op!==y.op||!x.key.startsWith('contains:')&&x.op==='eq'&&y.op==='eq'&&x.value!==y.value)))issue('conflicting-preference');
 // This is a draft intent only: never claim support for scoring or alerting.

 return {version:VERSION,status:issues.length?'needs_clarification':'ready_for_confirmation',criteria,issues,evidence,cityOptions,unparsed,autoNotify:false,eligible:false,rankIndex:null};
}
