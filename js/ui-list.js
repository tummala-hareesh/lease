/* ======================= UI: LIST ======================= */
function chip(status){ return `<span class="chip c-${status}">${STATUS_LABEL[status]||OUTCOME_LABEL[status]||status}</span>`; }
function outChip(o){ return `<span class="chip c-${o}">${OUTCOME_LABEL[o]}</span>`; }
function ownerActiveForm(o, extraButtons){
  const ownerSet=!!(o.name||o.address);
  return `<div class="field"><label>Full legal name</label><input id="own-name" type="text" value="${esc(o.name||'')}" oninput="setOwner('name',this.value)" placeholder="e.g. Jane Smith"></div>
    <div class="field"><label>Address</label><input id="own-addr" type="text" value="${esc(o.address||'')}" oninput="setOwner('address',this.value)" placeholder="123 Main St, Toronto ON M1A 1A1"></div>
    <div class="field"><label>Phone</label><input id="own-phone" type="tel" value="${esc(o.phone||'')}" oninput="setOwner('phone',this.value)"></div>
    <div class="field"><label>Email</label><input id="own-email" type="email" value="${esc(o.email||'')}" oninput="setOwner('email',this.value)"></div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:6px">${extraButtons}</div>`;
}
function ownerProfileEditForm(p){
  return `<div class="field"><label>Full legal name</label><input data-f="name" type="text" value="${esc(p.name||'')}" placeholder="e.g. Jane Smith"></div>
    <div class="field"><label>Address</label><input data-f="address" type="text" value="${esc(p.address||'')}" placeholder="123 Main St, Toronto ON M1A 1A1"></div>
    <div class="field"><label>Phone</label><input data-f="phone" type="tel" value="${esc(p.phone||'')}"></div>
    <div class="field"><label>Email</label><input data-f="email" type="email" value="${esc(p.email||'')}"></div>`;
}
function renderList(){
  const el=document.getElementById('list');
  const o=data.owner; const ownerSet=!!(o.name||o.address);
  const tab=ui.ownerTab||'edit';
  const activeId=data.owner._id||null;
  let ownerBody='';
  if(ui.ownerOpen){
    const tabBtn=(t,lbl)=>`<button class="small ${tab===t?'primary':''}" style="border-radius:12px" onclick="ui.ownerTab='${t}';renderList()">${lbl}</button>`;
    ownerBody=`<div style="margin-top:10px;border-top:1px solid var(--line);padding-top:10px">
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">${tabBtn('edit','Active')}&nbsp;${tabBtn('saved','Saved ('+data.ownerProfiles.length+')')}&nbsp;${tabBtn('backup','Backup')}</div>`;

    if(tab==='edit'){
      const savedAt=o._savedAt?`<span style="color:var(--green);font-size:12px;font-weight:600">✓ Saved ${esc(fmtDT(o._savedAt))}</span>`:'';
      ownerBody+=ownerActiveForm(o,
        `<button id="owner-save-btn" class="small primary" onclick="saveOwnerProfile()" ${ownerSet?'':'disabled'}>Save to profiles</button>${savedAt}`
      );

    } else if(tab==='saved'){
      const profs=data.ownerProfiles;
      ownerBody+=`<button class="small primary" style="margin-bottom:10px;width:100%" onclick="addNewOwnerProfile()">+ New profile</button>`;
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
                <button class="small primary" onclick="commitProfileEdit('${p.id}')">Save</button>
                <button class="small" onclick="cancelProfileEdit('${p.id}')">Cancel</button>
                <button class="small danger" onclick="deleteOwnerProfile('${p.id}')">Delete</button>
              </div>
            </div>`;
          }
          return `<div style="border:1px solid ${isActive?'var(--ink)':'var(--line)'};border-left:4px solid ${isActive?'var(--ink)':'var(--line)'};border-radius:3px;padding:8px 10px;margin-bottom:6px">
            <div style="font-weight:600;font-size:13px">${esc(p.name||'(unnamed)')}${isActive?` <span class="chip" style="background:var(--ink);font-size:10px;padding:1px 6px">Active</span>`:''}</div>
            <div style="font-size:12px;color:var(--muted);margin:2px 0">${esc(p.address||'—')}</div>
            <div style="font-size:12px;color:var(--muted)">${[p.phone,p.email].filter(Boolean).map(esc).join(' · ')||''}</div>
            <div style="font-size:11px;color:var(--muted);margin-top:2px">${p.savedAt?'Saved '+fmtDate(p.savedAt):''}</div>
            <div style="display:flex;gap:6px;margin-top:7px">
              <button class="small primary" onclick="loadOwnerProfile('${p.id}')">Set active</button>
              <button class="small" onclick="ui.editingProfileId='${p.id}';renderList()">Edit</button>
              <button class="small danger" onclick="deleteOwnerProfile('${p.id}')">Delete</button>
            </div></div>`;
        }).join('');
      }

    } else if(tab==='backup'){
      ownerBody+=`<p class="hint" style="margin-bottom:8px">Exports everything: all screenings, all owner profiles, and the active owner. The file name includes the date and time.</p>
      <div style="display:flex;flex-direction:column;gap:8px">
        <button class="small primary" onclick="exportBackup()">Export backup (JSON)</button>
        <label class="small" style="display:inline-block;padding:4px 9px;font-size:13px;border:1px solid var(--ink);border-radius:3px;cursor:pointer;text-align:center">Import backup (JSON)<input type="file" accept=".json,application/json" style="display:none" onchange="importBackup(this.files[0])"></label>
      </div>
      <div style="margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
        <div class="sec-no">Privacy</div>
        <label class="consent" style="margin-top:4px"><input type="checkbox" ${pulseOn()?'checked':''} onchange="setPulse(this.checked)"> Anonymous usage counts</label>
        <p class="hint" style="margin:4px 0 0">Sends only "a report, lease or notice was downloaded" and your answer to one optional question, counted per month. Never applicant or personal data.</p>
      </div>`;
    }
    ownerBody+=`</div>`;
  }
  const ownerPanel=`<div class="panel" style="margin-bottom:12px">
    <div style="display:flex;justify-content:space-between;align-items:center;cursor:pointer" onclick="ui.ownerOpen=!ui.ownerOpen;render()">
      <div><div class="sec-no">Owner profile</div><div style="font-weight:600;font-size:14px;margin-top:2px">${ownerSet?esc(o.name||'(name not set)'):'Not set — add your details'}</div>${ownerSet&&o.address?`<div style="font-size:12px;color:var(--muted)">${esc(o.address)}</div>`:''}</div>
      <span style="font-size:18px;color:var(--muted)">${ui.ownerOpen?'▲':'▼'}</span>
    </div>${ownerBody}
  </div>`;
  el.innerHTML = ownerPanel +
    `<div class="sec-no" style="margin-bottom:8px">Saved screenings</div>` +
    (data.screenings.length? data.screenings.map(s=>{ const e=evaluate(s);
      return `<div class="item ${s.id===ui.id&&ui.view!=='agreement'?'active':''}" onclick="openScreening('${s.id}')"><div class="t">${esc(s.applicant.name||'Unnamed applicant')}</div><div class="m">${esc(s.rental.property||'No property entered')}</div><div style="margin-top:5px">${outChip(e.final)}${s.agreement&&s.agreement.generatedAt?`<span class="chip" style="background:var(--ink);margin-left:4px">Lease</span>`:''}</div></div>`;
    }).join('') : `<p class="hint">Nothing yet.</p>`);
}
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
function exportBackup(){
  const ts=new Date().toISOString().slice(0,16).replace('T','-').replace(':','-');
  const payload=JSON.stringify({exportedAt:new Date().toISOString(),version:1,data},null,2);
  const a=document.createElement('a'); a.href=URL.createObjectURL(new Blob([payload],{type:'application/json'}));
  a.download='tenant-screening-backup-'+ts+'.json'; document.body.appendChild(a); a.click();
  setTimeout(()=>{ URL.revokeObjectURL(a.href); a.remove(); },500); toast('Backup exported');
}
function importBackup(file){
  if(!file) return;
  const reader=new FileReader(); reader.onload=e=>{
    try{
      const parsed=JSON.parse(e.target.result);
      const imported=parsed.data||parsed;
      if(!imported.screenings||!Array.isArray(imported.screenings)) throw new Error('Unrecognised format');
      if(!confirm('This will replace all current data (screenings and owner profiles) with the backup. Continue?')) return;
      data=imported; if(!data.owner) data.owner={name:'',address:'',phone:'',email:''}; if(!data.ownerProfiles) data.ownerProfiles=[];
      save(); ui={view:'home',id:null,confirmDelete:null,ownerOpen:false,ownerTab:'edit'}; render(); toast('Backup imported — '+(data.screenings.length)+' screening'+(data.screenings.length!==1?'s':'')+' loaded');
    }catch(err){ toast('Could not read backup: '+err.message); }
  }; reader.readAsText(file);
}
