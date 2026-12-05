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
let pscView = 'scores';   // 'scores' | 'team' | 'raters' (pscTeamShown only)
let pscSide = (() => { try{ return localStorage.getItem(PSC_SIDE_KEY) || 'foh'; }catch(e){ return 'foh'; } })();

// Compare (Tim, Dec 3 2026: "selecting certain positions, analyzing PEA
// data"; he picked "rank and trend"): the positions picked on each side,
// remembered on the device.
const PSC_PICKS_KEY = 'cfaBudaPeaPicks';
let pscPicks = (() => { try{ const v = JSON.parse(localStorage.getItem(PSC_PICKS_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; }catch(e){ return {}; } })();
const PSC_CRUSHING = 2.75, PSC_RISE = 1.75;   // pea_mine.TIERS
function pscTierOf(avg){ return avg >= PSC_CRUSHING ? 'crushing' : avg >= PSC_RISE ? 'rise' : 'notyet'; }

// Everyone signed in by name or a manager PIN (navigation.js, bottom-nav.js can()).
function pscShown(){ return !(typeof scSignedOut === 'function' && scSignedOut()); }   // everyone signed in (Tim, Dec 2 2026)
// Team and Raters: Team Leads and up (Tim, Dec 4 2026, his pick; they were a
// manager session's in Directors). A Team Lead's are read only (team-pea.js).
function pscTeamShown(){ return pscShown() && typeof siLeadOrUp === 'function' && siLeadOrUp() && typeof tpPeopleHtml === 'function'; }
// One of them is on screen (team-pea.js draws into this page then).
function pscTeamOn(){ return pscView !== 'scores' && pscTeamShown(); }
const PSC_VIEWS = [
  {key: 'scores', label: 'Scores'},
  {key: 'team', label: 'Team'},
  {key: 'raters', label: 'Raters'}
];
function pscViewsHtml(){
  return `<div class="psc-views" role="tablist" aria-label="View">${PSC_VIEWS.map(v => `<button type="button" role="tab" data-psc-view="${v.key}" aria-selected="${pscView === v.key}" class="${pscView === v.key ? 'is-on' : ''}">${v.label}</button>`).join('')}</div>`;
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
  return pscSide === 'boh' && typeof esHtml === 'function' ? esHtml(en, ...args) : '';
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
function pscLevelsetSlot(slot, d){
  const key = d && d.levelsetUrl ? `${d.levelsetUrl}|${pscLevelsetOpen}` : '';
  if(slot.dataset.drawn === key && pscLevelsetDrawn === key) return;
  slot.innerHTML = d && d.levelsetUrl ? pscLevelsetHtml(d.levelsetUrl) : '';
  slot.dataset.drawn = pscLevelsetDrawn = key;
}

// The page opened (navigation.js).
function pscActivate(){
  if(typeof tpLeadState !== 'undefined' && tpLeadState === 'error') tpLeadState = '';   // try the Team Lead's read again
  if(pscView !== 'scores' && !pscTeamShown()) pscView = 'scores';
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
  // (each position's score is their latest five, as everywhere in the hub).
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

function pscRender(){
  const root = document.getElementById('peaRoot');
  if(!root) return;
  if(!pscShown()){
    root.innerHTML = `<div class="psc-head"><h2 class="psc-title">PEAs</h2></div><p class="psc-none">Sign in with your clock-in PIN to see the PEAs.</p>`;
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
    ? `${d.stale ? 'Levelset didn’t answer just now: showing' : 'Live from Levelset,'} ${pscEsc(pscClock(d.fetchedAt))} · last ${d.windowDays || 90} days · latest 5 ratings per position`
    : '';
  // Title, then Levelset's own board, then the hub's own (Tim, Dec 3 2026).
  let head = root.querySelector(':scope > .psc-head-slot'), ls = root.querySelector(':scope > .psc-ls-slot'), main = root.querySelector(':scope > .psc-main');
  if(!head || !ls || !main){
    root.innerHTML = '<div class="psc-head-slot"></div><div class="psc-ls-slot"></div><div class="psc-main"></div>';
    head = root.children[0]; ls = root.children[1]; main = root.children[2];
    pscLevelsetDrawn = '';
  }
  const team = pscTeamOn();
  if(!pscTeamShown()) pscView = 'scores';
  head.innerHTML = `<div class="psc-head"><h2 class="psc-title">PEAs${team ? '' : pscL('PEAs')}</h2>
      ${team ? '' : `<button type="button" class="psc-refresh" data-psc-refresh ${pscLoading ? 'disabled' : ''}>${pscLoading ? 'Updating…' : 'Refresh'}${pscLoading ? '' : pscL('Refresh')}</button>`}</div>
    ${pscTeamShown() && !(team && typeof tpOpen !== 'undefined' && tpOpen) ? pscViewsHtml() : ''}`;
  // Levelset's board stays in its slot under Team and Raters, only hidden,
  // so coming back to Scores never reloads it.
  ls.hidden = team;
  pscLevelsetSlot(ls, d);
  if(team){ main.innerHTML = pscTeamHtml(); return; }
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
  if(e.target.closest('[data-psc-refresh]')){ pscLevelsetDrawn = ''; pscLoad(true); }
});
document.addEventListener('input', e => {
  if(e.target.id !== 'pscSearch') return;
  pscQuery = e.target.value;
  const list = document.getElementById('pscList');
  if(list && pscData) list.innerHTML = pscPeopleHtml(pscData.sides[pscSide]);
});
