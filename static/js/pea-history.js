// ===== MY PEAS (Tim, Dec 13 2026) =====
// "Do we have functionality for team members to deep dive on all their own
// personal PEAs though?" A card on a profile's Growth tab (profiles.js
// pfGrowthHtml), under PEA by position: every rating, newest first, with its
// date, position, overall and who gave it ("Yes see who rated them"); a tap
// opens the five steps under the position's own step names with the weakest
// marked, and the rater's note where the server sends one. A position picked
// above the list draws its trend.
//
// Notes (Tim: "no on team members viewing notes, but fellow trainers should
// be able to read notes submitted"): the server decides (app.py
// /api/pea/history): Trainers and up read the notes on someone else's
// ratings, nobody reads them on their own. A Trainer finds a teammate from
// their own card ("A teammate's PEAs"); Team Leads and up open anyone's
// profile. The note is drawn as paragraphs and folds past a few lines, so a
// longer write-up (the deep dive) fits as it is.
//
// View as: the read goes through vaUrl, so the server answers as the person
// being viewed (their own profile: no notes, as they would see it).
// Nothing is saved; one person's read is kept in memory for a minute.

const PH_FRESH_MS = 60 * 1000;
const PH_PAGE = 10;                 // ratings shown, then Show more
const PH_NOTE_FOLD = 280;           // a note longer than this folds
const PH_CRUSHING = 2.75, PH_RISE = 1.75;   // pea_mine.TIERS
const PH_TREND_MAX = 16;            // points on a position's trend

let phCache = {};                   // key ('' = mine) -> {at, data, err, loading}
let phState = {};                   // key -> {pos, open, shown, notesOpen: Set}
let phMate = '';                    // the teammate a Trainer opened
let phMateQuery = '';

const phH = s => typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const phTier = v => v >= PH_CRUSHING ? 'good' : v >= PH_RISE ? 'warn' : 'bad';
const phTierLabel = v => v >= PH_CRUSHING ? 'Crushing It' : v >= PH_RISE ? 'On the Rise' : 'Not Yet';
const PH_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PH_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function phDate(at){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(at || ''));
  if(!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const year = new Date().getFullYear() === d.getFullYear() ? '' : `, ${d.getFullYear()}`;
  return `${PH_DAYS[d.getDay()]}, ${PH_MONTHS[d.getMonth()]} ${d.getDate()}${year}`;
}
function phShortDate(at){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(at || ''));
  return m ? `${PH_MONTHS[Number(m[2]) - 1]} ${Number(m[3])}` : '';
}
function phInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, '').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
function phStateOf(key){ return phState[key] || (phState[key] = {pos: '', open: '', shown: PH_PAGE, notesOpen: new Set()}); }

// The weakest step: the lowest score, unless every step scored the same.
function phWeakest(steps){
  const nums = (steps || []).map(Number);
  if(nums.length !== 5 || nums.some(n => !isFinite(n))) return [];
  const lo = Math.min(...nums);
  if(nums.every(n => n === lo)) return [];
  return nums.map((n, i) => n === lo ? i : -1).filter(i => i >= 0);
}
// One position's overall scores, oldest first, for its trend.
function phTrend(ratings, pos){
  return (ratings || []).filter(r => r.position === pos).slice(0, PH_TREND_MAX).reverse();
}

// ----- loading -----
function phUrl(key){
  const base = key ? `/api/pea/history?name=${encodeURIComponent(key)}` : '/api/pea/history';
  return typeof vaUrl === 'function' ? vaUrl(base) : base;
}
async function phLoad(key, force){
  const c = phCache[key] || (phCache[key] = {at: 0, data: null, err: '', loading: false});
  if(c.loading || (!force && c.data && Date.now() - c.at < PH_FRESH_MS)) return;
  c.loading = true;
  try{
    const res = await fetch(`${typeof API_BASE !== 'undefined' ? API_BASE : ''}${phUrl(key)}`, {credentials: 'same-origin', cache: 'no-store'});
    const d = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(d.error || 'Couldn’t reach the server. Try again.');
    c.data = d; c.err = ''; c.at = Date.now();
  }catch(e){ c.err = e.message; c.at = Date.now(); }
  finally{ c.loading = false; }
  if(typeof pfRenderIfShown === 'function') pfRenderIfShown();
}
// The key a profile reads by: '' for your own (and under View as, where the
// server answers as the person viewed), else their name.
function phKeyFor(name, mine){ return mine || (typeof vaActive === 'function' && vaActive()) ? '' : String(name || ''); }

