/* ======================= ROOT ======================= */
function render(){ renderNav(); renderMain(); syncRoute(); }
function toggleNewMenu(force){
  const m=document.getElementById('new-menu'), b=document.getElementById('new-btn'); if(!m||!b) return;
  const open=force!==undefined?force:m.hidden; m.hidden=!open; b.setAttribute('aria-expanded',String(open));
  if(open){ const f=m.querySelector('button'); if(f) f.focus(); }
}
function closeNewMenu(){ toggleNewMenu(false); }
function onGlobalKey(e){
  const m=document.getElementById('new-menu'); if(!m||m.hidden) return;
  if(e.key==='Escape'){ closeNewMenu(); const b=document.getElementById('new-btn'); if(b) b.focus(); return; }
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
    const items=[...m.querySelectorAll('button')]; const i=items.indexOf(document.activeElement);
    const n=items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length]; if(n){ n.focus(); e.preventDefault(); }
  }
}
function onGlobalClick(e){ const w=document.querySelector('.newwrap'); if(w&&!w.contains(e.target)) closeNewMenu(); }
if(!window.__TEST__){
  load(); const retained=runRetention(); // ADR-005 5h, before anything is shown; skipped if saved data was unreadable
  queueAuditSeal(); // ADR-006 6a: entries not yet in the chain (incl. B10 entries written before it existed) are sealed once
  applyRoute(location.hash); handleRentRollRequest(); render(); initLtbMeta(); storeStartupMessage();
  if(retained&&retained.receipts.length) setTimeout(()=>toast('Retention: '+retentionSummary(retained)),storeStartup?2400:0);
  window.addEventListener('storage', onStorageEvent);
  window.addEventListener('popstate', onRouteEvent); window.addEventListener('hashchange', onRouteEvent);
  installActions(); // #21: data-onclick / data-onchange / … handlers (js/actions.js)
  document.addEventListener('keydown', onGlobalKey); document.addEventListener('click', onGlobalClick);
}
