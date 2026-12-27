import test from "node:test";
import assert from "node:assert/strict";
import {persianText, matchQuery, updateCatalog, priceRange, resultTitle, hydrateResults} from "../src/utils/catalogE2E06.js";
import {coversPoint, observeRaster} from "../src/utils/mapAvailabilityE2E06.js";
import {placementWindow} from "../src/utils/showcaseE2E06.js";
const check=(name,fn)=>test("E2E06 "+name,fn);

check("Arabic and Persian keyboard variants",()=>{
  assert.equal(persianText("پـاركينگ    ٣۰"),"پارکینگ 30");
  assert.equal(persianText("خانه‌ی ویلایی"),"خانه ی ویلایی");
});
const match=text=>matchQuery(text,["شهرضا","اصفهان"]);
check("words across city and category in either order",()=>{
  for (const q of ["پارکینگ شهرضا","  شهرضا   پاركينگ","شهرضا‌پارکینگ"])
    assert.ok(match(q)(["اجاره مسقف","شهرضا","پارکینگ"],"شهرضا"));
});
check("description cannot override a known city",()=>{
  assert.ok(!match("پارکینگ شهرضا")(["پارکینگ نزدیک شهرضا","اصفهان"],"اصفهان"));
});
check("every query token is required",()=>{
  assert.ok(!match("پارکینگ مسقف")(["پارکینگ روباز","شهرضا"],"شهرضا"));
  assert.ok(match("")([],"شهرضا"));
});
check("URL round trip preserves combined selection",()=>{
  const keys={category:"residential",minBedrooms:"2",propertyType:"house",search:"خانه",minPrice:"۲٬۰۰۰",maxPrice:"۳۰۰۰",sort:"highest",city:"شهرضا",listingType:"offer"};
  let p=new URLSearchParams();
  for(const [k,v] of Object.entries(keys)) p=updateCatalog(p,k,v);
  assert.deepEqual(Object.fromEntries(new URLSearchParams(p.toString())),keys);
});
check("nonresidential selection drops only inapplicable fields",()=>{
  const before=new URLSearchParams("category=residential&minBedrooms=2&propertyType=house&sort=lowest");
  assert.equal(updateCatalog(before,"category","land").toString(),"category=land&sort=lowest");
  assert.equal(before.get("minBedrooms"),"2");
});
check("show all clears the search and all catalogue fields in one navigation",()=>{
  const p=new URLSearchParams("category=storage&search=abc&city=a&listingType=wanted&minPrice=1&maxPrice=2&sort=lowest&ref=x");
  assert.equal(updateCatalog(p,null).toString(),"ref=x");
});
check("one-field reset leaves search intact",()=>{
  assert.equal(updateCatalog(new URLSearchParams("search=foo&city=X"),"city","").toString(),"search=foo");
});
check("equal exact rial limits use all supported scripts",()=>{
  for(const s of ["۱۸٬۰۰۰٬۰۰۰","۱۸,۰۰۰,۰۰۰","١٨٠٠٠٠٠٠","18،000،000","18 000 000"])
    assert.deepEqual(priceRange(s,s),{minimum:18000000,maximum:18000000,error:""});
});
check("malformed separators and nonintegral amounts rejected",()=>{
  for(const s of ["۱۸٬۰۰","1..2","1.5","3e2","-10","۱۸ میلیون","9007199254740992"])
    assert.ok(priceRange(s,"").error);
});
check("zero and unbounded limits are distinct",()=>{
  assert.deepEqual(priceRange("","۰"),{minimum:null,maximum:0,error:""});
  assert.equal(priceRange("0","").maximum,null);
});
check("inverted range is an input error",()=>assert.match(priceRange("۱۰","۹").error,/حداقل/));
check("summary counts shown and all matches separately",()=>{
  assert.equal(resultTitle(12,26),"۱۲ پیشنهاد برتر از ۲۶ آگهی مناسب");
  assert.equal(resultTitle(12,undefined),"۱۲ پیشنهاد برتر");
});
check("true empty and complete results",()=>{
  assert.match(resultTitle(0,0),/هنوز/); assert.match(resultTitle(3,3),/^۳ آگهی/);
});
const card={offer:{id:"A"},score:90,reasons:[]};
const offer={id:"A",listingType:"offer",status:"active",title:"تازه"};
const reply={ready:true,total:1,cards:[card]};
const pass=()=>({status:"matches_stated_filters"});
check("server order and current public fields preserved",()=>{
  const other={...offer,id:"B"};
  const r=hydrateResults({...reply,cards:[card,{...card,offer:{id:"B"}}],total:2},[other,offer],pass);
  assert.equal(r.cards[0].offer,offer);assert.equal(r.cards[1].offer,other);
});
check("missing stale and unavailable cards never become a valid empty result",()=>{
  for(const rows of [[],[{...offer,status:"inactive"}],[{...offer,status:"rented"}],[{...offer,listingType:"wanted"}]])
    assert.throws(()=>hydrateResults(reply,rows,pass));
});
check("current viewer eligibility is evaluated again",()=>{
  assert.throws(()=>hydrateResults(reply,[offer],(o,id)=>({status:id==="owner"?"blocked":"matches_stated_filters"}),"owner"),/changed/);
});
check("incomplete duplicate and malformed previews are rejected",()=>{
  for(const v of [null,{...reply,total:2},{...reply,cards:[]},{...reply,total:2,cards:[card,card]},{...reply,cards:[{...card,reasons:null}]}])
    assert.throws(()=>hydrateResults(v,[offer],pass));
});
check("top twelve validated without truncating total",()=>{
  const rows=Array.from({length:12},(_,i)=>({...offer,id:String(i)}));
  const result=hydrateResults({ready:true,total:137,cards:rows.map(offer=>({...card,offer}))},rows,pass);
  assert.equal(result.total,137);assert.equal(result.cards.length,12);
});
const A={z:1,x:1,y:0},B={z:1,x:0,y:0},point={lng:51.86,lat:32.01};
const tile=canonical=>({state:"loaded",tileID:{canonical}});
function simulate(fn) {
  const events={},seen=[];
  let view=[A,B];
  const map={on:(k,f)=>events[k]=f,off:k=>delete events[k],isMoving:()=>false,areTilesLoaded:()=>true,
    coveringTiles:()=>view.map(canonical=>({canonical}))};
  const guard=observeRaster(map,s=>seen.push(s));
  try{fn({events,seen,guard,move:()=>{view=[B];events.moveend();events.idle();}});}
  finally{guard.stop();assert.deepEqual(Object.keys(events),[]);assert.ok(!guard.accepts(point));}
}
check("raster tile and map coordinate agree",()=>{
  assert.ok(coversPoint(A,point));assert.ok(!coversPoint(B,point));
});
check("idle and all tiles failed block point selection",()=>simulate(({events,guard,seen})=>{
  events.error({tile:tile(A)});events.idle();assert.deepEqual(seen,["error"]);assert.ok(!guard.accepts(point));
}));
check("one missing tile does not disable a loaded neighbour",()=>simulate(({events,guard,seen})=>{
  events.sourcedata({sourceId:"osm",tile:tile(A)});events.error({tile:tile(B)});
  assert.deepEqual(seen,["ready"]);assert.ok(guard.accepts(point));assert.ok(!guard.accepts({lng:-1,lat:30}));
}));
check("successful tiles outside current bounds do not mask outage",()=>simulate(({events,guard,seen,move})=>{
  events.sourcedata({sourceId:"osm",tile:tile(A)});move();assert.deepEqual(seen,["ready","error"]);assert.ok(!guard.accepts(point));
}));
check("ignore non-raster data and recover on actual raster success",()=>simulate(({events,guard,seen})=>{
  events.sourcedata({sourceId:"other",tile:tile(A)});events.idle();
  events.sourcedata({sourceId:"osm",tile:tile(A)});assert.deepEqual(seen,["error","ready"]);assert.ok(guard.accepts(point));
}));
const slot={serverTime:"2026-12-27T18:00:00Z",placement:{expiresAt:"2026-12-30T18:00:00Z"},refreshAfterMs:5000};
check("72 hours use server time even with skewed browser clock",()=>{
  const now=Date.now;
  try { for(const h of [-96,0,96]) { Date.now=()=>Date.parse(slot.serverTime)+h*3600000;
    assert.equal(placementWindow(slot,124).remaining,72*3600000-124); } }
  finally {Date.now=now;}
});
check("expired unavailable or undated promotions remain hidden",()=>{
  for(const result of [{},{...slot,serverTime:null},{...slot,serverTime:slot.placement.expiresAt}])
    assert.equal(placementWindow(result).remaining,0);
});
check("timer respects rotation and expiry boundaries",()=>{
  assert.equal(placementWindow(slot).delay,5000);
  assert.equal(placementWindow(slot,72*3600000-2000).delay,2000);
  assert.equal(placementWindow({...slot,refreshAfterMs:90000}).delay,60000);
});
