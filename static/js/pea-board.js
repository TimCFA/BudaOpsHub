// ===== PEAs (Tim, Dec 1 2026; "PEA Scores" until Dec 4 2026) =====
// "I need a live pea scoreboard more easily accessible than hiding in the TX
// scoreboard because i want my leaders accessing this information more."
//
// Its own page (/pea, Hub → Talent), for everyone signed in (Tim, Dec 2 2026:
// "accessible by all team members"; it was Team Leads and up). The server reads
// Levelset when the page opens (pea_board.py, app.py /api/pea/board), so it
// is as fresh as Levelset and never waits on a manager's sync; nothing is
// kept on the phone but what's on screen. Everyone sees every score, leaders'
// included (Tim, Dec 1 2026: "Everything Levelset shows"). The hub's own
// board names no rater; Levelset's own board does, with notes (Tim said
// that's fine, Dec 2 2026), and comes first on the page (Dec 3 2026).
//
// In Home's language: a navy banner for the one number (the share of scores
// Crushing It), big-number tiles for the three tiers, then People (each
// person with their positions as chips) or Positions (each with a bar of its
// tiers, opening to its people). The kitchen's side carries Spanish from the
// glossary's PEA Scores section; FOH stays English.
//
// Team and Raters (Tim, Dec 4 2026: "change PEA Scores to just PEAs and move
// a few things there ... I loved the team and raters pages to track upward
// and downward progression of our people and also how well leaders and
// trainers are doing with their submissions"): the two boards that sat in
// Directors → People (team-pea.js) are views of this page now, for whoever
// could open them there (a manager session: directors, the Admin Team, the
// manager PIN; `pscTeamShown`). They read the hub's synced ratings, not the
// live board, so they need nothing from /api/pea/board.

const PSC_FRESH_MS = 90 * 1000;          // pea_board: PEA_BOARD_FRESH
const PSC_SIDE_KEY = 'cfaBudaPeaSide';
const PSC_TIERS = [
  {key: 'crushing', label: 'Crushing It'},
  {key: 'rise', label: 'On the Rise'},
  {key: 'notyet', label: 'Not Yet'}
];
const PSC_SIDES = [
  {key: 'foh', label: 'Front'},
  {key: 'boh', label: 'Kitchen'},
  {key: 'more', label: 'Leaders & 3H'}
];

let pscData = null;        // the board, as /api/pea/board sent it
let pscAt = 0;             // when it came (ms)
let pscLoading = false;
let pscError = '';
let pscMode = 'people';    // 'people' | 'positions' | 'compare'
let pscQuery = '';
let pscOpenPos = '';       // the position whose people are open
let pscView = 'scores';   // 'scores' | 'team' | 'raters' (pscTeamShown only) | 'notes' (pscNotesShown, pea-notes.js)
let pscSide = (() => { try{ return localStorage.getItem(PSC_SIDE_KEY) || 'foh'; }catch(e){ return 'foh'; } })();

// Compare (Tim, Dec 3 2026: "selecting certain positions, analyzing PEA
// data"; he picked "rank and trend"): the positions picked on each side,
// remembered on the device.
const PSC_PICKS_KEY = 'cfaBudaPeaPicks';
let pscPicks = (() => { try{ const v = JSON.parse(localStorage.getItem(PSC_PICKS_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; }catch(e){ return {}; } })();
const PSC_CRUSHING = 2.75, PSC_RISE = 1.75;   // pea_mine.TIERS
function pscTierOf(avg){ return avg >= PSC_CRUSHING ? 'crushing' : avg >= PSC_RISE ? 'rise' : 'notyet'; }

// Everyone signed in by name or a manager PIN (navigation.js, bottom-nav.js can()).
// Trainers and up since Dec 13 2026 (Tim: "restrict this information for
// trainer and above"; it was everyone signed in from Dec 2). sign-in.js.
function pscShown(){ return typeof siTrainerOrUp === 'function' && siTrainerOrUp(); }
// Team and Raters: Team Leads and up (Tim, Dec 4 2026, his pick; they were a
// manager session's in Directors). A Team Lead's are read only (team-pea.js).
function pscTeamShown(){ return pscShown() && typeof siLeadOrUp === 'function' && siLeadOrUp() && typeof tpPeopleHtml === 'function'; }
// One of them is on screen (team-pea.js draws into this page then).
function pscTeamOn(){ return (pscView === 'team' || pscView === 'raters') && pscTeamShown(); }
// Notes: the PEAs with a note, Trainers and up (pea-notes.js; Tim, Dec 13 2026).
function pscNotesShown(){ return pscShown() && typeof pnShown === 'function' && pnShown(); }
function pscNotesOn(){ return pscView === 'notes' && pscNotesShown(); }
const PSC_VIEWS = [
  {key: 'scores', label: 'Scores'},
  {key: 'team', label: 'Team'},
  {key: 'raters', label: 'Raters'},
  {key: 'notes', label: 'Notes'}
];
function pscViewsOf(){
  return PSC_VIEWS.filter(v => v.key === 'scores' || (v.key === 'notes' ? pscNotesShown() : pscTeamShown()));
}
function pscViewOk(){ return pscViewsOf().some(v => v.key === pscView); }
function pscViewsHtml(){
  return `<div class="psc-views" role="tablist" aria-label="View">${pscViewsOf().map(v => `<button type="button" role="tab" data-psc-view="${v.key}" aria-selected="${pscView === v.key}" class="${pscView === v.key ? 'is-on' : ''}">${v.label}</button>`).join('')}</div>`;
}
// Open Team or Raters (and a person's profile on it) from elsewhere: an old
// Directors link, Profiles' "Add a note".
function pscOpenTeam(which, name){
  if(!pscTeamShown()) return;
  pscView = which === 'team' ? 'team' : 'raters';
  if(typeof tpOpen !== 'undefined') tpOpen = '';
  if(typeof launchShowTab === 'function') launchShowTab('pea');
  if(name && typeof tpOpenProfile === 'function') tpOpenProfile(name);
  else pscRender();
  if(typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, 0);
}
// Team or Raters, in this page: the quarter and Copy over the board, or Copy
// and PDF over an open profile (team-pea.js tpActionsHtml).
function pscTeamHtml(){
  if(typeof tpTab !== 'undefined') tpTab = pscView;
  // A Team Lead's phone asks the server for the ratings first (team-pea.js tpLeadLoad).
  const lead = typeof tpManager === 'function' && !tpManager() && typeof tpLeadLoad === 'function';
  if(lead){
    tpLeadLoad(false);
    if(!tpLead) return tpLeadState === 'error'
      ? '<div class="psc-banner is-bad"><span class="psc-k">PEAs</span><b>Couldn’t load the boards</b><span>Check the signal and open the page again.</span></div>'
      : '<div class="psc-banner is-loading"><span class="psc-k">PEAs</span><b>Reading the hub’s PEAs…</b></div>';
  }
  return typeof tpUsing === 'function' ? tpUsing(pscTeamParts) : pscTeamParts();
}
function pscTeamParts(){
  const body = tpPeopleHtml();
  const sub = typeof tpHeadSub === 'function' ? tpHeadSub() : '';
  return `<div class="psc-tp-head"><p class="psc-tp-sub">${sub}</p><div class="psc-tp-acts">${tpActionsHtml()}</div></div>
    <div class="psc-tp">${body}</div>`;
}

function pscEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s); }
// A phrase, and its Spanish on the kitchen's side.
function pscL(en, ...args){
  return PSC_BOARD_SHOWN && pscSide === 'boh' && typeof esHtml === 'function' ? esHtml(en, ...args) : '';
}
function pscInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
function pscDate(iso){
  const d = typeof parseLocalISODate === 'function' ? parseLocalISODate(iso) : new Date(iso + 'T12:00');
  return d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}
