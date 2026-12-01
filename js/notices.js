/* ======================= NOTICES (LTB) ======================= */
const NOTICE_META = {
  n4:        { short:'N4', title:'Notice to End a Tenancy Early for Non-Payment of Rent', cure:'Tenant has 7 days to pay in full or vacate (Bill 60, from Sept 21, 2026)', officialUrl:'https://tribunalsontario.ca/ltb/forms/' },
  n5:        { short:'N5', title:'Notice to End Tenancy For Interfering with Others, Damage or Overcrowding', cure:'Tenant has 7 days to remedy the problem (first notice)', officialUrl:'https://tribunalsontario.ca/ltb/forms/' },
  n7:        { short:'N7', title:'Notice to End Tenancy for Causing Serious Problems', cure:'No remedy period — serious safety issues only', officialUrl:'https://tribunalsontario.ca/ltb/forms/' },
  'n8-late': { short:'N8', title:'Notice to End Tenancy at End of Term — Persistent Late Payment', cure:'60 days notice; must be last day of rental period', officialUrl:'https://tribunalsontario.ca/ltb/forms/' },
  'n8-crowd':{ short:'N8', title:'Notice to End Tenancy at End of Term — Too Many Occupants', cure:'60 days notice; must be last day of rental period', officialUrl:'https://tribunalsontario.ca/ltb/forms/' },
  n12:       { short:'N12', title:'Notice to End Tenancy Because Landlord, Purchaser or Family Member Requires the Unit', cure:'At least 60 days notice; 1 month\'s rent compensation unless own-use with 120+ days notice (Bill 60)', officialUrl:'https://tribunalsontario.ca/ltb/forms/' },
  n13:       { short:'N13', title:'Notice to End Tenancy Because Landlord Wants to Demolish, Repair or Convert', cure:'120 days notice + 3 months\' rent compensation required', officialUrl:'https://tribunalsontario.ca/ltb/forms/' }
};

const SERVICE_HINT='Count from the day the tenant receives it. If you mail it, it is deemed served 5 days after mailing; by courier, the next business day. Pick a termination date that allows for that.';

function initNoticeData(){
  if(ui.noticeData) return;
  const s=cur(); const o=data.owner;
  ui.noticeData={
    landlordName:o.name||'', landlordAddress:o.address||'', landlordPhone:o.phone||'',
    tenantName:s?(s.applicant.name||''):'',
    rentalUnit:s?(s.rental.property||''):'',
    rentAmount:s?(s.rental.rent||''):'',
    noticeDate:todayISO(),
    periodFrom:'', periodTo:'', amountOwed:'',
    incidentDate:'', incidentDescription:'',
    latePaymentHistory:'',
    whoMovesIn:'landlord', moveInRelationship:'',
    workReason:'demolition'
  };
}
function setNF(k,v){ initNoticeData(); ui.noticeData[k]=v; render(); }
function nfv(k){ initNoticeData(); return ui.noticeData[k]||''; }

