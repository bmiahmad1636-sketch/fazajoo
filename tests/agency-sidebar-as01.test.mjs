import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const jsx=read('src/pages/AgencyWorkspaceAG01.jsx'),css=read('src/pages/AgencyWorkspaceAG01.css');
test('RTL sidebar chevron uses explicit leftward geometry, not mirrored text',()=>{assert.match(jsx,/className="ag01-side-chevron" aria-hidden="true"/);assert.match(jsx,/M10 3\.5 5\.5 8 10 12\.5/);assert.doesNotMatch(jsx,/<span aria-hidden="true">‹<\/span>/);});
test('navigation targets and active semantics remain',()=>{for(const url of ['/agency','/agency/applicants','/agency/inbox','/my-parkings'])assert.ok(jsx.includes('"'+url+'"'));assert.match(jsx,/aria-current=\{active===key/);assert.match(jsx,/stats\.map/);assert.match(jsx,/agencyNumber\(value\)/);});
test('sidebar styles keep small screen indicators hidden and desktop changes scoped',()=>{assert.match(css,/@media\(max-width:950px\)\{\.ag01 \.ag01-sidebar \.ag01-side-chevron\{display:none\}\}/);assert.match(css,/@media\(min-width:951px\)/);const tail=css.split('/* AS01:')[1];for(const s of tail.matchAll(/(?:^|[{}])\s*(\.ag01[^{}]+)\{/gm))assert.match(s[1],/\.ag01-(?:sidebar|side-head|stats)/);});
