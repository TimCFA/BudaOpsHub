// ===== The pay scale (Tim, Dec 23 2026) =====
// "Our pay scales so we can have those automatically input instead of
// manually inputting all those"; of three ways he picked "Fill everyone once,
// then suggest". Admin → Pay Scale: everyone whose rate should come from the
// scale, their line worked out by the server (pay_scale.py) and checked here,
// saved in one go; the scale itself, which a director changes. Then a
// person's HR file offers the new rate when their level or the scale moves
// (payScaleHtml, drawn by pay-rate.js). Directors and the owner only
// (payShown). The figures come from the server, never from this file.
// Prefix `psl`; app.py /api/team/pay-scale; static/css/pay-scale.css.

const PSL_RANK = {member: 'Team Member', trainer: 'Trainer', lead: 'Team Lead', director: 'Director', executive: 'Executive'};
let pslData = null, pslErr = '', pslLoading = false, pslBusy = false;
let pslRows = {};         // name → {on, side, avail, rate, typed}, what is picked on the list
let pslStart = '';        // when the rates start
let pslPer = null;        // the pay periods being changed
let pslEdit = null;       // the scale being changed: {values: {line: {start, cert}}, err}
let pslAt = 0;            // last read
let pslSaved = null;      // {saved, skipped} after a save

// ----- The rules the page needs (the server's own are pay_scale.py's) -----
function pslLine(kind, side, avail){
  if(kind === 'member' && !side) return '';
  if((kind === 'member' || kind === 'trainer') && !avail) return '';
  return [kind].concat(kind === 'member' ? [side] : [], (kind === 'member' || kind === 'trainer') && avail === 'limited' ? ['limited'] : []).join('_');
}
function pslRate(rates, p, pick){
  const row = rates && rates[pslLine(p.kind, pick.side, pick.avail)];
  return row ? row[p.step] : null;
}
function pslCents(v){
  const n = parseFloat(String(v == null ? '' : v).replace('$', ''));
  return n > 0 ? Math.round(n * 100) : null;
}
// A scale pasted or picked as a file: a line a level, its two wages last
// ("Front, limited, 10, 11"). {line: {start, cert}} as typed, for the lines it knows.
function pslParse(text){
  const out = {};
  String(text || '').split(/\r?\n/).forEach(l => {
    const m = /^(.*?)[\s,;|$"]*(\d+(?:\.\d+)?)[\s,;|$"]+(\d+(?:\.\d+)?)[\s,;|"]*$/.exec(l);
    if(!m) return;
    const w = m[1].toLowerCase(), lim = /limited/.test(w) ? '_limited' : '';
    const k = /executive/.test(w) ? 'executive' : /director/.test(w) ? 'director' : /team lead|\blead/.test(w) ? 'lead'
      : /trainer/.test(w) ? `trainer${lim}` : /kitchen|boh/.test(w) ? `member_boh${lim}` : /front|foh/.test(w) ? `member_foh${lim}` : '';
    if(k) out[k] = {start: m[2], cert: m[3]};
  });
  return out;
}
function pslPickOf(p){
  const pick = {side: p.side, avail: p.avail};
  const c = pslRate(pslData.rates, p, pick);
  const keep = p.off && p.due === 'scale';          // paid off the scale on purpose: their own rate stands until someone ticks it
  const own = p.reason === 'Certified' && !!p.cleared;    // paid from the pay period after they passed, whatever the list starts on
  return {...pick, own, starts: own ? p.starts || '' : '', on: !!c && !keep, typed: keep, rate: keep ? (p.have / 100).toFixed(2) : c ? (c / 100).toFixed(2) : ''};
}
function pslTake(d){
  pslData = d; pslErr = ''; pslRows = {};
  (d.people || []).filter(p => p.due).forEach(p => { pslRows[p.name] = pslPickOf(p); });
  if(!pslStart) pslStart = d.today;
}
const pslReady = p => !!pslLine(p.kind, pslRows[p.name].side, pslRows[p.name].avail);

function pslFetch(body){
  return fetch(`${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/team/pay-scale`, body
    ? {method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)} : {credentials: 'include'})
    .then(r => r.json().then(d => { if(!r.ok) throw new Error(d.error || ''); return d; }));
}
function pslLoad(){
  if(pslLoading) return;
  pslLoading = true;
  pslFetch().then(pslTake).catch(e => { pslErr = e.message && !/JSON|fetch/i.test(e.message) ? e.message : 'Couldn’t load.'; })
    .then(() => { pslLoading = false; renderPayScale(); });
}