function pscClock(ms){ return new Date(ms).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}); }

async function pscLoad(force){
  if(pscLoading) return;
  if(!force && pscData && Date.now() - pscAt < PSC_FRESH_MS) return;
  pscLoading = true;
  pscRender();
  try{
    const res = await fetch(`${API_BASE}/api/pea/board`, {credentials: 'same-origin', cache: 'no-store'});
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.message || data.error || `HTTP ${res.status}`);
    pscData = data;
    pscAt = Date.now();
    pscError = '';
  }catch(err){
    pscError = err.message || 'The hub couldn’t reach Levelset.';
  }finally{
    pscLoading = false;
    pscRender();
    // Home's line waits on the board (pscHomeRow).
    const home = document.getElementById('homeView');
    if(home && home.classList.contains('active') && typeof renderRightNow === 'function') renderRightNow();
  }
}

// Home: one line on a Team Lead's and a director's Right Now card (right-now.js
// rnLeadCard): PEAs given per day this month (Tim, Dec 3 2026: "PEAs
// completed per day will be our metric"; it replaced the share of scores
// Crushing It, which stays on this page). The server counts every PEA dated
// this month, both sides and leaders', over the days the store has been open
// this month, today included (pea_board.board 'month'). Nothing until the
// board is in; Home asks for it once, after the page's own scripts (this file
// loads with the late ones).
let pscHomeAsked = 0;
const PSC_HOME_EVERY_MS = 10 * 60 * 1000;
function pscHomeRow(boh){
  if(!pscShown() || typeof rnRow !== 'function') return null;
  if(!pscData || Date.now() - pscAt > PSC_HOME_EVERY_MS){
    if(!pscLoading && Date.now() - pscHomeAsked > PSC_HOME_EVERY_MS){ pscHomeAsked = Date.now(); setTimeout(() => pscLoad(false), 0); }
    if(!pscData) return null;
  }
  const m = pscData.month;
  if(!m || !m.days) return null;
  const per = m.given / m.days;
  const shown = per >= 10 ? String(Math.round(per)) : per.toFixed(1);
  return rnRow(shown, `PEAs a day this month · ${m.given} given in ${m.days} day${m.days === 1 ? '' : 's'} open`,
    boh && typeof esText === 'function' ? esText('PEAs a day this month, N given in D days', m.given, m.days) : '', 'pea', '');
}

// Levelset's own board (Dec 2 2026): the server sends its link to whoever can
// open this page, never in the page's source. It is the first thing on the
// page and open from the start (Tim, Dec 3 2026: "the Levelset embedded
// attachment is the first thing that you see, and then our formatted way of
// organizing it is lower on the page"); Hide folds it for this visit.
let pscLevelsetOpen = true;
function pscLevelsetHtml(url){
  const u = pscEsc(url);
  return `<section class="psc-card psc-ls">
      <div class="psc-ls-head"><div><div class="psc-ls-k">From Levelset</div><div class="psc-ls-title">Levelset's own board</div><div class="psc-meta">Raters and notes included</div></div>
        <button type="button" class="psc-refresh" data-psc-levelset aria-expanded="${pscLevelsetOpen}">${pscLevelsetOpen ? 'Hide' : 'Show'}</button></div>
      ${pscLevelsetOpen ? `<iframe class="psc-ls-frame" src="${u}" title="Levelset Positional Excellence Scores" allowfullscreen></iframe>` : ''}
      <a class="psc-ls-link" href="${u}" target="_blank" rel="noopener noreferrer">Open in Levelset</a>
    </section>`;
}
// The board sits in its own slot, drawn again only when its link or Show /
// Hide changes (or on Refresh), so a tap on a side, People / Positions or a
// position never reloads Levelset inside it.
let pscLevelsetDrawn = '';
// Levelset's embedded board gave way to the hub's own PEA scores board (Tim,
// Dec 23 2026: "Build it as mocked up"; pea-scores-board.js), with "Open in
// Levelset" on it; true brings the embed back over it.
const PSC_LEVELSET_EMBED = false;
function pscBoardOn(){ return !PSC_LEVELSET_EMBED && typeof psbHtml === 'function'; }
function pscLevelsetSlot(slot, d){
  const key = d && d.levelsetUrl && !pscBoardOn() ? `${d.levelsetUrl}|${pscLevelsetOpen}` : '';
  if(slot.dataset.drawn === key && pscLevelsetDrawn === key) return;
  slot.innerHTML = key ? pscLevelsetHtml(d.levelsetUrl) : '';
  slot.dataset.drawn = pscLevelsetDrawn = key;
}

// The page opened (navigation.js).
function pscActivate(){
  if(typeof tpLeadState !== 'undefined' && tpLeadState === 'error') tpLeadState = '';   // try the Team Lead's read again
  if(!pscViewOk()) pscView = 'scores';
  pscRender();
  if(pscShown()) pscLoad(false);
}

