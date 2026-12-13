/* ======================= DOCUMENT RISK CHECK ======================= */
// Evidence-linked signals → points → band (decision D4). Pure; tested in tests/risk.test.js. Runs on this device only.
//   signals: each has fixed points, a title, the evidence read from the documents, and an official source link
//            where one exists. Bands: <3 low · 3–7 medium · ≥8 high. Same rules for every applicant.
// Wording: things to verify with the applicant. A signal is not proof; documents can be misread.
//   completeness: missing or out-of-date evidence (e.g. an expired ID: ask for a current one), 0 points (ADR-004).
const RISK_VERSION='2026-12';
// Every signal id assessRisk can raise (retention keeps which fired and which did not: ADR-005 5h).
const RISK_RULE_IDS=['file_edited','file_unusual','name_mismatch','name_partial','payslip_math','payslip_rates','payslip_other','mrz_failed',
  'employer_mismatch','net_not_deposited','no_payroll_deposits','salary_gap','credit_old','credit_edited','credit_unusual'];
const CRA_CPP='https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/canada-pension-plan-cpp/cpp-contribution-rates-maximums-exemptions.html';
const CRA_EI='https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/payroll/payroll-deductions-contributions/employment-insurance-ei/ei-premium-rates-maximums.html';
const RISK_DOC={id:'Photo ID',paystub:'Paystub',noa:'Notice of Assessment',t4:'T4',letter:'Employment letter',credit:'Credit report',bank:'Bank statement',lease:'Previous lease'};
function bandFor(score){ return score>=8?'high':score>=3?'medium':'low'; }
function rkMoney(n){ return '$'+Number(n).toLocaleString('en-CA',{maximumFractionDigits:2}); }
function assessRisk(s,h){
  const docs=s.docs||[], out=[]; const app=(s.applicant&&s.applicant.name)||'';
  const add=(id,points,title,evidence,source,docIds)=>out.push({id,points,title,evidence,source:source||null,docIds:docIds||[]});
  const completeness=[]; // ADR-004: things still to collect. 0 points; they never raise the band.
  const label=d=>(RISK_DOC[d.type]||'Document')+' "'+d.fileName+'"';
  for(const d of docs){
    if(d.type==='other') continue;
    const fl=d.auth&&(d.auth.flags||[]).filter(x=>x.level!=='info').map(x=>x.title).join('; ');
    if(d.auth&&d.auth.tier==='high') add('file_edited',5,label(d)+': the file shows signs of editing',fl,{label:'File metadata (producer, edit history)'},[d.id]);
    else if(d.auth&&d.auth.tier==='warn') add('file_unusual',2,label(d)+': unusual file history',fl,{label:'File metadata (producer, edit history)'},[d.id]);
    const nm=d.f&&(d.f.name||d.f.employee||d.f.tenant);
    if(nm&&app&&h.nameMatch){ const r=h.nameMatch(app,nm);
      if(r==='mismatch') add('name_mismatch',4,label(d)+': name does not match the application','Document says "'+nm+'"; application says "'+app+'".',null,[d.id]);
      else if(r==='partial') add('name_partial',1,label(d)+': name only partly matches','Document says "'+nm+'"; application says "'+app+'".',null,[d.id]); }
    if(d.type==='paystub'){
      const notes=d.notes||[]; const bad=notes.filter(n=>n.lvl==='bad'), warn=notes.filter(n=>n.lvl==='warn');
      if(bad.length) add('payslip_math',Math.min(6,3*bad.length),label(d)+': the numbers on the payslip do not add up',bad.map(n=>n.txt).join(' '),null,[d.id]);
      let wp=0;
      for(const n of warn){ if(wp>=3) break; wp++;
        if(/\bCPP\b/.test(n.txt)) add('payslip_rates',1,label(d)+': CPP deduction is off the 2026 rate',n.txt,{label:'CRA: CPP contribution rates',url:CRA_CPP},[d.id]);
        else if(/\bEI\b/.test(n.txt)) add('payslip_rates',1,label(d)+': EI deduction is off the 2026 rate',n.txt,{label:'CRA: EI premium rates',url:CRA_EI},[d.id]);
        else add('payslip_other',1,label(d)+': a figure looks inconsistent',n.txt,null,[d.id]); }
    }
  }
  const by=t=>docs.filter(d=>d.type===t);
  const id=by('id')[0];
  if(id&&id.f){
    if(id.f.mrzValid===false) add('mrz_failed',5,label(id)+': machine-readable zone fails its check digits','Check digits on the bottom lines do not compute. Usually a misread photo or an altered document: ask to see the original.',{label:'ICAO Doc 9303 check digits',url:'https://www.icao.int/publications/pages/publication.aspx?docnum=9303'},[id.id]);
    if(id.f.expiry&&id.f.expiry<h.today) completeness.push({id:'id_expired',points:0,title:'Ask for a current ID: '+label(id)+' has expired',evidence:'Expiry date read: '+id.f.expiry+'.',docIds:[id.id]});
  }
  const ps=by('paystub'), lt=by('letter')[0], bk=by('bank')[0];
  if(lt&&ps.length&&h.orgSame&&h.orgSame(lt.f.employer,ps[0].f.employer)===false) add('employer_mismatch',3,'Employer differs between the letter and the paystub','Letter: "'+lt.f.employer+'"; paystub: "'+ps[0].f.employer+'".',null,[lt.id,ps[0].id]);
  if(bk&&ps.length){
    const nets=ps.map(d=>d.f.net).filter(Boolean), pay=(bk.f&&bk.f.payroll)||[];
    if(nets.length&&pay.length&&!nets.some(n=>pay.some(p=>Math.abs(p.amt-n)/n<0.03)))
      add('net_not_deposited',3,'Paystub net pay does not appear in the bank deposits','Paystub net: '+nets.map(rkMoney).join(', ')+'. Payroll deposits on the statement: '+[...new Set(pay.map(p=>p.amt))].slice(0,6).map(rkMoney).join(', ')+'.',null,[bk.id].concat(ps.map(d=>d.id)));
    else if(nets.length&&!pay.length) add('no_payroll_deposits',1,'Bank statement shows no payroll deposits to compare','No deposit on the statement looks like pay.',null,[bk.id]);
  }
  if(lt&&lt.f&&lt.f.annual){ const m=ps.filter(d=>d.f.monthly); if(m.length){ const pa=m.reduce((a,d)=>a+d.f.monthly,0)/m.length*12; if(Math.abs(lt.f.annual-pa)/pa>0.2)
    add('salary_gap',2,'Salary on the letter differs from the paystubs by more than 20%','Letter: '+rkMoney(lt.f.annual)+' a year; paystubs pace: about '+rkMoney(Math.round(pa))+' a year.',null,[lt.id]); } }
  const cr=by('credit')[0];
  if(cr&&cr.f&&cr.f.reportDate&&(Date.parse(h.today)-Date.parse(cr.f.reportDate))/86400000>30) add('credit_old',1,'Credit report is more than 30 days old','Report date: '+cr.f.reportDate+'.',null,[cr.id]);
  if(s.docCheck&&!h.sourceVerified){
    const fl=(s.docCheck.findings||[]).filter(x=>x.level!=='info').map(x=>x.title).join('; ');
    if(s.docCheck.tier==='high') add('credit_edited',5,'Credit report "'+(s.docCheck.fileName||'')+'": signs of editing',fl,{label:'File metadata (producer, edit history)'});
    else if(s.docCheck.tier==='warn') add('credit_unusual',2,'Credit report "'+(s.docCheck.fileName||'')+'": unusual file history',fl,{label:'File metadata (producer, edit history)'});
  }
  const score=out.reduce((a,x)=>a+x.points,0);
  const assessed=docs.some(d=>d.type!=='other')||!!s.docCheck;
  const band=assessed?bandFor(score):'none';
  const summary=band==='none'?'No documents to check yet.':band==='low'?'Nothing notable in the documents. Still verify income and identity as usual.'
    :'Verify these points with the applicant before deciding. A signal is not proof: photos and scans can be misread.';
  return {version:RISK_VERSION, score, band, signals:out.sort((a,b)=>b.points-a.points), completeness, summary};
}

if (typeof module !== 'undefined' && module.exports) module.exports = { RISK_VERSION, RISK_RULE_IDS, bandFor, assessRisk };