// ----- The page -----
function pslInitials(n){ const w = String(n).split(/\s+/); return ((w[0] || '')[0] || '') + (w.length > 1 ? w[w.length - 1][0] : ''); }
function pslSeg(what, now, opts, attr){
  return `<span class="psl-seg" role="group" aria-label="${what}">${opts.map(([k, l]) => `<button type="button" aria-pressed="${now === k}" ${attr}="${k}">${l}</button>`).join('')}</span>`;
}
const PSL_AVAIL = [['open', 'Open'], ['limited', 'Limited']], PSL_SIDE = [['foh', 'Front'], ['boh', 'Kitchen']];
function pslWhy(p){
  const bits = [p.levelLabel || PSL_RANK[p.kind]];
  if(p.kind === 'member' && p.side) bits[0] += `, ${p.side === 'boh' ? 'Kitchen' : 'Front'}`;
  if(p.kind === 'member' || p.kind === 'trainer') bits.push(p.full === null ? 'no shifts on the rosters' : p.full ? `up to ${p.full} full weekday shift${p.full === 1 ? '' : 's'} a week` : 'no full weekday shifts');
  return bits.join(' · ');
}
function pslNote(p){
  const r = pslRows[p.name], c = pslRate(pslData.rates, p, r);
  const was = p.have ? `was ${payMoney(p.have)}` : '';
  const passed = r.own ? `Passed ${payDate(p.cleared)}` : '';
  const over = c && pslCents(r.rate) !== c ? `the scale says ${payMoney(c)}` : '';
  return [was, passed, over].filter(Boolean).join(' · ');
}
function pslRowHtml(p){
  const r = pslRows[p.name], ready = pslReady(p);
  return `<li class="psl-row" data-psl-row="${payH(p.name)}">
    <button type="button" class="psl-ck" role="checkbox" aria-checked="${!!r.on}" aria-label="Save ${payH(p.name)}’s rate" data-psl-on${ready ? '' : ' disabled'}></button>
    <span class="psl-av" aria-hidden="true">${payH(pslInitials(p.name))}</span>
    <span class="psl-who"><button type="button" class="psl-name" data-psl-open>${payH(p.name)}</button><span class="psl-m">${payH(pslWhy(p))}</span></span>
    <span class="psl-picks">${p.kind === 'member' && !p.side ? pslSeg('Front or Kitchen', r.side, PSL_SIDE, 'data-psl-side') : ''}${p.kind === 'member' || p.kind === 'trainer' ? pslSeg('Availability', r.avail, PSL_AVAIL, 'data-psl-avail') : '<span class="psl-m">One rate at this level</span>'}</span>
    <span class="psl-money">${ready ? `<span class="pay-dollar"><input data-psl-rate inputmode="decimal" autocomplete="off" aria-label="${payH(p.name)}’s rate an hour" value="${payH(r.rate)}"></span>` : '<span class="psl-wait">Pick first</span>'}
      <span class="psl-m" data-psl-note>${payH(pslNote(p))}</span>${r.own ? `<label class="psl-own"><span class="psl-m">Takes effect</span><input type="date" data-psl-own value="${payH(r.starts)}"></label>` : ''}</span>
  </li>`;
}
function pslGroup(title, tag, tone, list){
  return list.length ? `<section class="psl-card"><div class="psl-hd"><h3 class="psl-ey">${title}</h3><span class="psl-tag is-${tone}">${tag}</span></div><ul class="psl-list">${list.map(pslRowHtml).join('')}</ul></section>` : '';
}
function pslTableHtml(){
  const rates = pslData.rates;
  if(pslEdit){
    return `<section class="psl-card"><div class="psl-hd"><h3 class="psl-ey">${rates ? 'Change the pay scale' : 'Put the pay scale in'}</h3></div>
      <div class="psl-in"><p class="psl-m">Dollars an hour. Type them, or bring in a file with a line a level.</p>
      <label class="psl-file"><input type="file" accept=".csv,.txt,text/csv,text/plain" data-psl-file>Bring in a file</label>
      <form data-psl-form><table class="psl-table"><thead><tr><th></th><th>Starting</th><th>Certified</th></tr></thead><tbody>${pslData.lines.map(l => `<tr><th scope="row">${payH(l.label)}</th>${['start', 'cert'].map(s => `<td><input inputmode="decimal" autocomplete="off" data-psl-cell="${l.id}|${s}" aria-label="${payH(l.label)}, ${s === 'cert' ? 'certified' : 'starting'}" value="${payH((pslEdit.values[l.id] || {})[s] || '')}"></td>`).join('')}</tr>`).join('')}</tbody></table>
      ${pslEdit.err ? `<p class="pay-err" role="alert">${payH(pslEdit.err)}</p>` : ''}
      <div class="pay-actions">${rates ? '<button type="button" class="btn btn-ghost" data-psl-cancel>Cancel</button>' : ''}<button type="submit" class="btn btn-primary"${pslBusy ? ' disabled' : ''}>${pslBusy ? 'Saving…' : 'Save pay scale'}</button></div></form></div></section>`;
  }
  return `<section class="psl-card"><div class="psl-hd"><h3 class="psl-ey">The pay scale</h3><button type="button" class="pf-btn" data-psl-edit>Change</button></div>
    <div class="psl-in"><table class="psl-table"><thead><tr><th></th><th>Starting</th><th>Certified</th></tr></thead><tbody>${pslData.lines.map(l => `<tr><th scope="row">${payH(l.label)}</th><td>${payMoney(rates[l.id].start)}</td><td>${payMoney(rates[l.id].cert)}</td></tr>`).join('')}</tbody></table>
    ${pslData.by ? `<p class="psl-m">Saved by ${payH(pslData.by)}, ${new Date(pslData.at * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})}</p>` : ''}</div></section>`;
}
// When pay periods start, so a new rate is dated from the next one.
function pslPeriod(){ return pslPer || pslData.periods || {start: '', days: 14}; }
function pslPeriodHtml(){
  const v = pslPeriod();
  return `<section class="psl-card"><div class="psl-hd"><h3 class="psl-ey">Pay periods</h3></div><div class="psl-in">
    <p class="psl-m">Someone certified in the middle of one gets the new rate from the next.</p>
    <label class="pay-field"><span>One starts on</span><input type="date" data-psl-per value="${payH(v.start)}"></label>
    ${pslSeg('How long is a pay period', String(v.days), [['7', 'Weekly'], ['14', 'Every 2 weeks']], 'data-psl-days')}
    ${v.err ? `<p class="pay-err" role="alert">${payH(v.err)}</p>` : ''}
    ${pslPer || !pslData.periods ? `<button type="button" class="btn btn-ghost" data-psl-persave${pslBusy ? ' disabled' : ''}>Save pay periods</button>` : ''}</div></section>`;
}
// Who passed, and when the new pay takes effect (or that nobody has dated it).
function pslCertHtml(){
  const list = pslData.certified || [];
  if(!list.length) return '';
  const wait = list.filter(c => !c.effective).length;
  return `<section class="psl-card"><div class="psl-hd"><h3 class="psl-ey">Certified: passed and paid</h3>${wait ? `<span class="psl-tag is-warn">${wait} with no pay date</span>` : ''}</div>
    <ul class="psl-list">${list.map(c => `<li class="psl-cert"><span class="psl-who"><b>${payH(c.name)}</b><span class="psl-m">${payH(c.levelLabel)}</span></span>
      <span><small>Passed</small>${payDate(c.cleared)}</span><span><small>${c.effective ? `Pay ${c.effective > pslData.today ? 'takes' : 'took'} effect` : 'New pay'}</small>${c.effective ? payDate(c.effective) : 'No date yet'}</span></li>`).join('')}</ul></section>`;
}
function pslCount(){ return Object.values(pslRows).filter(r => r.on).length; }
function pslFold(title, names, why){
  return names.length ? `<details class="psl-card psl-fold"><summary>${title}<span>${names.length}</span></summary><p class="psl-m">${why}</p><p>${names.map(payH).join(', ')}</p></details>` : '';
}
function pslHtml(){
  const head = `<button type="button" class="ob-back" data-launch-go="admin">‹ Admin</button><h2 class="ob-page-title">Pay Scale</h2>
    <p class="ob-sub">Directors only. Nobody’s rate changes until you press Save.</p>`;
  if(!pslData) return `${head}<p class="ob-sub">${pslErr ? `${payH(pslErr)} <button type="button" class="ld-link" data-psl-retry>Try again</button>` : 'Loading…'}</p>`;
  if(!pslData.rates) return `${head}<div class="psl-one">${pslTableHtml()}</div>`;
  const due = pslData.people.filter(p => p.due);
  const pick = due.filter(p => !pslLine(p.kind, p.side, p.avail)), ready = due.filter(p => !pick.includes(p));
  const left = pick.filter(p => !pslReady(p)).length, n = pslCount();
  const done = pslSaved ? `<div class="psl-done" role="status"><b>${pslSaved.saved} pay rate${pslSaved.saved === 1 ? '' : 's'} saved</b>${pslSaved.skipped.length ? `<span>Changed by someone else meanwhile, so left alone: ${payH(pslSaved.skipped.join(', '))}</span>` : ''}</div>` : '';
  const lists = due.length ? pslGroup('Pick open or limited', left ? `${left} to pick` : 'All picked', left ? 'warn' : 'good', pick) + pslGroup('Check and save', `${ready.length} worked out`, 'off', ready)
    : `<div class="psl-done"><b>Everyone is up to date</b><span>A new level or a new pay scale puts people back on this list.</span></div>`;
  const kept = pslData.people.filter(p => !p.due);
  const save = due.length ? `<section class="psl-card psl-save"><div class="psl-hd"><h3 class="psl-ey">Save</h3></div><div class="psl-in">
      <label class="pay-field"><span>Rates take effect</span><input type="date" data-psl-start value="${payH(pslStart)}"></label>
      ${pslErr ? `<p class="pay-err" role="alert">${payH(pslErr)}</p>` : ''}
      <button type="button" class="btn btn-primary" data-psl-save${n && !pslBusy ? '' : ' disabled'}>${pslBusy ? 'Saving…' : n ? `Save ${n} pay rate${n === 1 ? '' : 's'}` : 'Nobody ticked'}</button></div></section>` : '';
  return `${head}<div class="psl-grid"><div class="psl-main">${done}${lists}${pslCertHtml()}
      ${pslFold('Rate on file already', kept.map(p => p.name), 'Left as they are. Change one on their HR file.')}
      ${pslFold('Not on the scale', pslData.offScale, 'The scale has no line for their role. Their rate is typed on their HR file.')}</div>
    <div class="psl-side">${save}${pslPeriodHtml()}${pslTableHtml()}</div></div>`;
}
function pslDraw(){
  const root = document.getElementById('payscaleRoot');
  if(root) root.innerHTML = typeof payShown === 'function' && payShown() ? pslHtml() : '<p class="ob-sub">Directors only.</p>';
}
// Opening the page, or the hub drawing it again: never over a box being typed in.
function renderPayScale(){
  const root = document.getElementById('payscaleRoot');
  if(root && root.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  if(!pslData && !pslErr){ pslAt = Date.now(); pslLoad(); }
  else if(!pslEdit && !pslPer && !Object.values(pslRows).some(r => r.touched) && !pslLoading && Date.now() - pslAt > 60000){ pslAt = Date.now(); pslLoad(); }
  if(pslData && !pslData.rates && !pslEdit) pslEdit = {values: {}, err: ''};
  pslDraw();
}

function pslPost(body, then){
  pslBusy = true; pslDraw();
  pslFetch(body).then(d => { pslTake(d); if(typeof payLoad === 'function'){ payFor = ''; } then(d); })
    .catch(e => { const m = e.message && !/JSON|fetch/i.test(e.message) ? e.message : 'Couldn’t save. Check the signal and try again.'; if(body.fill) pslErr = m; else if(body.periods) pslPer = {...pslPer, err: m}; else if(pslEdit) pslEdit.err = m; })
    .then(() => { pslBusy = false; pslDraw(); });
}
async function pslSave(){
  const fill = pslData.people.filter(p => p.due && pslRows[p.name].on).map(p => { const r = pslRows[p.name]; return {name: p.name, line: pslLine(p.kind, r.side, r.avail), rate: r.rate, last: p.last, ...(r.own ? {effective: r.starts} : {})}; });
  const undated = fill.find(f => f.effective === '');
  const bad = fill.find(f => !pslCents(f.rate));
  pslErr = undated ? `${undated.name}: when does the new rate take effect?` : bad ? `${bad.name}: the rate as dollars an hour, like 15.50.` : !pslStart ? 'When do the rates take effect?' : '';
  if(pslErr){ pslDraw(); return; }
  if(!(await hubConfirm({title: `Save ${fill.length} pay rate${fill.length === 1 ? '' : 's'}?`, body: `They take effect ${payDate(pslStart)}${fill.some(f => f.effective) ? ', or on the date beside a newly certified name' : ''}. Each goes on that person’s HR file, where a director can change it.`, ok: 'Save'}))) return;
  pslPost({fill, effective: pslStart}, d => { pslSaved = {saved: d.saved, skipped: d.skipped || []}; window.scrollTo(0, 0); });
}
function pslFillScale(text){
  const got = pslParse(text), n = Object.keys(got).length;
  if(!n){ pslEdit.err = 'No pay scale in that. It needs a line a level, like “Front, limited” and its two wages.'; pslDraw(); return; }
  pslEdit.values = {...pslEdit.values, ...got};
  pslEdit.err = n < pslData.lines.length ? `${n} of ${pslData.lines.length} lines read. Type the rest.` : '';
  pslDraw();
}

// ----- The HR file (drawn inside pay-rate.js's card) -----
// What the scale says for this person: an offer when there is no rate yet,
// their level moved, or the scale did. `pay` is /api/team/pay's `scale`.
function payScaleOffer(pay){
  const p = pay && pay.rates && pay.people && pay.people[0];
  if(!p) return null;
  const c = pslRate(pay.rates, p, p);
  return {p, cents: c, line: pslLine(p.kind, p.side, p.avail), due: !!p.due && !(p.due === 'scale' && p.off)};
}
function payScaleHtml(pay){
  const o = payScaleOffer(pay);
  if(!o || !o.due) return '';
  const p = o.p, where = [p.levelLabel, p.kind === 'member' && p.side ? (p.side === 'boh' ? 'Kitchen' : 'Front') : '', p.avail ? `${p.avail} availability` : ''].filter(Boolean).join(', ');
  const title = p.due === 'new' ? 'Pay scale' : p.due === 'scale' ? 'The pay scale changed' : p.reason === 'Certified' ? 'Now certified' : `Now ${p.levelLabel}`;
  return `<div class="psl-offer"><b>${payH(title)}${o.cents ? `: ${payMoney(o.cents)}` : ''}</b><span>${payH(where)}${o.cents ? '' : '. Pick the rest to see the rate.'}</span>
    <button type="button" class="btn btn-primary" data-pay-scale-use>${o.cents ? `Use ${payMoney(o.cents)}` : 'Work out the rate'}</button></div>`;
}
// The form's own picks: the scale's line for them, which fills the rate.
function payScaleFormHtml(pay, f){
  const o = payScaleOffer(pay);
  if(!o || o.p.kind !== 'member' && o.p.kind !== 'trainer') return '';
  return `<div class="pay-k pay-lbl">From the pay scale</div><div class="psl-picks">${o.p.kind === 'member' ? pslSeg('Front or Kitchen', f.side, PSL_SIDE, 'data-pay-side') : ''}${pslSeg('Availability', f.avail, PSL_AVAIL, 'data-pay-avail')}</div>`;
}

(function(){
  if(typeof document === 'undefined') return;
  const root = document.getElementById('payscaleRoot');
  if(!root) return;
  const person = t => { const li = t.closest('[data-psl-row]'); return li && pslData.people.find(p => p.name === li.dataset.pslRow); };
  root.addEventListener('click', e => {
    const t = e.target.closest('button');
    if(!t || !pslData && !t.hasAttribute('data-psl-retry')) return;
    if(t.hasAttribute('data-psl-retry')){ pslErr = ''; pslLoad(); pslDraw(); return; }
    if(t.hasAttribute('data-psl-edit')){
      pslEdit = {values: Object.fromEntries(Object.entries(pslData.rates).map(([k, r]) => [k, {start: (r.start / 100).toFixed(2), cert: (r.cert / 100).toFixed(2)}])), err: ''};
      pslDraw(); return;
    }
    if(t.hasAttribute('data-psl-cancel')){ pslEdit = null; pslDraw(); return; }
    if(t.dataset.pslDays){ pslPer = {...pslPeriod(), days: +t.dataset.pslDays}; pslDraw(); return; }
    if(t.hasAttribute('data-psl-persave')){ if(!pslBusy) pslPost({periods: pslPeriod()}, () => { pslPer = null; }); return; }
    if(t.hasAttribute('data-psl-save')){ if(!pslBusy) pslSave(); return; }
    const p = person(t);
    if(!p) return;
    if(t.hasAttribute('data-psl-open')){ if(typeof pfOpenProfile === 'function') pfOpenProfile(p.name, 'record'); return; }
    const r = pslRows[p.name];
    r.touched = true;
    if(t.hasAttribute('data-psl-on')) r.on = !r.on;
    if(t.dataset.pslSide || t.dataset.pslAvail){
      if(t.dataset.pslSide) r.side = t.dataset.pslSide;
      if(t.dataset.pslAvail) r.avail = t.dataset.pslAvail;
      const c = pslRate(pslData.rates, p, r);
      if(c && !r.typed) r.rate = (c / 100).toFixed(2);
      if(c) r.on = true;
    }
    pslDraw();
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if(t.hasAttribute('data-psl-start')){ pslStart = t.value; return; }
    if(t.hasAttribute('data-psl-per')){ pslPer = {...pslPeriod(), start: t.value}; return; }
    if(t.hasAttribute('data-psl-own')){ const r = pslRows[person(t).name]; r.starts = t.value; r.touched = true; return; }
    if(t.dataset.pslCell){ const [k, s] = t.dataset.pslCell.split('|'); pslEdit.values[k] = {...pslEdit.values[k], [s]: t.value}; return; }
    if(t.hasAttribute('data-psl-rate')){
      const p = person(t), r = pslRows[p.name];
      r.rate = t.value; r.typed = r.touched = true;
      t.closest('[data-psl-row]').querySelector('[data-psl-note]').textContent = pslNote(p);   // the box itself is never redrawn while typing
    }
  });
  root.addEventListener('change', e => {
    if(!e.target.hasAttribute('data-psl-file') || !e.target.files[0]) return;
    e.target.files[0].text().then(pslFillScale);
  });
  root.addEventListener('paste', e => {      // a whole scale pasted into any of its boxes fills them all
    if(!e.target.dataset.pslCell) return;
    const text = (e.clipboardData && e.clipboardData.getData('text')) || '';
    if(Object.keys(pslParse(text)).length < 2) return;
    e.preventDefault(); pslFillScale(text);
  });
  root.addEventListener('submit', e => {
    e.preventDefault();
    if(!pslBusy) pslPost({rates: pslEdit.values}, () => { pslEdit = null; });
  });
})();
