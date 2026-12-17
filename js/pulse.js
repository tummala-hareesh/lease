function pulseOn(){ return !(data.settings && data.settings.pulse===false); }
function setPulse(on){ if(!data.settings) data.settings={}; data.settings.pulse=!!on; save(); if(!on) closePulse(); toast(on?'Anonymous usage counts on':'Anonymous usage counts off'); }
function sendPulse(event, answer){
  try{
    if(!/^https?:$/.test(location.protocol)) return;
    const p=pulsePayload(pulseOn(), event, answer); if(!p) return;
    fetch('/api/pulse',{method:'POST',keepalive:true,headers:{'Content-Type':'application/json'},body:JSON.stringify(p)}).catch(()=>{});
  }catch(e){}
}
function closePulse(){ const el=document.getElementById('pulse'); if(el) el.remove(); }
function askPulse(s){
  if(!s || s.pulseAsked || !pulseOn()) return;
  s.pulseAsked=true; save(); closePulse();
  const el=document.createElement('div'); el.id='pulse'; el.className='pulse noprint'; el.setAttribute('role','dialog'); el.setAttribute('aria-label','Quick anonymous question');
  el.innerHTML=`<div class="sec-no">Quick, anonymous</div>
    <p class="pulse-q">Did this report replace a paid screening check?</p>
    <div class="pulse-b">
      <button class="small" data-onclick="answerPulse('replaced_paid')">Yes, I skipped a paid check</button>
      <button class="small" data-onclick="answerPulse('alongside_paid')">I'm paying for one too</button>
      <button class="small" data-onclick="answerPulse('no_paid_planned')">I wasn't going to pay</button>
      <button class="small" style="border-color:var(--line);color:var(--muted)" data-onclick="closePulse()">Skip</button>
    </div>
    <p class="hint" style="margin:8px 0 0">Only this answer and a monthly count are sent. No applicant or personal data.</p>`;
  document.body.appendChild(el);
}
function answerPulse(a){ sendPulse('report_downloaded', a); closePulse(); toast('Thanks, noted'); }