function noticeResourceLinksHtml(){
  return `<div class="panel" style="margin-top:12px">
    <div class="sec-no">External resources</div>
    <p class="hint" style="margin-bottom:10px">All links open in a new tab. URLs shown below each link so you can verify or navigate manually.</p>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div><a href="https://tribunalsontario.ca/ltb/forms/" target="_blank" rel="noopener noreferrer" style="font-weight:600">LTB Forms Index ↗</a>
        <div style="font-size:12px;color:var(--muted);margin-top:1px">Official Tribunals Ontario LTB forms — always current</div>
        <div style="font-size:12px;font-family:'IBM Plex Mono',monospace;color:var(--muted)">tribunalsontario.ca/ltb/forms/</div></div>
      <div><a href="https://openroom.ca/tenant-screening/" target="_blank" rel="noopener noreferrer" style="font-weight:600">Openroom LTB Record Search ↗</a>
        <div style="font-size:12px;color:var(--muted);margin-top:1px">Free search: 7 years of Ontario LTB orders by tenant name</div>
        <div style="font-size:12px;font-family:'IBM Plex Mono',monospace;color:var(--muted)">openroom.ca/tenant-screening/</div></div>
      <div><a href="https://tribunalsontario.ca/ltb/e-file/" target="_blank" rel="noopener noreferrer" style="font-weight:600">Tribunals Ontario e-File Portal ↗</a>
        <div style="font-size:12px;color:var(--muted);margin-top:1px">File your LTB application online after serving the notice</div>
        <div style="font-size:12px;font-family:'IBM Plex Mono',monospace;color:var(--muted)">tribunalsontario.ca/ltb/e-file/</div></div>
      <div><a href="https://www.ontario.ca/page/renting-ontario-your-rights" target="_blank" rel="noopener noreferrer" style="font-weight:600">Ontario Renting Rights Guide ↗</a>
        <div style="font-size:12px;color:var(--muted);margin-top:1px">Plain-language guide to landlord and tenant rights in Ontario</div>
        <div style="font-size:12px;font-family:'IBM Plex Mono',monospace;color:var(--muted)">ontario.ca/page/renting-ontario-your-rights</div></div>
    </div>
  </div>`;
}

function resolveNoticeForm(q1,q2){
  if(q1==='nonpayment') return 'n4';
  if(q1==='damage'){ if(q2==='safety') return 'n7'; if(q2==='other') return 'n5'; }
  if(q1==='need-back'){ if(q2==='family') return 'n12'; if(q2==='work') return 'n13'; }
  if(q1==='patterns'){ if(q2==='late') return 'n8-late'; if(q2==='crowd') return 'n8-crowd'; }
  return null;
}

function noticeWizardHtml(){
  const q1=ui.noticeQ1||'', q2=ui.noticeQ2||'';
  const btn=(key,icon,label,active)=>`<button onclick="ui.noticeQ1='${key}';ui.noticeQ2='';render()" style="text-align:left;padding:12px;border:2px solid ${active?'var(--ink)':'var(--line)'};border-radius:4px;background:${active?'var(--ink)':'var(--raised)'};color:${active?'#F8F5EF':'var(--ink)'};line-height:1.4;cursor:pointer"><span style="font-size:20px">${icon}</span><br><b style="font-size:14px">${label}</b></button>`;
  const sbtn=(key,label,active)=>`<button onclick="ui.noticeQ2='${key}';render()" style="border:2px solid ${active?'var(--ink)':'var(--line)'};background:${active?'var(--ink)':'var(--raised)'};color:${active?'#F8F5EF':'var(--ink)'};padding:9px 14px;border-radius:3px;cursor:pointer;font-size:14px">${label}</button>`;

  let html=`<div class="panel"><div class="sec-no">LTB Notices — Step 1</div>
    <h3 style="margin-bottom:4px">Which notice do you need?</h3>
    <p class="hint">Answer 1–2 questions. The wizard recommends the right LTB form and pre-fills your details.</p>
    <div style="margin:14px 0 10px"><b>What's the situation?</b></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-bottom:16px">
      ${btn('nonpayment','💰','Tenant has not paid rent',q1==='nonpayment')}
      ${btn('damage','🔨','Tenant is causing damage or disturbance',q1==='damage')}
      ${btn('need-back','🏠','I need the rental unit back',q1==='need-back')}
      ${btn('patterns','📋','Ongoing issues (always late, overcrowded)',q1==='patterns')}
    </div>`;

  if(q1==='damage'){
    html+=`<div style="margin:4px 0 8px"><b>What kind of problem?</b></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
        ${sbtn('safety','Serious safety issue (violence, weapons, drugs) → N7',q2==='safety')}
        ${sbtn('other','Damage, noise, or other disturbance → N5',q2==='other')}
      </div>`;
  }
  if(q1==='need-back'){
    html+=`<div style="margin:4px 0 8px"><b>Why do you need it back?</b></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
        ${sbtn('family','Landlord or family member needs to move in → N12',q2==='family')}
        ${sbtn('work','Demolition, major repair, or conversion → N13',q2==='work')}
      </div>`;
  }
  if(q1==='patterns'){
    html+=`<div style="margin:4px 0 8px"><b>What's the ongoing issue?</b></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px">
        ${sbtn('late','Tenant consistently pays rent late → N8',q2==='late')}
        ${sbtn('crowd','Too many occupants in the unit → N8',q2==='crowd')}
      </div>`;
  }

  const formKey=resolveNoticeForm(q1,q2);
  if(formKey){
    const m=NOTICE_META[formKey];
    html+=`<div class="outcome o-met" style="margin-top:4px">
      <div style="font-size:12px;color:var(--muted)">Recommended form</div>
      <div style="font-family:'Source Serif 4',serif;font-size:20px;font-weight:600">${esc(m.short)}</div>
      <div style="font-size:14px;margin:2px 0 4px">${esc(m.title)}</div>
      <div style="font-size:14px;color:var(--muted)">${esc(m.cure)}</div>
      <div class="actions" style="margin-top:10px">
        <button class="primary" onclick="ui.noticeData=null;ui.noticeForm='${formKey}';render()">Fill in ${esc(m.short)} details →</button>
      </div>
    </div>`;
  } else if(q1){
    html+=`<div class="note">Select a sub-option above to see the recommended form.</div>`;
  }
  html+=`</div>`;
  html+=noticeResourceLinksHtml();
  return html;
}

