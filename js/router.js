/* ======================= ROUTER ======================= */
// Every screen has a hash address so Back, Forward, refresh and bookmarks work. Pure parts tested in tests/router.test.js.
//
//   button sets ui.view/id/step… ─▶ render() ─▶ syncRoute(): formatRoute(routeFromUi(ui)) ─▶ history.pushState
//   Back / Forward / typed URL   ─▶ popstate / hashchange ─▶ parseRoute ─▶ uiFromRoute ─▶ ui ─▶ render()
//
// Existing buttons keep setting ui and calling render(); only the address bar follows along.
const ROUTE_TABS=['edit','saved','backup'];
const ROUTE_ID=/^[A-Za-z0-9_-]{1,64}$/, ROUTE_FORM=/^[a-z0-9-]{2,16}$/;

function parseRoute(hash){
  const h=String(hash||'').replace(/^#/,'');
  if(/(^|&)rr=/.test(h)) return {name:'home', external:true};
  const p=h.replace(/^\/+|\/+$/g,'').split('/').filter(Boolean);
  const bad={name:'home', unknown:true};
  if(!p.length||(p.length===1&&p[0]==='home')) return {name:'home'};
  const [a,b,c,d]=p;
  if(a==='rentals'){ if(p.length===1) return {name:'rentals'}; if(p.length===2&&ROUTE_ID.test(b)) return {name:'unit', id:b}; return bad; }
  if(a==='applicants'){
    if(p.length===1) return {name:'applicants'};
    if(!ROUTE_ID.test(b)) return bad;
    if(p.length===2) return {name:'screening', id:b};
    if(p.length===3&&c==='report') return {name:'report', id:b};
    if(p.length===3&&c==='lease') return {name:'lease', id:b};
    if(p.length===4&&c==='step'&&/^[1-4]$/.test(d)) return {name:'screening', id:b, step:+d};
    return bad;
  }
  if(a==='notices'){ if(p.length===1) return {name:'notices'}; if(p.length===2&&ROUTE_FORM.test(b)) return {name:'notices', form:b}; return bad; }
  if(a==='settings'){ if(p.length===1) return {name:'settings', tab:'edit'}; if(p.length===2&&ROUTE_TABS.includes(b)) return {name:'settings', tab:b}; return bad; }
  return bad;
}
function formatRoute(r){
  switch(r&&r.name){
    case 'rentals': return '#/rentals';
    case 'unit': return '#/rentals/'+r.id;
    case 'applicants': return '#/applicants';
    case 'screening': return '#/applicants/'+r.id+(r.step?'/step/'+r.step:'');
    case 'report': return '#/applicants/'+r.id+'/report';
    case 'lease': return '#/applicants/'+r.id+'/lease';
    case 'notices': return '#/notices'+(r.form?'/'+r.form:'');
    case 'settings': return '#/settings/'+(r.tab||'edit');
    default: return '#/home';
  }
}
function routeFromUi(u){
  switch(u.view){
    case 'edit': return u.id?(u.step?{name:'screening', id:u.id, step:u.step}:{name:'screening', id:u.id}):{name:'home'};
    case 'report': return u.id?{name:'report', id:u.id}:{name:'home'};
    case 'agreement': return u.id?{name:'lease', id:u.id}:{name:'home'};
    case 'notices': return u.noticeForm?{name:'notices', form:u.noticeForm}:{name:'notices'};
    case 'settings': return {name:'settings', tab:ROUTE_TABS.includes(u.ownerTab)?u.ownerTab:'edit'};
    case 'rentals': return u.unitId?{name:'unit', id:u.unitId}:{name:'rentals'};
    case 'applicants': return {name:'applicants'};
    default: return {name:'home'};
  }
}
// has: {screening(id), unit(id), notice(form)} → booleans
function uiFromRoute(r, has){
  switch(r.name){
    case 'screening': return has.screening(r.id)?{view:'edit', id:r.id, step:r.step}:{view:'home', missing:'screening'};
    case 'report': return has.screening(r.id)?{view:'report', id:r.id}:{view:'home', missing:'screening'};
    case 'lease': return has.screening(r.id)?{view:'agreement', id:r.id}:{view:'home', missing:'screening'};
    case 'notices': return {view:'notices', noticeForm:r.form&&has.notice(r.form)?r.form:null};
    case 'settings': return {view:'settings', ownerTab:r.tab};
    case 'unit': return has.unit(r.id)?{view:'rentals', unitId:r.id}:{view:'rentals', unitId:null, missing:'rental'};
    case 'rentals': return {view:'rentals', unitId:null};
    case 'applicants': return {view:'applicants'};
    default: return {view:'home'};
  }
}
function navSection(u){
  if(['edit','report','agreement','applicants'].includes(u.view)) return 'applicants';
  if(['notices','rentals','settings'].includes(u.view)) return u.view;
  return 'home';
}
const NAV_LABEL={home:'Home', rentals:'Rentals', applicants:'Applicants', notices:'Notices', settings:'Settings'};
function pageTitle(u, applicantName){
  const sec=navSection(u);
  if(['edit','report','agreement'].includes(u.view)) return (applicantName||'Screening')+' · Applicants · LEASE';
  return NAV_LABEL[sec]+' · LEASE';
}

/* ---------- browser side ---------- */
let routeApplying=false, lastRouteHash='';
function routeHas(){
  return { screening:id=>data.screenings.some(s=>s.id===id), unit:id=>(data.units||[]).some(u=>u.id===id),
    notice:f=>typeof NOTICE_META!=='undefined'&&!!NOTICE_META[f] };
}
function applyRoute(hash){
  const r=parseRoute(hash);
  const patch=uiFromRoute(r, routeHas());
  const missing=patch.missing; delete patch.missing;
  if(patch.view!=='notices'||patch.noticeForm!==ui.noticeForm){ ui.noticeData=null; ui.noticeTenancyId=null; }
  ui.unitForm=null;
  Object.assign(ui, patch);
  if(missing) toast(missing==='rental'?'That rental no longer exists.':'That screening no longer exists.');
  else if(r.unknown) toast('That page doesn\'t exist. Showing Home.');
}
function onRouteEvent(){
  if(location.hash===lastRouteHash) return;
  routeApplying=true;
  try{ applyRoute(location.hash); render(); } finally { routeApplying=false; }
  window.scrollTo(0,0); focusMainHeading();
}
function syncRoute(){
  const s=ui.view==='edit'?cur():(ui.view==='report'||ui.view==='agreement')?cur():null;
  document.title=pageTitle(ui, s&&s.applicant&&s.applicant.name);
  const h=formatRoute(routeFromUi(ui));
  if(routeApplying){ lastRouteHash=h; if(location.hash!==h) history.replaceState(null,'',h); return; }
  if(location.hash===h){ lastRouteHash=h; return; }
  const first=!lastRouteHash;
  lastRouteHash=h;
  if(first) history.replaceState(null,'',h); else history.pushState(null,'',h);
}
function focusMainHeading(){
  const m=document.getElementById('main'); if(!m||!m.querySelector) return;
  const h=m.querySelector('h1,h2,h3'); if(h){ h.setAttribute('tabindex','-1'); h.focus({preventScroll:true}); }
}
function go(view, extra){ Object.assign(ui, {view, unitForm:null}, extra||{}); render(); window.scrollTo(0,0); focusMainHeading(); }

if (typeof module !== 'undefined' && module.exports) module.exports = { parseRoute, formatRoute, routeFromUi, uiFromRoute, navSection, pageTitle };
