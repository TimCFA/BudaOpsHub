// ===== EMERGENCY CHANGE ORDERS (Tim, Dec 14 2026) =====
// "Team leads ... should have a small request button if we are short on
// change fund and need an emergency order." The ordering itself moved to
// Admin → Change Fund (safe-order.js renderSafeOrder); a Team Lead's Safe
// Count page keeps one card at its top (renderSafeOrderStatus) with the
// order on its way and, here, the ask:
//  - nothing asked: one small line, "Short on change? Ask for an emergency
//    order", which opens what's short (chips, optional) and a line of note;
//  - asked: who asked and when, "The Admin Team has it", and Take it back
//    for the one who asked (one ask stands at a time, so a second leader
//    sees the first and doesn't send another);
//  - answered lately: ordered (the card above then shows it on its way), or
//    handled another way with the Admin Team's line.
// The ones who order (a director, the manager PIN, the Admin Team; server
// change_fund_api.py `keeper`) see an open ask in red first on Needs you
// (needs-you.js) and on Admin → Change Fund, with Place an order (the
// order form below, which answers it when saved) or Handled another way.
// Not on Home (Tim, Dec 12 2026: "We have to be really intentional with
// what gets added to the homepage"). Events under changeFund/ in Firebase,
// never a saved-state section. English only, like the rest of the page.

const CHF_EVERY = 3 * 60 * 1000;     // a leader's or an orderer's phone asks again at most this often
const CHF_ITEMS = [['1', '$1s'], ['5', '$5s'], ['Quarters', 'Quarters'], ['Dimes', 'Dimes'], ['Nickels', 'Nickels']];
let chfAsks = [];          // open asks and those answered lately, newest first
let chfKeeper = false;     // this sign-in orders the change fund
let chfLoadedAt = 0, chfLoading = null;
let chfForm = null;        // the ask being written: {short: Set, note}
let chfHandling = null;    // an orderer writing how an ask was handled: ask id
let chfBusy = false;

function chfEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function chfManager(){ return typeof launchManager !== 'undefined' && !!launchManager; }
// Team Leads and up, signed in (the server's rule): the Safe Count's own.
function chfMayAsk(){ return chfManager() || (typeof scIsLead === 'function' && scIsLead()); }
function chfMe(){ return (typeof acUser !== 'undefined' && acUser && acUser.name) || ''; }
function chfOpen(){ return chfAsks.find(a => a.status === 'open') || null; }
function chfOpenCount(){ return chfKeeper && chfOpen() ? 1 : 0; }

function chfWhen(ms){
  const d = new Date(ms), now = new Date();
  const t = d.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
  if(d.toDateString() === now.toDateString()) return t;
  const y = new Date(now); y.setDate(now.getDate() - 1);
  return `${d.toDateString() === y.toDateString() ? 'yesterday' : d.toLocaleDateString('en-US', {weekday: 'short'})} ${t}`;
}
function chfShortText(a){
  const names = (a.short || []).map(k => (CHF_ITEMS.find(x => x[0] === k) || [k, k])[1]);
  return names.length ? `Short on ${names.join(', ')}` : '';
}
function chfFirst(name){ return String(name || '').split(' ')[0]; }

async function chfLoad(force){
  if(!chfMayAsk() || (typeof vaActive === 'function' && vaActive())){ chfAsks = []; chfKeeper = false; return; }
  if(!force && Date.now() - chfLoadedAt < CHF_EVERY) return;
  if(chfLoading) return chfLoading;
  chfLoading = (async () => {
    try{
      const res = await fetch(`${API_BASE}/api/change-fund/asks`);
      if(!res.ok) return;
      const data = await res.json();
      chfAsks = Array.isArray(data.asks) ? data.asks : [];
      chfKeeper = !!data.keeper;
      chfLoadedAt = Date.now();
      chfRedraw();
    }catch(e){ /* offline: what's drawn stays */ }
    finally{ chfLoading = null; }
  })();
  return chfLoading;
}
window.chfLoad = chfLoad;

function chfRedraw(){
  if(typeof renderSafeOrderStatus === 'function') renderSafeOrderStatus();
  chfRenderAdmin();
  if(typeof nyCache !== 'undefined') nyCache.at = 0;   // Needs you works it out again
  if(typeof bnavSync === 'function') bnavSync();   // the count on the bar's Hub tab
  const v = document.querySelector('.view.active');
  if(v && v.id === 'adminView' && typeof renderAdmin === 'function') renderAdmin();
  if(v && v.id === 'needsyouView' && typeof renderNeedsYou === 'function') renderNeedsYou();
}

async function chfSend(type, data, okText){
  if(chfBusy) return false;
  chfBusy = true;
  try{
    const cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const res = await fetch(`${API_BASE}/api/change-fund/events`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})});
    const out = await res.json().catch(() => ({}));
    if(!res.ok){
      if(res.status === 409) chfLoad(true);   // another leader asked, or it was answered: show what stands
      throw new Error(out.error || 'Couldn’t send it. Try again.');
    }
    if(Array.isArray(out.asks)) chfAsks = out.asks;
    chfLoadedAt = Date.now();
    if(okText && typeof showToast === 'function') showToast(okText);
    return true;
  }catch(err){
    if(typeof showToast === 'function') showToast(err.message);
    return false;
  }finally{
    chfBusy = false;
    chfRedraw();
  }
}