function pscChip(c, withName){
  const label = withName ? c.name : c.position;
  return `<span class="psc-chip is-${c.tier}" title="${pscEsc(`${PSC_TIERS.find(t => t.key === c.tier).label} · last rated ${pscDate(c.last)}`)}"><span>${pscEsc(label)}</span><b>${c.avg.toFixed(2)}</b></span>`;
}

function pscPeopleHtml(side){
  const q = pscQuery.trim().toLowerCase();
  const people = side.people.filter(p => !q || p.name.toLowerCase().includes(q));
  if(!people.length) return `<p class="psc-none">${q ? `Nobody matches “${pscEsc(pscQuery.trim())}”.` : 'Nobody rated here in the last 90 days.'}</p>`;
  return `<ul class="psc-people">${people.map(p => `<li class="psc-person">
      <span class="psc-init" aria-hidden="true">${pscEsc(pscInitials(p.name))}</span>
      <div class="psc-who"><div class="psc-name">${pscEsc(p.name)}</div><div class="psc-meta">Last rated ${pscEsc(pscDate(p.last))}</div>
        <div class="psc-chips">${p.positions.map(c => pscChip(c)).join('')}</div></div>
    </li>`).join('')}</ul>`;
}

function pscBar(counts){
  const n = counts.crushing + counts.rise + counts.notyet || 1;
  return `<span class="psc-bar" aria-hidden="true">${PSC_TIERS.map(t => counts[t.key] ? `<i class="is-${t.key}" style="width:${(counts[t.key] / n * 100).toFixed(1)}%"></i>` : '').join('')}</span>`;
}

function pscPositionsHtml(side){
  if(!side.positions.length) return '<p class="psc-none">No positions rated here in the last 90 days.</p>';
  return `<ul class="psc-positions">${side.positions.map(p => {
    const open = pscOpenPos === p.position, total = p.people.length;
    return `<li class="psc-pos${open ? ' is-open' : ''}">
      <button type="button" class="psc-pos-row" data-psc-pos="${pscEsc(p.position)}" aria-expanded="${open}">
        <span class="psc-pos-name">${pscEsc(p.position)}${typeof esPlace === 'function' && pscSide === 'boh' && esPlace(p.position) ? ` <span class="es" lang="es">${pscEsc(esPlace(p.position))}</span>` : ''}</span>
        <span class="psc-pos-avg is-${p.tier}">${p.avg.toFixed(2)}</span>
        ${pscBar(p.counts)}
        <span class="psc-pos-sub">${p.counts.crushing} of ${total} Crushing It${pscL('N of M Crushing It', p.counts.crushing, total)}</span>
      </button>
      ${open ? `<div class="psc-chips psc-pos-people">${p.people.map(x => pscChip(x, true)).join('')}</div>` : ''}
    </li>`;
  }).join('')}</ul>`;
}

// ----- Compare: pick positions, rank everyone on them, and each one's trend -----
function pscPicked(side){
  const have = new Set(side.positions.map(p => p.position));
  return (Array.isArray(pscPicks[pscSide]) ? pscPicks[pscSide] : []).filter(p => have.has(p));
}

// A position's average PEA by week, last 13 weeks (pea_board.TREND_WEEKS): a
// navy line on Home's track, a dashed green line where Crushing It starts.
function pscSpark(trend){
  const W = 260, H = 64, pad = 6, n = trend.length;
  const x = i => pad + i * (W - pad * 2) / Math.max(1, n - 1);
  const y = v => H - pad - (Math.max(1, Math.min(3, v)) - 1) / 2 * (H - pad * 2);
  let path = '', dots = '', on = false;
  trend.forEach((w, i) => {
    if(w.avg == null){ on = false; return; }
    path += `${on ? 'L' : 'M'}${x(i).toFixed(1)} ${y(w.avg).toFixed(1)} `;
    dots += `<circle cx="${x(i).toFixed(1)}" cy="${y(w.avg).toFixed(1)}" r="3"><title>Week of ${pscEsc(pscDate(w.from))}: ${w.avg.toFixed(2)} (${w.n} PEA${w.n === 1 ? '' : 's'})</title></circle>`;
    on = true;
  });
  return `<svg class="psc-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Average PEA by week">
      <line class="psc-spark-goal" x1="${pad}" x2="${W - pad}" y1="${y(PSC_CRUSHING).toFixed(1)}" y2="${y(PSC_CRUSHING).toFixed(1)}"/>
      ${path ? `<path d="${path.trim()}"/>` : ''}${dots}
    </svg>`;
}

