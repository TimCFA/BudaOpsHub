// ===== Pay rate on a profile's HR file (Tim, Dec 18-19 2026) =====
// "Let's do just directors and up for now until we finalize who is at what
// pay rate. I don't want them to see an inaccurate number." The rate in force,
// one waiting for its start date, and every change with its effective date
// and reason. A director signed in or the owner (server `_pay_access`); never
// the Admin Team, the shared manager PIN, the person or under View as.
// Prefix `pay`; app.py /api/team/pay; static/css/pay-rate.css.

let payFor = '', payData = null, payErr = '', payForm = null, payBusy = false, payAllOpen = false;

function payShown(){
  if(typeof vaActive === 'function' && vaActive()) return false;
  if(typeof acOwner !== 'undefined' && acOwner) return true;
  return typeof acUser !== 'undefined' && !!acUser && acUser.role === 'director';
}
function payH(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function payMoney(c){ return `$${(c / 100).toFixed(2)}`; }
function payDate(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if(!m) return '';
  return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
}
function payToday(){
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function payLoad(name, force){
  if(!payShown() || !name) return;
  if(!force && payFor === name && (payData || payErr)) return;
  if(payFor !== name){ payData = null; payForm = null; payAllOpen = false; }
  payFor = name; payErr = '';
  fetch(`${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/team/pay?name=${encodeURIComponent(name)}`, {credentials: 'include'})
    .then(r => r.json().then(d => ({ok: r.ok, d})))
    .then(({ok, d}) => { if(payFor !== name) return; if(ok){ payData = d; } else { payErr = d.error || 'Couldn’t load.'; } })
    .catch(() => { if(payFor === name) payErr = 'Couldn’t load.'; })
    .then(() => { if(typeof pfRenderIfShown === 'function') pfRenderIfShown(); });
}

// The change from the entry before it, "+$1.00".
function payStep(entries, i){
  const prev = entries[i + 1];
  if(!prev) return '';
  const d = entries[i].cents - prev.cents;
  if(!d) return '';
  return `<span class="pay-step ${d > 0 ? 'is-up' : 'is-down'}">${d > 0 ? '+' : '−'}${payMoney(Math.abs(d))}</span>`;
}
// The two dates Tim asked for (Dec 23 2026): when they passed and were
// cleared, and when the rate takes, or took, effect.
function payWhen(e){
  const now = (payData && payData.today) || payToday();
  return [e.cleared ? `Passed ${payDate(e.cleared)}` : '', `${e.effective > now ? 'Takes' : 'Took'} effect ${payDate(e.effective)}`].filter(Boolean).join(' · ');
}
function payRowHtml(e, i, entries){
  return `<li class="pay-row">
    <span class="pay-rate">${payMoney(e.cents)}</span>
    <span class="pay-grow"><span class="pay-k">${payH(e.reason)}${payStep(entries, i)}</span>
      <span class="pay-m">${payH(payWhen(e))}</span>
      ${e.at ? `<span class="pay-m">Entered ${payH(new Date(e.at * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}))} · ${payH(e.by || '')}</span>` : ''}
      ${e.note ? `<span class="pay-note">${payH(e.note)}</span>` : ''}</span>
    <button type="button" class="pay-x" data-pay-remove="${payH(e.id)}" aria-label="Remove this entry">Remove</button>
  </li>`;
}
function payPerson(){ const s = payData && payData.scale; return s && s.people && s.people[0] || null; }
function payPeriodHtml(){
  const p = payPerson();
  const bits = [p && p.cleared ? `Passed ${payDate(p.cleared)}.` : '', p && p.starts ? `The next pay period starts ${payDate(p.starts)}.` : ''].filter(Boolean);
  return bits.length ? `<p class="pay-m pay-lbl">${bits.join(' ')}</p>` : '';
}
function payFormHtml(){
  const f = payForm;
  const reasons = (payData && payData.reasons) || ['Hired', 'Raise', 'Certified', 'Certification removed', 'Promotion', 'Pay scale', 'Correction', 'Other'];
  return `<form class="pay-form" data-pay-form>
    <div class="pay-fields">
      <label class="pay-field"><span>Rate an hour</span><span class="pay-dollar"><input id="payRate" inputmode="decimal" autocomplete="off" placeholder="15.50" value="${payH(f.rate)}"></span></label>
      <label class="pay-field"><span>Takes effect</span><input id="payStart" type="date" value="${payH(f.effective)}"></label>
    </div>
    ${typeof payScaleFormHtml === 'function' ? payScaleFormHtml(payData && payData.scale, f) : ''}
    ${payPeriodHtml()}
    <div class="pay-k pay-lbl">Why</div>
    <div class="pay-reasons" role="group" aria-label="Why">${reasons.map(r => `<button type="button" class="pf-chip${f.reason === r ? ' is-on' : ''}" aria-pressed="${f.reason === r}" data-pay-reason="${payH(r)}">${payH(r)}</button>`).join('')}</div>
    <label class="pay-field pay-wide"><span>Note${f.reason === 'Other' ? '' : ' (optional)'}</span><input id="payNote" maxlength="200" value="${payH(f.note)}" placeholder="${f.reason === 'Certified' ? 'Certified Team Member' : 'Anything to remember'}"></label>
    ${f.reason === 'Certified' && !(payPerson() && payPerson().cleared) ? `<label class="pay-field pay-wide"><span>Passed their evaluation (if you know the day)</span><input id="payPassed" type="date" value="${payH(f.passed || '')}"></label>` : ''}
    ${f.err ? `<p class="pay-err">${payH(f.err)}</p>` : ''}
    <div class="pay-actions"><button type="button" class="btn btn-ghost" data-pay-cancel>Cancel</button><button type="submit" class="btn btn-primary"${payBusy ? ' disabled' : ''}>${payBusy ? 'Saving…' : 'Save pay rate'}</button></div>
  </form>`;
}

// The card on the HR file. '' when this sign-in may not see pay.
function payCardHtml(name){
  if(!payShown()) return '';
  payLoad(name);
  const d = payFor === name ? payData : null;
  const head = `<div class="pf-hd"><span class="pf-eyebrow">Pay rate</span><small>directors only</small></div>`;
  if(!d) return `<section class="pf-card pay-card">${head}<p class="pf-note pf-pad">${payErr ? `${payH(payErr)} <button type="button" class="ld-link" data-pay-retry>Try again</button>` : 'Loading…'}</p></section>`;
  const entries = d.entries || [];
  const now = d.current, next = d.next;
  const top = now ? `<div class="pay-now"><span class="pay-big">${payMoney(now.cents)}<small>/hr</small></span>
      <span class="pay-m">${payH(now.reason)} · ${payH(payWhen(now))}</span></div>`
    : `<p class="pf-note pf-pad">${entries.length ? 'Nothing in force yet.' : 'No pay rate on file yet.'}</p>`;
  const waiting = next ? `<div class="pay-next"><span class="pay-k">Next</span> ${payMoney(next.cents)} · ${payH(next.reason)} · ${payH(payWhen(next))}</div>` : '';
  const shown = payAllOpen ? entries : entries.slice(0, 3);
  const hist = entries.length ? `<div class="pay-hd2">History</div><ul class="pay-list">${shown.map((e) => payRowHtml(e, entries.indexOf(e), entries)).join('')}</ul>
      ${entries.length > 3 ? `<button type="button" class="ld-link pay-more" data-pay-more>${payAllOpen ? 'Show fewer' : `Show all ${entries.length}`}</button>` : ''}` : '';
  const offer = !payForm && typeof payScaleHtml === 'function' ? payScaleHtml(d.scale) : '';   // pay-scale.js
  const foot = payForm ? payFormHtml() : `${offer}<div class="pf-foot"><button type="button" class="pf-btn" data-pay-new>${offer ? 'Another rate' : entries.length ? 'Change pay rate' : 'Add pay rate'}</button></div>`;
  return `<section class="pf-card pay-card">${head}${top}${waiting}${foot}${hist}</section>`;
}

// Where the form puts them on the pay scale (pay-scale.js): kept with the
// rate, so the HR file can tell when their level or the scale moves on.
function payFormScale(){
  const o = typeof payScaleOffer === 'function' ? payScaleOffer(payData && payData.scale) : null;
  return {side: o ? o.p.side : '', avail: o ? o.p.avail : ''};
}
function payFormLine(f){
  const o = typeof payScaleOffer === 'function' ? payScaleOffer(payData && payData.scale) : null;
  const line = o ? pslLine(o.p.kind, f.side, f.avail) : '';
  return line ? {line, step: o.p.step} : {};
}
function payPickScale(){
  const o = payScaleOffer(payData.scale), c = o && pslRate(payData.scale.rates, o.p, payForm);
  if(c) payForm.rate = (c / 100).toFixed(2);
}
function payRead(){
  if(!payForm) return;
  const v = id => { const el = document.getElementById(id); return el ? el.value : ''; };
  payForm.rate = v('payRate'); payForm.effective = v('payStart'); payForm.note = v('payNote');
  if(document.getElementById('payPassed')) payForm.passed = v('payPassed');
}
function paySave(){
  payRead();
  const f = payForm, name = payFor;
  const rate = parseFloat(String(f.rate).replace('$', ''));
  f.err = !(rate > 0) ? 'The rate as dollars an hour, like 15.50.' : !f.effective ? 'When does it take effect?' : !f.reason ? 'Pick a reason.' : f.reason === 'Other' && !f.note.trim() ? 'Say what the change is for.' : '';
  if(f.err){ pfRenderIfShown(); return; }
  payBusy = true; pfRenderIfShown();
  fetch(`${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/team/pay`, {method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({name, rate: rate.toFixed(2), effective: f.effective, reason: f.reason, note: f.note.trim(), passed: f.reason === 'Certified' ? f.passed || '' : '', ...payFormLine(f)})})
    .then(r => r.json().then(d => ({ok: r.ok, d})))
    .then(({ok, d}) => {
      if(!ok){ f.err = d.error || 'Couldn’t save.'; return; }
      payData = d; payForm = null;
      if(typeof pslData !== 'undefined') pslData = null;      // Admin → Pay Scale reads again
      if(typeof showToast === 'function') showToast('Pay rate saved');
    })
    .catch(() => { f.err = 'Couldn’t save. Check the signal and try again.'; })
    .then(() => { payBusy = false; pfRenderIfShown(); });
}
async function payRemove(id){
  const e = payData && (payData.entries || []).find(x => x.id === id);
  if(!e) return;
  if(typeof hubConfirm === 'function' && !(await hubConfirm({title: 'Remove this entry?', body: `${payMoney(e.cents)} from ${payDate(e.effective)} (${e.reason}) comes off the history. Use it for a mistake; a real change is a new entry.`, ok: 'Remove', danger: true}))) return;
  const name = payFor;
  fetch(`${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/team/pay`, {method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name, id, remove: true})})
    .then(r => r.json().then(d => ({ok: r.ok, d})))
    .then(({ok, d}) => { if(ok && payFor === name){ payData = d; if(typeof showToast === 'function') showToast('Entry removed'); } else if(typeof showToast === 'function') showToast(d.error || 'Couldn’t remove.'); })
    .catch(() => { if(typeof showToast === 'function') showToast('Couldn’t remove.'); })
    .then(() => pfRenderIfShown());
}

