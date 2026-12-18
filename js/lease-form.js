/* ======================= OFFICIAL STANDARD LEASE (FORM 2229E) ======================= */
// LEASE fills in the government's own PDF (templates/ontario-standard-lease-2229e.pdf); it does not draw a lease.
// Pure part tested in tests/lease-form.test.js; the browser part in tests/e2e/lease-form.spec.js.
//
//   leaseTenants(d,s) ─▶ everyone renting: the applicant, other screened applicants on this lease, typed-in names
//   leaseFormPlan(owner,s,people,measure) ─▶ {values:{field: text|true}, notes:[{title,text}]}
//       text too long for its box is shortened there and goes in full on the attachment (notes), never cut off
//   fillLeaseForm(bytes,values,signing) ─▶ the official PDF, filled (pdf.js writes the fields as an update to the file)
//   buildLeaseAttachment(...) ─▶ second PDF: additional terms, long text and, when signed here, the signing record
const LEASE_TEMPLATE='templates/ontario-standard-lease-2229e.pdf';
const NSF_MAX=20;

/* ---------- people ---------- */
function leadLeaseOf(d,s){ return (d.screenings||[]).find(x=>x.id!==s.id&&((x.agreement||{}).coTenants||[]).includes(s.id))||null; }
function leaseTenants(d,s){
  const ag=s.agreement||{}, a=s.applicant||{}, t=s.tenancyId&&(d.tenancies||[]).find(x=>x.id===s.tenancyId), clean=n=>String(n||'').trim();
  const first=s.leaseOnly?String(a.name||'').split(',').map(clean).filter(Boolean):[clean(a.name)]; // a tenancy added directly holds "A, B"
  const out=first.map((name,i)=>({name, email:i?'':clean(a.email), phone:i?'':clean(a.phone), screeningId:s.leaseOnly?null:s.id}));
  (ag.coTenants||[]).forEach(id=>{ const x=(d.screenings||[]).find(y=>y.id===id), kept=!x&&t&&t.tenants.find(y=>y.screeningId===id), p=x?x.applicant:kept;
    if(p&&clean(p.name)) out.push({name:clean(p.name), email:clean(p.email), phone:clean(p.phone), screeningId:id}); });
  String(ag.additionalTenants||'').split('\n').map(clean).filter(Boolean).forEach(name=>out.push({name, email:'', phone:'', screeningId:null}));
  return out;
}
// Other applicants who can go on this lease: offered a unit, and not on another lease or tenancy.
function leaseCandidates(d,s){
  return (d.screenings||[]).filter(x=>x.id!==s.id&&!x.leaseOnly&&x.applicant&&String(x.applicant.name||'').trim()&&x.decision&&x.decision.choice==='offer'
    &&(!x.tenancyId||x.tenancyId===s.tenancyId)&&!((x.agreement||{}).coTenants||[]).length&&[null,s].includes(leadLeaseOf(d,x)));
}
// Keeps the tenancy in step with the lease: adds new people, removes only people who were taken off this lease.
function syncLeaseTenants(d,s,t){
  const all=leaseTenants(d,s), people=s.leaseOnly?all.filter(p=>p.screeningId):all, ids=people.map(p=>p.screeningId).filter(Boolean);
  if(!s.leaseOnly&&t.tenants[0]&&!t.tenants.some(x=>x.screeningId===s.id)){ const me=t.tenants.find(x=>x.name===people[0].name)||t.tenants[0]; me.screeningId=s.id; } // tenancies made before tenants were linked
  const same=(x,p)=>x.screeningId?x.screeningId===p.screeningId:x.name===p.name;
  t.tenants=t.tenants.filter(x=>!x.screeningId||ids.includes(x.screeningId));
  people.forEach(p=>{ const x=t.tenants.find(y=>same(y,p)); if(x) Object.assign(x,{name:p.name, email:p.email||x.email||'', phone:p.phone||x.phone||''},p.screeningId?{screeningId:p.screeningId}:{}); else if(p.name) t.tenants.push({name:p.name, email:p.email, phone:p.phone, ...(p.screeningId?{screeningId:p.screeningId}:{})}); });
  (d.screenings||[]).forEach(x=>{ if(x.id===s.id||x.id===t.screeningId) return; if(ids.includes(x.id)) x.tenancyId=t.id; else if(x.tenancyId===t.id&&!x.leaseOnly) delete x.tenancyId; });
  return t;
}

