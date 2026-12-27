import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const read = p => readFileSync(new URL("../"+p,import.meta.url),"utf8").replace(/^\uFEFF/,"").replace(/\r\n/g,"\n");
const jsx=read("src/pages/MyParkings.jsx");
const css=read("src/pages/MyParkingsLoadingMP07.css");
const hash = s => createHash("sha256").update(s).digest("hex");
test("MP07 keeps the actual hero rather than replacing the page with a loading h1",()=>{
 assert.doesNotMatch(jsx,/if\s*\(loading\)\s*\{/);
 assert.doesNotMatch(jsx,/<h1>\s*در حال دریافت آگهی‌ها\s*<\/h1>/);
 assert.match(jsx,/if \(!user && !loading\)/);
 assert.match(jsx,/<h1>\s*آگهی‌های من\s*<\/h1>/);
});
test("MP07 exposes busy and status without fake data or a fake empty state",()=>{
 assert.match(jsx,/role="status">در حال دریافت آگهی‌ها/);
 assert.match(jsx,/aria-busy=\{loading\}/);
 assert.equal((jsx.match(/disabled=\{loading\}/g)||[]).length,5);
 assert.equal((jsx.match(/loading \? <span className="mp07-count-placeholder"/g)||[]).length,4);
 assert.match(jsx,/\{loading \? \([\s\S]*?mp07-loading-grid" aria-hidden="true"[\s\S]*?\) : parkings.length ===/);
});
test("MP07 preserves real data loading, filtering and status changes byte-for-byte",()=>{
 const start=jsx.indexOf("  useEffect(() => {");
 const end=jsx.indexOf("  if (!user && !loading)",start);
 assert.equal(hash(jsx.slice(start,end)), "51af6543dfcf5b6d347a4754e6e575f9702805618d3ef87c3bd02ab9df9cb08b");
});
test("MP07 preserves the E2E03 card layout including request area and budget",()=>{
 const start=jsx.indexOf("          ) : filteredParkings.length");
 const cards=jsx.slice(start);
 assert.match(cards,/parking.managementLocked/);
 const unlocked=cards.replace(/\{parking\.managementLocked\?<p role="status">[^<]+<\/p>:\n +<div className="my-parking-card__management-panel">/,'<div className="my-parking-card__management-panel">').replace('</div>}\n                          </details>','</div>\n                          </details>');
 assert.equal(hash(unlocked), "64947de77a24ef57164cb21ea1cfbd8f3d294c06c7339d1d188eacc64884a1f3");
});
test("MP07 reuses approved responsive card sizes and respects reduced motion",()=>{
 assert.match(jsx,/import "\.\/MyParkingsDemandArtED14\.css";\s*import "\.\/MyParkingsLoadingMP07\.css";/);
 assert.match(css,/@media\(max-width:1330px\)/);
 assert.match(css,/@media\(max-width:840px\)/);
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)[\s\S]*animation:none/);
 assert.doesNotMatch(css,/position:fixed|@import|url\(https?:|\.favorites-page/);
});
