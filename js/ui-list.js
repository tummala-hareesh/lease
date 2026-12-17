/* ======================= UI: LIST ======================= */
function chip(status){ return `<span class="chip c-${status}">${STATUS_LABEL[status]||status}</span>`; }
function evidenceChip(e){ return `<span class="chip ${evidenceClass(e)}" title="${esc(evidenceText(e))}">${esc(evidenceText(e,true))}</span>`; }
function ownerActiveForm(o, extraButtons){
  const ownerSet=!!(o.name||o.address);
  return `<div class="field"><label>Full legal name</label><input id="own-name" type="text" value="${esc(o.name||'')}" data-oninput="setOwner('name',this.value)" placeholder="e.g. Jane Smith"></div>
    <div class="field"><label>Address</label><input id="own-addr" type="text" value="${esc(o.address||'')}" data-oninput="setOwner('address',this.value)" placeholder="123 Main St, Toronto ON M1A 1A1"></div>
    <div class="field"><label>Phone</label><input id="own-phone" type="tel" value="${esc(o.phone||'')}" data-oninput="setOwner('phone',this.value)"></div>
    <div class="field"><label>Email</label><input id="own-email" type="email" value="${esc(o.email||'')}" data-oninput="setOwner('email',this.value)"></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px">${extraButtons}</div>`;
}
function ownerProfileEditForm(p){
  return `<div class="field"><label>Full legal name</label><input data-f="name" type="text" value="${esc(p.name||'')}" placeholder="e.g. Jane Smith"></div>
    <div class="field"><label>Address</label><input data-f="address" type="text" value="${esc(p.address||'')}" placeholder="123 Main St, Toronto ON M1A 1A1"></div>
    <div class="field"><label>Phone</label><input data-f="phone" type="tel" value="${esc(p.phone||'')}"></div>
    <div class="field"><label>Email</label><input data-f="email" type="email" value="${esc(p.email||'')}"></div>`;
}
function settingsPageHtml(){
  const o=data.owner; const ownerSet=!!(o.name||o.address);
  const tab=ui.ownerTab||'edit';
  const activeId=data.owner._id||null;
  let ownerBody='';
  {
    const tabBtn=(t,lbl)=>`<button class="small ${(tab==='saved'?'saved':'edit')===t?'primary':''}" style="border-radius:12px" data-onclick="ui.ownerTab='${t}';renderList()">${lbl}</button>`;
    ownerBody=`<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px">
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${tabBtn('edit','Active')}&nbsp;${tabBtn('saved','Saved ('+data.ownerProfiles.length+')')}</div>`;

    if(tab!=='saved'){
      const savedAt=o._savedAt?`<span style="color:var(--green);font-size:12px;font-weight:600">✓ Saved ${esc(fmtDT(o._savedAt))}</span>`:'';
      ownerBody+=ownerActiveForm(o,
        `<button id="owner-save-btn" class="small primary" data-onclick="saveOwnerProfile()" ${ownerSet?'':'disabled'}>Save to profiles</button>${savedAt}`
      );

    } else if(tab==='saved'){
      const profs=data.ownerProfiles;
      ownerBody+=`<button class="small primary" style="margin-bottom:10px;width:100%" data-onclick="addNewOwnerProfile()">+ New profile</button>`;
      if(!profs.length){
        ownerBody+=`<p class="hint">No saved profiles yet.</p>`;
      } else {
        ownerBody+=profs.map((p,i)=>{
          const isEditing=ui.editingProfileId===p.id;
          const isActive=activeId&&activeId===p.id;
          if(isEditing){
            return `<div id="profile-edit-${p.id}" style="border:2px solid var(--ink);border-radius:3px;padding:10px;margin-bottom:8px">
              <div class="sec-no" style="margin-bottom:6px">Editing profile</div>
              ${ownerProfileEditForm(p)}
              <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">
                <button class="small primary" data-onclick="commitProfileEdit('${p.id}')">Save</button>
                <button class="small" data-onclick="cancelProfileEdit('${p.id}')">Cancel</button>
                <button class="small danger" data-onclick="deleteOwnerProfile('${p.id}')">Delete</button>
              </div>
            </div>`;
          }
          return `<div style="border:1px solid ${isActive?'var(--ink)':'var(--line)'};border-left:4px solid ${isActive?'var(--ink)':'var(--line)'};border-radius:3px;padding:8px 10px;margin-bottom:6px">
            <div style="font-weight:600;font-size:14px">${esc(p.name||'(unnamed)')}${isActive?` <span class="chip" style="background:var(--ink);font-size:12px;padding:1px 6px">Active</span>`:''}</div>
            <div style="font-size:12px;color:var(--muted);margin:2px 0">${esc(p.address||'—')}</div>
            <div style="font-size:12px;color:var(--muted)">${[p.phone,p.email].filter(Boolean).map(esc).join(' · ')||''}</div>
            <div style="font-size:12px;color:var(--muted);margin-top:2px">${p.savedAt?'Saved '+fmtDate(p.savedAt):''}</div>
            <div style="display:flex;gap:6px;margin-top:7px">
              <button class="small primary" data-onclick="loadOwnerProfile('${p.id}')">Set active</button>
              <button class="small" data-onclick="ui.editingProfileId='${p.id}';renderList()">Edit</button>
              <button class="small danger" data-onclick="deleteOwnerProfile('${p.id}')">Delete</button>
            </div></div>`;
        }).join('');
      }

    }
    ownerBody+=`</div>`;
  }
  return `<h1 class="page-h">Settings</h1>
  ${yourDataPanelHtml()}
  <div class="panel"><h2 class="panel-h">Owner profile</h2><div style="font-weight:600;margin:2px 0 0">${ownerSet?esc(o.name||'(name not set)'):'Not set: add your details'}</div>${ownerSet&&o.address?`<div class="hint" style="margin:0">${esc(o.address)}</div>`:''}${ownerBody}</div>
  ${agentPanelHtml()}
  ${selfHostPanelHtml()}
  <p class="hint" style="margin:8px 0 0">LEASE is free and has no ads. If it saved you a paid check, you can <a href="https://www.buymeacoffee.com/haritum1989" target="_blank" rel="noopener">chip in ↗</a>.</p>`;
}
function yourDataPanelHtml(){
  const age=backupAgeDays(data.lastBackupAt||null);
  const stale=age===null||age>30;
  const stamp=age===null?'Never backed up':(age===0?'Backed up today':'Backed up '+age+' day'+(age===1?'':'s')+' ago');
  return `<section class="panel" id="your-data" aria-labelledby="your-data-h">
    <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:8px"><h2 class="panel-h" id="your-data-h">Your data</h2><span class="stamp"${stale?'':' style="border-color:var(--green);color:var(--green)"'}>${esc(stamp)}</span></div>
    ${backupTabHtml()}
    ${retentionPanelHtml()}
    ${auditPanelHtml()}
    <div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
      <label class="consent" style="margin-top:4px"><input type="checkbox" ${pulseOn()?'checked':''} data-onchange="setPulse(this.checked)"> Send anonymous usage counts</label>
      <p class="hint" style="margin:4px 0 0">Only "a report, lease or notice was downloaded" and your answer to one optional question, counted per month. Never applicant or personal data.</p>
    </div></section>`;
}
const NAV_ITEMS=[['home','#/home','Home'],['rentals','#/rentals','Rentals'],['applicants','#/applicants','Applicants'],['notices','#/notices','Notices'],['settings','#/settings/edit','Settings']];
function renderNav(){
  const sec=navSection(ui);
  const count={rentals:(data.units||[]).length, applicants:data.screenings.filter(s=>!s.leaseOnly).length};
  const link=(k,href,label,cls)=>`<a class="${cls}" href="${href}"${sec===k?' aria-current="page"':''}>${label}${cls==='nav-i'&&count[k]?`<span class="nav-n">${count[k]}</span>`:''}</a>`;
  const side=document.getElementById('list'); if(side) side.innerHTML=`<nav class="sidenav" aria-label="Main">${NAV_ITEMS.map(([k,h,l])=>link(k,h,l,'nav-i')).join('')}</nav>`;
  const tabs=document.getElementById('tabs'); if(tabs) tabs.innerHTML=NAV_ITEMS.map(([k,h,l])=>link(k,h,k==='settings'?'More':l,'')).join('');
}
// Settings sub-tabs and owner edits call renderList(); keep that working now that settings lives in the main pane.
function renderList(){ renderNav(); if(ui.view==='settings'){ renderMain(); syncRoute(); } }
function applicantsPageHtml(){
  const ss=data.screenings.filter(s=>!s.leaseOnly);
  const list=ss.length?`<div class="rowlist">${ss.map(s=>{ const e=evaluate(s);
    return `<a class="r" href="#/applicants/${esc(s.id)}" style="color:inherit;text-decoration:none"><div><div class="t">${esc(s.applicant.name||'Unnamed applicant')}</div><div class="m">${esc(s.rental.property||'No rental address yet')}</div></div><div>${evidenceChip(e)}</div></a>`; }).join('')}</div>`
    :`<p class="hint">No applicants yet. Start a screening when someone applies, or try the sample to see how it works.</p>`;
  return `<h1 class="page-h">Applicants</h1>
    <div class="actions" style="margin-bottom:12px"><button class="primary" data-onclick="newScreening()">+ New screening</button><button data-onclick="sampleScreening()">Try a sample</button></div>${list}`;
}
function privacyLineHtml(){ return `<p class="privacy-line">${lineIcon('lock',18)}<span>Stored in this browser only. Files you upload are read on this device and never sent anywhere.</span></p>`; }
const HOME_BUCKETS=[['now','Needs you now','c-concern'],['month','This month','c-review'],['later','Coming up','c-unchecked']];
function homePageHtml(){
  const today=todayISO();
  if(!data.screenings.some(s=>!s.leaseOnly)&&!(data.units||[]).length){
    const ownerSet=!!(data.owner.name&&data.owner.address);
    return `<h1 class="page-h">Get started</h1>
      <p class="hint" style="margin:0 0 12px">LEASE keeps your rentals, applicants, leases and notices in this browser. No account, no fees.</p>
      <div class="rowlist">
        <div class="r"><div><div class="t">1 · Add your owner details${ownerSet?' ✓':''}</div><div class="m">Your legal name and address for service fill in leases and notices.</div></div><a class="button-link" href="#/settings/edit">${ownerSet?'Edit':'Add'} →</a></div>
        <div class="r"><div><div class="t">2 · Screen an applicant</div><div class="m">Upload their documents, lock your criteria, get a PDF evidence report.</div></div><button class="primary" data-onclick="newScreening()">Start</button></div>
        <div class="r"><div><div class="t">3 · Not sure yet?</div><div class="m">Walk through a sample applicant first. You can delete it after.</div></div><button data-onclick="sampleScreening()">Try a sample</button></div>
      </div>
      ${privacyLineHtml()}`;
  }
  const opts={toReview:needsReview, arrearsOf:t=>arrears(t,data.ledger||[],today)};
  const items=attentionItems(data,today,opts);
  const row=i=>`<div class="r"><div><div class="t">${esc(i.title)}</div><div class="m">${esc(i.detail)}</div></div>`+
    (i.action?`<a class="button-link" href="${esc(i.action.href)}"${i.action.external?' target="_blank" rel="noopener noreferrer"':''}>${esc(i.action.label)}${i.action.external?' ↗':' →'}</a>`:'')+`</div>`;
  let body=HOME_BUCKETS.map(([b,label,cls])=>{ const xs=items.filter(i=>i.bucket===b); if(!xs.length) return '';
    return `<div style="display:flex;align-items:center;gap:8px;margin:16px 0 4px"><span class="sec-no">${label}</span><span class="chip ${cls}">${xs.length}</span></div><div class="rowlist">${xs.map(row).join('')}</div>`; }).join('');
  if(!body){ const nx=nextDate(data,today,opts);
    body=`<div class="panel" style="margin-top:8px"><div class="t" style="font-weight:600">Nothing needs you right now.</div>${nx?`<p class="hint" style="margin:4px 0 0">Next: ${esc(nx.title)}. ${esc(nx.detail.split('.')[0])}.</p>`:''}</div>`; }
  return `<h1 class="page-h">Home</h1>${body}<p class="hint" style="margin-top:20px">Dates follow the Residential Tenancies Act as of Sept 21, 2026. Information, not legal advice.</p>`;
}
function setUnitExempt(id,v){ const u=(data.units||[]).find(x=>x.id===id); if(!u) return; u.rentControlExempt=v==='yes'?true:v==='no'?false:null; save(); render(); toast('Saved'); }
function setOwner(field,val){
  data.owner[field]=val; save();
  const ownerSet=!!(data.owner.name||data.owner.address);
  const btn=document.getElementById('owner-save-btn'); if(btn) btn.disabled=!ownerSet;
}
function saveOwnerProfile(){
  const o=data.owner; if(!o.name&&!o.address){ toast('Enter at least a name or address first'); return; }
  const now=nowISO(); data.owner._savedAt=now;
  if(o._id){
    const i=data.ownerProfiles.findIndex(p=>p.id===o._id);
    if(i>=0){ data.ownerProfiles[i]={...data.ownerProfiles[i],...o,id:o._id,savedAt:now}; }
    else { data.ownerProfiles.unshift({name:o.name,address:o.address,phone:o.phone,email:o.email,id:o._id,savedAt:now}); }
  } else {
    const id=uid(); data.owner._id=id;
    data.ownerProfiles.unshift({name:o.name,address:o.address,phone:o.phone,email:o.email,id,savedAt:now});
  }
  save(); ui.ownerTab='edit'; renderList(); toast('Owner profile saved');
}
function addNewOwnerProfile(){
  const id=uid(); const p={id,name:'',address:'',phone:'',email:'',savedAt:null};
  data.ownerProfiles.unshift(p); ui.editingProfileId=id; save(); renderList();
}

