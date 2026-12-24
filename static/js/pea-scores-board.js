// ===== PEA SCORES BOARD (Tim, Dec 23 2026) =====
// "More of a replica of the Levelset embedded resource where its a easily
// navigable platform for seeing PEA scores and notes" (Dec 19 2026); of the
// mock-ups he picked v3, "Build it as mocked up" (project files,
// pea-team/board3.html). The first thing on the PEAs page's Scores view, in
// place of Levelset's embedded board ("Open in Levelset" stays a link).
//
// One bordered board: People (a person a row, a position a column), Position
// (a position's people with the latest 4 as ticks, PEAs in the period and
// the five steps) and Leaders (Team Leads and up: the average each leader
// gives at each position, their last 10 PEAs given). Front or Kitchen; 90
// days or This month changes only the PEA counts, never a score. A score is
// the average of the latest 4 PEAs at a position, the tier's colour solid
// (green Crushing It, amber On the Rise, red Not Yet), "No PEAs yet" grey
// and never a low score.
//
// A computer has the grids, a row opening under itself; a phone has short
// columns and a position's list, a tap opening the person on a sheet (their
// scores as tiles, then their PEAs, each opening to its five steps, the
// note and who rated it). The PEAs and notes are /api/pea/history's, My
// PEAs' rule (Trainers and up read notes, never their own). Everything is
// worked out on the server (pea_scores.py, /api/pea/scores); nothing is
// kept on the phone. English only, as Insights.

const PSB_FRESH_MS = 90 * 1000;
const PSB_CRUSHING = 2.75, PSB_RISE = 1.75;   // pea_mine.TIERS
const PSB_WIDE = 760;                         // a computer's (or an iPad's) grid from here
const PSB_PEAS_SHOWN = 12;                    // a person's PEAs listed on the board
const PSB_SHORT = {'Drinks 1/3': 'D 1/3', 'Drinks 2': 'D 2', 'Bagging': 'Bag', 'Runner': 'Run', '3H Week': '3H',
  'Breader': 'Brd', 'Primary': 'Pri', 'Secondary': 'Sec', 'Machines': 'Mach', 'Team Lead': 'TL', 'Trainer': 'Trn'};
const PSB_TABS = [{key: 'people', label: 'People'}, {key: 'position', label: 'Position'}, {key: 'leaders', label: 'Leaders'}];

let psbData = null, psbAt = 0, psbErr = '', psbLoading = false;
let psbTab = 'people', psbSide = 'foh', psbPeriod = '90', psbQuery = '';
let psbPos = {foh: '', boh: ''};
let psbOpen = '';          // the person opened (People, Position) or leader (Leaders)
let psbOpenPea = -1;       // the PEA opened on a phone's sheet
const psbHist = {};        // name -> {data, err, loading}