function noticeFormBodyHtml(formKey){
  initNoticeData();
  const nd=ui.noticeData;
  const nf=(k,label,type,extra)=>`<div class="field"><label>${label}</label><input type="${type||'text'}" value="${esc(nd[k]||'')}" ${extra||''} onchange="setNF('${k}',this.value)"></div>`;
  const nta=(k,label,rows)=>`<div class="field"><label>${label}</label><textarea rows="${rows||2}" onchange="setNF('${k}',this.value)">${esc(nd[k]||'')}</textarea></div>`;
  const kd=(label,val,note)=>`<div style="margin:4px 0"><span style="font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.04em">${label}:</span> <b>${val||'—'}</b>${note?` <span style="font-size:12px;color:var(--muted)"> — ${note}</span>`:''}</div>`;

  let html=`<div class="row">${nf('landlordName','Landlord name')}${nf('landlordAddress','Landlord address')}</div>
    <div class="row">${nf('landlordPhone','Landlord phone','tel')}${nf('tenantName','Tenant name')}</div>
    ${nf('rentalUnit','Rental unit address')}`;

  if(formKey==='n4'){
    const termDate=n4TermDate(nd.noticeDate);
    html+=`<div class="row">${nf('rentAmount','Monthly rent ($)','number','min="0" step="0.01"')}${nf('noticeDate','Date of notice','date')}</div>
      <div class="row">${nf('periodFrom','Rent owed — from (date)','date')}${nf('periodTo','Rent owed — to (date)','date')}</div>
      ${nf('amountOwed','Total amount owed ($)','number','min="0" step="0.01"')}
      <div class="dim" style="background:#F8F5EF;margin-top:10px">
        <b style="font-family:'Source Serif 4',serif">Key dates</b>
        ${kd('Termination date',termDate?fmtDate(termDate):null,n4Days(nd.noticeDate)+' days from notice date')}
        <p style="font-size:12px;color:var(--muted);margin:6px 0 0">${SERVICE_HINT}</p>
        <p style="font-size:14px;margin:8px 0 4px">The tenant must <b>pay in full</b> or vacate by the termination date. If they pay, this notice is void. If they don't, you may file an <b>L1 application</b> the following day.</p>
        <a href="https://tribunalsontario.ca/ltb/e-file/" target="_blank" rel="noopener noreferrer" style="font-size:12px">File L1 online at tribunalsontario.ca/ltb/e-file/ ↗</a>
      </div>`;
  } else if(formKey==='n5'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,20):'';
    html+=`<div class="row">${nf('noticeDate','Date of notice','date')}${nf('incidentDate','Date(s) of incident','date')}</div>
      ${nta('incidentDescription','Describe what happened (damage, noise, interference — be specific)',3)}
      <div class="dim" style="background:#F8F5EF;margin-top:10px">
        <b style="font-family:'Source Serif 4',serif">Key dates</b>
        ${kd('Earliest termination date',termDate?fmtDate(termDate):null,'20 days from notice, last day of rental period')}
        <p style="font-size:14px;margin:8px 0 4px">The tenant has <b>7 days</b> to remedy the problem. If they do, this notice is void. If they don't, you can file an <b>L2 application</b>.</p>
        <p style="font-size:14px;margin:4px 0">A second N5 within 6 months requires no remedy period.</p>
        <a href="https://tribunalsontario.ca/ltb/e-file/" target="_blank" rel="noopener noreferrer" style="font-size:12px">File L2 online at tribunalsontario.ca/ltb/e-file/ ↗</a>
      </div>`;
  } else if(formKey==='n7'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,10):'';
    html+=`<div class="row">${nf('noticeDate','Date of notice','date')}${nf('incidentDate','Date(s) of incident','date')}</div>
      ${nta('incidentDescription','Describe the serious safety issue (be specific: what, when, who)',3)}
      <div class="dim" style="background:#F8F5EF;margin-top:10px">
        <b style="font-family:'Source Serif 4',serif">Key dates</b>
        ${kd('Termination date',termDate?fmtDate(termDate):null,'10 days from notice')}
        <p style="font-size:14px;margin:8px 0 4px">N7 is for <b>serious safety issues only</b> — violence, illegal weapons, illegal drugs affecting safety. No remedy period. You can file an <b>L2 application immediately</b> after serving the notice.</p>
        <a href="https://tribunalsontario.ca/ltb/e-file/" target="_blank" rel="noopener noreferrer" style="font-size:12px">File L2 online at tribunalsontario.ca/ltb/e-file/ ↗</a>
      </div>`;
  } else if(formKey==='n8-late'||formKey==='n8-crowd'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,60):'';
    html+=`${nf('noticeDate','Date of notice','date')}
      ${nta('latePaymentHistory',formKey==='n8-late'?'List the dates rent was paid late (one per line or separated by commas)':'Describe the overcrowding situation (current vs. permitted occupants)',3)}
      <div class="dim" style="background:#F8F5EF;margin-top:10px">
        <b style="font-family:'Source Serif 4',serif">Key dates</b>
        ${kd('Minimum termination date',termDate?fmtDate(termDate):null,'60 days from notice, must be last day of a rental period')}
        ${formKey==='n8-late'?`<p style="font-size:14px;margin:8px 0 4px">N8 for persistent late payment requires a <b>pattern</b> — the Board looks for repeated late payments, generally 3 or more times. Document the history thoroughly.</p>`:''}
        <a href="https://tribunalsontario.ca/ltb/e-file/" target="_blank" rel="noopener noreferrer" style="font-size:12px">File L2 online at tribunalsontario.ca/ltb/e-file/ ↗</a>
      </div>`;
  } else if(formKey==='n12'){
    const termDate=n12MinTermDate(nd.noticeDate);
    const comp=nd.rentAmount?money(nd.rentAmount):"1 month's rent";
    const c=n12Compensation({noticeDate:nd.noticeDate, termDate:nd.n12TermDate, who:nd.whoMovesIn});
    html+=`<div class="row">${nf('noticeDate','Date of notice','date')}${nf('n12TermDate','Termination date on the notice (optional)','date')}</div>
      <div class="field"><label>Who needs to move in?</label>
        <select onchange="setNF('whoMovesIn',this.value)">
          <option value="landlord" ${nd.whoMovesIn==='landlord'?'selected':''}>The landlord</option>
          <option value="purchaser" ${nd.whoMovesIn==='purchaser'?'selected':''}>A purchaser of the property</option>
          <option value="family" ${nd.whoMovesIn==='family'?'selected':''}>A family member of the landlord</option>
        </select></div>
      ${nd.whoMovesIn==='family'?nf('moveInRelationship','Their relationship to you (e.g. son, mother)'):''}
      <div class="dim" style="background:#F8F5EF;margin-top:10px">
        <b style="font-family:'Source Serif 4',serif">Key dates &amp; requirements</b>
        ${kd('Minimum termination date',termDate?fmtDate(termDate):null,'60 days, must be last day of rental period')}
        ${c.tooEarly?`<div class="note" style="margin:8px 0 4px;background:#FDE8E4;color:#7a1f12">⚠️ <b>Too early:</b> the termination date must be at least 60 days after the notice (earliest ${esc(fmtDate(termDate))}).</div>`:''}
        ${c.required?`<div class="note" style="margin:8px 0 4px;background:#FDE8E4;color:#7a1f12">⚠️ <b>Compensation required:</b> pay the tenant <b>${comp}</b> by the termination date, or offer a unit they find acceptable. ${esc(c.reason)}</div>`
          :`<div class="note" style="margin:8px 0 4px;border-left:4px solid var(--green)">✓ <b>No compensation needed.</b> ${esc(c.reason)} The termination date must still be the last day of a rental period.</div>`}
        <p style="font-size:14px;margin:4px 0">The person moving in must <b>move in within 60 days of the termination date</b> (otherwise bad faith is presumed if the tenant files a T5) and <b>actually live there for at least 12 months</b>. Bad-faith N12 evictions carry heavy penalties.</p>
        <a href="https://tribunalsontario.ca/ltb/e-file/" target="_blank" rel="noopener noreferrer" style="font-size:12px">File L3 or L9 online at tribunalsontario.ca/ltb/e-file/ ↗</a>
      </div>`;
  } else if(formKey==='n13'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,120):'';
    const comp3=nd.rentAmount?money(Number(nd.rentAmount)*3):"3 months' rent";
    html+=`${nf('noticeDate','Date of notice','date')}
      <div class="field"><label>Reason for notice</label>
        <select onchange="setNF('workReason',this.value)">
          <option value="demolition" ${nd.workReason==='demolition'?'selected':''}>Demolition</option>
          <option value="repair" ${nd.workReason==='repair'?'selected':''}>Extensive repairs requiring the unit to be vacant</option>
          <option value="conversion" ${nd.workReason==='conversion'?'selected':''}>Conversion to non-residential use</option>
        </select></div>
      <div class="dim" style="background:#F8F5EF;margin-top:10px">
        <b style="font-family:'Source Serif 4',serif">Key dates &amp; requirements</b>
        ${kd('Minimum termination date',termDate?fmtDate(termDate):null,'120 days, must be last day of rental period')}
        <div class="note" style="margin:8px 0 4px;background:#FDE8E4;color:#7a1f12">⚠️ <b>Compensation required:</b> You must pay the tenant <b>${comp3}</b>, or offer a comparable replacement unit.</div>
        ${nd.workReason==='repair'?`<p style="font-size:14px;margin:4px 0">For repairs: you must have the necessary permits, and the work must genuinely require the unit to be vacant. The tenant has a <b>right of first refusal</b> to return when repairs are complete.</p>`:''}
        <a href="https://tribunalsontario.ca/ltb/e-file/" target="_blank" rel="noopener noreferrer" style="font-size:12px">File your application online at tribunalsontario.ca/ltb/e-file/ ↗</a>
      </div>`;
  }
  return html;
}

