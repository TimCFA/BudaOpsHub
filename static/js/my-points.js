// ===== YOUR POINTS, AND CONVERSATIONS YOU OWE (Dec 12 2026) =====
// A team feedback form asked that everyone see their own points and history
// and be able to say something about them; Tim moved Points to the Admin
// Team and, on the mock-up, asked that this not be "a blatant dispute
// function": each event has a quiet "Add a note", "a way to communicate
// something to the admin person who is reviewing the points". A note never
// changes the points; the Admin Team reads it on Admin → Points and may
// reply, and the reply shows here.
//
// On the name menu (me-page.js), not Home (Tim, Dec 12 2026: "We have to be
// really intentional with what gets added to the homepage"):
//   Your points            only for someone with points this quarter
//   Conversations you owe  only for a leader the Admin Team put on a ladder
//                          step that has no memo yet; "It's done" tells
//                          them, and they file the memo
// Both read /api/me/points (points_api.py): the person's own record only,
// confirmed events only, scored here by the same engine (points-engine.js).
// Under View as, it is the person being viewed, read only. A kitchen team
// member's sheet carries Spanish (the glossary), like the name menu.

let mptData = null;        // {quarter, events, notes, owed, seen}
let mptAsked = 0;
let mptView = '';          // '' | 'points' | 'owed'
let mptNoteFor = '';       // the event a note is being written for
let mptDraft = '';
let mptBusy = false;

const mptH = s => typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s);
const mptEs = en => typeof esLine === 'function' ? esLine(en) : '';
const mptSvg = (d, s) => `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const mptBase = () => typeof API_BASE === 'string' ? API_BASE : '';
function mptName(){ return typeof siIdentity !== 'undefined' && siIdentity && siIdentity.name ? siIdentity.name : ''; }
function mptReadOnly(){ return !!(mptData && mptData.seen) || (typeof vaActive === 'function' && vaActive()); }

function mptLoad(force){
  if(!mptName() || typeof fetch !== 'function') return;
  if(!force && Date.now() - mptAsked < 60000) return;
  mptAsked = Date.now();
  const url = typeof vaUrl === 'function' ? vaUrl(`${mptBase()}/api/me/points`) : `${mptBase()}/api/me/points`;
  fetch(url, {credentials: 'include', cache: 'no-store'})
    .then(r => r.ok ? r.json() : null)
    .then(d => {
      mptData = d && Array.isArray(d.events) ? d : null;
      if(typeof mpShown !== 'undefined' && mpShown && typeof mpDraw === 'function') mpDraw();
      if(mptView) mptDraw();
      if(typeof pfRenderIfShown === 'function') pfRenderIfShown();   // the profile's At a glance
    })
    .catch(() => {});
}

function mptScored(){
  if(!mptData || typeof APS === 'undefined') return {events: [], total: 0};
  return APS.scoreTM(mptData.events.map(e => Object.assign({}, e)));
}
const mptQLabel = q => /^\d{4}-Q\d$/.test(q || '') ? `${q.slice(5)} ${q.slice(0, 4)}` : '';
function mptLabel(e, es){
  const en = (APS.TYPES[e.type] ? APS.TYPES[e.type].label : e.type) + (e.punctN ? ` #${e.punctN}` : '');
  const sp = es && APS.ES && APS.ES.labels && APS.ES.labels[e.type] ? APS.ES.labels[e.type] + (e.punctN ? ` #${e.punctN}` : '') : '';
  return {en, es: sp};
}
const mptDay = iso => iso ? new Date(String(iso).slice(0, 10) + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}) : '';
function mptBoh(){ return typeof mpSide === 'function' && mptName() && mpSide(mptName()) === 'boh'; }

// The name menu's rows (me-page.js mpDraw passes its own row maker).
function mptMenuRows(row){
  if(!mptData) return '';
  const sc = mptScored(), owed = (mptData.owed || []).length;
  const mine = mptData.events.length || (mptData.notes || []).length;
  return `${mine ? row('data-mpt-open="points"', 'Your points', `${sc.total}`) : ''}${owed ? row('data-mpt-open="owed"', 'Conversations you owe', `${owed}`) : ''}`;
}

function mptOpen(view){
  mptView = view === 'owed' ? 'owed' : 'points';
  mptNoteFor = ''; mptDraft = '';
  mptDraw();
  mptLoad(true);
}
function mptClose(){
  mptView = '';
  const layer = document.getElementById('mptLayer');
  if(layer) layer.hidden = true;
  document.body.classList.remove('mp-on');
}

