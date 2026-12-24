// ===== LATEST NOTES (Tim, Dec 13 2026) =====
// The deep dive on a PEA is written once, in Levelset's notes box, in place
// of posting it again on the chat ("one submission of the PEA"). The hub
// already reads those notes; this is where Trainers and up read them: a
// "Notes" view on the PEAs page (pea-board.js), the PEAs with a note from
// the last two weeks, newest first, each a row with the person, the score,
// the position, who rated it and the note's start. A tap opens the whole
// PEA: the five steps and the note as the rater wrote it.
//
// Who (Tim: "no on team members viewing notes, but fellow trainers should be
// able to read notes submitted"): Trainers, Team Leads, the Admin Team,
// directors and the manager PIN; the server decides (app.py
// /api/pea/notes/latest, _pea_reads_notes, My PEAs' rule) and never sends
// the notes written about the reader. Under View as the read goes through
// vaUrl, so it is the person's own. Nothing is saved; the read is kept in
// memory for a minute.

const PN_FRESH_MS = 60 * 1000;
const PN_SNIP = 150;                        // the note's start on a row
const PN_CRUSHING = 2.75, PN_RISE = 1.75;   // pea_mine.TIERS
const PN_ROLES = ['trainer', 'lead', 'admin', 'director', 'manager'];   // app.py PEA_NOTE_ROLES

let pnData = null, pnAt = 0, pnErr = '', pnLoading = false;
let pnOpen = -1;                            // the note opened (its place in pnData.notes)

const pnH = s => typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const pnTier = v => v >= PN_CRUSHING ? 'good' : v >= PN_RISE ? 'warn' : 'bad';
const pnTierLabel = v => v >= PN_CRUSHING ? 'Crushing It' : v >= PN_RISE ? 'On the Rise' : 'Not Yet';

// Trainers and up (the server checks again).
function pnShown(){
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  const id = typeof siIdentity !== 'undefined' ? siIdentity : null;
  return !!(id && id.name && PN_ROLES.includes(id.role));
}

function pnInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
// "today 2:14 PM", "yesterday 6:05 PM", "Fri, Dec 11 9:40 AM"
function pnWhen(at){
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(at || ''));
  if(!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const h = Number(m[4]), time = `${h % 12 || 12}:${m[5]} ${h < 12 ? 'AM' : 'PM'}`;
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const diff = Math.round((now - d) / 86400000);
  if(diff === 0) return `today ${time}`;
  if(diff === 1) return `yesterday ${time}`;
  return `${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]}, ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getDate()} ${time}`;
}
function pnScoreHtml(v){
  return typeof v === 'number' ? `<span class="pn-score is-${pnTier(v)}"><i></i>${v.toFixed(2)}</span>` : '';
}
// The note as the rater wrote it: paragraphs on blank lines, line breaks kept.
function pnTextHtml(text){
  return String(text || '').split(/\n\s*\n/).map(p => `<p>${pnH(p.trim()).replace(/\n/g, '<br>')}</p>`).join('');
}
function pnSnip(text){
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > PN_SNIP ? t.slice(0, PN_SNIP).replace(/\s+\S*$/, '') + '…' : t;
}

async function pnLoad(force){
  if(!pnShown() || pnLoading) return;
  if(!force && pnData && Date.now() - pnAt < PN_FRESH_MS) return;
  pnLoading = true;
  try{
    const url = `${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/pea/notes/latest`;
    const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin'});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t load the notes.');
    pnData = body; pnAt = Date.now(); pnErr = '';
    if(pnOpen >= (pnData.notes || []).length) pnOpen = -1;
  }catch(e){
    pnErr = e && e.message ? e.message : 'Couldn’t load the notes.';
  }finally{
    pnLoading = false;
    if(typeof pscRender === 'function') pscRender();
  }
}