function cancelProfileEdit(id){
  const p=data.ownerProfiles.find(x=>x.id===id);
  if(p&&!p.savedAt) data.ownerProfiles=data.ownerProfiles.filter(x=>x.id!==id);
  ui.editingProfileId=null; save(); renderList();
}
function commitProfileEdit(id){
  const p=data.ownerProfiles.find(x=>x.id===id); if(!p) return;
  const container=document.getElementById('profile-edit-'+id); if(!container) return;
  container.querySelectorAll('input[data-f]').forEach(el=>{ p[el.dataset.f]=el.value; });
  if(!p.name&&!p.address){ toast('Enter at least a name or address'); return; }
  p.savedAt=nowISO(); save(); ui.editingProfileId=null;
  if(data.owner._id===id){ data.owner={...data.owner,name:p.name,address:p.address,phone:p.phone,email:p.email,_savedAt:p.savedAt}; save(); }
  renderList(); toast('✓ Profile saved — '+(p.name||''));
}
function loadOwnerProfile(id){
  const p=data.ownerProfiles.find(x=>x.id===id); if(!p) return;
  data.owner={name:p.name||'',address:p.address||'',phone:p.phone||'',email:p.email||'',_id:p.id};
  save(); ui.ownerTab='edit'; renderList(); toast('Active: '+p.name);
}
function useOwnerForScreening(id){
  const p=data.ownerProfiles.find(x=>x.id===id); if(!p) return;
  data.owner={name:p.name||'',address:p.address||'',phone:p.phone||'',email:p.email||'',_id:p.id};
  const s=cur(); if(s&&p.address&&!s.rental.property){ setPath(s,'rental.property',p.address); s.updatedAt=nowISO(); save(); }
  else save();
  render(); toast('Owner: '+p.name);
}
function deleteOwnerProfile(id){
  if(!confirm('Delete this owner profile?')) return;
  data.ownerProfiles=data.ownerProfiles.filter(p=>p.id!==id);
  if(data.owner._id===id){ data.owner={name:'',address:'',phone:'',email:''}; }
  ui.editingProfileId=null; save(); renderList(); toast('Profile deleted');
}
function backupTabHtml(){
  const pending=ui.pendingImport?`<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px">
      <div class="sec-no">Unlock backup</div>
      <p class="hint" style="margin:4px 0 8px">${esc(ui.pendingImport.name)} is encrypted. Enter the passphrase you chose when you made it.</p>
      <div class="field"><label for="bk-unlock">Passphrase</label><input id="bk-unlock" type="password" autocomplete="current-password"></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap"><button class="small primary" data-onclick="importEncryptedBackup()">Unlock and import</button><button class="small" data-onclick="ui.pendingImport=null;renderList()">Cancel</button></div>
    </div>`:'';
  const rescue=storeReadOnly?`<div class="note" style="margin-bottom:10px;border-left:4px solid var(--red)"><b>Your saved data could not be read.</b> Nothing was deleted. Export it as it is stored, then import a backup or contact support.<div style="margin-top:6px"><button class="small primary" data-onclick="exportStoredRaw()">Export saved data as stored</button></div></div>`:'';
  return rescue+`<p class="hint" style="margin-bottom:8px">Everything is saved only in this browser. A backup file is the only way to restore it on a new phone or computer, or after clearing your browser.</p>
      <div class="field"><label for="bk-pass">Passphrase (at least 8 characters)</label><input id="bk-pass" type="password" autocomplete="new-password"></div>
      <div class="field"><label for="bk-pass2">Type it again</label><input id="bk-pass2" type="password" autocomplete="new-password"></div>
      <p class="hint" style="margin:0 0 8px">If you forget the passphrase the backup cannot be opened. Nobody can recover it.</p>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="small primary" data-onclick="exportEncryptedBackup()">Export encrypted backup</button>
        <label class="file-btn">Import backup<input type="file" accept=".json,application/json" style="display:none" data-onchange="importBackup(this.files[0]);this.value=''"></label>
        <button class="small" style="border-color:var(--line);color:var(--muted)" data-onclick="exportBackup()">Export without encryption (readable file with applicant details)</button>
      </div>${pending}`;
}
/* ---------- retention (ADR-005 5h): runs on load and from Settings > Your data ---------- */
function retentionPanelHtml(){
  const sch=retentionSchedule(data,todayISO()), lines=scheduleLines(sch,fmtDate), kept=(data.retainedRecords||[]).length, rem=sch.reminders.length;
  return `<div id="retention" style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
      <h3 style="margin:0 0 4px">Applicant files</h3>
      <p class="hint" style="margin:0 0 6px">For applicants you did not select, ${RETENTION.reduceAfterDays} days after the decision you recorded LEASE deletes their personal details and keeps a minimal record (decision date, document types, which signals fired, policy version, whether you recorded a reason) for 1 year, then deletes it. Your selected tenant's file stays with the tenancy. Files with no decision are never deleted automatically.</p>
      ${lines.length?`<ul style="margin:4px 0 6px;padding-left:20px">${lines.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`:'<p style="margin:4px 0 6px">Nothing scheduled.</p>'}
      ${kept?`<p class="hint" style="margin:0 0 6px">${kept} minimal record${kept===1?'':'s'} kept.</p>`:''}
      ${rem?`<div class="note" style="margin:0 0 6px">${rem} applicant file${rem===1?' has':'s have'} no decision after ${RETENTION.reminderAfterDays} days. Record your decision and its date, or delete the file if you no longer need it.</div>`:''}
      <button class="small" data-onclick="runRetentionNow()">Run retention now</button></div>`;
}
function retentionBlocked(){ return storeReadOnly||!!(storeStartup&&['unreadable','upgrade_failed','upgrade_unsaved'].includes(storeStartup.kind)); }
// Never runs when saved data could not be read or saved (nothing is deleted on load errors).
function runRetention(now){
  if(retentionBlocked()) return null;
  const r=applyRetention(data, now||todayISO(), {signalsOf:riskSignalIds});
  if(!r.receipts.length) return r;
  const prev=data; data=r.data;
  if(!save()){ if(data===r.data) data=prev; return null; }
  if(typeof DOC_MEM!=='undefined'){ const keep=new Set(data.screenings.flatMap(s=>(s.docs||[]).map(d=>d.id))); Object.keys(DOC_MEM).forEach(k=>{ if(!keep.has(k)) delete DOC_MEM[k]; }); }
  return r;
}
function retentionSummary(r){
  const n=t=>r.receipts.filter(x=>x.type===t).length, a=n('retention_reduced'), b=n('retention_deleted');
  return [a?a+' applicant file'+(a===1?'':'s')+' reduced to a minimal record':'', b?b+' minimal record'+(b===1?'':'s')+' deleted':''].filter(Boolean).join(', ')+'. A receipt for each is in the audit log.';
}
function runRetentionOnLoad(now){
  const r=runRetention(now); if(!r||!r.receipts.length) return 0;
  toast('Retention: '+retentionSummary(r)); return r.receipts.length;
}
function runRetentionNow(now){
  const r=runRetention(now);
  if(!r){ toast('Retention did not run: your saved data could not be read or saved. Nothing was deleted.'); return; }
  if(!r.receipts.length){ toast('Nothing to delete today.'); renderList(); return; }
  render(); toast(retentionSummary(r));
}
function backupFileName(kind){ return 'lease-backup-'+kind+'-'+new Date().toISOString().slice(0,16).replace('T','-').replace(':','-')+'.json'; }
function downloadText(text, name){
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([text],{type:'application/json'}));
  a.download=name; document.body.appendChild(a); a.click(); setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },500);
}
function markBackedUp(){ data.lastBackupAt=nowISO(); save(); renderList(); }
async function exportEncryptedBackup(){
  const p1=(document.getElementById('bk-pass')||{}).value||'', p2=(document.getElementById('bk-pass2')||{}).value||'';
  if(p1!==p2){ toast('The two passphrases do not match'); return; }
  try{
    toast('Encrypting…');
    const text=await encryptBackup(data, p1);
    downloadText(text, backupFileName('encrypted')); markBackedUp(); toast('Encrypted backup saved. Keep the passphrase somewhere safe.');
  }catch(e){ toast(e.code?e.message:'Could not make the backup: '+e.message); }
}
// The unencrypted export never carries the self-host access token (B12); the encrypted backup keeps it.
function plainBackupText(){
  const copy=JSON.parse(JSON.stringify(data));
  if(copy.settings&&copy.settings.selfhost) delete copy.settings.selfhost.token;
  return JSON.stringify({exportedAt:new Date().toISOString(),version:1,data:copy},null,2);
}
function exportBackup(){
  if(!confirm('This file is not encrypted: anyone who opens it can read applicant names, incomes and documents details. Export anyway?')) return;
  downloadText(plainBackupText(), backupFileName('plain'));
  markBackedUp(); toast('Backup exported');
}
function applyImportedData(imported){
  let next; try{ next=migrateV1(imported); }catch(e){ throw new Error('Unrecognised format'); }
  if(!confirm('This will replace all current data (screenings, rentals and owner profiles) with the backup. Continue?')) return false;
  if(!replaceData(next)) return false;
  ui={view:'home',id:null,confirmDelete:null,ownerTab:'edit'}; render();
  toast('Backup imported — '+(data.screenings.length)+' screening'+(data.screenings.length!==1?'s':'')+' loaded');
  return true;
}
function importBackup(file){
  if(!file) return;
  const reader=new FileReader(); reader.onload=e=>{
    const text=String(e.target.result||''); const kind=backupKind(text);
    if(kind==='encrypted'){ ui.pendingImport={name:file.name,text}; ui.view='settings'; ui.ownerTab='backup'; render(); const f=document.getElementById('bk-unlock'); if(f) f.focus(); return; }
    if(kind==='unsupported_version'){ toast('This backup was made by a newer version of LEASE. Reload the page and try again.'); return; }
    if(kind!=='plain'){ toast('Could not read backup: this is not a LEASE backup file'); return; }
    try{ const parsed=JSON.parse(text); applyImportedData(parsed.data||parsed); }
    catch(err){ toast('Could not read backup: '+err.message); }
  }; reader.readAsText(file);
}
async function importEncryptedBackup(){
  const pend=ui.pendingImport; if(!pend) return;
  const pass=(document.getElementById('bk-unlock')||{}).value||'';
  try{
    toast('Unlocking…');
    const imported=await decryptBackup(pend.text, pass);
    ui.pendingImport=null;
    if(!applyImportedData(imported)) renderList();
  }catch(e){ toast(e.code?e.message:'Could not read backup: '+e.message); }
}
