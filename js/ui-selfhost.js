/* ======================= UI: SELF-HOST SERVER SETTING (B12) ======================= */
/* ADR-001 item 6: opt-in. data.settings.selfhost = {on, url, token}; off by default, saved with the other settings (and
   so in backups). selfHostTarget() is what the screening flow asks: {url, token} only when on with a valid address,
   else null (read in this browser). Test connection calls GET /health through js/selfhost-client.js. */
function selfHostSettings(){
  const s=(data.settings&&data.settings.selfhost)||{};
  return {on:s.on===true, url:typeof s.url==='string'?s.url:'', token:typeof s.token==='string'?s.token:''};
}
function selfHostPageProtocol(){ return (typeof location!=='undefined'&&location&&location.protocol)||undefined; }
function selfHostTarget(){
  const s=selfHostSettings(); if(!s.on) return null;
  const c=LeaseSelfHost.checkUrl(s.url, selfHostPageProtocol());
  return c.ok?{url:c.url, token:s.token}:null;
}
const SELFHOST_DEFAULT_URL='http://localhost:8000';
// The ON | OFF switch (Documents step and Settings). ON without an address uses this computer, then tests the connection.
function setFraudCheck(on){
  if(on&&!selfHostSettings().url) setSelfHost('url',SELFHOST_DEFAULT_URL);
  setSelfHost('on',on); render();
  if(on) return testSelfHost();
}
function fraudCheckSwitchHtml(inSettings){
  const s=selfHostSettings(), t=s.on&&!inSettings?ui.selfHostTest:null; // Settings shows the test under its own button
  const line=!s.on?'Off: files are read and checked in this browser.'
    :`On: files are read by the service at ${esc(s.url)}, then LEASE's document checks run here.`;
  const state=!t?'':t.state==='testing'?' Connecting...':t.state==='error'?` <b style="color:var(--red)">Not connected.</b> ${esc(t.message)} Until then, files are read in this browser.`
    :` <b style="color:var(--green)">Connected${t.engine?' · photos read by '+esc(t.engine):''}.</b>`;
  return `<div class="fraud-sw"><div><b>Local fraud check</b><p class="hint" role="status" style="margin:2px 0 0">${line}${state}</p></div>
    <span class="sw" role="group" aria-label="Local fraud check"><button class="sw-on ${s.on?'on':''}" aria-pressed="${s.on}" data-onclick="setFraudCheck(true)">On</button><button class="sw-off ${s.on?'':'on'}" aria-pressed="${!s.on}" data-onclick="setFraudCheck(false)">Off</button></span></div>`;
}
function setSelfHost(k,v){
  if(!data.settings) data.settings={};
  const s=selfHostSettings();
  if(k==='on') s.on=!!v;
  else if(k==='url'||k==='token') s[k]=String(v==null?'':v).trim().slice(0,300);
  else return;
  data.settings.selfhost=s; ui.selfHostTest=null; save();
  if(ui.view==='settings') renderList();
}
async function testSelfHost(){
  const s=selfHostSettings();
  const show=()=>{ if(ui.view==='settings') renderList(); else if(ui.view==='edit'&&ui.step===2) render(); };
  ui.selfHostTest={state:'testing'}; show();
  try{
    const h=await LeaseSelfHost.health(s.url, {token:s.token});
    ui.selfHostTest={state:'ok', ruleset:h.rulesetVersion, engine:h.ocrEngine||''};
  }catch(e){ ui.selfHostTest={state:'error', message:(e&&e.message)||'The connection test failed.'}; }
  show();
}
function selfHostTestHtml(){
  const t=ui.selfHostTest; if(!t) return '';
  if(t.state==='testing') return `<p class="hint" role="status" style="margin:6px 0 0">Testing the connection...</p>`;
  if(t.state==='error') return `<p class="hint" role="status" style="margin:6px 0 0;color:var(--red)">${esc(t.message)}</p>`;
  const same=t.ruleset===RULESET_VERSION;
  return `<p class="hint" role="status" style="margin:6px 0 0;color:var(--green)">Connected${t.engine?' · photos read by '+esc(t.engine):''} · server rules ${esc(t.ruleset)}${same?'':` (this app: ${esc(RULESET_VERSION)}; results can differ until both are updated)`}</p>`;
}
function selfHostPanelHtml(){
  const s=selfHostSettings();
  const c=s.url?LeaseSelfHost.checkUrl(s.url, selfHostPageProtocol()):null;
  const open=s.on||!!s.url;
  return `<details class="panel" id="selfhost"${open?' open':''}>
    <summary class="panel-sum"><span class="panel-h">Local fraud check</span> <span class="hint">· optional: your own LEASE service reads the documents (self-host server)</span></summary>
    <p class="hint" style="margin:8px 0">If you run the LEASE self-host server (see selfhost/README.md), LEASE can send an applicant's documents to it to be read, instead of reading them in this browser. They go only to the address below; LEASE has no server that sees them. When this is on, each document you add to a screening is read by your server; the checks then run in this browser, the same way for every applicant. If your server cannot be reached, the document is read in this browser instead and you are told.</p>
    ${fraudCheckSwitchHtml(true)}
    <div class="field" style="margin-top:8px"><label for="sh-url">Server address</label><input id="sh-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="http://localhost:8000" value="${esc(s.url)}" data-onchange="setSelfHost('url',this.value)"></div>
    ${c&&!c.ok?`<p class="hint" role="alert" style="margin:0 0 8px;color:var(--red)">${esc(c.error)}</p>`:''}
    <div class="field"><label for="sh-token">Access token (optional)</label><input id="sh-token" type="password" autocomplete="off" value="${esc(s.token)}" data-onchange="setSelfHost('token',this.value)"></div>
    <p class="hint" style="margin:0 0 8px">Only if the server sets LEASE_SELFHOST_TOKEN. It is saved in this browser and in your backups.</p>
    <button class="small" data-onclick="testSelfHost()" ${c&&c.ok?'':'disabled'}>Test connection</button>
    ${selfHostTestHtml()}</details>`;
}
