// Deterministic shallow driver for a single page, not a browser or a backend.
// Execute the actual page handlers and effects. Each mount owns its hook slots.
let active;
const noop = () => {};
const snapshot = x => JSON.parse(JSON.stringify(x));
export function useState(initial) {
  const ui = active, i = ui.cursor++;
  if(!ui.slots[i]) ui.slots[i] = {value:typeof initial === 'function' ? initial() : initial};
  // A final-step fixture is only used to inspect the preview in isolation.
  // Normal wizard tests advance through the real controls and validation.
  if(ui.finalDraft && !ui.seeded && initial?.parkingOffer && initial?.villaOffer){
    ui.slots[i].value={...initial,...ui.finalDraft};
    ui.seeded=true;
    ui.stepSlot=i+1;
  }
  if(i===ui.stepSlot){
    if(initial!==1) throw Error('Expected the initial wizard step');
    ui.slots[i].value=3;
  }
  const slot = ui.slots[i];
  return [slot.value, change => {
    const next = typeof change === 'function' ? change(slot.value) : change;
    if(!Object.is(next,slot.value)) { slot.value=next; ui.dirty=true; }
  }];
}
export const useRef = initial => useState(()=>({current:initial}))[0];
export const useMemo = f => f();
export const useCallback = f => f;
export function useEffect(effect,deps) {
  const ui=active, i=ui.cursor++, old=ui.slots[i];
  if(deps && old?.deps?.length===deps.length && deps.every((d,k)=>Object.is(d,old.deps[k]))) return;
  ui.effects.push(()=>{
    old?.cleanup?.();
    ui.slots[i]={deps,cleanup:effect()};
  });
}
export const useLayoutEffect=useEffect;
export const testWindow = {scrollTo:noop, requestAnimationFrame:noop,
  setTimeout(run,delay) {
    const timer={run,delay,cancelled:false};
    active.timers.push(timer);
    return timer;
  },
  clearTimeout(timer) { if(timer) timer.cancelled=true; },
  setInterval:noop, clearInterval:noop, addEventListener:noop, removeEventListener:noop};
export const testDocument = {body:{classList:{add:noop,remove:noop}}};
export const Link='a';
export const useNavigate = () => active.navigate;
export const useParams = () => ({id:active.space.id,parkingId:active.space.id});
export const useSearchParams = () => [active.params, noop];
export const getCurrentSessionUser = () => active.user;
export const subscribeToAuth = cb => { cb(active.user); return noop; };
export const getAuthToken = () => active.user ? 'fixture' : null;
export const getFavoriteStatus=async()=>false;
export const getSpaceForEdit=async()=>active.space;
export const getSpace=getSpaceForEdit;
export const getMySpaces=async()=>[active.space];
export const createSpace=async body=>{active.creates.push(snapshot(body));};
export const updateSpace=async (id,body)=>{active.updates.push({id,body:snapshot(body)});};
export const showInSiteAlert = message=>active.alerts.push(message);
export const getContactPreview = async () => {
  if(!active.preview) throw Object.assign(new Error('Unavailable'),{status:403});
  return active.preview;
};
export const getChat=async()=>({id:'c1',parkingId:active.space.id, requesterId:active.user.id});
export const getMessages=async()=>[];
export const markChatRead=async()=>{};
export const getChatLegalStatus=async()=>active.status;
export const subscribeChat=()=>noop;
export const sendMessage=async (id,text)=>{active.sent.push({id,text});return {id:'m1',text};};

export function driver(Page,{space={id:'s1'},user={id:'u1',uid:'u1'},query='',status={},preview,finalDraft}={}) {
  const props={parkings:[space],parking:space};
  const ui={space,user,params:new URLSearchParams(query),status,preview,
    finalDraft,timers:[],slots:[],effects:[],creates:[],updates:[],alerts:[],sent:[],routes:[],
    navigate:path=>ui.routes.push(path),dirty:true};
  ui.flush=async()=>{
    for(let i=0;i<16;i++){
      active=ui;
      ui.cursor=0;
      ui.dirty=false;
      ui.tree=Page(props);
      for(const effect of ui.effects.splice(0)) effect();
      await new Promise(resolve=>setImmediate(resolve));
      if(!ui.dirty)return;
    }
    throw Error('Page did not settle');
  };
  ui.act=async fn=>{active=ui;await fn();await ui.flush();};
  ui.unmount=()=>{ for(const hook of ui.slots) hook?.cleanup?.(); };
  return ui;
}