// ----- drawing -----
function phStepsHtml(r, labels, es){
  const names = labels && labels.length === 5 ? labels : null;
  const weak = phWeakest(r.steps);
  return `<ol class="ph-steps">${r.steps.map((v, i) => {
    const pct = Math.max(4, Math.min(100, (Number(v) - 0) / 3 * 100));
    const isWeak = weak.includes(i);
    return `<li class="ph-step is-${phTier(v)}${isWeak ? ' is-weak' : ''}">
        <span class="ph-step-n">${i + 1}</span>
        <span class="ph-step-name">${phH(names ? names[i] : `Step ${i + 1}`)}${isWeak ? ` <span class="ph-weak">Weakest step${es('Weakest step')}</span>` : ''}</span>
        <span class="hub-meter is-sm ph-step-bar${pct < 30 ? ' is-low' : ''}" style="--p:${pct.toFixed(0)}"><i style="width:${pct.toFixed(0)}%"></i><b>${Number(v).toFixed(Number(v) % 1 ? 2 : 0)}</b></span>
      </li>`;
  }).join('')}</ol>`;
}
function phNoteHtml(key, r, i, notesShown){
  if(!notesShown) return '';
  const st = phStateOf(key);
  if(!r.note) return `<p class="ph-note-none">No note on this one.</p>`;
  const long = r.note.length > PH_NOTE_FOLD;
  const open = st.notesOpen.has(i);
  const text = long && !open ? r.note.slice(0, PH_NOTE_FOLD).replace(/\s+\S*$/, '') + '…' : r.note;
  const paras = text.split(/\n\s*\n|\r?\n/).map(p => p.trim()).filter(Boolean);
  return `<div class="ph-note">
      <span class="ph-note-hd">${r.rater ? `${phH(r.rater)}’s note` : 'Rater’s note'}</span>
      ${paras.map(p => `<p>${phH(p)}</p>`).join('')}
      ${long ? `<button type="button" class="ld-link" data-ph-note="${i}" data-ph-key="${phH(key)}">${open ? 'Show less' : 'Read all'}</button>` : ''}
    </div>`;
}
function phTrendHtml(points, pos){
  if(points.length < 2) return `<p class="ph-trend-one">${points.length ? 'One rating so far on this position. The trend shows from the second.' : ''}</p>`;
  const W = 320, H = 96, L = 26, R = 10, T = 10, B = 20;
  const x = i => L + (W - L - R) * (points.length === 1 ? 0.5 : i / (points.length - 1));
  const y = v => T + (H - T - B) * (1 - (Math.max(1, Math.min(3, v)) - 1) / 2);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.overall).toFixed(1)}`).join(' ');
  const first = points[0], last = points[points.length - 1];
  const delta = last.overall - first.overall;
  const words = Math.abs(delta) < 0.05 ? 'Holding steady' : delta > 0 ? `Up ${delta.toFixed(2)}` : `Down ${Math.abs(delta).toFixed(2)}`;
  return `<figure class="ph-trend" aria-label="${phH(pos)} trend: ${phH(words)} since ${phH(phShortDate(first.at))}">
      <figcaption><b class="is-${delta > 0.04 ? 'good' : delta < -0.04 ? 'bad' : 'quiet'}">${phH(words)}</b> since ${phH(phShortDate(first.at))} · last ${points.length} ratings</figcaption>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-hidden="true">
        <line class="ph-grid" x1="${L}" x2="${W - R}" y1="${y(3)}" y2="${y(3)}"/>
        <line class="ph-grid" x1="${L}" x2="${W - R}" y1="${y(1)}" y2="${y(1)}"/>
        <line class="ph-goal" x1="${L}" x2="${W - R}" y1="${y(PH_CRUSHING).toFixed(1)}" y2="${y(PH_CRUSHING).toFixed(1)}"/>
        <text class="ph-axis" x="${L - 6}" y="${y(3) + 4}" text-anchor="end">3</text>
        <text class="ph-axis" x="${L - 6}" y="${y(1) + 4}" text-anchor="end">1</text>
        <path class="ph-line" d="${line}"/>
        ${points.map((p, i) => `<circle class="ph-dot is-${phTier(p.overall)}" cx="${x(i).toFixed(1)}" cy="${y(p.overall).toFixed(1)}" r="4"/>`).join('')}
        <text class="ph-axis" x="${L}" y="${H - 4}">${phH(phShortDate(first.at))}</text>
        <text class="ph-axis" x="${W - R}" y="${H - 4}" text-anchor="end">${phH(phShortDate(last.at))}</text>
      </svg>
      <span class="ph-goal-key">Crushing It line at ${PH_CRUSHING}</span>
    </figure>`;
}
function phRowsHtml(key, d, list, es){
  const st = phStateOf(key);
  const shown = list.slice(0, st.shown);
  return `<ul class="ph-list">${shown.map(r => {
    const i = d.ratings.indexOf(r);
    const open = st.open === String(i);
    return `<li class="ph-row is-${phTier(r.overall)}${open ? ' is-open' : ''}">
        <button type="button" class="ph-head" data-ph-open="${i}" data-ph-key="${phH(key)}" aria-expanded="${open}">
          <span class="ph-score">${Number(r.overall).toFixed(2)}</span>
          <span class="ph-what"><span class="ph-pos">${phH(r.position)}</span>
            <span class="ph-meta">${phH(phDate(r.at))}${r.rater ? ` · by ${phH(r.rater)}` : ''}</span></span>
          ${d.notes && r.note ? '<span class="ph-has-note" title="Has a note">Note</span>' : ''}
          <span class="ph-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></span>
        </button>
        ${open ? `<div class="ph-body">
            <span class="ph-tier is-${phTier(r.overall)}">${phTierLabel(r.overall)}</span>
            ${phStepsHtml(r, (d.labels || {})[r.position], es)}
            ${phNoteHtml(key, r, i, d.notes)}
          </div>` : ''}
      </li>`;
  }).join('')}</ul>
  ${list.length > shown.length ? `<div class="pf-foot"><button type="button" class="ld-link" data-ph-more data-ph-key="${phH(key)}">Show ${Math.min(PH_PAGE, list.length - shown.length)} more of ${list.length - shown.length}${es('Show more')}</button></div>` : ''}`;
}
function phBodyHtml(key, es){
  const c = phCache[key];
  if(!c || (!c.data && !c.err)) return `<p class="pf-note pf-pad">Loading…${es('Loading…')}</p>`;
  if(!c.data) return `<p class="pf-note pf-pad">${phH(c.err)} <button type="button" class="ld-link" data-ph-retry data-ph-key="${phH(key)}">Try again</button></p>`;
  const d = c.data;
  if(!d.ratings || !d.ratings.length) return `<p class="pf-note pf-pad">No PEA ratings yet.${es('No PEA ratings yet')}</p>`;
  const st = phStateOf(key);
  const counts = {};
  d.ratings.forEach(r => { counts[r.position] = (counts[r.position] || 0) + 1; });
  const positions = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || a.localeCompare(b));
  if(st.pos && !counts[st.pos]) st.pos = '';
  const list = st.pos ? d.ratings.filter(r => r.position === st.pos) : d.ratings;
  const chip = (val, label, n) => `<button type="button" class="ph-chip${st.pos === val ? ' is-on' : ''}" data-ph-pos="${phH(val)}" data-ph-key="${phH(key)}" aria-pressed="${st.pos === val}">${phH(label)}<small>${n}</small></button>`;
  return `<div class="ph-chips" role="group" aria-label="Position">${chip('', 'All', d.ratings.length)}${positions.map(p => chip(p, p, counts[p])).join('')}</div>
    ${st.pos ? phTrendHtml(phTrend(d.ratings, st.pos), st.pos) : `<p class="ph-hint">Tap a rating for its five steps${d.notes ? ' and the rater’s note' : ''}. Pick a position for its trend.${es('Tap a rating for its five steps.')}</p>`}
    ${phRowsHtml(key, d, list, es)}`;
}

// The card on a profile's Growth tab. `mine`: the profile is the signed-in
// person's own; `es`: the profile's Spanish (profiles.js pfEs).
function phCardHtml(name, mine, es){
  es = typeof es === 'function' ? es : () => '';
  const key = phKeyFor(name, mine);
  const c = phCache[key];
  if(!c || (!c.loading && (!c.data && !c.err || Date.now() - c.at > PH_FRESH_MS))) setTimeout(() => phLoad(key, false), 0);
  const d = c && c.data;
  const n = d && d.ratings ? d.ratings.length : 0;
  const own = !key;
  return `<section class="pf-card ph-card" id="phCard">
      <div class="pf-hd"><span class="pf-eyebrow">${own ? 'My PEAs' : 'Every PEA'}${es('My PEAs')}</span><small>${n ? `${n} rating${n === 1 ? '' : 's'} · newest first` : 'Levelset'}</small></div>
      ${phBodyHtml(key, es)}
    </section>${own ? phMateHtml(d) : ''}`;
}

// A Trainer's way to a teammate's PEAs, notes included (the server sends
// `people` to a Trainer on their own card only).
function phMateHtml(d){
  if(!d || !Array.isArray(d.people) || !d.people.length) return '';
  if(phMate){
    return `<section class="pf-card ph-card ph-mate">
        <div class="pf-hd"><span class="pf-eyebrow">${phH(phMate)}’s PEAs</span><button type="button" class="ld-link" data-ph-mate-close>Close</button></div>
        ${(() => { const c = phCache[phMate]; if(!c || (!c.loading && !c.data && !c.err)) setTimeout(() => phLoad(phMate, false), 0); return phBodyHtml(phMate, () => ''); })()}
      </section>`;
  }
  const q = phMateQuery.trim().toLowerCase();
  const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const hits = q ? d.people.filter(n => q.split(/\s+/).every(w => fold(n).includes(fold(w)))).slice(0, 6) : [];
  return `<section class="pf-card ph-card ph-mate">
      <div class="pf-hd"><span class="pf-eyebrow">A teammate’s PEAs</span><small>Trainers: scores and notes</small></div>
      <label class="ph-find"><span class="sr-only">Find a teammate</span><input type="search" id="phMateFind" placeholder="Find a teammate" autocomplete="off" value="${phH(phMateQuery)}"></label>
      <ul class="ph-mates" id="phMateHits">${phMateHitsHtml(hits, q)}</ul>
    </section>`;
}
function phMateHitsHtml(hits, q){
  if(!q) return '';
  if(!hits.length) return '<li class="ph-mates-none">Nobody by that name.</li>';
  return hits.map(n => `<li><button type="button" class="ph-mate-row" data-ph-mate="${phH(n)}"><span class="ph-ini">${phH(phInitials(n))}</span>${phH(n)}</button></li>`).join('');
}

// A small trend for a row of PEA by position (profiles.js), once the card's
// ratings are in. '' until then, or with fewer than two ratings.
function phSparkHtml(name, mine, pos){
  const c = phCache[phKeyFor(name, mine)];
  const pts = c && c.data ? phTrend(c.data.ratings, pos) : [];
  if(pts.length < 2) return '';
  const W = 56, H = 20;
  const x = i => 2 + (W - 4) * i / (pts.length - 1);
  const y = v => 2 + (H - 4) * (1 - (Math.max(1, Math.min(3, v)) - 1) / 2);
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.overall).toFixed(1)}`).join(' ');
  return `<svg class="ph-spark" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true"><path d="${d}"/><circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(pts[pts.length - 1].overall).toFixed(1)}" r="2.4"/></svg>`;
}