function renderNotices(el){
  if(!ui.noticeForm){
    el.innerHTML=noticeWizardHtml();
    return;
  }
  initNoticeData();
  const m=NOTICE_META[ui.noticeForm];
  el.innerHTML=`<div style="margin-bottom:12px"><button onclick="ui.noticeForm=null;render()" style="font-size:14px">← Back to wizard</button></div>
    <div class="panel">
      <div class="sec-no">LTB Notice — ${esc(m.short)}</div>
      <h3 style="margin-bottom:6px">${esc(m.short)} — ${esc(m.title)}</h3>
      <div class="note" style="border-left:4px solid var(--amber);margin-bottom:14px">
        <b>Draft only.</b> Rules as of Sept 21, 2026 (Bill 60). Information, not legal advice. This document is a reference to help you prepare. The legally valid notice is the <b>official Tribunals Ontario form</b> — use the "Get Official Form" button below. File that form, not this one.
      </div>
      <div id="notice-form-body">${noticeFormBodyHtml(ui.noticeForm)}</div>
      <div style="margin-top:20px;padding-top:14px;border-top:1px solid var(--line)">
        <div class="sec-no" style="margin-bottom:10px">Actions</div>
        <div style="display:flex;flex-direction:column;gap:10px">
          <div>
            <a href="${esc(m.officialUrl)}" target="_blank" rel="noopener noreferrer"><button class="primary">Get Official ${esc(m.short)} Form ↗</button></a>
            <div style="font-size:12px;font-family:'IBM Plex Mono',monospace;color:var(--muted);margin-top:3px">tribunalsontario.ca/ltb/forms/</div>
            <div style="font-size:12px;color:var(--muted);margin-top:1px">Download the official form from Tribunals Ontario — this is the one you serve on the tenant.</div>
          </div>
          <div>
            <button onclick="downloadNoticePdf('${ui.noticeForm}')">Download draft PDF</button>
            <div style="font-size:12px;color:var(--muted);margin-top:2px">Reference draft only — clearly marked. Not the official notice.</div>
          </div>
        </div>
      </div>
    </div>
    ${noticeResourceLinksHtml()}`;
}