/* ---------- one line of text ─▶ the form's separate boxes ---------- */
function splitPersonName(name,last){
  const full=String(name||'').trim().replace(/\s+/g,' '), l=String(last||'').trim();
  if(l&&full.toLowerCase().endsWith(l.toLowerCase())) return {last:full.slice(full.length-l.length), first:full.slice(0,full.length-l.length).trim()};
  if(l) return {last:l, first:full};
  const w=full.split(' '); return w.length>1?{last:w.pop(), first:w.join(' ')}:{last:full, first:''};
}
const ADDR_PARTS=['unit','no','street','city','prov','pc'];
function splitLeaseAddress(line){
  let rest=String(line||'').trim(), pc='', unit='', prov='';
  const z=rest.match(/\b([A-Z]\d[A-Z])[ -]?(\d[A-Z]\d)\b/i); if(z){ pc=(z[1]+' '+z[2]).toUpperCase(); rest=rest.replace(z[0],''); }
  const p=rest.split(',').map(x=>x.trim()).filter(Boolean), rx=/^(?:(?:unit|apt\.?|apartment|suite|#)\s*(\S.*)|((?:basement|main floor|upper|lower|ground floor|second floor).*))$/i;
  const i=p.findIndex(x=>rx.test(x)); if(i>=0){ const m=p[i].match(rx); unit=m[1]||m[2]; p.splice(i,1); }
  let st=(p.shift()||'');
  const tail=st.match(/^(.*\S)\s+(?:unit|apt\.?|apartment|suite|#)\s*(\S+)$/i); if(!unit&&tail){ st=tail[1]; unit=tail[2]; }
  const dash=st.match(/^(\w+)\s*-\s*(\d+\w*\s+.*)$/); if(!unit&&dash){ unit=dash[1]; st=dash[2]; }
  const n=st.match(/^(\d+\S*)\s+(.*)$/);
  const city=p.join(', ').replace(/[\s,]*\b(ON|Ont\.?|Ontario)\s*$/i,()=>{ prov='Ontario'; return ''; }).trim();
  return {unit, no:n?n[1]:'', street:n?n[2]:st, city, prov, pc};
}
// The landlord's corrections to the split count only while the address they were made for is unchanged.
function leaseAddress(line,fix){ const a=splitLeaseAddress(line); return fix&&fix.for===line?Object.assign(a,fix.parts):a; }
function leaseNoticeAddress(owner,s){ return (s.agreement||{}).landlordNoticeAddress||(owner||{}).address||''; }

/* ---------- LEASE data ─▶ form fields ---------- */
// Box sizes in the form: width in points and lines at its 11 pt type; max = the form's own character limit.
const LEASE_BOX=(()=>{ const b={}; const set=(k,w,max,lines)=>{ b[k]={w,max:max||0,lines:lines||1}; };
  set('section1.landlord.instructorInfo.instructorName.instrName',552);
  for(let i=0;i<4;i++){ const k='section1.tenantsnames.tenant'+(i?'['+i+']':'')+'.instructorInfo.instructorName.'; set(k+'instrName',319,50); set(k+'evalName',228,30); }
  [['section2.busUnitNo',192],['section2.busStreetNo',84,6],['section2.busStreetName',282,45],['section2.busCity',282,45],['section2.busPostalCode',84,7],['section2.vehicle',569],
   ['section3.unitNo',84,8],['section3.streetNo',84,6],['section3.streetName',318,45],['section3.city',246,45],['section3.province',192,45],['section3.postalCode',120,10],['section3.question1.email',570],['section3.question2.comment',566],
   ['section5.#subform[2].questionc',566],['section5.#subform[3].questiond',566],
   ['section6.suggestions.service.other.specify',253],['section6.suggestions.service.other[1].specify',253],['section6.suggestions.service.other[2].specify',253],
   ['section6.comment',569,0,8],['section6.comment2',568,0,7],['section7.comment',569,0,5],['section9.comment',569,0,5],['section10.comment',569,0,4]].forEach(x=>set(...x));
  for(const [who,n] of [['landlords',4],['tenants',8]]) for(let i=1;i<=n;i++) set('section17.'+who+'.signature'+i+'.name',228,80);
  return b; })();
function isYes(v){ return v===true||v==='true'||v==='yes'; }
function wrapCount(text,w,measure){
  return String(text).split('\n').reduce((n,para)=>{ let line='', c=1;
    para.split(/\s+/).forEach(word=>{ const next=line?line+' '+word:word; if(line&&measure(next)>w){ c++; line=word; } else line=next; while(measure(line)>w&&line.length>1){ c++; line=line.slice(Math.max(1,Math.floor(line.length*w/measure(line)))); } });
    return n+c; },0);
}
function leaseFormPlan(owner,s,people,measure){
  const o=owner||{}, ag=s.agreement||{}, r=s.rental||{}, m=measure||(t=>t.length*6.2), v={}, notes=[];
  const ymd=d=>String(d||'').slice(0,10).replace(/-/g,'/'), num=n=>Number(n||0).toLocaleString('en-CA',{minimumFractionDigits:2,maximumFractionDigits:2});
  const at=(k,i)=>k+(i?'['+i+']':''), tick=k=>{ v[k]=true; };
  const put=(k,text,title)=>{
    const t=String(text==null?'':text).trim(); if(!t) return;
    const b=LEASE_BOX[k], fits=x=>!b||((!b.max||x.length<=b.max)&&wrapCount(x,b.w-8,m)<=b.lines);
    if(fits(t)){ v[k]=t; return; }
    notes.push({title, text:t});
    const tail=b.max&&b.max<28?'':' (see attachment)'; let cut=t.replace(/\s+/g,' ');
    while(cut&&!fits(cut+tail)) cut=cut.slice(0,-1).trimEnd();
    if(tail&&/\s\S{1,20}$/.test(cut)) cut=cut.replace(/\s+\S*$/,''); // end on a whole word
    v[k]=cut+tail;
  };
  // 1 Parties
  const lands=[o.name,ag.coLandlord].map(x=>String(x||'').trim()).filter(Boolean), tens=people.filter(p=>p.name);
  put('section1.landlord.instructorInfo.instructorName.instrName',lands.join(' and '),'Section 1: landlords');
  tens.slice(0,4).forEach((p,i)=>{ const n=splitPersonName(p.name,(ag.lastNames||{})[p.name]), k=at('section1.tenantsnames.tenant',i)+'.instructorInfo.instructorName.';
    put(k+'instrName',n.last,'Section 1: tenant '+(i+1)+', last name'); put(k+'evalName',n.first,'Section 1: tenant '+(i+1)+', first name'); });
  if(tens.length>4) notes.push({title:'Section 1: more tenants', text:tens.slice(4).map(p=>p.name).join('\n')});
  // 2 Rental unit
  const u=leaseAddress(r.property||'',ag.unitAddr);
  put('section2.busUnitNo',u.unit,'Section 2: unit'); put('section2.busStreetNo',u.no,'Section 2: street number'); put('section2.busStreetName',u.street,'Section 2: street name');
  put('section2.busCity',u.city,'Section 2: city'); v['section2.province']='Ontario'; put('section2.busPostalCode',u.pc,'Section 2: postal code');
  const ps=Number(ag.parkingSpaces||0); put('section2.vehicle',ps?ps+(ps>1?' spaces':' space')+(ag.parkingDescription?': '+ag.parkingDescription:''):'None','Section 2: parking');
  if(ag.condo) tick('section2.#subform.'+(isYes(ag.condo)?'yes':'no'));
  // 3 Contact
  const l=leaseAddress(leaseNoticeAddress(o,s),ag.noticeAddr);
  [['unitNo','unit'],['streetNo','no'],['streetName','street'],['city','city'],['province','prov'],['postalCode','pc']].forEach(([k,p])=>put('section3.'+k,l[p],'Section 3: '+k));
  if(ag.emailNotices){ tick('section3.question1.'+(isYes(ag.emailNotices)?'yes':'no')); if(isYes(ag.emailNotices)) put('section3.question1.email',[o.email].concat(tens.map(p=>p.email)).filter(Boolean).join(', '),'Section 3: email addresses for notices'); }
  const reach=[o.phone,o.email].filter(Boolean).join(', '); tick('section3.question2.'+(reach?'yes':'no')); put('section3.question2.comment',reach,'Section 3: landlord contact');
  // 4 Term
  if(r.moveIn) v['section4.question1.date']=ymd(r.moveIn);
  if(ag.termType==='monthly') tick('section4.question2.choice2'); else { tick('section4.question2.choice1'); if(ag.termEnd) v['section4.question2.date']=ymd(ag.termEnd); }
  // 5 Rent
  const day=parseInt(ag.rentDay,10)||1, suf=day%100>10&&day%100<14?'th':(['th','st','nd','rd'][day%10]||'th'), rent=Number(r.rent||0), park=ps?Number(ag.parkingCost||0):0;
  v['section5.text']=day+suf; tick('section5.month');
  if(rent){ v['section5.Table1.Row1.cost']=num(rent); if(park) v['section5.Table1.Row2.cost']=num(park); v['section5.Table1.Row6.totalcost']=num(rent+park); }
  put('section5.#subform[2].questionc',ag.rentPayableTo||o.name,'Section 5: rent payable to'); put('section5.#subform[3].questiond',ag.rentMethod,'Section 5: payment methods');
  const first=Number(ag.firstRentAmount||0);
  if(first&&rent&&first<rent&&r.moveIn){ const p=partialPeriodEnd(r.moveIn,day); if(p){ v['section5.questione.day']=num(first); v['section5.questione.date']=ymd(ag.firstRentDate||r.moveIn); v['section5.questione.RWFrom']=ymd(r.moveIn); v['section5.questione.RWTO']=ymd(p); } }
  if(Number(ag.nsfCharge)>0) v['section5.questionf.day']=num(Math.min(NSF_MAX,Number(ag.nsfCharge)));
  // 6 Services and utilities
  const sv='section6.suggestions.service.', storage=/^(none|no|n\/a)?$/i.test(String(ag.storageDescription||'').trim())?'':ag.storageDescription;
  [['gas',0],['airConditioning',1]].forEach(([k,i])=>{ if(ag[k]) tick(sv+at(isYes(ag[k])?'yes':'no',i)); });
  tick(sv+at(storage?'yes':'no',2));
  [['laundry',3,1],['guestParking',4,2]].forEach(([k,i,n])=>{ if(!ag[k]) return; tick(sv+at(ag[k]==='no'?'no':'yes',i)); if(ag[k]==='free') tick(sv+'charge'+n); if(ag[k]==='paid') tick(sv+'payperuse'+n); });
  [[ag.otherServices,'other services'],[ag.unitOther,'other spaces']].filter(x=>String(x[0]||'').trim()).forEach(([x,t],i)=>{ put(sv+at('other',i)+'.specify',x,'Section 6: '+t); tick(sv+at('other',i)+'.yes'); });
  if(storage) put('section6.comment','Storage: '+storage,'Section 6: storage');
  ['includesElectricity','includesHeat','includesWater'].forEach((k,i)=>tick('section6.utilities.'+at(ag[k]?'Landlord':'tenant',i)));
  put('section6.comment2',ag.utilityDetails,'Section 6: utilities the tenant pays');
  // 7 to 11
  if(ag.hasDiscount){ tick('section7.question2.c'); put('section7.comment','$'+num(ag.discountAmount)+' per month. '+(ag.discountDescription||''),'Section 7: rent discount'); } else tick('section7.question2.yes');
  if(ag.depositHeld){ tick('section8.question2.c'); v['section8.question2.deposit']=num(ag.depositAmount||rent); } else tick('section8.question2.yes');
  if(ag.keyDeposit){ tick('section9.question2.c'); v['section9.question2.deposit']=num(ag.keyDepositAmount); put('section9.comment',ag.keyDescription,'Section 9: keys'); } else tick('section9.question2.yes');
  tick('section10.question2.Smokingrules');
  put('section10.comment',isYes(ag.smokingAllowed)?'Smoking and vaping are permitted only here: '+(ag.smokingDetails||''):'Smoking and vaping are not permitted anywhere on the property (including balconies, patios, and indoor common areas).','Section 10: smoking rules');
  tick('section11.question2.'+(ag.insuranceRequired?'choice2':'choice1'));
  // 15 Additional terms always go on the attachment, as the form asks
  const terms=[String(ag.additionalTerms||'').trim(),ag.changesNotes?'Changes to the rental unit: '+String(ag.changesNotes).trim():''].filter(Boolean).join('\n');
  tick(terms?'section15.choice1[1]':'section15.choice1'); if(terms) notes.push({title:'Section 15: additional terms', text:terms});
  // 17 Names
  lands.slice(0,4).forEach((n,i)=>put('section17.landlords.signature'+(i+1)+'.name',n,'Section 17: landlord '+(i+1)));
  tens.slice(0,8).forEach((p,i)=>put('section17.tenants.signature'+(i+1)+'.name',p.name,'Section 17: tenant '+(i+1)));
  if(tens.length>8) notes.push({title:'Section 17: more tenants who must sign', text:tens.slice(8).map(p=>p.name).join('\n')});
  return {values:v, notes};
}
// Last day of a partial first month: the day before rent is next due. Null when the first month is a full one.
function partialPeriodEnd(start,day){
  const [y,mo,d]=String(start).split('-').map(Number), due=(yy,mm)=>new Date(Date.UTC(yy,mm,Math.min(day,new Date(Date.UTC(yy,mm+1,0)).getUTCDate())));
  const from=Date.UTC(y,mo-1,d); let n=due(y,mo-1); if(+n===from) return null; if(+n<from) n=due(y,mo);
  return new Date(+n-86400000).toISOString().slice(0,10);
}
// What the form asks that nobody has answered yet. Those boxes stay blank on the PDF; LEASE never guesses them.
function leaseOpenQuestions(owner,s,people){
  const o=owner||{}, ag=s.agreement||{}, r=s.rental||{}, u=leaseAddress(r.property||'',ag.unitAddr), l=leaseAddress(leaseNoticeAddress(o,s),ag.noticeAddr), q=[];
  const need=(ok,sec,t)=>{ if(!ok) q.push({sec,text:t}); };
  need(String(o.name||'').trim(),1,'landlord name'); need(people.some(p=>p.name),1,'tenant name');
  need(u.no&&u.street&&u.city&&u.pc,2,'full address of the unit'); need(ag.condo,2,'is it a condominium');
  need(l.street&&l.city&&l.pc,3,'full landlord address'); need(ag.emailNotices,3,'notices by email');
  need(r.moveIn,4,'start date'); need(ag.termType==='monthly'||ag.termEnd,4,'end date');
  need(Number(r.rent)>0,5,'rent'); need(ag.rentMethod,5,'payment method');
  [['gas','gas'],['airConditioning','air conditioning'],['laundry','laundry'],['guestParking','guest parking']].forEach(([k,t])=>need(ag[k],6,t));
  return q;
}

// Download name: [start date]-[address], e.g. 2027-02-01-45-Demo-Ave-Unit-2-Toronto-ON.pdf
function leaseFileName(s){
  const r=s.rental||{}, addr=String(r.property||'').normalize('NFC').replace(/[^\p{L}\p{M}\p{N}]+/gu,'-').replace(/^-+|-+$/g,'').slice(0,120).replace(/-+$/,'');
  return (/^\d{4}-\d{2}-\d{2}$/.test(r.moveIn||'')?r.moveIn:'no-start-date')+'-'+(addr||'no-address');
}

/* ---------- browser: fill the PDF ---------- */
function leaseFieldKey(name){ return String(name).replace('form1[0].page1[0].body[0].','').replace(/\[0\]/g,''); }
function leaseMeasure(){ const c=document.createElement('canvas').getContext('2d'); c.font='11px Arial, Helvetica, sans-serif'; return t=>c.measureText(t).width; }
function leaseTextImage(text,w,h,size,style,color){ // text the form's own font can't draw, and typed signatures
  const k=4, c=document.createElement('canvas'), g=c.getContext('2d'); c.width=Math.round(w*k); c.height=Math.round(h*k);
  const font=z=>`${style||''} ${z*k}px ${style?'"Times New Roman", serif':'system-ui, "Noto Sans", sans-serif'}`; g.font=font(size);
  const wide=g.measureText(text).width, z=wide>c.width-8*k?size*(c.width-8*k)/wide:size;
  g.font=font(z); g.fillStyle=color||'#1a1a1a'; g.textBaseline='middle'; g.fillText(text,2*k,c.height/2); return c;
}
async function imageFromDataUrl(url){ const i=new Image(); i.src=url; await i.decode(); return i; }
async function fillLeaseForm(bytes,values,signing){
  const lib=await ensurePdfJs(), pdf=await lib.getDocument({data:bytes,isEvalSupported:false}).promise, store=pdf.annotationStorage, left=new Set(Object.keys(values)), sigs=leaseSignatureSlots(signing);
  let n=0;
  // A picture over a box, in PDF points (origin at the bottom left of the page).
  const stamp=async(page,rect,canvas)=>{ const bitmap=await createImageBitmap(canvas); store.setValue('pdfjs_internal_editor_'+n,{annotationType:13, bitmap, bitmapId:'lease_'+(n++), pageIndex:page-1, rect, rotation:0, isSvg:false}); };
  try{
    for(let p=1;p<=pdf.numPages;p++) for(const a of await (await pdf.getPage(p)).getAnnotations()){
      if(!a.fieldName) continue;
      const k=leaseFieldKey(a.fieldName), [x1,y1,x2,y2]=a.rect, sig=sigs[k];
      if(sig&&sig.date) store.setValue(a.id,{value:sig.date});
      if(sig&&sig.party){ const g=sig.party, w=150, h=Math.min(22,y2-y1);
        if(g.method==='drawn'){ const im=await imageFromDataUrl(g.image), c=document.createElement('canvas'); c.width=im.width; c.height=im.height; c.getContext('2d').drawImage(im,0,0); const iw=Math.min(w,h*im.width/im.height); await stamp(p,[x1+45,y1+1,x1+45+iw,y1+1+h],c); }
        else await stamp(p,[x1+45,y1+1,x1+45+w,y1+1+h],leaseTextImage(g.typed||g.name,w,h,15,'italic')); }
      if(!(k in values)) continue;
      left.delete(k); const t=values[k];
      if(typeof t==='string'&&needsUnicode(pdfPunct(t))) await stamp(p,[x1,y1,x2,Math.min(y2,y1+15)],leaseTextImage(t.replace(/\n/g,' '),x2-x1,Math.min(15,y2-y1),11,'','#0000ff'));
      else store.setValue(a.id,{value:typeof t==='string'?pdfPunct(t):t});
    }
    if(left.size) throw new Error('The official form has changed: no field for '+[...left].join(', '));
    return await pdf.saveDocument();
  } finally { pdf.destroy(); }
}
function leaseSignatureSlots(signing){
  const out={}; if(!signing) return out; const n={landlords:0,tenants:0}, p2=x=>String(x).padStart(2,'0');
  signing.parties.forEach(p=>{ const who=/landlord/i.test(p.role)?'landlords':'tenants', k='section17.'+who+'.signature'+(++n[who])+'.';
    if(!p.signedAt) return; const d=new Date(p.signedAt); out[k+'signature']={party:p}; out[k+'date']={date:d.getFullYear()+'/'+p2(d.getMonth()+1)+'/'+p2(d.getDate())}; });
  return out;
}

/* ---------- browser: the attachment ---------- */
// Plain pages: text only between the margins, nothing in the header, only the page number in the footer.
function buildLeaseAttachment(owner,s,people,notes,signing,formSha){
  if(!notes.length&&!signing) return null;
  const J=window.jspdf&&window.jspdf.jsPDF; if(!J) throw new Error('PDF library did not load (offline?).');
  const doc=new J({unit:'pt',format:'letter'}), L=60, R=552, TOP=60, BOTTOM=720; let y=TOP, uni=null;
  const font=(z,st,c,f)=>{ doc.setFont(f||'helvetica',st||'normal'); doc.setFontSize(z); doc.setTextColor(...(c||[24,28,34])); };
  const room=h=>{ if(y+h>BOTTOM){ doc.addPage(); y=TOP; } };
  // Wrapped in the font that draws it. 4 pt spare: jsPDF measures with kerning but draws without.
  const wrap=(t,z,st,f)=>{ font(z,st,null,f); return String(t).split('\n').flatMap(p=>{ const c=pdfPunct(p); if(!needsUnicode(c)) return doc.splitTextToSize(c,R-L-4); uni=uni||canvasTextRender(); return pdfWrap(c,R-L-4,z,/bold/.test(st||''),uni.measure); }); };
  const para=(t,z,st,c,f,after)=>{ wrap(t,z,st,f).forEach(l=>{ room(z*1.35); font(z,st,c,f); doc.text(l,L,y+z); y+=z*1.35; }); y+=after==null?6:after; };
  const head=t=>{ room(60); y+=10; doc.setDrawColor(22,58,99); doc.setLineWidth(0.8); doc.line(L,y,R,y); y+=8; para(t,12,'bold',[22,58,99],null,4); };
  const lands=[(owner||{}).name,(s.agreement||{}).coLandlord].filter(Boolean).join(' and ');
  para('Attachment to the Residential Tenancy Agreement',17,'bold',[22,58,99],null,8);
  para('Form 2229E (Ontario Standard Form of Lease)',10); para('Landlord: '+lands,10,null,null,null,2); para('Tenant: '+people.map(p=>p.name).join(', '),10,null,null,null,2);
  para('Rental unit: '+((s.rental||{}).property||''),10,null,null,null,2); if((s.rental||{}).moveIn) para('Tenancy starts: '+s.rental.moveIn.replace(/-/g,'/'),10);
  notes.forEach(n=>{ head(n.title); n.text.split('\n').map(x=>x.trim()).filter(Boolean).forEach(t=>para(t,10.5)); });
  if(!signing){ head('Initials'); [...[(owner||{}).name,(s.agreement||{}).coLandlord].filter(Boolean),...people.map(p=>p.name)].forEach(n=>{ const ls=wrap(n,10).slice(0,2); room(34); y+=14; doc.setDrawColor(24,28,34); doc.setLineWidth(0.6); doc.line(L,y+10,L+70,y+10); font(10); ls.forEach((l,i)=>doc.text(l,L+84,y+9+i*13)); y+=ls.length*13+4; }); }
  else {
    if(notes.length){ doc.addPage(); y=TOP; }
    head('Electronic signing record');
    signingRecordLines(signing).forEach(l=>/^[0-9a-f]{64}$/.test(l)?para(l,9,null,null,'courier'):para(l,10));
    para('SHA-256 of the signed form (the first PDF):',10,null,null,null,2); para(formSha,9,null,null,'courier');
    signing.parties.forEach(p=>{ if(!p.signedAt) return; room(64); y+=6;
      if(p.method==='drawn') doc.addImage(p.image,'PNG',L,y,140,28); else { font(17,'italic',null,'times'); doc.text(pdfPunct(p.typed||p.name),L,y+22); }
      y+=32; doc.setDrawColor(24,28,34); doc.setLineWidth(0.6); doc.line(L,y,L+250,y); y+=3; para(p.role+': '+p.name,9); });
  }
  const total=doc.getNumberOfPages(); for(let p=1;p<=total;p++){ doc.setPage(p); font(8.5,null,[88,94,104]); doc.text('Page '+p+' of '+total,306,752,{align:'center'}); }
  return doc.output('arraybuffer');
}
// ─▶ {form: bytes, attachment: bytes|null, sha: hex|''}
async function generateLease(owner,s,people,signing){
  const res=await fetch(LEASE_TEMPLATE); if(!res.ok) throw new Error('Could not load the official lease form. Check your connection and try again.');
  const plan=leaseFormPlan(owner,s,people,leaseMeasure());
  const form=await fillLeaseForm(new Uint8Array(await res.arrayBuffer()),plan.values,signing);
  const sha=signing?await bytesSha256(esignCrypto(),form):'';
  return {form, sha, attachment:buildLeaseAttachment(owner,s,people,plan.notes,signing,sha)};
}

if (typeof module !== 'undefined' && module.exports) module.exports = { LEASE_BOX, leaseTenants, leaseCandidates, leadLeaseOf, syncLeaseTenants, splitPersonName, splitLeaseAddress, leaseAddress, leaseFormPlan, leaseOpenQuestions, leaseFileName, partialPeriodEnd, leaseFieldKey, leaseSignatureSlots, wrapCount };
