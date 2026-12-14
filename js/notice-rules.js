/* ---------- notice rules ---------- */
// Pure date and money rules for LTB notices. Tested in tests/notice-rules.test.js.
// Bill 60 (Fighting Delays, Building Faster Act, 2025) changed these for notices given on or after 2026-09-21.
const BILL60_DATE='2026-09-21';
function addDays(dateISO, n){ const d=new Date(dateISO+'T00:00:00Z'); d.setUTCDate(d.getUTCDate()+n); return d.toISOString().slice(0,10); }
function daysBetween(fromISO, toISO){ return Math.round((Date.parse(toISO+'T00:00:00Z')-Date.parse(fromISO+'T00:00:00Z'))/86400000); }
// N4 (non-payment): 7 days for every tenancy from Bill 60; before it, 14 days for monthly/yearly tenancies.
function n4Days(noticeDate){ return noticeDate&&noticeDate<BILL60_DATE?14:7; }
function n4TermDate(noticeDate){ return noticeDate?addDays(noticeDate,n4Days(noticeDate)):''; }
// N12: at least 60 days' notice, ending on the last day of a rental period.
function n12MinTermDate(noticeDate){ return noticeDate?addDays(noticeDate,60):''; }
// N12 compensation: one month's rent, except an own-use N12 (landlord or family) given on/after Bill 60
// with a termination date at least 120 days after the notice. A purchaser's N12 always needs it.
function n12Compensation({noticeDate, termDate, who}){
  const days=noticeDate?(termDate?daysBetween(noticeDate,termDate):60):0;
  const tooEarly=!!(noticeDate&&termDate&&days<60);
  if(who==='purchaser') return {required:true, days, tooEarly, reason:'A purchaser\'s N12 always needs one month\'s rent compensation.'};
  if(noticeDate&&noticeDate<BILL60_DATE) return {required:true, days, tooEarly, reason:'Notices given before Sept 21, 2026 always needed one month\'s rent compensation.'};
  if(days>=120) return {required:false, days, tooEarly, reason:'No compensation needed: own-use notice with at least 120 days\' notice (Bill 60).'};
  return {required:true, days, tooEarly, reason:'Under 120 days\' notice, so one month\'s rent compensation is required. Give at least 120 days and no compensation is needed.'};
}
// LTB forms. Source: Tribunals Ontario operational update, 2026-09-21
// https://tribunalsontario.ca/2026/09/21/ltb-operational-update-legislative-changes-at-the-landlord-and-tenant-board-effective-september-21-2026/
// "Previous versions of these forms will no longer be accepted as of November 30, 2026." N4 was re-issued the same day.
const FORMS_CUTOVER_DATE='2026-11-30';
const RULES_CHECKED_ON='2026-12-01';
const FORMS_UPDATED_SEP21=['N4','N5','N6','N8','N12','N13','L1','L2','L9','L10','T5'];
function formUpdatedSep21(short){ return FORMS_UPDATED_SEP21.includes(short); }
// Persistent late payment (same update): rent received more than 7 days after the due date,
// at least 3 times within a 6-month period. Unpaid periods are arrears (N4), not late payments.
function addMonths(dateISO,n){ const d=new Date(dateISO+'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth()+n); return d.toISOString().slice(0,10); }
function persistentLate(rows){
  const late=(rows||[]).filter(r=>r.due&&r.paidOn&&daysBetween(r.due,r.paidOn)>7)
    .map(r=>({due:r.due, paidOn:r.paidOn, daysLate:daysBetween(r.due,r.paidOn)})).sort((a,b)=>a.due<b.due?-1:1);
  let maxInSixMonths=0;
  for(const a of late){ const end=addMonths(a.due,6); maxInSixMonths=Math.max(maxInSixMonths, late.filter(b=>b.due>=a.due&&b.due<end).length); }
  return {late, maxInSixMonths, meets:maxInSixMonths>=3};
}
/* ---------- end notice rules ---------- */

// Node tests load this file directly; in the browser `module` is undefined and this line does nothing.
if (typeof module !== 'undefined' && module.exports) module.exports = { BILL60_DATE, addDays, daysBetween, n4Days, n4TermDate, n12MinTermDate, n12Compensation, FORMS_CUTOVER_DATE, RULES_CHECKED_ON, FORMS_UPDATED_SEP21, formUpdatedSep21, persistentLate };