function pscCompareHtml(side){
  const picked = pscPicked(side);
  const chips = `<div class="psc-picks" role="group" aria-label="Positions">${side.positions.map(p => {
    const on = picked.includes(p.position);
    const es = pscSide === 'boh' && typeof esPlace === 'function' && esPlace(p.position) ? ` <span class="es" lang="es">${pscEsc(esPlace(p.position))}</span>` : '';
    return `<button type="button" class="psc-pick${on ? ' is-on' : ''}" data-psc-pick="${pscEsc(p.position)}" aria-pressed="${on}">${pscEsc(p.position)}${es}</button>`;
  }).join('')}</div>`;
  if(!side.positions.length) return '<section class="psc-card"><p class="psc-none">No positions rated here in the last 90 days.</p></section>';
  if(!picked.length){
    return `${chips}<section class="psc-card"><p class="psc-none">Pick one or more positions to rank everyone on them and see how each has trended.${pscL('Pick positions to compare')}</p></section>`;
  }
  const rows = side.positions.filter(p => picked.includes(p.position));
  const trends = `<section class="psc-card psc-trends">
      <div class="psc-sec-k">Average PEA by week, last 13 weeks${pscL('Average PEA by week')}</div>
      ${rows.map(p => {
        const t = p.trend || [], got = t.filter(w => w.avg != null);
        const peas = t.reduce((a, w) => a + w.n, 0);
        // Its last three rated weeks against its first three, so one odd week
        // doesn't swing it (weighted by the PEAs in them).
        const k = Math.min(3, Math.floor(got.length / 2));
        const mean = ws => ws.reduce((a, w) => a + w.avg * w.n, 0) / ws.reduce((a, w) => a + w.n, 0);
        const move = k ? mean(got.slice(-k)) - mean(got.slice(0, k)) : 0;
        const dir = !k ? 'Too few weeks to tell' : Math.abs(move) < 0.05 ? 'Steady' : move > 0 ? `Up ${move.toFixed(2)}` : `Down ${Math.abs(move).toFixed(2)}`;
        return `<div class="psc-trend">
          <div class="psc-trend-top"><span class="psc-pos-name">${pscEsc(p.position)}</span><span class="psc-pos-avg is-${p.tier}">${p.avg.toFixed(2)}</span></div>
          ${pscSpark(t)}
          <div class="psc-pos-sub">${peas} PEA${peas === 1 ? '' : 's'} in 13 weeks · ${dir}${k ? ' from its first weeks to its latest' : ''}${pscL('N PEAs in 13 weeks', peas)}</div>
        </div>`;
      }).join('')}
    </section>`;
  // Everyone rated on any picked position, ranked by their average across them
  // (each position's score is their latest four, as everywhere in the hub).
  const people = side.people.map(person => {
    const cells = picked.map(pos => person.positions.find(c => c.position === pos) || null);
    const got = cells.filter(Boolean);
    if(!got.length) return null;
    return {name: person.name, cells, got: got.length, avg: got.reduce((a, c) => a + c.avg, 0) / got.length};
  }).filter(Boolean).sort((a, b) => b.got - a.got || b.avg - a.avg || a.name.localeCompare(b.name));
  const rank = `<section class="psc-card psc-rank">
      <div class="psc-sec-k">Ranked on ${picked.length === 1 ? pscEsc(picked[0]) : `${picked.length} positions`}${pscL('Ranked')}</div>
      <ol class="psc-rank-list">${people.map((r, i) => `<li class="psc-rank-row">
        <span class="psc-rank-n">${i + 1}</span>
        <div class="psc-who"><div class="psc-name">${pscEsc(r.name)}</div>
          ${picked.length > 1 ? `<div class="psc-chips">${r.cells.map((c, j) => c ? pscChip(c) : `<span class="psc-chip is-none"><span>${pscEsc(picked[j])}</span><b>—</b></span>`).join('')}</div>` : `<div class="psc-meta">Last rated ${pscEsc(pscDate(r.cells[0].last))}</div>`}</div>
        <span class="psc-pos-avg is-${pscTierOf(Math.round(r.avg * 100) / 100)}">${r.avg.toFixed(2)}</span>
      </li>`).join('')}</ol>
      ${picked.length > 1 ? `<p class="psc-foot psc-rank-foot">Rated on every picked position first, then by their average across them.${pscL('Rank foot')}</p>` : ''}
    </section>`;
  return chips + trends + rank;
}

// ===== Insights (Tim, Dec 4 2026) =====
// "get rid of the pea viewer at the bottom of the PEAs page. Just keep the
// embedded functionality and get rid of the one we made for now. Lets replace
// it with just a way to gain insights on PEA completions and scores, what is
// the story the scores are telling us." The hub's own board (the side tabs,
// the tiers, People / Positions / Compare above) is kept in this file behind
// `PSC_BOARD_SHOWN`; `true` brings it back as it was. Compare's position
// trends live on here as "Positions moving".
//
// The server writes the story (pea_insights.py, sent with /api/pea/board as
// `insights`): a sentence a card, a line of evidence, a tone and the numbers
// for a small chart. Everyone signed in reads the store's and the positions'
// story with no one named; Team Leads and up also see who is waiting, who
// moved a tier and who gives the PEAs, and Rater calibration: each rater
// stricter or more generous than the rest, and one to one (Tim, Dec 4 2026). All / Front / Kitchen. English only for now.
const PSC_BOARD_SHOWN = false;
const PSC_SCOPE_KEY = 'cfaBudaPeaScope';
const PSC_SCOPES = [{key: 'all', label: 'All'}, {key: 'foh', label: 'Front'}, {key: 'boh', label: 'Kitchen'}];
let pscScope = (() => { try{ const v = localStorage.getItem(PSC_SCOPE_KEY); return ['all', 'foh', 'boh'].includes(v) ? v : 'all'; }catch(e){ return 'all'; } })();
const PSC_CHAPTERS = [
  {key: 'completions', label: 'Completions', sub: 'Are PEAs getting done, on whom, where and when'},
  {key: 'scores', label: 'Scores', sub: 'Where the scores are heading and why'}
];
const PSC_CARD_LABELS = {
  pace: 'Pace', reach: 'Reach', where: 'Where', when: 'When', givers: 'Who gives them',
  direction: 'Direction', movers: 'Positions moving', holding: 'What holds scores back',
  people: 'People moving', calibration: 'Rater calibration'
};
const PSC_TIER_NAMES = {crushing: 'Crushing It', rise: 'On the Rise', notyet: 'Not Yet'};
const PSC_TONE_WORD = {good: 'Going well', bad: 'Needs someone', info: 'Worth knowing'};

// Rows of horizontal bars: [{label, n, shown, sub, tone}], scaled to the largest.
function pscBars(rows, opts){
  const o = opts || {};
  const max = Math.max(1, ...rows.map(r => Math.abs(r.n)));
  return `<ul class="psi-bars${o.cls ? ' ' + o.cls : ''}">${rows.map(r => `<li class="psi-bar-row${r.tone ? ' is-' + r.tone : ''}">
      <span class="psi-bar-label">${pscEsc(r.label)}${r.sub ? `<small>${pscEsc(r.sub)}</small>` : ''}</span>
      <span class="psi-bar-track"><i style="width:${Math.max(2, Math.round(Math.abs(r.n) / max * 100))}%"></i></span>
      <b class="psi-bar-n">${pscEsc(r.shown != null ? r.shown : r.n)}</b></li>`).join('')}</ul>`;
}
// Columns (weeks, dayparts, days): [{label, n, now}].
function pscCols(cols, opts){
  const o = opts || {};
  const max = Math.max(1, ...cols.map(c => c.n));
  return `<div class="psi-cols${o.cls ? ' ' + o.cls : ''}" role="img" aria-label="${pscEsc(o.aria || '')}">${cols.map(c => `<div class="psi-col${c.now ? ' is-now' : ''}">
      <b>${o.values === false ? '' : c.n}</b><span class="psi-col-bar"><i style="height:${Math.max(3, Math.round(c.n / max * 100))}%"></i></span><small>${pscEsc(c.label)}</small></div>`).join('')}</div>`;
}
// Names (Team Leads and up only; the server sends none to anyone else).
function pscNames(list, note, more){
  if(!Array.isArray(list) || !list.length) return '';
  return `<ul class="psi-names">${list.map(x => `<li><span class="psc-init">${pscEsc(pscInitials(x.name))}</span><span class="psi-name">${pscEsc(x.name)}</span><small>${pscEsc(note(x))}</small></li>`).join('')}</ul>
    ${more ? `<p class="psi-more">and ${more} more</p>` : ''}`;
}
let pscOpenRater = '';   // the rater open one to one on Rater calibration
function pscShortName(n){ const w = String(n || '').split(/\s+/).filter(Boolean); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : (w[0] || ''); }
function pscSigned(n){ return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2); }