(function(){
  const root = document.getElementById('headcountRoot');
  if(!root) return;
  root.addEventListener('click', e => {
    const t = e.target.closest('[data-pay-new], [data-pay-cancel], [data-pay-reason], [data-pay-remove], [data-pay-more], [data-pay-retry], [data-pay-scale-use], [data-pay-side], [data-pay-avail]');
    if(!t) return;
    if(t.hasAttribute('data-pay-new')){
      const now = payData && payData.current;
      payForm = {rate: now ? (now.cents / 100).toFixed(2) : '', effective: payData && payData.entries && payData.entries.length ? (payPerson() || {}).starts || payToday() : payToday(), reason: payData && payData.entries && payData.entries.length ? '' : 'Hired', note: '', err: '', ...payFormScale()};
      pfRenderIfShown();
      const el = document.getElementById('payRate'); if(el){ el.focus(); el.select(); }
      return;
    }
    if(t.hasAttribute('data-pay-scale-use')){      // the scale's rate in the form: a director still checks the date and saves
      const o = payScaleOffer(payData.scale);
      payForm = {rate: '', effective: o.p.due === 'new' && !o.p.cleared ? payToday() : o.p.starts || '', reason: o.p.reason, note: '', err: '', ...payFormScale()};
      payPickScale(); pfRenderIfShown();
      return;
    }
    if(t.dataset.paySide || t.dataset.payAvail){
      payRead();
      if(t.dataset.paySide) payForm.side = t.dataset.paySide;
      if(t.dataset.payAvail) payForm.avail = t.dataset.payAvail;
      payPickScale(); pfRenderIfShown();
      return;
    }
    if(t.hasAttribute('data-pay-cancel')){ payForm = null; pfRenderIfShown(); return; }
    if(t.dataset.payReason){ payRead(); payForm.reason = t.dataset.payReason; payForm.err = ''; pfRenderIfShown(); return; }
    if(t.dataset.payRemove){ payRemove(t.dataset.payRemove); return; }
    if(t.hasAttribute('data-pay-more')){ payAllOpen = !payAllOpen; pfRenderIfShown(); return; }
    if(t.hasAttribute('data-pay-retry')){ payLoad(payFor, true); pfRenderIfShown(); }
  });
  root.addEventListener('submit', e => {
    if(!e.target.closest('[data-pay-form]')) return;
    e.preventDefault();
    if(!payBusy) paySave();
  });
})();
