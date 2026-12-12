import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = p => readFileSync(new URL('../'+p, import.meta.url), 'utf8');
const jsx=read('src/pages/ParkingDetails.jsx');
const css=read('src/pages/ParkingDetailsPolishDS19.css');
const start=jsx.indexOf('{!authLoading && isOwner ? (');
const end=jsx.indexOf('<div className="parking-contact-card__header">',start);
const own=jsx.slice(start,end);
test('DS19 is imported after DS18 and retains both responsive price placements',()=>{
 assert.ok(jsx.indexOf('import "./ParkingDetailsPolishDS19.css";')>jsx.indexOf('import "./ParkingDetailsDecisionDS18.css";'));
 assert.equal((jsx.match(/\{ds12PriceCard\}/g)||[]).length,2);
 assert.match(css,/--ds18-dark:\s*#193830/);
 assert.match(css,/\.parking-details-page \.parking-details-hero__content \.fj-vr-badges \.fj-vr-badges__hint/);
});
test('confirmed owner sees a compact summary without a contact action, including inactive and rented cases',()=>{
 assert.ok(start>=0 && end>start);
 assert.match(own,/isRented \|\| isInactive/);
 assert.match(own,/phoneVisible\s*\?/);
 assert.doesNotMatch(own,/onClick=|<Link|contactPhone|handlePhoneToggle/);
 assert.match(jsx,/\{!authLoading && isOwner && \([\s\S]*?onClick=\{handleEdit\}[\s\S]*?handleDelete/);
});
test('visitor contact retains status, phone consent and agent admission guards',()=>{
 const visitor=jsx.slice(end,jsx.indexOf('{!authLoading && isOwner && (',end));
 assert.match(visitor,/isRented \|\| isInactive/);
 assert.match(visitor,/\) : phoneVisible \? \(/);
 assert.match(visitor,/phoneVisible && user && showPhone && contactPhone/);
 assert.match(visitor,/!authLoading &&\s*!isOwner &&\s*!isRented &&\s*!isInactive/);
 assert.match(visitor,/needsWorkPreview && collaborationAction/);
 assert.match(visitor,/needsWorkPreview && !currentPreview\?\.allowed/);
 assert.match(visitor,/TrustSafetyActions/);
});
