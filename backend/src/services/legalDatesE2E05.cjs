// Use the Persian calendar and Tehran's historical offset, independently of host TZ.
const calendar=new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn",{
  timeZone:"Asia/Tehran",year:"numeric",month:"2-digit",day:"2-digit"
});
function invalid(){throw Object.assign(new Error("تاریخ یا بازه زمانی معتبر نیست."),{status:400});}
function dayNumber(ms){
  const parts=Object.fromEntries(calendar.formatToParts(ms).map(x=>[x.type,x.value]));
  return Number(parts.year+parts.month+parts.day);
}
function day(value) {
  if(typeof value!=="string")invalid();
  const raw=value.replace(/[۰-۹]/g,d=>"۰۱۲۳۴۵۶۷۸۹".indexOf(d)).replace(/[٠-٩]/g,d=>"٠١٢٣٤٥٦٧٨٩".indexOf(d));
  const m=/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(raw);
  if(!m||+m[1]<1000||+m[1]>3000)invalid();
  const key=Number(m[1])*10000+Number(m[2])*100+Number(m[3]);
  const startOf=(target)=>{
    let lo=Date.UTC(+m[1]+621,2,15),hi=Date.UTC(+m[1]+622,2,29);
    while(hi>lo){
      const mid=Math.floor((lo+hi)/2);
      if(dayNumber(mid)<target)lo=mid+1;else hi=mid;
    }
    return lo;
  };
  const start=startOf(key);
  if(dayNumber(start)!==key)invalid();
  return {start,end:startOf(key+1),label:[m[1],m[2].padStart(2,"0"),m[3].padStart(2,"0")].join("/")};
}
function instant(value){
  if(typeof value!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:\d\d)$/.test(value)||
      !Number.isFinite(Date.parse(value))||new Date(value.slice(0,10)+"T00:00:00Z").toISOString().slice(0,10)!==value.slice(0,10))invalid();
  return value;
}
function windowFor(from,to){
  if(typeof from==="string"&&from.includes("/")){
    const a=day(from),b=day(to);
    if(a.start>=b.end)invalid();
    return {from:new Date(a.start).toISOString(),to:new Date(b.end).toISOString(),
      fromJalali:a.label,toJalali:b.label,toExclusive:true,zone:"Asia/Tehran"};
  }
  if(Date.parse(instant(from))>Date.parse(instant(to)))invalid();
  return {from,to,toExclusive:false};
}
module.exports={day,windowFor};
