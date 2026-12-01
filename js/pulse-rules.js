/* ---------- usage pulse ---------- */
// Anonymous aggregate counts (issue #3). Only {event, answer} is ever sent: never a name, score, file or id.
const PULSE_EVENTS=['report_downloaded','lease_downloaded','notice_downloaded'];
const PULSE_ANSWERS=['replaced_paid','alongside_paid','no_paid_planned'];
function pulsePayload(enabled, event, answer){
  if(!enabled || !PULSE_EVENTS.includes(event)) return null;
  if(answer===undefined) return {event};
  if(event!=='report_downloaded' || !PULSE_ANSWERS.includes(answer)) return null;
  return {event, answer};
}
/* ---------- end usage pulse ---------- */

// Node tests load this file directly; in the browser `module` is undefined and this line does nothing.
if (typeof module !== 'undefined' && module.exports) module.exports = { PULSE_EVENTS, PULSE_ANSWERS, pulsePayload };