function pnRowHtml(n, i){
  return `<button type="button" class="pn-row" data-pn-open="${i}">
    <span class="pn-ini" aria-hidden="true">${pnH(pnInitials(n.employee))}</span>
    <span class="pn-body">
      <span class="pn-who"><b>${pnH(n.employee)}</b>${pnScoreHtml(n.overall)}</span>
      <span class="pn-meta">${pnH(n.position)}${n.rater ? ` · by ${pnH(n.rater)}` : ''} · ${pnH(pnWhen(n.at))}</span>
      <span class="pn-snip">${pnH(pnSnip(n.text))}</span>
    </span></button>`;
}

function pnOneHtml(n){
  const steps = Array.isArray(n.steps) && n.steps.length === 5 ? n.steps : null;
  const names = Array.isArray(n.labels) && n.labels.length === 5 ? n.labels : ['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Step 5'];
  const lo = steps ? Math.min(...steps) : 0;
  const weak = steps && !steps.every(s => s === lo);
  return `<button type="button" class="tr-crumb" data-pn-back><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Latest notes</button>
    <div class="pn-banner"><span class="pn-k">${pnH(n.position)} · ${pnH(pnWhen(n.at))}</span>
      <b>${pnH(n.employee)}${typeof n.overall === 'number' ? ` · ${n.overall.toFixed(2)}` : ''}</b>
      <span>${typeof n.overall === 'number' ? `${pnTierLabel(n.overall)} · ` : ''}${n.rater ? `rated by ${pnH(n.rater)}` : 'rater not named'}</span></div>
    ${steps ? `<div class="pn-card"><span class="pn-eyebrow">The five steps</span>
      <div class="pn-steps">${steps.map((s, k) => `<div class="pn-step${weak && s === lo ? ' is-weak' : ''}"><span>${pnH(names[k])}</span><b>${s % 1 ? s.toFixed(1) : s}</b><i style="width:${Math.max(0, Math.min(100, s / 3 * 100))}%"></i></div>`).join('')}</div></div>` : ''}
    <div class="pn-card pn-note"><span class="pn-eyebrow">Deep dive</span>${pnTextHtml(n.text)}</div>
    <p class="pn-foot">Written in Levelset with the PEA.</p>`;
}

// The view's body (pea-board.js pscRender draws it under the view tabs).
function pnHtml(){
  if(!pnShown()) return '';
  pnLoad(false);
  const notes = pnData && Array.isArray(pnData.notes) ? pnData.notes : null;
  if(!notes){
    return pnErr ? `<div class="pn-card pn-empty"><b>Couldn’t load the notes</b><span>${pnH(pnErr)}</span><button type="button" class="pn-retry" data-pn-retry>Try again</button></div>`
      : '<div class="pn-card pn-empty"><b>Reading the notes…</b></div>';
  }
  if(pnOpen >= 0 && notes[pnOpen]) return pnOneHtml(notes[pnOpen]);
  const days = pnData.days || 14;
  if(!notes.length){
    return `<div class="pn-card pn-empty"><b>No PEA notes in the last ${days} days</b>
      <span>Write the deep dive in Levelset’s notes box when you give the PEA. It shows here for Trainers and up.</span></div>`;
  }
  return `<div class="pn-card"><span class="pn-eyebrow">PEAs with a note · last ${days} days · ${notes.length}</span>
    ${notes.map(pnRowHtml).join('')}</div>
    <p class="pn-foot">The deep dive goes in Levelset’s notes box with the PEA: one submission. Trainers and up read it here; nobody reads the notes on their own PEAs.</p>`;
}

document.addEventListener('click', e => {
  const root = document.getElementById('peaRoot');
  if(!root || !root.contains(e.target)) return;
  const open = e.target.closest('[data-pn-open]');
  if(open){
    pnOpen = Number(open.dataset.pnOpen);
    if(typeof pscRender === 'function') pscRender();
    if(window.scrollTo) window.scrollTo(0, 0);
    return;
  }
  if(e.target.closest('[data-pn-back]')){ pnOpen = -1; if(typeof pscRender === 'function') pscRender(); return; }
  if(e.target.closest('[data-pn-retry]')){ pnErr = ''; pnLoad(true); if(typeof pscRender === 'function') pscRender(); }
});