// Placing an order on Admin → Change Fund answers the ask that's waiting.
async function chfAnswerOpen(){
  const a = chfKeeper && chfOpen();
  if(a) await chfSend('close', {of: a.id, how: 'ordered'});
}
window.chfAnswerOpen = chfAnswerOpen;

// ----- The Safe Count page: under the order on its way -----
function chfLeadHtml(o){
  if(!chfMayAsk()) return '';
  if(typeof vaActive === 'function' && vaActive()) return '';
  const open = chfOpen();
  if(open){
    const mine = open.by && open.by === chfMe();
    return `<div class="chf-ask is-open">
      <span class="chf-ask-ic" aria-hidden="true">${chfIcon('alert')}</span>
      <span class="chf-ask-tx"><b>Emergency order asked for</b><small>${chfEsc(mine ? 'You' : open.by || 'A leader')} asked ${chfEsc(chfWhen(open.at))}${open.short && open.short.length ? ` · ${chfEsc(chfShortText(open))}` : ''}. ${o && o.manager ? 'Waiting on an order.' : 'The Admin Team has it.'}</small>${open.note ? `<small class="chf-note">${chfEsc(open.note)}</small>` : ''}</span>
      ${mine ? '<button type="button" class="chf-link" data-chf-withdraw="' + chfEsc(open.id) + '">Take it back</button>' : ''}
      ${o && o.manager ? '<button type="button" class="chf-link" data-chf-admin>Open Change Fund</button>' : ''}
    </div>`;
  }
  // Answered in the last two days: say how (an order then shows above).
  const last = chfAsks[0];
  const said = last && last.status === 'handled' ? `<div class="chf-ask is-done"><span class="chf-ask-ic" aria-hidden="true">${chfIcon('check')}</span><span class="chf-ask-tx"><b>Emergency ask handled</b><small>${chfEsc(last.closedBy || 'The Admin Team')}${last.closeNote ? `: ${chfEsc(last.closeNote)}` : ''}</small></span></div>` : '';
  if(o && o.manager) return said + '<button type="button" class="chf-small" data-chf-admin>Change fund order <span aria-hidden="true">›</span></button>';
  if(!chfForm) return said + `<button type="button" class="chf-small" data-chf-start>Short on change? Ask for an emergency order <span aria-hidden="true">›</span></button>`;
  return said + `<div class="chf-form">
    <p class="chf-q">What’s running short?</p>
    <div class="chf-chips" role="group" aria-label="What's running short">${CHF_ITEMS.map(([k, label]) => `<button type="button" class="chf-chip${chfForm.short.has(k) ? ' is-on' : ''}" data-chf-short="${k}" aria-pressed="${chfForm.short.has(k)}">${label}</button>`).join('')}</div>
    <label class="chf-field">Anything to add <input type="text" data-chf-note maxlength="200" value="${chfEsc(chfForm.note)}" placeholder="Optional, e.g. out of $1s by lunch"></label>
    <p class="chf-help">It goes to the top of the Admin Team’s list${o && o.coming ? ', beside the order already on its way' : ''}.</p>
    <div class="chf-go"><button type="button" class="chf-link" data-chf-cancel>Cancel</button><button type="button" class="btn btn-primary" data-chf-send>Ask for an emergency order</button></div>
  </div>`;
}
window.chfLeadHtml = chfLeadHtml;

const CHF_ICONS = {
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'
};
function chfIcon(k){ return `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CHF_ICONS[k]}</svg>`; }

// ----- Admin → Change Fund: the ask waiting, over the order -----
function chfRenderAdmin(){
  const root = document.getElementById('chfAsksRoot');
  if(!root) return;
  const open = chfKeeper ? chfOpen() : null;
  if(!open){ root.innerHTML = ''; return; }
  const handling = chfHandling === open.id;
  root.innerHTML = `<section class="chf-alert">
    <div class="chf-kicker">Emergency order asked for</div>
    <p class="chf-big">${chfEsc(open.by || 'A leader')} is short on change</p>
    <p class="chf-sub">Asked ${chfEsc(chfWhen(open.at))}${open.short && open.short.length ? ` · ${chfEsc(chfShortText(open))}` : ''}</p>
    ${open.note ? `<p class="chf-sub chf-note">“${chfEsc(open.note)}”</p>` : ''}
    ${handling ? `<label class="chf-field">How was it handled? <input type="text" data-chf-how maxlength="200" placeholder="e.g. Brought $200 in $1s from the bank"></label>
      <div class="chf-go"><button type="button" class="chf-link" data-chf-how-cancel>Cancel</button><button type="button" class="btn btn-primary" data-chf-handled="${chfEsc(open.id)}">Mark handled</button></div>`
      : `<div class="chf-go"><button type="button" class="chf-link" data-chf-handle="${chfEsc(open.id)}">Handled another way</button><button type="button" class="btn btn-primary" data-chf-place>Place an order</button></div>`}
    <p class="chf-help">Marking an order placed below answers it, and ${chfEsc(chfFirst(open.by) || 'the leader')} sees it on its way.</p>
  </section>`;
}