const psbH = s => typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const psbTone = v => v >= PSB_CRUSHING ? 'good' : v >= PSB_RISE ? 'warn' : 'bad';
const psbTier = v => v >= PSB_CRUSHING ? 'Crushing It' : v >= PSB_RISE ? 'On the Rise' : 'Not Yet';
const psbNum = v => typeof v === 'number' && isFinite(v);
function psbWide(){ return typeof window !== 'undefined' && window.innerWidth >= PSB_WIDE; }
function psbShort(p){ return PSB_SHORT[p] || p; }
function psbDate(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m[2]) - 1]} ${Number(m[3])}` : '';
}
function psbShortName(n){
  const w = String(n || '').trim().split(/\s+/);
  return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0] || '';
}
function psbInitials(n){
  const w = String(n || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
// A score as a solid cell in its tier's colour; '–' when there is none.
function psbCell(v, digits){
  if(!psbNum(v)) return '<span class="psb-c is-none">–</span>';
  return `<span class="psb-c is-${psbTone(v)}" title="${psbTier(v)}">${v.toFixed(digits == null ? 2 : digits)}</span>`;
}
function psbScoreBox(s){ return s ? psbCell(s.score) : '<span class="psb-c is-empty">No PEAs yet</span>'; }
function psbTicks(list, cls){
  return `<span class="psb-tk${cls ? ' ' + cls : ''}" aria-label="Latest ${(list || []).length}">${(list || []).map(v => `<i class="is-${psbTone(v)}"></i>`).join('')}</span>`;
}
function psbCount(x){ return x ? (psbPeriod === 'month' ? x.nMonth : x.n90) : 0; }
function psbPeriodWord(){ return psbPeriod === 'month' ? 'this month' : `in ${(psbData && psbData.windowDays) || 90} days`; }
function psbStepNames(pos){
  const l = psbData && psbData.labels && psbData.labels[pos];
  return Array.isArray(l) && l.length === 5 ? l : ['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Step 5'];
}
function psbLeadersShown(){ return !!(psbData && psbData.raters); }
function psbSideData(){ return psbData && psbData.sides ? psbData.sides[psbSide] || {positions: [], people: [], summary: {}, leaders: []} : null; }
function psbFind(list, key){
  const q = psbQuery.trim().toLowerCase();
  return q ? list.filter(x => String(x[key] || '').toLowerCase().includes(q)) : list;
}

async function psbLoad(force){
  if(psbLoading) return;
  if(!force && psbData && Date.now() - psbAt < PSB_FRESH_MS) return;
  psbLoading = true;
  try{
    const url = `${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/pea/scores`;
    const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t load the PEA scores.');
    psbData = body; psbAt = Date.now(); psbErr = '';
    if(force) Object.keys(psbHist).forEach(k => delete psbHist[k]);
  }catch(e){
    psbErr = e && e.message ? e.message : 'Couldn’t load the PEA scores.';
  }finally{
    psbLoading = false;
    if(typeof pscRender === 'function') pscRender();
  }
}

// A person's PEAs, steps and notes: My PEAs' read, so its rule on notes.
async function psbHistLoad(name){
  const h = psbHist[name];
  if(h && (h.data || h.loading)) return;
  psbHist[name] = {loading: true};
  try{
    const url = `${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/pea/history?name=${encodeURIComponent(name)}`;
    const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t load their PEAs.');
    psbHist[name] = {data: body};
  }catch(e){
    psbHist[name] = {err: e && e.message ? e.message : 'Couldn’t load their PEAs.'};
  }
  if(typeof pscRender === 'function') pscRender();
}
// Their PEAs on this side (or at one position), newest first.
function psbPeasOf(name, pos){
  const h = psbHist[name];
  if(!h || !h.data) return null;
  const side = psbSideData();
  const on = new Set(side ? side.positions : []);
  return (h.data.ratings || []).filter(r => pos ? r.position === pos : on.has(r.position));
}
function psbHistState(name){
  psbHistLoad(name);
  const h = psbHist[name] || {};
  if(h.err) return `<p class="psb-wait">${psbH(h.err)}</p>`;
  return h.data ? '' : '<p class="psb-wait">Reading their PEAs…</p>';
}
function psbNoteHtml(r){
  return r.note ? `<div class="psb-note"><b>Note</b>${psbH(r.note).replace(/\n/g, '<br>')}</div>` : '';
}

// ----- the board's frame -----
function psbHeadHtml(){
  const url = psbData && psbData.levelsetUrl;
  return `<div class="psb-head"><h3>PEA scores</h3>${url ? `<a class="psb-ls" href="${psbH(url)}" target="_blank" rel="noopener noreferrer">Open in Levelset ↗</a>` : ''}</div>`;
}
function psbTabsHtml(){
  const tabs = PSB_TABS.filter(t => t.key !== 'leaders' || psbLeadersShown());
  return `<div class="psb-tabs" role="tablist" aria-label="Board">${tabs.map(t => `<button type="button" role="tab" data-psb-tab="${t.key}" aria-selected="${psbTab === t.key}" class="${psbTab === t.key ? 'is-on' : ''}">${t.label}</button>`).join('')}</div>`;
}
function psbSeg(attr, items, on){
  return `<div class="psb-seg">${items.map(([k, l]) => `<button type="button" ${attr}="${k}" aria-pressed="${on === k}" class="${on === k ? 'is-on' : ''}">${l}</button>`).join('')}</div>`;
}
function psbToolsHtml(){
  const wide = psbWide();
  const find = wide && psbTab !== 'position'
    ? `<input type="search" class="psb-find" id="psbFind" placeholder="Find a name" aria-label="Find a name" autocomplete="off" value="${psbH(psbQuery)}">` : '';
  return `<div class="psb-tools">${psbSeg('data-psb-side', [['foh', 'Front'], ['boh', 'Kitchen']], psbSide)}
    ${psbSeg('data-psb-period', [['90', wide ? '90 days' : '90 days'], ['month', wide ? 'This month' : 'Month']], psbPeriod)}${find}
    ${wide ? '<span class="psb-key"><span><i class="is-good"></i>Crushing It</span><span><i class="is-warn"></i>On the Rise</span><span><i class="is-bad"></i>Not Yet</span></span>' : ''}</div>`;
}
function psbFootHtml(){
  return `<div class="psb-foot">Score = average of the latest ${(psbData && psbData.recent) || 4} PEAs at a position, as Levelset · 90 days / This month only changes the PEA counts · ${psbWide() ? 'a row opens its PEAs and notes' : 'tap a name for their PEAs and notes'}</div>`;
}

// ----- People -----
function psbPeopleWide(side){
  const people = psbFind(side.people, 'name');
  if(!people.length) return '<p class="psb-wait">Nobody to show.</p>';
  const cols = side.positions;
  return `<div class="psb-scroll"><table class="psb-t"><thead><tr><th class="psb-l">Name</th><th>Last PEA</th>${cols.map(p => `<th>${psbH(p)}</th>`).join('')}</tr></thead><tbody>
    ${people.map(p => {
      const open = psbOpen === p.name;
      return `<tr class="psb-row${open ? ' is-open' : ''}" data-psb-open="${psbH(p.name)}" tabindex="0"><td class="psb-l psb-nm"><span class="psb-chev">${open ? '▾' : '▸'}</span>${psbH(p.name)}</td><td class="psb-dt">${psbDate(p.last)}</td>${cols.map(c => `<td class="psb-s">${psbCell(p.scores[c] && p.scores[c].score)}</td>`).join('')}</tr>
        ${open ? `<tr class="psb-more"><td colspan="${cols.length + 2}">${psbPeasTable(p.name, '')}</td></tr>` : ''}`;
    }).join('')}</tbody></table></div>`;
}
// A person's PEAs under their row: date, position, who rated, the five steps, the overall, the note.
function psbPeasTable(name, pos){
  const wait = psbHistState(name);
  if(wait) return wait;
  const peas = psbPeasOf(name, pos) || [];
  if(!peas.length) return '<p class="psb-wait">No PEAs here yet.</p>';
  const shown = peas.slice(0, PSB_PEAS_SHOWN);
  const one = pos ? psbStepNames(pos) : null;
  return `<table class="psb-t psb-mini"><thead><tr><th class="psb-l">Date</th>${pos ? '' : '<th class="psb-l">Position</th>'}<th class="psb-l">Rated by</th>${[0, 1, 2, 3, 4].map(k => `<th>${one ? psbH(one[k]) : `Step ${k + 1}`}</th>`).join('')}<th>Overall</th></tr></thead><tbody>
    ${shown.map(r => {
      const names = psbStepNames(r.position);
      return `<tr><td class="psb-l">${psbDate(r.at)}</td>${pos ? '' : `<td class="psb-l">${psbH(r.position)}</td>`}<td class="psb-l">${psbH(r.rater || '')}</td>${r.steps.map((s, k) => `<td class="psb-s" title="${psbH(names[k])}">${psbCell(s, 0)}</td>`).join('')}<td class="psb-s">${psbCell(r.overall)}</td></tr>
        ${r.note ? `<tr><td colspan="${pos ? 8 : 9}" class="psb-notecell">${psbNoteHtml(r)}</td></tr>` : ''}`;
    }).join('')}</tbody></table>
    ${peas.length > shown.length ? `<p class="psb-wait">${peas.length - shown.length} older on their profile.</p>` : ''}`;
}
// A phone has the floor's positions only (eight at most), so every column
// reads; Team Lead and Trainer scores are on the person's sheet.
const PSB_PHONE_COLS = 8;
function psbPhoneCols(side){
  return side.positions.filter(p => p !== 'Team Lead' && p !== 'Trainer').slice(0, PSB_PHONE_COLS);
}
function psbPeoplePhone(side){
  const cols = psbPhoneCols(side);
  if(!side.people.length) return '<p class="psb-wait">Nobody to show.</p>';
  return `<table class="psb-t is-phone"><thead><tr><th class="psb-l">Name</th>${cols.map(p => `<th>${psbH(psbShort(p))}</th>`).join('')}</tr></thead><tbody>
    ${side.people.map(p => `<tr class="psb-row" data-psb-open="${psbH(p.name)}" tabindex="0"><td class="psb-l psb-nm">${psbH(psbShortName(p.name))}</td>${cols.map(c => `<td class="psb-s">${psbCell(p.scores[c] && p.scores[c].score)}</td>`).join('')}</tr>`).join('')}
    </tbody></table>`;
}
// A phone's sheet for one person: their scores as tiles, then their PEAs.
function psbPersonSheet(side, name){
  const p = side.people.find(x => x.name === name);
  if(!p) return '';
  const wait = psbHistState(name);
  const peas = wait ? [] : psbPeasOf(name, '') || [];
  return `<div class="psb-sheet"><div class="psb-sh-head"><div><b>${psbH(p.name)}</b><small>${psbH([p.role, psbSide === 'boh' ? 'Kitchen' : 'Front', p.last ? `last PEA ${psbDate(p.last)}` : ''].filter(Boolean).join(' · '))}</small></div>
      <button type="button" class="psb-x" data-psb-close aria-label="Close">×</button></div>
    <div class="psb-sec">Scores</div>
    <div class="psb-tiles">${side.positions.map(c => `<div class="psb-tile"><span>${psbH(psbShort(c))}</span>${psbCell(p.scores[c] && p.scores[c].score)}</div>`).join('')}</div>
    <div class="psb-sec">Latest PEAs</div>
    ${wait || psbPeaRows(peas.slice(0, PSB_PEAS_SHOWN), true)}
  </div>`;
}
// A phone's PEA rows: date, position (or rater), step squares, overall; a tap opens one.
function psbPeaRows(peas, withPos){
  if(!peas.length) return '<p class="psb-wait">No PEAs here yet.</p>';
  return peas.map((r, i) => {
    const open = psbOpenPea === i, names = psbStepNames(r.position);
    return `<div class="psb-pea${open ? ' is-open' : ''}"><button type="button" class="psb-pea-top" data-psb-pea="${i}" aria-expanded="${open}">
        <span>${psbDate(r.at)} · ${psbH(withPos ? r.position : r.rater || '')}</span>${psbTicks(r.steps, 'is-sq')}${psbCell(r.overall)}</button>
      ${open ? `<div class="psb-pea-more">${r.steps.map((s, k) => `<div class="psb-strow"><span>${psbH(names[k])}</span>${psbCell(s, 0)}</div>`).join('')}
        ${psbNoteHtml(r)}${r.rater ? `<div class="psb-by">Rated by ${psbH(r.rater)}</div>` : ''}</div>`
        : r.note && !withPos ? `<div class="psb-pea-note">${psbH(r.note)}</div>` : ''}
    </div>`;
  }).join('');
}

// ----- Position -----
function psbPosOf(side){
  if(!side.positions.includes(psbPos[psbSide])) psbPos[psbSide] = side.positions[0] || '';
  return psbPos[psbSide];
}
function psbPosChips(side, pos){
  return `<div class="psb-chips" role="tablist" aria-label="Position">${side.positions.map(p => `<button type="button" data-psb-pos="${psbH(p)}" aria-selected="${p === pos}" class="${p === pos ? 'is-on' : ''}">${psbH(p)}</button>`).join('')}</div>`;
}
// Everyone rated on this side: at this position, best first, then those with none here.
function psbPosPeople(side, pos){
  const rated = side.people.filter(p => p.scores[pos]).sort((a, b) => a.scores[pos].score - b.scores[pos].score || a.name.localeCompare(b.name));
  const none = side.people.filter(p => !p.scores[pos]);
  return rated.concat(none);
}
function psbPositionPhone(side){
  const pos = psbPosOf(side), sum = side.summary[pos];
  if(!pos) return '<p class="psb-wait">No PEAs on this side yet.</p>';
  return `${psbPosChips(side, pos)}
    <div class="psb-psum"><b>${psbH(pos)}</b><span>${sum && psbNum(sum.score) ? `Team ${sum.score.toFixed(2)} · ` : ''}${psbCount(sum)} PEAs ${psbPeriodWord()}</span></div>
    ${psbPosPeople(side, pos).map(p => {
      const s = p.scores[pos];
      return `<button type="button" class="psb-prow" data-psb-open="${psbH(p.name)}"><span class="psb-av">${psbH(psbInitials(p.name))}</span>
        <span class="psb-pn"><b>${psbH(p.name)}</b><small>${s ? `${psbDate(s.last)} · ${psbCount(s)} ${psbPeriodWord()}` : 'Never rated here'}</small></span>
        ${s ? psbTicks(s.ticks) : ''}<span class="psb-ps">${psbScoreBox(s)}</span></button>`;
    }).join('')}`;
}
// A phone's sheet for one person at one position: the score on navy, the steps, the PEAs there.
function psbPosSheet(side, name){
  const pos = psbPosOf(side), p = side.people.find(x => x.name === name);
  if(!p) return '';
  const s = p.scores[pos], names = psbStepNames(pos);
  const wait = s ? psbHistState(name) : '';
  const peas = s && !wait ? psbPeasOf(name, pos) || [] : [];
  const lo = s ? Math.min(...s.steps.filter(psbNum)) : null;
  return `<div class="psb-sheet"><div class="psb-sh-head"><div><b>${psbH(p.name)} · ${psbH(pos)}</b><small>${psbH([p.role, psbSide === 'boh' ? 'Kitchen' : 'Front'].filter(Boolean).join(' · '))}</small></div>
      <button type="button" class="psb-x" data-psb-close aria-label="Close">×</button></div>
    ${s ? `<div class="psb-navy"><div><span class="psb-big">${s.score.toFixed(2)}</span><span class="psb-tier">${psbTier(s.score)}</span>
        <small>Latest ${s.ticks.length} PEA${s.ticks.length === 1 ? '' : 's'} · ${psbCount(s)} ${psbPeriodWord()} · last ${psbDate(s.last)}</small></div>${psbTicks(s.ticks, 'is-navy')}</div>
      <div class="psb-sec">Steps · latest ${s.ticks.length}</div>
      ${s.steps.map((v, k) => `<div class="psb-strow${v === lo && s.steps.some(x => x !== lo) ? ' is-weak' : ''}"><span>${psbH(names[k])}${v === lo && s.steps.some(x => x !== lo) ? ' <em>weakest</em>' : ''}</span>${psbCell(v)}</div>`).join('')}
      <div class="psb-sec">PEAs here</div>${wait || psbPeaRows(peas.slice(0, PSB_PEAS_SHOWN), false)}`
      : '<p class="psb-wait">No PEAs at this position yet.</p>'}
    <div class="psb-foot">Older PEAs and other positions are on their profile.</div>
  </div>`;
}
function psbPositionWide(side){
  const pos = psbPosOf(side), sum = side.summary[pos];
  if(!pos) return '<p class="psb-wait">No PEAs on this side yet.</p>';
  const names = psbStepNames(pos);
  const rows = psbPosPeople(side, pos);
  return `${psbPosChips(side, pos)}<div class="psb-scroll"><table class="psb-t"><thead><tr><th class="psb-l">Name</th><th>Last PEA</th><th>Latest ${(psbData && psbData.recent) || 4}</th>${names.map(n => `<th class="psb-wrap">${psbH(n)}</th>`).join('')}<th>Score</th><th>${psbPeriod === 'month' ? 'This month' : 'In 90 days'}</th></tr></thead><tbody>
    ${rows.map(p => {
      const s = p.scores[pos], open = psbOpen === p.name && !!s;
      return `<tr class="psb-row${open ? ' is-open' : ''}"${s ? ` data-psb-open="${psbH(p.name)}" tabindex="0"` : ''}><td class="psb-l psb-nm"><span class="psb-chev">${s ? open ? '▾' : '▸' : ''}</span>${psbH(p.name)}</td><td class="psb-dt">${s ? psbDate(s.last) : '–'}</td><td>${s ? psbTicks(s.ticks) : ''}</td>
        ${(s ? s.steps : [null, null, null, null, null]).map(v => `<td class="psb-s">${psbCell(v)}</td>`).join('')}<td class="psb-s">${psbScoreBox(s)}</td><td class="psb-n">${s ? psbCount(s) : 0}</td></tr>
        ${open ? `<tr class="psb-more"><td colspan="10">${psbPeasTable(p.name, pos)}</td></tr>` : ''}`;
    }).join('')}
    ${sum ? `<tr class="psb-avg"><td class="psb-l">Team average</td><td></td><td></td>${sum.steps.map(v => `<td class="psb-s">${psbCell(v)}</td>`).join('')}<td class="psb-s">${psbCell(sum.score)}</td><td class="psb-n">${psbCount(sum)}</td></tr>` : ''}
    </tbody></table></div>`;
}

// ----- Leaders -----
function psbLeadersWide(side){
  const leaders = psbFind(side.leaders, 'name');
  if(!leaders.length) return `<p class="psb-wait">No PEAs given on this side in ${(psbData && psbData.windowDays) || 90} days.</p>`;
  const cols = side.positions;
  return `<div class="psb-scroll"><table class="psb-t"><thead><tr><th class="psb-l">Leader</th><th>Last given</th>${cols.map(p => `<th>${psbH(p)}</th>`).join('')}<th>${psbPeriod === 'month' ? 'This month' : 'In 90 days'}</th></tr></thead><tbody>
    ${leaders.map(l => {
      const open = psbOpen === l.name;
      return `<tr class="psb-row${open ? ' is-open' : ''}" data-psb-open="${psbH(l.name)}" tabindex="0"><td class="psb-l psb-nm"><span class="psb-chev">${open ? '▾' : '▸'}</span>${psbH(l.name)}</td><td class="psb-dt">${psbDate(l.last)}</td>${cols.map(c => `<td class="psb-s">${psbCell(l.positions[c] && l.positions[c].avg)}</td>`).join('')}<td class="psb-n">${psbCount(l)}</td></tr>
        ${open ? `<tr class="psb-more"><td colspan="${cols.length + 3}">${psbGivenTable(l)}</td></tr>` : ''}`;
    }).join('')}</tbody></table></div>
    <p class="psb-sub">Each cell is the average score this leader gave at that position in ${(psbData && psbData.windowDays) || 90} days.</p>`;
}
function psbGivenTable(l){
  return `<div class="psb-sec is-inner">Last ${l.latest.length} PEAs given</div><table class="psb-t psb-mini"><thead><tr><th class="psb-l">Team member</th><th class="psb-l">Date</th><th class="psb-l">Position</th>${[1, 2, 3, 4, 5].map(k => `<th>Step ${k}</th>`).join('')}<th>Overall</th></tr></thead><tbody>
    ${l.latest.map(r => `<tr><td class="psb-l">${psbH(r.employee)}</td><td class="psb-l">${psbDate(r.at)}</td><td class="psb-l">${psbH(r.position)}</td>${r.steps.map((s, k) => `<td class="psb-s" title="${psbH(psbStepNames(r.position)[k])}">${psbCell(s, 0)}</td>`).join('')}<td class="psb-s">${psbCell(r.overall)}</td></tr>`).join('')}
    </tbody></table>`;
}
function psbLeadersPhone(side){
  if(!side.leaders.length) return `<p class="psb-wait">No PEAs given on this side in ${(psbData && psbData.windowDays) || 90} days.</p>`;
  return side.leaders.map(l => {
    const open = psbOpen === l.name;
    const vals = Object.values(l.positions).filter(x => psbNum(x.avg));
    const avg = vals.length ? vals.reduce((a, x) => a + x.avg * x.n90, 0) / vals.reduce((a, x) => a + x.n90, 0) : null;
    return `<div class="psb-lead${open ? ' is-open' : ''}"><button type="button" class="psb-prow" data-psb-open="${psbH(l.name)}" aria-expanded="${open}"><span class="psb-av">${psbH(psbInitials(l.name))}</span>
      <span class="psb-pn"><b>${psbH(l.name)}</b><small>${psbCount(l)} ${psbPeriodWord()} · last ${psbDate(l.last)}</small></span><span class="psb-ps">${psbCell(avg)}</span></button>
      ${open ? `<div class="psb-sec">Last ${l.latest.length} PEAs given</div>${l.latest.map(r => `<div class="psb-pea"><div class="psb-pea-top is-static"><span>${psbDate(r.at)} · ${psbH(psbShortName(r.employee))} · ${psbH(psbShort(r.position))}</span>${psbTicks(r.steps, 'is-sq')}${psbCell(r.overall)}</div></div>`).join('')}` : ''}
    </div>`;
  }).join('') + '<p class="psb-sub">The score on a leader’s row is the average they give.</p>';
}

// A phone with a person open shows their sheet alone (pscRender leaves Insights off).
function psbSheetOn(){ return !!(psbData && psbOpen && psbTab !== 'leaders' && !psbWide()); }
// The board, drawn in the Scores view (pea-board.js pscRender).
function psbHtml(){
  psbLoad(false);
  if(!psbData){
    return `<section class="psb">${psbErr ? `<div class="psb-head"><h3>PEA scores</h3></div><p class="psb-wait">${psbH(psbErr)} <button type="button" class="psb-retry" data-psb-retry>Try again</button></p>`
      : '<div class="psb-head"><h3>PEA scores</h3></div><p class="psb-wait">Reading the PEAs…</p>'}</section>`;
  }
  if(psbTab === 'leaders' && !psbLeadersShown()) psbTab = 'people';
  const side = psbSideData(), wide = psbWide();
  if(!wide && psbOpen && psbTab !== 'leaders'){
    const sheet = psbTab === 'position' ? psbPosSheet(side, psbOpen) : psbPersonSheet(side, psbOpen);
    if(sheet) return sheet;
    psbOpen = '';
  }
  return `<section class="psb${wide ? ' is-wide' : ''}">${psbHeadHtml()}${psbTabsHtml()}${psbToolsHtml()}<div id="psbBody">${psbBodyHtml(side, wide)}</div>${psbFootHtml()}</section>`;
}
function psbBodyHtml(side, wide){
  if(psbTab === 'position') return wide ? psbPositionWide(side) : psbPositionPhone(side);
  if(psbTab === 'leaders') return wide ? psbLeadersWide(side) : psbLeadersPhone(side);
  return wide ? psbPeopleWide(side) : psbPeoplePhone(side);
}

function psbRedraw(){ if(typeof pscRender === 'function') pscRender(); }
// The position picked stays in sight in its row of chips.
function psbChipInView(){
  const row = document.querySelector('.psb-chips'), on = row && row.querySelector('.is-on');
  if(on) row.scrollLeft = Math.max(0, on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2);
}
document.addEventListener('click', e => {
  const root = document.getElementById('peaRoot');
  if(!root || !root.contains(e.target) || !e.target.closest('.psb, .psb-sheet')) return;
  const t = e.target;
  let el;
  if((el = t.closest('[data-psb-tab]'))){ psbTab = el.dataset.psbTab; psbOpen = ''; psbOpenPea = -1; psbRedraw(); return psbChipInView(); }
  if((el = t.closest('[data-psb-side]'))){ psbSide = el.dataset.psbSide === 'boh' ? 'boh' : 'foh'; psbOpen = ''; psbOpenPea = -1; return psbRedraw(); }
  if((el = t.closest('[data-psb-period]'))){ psbPeriod = el.dataset.psbPeriod === 'month' ? 'month' : '90'; return psbRedraw(); }
  if((el = t.closest('[data-psb-pos]'))){ psbPos[psbSide] = el.dataset.psbPos; psbOpen = ''; psbRedraw(); return psbChipInView(); }
  if((el = t.closest('[data-psb-pea]'))){ const i = Number(el.dataset.psbPea); psbOpenPea = psbOpenPea === i ? -1 : i; return psbRedraw(); }
  if(t.closest('[data-psb-close]')){ psbOpen = ''; psbOpenPea = -1; psbRedraw(); psbChipInView(); return; }
  if(t.closest('[data-psb-retry]')){ psbErr = ''; psbLoad(true); return psbRedraw(); }
  if((el = t.closest('[data-psb-open]'))){
    const name = el.dataset.psbOpen;
    psbOpen = psbOpen === name ? '' : name; psbOpenPea = -1;
    psbRedraw();
    if(!psbWide() && psbOpen && psbTab !== 'leaders' && window.scrollTo) window.scrollTo(0, 0);
  }
});
document.addEventListener('keydown', e => {
  if(e.key !== 'Enter' && e.key !== ' ') return;
  const row = e.target && e.target.closest && e.target.closest('tr[data-psb-open]');
  if(!row) return;
  e.preventDefault();
  row.click();
});
// Typing redraws the rows under the box, never the box.
document.addEventListener('input', e => {
  if(!e.target || e.target.id !== 'psbFind') return;
  psbQuery = e.target.value;
  const body = document.getElementById('psbBody');
  if(body && psbData) body.innerHTML = psbBodyHtml(psbSideData(), psbWide());
});
let psbWasWide = null;
if(typeof window !== 'undefined') window.addEventListener('resize', () => {
  const w = psbWide();
  if(psbWasWide !== null && w !== psbWasWide && document.querySelector('.psb, .psb-sheet')) psbRedraw();
  psbWasWide = w;
});
