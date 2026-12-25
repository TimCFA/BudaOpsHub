// ===== PHONES LOCKED OUT AFTER WRONG PINS (Tim, Dec 24 2026: "Are there
// security protocols built in to prevent hackers from spamming the pin", then
// "Yes, and an ability for a director or admin to excuse a phones lockout") =====
// The rules are the server's (sign_in_guard.py). Here, for a director signed
// in and the Admin Team (never the shared manager PIN; /api/manager/locks
// says 403):
//   - Manage → Team and sign-in, on top of the Sign-in card: each phone
//     waiting now, the code on its own screen, and "Let them try again"
//     (lkHtml, drawn by sign-in.js siRenderSettings);
//   - Needs you: a phone locked out a while, and in red someone who keeps
//     guessing (lkNeedsYou, from `signin` on /api/home/lines). Never Home.
// English only (Manage).
let lkData = null;            // {phones, alert}, or null when not theirs or not read yet
let lkAt = 0;
let lkMore = false;            // the phones that tried only once, unfolded
let lkHidden = false;         // not theirs to see (403)
let lkRead = null;            // the Home read lkDone goes with
const lkDone = new Set();     // let go on this device since Home's lines were read

function lkTime(sec){
  const zone = {timeZone: 'America/Chicago'}, d = new Date(sec * 1000), day = x => x.toLocaleDateString('en-US', zone);
  const clock = d.toLocaleTimeString('en-US', {...zone, hour: 'numeric', minute: '2-digit'}), now = new Date();
  if(day(d) === day(now)) return clock;
  return d > now ? `${clock} tomorrow` : `${clock} yesterday`;
}
function lkWho(p){ return p.name ? `${p.name}’s ${p.kind}` : `${/^(iP|A)/.test(p.kind) ? 'An' : 'A'} ${p.kind} nobody has signed in on`; }
function lkWhy(p){ return p.wrong ? lkTries(p.wrong) : 'Held because of wrong PINs on other phones'; }
function lkTries(n){ return `${n} wrong ${n === 1 ? 'PIN' : 'PINs'}`; }

async function lkLoad(force){
  if(lkHidden || (!force && Date.now() - lkAt < 15000)) return;
  lkAt = Date.now();
  try{
    const res = await fetch(`${API_BASE}/api/manager/locks`, {credentials: 'same-origin', cache: 'no-store'});
    if(res.status === 403) lkHidden = true;
    if(!res.ok) return;
    lkData = await res.json();
    if(typeof siRenderSettings === 'function') siRenderSettings();
  }catch(e){ /* shown at the next look */ }
}
async function lkPost(body){
  if(typeof vaActive === 'function' && vaActive()){ showToast('View as: a look only. Nothing changes.'); return false; }
  try{
    const res = await fetch(`${API_BASE}/api/manager/locks`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const data = await res.json().catch(() => ({}));
    if(!res.ok){ showToast(data.error || 'Not saved. Try again.'); lkLoad(true); return false; }
    lkData = data; lkAt = Date.now();
    siRenderSettings();
    return true;
  }catch(e){ showToast('No signal. Try again.'); return false; }
}

function lkHtml(){
  lkLoad();
  if(lkHidden || !lkData) return '';
  const icon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const a = lkData.alert, phones = lkData.phones || [];
  // Someone guessing looks like a new phone every time: those that tried only once fold away.
  const once = phones.filter(p => !p.back), shown = lkMore || phones.length <= 3 ? phones : phones.filter(p => p.back);
  return `<h4>Locked out after wrong PINs</h4>
    ${a ? `<div class="lk-alert"><p><b>Someone keeps guessing PINs</b>${lkTries(a.n)} since ${escapeHtml(lkTime(a.since))}. The hub is slowing them down. If nobody on the team is having trouble, change the manager and director PINs to longer ones.</p><button type="button" class="si-dev-del si-dev-pick" data-lk-seen>Got it</button></div>` : ''}
    ${phones.length ? `<p class="dir-note">Match the code on the phone’s screen before you let it try again.</p>
    <ul class="si-devs">${shown.map(p => `<li class="si-dev lk-row"><i class="si-dev-ic">${icon}</i><span class="si-dev-main"><b>${escapeHtml(lkWho(p))}</b><small>${lkWhy(p)} · locked until ${escapeHtml(lkTime(p.until))}</small></span><span class="lk-code"><small>Code</small>${escapeHtml(p.code)}</span><button type="button" class="si-dev-del si-dev-pick" data-lk-free="${escapeHtml(p.id)}">Let them try again</button></li>`).join('')}</ul>${shown.length < phones.length ? `<p class="dir-note lk-none">${once.length} more tried only once. If the code isn’t here, have them tap Try again and type their PIN once more. <button type="button" class="ld-link" data-lk-again>Check again</button> <button type="button" class="ld-link" data-lk-more>Show them</button></p>` : ''}`
    : `<p class="dir-note lk-none">No phone is locked out. <button type="button" class="ld-link" data-lk-again>Check again</button></p>`}`;
}

function lkOpen(){
  if(typeof launchShowTab === 'function') launchShowTab('manage');
  if(typeof manageShowTab === 'function') manageShowTab('directors', 'replace');
  lkLoad(true).then(() => { const c = document.getElementById('signInCard'); if(c) c.scrollIntoView({block: 'start'}); });
}
function lkNeedsYou(){
  const d = typeof hlGet === 'function' ? hlGet() : null, s = d && d.signin;
  if(d !== lkRead){ lkRead = d; lkDone.clear(); }
  if(!s) return [];
  const out = [], phones = (s.phones || []).filter(p => !lkDone.has(p.id) && p.until * 1000 > Date.now());
  if(s.alert && !lkDone.has('alert')) out.push({now: true, label: 'Sign-in', what: 'Someone keeps guessing PINs', meta: `${lkTries(s.alert.n)} since ${lkTime(s.alert.since)}`, go: 'signin:alert', tag: '', open: lkOpen});
  if(phones.length === 1) out.push({now: false, label: 'Sign-in', what: `${lkWho(phones[0])} is locked out`, meta: `Code ${phones[0].code} · until ${lkTime(phones[0].until)}`, go: 'signin:phones', tag: '', open: lkOpen});
  else if(phones.length) out.push({now: false, label: 'Sign-in', what: `${phones.length} phones are locked out`, meta: 'After wrong PINs', go: 'signin:phones', tag: '', open: lkOpen});
  return out;
}
window.lkNeedsYou = lkNeedsYou;

document.addEventListener('click', async e => {
  if(e.target.closest('[data-manage-go="directors"]') || e.target.closest('[data-lk-again]')){ lkLoad(true); return; }
  if(e.target.closest('[data-lk-more]')){ lkMore = true; siRenderSettings(); return; }
  if(e.target.closest('[data-lk-seen]')){ if(await lkPost({seen: true})) lkDone.add('alert'); return; }
  const b = e.target.closest('[data-lk-free]');
  if(!b) return;
  const p = ((lkData || {}).phones || []).find(x => x.id === b.dataset.lkFree);
  if(!p) return;
  if(!(await hubConfirm({title: 'Let this phone try again?', body: `${lkWho(p)}, code ${p.code}. Only if someone on the team is holding it and the code matches. Its wrong PINs start over.`, ok: 'Let them try again'}))) return;
  if(await lkPost({id: p.id})){ lkDone.add(p.id); showToast('That phone can try again'); }
});