function mptPointsHtml(){
  const boh = mptBoh(), sc = mptScored(), total = sc.total;
  const nx = typeof APS !== 'undefined' ? APS.nextStep(total) : null;
  const notes = mptData.notes || [];
  const sub = total < 20 ? 'A message comes at 5 and 10. A leader talks with you at 20.'
    : nx ? `Next step at ${nx.at}, ${nx.at - total} away.` : '';
  const ro = mptReadOnly();
  const row = e => {
    const l = mptLabel(e, boh), mine = notes.filter(n => n.event === e.id);
    const writing = mptNoteFor === e.id && !ro;
    return `<li class="mpt-ev">
      <div class="mpt-ev-top"><span class="mpt-grow"><b>${mptH(l.en)} · ${mptH(mptDay(e.date))}</b>${l.es ? `<span class="es es-line" lang="es">${mptH(l.es)}</span>` : ''}${e.detail && e.detail !== l.en ? `<span class="mpt-meta">${mptH(e.detail)}</span>` : ''}</span>
        <b class="mpt-pts ${e.pts < 0 ? 'is-credit' : ''}">${e.pts > 0 ? '+' : e.pts < 0 ? '−' : ''}${Math.abs(e.pts)}</b></div>
      ${mine.map(n => `<div class="mpt-note"><span class="mpt-k">Your note${mptEs('Your note')}</span><p>“${mptH(n.text)}”</p>${n.reply ? `<span class="mpt-k">${mptH(n.reply.by || 'The Admin Team')}</span><p>${mptH(n.reply.text)}</p>` : ''}</div>`).join('')}
      ${writing ? `<div class="mpt-write">
          <p class="mpt-meta">Anything the Admin Team should know about this one? They read every note, and you’ll see their reply here.${mptEs('Anything the Admin Team should know about this one? They read every note, and you’ll see their reply here.')}</p>
          <textarea rows="3" maxlength="600" data-mpt-draft aria-label="Your note">${mptH(mptDraft)}</textarea>
          <p class="mpt-meta">Please leave out medical details.${mptEs('Please leave out medical details.')}</p>
          <div class="mpt-two"><button type="button" class="tr-btn" data-mpt-send="${mptH(e.id)}" data-mpt-label="${mptH(l.en)}" ${mptBusy ? 'disabled' : ''}>Send note${mptEs('Send note')}</button><button type="button" class="tr-btn is-quiet" data-mpt-cancel>Cancel${mptEs('Cancel')}</button></div>
        </div>`
        : ro || e.type === 'carryover' ? '' : `<button type="button" class="mpt-add" data-mpt-note="${mptH(e.id)}">${mptSvg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>', 16)}Add a note${mptEs('Add a note')}</button>`}
    </li>`;
  };
  const evs = sc.events.slice().reverse();
  const steps = typeof APS !== 'undefined' ? [{at: 5, label: 'A message with your total for the quarter (5 and 10)'}].concat(APS.LADDER.filter(l => l.at >= 20).map(l => ({at: l.at, label: l.label}))) : [];
  return `<div class="mpt-banner"><span class="mpt-k">Your points · ${mptH(mptQLabel(mptData.quarter))}${mptEs('Your points')}</span>
      <b class="mpt-big">${total} <small>point${total === 1 ? '' : 's'}</small></b>
      ${sub ? `<span class="mpt-sub">${mptH(sub)}${total < 20 ? mptEs(sub) : ''}</span>` : ''}</div>
    ${ro ? '<p class="mpt-meta mpt-pad">View as: read only.</p>' : ''}
    <section class="mpt-card"><h3 class="mpt-eyebrow">This quarter${mptEs('This quarter')}</h3>
      ${evs.length ? `<ol class="mpt-evs">${evs.map(row).join('')}</ol>` : `<p class="mpt-meta mpt-pad">No points this quarter.${mptEs('No points this quarter.')}</p>`}</section>
    <details class="mpt-card mpt-how"><summary><span>How points work${mptEs('How points work')}</span>${mptSvg('<path d="m9 6 6 6-6 6"/>', 16)}</summary>
      <p class="mpt-meta mpt-pad">Late in or back late from a break, a missed shift, and a few other things add points. Picking up a shift or covering for someone takes 10 off. Points start over each quarter, with half carried over (20 at most).${mptEs('Late in or back late from a break, a missed shift, and a few other things add points. Picking up a shift or covering for someone takes 10 off. Points start over each quarter, with half carried over (20 at most).')}</p>
      <ol class="mpt-ladder">${steps.map(s => `<li><b>${s.at}</b><span>${mptH(s.label)}</span></li>`).join('')}</ol></details>`;
}

function mptOwedHtml(){
  const owed = mptData.owed || [], ro = mptReadOnly();
  return `<h3 class="mpt-title">Conversations you owe</h3>
    <p class="mpt-meta mpt-pad">The Admin Team put you on these. Have the talk, then tell them it’s done; they file the memo.</p>
    ${owed.length ? `<section class="mpt-card"><ol class="mpt-evs">${owed.map(o => `<li class="mpt-ev"><div class="mpt-ev-top"><span class="mpt-step">${o.at}</span>
        <span class="mpt-grow"><b>${mptH(o.name)} · ${mptH(o.label.toLowerCase())}</b>${o.since ? `<span class="mpt-meta">Yours since ${mptH(mptDay(o.since))}</span>` : ''}</span></div>
        ${ro ? '' : `<div class="mpt-two"><button type="button" class="tr-btn" data-mpt-done="${mptH(o.tm)}" data-mpt-at="${o.at}" ${mptBusy ? 'disabled' : ''}>It’s done</button></div>`}</li>`).join('')}</ol></section>`
      : '<section class="mpt-card"><p class="mpt-meta mpt-pad">Nothing owed. Thank you.</p></section>'}`;
}

function mptDraw(){
  let layer = document.getElementById('mptLayer');
  if(!layer){
    layer = document.createElement('div');
    layer.id = 'mptLayer';
    layer.className = 'mp-layer';
    document.body.appendChild(layer);
    layer.addEventListener('click', mptClick);
    layer.addEventListener('input', e => { if(e.target.matches('[data-mpt-draft]')) mptDraft = e.target.value; });
  }
  if(!mptView){ layer.hidden = true; return; }
  layer.hidden = false;
  document.body.classList.add('mp-on');
  const body = !mptData ? '<p class="mpt-meta mpt-pad">Loading…</p>' : mptView === 'owed' ? mptOwedHtml() : mptPointsHtml();
  layer.innerHTML = `<div class="mp-scrim" data-mpt-close></div>
    <div class="mp-sheet mpt-sheet${mptBoh() && mptView === 'points' ? ' is-boh' : ''}" role="dialog" aria-modal="true" aria-label="${mptView === 'owed' ? 'Conversations you owe' : 'Your points'}">
      <div class="mp-head"><button type="button" class="mpt-back" data-mpt-back>${mptSvg('<path d="m15 6-6 6 6 6"/>', 16)}Me</button><button type="button" class="mp-close" data-mpt-close aria-label="Close">${typeof MP_ICON_X !== 'undefined' ? MP_ICON_X : '×'}</button></div>
      ${body}
    </div>`;
  const ta = layer.querySelector('[data-mpt-draft]');
  if(ta && document.activeElement !== ta){ ta.focus(); try{ ta.setSelectionRange(ta.value.length, ta.value.length); }catch(err){} }
}

function mptPost(type, data){
  mptBusy = true; mptDraw();
  const cid = 'mpt' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  return fetch(`${mptBase()}/api/points/notes`, {method: 'POST', credentials: 'include', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})})
    .then(r => r.json().catch(() => ({})).then(d => { if(!r.ok) throw new Error(d.error || 'Couldn’t send that. Try again.'); return d; }))
    .finally(() => { mptBusy = false; });
}

function mptClick(e){
  const t = e.target;
  if(t.closest('[data-mpt-close]')){ mptClose(); return; }
  if(t.closest('[data-mpt-back]')){ mptClose(); if(typeof mpOpenMine === 'function') mpOpenMine(); return; }
  const add = t.closest('[data-mpt-note]');
  if(add && !mptReadOnly()){ mptNoteFor = add.dataset.mptNote; mptDraft = ''; mptDraw(); return; }
  if(t.closest('[data-mpt-cancel]')){ mptNoteFor = ''; mptDraft = ''; mptDraw(); return; }
  const send = t.closest('[data-mpt-send]');
  if(send && !mptBusy){
    const text = mptDraft.trim();
    if(text.length < 2){ if(typeof showToast === 'function') showToast('Write a line for the Admin Team'); return; }
    mptPost('note', {event: send.dataset.mptSend, label: send.dataset.mptLabel, text})
      .then(() => { mptNoteFor = ''; mptDraft = ''; if(typeof showToast === 'function') showToast('Note sent to the Admin Team'); mptLoad(true); })
      .catch(err => { if(typeof showToast === 'function') showToast(err.message); mptDraw(); });
    return;
  }
  const done = t.closest('[data-mpt-done]');
  if(done && !mptBusy){
    mptPost('talked', {tm: done.dataset.mptDone, at: +done.dataset.mptAt})
      .then(() => { if(typeof showToast === 'function') showToast('Thank you. The Admin Team will file the memo.'); mptLoad(true); })
      .catch(err => { if(typeof showToast === 'function') showToast(err.message); mptDraw(); });
  }
}
document.addEventListener('keydown', e => { if(e.key === 'Escape' && mptView) mptClose(); });
