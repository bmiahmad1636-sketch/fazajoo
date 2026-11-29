import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
const header=read('src/components/Header.jsx');
test('account, message and notification links expose router-managed current page without changing destinations',()=>{
 assert.match(header,/<NavLink\s+to="\/account"\s+className="fazajoo-header__user"/);
 assert.match(read('src/components/MessageBadge.jsx'),/<NavLink\s+to=\{destination\}\s+className="message-badge"/);
 assert.match(read('src/components/NotificationBell.jsx'),/<NavLink\s+to="\/notifications"/);
});
test('active markers are scoped to public account tools and do not overwrite mobile notification label',()=>{
 const css=read('src/components/Header.css').split('/* AC02')[1].split('/* CMS02')[0];
 assert.match(css,/\.fazajoo-header \.fazajoo-header__account :is\(\.message-badge,\.fazajoo-header__user,\.fazajoo-header__smart-bell\)\[aria-current="page"\]::before/);
 assert.match(css,/@media\(max-width:1150px\)/);assert.doesNotMatch(css,/::after|height:44px|position:sticky/);
});
for(const [file,cls] of [['Account','fz-account'],['Notifications','fz-notice-center']])test(`${file} has route-local green shell and bounded responsive workspace`,()=>{
 const css=read(`src/pages/${file}.css`).split('/* AC02')[1];
 assert.ok(css.includes(`.${cls} {`));assert.ok(css.includes(`.${cls} .${cls}__heading`));
 assert.match(css,/width:min\(calc\(100% - 48px\),1240px\)/);
 assert.doesNotMatch(css,/(?:^|\n)\s*(?:body|html|:root|#root)\b/);
 assert.match(css,/width:calc\(100% - 20px\)/);
});