// What each card draws under its sentence.
function pscEvidence(c){
  switch(c.key){
    case 'pace': {
      const w = c.weeks || [];
      return pscCols(w.map((x, i) => ({label: i === w.length - 1 ? 'Now' : (i % 3 === 0 ? pscDate(x.from) : ''), n: x.n, now: i === w.length - 1})),
        {cls: 'is-weeks', values: false, aria: 'PEAs each week, the last 13'})
        + `<div class="psi-stats"><div><b>${c.perDay}</b><small>a day this month</small></div>${c.lastPerDay != null ? `<div><b>${c.lastPerDay}</b><small>a day last month</small></div>` : ''}</div>`;
    }
    case 'reach': {
      const pct = c.people ? Math.round(c.reached / c.people * 100) : 0;
      return `<div class="psi-meter"><span class="psi-meter-track"><i style="width:${pct}%"></i></span><b>${c.reached} of ${c.people}</b></div>`
        + (c.names ? `<div class="psi-sub">Waiting longest</div>${pscNames(c.names, x => `${x.note} · ${x.days} days`, c.more)}` : '');
    }
    case 'where':
      return pscBars((c.positions || []).map(p => ({label: p.position, sub: `${p.people} rated there`, n: p.n,
        tone: p.per < 0.5 ? 'bad' : ''})));
    case 'when':
      return `<div class="psi-two"><div><div class="psi-sub">By daypart</div>${pscBars((c.dayparts || []).map(x => ({label: x.name, n: x.n})))}</div>
        <div><div class="psi-sub">By day</div>${pscCols((c.weekdays || []).map(x => ({label: x.name, n: x.n})), {aria: 'PEAs by day of the week'})}</div></div>`;
    case 'givers':
      return pscBars((c.raters || []).map(r => ({label: r.name, n: r.n}))) + (c.more ? `<p class="psi-more">and ${c.more} more</p>` : '');
    case 'direction': {
      const t = c.tiers || {}, n = (t.crushing || 0) + (t.rise || 0) + (t.notyet || 0);
      const bar = n ? ['crushing', 'rise', 'notyet'].map(k => t[k] ? `<i class="is-${k}" style="width:${t[k] / n * 100}%"></i>` : '').join('') : '';
      return `<div class="psc-bar psi-tierbar">${bar}</div>
        <div class="psi-stats">${['crushing', 'rise', 'notyet'].map(k => `<div class="is-${k}"><b>${t[k] || 0}</b><small>${PSC_TIER_NAMES[k]}</small></div>`).join('')}</div>
        ${c.avg != null ? `<div class="psi-stats is-pair"><div><b>${c.avg.toFixed(2)}</b><small>average PEA, last 30 days</small></div>${c.avgWas != null ? `<div><b>${c.avgWas.toFixed(2)}</b><small>the 30 before</small></div>` : ''}</div>` : ''}`;
    }
    case 'movers':
      return `<ul class="psi-moves">${(c.positions || []).map(m => {
        const tone = m.move >= 0.15 ? 'good' : m.move <= -0.15 ? 'bad' : '';
        return `<li class="${tone ? 'is-' + tone : ''}"><span class="psi-name">${pscEsc(m.position)}</span>
          <span class="psi-from">${m.was.toFixed(2)} → <b>${m.avg.toFixed(2)}</b></span><span class="psi-delta">${pscSigned(m.move)}</span></li>`;
      }).join('')}</ul>`;
    case 'holding':
      return `<ul class="psi-moves is-steps">${(c.positions || []).map(p => `<li><span class="psi-name">${pscEsc(p.position)}<small>${pscEsc(p.step)}</small></span>
          <span class="psi-from">${p.avg.toFixed(2)} <small>of ${p.overall.toFixed(2)}</small></span></li>`).join('')}</ul>`;
    case 'people': {
      const tierNote = x => `${x.position} · ${PSC_TIER_NAMES[x.from]} → ${PSC_TIER_NAMES[x.to]}`;
      return `<div class="psi-stats"><div class="is-crushing"><b>${c.up}</b><small>moved up a tier</small></div><div class="is-notyet"><b>${c.down}</b><small>moved down</small></div><div><b>${c.new}</b><small>new scores</small></div></div>`
        + (c.upNames && c.upNames.length ? `<div class="psi-sub">Moved up</div>${pscNames(c.upNames, tierNote)}` : '')
        + (c.downNames && c.downNames.length ? `<div class="psi-sub">Moved down</div>${pscNames(c.downNames, tierNote)}` : '');
    }
    case 'calibration': {
      // Each rater on a line from stricter to more generous, a tap opens them
      // one to one against each other rater (Tim, Dec 4 2026).
      const lean = {strict: 'Stricter', even: 'In step', generous: 'More generous'};
      const of = r => r.sameGap != null ? r.sameGap : r.gap;
      const span = Math.max(0.6, ...(c.raters || []).map(r => Math.abs(of(r))));
      const bar = g => {
        const w = Math.min(50, Math.abs(g) / span * 50);
        return `<span class="psi-div" aria-hidden="true"><i class="${Math.abs(g) >= 0.15 ? 'is-lean' : ''}" style="${g < 0 ? `right:50%` : `left:50%`};width:${w}%"></i></span>`;
      };
      const rows = (c.raters || []).map(r => {
        const open = pscOpenRater === r.name;
        const basis = r.sameGap != null ? `${r.sameN} side-by-side PEAs` : `${r.n} PEAs, same positions`;
        return `<li class="psi-rater${open ? ' is-open' : ''}">
          <button type="button" class="psi-rater-row" data-psi-rater="${pscEsc(r.name)}" aria-expanded="${open}">
            <span class="psi-name">${pscEsc(r.name)}<small>${pscEsc(basis)}</small></span>
            ${bar(of(r))}
            <span class="psi-lean is-${r.lean}">${lean[r.lean]}<b>${pscSigned(of(r))}</b></span>
          </button>
          ${open ? `<div class="psi-vs">${r.vs && r.vs.length ? `<div class="psi-sub">One to one, on the same people</div><ul>${r.vs.map(v => `<li><span class="psi-name">${pscEsc(v.name)}<small>${v.n} comparisons</small></span>${bar(v.gap)}<span class="psi-lean is-${v.gap >= 0.15 ? 'generous' : v.gap <= -0.15 ? 'strict' : 'even'}">${v.gap >= 0.15 ? 'Higher' : v.gap <= -0.15 ? 'Lower' : 'Alike'}<b>${pscSigned(v.gap)}</b></span></li>`).join('')}</ul>`
            : '<p class="psi-more">Not enough of the same people rated by both yet.</p>'}
            <p class="psi-more">${r.n} PEAs in 90 days. ${pscSigned(r.gap)} against everyone's average on the same positions${r.sameGap != null ? `; ${pscSigned(r.sameGap)} against others rating the same person on the same position within two weeks` : ''}.</p></div>` : ''}
        </li>`;
      }).join('');
      const pairs = (c.pairs || []).filter(p => Math.abs(p.gap) >= 0.15);
      return `<div class="psi-rater-row psi-div-key" aria-hidden="true"><span></span><span class="psi-div-words"><span>‹ Stricter</span><span>Generous ›</span></span><span class="psi-lean"></span></div>
        <ul class="psi-raters">${rows}</ul>
        ${pairs.length ? `<div class="psi-sub">Furthest apart, one to one</div><ul class="psi-moves">${pairs.map(p => `<li><span class="psi-name">${pscEsc(p.a)} and ${pscEsc(p.b)}<small>${p.n} comparisons on the same people</small></span><span class="psi-from">${pscEsc(pscShortName(p.a))} higher</span><span class="psi-delta">${pscSigned(p.gap)}</span></li>`).join('')}</ul>` : ''}`;
    }
  }
  return '';
}
// Shorter by choice (Tim, Dec 5 2026: "its a lot of information so we might
// want a way to minimize it per the preference of whoever is using it"):
// tabs, Overview first (the banner and every card's sentence, a tap opens
// that card where it lives), then Completions, Scores and Raters (who gives
// the PEAs and Rater calibration, Team Leads and up); each card folds to its
// sentence, and the tab and the cards someone opened are kept on the device.
const PSC_INS_TAB_KEY = 'cfaBudaPeaInsTab';
const PSC_INS_OPEN_KEY = 'cfaBudaPeaInsOpen';
const PSC_INS_TABS = [
  {key: 'overview', label: 'Overview'},
  {key: 'completions', label: 'Completions'},
  {key: 'scores', label: 'Scores'},
  {key: 'raters', label: 'Who rates'}   // not "Raters": that is the board at the top
];
const PSC_RATER_CARDS = ['givers', 'calibration'];
let pscInsTab = (() => { try{ return localStorage.getItem(PSC_INS_TAB_KEY) || 'overview'; }catch(e){ return 'overview'; } })();
let pscInsOpen = (() => { try{ const v = JSON.parse(localStorage.getItem(PSC_INS_OPEN_KEY) || '[]'); return Array.isArray(v) ? v : []; }catch(e){ return []; } })();
function pscInsSave(){
  try{ localStorage.setItem(PSC_INS_TAB_KEY, pscInsTab); localStorage.setItem(PSC_INS_OPEN_KEY, JSON.stringify(pscInsOpen)); }catch(e){ /* this visit only */ }
}
function pscTabOf(c){ return PSC_RATER_CARDS.includes(c.key) ? 'raters' : c.chapter; }
function pscInsightCard(c){
  const open = pscInsOpen.includes(c.key);
  return `<article class="psi-card is-${c.tone}${open ? ' is-open' : ''}" data-psi="${pscEsc(c.key)}">
      <button type="button" class="psi-fold" data-psi-toggle="${pscEsc(c.key)}" aria-expanded="${open}">
        <span class="psi-k"><span>${pscEsc(PSC_CARD_LABELS[c.key] || c.key)}</span><em>${PSC_TONE_WORD[c.tone] || ''}</em></span>
        <span class="psi-head">${pscEsc(c.headline)}</span>
        <span class="psi-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>
      </button>
      ${open ? `<div class="psi-ev">${pscEvidence(c)}</div><p class="psi-detail">${pscEsc(c.detail)}</p>` : ''}
    </article>`;
}
function pscInsightsHtml(d){
  const all = d && d.insights;
  const here = all && all[pscScope];
  const scopes = `<div class="psc-sides psi-scopes" role="tablist" aria-label="Side">${PSC_SCOPES.map(s => `<button type="button" role="tab" data-psc-scope="${s.key}" aria-selected="${s.key === pscScope}" class="${s.key === pscScope ? 'is-on' : ''}">${s.label}</button>`).join('')}</div>`;
  if(!here || !here.cards || !here.cards.length){
    return `${scopes}<div class="psc-banner"><span class="psc-k">The story</span><b class="psi-quiet">No PEAs here in the last 90 days</b></div>`;
  }
  const tabs = PSC_INS_TABS.filter(t => t.key === 'overview' || here.cards.some(c => pscTabOf(c) === t.key));
  if(!tabs.some(t => t.key === pscInsTab)) pscInsTab = 'overview';
  const tabRow = `<div class="psi-tabs" role="tablist" aria-label="Insights">${tabs.map(t => {
      const bad = t.key !== 'overview' && here.cards.some(c => pscTabOf(c) === t.key && c.tone === 'bad');
      return `<button type="button" role="tab" data-psi-tab="${t.key}" aria-selected="${t.key === pscInsTab}" class="${t.key === pscInsTab ? 'is-on' : ''}">${t.label}${bad ? '<i class="psi-dot" aria-label="needs someone"></i>' : ''}</button>`;
    }).join('')}</div>`;
  if(pscInsTab === 'overview'){
    const summary = `<div class="psc-banner psi-summary"><span class="psc-k">The story right now</span>
        <ul>${here.summary.map(s => `<li class="is-${s.tone}"><i aria-hidden="true"></i>${pscEsc(s.text)}</li>`).join('')}</ul>
        <span>${here.ratings} PEAs in the last 90 days</span></div>`;
    const groups = tabs.filter(t => t.key !== 'overview').map(t => {
      const cards = here.cards.filter(c => pscTabOf(c) === t.key);
      return `<section class="psi-ov"><h3>${t.label}</h3><ul>${cards.map(c => `<li><button type="button" class="psi-ov-row is-${c.tone}" data-psi-go="${pscEsc(c.key)}" data-psi-to="${t.key}">
          <i aria-hidden="true"></i><span><small>${pscEsc(PSC_CARD_LABELS[c.key] || c.key)}</small>${pscEsc(c.headline)}</span>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button></li>`).join('')}</ul></section>`;
    }).join('');
    return scopes + tabRow + summary + `<div class="psi-ov-wrap">${groups}</div>`;
  }
  const cards = here.cards.filter(c => pscTabOf(c) === pscInsTab);
  const allOpen = cards.every(c => pscInsOpen.includes(c.key));
  const sub = {completions: 'Are PEAs getting done, on whom, where and when', scores: 'Where the scores are heading and why',
    raters: 'Who gives the PEAs, and how alike they rate'}[pscInsTab] || '';
  return scopes + tabRow + `<div class="psi-ch-head psi-ch-bar"><p>${sub}</p>
      <button type="button" class="psc-refresh psi-all" data-psi-all="${allOpen ? 'fold' : 'open'}">${allOpen ? 'Fold all' : 'Open all'}</button></div>
    <div class="psi-grid">${cards.map(pscInsightCard).join('')}</div>`;
}

function pscRender(){
  const root = document.getElementById('peaRoot');
  if(!root) return;
  if(!pscShown()){
    const out = typeof scSignedOut === 'function' && scSignedOut();
    root.innerHTML = `<div class="psc-head"><h2 class="psc-title">PEAs</h2></div><p class="psc-none">${out ? 'Sign in with your clock-in PIN to see the PEAs.' : 'The store’s PEAs are for Trainers and up. Your own scores are on your Home and your profile.'}</p>`;
    return;
  }
  const d = pscData;
  const sides = d ? PSC_SIDES.filter(s => s.key !== 'more' || d.sides.more.people.length) : PSC_SIDES.slice(0, 2);
  if(!sides.some(s => s.key === pscSide)) pscSide = 'foh';
  const side = d && d.sides[pscSide];
  let body = '';
  if(!d){
    body = pscError
      ? `<div class="psc-banner is-bad"><span class="psc-k">Levelset</span><b>Couldn’t load the scores</b><span>${pscEsc(pscError)}</span></div>`
      : '<div class="psc-banner is-loading"><span class="psc-k">PEAs</span><b>Reading Levelset…</b></div>';
  } else {
    const c = side.counts, n = c.crushing + c.rise + c.notyet;
    const share = n ? Math.round(c.crushing / n * 100) : 0;
    body = `<div class="psc-banner">
        <span class="psc-k">Crushing It${pscL('Crushing It')}</span>
        <b>${n ? share + '%' : '—'}</b>
        <span>${n ? `of ${n} scores · ${side.week} PEA${side.week === 1 ? '' : 's'} in the last 7 days` : 'No ratings in the last 90 days'}${n ? pscL('of N scores, W PEAs this week', n, side.week) : ''}</span>
      </div>
      <div class="psc-tiles">${PSC_TIERS.map(t => `<div class="psc-tile is-${t.key}"><b>${c[t.key]}</b><small>${t.label}${pscL(t.label)}</small></div>`).join('')}</div>
      <div class="psc-tools">
        <div class="psc-seg" role="tablist" aria-label="Show">
          <button type="button" role="tab" data-psc-mode="people" aria-selected="${pscMode === 'people'}" class="${pscMode === 'people' ? 'is-on' : ''}">People${pscL('People')}</button>
          <button type="button" role="tab" data-psc-mode="positions" aria-selected="${pscMode === 'positions'}" class="${pscMode === 'positions' ? 'is-on' : ''}">Positions${pscL('Positions')}</button>
          <button type="button" role="tab" data-psc-mode="compare" aria-selected="${pscMode === 'compare'}" class="${pscMode === 'compare' ? 'is-on' : ''}">Compare${pscL('Compare')}</button>
        </div>
        ${pscMode === 'people' ? `<label class="psc-search"><input type="search" id="pscSearch" placeholder="Find a person" aria-label="Find a person" autocomplete="off" value="${pscEsc(pscQuery)}"></label>` : ''}
      </div>
      ${pscMode === 'compare' ? `<div class="psc-compare">${pscCompareHtml(side)}</div>` : `<section class="psc-card" id="pscList">${pscMode === 'people' ? pscPeopleHtml(side) : pscPositionsHtml(side)}</section>`}`;
  }
  const foot = d
    ? `${d.stale ? 'Levelset didn’t answer just now: showing' : 'Live from Levelset,'} ${pscEsc(pscClock(d.fetchedAt))} · last ${d.windowDays || 90} days · latest 4 ratings per position`
    : '';
  // Title, then Levelset's own board, then the hub's own (Tim, Dec 3 2026).
  let head = root.querySelector(':scope > .psc-head-slot'), ls = root.querySelector(':scope > .psc-ls-slot'), main = root.querySelector(':scope > .psc-main');
  if(!head || !ls || !main){
    root.innerHTML = '<div class="psc-head-slot"></div><div class="psc-ls-slot"></div><div class="psc-main"></div>';
    head = root.children[0]; ls = root.children[1]; main = root.children[2];
    pscLevelsetDrawn = '';
  }
  if(!pscViewOk()) pscView = 'scores';
  const team = pscTeamOn(), notes = pscNotesOn();
  const up = typeof bnavCan === 'function' && bnavCan('talent') ? `<button type="button" class="tr-crumb" data-launch-go="talent"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>Talent${pscL('Talent')}</button>` : '';
  head.innerHTML = `${up}<div class="psc-head"><h2 class="psc-title">PEAs${team ? '' : pscL('PEAs')}</h2>
      ${team ? '' : `<button type="button" class="psc-refresh" data-psc-refresh ${pscLoading ? 'disabled' : ''}>${pscLoading ? 'Updating…' : 'Refresh'}${pscLoading ? '' : pscL('Refresh')}</button>`}</div>
    ${pscViewsOf().length > 1 && !(team && typeof tpOpen !== 'undefined' && tpOpen) ? pscViewsHtml() : ''}`;
  // Levelset's board stays in its slot under Team and Raters, only hidden,
  // so coming back to Scores never reloads it.
  ls.hidden = team || notes;
  pscLevelsetSlot(ls, d);
  if(team){ main.innerHTML = pscTeamHtml(); return; }
  if(notes){ main.innerHTML = `<div class="pn">${pnHtml()}</div>`; return; }
  if(!PSC_BOARD_SHOWN){
    const board = pscBoardOn() ? psbHtml() : '';
    if(board && typeof psbSheetOn === 'function' && psbSheetOn()){ main.innerHTML = board; return; }
    const top = d ? pscInsightsHtml(d) : body;
    const keepPills = typeof hubKeepPills === 'function' ? hubKeepPills(main, '.psi-tabs') : () => {};
    main.innerHTML = `${board}${d && (d.levelsetUrl || board) ? '<div class="psc-ours">Insights: the story our PEAs tell</div>' : ''}
      <div class="psi">${top}</div>
      ${foot ? `<p class="psc-foot">${foot.replace(' · latest 4 ratings per position', ' · a score is the latest 4 ratings on a position')}</p>` : ''}`;
    keepPills();
    return;
  }
  main.innerHTML = `${d && d.levelsetUrl ? `<div class="psc-ours">In the hub, by side and position${pscL('In the hub, by side and position')}</div>` : ''}
    <div class="psc-sides" role="tablist" aria-label="Side">${sides.map(s => `<button type="button" role="tab" data-psc-side="${s.key}" aria-selected="${s.key === pscSide}" class="${s.key === pscSide ? 'is-on' : ''}">${s.label}${s.key === 'boh' && typeof esHtml === 'function' ? esHtml('Kitchen') : ''}</button>`).join('')}</div>
    ${body}
    ${foot ? `<p class="psc-foot">${foot}</p>` : ''}`;
}

document.addEventListener('click', e => {
  const root = document.getElementById('peaRoot');
  if(!root || !root.contains(e.target)) return;
  const side = e.target.closest('[data-psc-side]');
  if(side){
    pscSide = side.dataset.pscSide; pscOpenPos = '';
    try{ localStorage.setItem(PSC_SIDE_KEY, pscSide); }catch(err){ /* this visit only */ }
    return pscRender();
  }
  const tab = e.target.closest('[data-psi-tab]');
  if(tab){ pscInsTab = tab.dataset.psiTab; pscInsSave(); return pscRender(); }
  const toggle = e.target.closest('[data-psi-toggle]');
  if(toggle){
    const k = toggle.dataset.psiToggle;
    pscInsOpen = pscInsOpen.includes(k) ? pscInsOpen.filter(x => x !== k) : pscInsOpen.concat(k);
    pscInsSave(); return pscRender();
  }
  const go = e.target.closest('[data-psi-go]');
  if(go){
    const k = go.dataset.psiGo;
    pscInsTab = go.dataset.psiTo;
    if(!pscInsOpen.includes(k)) pscInsOpen = pscInsOpen.concat(k);
    pscInsSave(); pscRender();
    const el = document.querySelector(`[data-psi="${k}"]`);
    if(el && el.scrollIntoView) el.scrollIntoView({block: 'start', behavior: 'smooth'});
    return;
  }
  const allBtn = e.target.closest('[data-psi-all]');
  if(allBtn){
    const here = pscData && pscData.insights && pscData.insights[pscScope];
    const keys = here ? here.cards.filter(c => pscTabOf(c) === pscInsTab).map(c => c.key) : [];
    pscInsOpen = allBtn.dataset.psiAll === 'open' ? Array.from(new Set(pscInsOpen.concat(keys))) : pscInsOpen.filter(x => !keys.includes(x));
    pscInsSave(); return pscRender();
  }
  const rater = e.target.closest('[data-psi-rater]');
  if(rater){ pscOpenRater = pscOpenRater === rater.dataset.psiRater ? '' : rater.dataset.psiRater; return pscRender(); }
  const scope = e.target.closest('[data-psc-scope]');
  if(scope){
    pscScope = scope.dataset.pscScope;
    try{ localStorage.setItem(PSC_SCOPE_KEY, pscScope); }catch(err){ /* this visit only */ }
    return pscRender();
  }
  const view = e.target.closest('[data-psc-view]');
  if(view){
    pscView = view.dataset.pscView;
    if(typeof tpOpen !== 'undefined') tpOpen = '';
    pscRender();
    if(pscView === 'scores') pscLoad(false);
    return;
  }
  if(pscTeamOn()) return;   // team-pea.js answers its own taps
  const mode = e.target.closest('[data-psc-mode]');
  if(mode){ pscMode = mode.dataset.pscMode; return pscRender(); }
  const pos = e.target.closest('[data-psc-pos]');
  if(pos){ pscOpenPos = pscOpenPos === pos.dataset.pscPos ? '' : pos.dataset.pscPos; return pscRender(); }
  const pick = e.target.closest('[data-psc-pick]');
  if(pick){
    const cur = Array.isArray(pscPicks[pscSide]) ? pscPicks[pscSide] : [];
    const p = pick.dataset.pscPick;
    pscPicks[pscSide] = cur.includes(p) ? cur.filter(x => x !== p) : cur.concat(p);
    try{ localStorage.setItem(PSC_PICKS_KEY, JSON.stringify(pscPicks)); }catch(err){ /* this visit only */ }
    return pscRender();
  }
  if(e.target.closest('[data-psc-levelset]')){ pscLevelsetOpen = !pscLevelsetOpen; return pscRender(); }
  if(e.target.closest('[data-psc-refresh]')){ if(pscNotesOn() && typeof pnLoad === 'function'){ pnLoad(true); return; } pscLevelsetDrawn = ''; if(pscBoardOn()) psbLoad(true); pscLoad(true); }
});
document.addEventListener('input', e => {
  if(e.target.id !== 'pscSearch') return;
  pscQuery = e.target.value;
  const list = document.getElementById('pscList');
  if(list && pscData) list.innerHTML = pscPeopleHtml(pscData.sides[pscSide]);
});
