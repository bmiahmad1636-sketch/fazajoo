// Load the real JSX with the project's Vite. Replace only the page's environment
// (hooks, router, network and dialogs). Nested UI controls stay as React elements.
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';
import assert from 'node:assert/strict';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cache = new Map();
async function load(page) {
  const name = page === 'ParkingCard' ? 'components/' + page : 'pages/' + page;
  const entry = '/src/' + name + '.jsx';
  const adapter = '/tests/support/fix02-adapter.mjs';
  const isPage = id => id?.replaceAll('\\','/').endsWith(entry);
  const loaded = await runnerImport('virtual:fix02', {
    root, logLevel:'error', envFile:false, publicDir:false,
    plugins:[{
      name:'fix02-test-page', enforce:'pre',
      resolveId(id) {
        if(id === 'virtual:fix02') return '\0fix02';
        if(id.endsWith('.css')) return '\0fix02-css';
      },
      load(id) {
        if(id === '\0fix02-css') return 'export default null;';
        if(id === '\0fix02') return 'import Page from "' + entry + '"; import { driver } from "' +
          adapter + '"; export default opts => driver(Page,opts);';
      },
      transform(code,id) {
        if(isPage(id)) return 'import { testWindow as window, testDocument as document } from "' +
          adapter + '";\n' + code.replace(
            /from\s+["'](?:react|react-router-dom|\.\.\/(?:utils\/inSiteDialog|services\/[^"']+))["']/g,
            'from "' + adapter + '"');
      }
    }]
  });
  return loaded.module.default;
}

export function all(node, selector) {
  const match = typeof selector === 'function' ? selector :
    el => el.props.className?.split(/\s+/).includes(selector);
  const results = [];
  function visit(el) {
    if(Array.isArray(el)) return el.forEach(visit);
    if(!el?.props) return;
    if(match(el)) results.push(el);
    visit(el.props.children);
  }
  visit(node);
  return results;
}
export function one(node,selector) {
  const found = all(node,selector);
  assert.equal(found.length,1,'Expected one element for ' + selector);
  return found[0];
}
export function text(el) {
  if(Array.isArray(el)) return el.map(text).join('');
  if(el?.props) return text(el.props.children);
  return ['number','string'].includes(typeof el) ? String(el) : '';
}

export async function mount(page,opts={}) {
  if(!cache.has(page)) cache.set(page,load(page));
  const start = await cache.get(page);
  const ui = start(opts);
  await ui.flush();
  ui.one = selector => one(ui.tree,selector);
  ui.all = selector => all(ui.tree,selector);
  ui.change = (name,value,cityId) => ui.act(() =>
    ui.one(el=>el.props.id===name).props.onChange({target:{name,value,cityId}}));
  ui.submit = () => ui.act(() =>
    ui.one(el=>el.type==='form').props.onSubmit({preventDefault(){}}));
  return ui;
}

export const component = name => el => el.type?.name === name;
export const setCity = (ui,value,cityId) => ui.act(() =>
  ui.one(component('IranCityAutocomplete')).props.onChange({target:{name:'city',value,cityId}}));
export const click = (ui,selector) => ui.act(() => ui.one(selector).props.onClick({stopPropagation(){}}));
export const chooseWanted = ui => ui.act(()=>ui.all('al01-mode')[1].props.onClick());
export const chatLinks = ui => ui.all(el=>el.props.to?.startsWith('/chat/')).map(el=>el.props.to);

export async function fillParkingRequest(ui) {
  await ui.change('title','درخواست پارکینگ مسقف در شهرضا');
  await setCity(ui,'شهرضا',1100009001422);
  await ui.act(()=>ui.one(component('ParkingRequestUsageFields')).props.onChange({usage:'car',otherUsage:''}));
  const details=ui.one(component('ParkingRequestDetailsFields')).props;
  await ui.act(()=>details.onChange({...details.value,minArea:'16',maxArea:'24',cover:'covered'}));
  const rental=ui.one(component('ParkingRentalFields')).props;
  await ui.act(()=>rental.onChange({...rental.value,rentalTerm:'short',shortRateUnit:'day',maxBudgetRial:'10000000'}));
}