document.addEventListener('click', async e => {
  const t = e.target.closest && e.target.closest('[data-chf-start],[data-chf-cancel],[data-chf-short],[data-chf-send],[data-chf-withdraw],[data-chf-admin],[data-chf-place],[data-chf-handle],[data-chf-how-cancel],[data-chf-handled]');
  if(!t) return;
  const d = t.dataset;
  if(t.hasAttribute('data-chf-start')){ chfForm = {short: new Set(), note: ''}; chfRedraw(); return; }
  if(t.hasAttribute('data-chf-cancel')){ chfForm = null; chfRedraw(); return; }
  if(d.chfShort){
    if(chfForm.short.has(d.chfShort)) chfForm.short.delete(d.chfShort); else chfForm.short.add(d.chfShort);
    const on = chfForm.short.has(d.chfShort);
    t.classList.toggle('is-on', on); t.setAttribute('aria-pressed', String(on));
    return;
  }
  if(t.hasAttribute('data-chf-send')){
    const note = document.querySelector('.view.active [data-chf-note]');
    const ok = await chfSend('ask', {short: [...chfForm.short], note: note ? note.value.trim() : ''}, 'Sent to the Admin Team');
    if(ok) chfForm = null;
    chfRedraw();
    return;
  }
  if(d.chfWithdraw){
    if(typeof hubConfirm === 'function' && !(await hubConfirm({title: 'Take back the ask?', body: 'The Admin Team stops seeing it. You can ask again anytime.', ok: 'Take it back'}))) return;
    chfSend('withdraw', {of: d.chfWithdraw}, 'Ask taken back');
    return;
  }
  if(t.hasAttribute('data-chf-admin')){ if(typeof launchShowTab === 'function') launchShowTab('changefund'); return; }
  if(t.hasAttribute('data-chf-place')){
    const b = document.querySelector('#safeOrderRoot [data-so-place]');
    if(b) b.click();
    const form = document.querySelector('#safeOrderRoot [data-so-placing]') || document.getElementById('safeOrderRoot');
    if(form && form.scrollIntoView) form.scrollIntoView({behavior: 'smooth', block: 'start'});
    return;
  }
  if(d.chfHandle){ chfHandling = d.chfHandle; chfRenderAdmin(); const i = document.querySelector('[data-chf-how]'); if(i) i.focus(); return; }
  if(t.hasAttribute('data-chf-how-cancel')){ chfHandling = null; chfRenderAdmin(); return; }
  if(d.chfHandled){
    const how = document.querySelector('[data-chf-how]');
    const note = how ? how.value.trim() : '';
    if(!note){ if(typeof showToast === 'function') showToast('Say how, so the leader knows'); if(how) how.focus(); return; }
    if(await chfSend('close', {of: d.chfHandled, how: 'handled', note}, 'Marked handled')) chfHandling = null;
    chfRenderAdmin();
  }
});
// The note keeps what's typed if the card draws again.
document.addEventListener('input', e => {
  if(chfForm && e.target.matches && e.target.matches('[data-chf-note]')) chfForm.note = e.target.value;
});

// Needs you (needs-you.js): an open ask is the orderers' "right now".
function chfNeedsYou(){
  const a = chfKeeper && chfOpen();
  if(!a) return [];
  return [{now: true, label: 'Change fund', what: 'Emergency change order asked for', meta: [`${a.by || 'A leader'} · ${chfWhen(a.at)}`, chfShortText(a)].filter(Boolean).join(' · '), go: 'changefund', open: () => { if(typeof launchShowTab === 'function') launchShowTab('changefund'); }}];
}
window.chfNeedsYou = chfNeedsYou;
window.chfOpenCount = chfOpenCount;

// When to ask: once the sign-in is known, when a page that shows it opens,
// and every few minutes while the phone is in use.
(function(){
  const pages = ['safecount', 'changefund', 'hub', 'needsyou', 'admin'];
  if(typeof activateView === 'function'){
    const open0 = activateView;
    activateView = function(view){
      const out = open0.apply(this, arguments);
      const v = document.querySelector('.view.active');
      const now = v ? v.id.replace(/View$/, '') : '';
      if(pages.includes(now)) chfLoad(now === 'safecount' || now === 'changefund');
      if(now === 'changefund'){ chfRenderAdmin(); if(typeof renderSafeOrder === 'function') renderSafeOrder(); }
      return out;
    };
  }
  setTimeout(() => chfLoad(true), 2500);
  setInterval(() => { if(!document.hidden) chfLoad(); }, CHF_EVERY);
  document.addEventListener('visibilitychange', () => { if(!document.hidden) chfLoad(); });
})();
