/* ======================= ROOT ======================= */
function render(){ renderList(); renderMain(); }
if(!window.__TEST__){ load(); handleRentRollRequest(); render(); initLtbMeta(); storeStartupMessage(); window.addEventListener('storage', onStorageEvent); }