// ----- taps -----
if(typeof document !== 'undefined') document.addEventListener('click', e => {
  const t = e.target.closest('[data-ph-open], [data-ph-pos], [data-ph-more], [data-ph-note], [data-ph-retry], [data-ph-mate], [data-ph-mate-close]');
  if(!t) return;
  const key = t.dataset.phKey || '';
  const st = phStateOf(key);
  if(t.dataset.phOpen !== undefined) st.open = st.open === t.dataset.phOpen ? '' : t.dataset.phOpen;
  else if(t.dataset.phPos !== undefined){ st.pos = t.dataset.phPos; st.open = ''; st.shown = PH_PAGE; }
  else if(t.hasAttribute('data-ph-more')) st.shown += PH_PAGE;
  else if(t.dataset.phNote !== undefined){ const i = Number(t.dataset.phNote); st.notesOpen.has(i) ? st.notesOpen.delete(i) : st.notesOpen.add(i); }
  else if(t.hasAttribute('data-ph-retry')){ phLoad(key, true); return; }
  else if(t.dataset.phMate){ phMate = t.dataset.phMate; phMateQuery = ''; phLoad(phMate, false); }
  else if(t.hasAttribute('data-ph-mate-close')) phMate = '';
  if(typeof pfRenderIfShown === 'function') pfRenderIfShown();
});
// Typing redraws the names under the box, never the box.
if(typeof document !== 'undefined') document.addEventListener('input', e => {
  if(!e.target || e.target.id !== 'phMateFind') return;
  phMateQuery = e.target.value;
  const mine = phCache[''] && phCache[''].data;
  const q = phMateQuery.trim().toLowerCase();
  const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const hits = mine && q ? (mine.people || []).filter(n => q.split(/\s+/).every(w => fold(n).includes(fold(w)))).slice(0, 6) : [];
  const box = document.getElementById('phMateHits');
  if(box) box.innerHTML = phMateHitsHtml(hits, q);
});

if(typeof module !== 'undefined') module.exports = {phWeakest, phTrend, phDate, phTierLabel};
