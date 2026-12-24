// ===== SCOREBOARD: THIS WEEK AND QUARTER (Tim, Dec 4 2026) =====
// "Build the Scoreboard and Our Why pages as mocked up." The Scoreboard is
// the store's 4DX scoreboard (The Four Disciplines of Execution): are we
// winning, at a glance.
//
//   This week: the Wildly Important Goal ($12M in sales in 2026) from the
//   sales the uploads already hold, with what it takes a selling day while
//   the figure is fresh; six lead measures the hub keeps by itself (the
//   server adds them up, scoreboard_api.py), each with the last six weeks
//   as bars and a tap to its page; the guest numbers from the uploads, each
//   with its date, in red once it's old.
//   Quarter: the six measures week by week this quarter, LX's business
//   metrics (moved here from the LX tab) and the hub's other cards that
//   were on the Waste tab (safe count, zone resets, food safety, custom
//   scoreboards). Under the measures, Zones this quarter (Tim, Dec 7 2026:
//   which zones keep getting missed): each zone's share done, weakest
//   first, with the handoff it's missed most at (scoreboard_api.zone_board).
//   Waste: as it was (waste-log.js, waste-period.js). It's all the team
//   sees on the simplified site.
//
// Guest Obsession's full numbers open from the Guest card, with a way back.
// Team Leads and up read the measures (the server says no to anyone else).
// English only (leadership).

const SBW_FRESH_MS = 60 * 1000;
const SBW_STALE_DAYS = 14;          // a guest number older than this is red
const SBW_SALES_STALE_DAYS = 7;     // the WIG's sales: no pace once older than this
// The Wildly Important Goal (GX's "WIG: $12M Revenue by End of 2026"). A new
// year's goal is a new number here.
const SBW_WIG = {goal: 12000000, from: '2026-01-01', by: '2026-12-31', label: 'by Dec 31'};
let sbwData = null, sbwAt = 0, sbwLoading = false, sbwError = '', sbwDenied = false;

const SBW_MEASURES = {
  pea: {label: 'PEAs given', go: 'pea', link: 'PEAs'},
  zones: {label: 'Zone Resets finished', go: 'zonereset', link: 'Zone Resets'},
  timers: {label: 'Timers on time', go: 'timers', link: 'Timers'},
  huddles: {label: 'Huddles held', go: 'huddle', link: 'Huddle'},
  foodSafety: {label: 'Days with a Food Safety walkthrough', go: 'foodsafety', link: 'Food Safety'},
  waste: {label: 'Days under the waste limit', panel: 'waste', link: 'Waste'}
};

function sbwEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function sbwDay(iso){ const d = new Date(String(iso).slice(0, 10) + 'T12:00:00'); return isNaN(d) ? null : d; }
function sbwIso(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function sbwToday(){ return (sbwData && sbwData.today) || sbwIso(new Date()); }
function sbwShort(iso){ const d = sbwDay(iso); return d ? d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : ''; }
function sbwDaysOld(iso){ const a = sbwDay(iso), b = sbwDay(sbwToday()); return a && b ? Math.round((b - a) / 864e5) : null; }
function sbwMoney(n){
  if(n >= 1e6) return '$' + (n / 1e6).toFixed(n >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M';
  if(n >= 1e3) return '$' + Math.round(n / 1e3) + 'k';
  return '$' + Math.round(n);
}
function sbwNumber(v){ const m = String(v == null ? '' : v).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; }
const SBW_ARROW = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
const SBW_CHEV = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

function sbwOnPage(){ const v = document.getElementById('scoreboardView'); return !!(v && v.classList.contains('active')); }
function sbwPanel(){
  const p = document.querySelector('#scoreboardView .sb-panel.active');
  return p ? p.id.replace(/^sbPanel/, '').toLowerCase() : 'week';
}

async function sbwLoad(force){
  if(sbwLoading || (!force && sbwData && Date.now() - sbwAt < SBW_FRESH_MS)) return;
  sbwLoading = true;
  try{
    const res = await fetch(`${API_BASE}/api/scoreboard`, {credentials: 'same-origin', cache: 'no-store'});
    if(res.status === 401 || res.status === 403){ sbwDenied = true; sbwData = null; }
    else if(!res.ok) throw new Error('status ' + res.status);
    else { sbwData = await res.json(); sbwAt = Date.now(); sbwDenied = false; sbwError = ''; }
  }catch(e){
    sbwError = 'Couldn’t reach the server for the lead measures. Open the page again in a moment.';
  }finally{
    sbwLoading = false;
  }
  if(sbwOnPage()) sbwRender();
}

// ----- the Wildly Important Goal ----------------------------------------------------

// The year's sales so far, as the uploads hold them: the sales export or
// DayTrack, whichever reaches later (report-uploads.js rpWigPeriods), else
// the figure typed into Manage → Guest Obsession, dated when it was saved.
function sbwYtd(){
  try{
    const p = typeof rpWigPeriods === 'function' ? rpWigPeriods() : null;
    if(p && p.ytd && typeof p.ytd.total === 'number' && p.ytd.to) return {total: p.ytd.total, to: p.ytd.to};
  }catch(e){ /* the figure below */ }
  const v = typeof gxData !== 'undefined' && gxData.wig && gxData.wig.ytdSales ? sbwNumber(gxData.wig.ytdSales.value) : null;
  if(v == null || v <= 0) return null;
  return {total: v, to: gxData.lastUpdated ? sbwIso(new Date(gxData.lastUpdated)) : null};
}

// Days the store sells from the day after `from` to `to`: Monday to
// Saturday, not Thanksgiving (the fourth Thursday of November) or Christmas.
function sbwSellingDays(fromIso, toIso){
  const d = sbwDay(fromIso), end = sbwDay(toIso);
  if(!d || !end) return 0;
  let n = 0;
  for(d.setDate(d.getDate() + 1); d <= end; d.setDate(d.getDate() + 1)){
    const m = d.getMonth(), day = d.getDate(), dow = d.getDay();
    if(dow === 0 || (m === 11 && day === 25) || (m === 10 && dow === 4 && day >= 22 && day <= 28)) continue;
    n++;
  }
  return n;
}

function sbwWigHtml(){
  const ytd = sbwYtd();
  if(!ytd) return `<div class="sbw-wig"><span class="sbw-wig-k">Wildly Important Goal</span><span class="sbw-wig-big">${sbwMoney(SBW_WIG.goal)} <small>in sales ${sbwEsc(SBW_WIG.label)}</small></span>
    <span class="sbw-wig-det">No sales figure yet. Upload the sales report in Manage → Uploads.</span></div>`;
  const share = Math.max(0, Math.min(1, ytd.total / SBW_WIG.goal));
  const start = sbwDay(SBW_WIG.from), end = sbwDay(SBW_WIG.by), at = sbwDay(ytd.to || sbwToday());
  const pace = start && end && at ? Math.max(0, Math.min(1, (at - start) / (end - start))) : null;
  const old = ytd.to ? sbwDaysOld(ytd.to) : null;
  const need = SBW_WIG.goal - ytd.total;
  let det;
  if(need <= 0) det = `Goal reached${ytd.to ? ` as of ${sbwShort(ytd.to)}` : ''}.`;
  else if(old == null || old > SBW_SALES_STALE_DAYS) det = `<b class="sbw-wig-old">As of ${ytd.to ? sbwShort(ytd.to) : 'an old upload'}</b> · upload the sales report to see the pace`;
  else {
    const days = sbwSellingDays(ytd.to, SBW_WIG.by);
    det = days ? `Need ${sbwMoney(need)} in ${days} selling day${days === 1 ? '' : 's'} · ${sbwMoney(need / days)} a day` : `${sbwMoney(need)} short at the end of the year`;
    det += ` <span class="sbw-wig-asof">· through ${sbwShort(ytd.to)}</span>`;
  }
  return `<div class="sbw-wig">
    <span class="sbw-wig-k">Wildly Important Goal</span>
    <span class="sbw-wig-big">${sbwMoney(ytd.total)} <small>of ${sbwMoney(SBW_WIG.goal)} ${sbwEsc(SBW_WIG.label)}</small></span>
    <span class="sbw-wig-bar" role="img" aria-label="${Math.round(share * 100)}% of the goal"><i style="width:${(share * 100).toFixed(1)}%"></i>${pace != null ? `<s style="left:${(pace * 100).toFixed(1)}%" title="Where an even pace through the year would be"></s>` : ''}</span>
    <span class="sbw-wig-det">${det}</span>
  </div>`;
}

// ----- the lead measures -------------------------------------------------------------

function sbwBig(key, m, goal){
  if(!m || m.value == null) return {big: '–', small: ''};
  if(key === 'pea') return {big: String(m.value), small: '/ day'};
  if(key === 'zones' || key === 'timers') return {big: Math.round(m.value * 100) + '%', small: ''};
  return {big: `${m.n} / ${m.d}`, small: ''};
}
function sbwGoalText(key, goal){
  if(key === 'pea') return `goal ${goal}`;
  if(key === 'zones' || key === 'timers') return `goal ${Math.round(goal * 100)}%`;
  return goal >= 1 ? 'goal: every one' : `goal ${Math.round(goal * 100)}%`;
}
// What sits under a measure that has nothing to count yet.
function sbwEmpty(key){
  if(key === 'pea' && sbwData && !sbwData.peaRead) return 'Levelset didn’t answer';
  if(key === 'waste' && sbwData && !sbwData.wasteLimit) return 'No daily limit set';
  return key === 'zones' || key === 'waste' ? 'Counts once a day is done' : 'Nothing to count yet';
}

function sbwBars(key, weeks){
  const vals = weeks.map(w => (w.measures[key] || {}).value);
  const top = key === 'pea' ? Math.max(sbwData.goals.pea, ...vals.filter(v => v != null)) : 1;
  return `<span class="sbw-bars" aria-hidden="true">${weeks.map((w, i) => {
    const m = w.measures[key], v = m && m.value != null ? m.value : null;
    const h = v == null ? 4 : Math.max(6, Math.round(v / top * 30));
    const cls = v == null ? 'is-none' : w.current ? 'is-' + m.tone : '';
    return `<i class="${cls}" style="height:${h}px" title="${sbwEsc('Week of ' + sbwShort(w.from))}"></i>`;
  }).join('')}</span>`;
}

function sbwTile(key, weeks){
  const info = SBW_MEASURES[key], cur = weeks[weeks.length - 1], m = cur.measures[key], goal = sbwData.goals[key];
  const {big, small} = sbwBig(key, m, goal);
  const tone = m && m.value != null ? m.tone : 'none';
  let sub = info.label;
  if(key === 'pea') sub = `PEAs given · ${sbwGoalText(key, goal)}`;
  else if(m && m.value != null) sub += ` · ${sbwGoalText(key, goal)}`;
  const extra = key === 'timers' && m && m.d ? `${m.late} late · ${m.missed} missed` : (!m || m.value == null) ? sbwEmpty(key) : '';
  const go = info.panel ? `data-sbw-panel="${info.panel}"` : `data-sbw-go="${info.go}"`;
  return `<button type="button" class="sbw-tile is-${tone}" ${go}>
    <span class="sbw-num">${sbwEsc(big)}${small ? ` <small>${sbwEsc(small)}</small>` : ''}</span>
    <span class="sbw-lbl">${sbwEsc(sub)}</span>
    ${extra ? `<span class="sbw-extra">${sbwEsc(extra)}</span>` : ''}
    ${sbwBars(key, weeks)}
    <span class="sbw-go">${sbwEsc(info.link)} ${SBW_ARROW}</span>
  </button>`;
}

function sbwMeasuresHtml(){
  if(sbwDenied) return `<section class="tr-card"><h3 class="tr-eyebrow">Lead measures</h3><p class="tr-pad sbw-note">The lead measures are for Team Leads and up. Sign in with your clock-in PIN to see them.</p></section>`;
  if(!sbwData) return `<section class="tr-card"><h3 class="tr-eyebrow">Lead measures</h3><p class="tr-pad sbw-note${sbwError ? ' is-bad' : ''}">${sbwEsc(sbwError || 'Adding up the week…')}</p></section>`;
  const weeks = sbwData.weeks.slice(-6);
  return `<section class="tr-card"><h3 class="tr-eyebrow">Lead measures <span class="tr-count">the hub keeps these itself</span></h3>
    <div class="sbw-tiles">${sbwData.measures.map(k => sbwTile(k, weeks)).join('')}</div>
    <p class="sbw-foot">The big number is this week so far. The bars are the last six weeks, this one colored.</p>
  </section>`;
}

// ----- the guest numbers -------------------------------------------------------------

function sbwLastUpload(kind){
  const list = typeof dataUploadLog !== 'undefined' && dataUploadLog && Array.isArray(dataUploadLog[kind]) ? dataUploadLog[kind] : [];
  const last = list[list.length - 1];
  return last ? String(last.periodEnd || last.at || '').slice(0, 10) || null : null;
}
function sbwGuestRows(){
  const g = typeof gxData !== 'undefined' ? gxData : {};
  const val = (grp, k) => g[grp] && g[grp][k] ? g[grp][k] : null;
  const saved = g.lastUpdated ? sbwIso(new Date(g.lastUpdated)) : null;
  const rows = [];
  const osat = val('satisfaction', 'highlySatisfied'), top = val('satisfaction', 'top5Satisfied');
  if(osat && osat.value) rows.push({main: `OSAT ${osat.value}`, goal: top && top.value ? `top 5% ${top.value}` : '', asOf: sbwLastUpload('cem') || saved, hint: 'upload a CEM report'});
  const sos = val('service', 'speedOfService');
  const sosTo = typeof reportData !== 'undefined' && reportData.sos && reportData.sos.to ? reportData.sos.to : null;
  if(sos && sos.value) rows.push({main: `Speed of service ${sos.value}`, goal: sos.top5 ? `goal ${sos.top5}` : '', asOf: sosTo || sbwLastUpload('sos') || saved, hint: 'upload a speed of service report'});
  const chain = val('dt', 'chain');
  if(chain && chain.value) rows.push({main: `DT rank ${chain.value} in chain`, goal: '', asOf: sbwLastUpload('dtRank') || saved, hint: 'upload the drive-thru ranking'});
  return rows;
}
function sbwGuestHtml(){
  const rows = sbwGuestRows();
  const body = rows.length ? rows.map(r => {
    const old = r.asOf ? sbwDaysOld(r.asOf) : null, stale = old == null || old > SBW_STALE_DAYS;
    const when = r.asOf ? `As of ${sbwShort(r.asOf)}` : 'No date';
    return `<button type="button" class="tr-row sbw-guest" data-sbw-gx>
      <span class="tr-grow"><span class="sbw-guest-main">${sbwEsc(r.main)}${r.goal ? ` <span class="sbw-guest-goal">· ${sbwEsc(r.goal)}</span>` : ''}</span>
      <span class="sbw-asof${stale ? ' is-old' : ''}">${sbwEsc(when)}${stale ? ` · ${sbwEsc(r.hint)}` : ''}</span></span>
      <span class="tr-chev">${SBW_CHEV}</span></button>`;
  }).join('') : `<p class="tr-pad sbw-note">No guest numbers yet. They come from the CEM, speed of service and ranking uploads in Manage.</p>`;
  return `<section class="tr-card"><h3 class="tr-eyebrow">Guest <span class="tr-count">from uploads</span></h3>${body}
    <button type="button" class="tr-link" data-sbw-gx>All of Guest Obsession’s numbers</button></section>`;
}

// ----- the pages --------------------------------------------------------------------

function sbwWeekLabel(){
  const w = sbwData && sbwData.weeks.length ? sbwData.weeks[sbwData.weeks.length - 1] : null;
  if(w){
    const a = sbwDay(w.from), b = sbwDay(w.to);
    return `This week · ${a.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'})} – ${b.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'})}`;
  }
  return 'This week';
}
function sbwHead(){
  const el = document.getElementById('sbHead');
  if(!el) return;
  const p = sbwPanel();
  const sub = p === 'quarter' ? `Quarter · ${sbwData ? sbwData.quarter : 'week by week'}` : p === 'waste' ? 'Waste · today, the period and the trend' : p === 'gx' ? 'Guest: OSAT, speed and DT rank' : p === 'zones' ? 'Zones: who finishes them, and the weak ones' : p === 'systems' ? 'Systems: done by their deadlines' : sbwWeekLabel();
  el.innerHTML = `<div class="tr-head"><h1 class="tr-h1">Scoreboards</h1><span class="tr-sub">${sbwEsc(sub)}</span></div>`;
}

function sbwRenderWeek(){
  const root = document.getElementById('sbWeekRoot');
  if(!root) return;
  root.innerHTML = sbwWigHtml() + sbwMeasuresHtml() + sbwGuestHtml();
}

function sbwCell(key, m){
  if(!m || m.value == null) return '<td class="is-none">–</td>';
  const {big} = sbwBig(key, m);
  return `<td class="is-${m.tone}">${sbwEsc(big)}</td>`;
}
// Zones this quarter: weakest first, each with the handoff it's missed most
// at when that one is under the goal (a zone missed only at Close says so).
function sbwHandoffName(h){ return String(h || '').replace(/\s*\(.*\)\s*$/, ''); }
function sbwZonesHtml(){
  const zb = sbwData && sbwData.zoneBoard;
  const goal = sbwData ? sbwData.goals.zones : 0.9;
  const head = `<h3 class="tr-eyebrow">Zones this quarter <span class="tr-count">weakest first</span></h3>`;
  if(!zb || !zb.days || !(zb.zones || []).length) return `<section class="tr-card sbq-zones">${head}<p class="tr-pad sbw-note">Each zone’s share shows here once a finished day has its zones counted.</p></section>`;
  const rows = zb.zones.map(z => {
    const pct = z.value == null ? 0 : Math.floor(z.value * 100 + 1e-9);      // down, so 89.9% never reads as the goal
    const worst = (z.handoffs || [])[0];
    const best = (z.handoffs || [])[(z.handoffs || []).length - 1];
    const under = h => h && h.value < goal - 1e-9;
    let det = 'At the goal at every handoff';
    if(under(worst) && best.value - worst.value >= 0.1) det = `Missed most at ${sbwHandoffName(worst.handoff)} · ${Math.round(worst.value * 100)}%`;
    else if(under(best)) det = 'Short at every handoff';
    else if(under(worst)) det = `Weakest at ${sbwHandoffName(worst.handoff)} · ${Math.round(worst.value * 100)}%`;
    return `<li class="sbq-zone is-${sbwEsc(z.tone)}">
      <span class="sbq-zone-top"><span class="sbq-zone-name">${sbwEsc(z.zone)}</span><span class="sbq-zone-pct">${pct}%</span></span>
      <span class="sbq-zone-bar" aria-hidden="true"><i style="width:${pct}%"></i><s style="left:${Math.round(goal * 100)}%"></s></span>
      <span class="sbq-zone-det">${sbwEsc(det)}</span>
    </li>`;
  }).join('');
  const since = zb.from ? ` since ${sbwShort(zb.from)}` : '';
  return `<section class="tr-card sbq-zones">${head}
    <ul class="sbq-zone-list">${rows}</ul>
    <p class="sbw-foot">Items ticked out of every item in the zone, at every handoff, over ${zb.days} finished day${zb.days === 1 ? '' : 's'}${since}. The line is the goal (${Math.round(goal * 100)}%). Days from before the hub kept zones aren’t in it.</p>
  </section>`;
}
function sbwRenderQuarter(){
  const root = document.getElementById('sbQuarterRoot');
  if(!root) return;
  if(sbwDenied || !sbwData){ root.innerHTML = sbwMeasuresHtml(); return; }
  const weeks = sbwData.weeks.slice().reverse();     // this week first: a phone shows it without scrolling
  const head = weeks.map(w => `<th class="${w.current ? 'is-now' : ''}">${w.current ? 'This week' : sbwEsc(sbwShort(w.from))}</th>`).join('');
  const rows = sbwData.measures.map(k => {
    const info = SBW_MEASURES[k], goal = sbwData.goals[k];
    return `<tr><th scope="row"><span class="sbq-name">${sbwEsc(k === 'pea' ? 'PEAs a day' : info.label)}</span><span class="sbq-goal">${sbwEsc(sbwGoalText(k, goal))}</span></th>
      ${weeks.map(w => sbwCell(k, w.measures[k]).replace('<td class="', `<td class="${w.current ? 'is-now ' : ''}`)).join('')}</tr>`;
  }).join('');
  root.innerHTML = `<section class="tr-card"><h3 class="tr-eyebrow">${sbwEsc(sbwData.quarter)} <span class="tr-count">lead measures, week by week</span></h3>
    <div class="sbq-scroll"><table class="sbq-table"><thead><tr><th scope="col">Week of</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="sbw-foot">Green at the goal, red under three quarters of it. The goals other than the PEAs are the hub’s starting numbers.</p>
  </section>`;
}

function sbwRender(){
  sbwHead();
  sbwRenderWeek();
  sbwRenderQuarter();
}

// Opening the page (navigation.js). The simplified site has the Waste
// panel only, so there's nothing to add up there.
let sbwChosen = false;      // a tab was tapped: keep it
let sbwWanted = '';         // the address's board, until the sign-in lets it open
function sbwWant(board){ if(SB_BOARDS.includes(board)) sbwWanted = board; }
function sbwActivate(opened){
  if(sbwWanted && !sbwChosen && sbBoardsShown().includes(sbwWanted)){
    if(sbwPanel() !== sbwWanted) sbShowPanel(sbwWanted);
    sbwChosen = true;
  }
  if(typeof launchIsOn === 'function' && launchIsOn()){ sbwHead(); return; }
  // The page opened while the simplified site was still on (before the
  // manager session was known) sits on Waste: a director starts on This week.
  if(!sbwChosen && sbwPanel() === 'waste') sbShowPanel('week');
  sbwRender();
  sbwLoad(!!opened && sbwData && Date.now() - sbwAt > SBW_FRESH_MS);
}

// Open one board (the computer's Scoreboards menu, a link from Waste or
// Zone Resets, the address's #board). A board this device's site doesn't
// have (This week, Quarter and Guest are the full site's) opens Waste.
const SB_BOARDS = ['week', 'quarter', 'waste', 'systems', 'gx', 'zones'];
function sbBoardsShown(){ return typeof window.hubBoards === 'function' ? window.hubBoards() : SB_BOARDS; }
function sbOpenBoard(board){
  sbwChosen = true;
  if(typeof launchShowTab === 'function') launchShowTab('scoreboard');
  const ok = sbBoardsShown();
  sbShowPanel(ok.includes(board) ? board : ok.includes('waste') ? 'waste' : ok[0]);
  if(sbwPanel() === 'waste' && typeof renderScoreboardView === 'function') renderScoreboardView();
  sbwHead();
  window.scrollTo(0, 0);
}
document.addEventListener('click', e => {
  const open = e.target.closest('[data-sb-open]');
  if(open){ sbOpenBoard(open.dataset.sbOpen); return; }
  if(e.target.closest('#scoreboardView [data-sb-subtab]')) sbwChosen = true;
  const t = e.target.closest('[data-sbw-go], [data-sbw-panel], [data-sbw-gx], [data-sbw-back]');
  if(!t || !t.closest('#scoreboardView')) return;
  if(t.dataset.sbwGo){ if(typeof launchShowTab === 'function') launchShowTab(t.dataset.sbwGo); window.scrollTo(0, 0); return; }
  const panel = t.dataset.sbwPanel || (t.hasAttribute('data-sbw-gx') ? 'gx' : 'week');
  sbShowPanel(panel);
  if(panel === 'waste' && typeof renderScoreboardView === 'function') renderScoreboardView();
  sbwHead();
  window.scrollTo(0, 0);
});