function buildNoticePdf(formKey){
  const jspdfLib=window.jspdf; if(!jspdfLib||!jspdfLib.jsPDF) return null;
  const { jsPDF }=jspdfLib; const doc=new jsPDF({unit:'pt',format:'letter'});
  initNoticeData(); const nd=ui.noticeData; const m=NOTICE_META[formKey];
  const W=612,H=792,M=40;
  const INK=[28,43,57],MUT=[107,102,89],RED=[154,51,36],LINE=[201,194,179],AMB=[184,134,63];
  let y=M;

  const txt=(s,opts={})=>{ doc.setFont('helvetica',opts.bold?'bold':'normal'); doc.setFontSize(opts.size||10); doc.setTextColor(...(opts.color||INK));
    const lines=doc.splitTextToSize(s,opts.w||(W-M*2)); doc.text(lines,M,y); y+=lines.length*(opts.size||10)*1.3+(opts.gap!=null?opts.gap:4); };
  const section=(title)=>{ y+=6; doc.setDrawColor(...LINE); doc.setLineWidth(0.5); doc.line(M,y,W-M,y); y+=10;
    doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(...MUT); doc.text(title.toUpperCase(),M,y); y+=12; };
  const twoCol=(l1,v1,l2,v2)=>{ const hw=(W-M*2-12)/2;
    doc.setFont('helvetica','normal'); doc.setFontSize(8); doc.setTextColor(...MUT); doc.text(l1.toUpperCase(),M,y); doc.text(l2.toUpperCase(),M+hw+12,y); y+=10;
    doc.setFontSize(10); doc.setTextColor(...INK);
    const a=doc.splitTextToSize(v1||'—',hw), b=doc.splitTextToSize(v2||'—',hw);
    doc.text(a,M,y); doc.text(b,M+hw+12,y); y+=Math.max(a.length,b.length)*13+6; };

  // Header
  doc.setFont('helvetica','bold'); doc.setFontSize(8); doc.setTextColor(...RED);
  doc.text('DRAFT — FOR REFERENCE ONLY — FILE THE OFFICIAL TRIBUNALS ONTARIO FORM',M,y); y+=14;
  doc.setFontSize(16); doc.setTextColor(...INK);
  doc.text(m.short,M,y); y+=4;
  doc.setFont('helvetica','normal'); doc.setFontSize(10);
  const titleLines=doc.splitTextToSize(m.title,W-M*2); doc.text(titleLines,M,y); y+=titleLines.length*13+8;

  // Draft watermark
  doc.saveGraphicsState();
  doc.setFont('helvetica','bold'); doc.setFontSize(80); doc.setTextColor(220,60,40);
  doc.setGState(new doc.GState({opacity:0.08}));
  doc.text('DRAFT',W/2,H/2,{align:'center',angle:35});
  doc.restoreGraphicsState();

  section('Parties');
  twoCol('Landlord Name',nd.landlordName,'Landlord Address',nd.landlordAddress);
  twoCol('Tenant Name',nd.tenantName,'Rental Unit Address',nd.rentalUnit);

  section('Notice Details');
  if(formKey==='n4'){
    const termDate=n4TermDate(nd.noticeDate);
    twoCol('Date of Notice',nd.noticeDate?fmtDate(nd.noticeDate):''  ,'Monthly Rent',nd.rentAmount?money(nd.rentAmount):'');
    twoCol('Rent Period From',nd.periodFrom?fmtDate(nd.periodFrom):'','Rent Period To',nd.periodTo?fmtDate(nd.periodTo):'');
    twoCol('Total Amount Owed',nd.amountOwed?money(nd.amountOwed):'' ,'Termination Date',termDate?fmtDate(termDate):'');
    y+=4; txt('The tenant must pay the full amount owed or vacate by the termination date. If they pay in full, this notice is void.',{size:9,color:MUT});
    txt('If the tenant does not pay and does not vacate, you may file an L1 Application at tribunalsontario.ca/ltb/e-file/',{size:9,color:MUT});
  } else if(formKey==='n5'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,20):'';
    twoCol('Date of Notice',nd.noticeDate?fmtDate(nd.noticeDate):'','Date(s) of Incident',nd.incidentDate?fmtDate(nd.incidentDate):'');
    twoCol('Earliest Termination Date',termDate?fmtDate(termDate):'','Notice Type','First notice (7-day remedy period)');
    y+=4; txt('Description of problem:',{bold:true,size:9});
    txt(nd.incidentDescription||'(not entered)',{size:9,color:MUT});
    txt('The tenant has 7 days to remedy the problem. If remedied, this notice is void. If not, file an L2 Application.',{size:9,color:MUT});
  } else if(formKey==='n7'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,10):'';
    twoCol('Date of Notice',nd.noticeDate?fmtDate(nd.noticeDate):'','Termination Date (10 days)',termDate?fmtDate(termDate):'');
    twoCol('Date(s) of Incident',nd.incidentDate?fmtDate(nd.incidentDate):'','','');
    y+=4; txt('Description of serious safety issue:',{bold:true,size:9});
    txt(nd.incidentDescription||'(not entered)',{size:9,color:MUT});
    txt('N7 is for serious safety issues only. No remedy period. You may file an L2 Application immediately.',{size:9,color:MUT});
  } else if(formKey==='n8-late'||formKey==='n8-crowd'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,60):'';
    twoCol('Date of Notice',nd.noticeDate?fmtDate(nd.noticeDate):'','Minimum Termination Date (60 days)',termDate?fmtDate(termDate):'');
    y+=4; txt(formKey==='n8-late'?'Late payment history:':'Overcrowding details:',{bold:true,size:9});
    txt(nd.latePaymentHistory||'(not entered)',{size:9,color:MUT});
    txt('The termination date must be the last day of a rental period at least 60 days after this notice.',{size:9,color:MUT});
  } else if(formKey==='n12'){
    const termDate=n12MinTermDate(nd.noticeDate);
    const c=n12Compensation({noticeDate:nd.noticeDate, termDate:nd.n12TermDate, who:nd.whoMovesIn});
    const whoMap={landlord:'The landlord',purchaser:'A purchaser of the property',family:'A family member of the landlord'};
    twoCol('Date of Notice',nd.noticeDate?fmtDate(nd.noticeDate):'','Minimum Termination Date (60 days)',termDate?fmtDate(termDate):'');
    twoCol('Who Requires the Unit',whoMap[nd.whoMovesIn]||nd.whoMovesIn,'Relationship',nd.whoMovesIn==='family'?(nd.moveInRelationship||''):'n/a');
    const comp=nd.rentAmount?money(nd.rentAmount):"1 month's rent";
    y+=4; doc.setFont('helvetica','bold'); doc.setFontSize(10); doc.setTextColor(...RED);
    if(nd.n12TermDate){ doc.setFont('helvetica','normal'); doc.setFontSize(9); doc.setTextColor(...MUT); doc.text('Termination date on the notice: '+fmtDate(nd.n12TermDate)+' ('+c.days+' days after the notice)',M,y); y+=14; doc.setFont('helvetica','bold'); doc.setFontSize(10); doc.setTextColor(...RED); }
    doc.text(pdfClean(c.required?'Compensation required: '+comp+' must be paid to the tenant by the termination date.':'No compensation needed: own-use notice with at least 120 days notice (Bill 60).'),M,y,{maxWidth:W-M*2}); y+=16;
    doc.setFont('helvetica','normal'); doc.setFontSize(9); doc.setTextColor(...MUT);
    doc.text('The person moving in must move in within 60 days of the termination date and live in the unit for at least 12 months. Bad-faith evictions carry heavy penalties.',M,y,{maxWidth:W-M*2}); y+=20;
  } else if(formKey==='n13'){
    const termDate=nd.noticeDate?addDays(nd.noticeDate,120):'';
    const reasonMap={demolition:'Demolition',repair:'Extensive repairs requiring vacant unit',conversion:'Conversion to non-residential use'};
    const comp3=nd.rentAmount?money(Number(nd.rentAmount)*3):"3 months' rent";
    twoCol('Date of Notice',nd.noticeDate?fmtDate(nd.noticeDate):'','Minimum Termination Date (120 days)',termDate?fmtDate(termDate):'');
    twoCol('Reason',reasonMap[nd.workReason]||nd.workReason,'','');
    y+=4; doc.setFont('helvetica','bold'); doc.setFontSize(10); doc.setTextColor(...RED);
    doc.text('Compensation required: '+comp3+' must be paid to the tenant.',M,y); y+=16;
    doc.setFont('helvetica','normal'); doc.setFontSize(9); doc.setTextColor(...MUT);
    doc.text('The termination date must be last day of a rental period at least 120 days from this notice.',M,y,{maxWidth:W-M*2}); y+=16;
  }

  section('Next Steps');
  txt('1. Download the official '+m.short+' form: tribunalsontario.ca/ltb/forms/',{size:9});
  txt('2. Complete and serve the official form on the tenant by an acceptable method.',{size:9});
  txt('3. After the termination date (if unresolved), file your application: tribunalsontario.ca/ltb/e-file/',{size:9});
  txt('4. Search for past LTB orders against this tenant (free): openroom.ca/tenant-screening/',{size:9});

  // Footer disclaimer
  const discY=H-M-20;
  doc.setDrawColor(...LINE); doc.setLineWidth(0.5); doc.line(M,discY-10,W-M,discY-10);
  doc.setFont('helvetica','italic'); doc.setFontSize(7.5); doc.setTextColor(...MUT);
  doc.text('DRAFT — This document was generated for reference only. It is not the official LTB notice. File the official Tribunals Ontario form. Contains personal information — store and dispose of securely.',M,discY,{maxWidth:W-M*2});

  return doc;
}
function downloadNoticePdf(formKey){
  const m=NOTICE_META[formKey];
  const doc=buildNoticePdf(formKey); if(!doc){ toast('PDF library not loaded'); return; }
  const nm=(ui.noticeData&&ui.noticeData.tenantName?ui.noticeData.tenantName.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''):'tenant');
  doc.save(m.short.toLowerCase()+'-draft-'+nm+'-'+todayISO()+'.pdf');
  toast('Draft PDF downloaded — remember to file the official '+m.short+' form from Tribunals Ontario');
  recordNoticeDraft(formKey);
  sendPulse('notice_downloaded');
}
