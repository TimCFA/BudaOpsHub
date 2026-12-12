// Leaderboards (Tim, Dec 11 2026: "a leaderboard section as a stand alone
// feature since leaderboards should be accessible to all and we will have a
// few different leaderboards"; he approved the mock-up and gave it its own
// category). /leaderboards: Team, Trainers and Leaders tabs, each person
// seeing the ones for their tier ("Show them only the ones that pertain to
// their tier"). The server works every board out (leaderboards.py,
// /api/leaderboards) and sends only what this person may see; the team gets
// the top five and their own row, never who's last. Prefix lb. English only
// (the zone boards were front of house).
//
// The one thing this page records: when a half-day's Set Ups is first ready
// and who filled its spots (lbSetupsNote, below), for Set Ups ready on time.
const LB_FRESH_MS = 60 * 1000;
const LB_TAB_KEY = 'cfaBudaLbTab';
const LB_PERIODS = [['week', 'This week'], ['month', 'This month'], ['quarter', 'This quarter']];
const LB_TAB_NAMES = {team: 'Team', trainers: 'Trainers', leaders: 'Leaders'};
let lbData = {}, lbAt = {}, lbLoading = false, lbError = '', lbDenied = false;
let lbPeriod = 'week';
let lbTab = (() => { try{ return localStorage.getItem(LB_TAB_KEY) || 'team'; }catch(e){ return 'team'; } })();
let lbPick = {team: 'zones', trainers: 'peas', leaders: ''};   // the board open on each tab ('' is the Leaders list)

function lbEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function lbInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
function lbName(name){ return typeof suDisplayName === 'function' ? suDisplayName(name) : String(name || '').split(' ')[0]; }
function lbSame(a, b){ return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
// Colour (Tim, Dec 11 2026: "a little too one note ... more engaging and
// diverse"): each board wears its own accent and each person their own
// avatar colour, both from the identity colours (the zones'), never red
// ("needs someone") and never the medal colours (badges').
const LB_ACCENT = {zones: 'drinks', wins: 'bagging', shouts: 'host', specialists: 'omd', utility: 'omd', streak: 'secondary',
  peas: 'drinks', rate: 'omd', rated: 'host',
  timers: 'bagging', zonelc: 'drinks', peashifts: 'host', given: 'omd', huddles: 'ipos', priorities: 'secondary',
  waste: 'drinks', setups: 'host', food: 'omd', shoutsgiven: 'bagging', transition: 'raw'};
const LB_AV = ['ipos', 'drinks', 'omd', 'host', 'bagging', 'secondary'];
function lbAcc(id){ return `--lb-acc:var(--zone-${LB_ACCENT[id] || 'ipos'})`; }
function lbAvHtml(name, cls){
  let h = 0;
  for(const c of String(name || '').toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `<span class="lb-av${cls ? ' ' + cls : ''}" style="background:var(--zone-${LB_AV[h % LB_AV.length]})">${lbEsc(lbInitials(name))}</span>`;
}
function lbValue(b, r){ return b.unit === 'pct' ? `${r.value}%` : String(r.value); }

const LB_ICON = {
  zones: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
  wins: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  shouts: '<path d="M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8z"/>',
  timers: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
  zonelc: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="m9 12 2 2 4-4"/>',
  peashifts: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  given: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
  huddles: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  priorities: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  waste: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  setups: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  food: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  shoutsgiven: '<path d="M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8z"/>',
  transition: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  chev: '<path d="M9 6l6 6-6 6"/>'
};
function lbSvg(k, s){ return `<svg viewBox="0 0 24 24" width="${s || 20}" height="${s || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${LB_ICON[k] || LB_ICON.zones}</svg>`; }

function lbShown(){ return !(typeof scSignedOut === 'function' && scSignedOut()); }
function lbOnPage(){ const v = document.getElementById('leaderboardsView'); return !!(v && v.classList.contains('active')); }

async function lbLoad(force){
  const period = lbPeriod;
  if(lbLoading || (!force && lbData[period] && Date.now() - (lbAt[period] || 0) < LB_FRESH_MS)) return;
  lbLoading = true;
  try{
    const url = `${API_BASE}/api/leaderboards?period=${period}`;
    const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'});
    if(res.status === 401 || res.status === 403){ lbDenied = true; lbData = {}; }
    else if(!res.ok) throw new Error('status ' + res.status);
    else { lbData[period] = await res.json(); lbAt[period] = Date.now(); lbDenied = false; lbError = ''; }
  }catch(e){
    lbError = 'Couldn’t reach the server. Open the page again in a moment.';
  }finally{
    lbLoading = false;
  }
  if(lbOnPage()) lbRender();
}

function lbActivate(){
  lbRender();
  lbLoad(false);
}

// ----- pieces -----
function lbPodiumHtml(b, me){
  const top = b.rows.slice(0, 3);
  if(top.length < 2) return '';
  const order = top.length === 3 ? [top[1], top[0], top[2]] : [top[1], top[0]];
  return `<div class="lb-podium">${order.map(r => {
    const place = b.rows.indexOf(r) + 1;
    return `<div class="lb-pod is-${place}${lbSame(r.name, me) ? ' is-me' : ''}">
        ${lbAvHtml(r.name)}
        <span class="lb-pod-name">${lbEsc(lbSame(r.name, me) ? 'You' : lbName(r.name))}</span>
        <b class="lb-pod-v">${lbEsc(lbValue(b, r))}</b>
        <span class="lb-stand">${r.rank}</span>
      </div>`;
  }).join('')}</div>`;
}

function lbRowHtml(b, r, me, extra){
  const max = b.rows.length ? Math.max(1, b.unit === 'pct' ? 100 : b.rows[0].value) : 1;
  const mine = lbSame(r.name, me);
  return `<li class="lb-row${mine ? ' is-me' : ''}">
      <span class="lb-rank">${r.rank}</span>
      ${lbAvHtml(r.name)}
      <span class="lb-who"><b>${lbEsc(mine ? 'You' : lbName(r.name))}</b>${r.note || extra ? `<small>${lbEsc(extra || r.note)}</small>` : ''}</span>
      <span class="lb-bar" aria-hidden="true"><i style="width:${Math.max(3, Math.min(100, Math.round(100 * r.value / max)))}%"></i></span>
      <b class="lb-v">${lbEsc(lbValue(b, r))}</b>
    </li>`;
}

function lbBoardHtml(b, me, opts){
  opts = opts || {};
  if(!b) return '';
  const rows = b.rows || [];
  const podium = rows.length >= 3 ? lbPodiumHtml(b, me) : '';
  const rest = podium ? rows.slice(3) : rows;
  let mine = '';
  if(b.me){
    const behind = b.me.behind ? `${b.me.behind.by}${b.unit === 'pct' ? ' points' : ''} to catch ${b.me.behind.name}` : '';
    mine = `<ol class="lb-list lb-mine">${lbRowHtml(b, b.me, me, behind)}</ol>`;
  }
  const empty = !rows.length ? `<p class="lb-empty">${lbEsc(opts.empty || 'Nobody’s on this board yet. It fills in as the work gets done.')}</p>` : '';
  return `${opts.title ? `<h3 class="tr-eyebrow">${lbEsc(opts.title)}</h3>` : ''}
    <div class="lb-board" style="${lbAcc(b.id)}">
      ${podium}
      ${rest.length ? `<ol class="lb-list">${rest.map(r => lbRowHtml(b, r, me)).join('')}</ol>` : ''}
      ${mine}
      ${empty}
      <p class="lb-how">${lbEsc(b.about)}${b.unit === 'pct' ? ' At least three to be on the board.' : ''}</p>
    </div>`;
}

function lbPeriodHtml(){
  return `<div class="lb-periods" role="group" aria-label="Period">${LB_PERIODS.map(([k, label]) =>
    `<button type="button" class="lb-period${lbPeriod === k ? ' is-on' : ''}" data-lb-period="${k}" aria-pressed="${lbPeriod === k}">${label}</button>`).join('')}</div>`;
}

function lbChipsHtml(tab, boards, extra){
  const chips = boards.map(b => [b.id, b.title]).concat(extra || []);
  return `<div class="lb-chips" role="group" aria-label="Boards">${chips.map(([id, title]) =>
    `<button type="button" class="lb-chip${lbPick[tab] === id ? ' is-on' : ''}" style="${lbAcc(id)}" data-lb-board="${id}" aria-pressed="${lbPick[tab] === id}">${lbEsc(title)}</button>`).join('')}</div>`;
}

// ----- Team -----
function lbSpecialistsHtml(sp, me){
  if(!sp) return '';
  const pros = (sp.pros || []).map(p => `<li class="lb-pro">
      ${lbAvHtml(p.name)}
      <span class="lb-who"><b>${lbEsc(p.zone)} pro · ${lbEsc(lbSame(p.name, me) ? 'You' : lbName(p.name))}</b><small>${p.value} finished${p.next && p.next.length ? ` · then ${lbEsc(p.next.map(x => `${lbName(x.name)} ${x.value}`).join(', '))}` : ''}</small></span>
    </li>`).join('');
  const util = sp.utility;
  if(util && util.me && util.me.missing && util.me.missing.length) util.me.note = `Try ${util.me.missing.slice(0, 2).join(' or ')} next`;
  return `<section class="tr-card lb-card" style="${lbAcc('specialists')}">
      <h3 class="tr-eyebrow">Zone pros</h3>
      ${pros ? `<ol class="lb-list lb-pros">${pros}</ol>` : `<p class="lb-empty">Each zone's pro shows once someone has finished it.</p>`}
      <p class="lb-how">Who finished each zone the most.</p>
    </section>
    <section class="tr-card lb-card" style="${lbAcc('utility')}">${lbBoardHtml(util, me, {title: 'Utility player', empty: 'Finish a zone to get on the board.'})}</section>
    <section class="tr-card lb-card" style="${lbAcc('streak')}">${lbBoardHtml(sp.streaks, me, {title: 'On a streak', empty: 'Finish a zone two shifts in a row to start a streak.'})}</section>`;
}

function lbTeamHtml(d){
  const boards = d.team || [];
  const pick = lbPick.team;
  const chips = lbChipsHtml('team', boards, [['specialists', 'Specialists']]);
  if(pick === 'specialists') return chips + lbSpecialistsHtml(d.specialists, d.me);
  const b = boards.find(x => x.id === pick) || boards[0];
  return chips + `<section class="tr-card lb-card" style="${lbAcc((b || {}).id)}">${lbBoardHtml(b, d.me, {title: b && b.title})}</section>`;
}

function lbTrainersHtml(d){
  const boards = d.trainers || [];
  const b = boards.find(x => x.id === lbPick.trainers) || boards[0];
  return lbChipsHtml('trainers', boards) + `<section class="tr-card lb-card" style="${lbAcc((b || {}).id)}">${lbBoardHtml(b, d.me, {title: b && b.title})}</section>`;
}

// ----- Leaders: one list of boards, a tap opens one -----
function lbLeadersHtml(d){
  const boards = d.leaders || [];
  const open = boards.find(x => x.id === lbPick.leaders);
  if(open){
    return `<button type="button" class="tr-crumb lb-back" data-lb-board="">${lbSvg('back', 16)} All leader boards</button>
      <section class="tr-card lb-card" style="${lbAcc(open.id)}">${lbBoardHtml(open, d.me, {title: open.title})}</section>`;
  }
  const lw = d.leaderOfWeek;
  const banner = lw ? `<div class="tr-banner is-navy lb-banner">
      <span class="tr-banner-k">Leader of the ${lbEsc(lbPeriod === 'week' ? 'week' : lbPeriod === 'month' ? 'month' : 'quarter')}</span>
      <span class="tr-banner-big">${lbEsc(lbSame(lw.name, d.me) ? 'You' : lbName(lw.name))}: top 3 on ${lw.places} boards</span>
      <span class="tr-banner-sub">The most top-three places on the boards below</span>
    </div>` : '';
  const rows = boards.map(b => {
    const top = b.rows[0];
    const mine = b.rows.find(r => lbSame(r.name, d.me));
    return `<button type="button" class="lb-tile" style="${lbAcc(b.id)}" data-lb-board="${b.id}">
        <span class="lb-ic">${lbSvg(b.id)}</span>
        <span class="lb-who"><b>${lbEsc(b.title)}</b><small>${top ? `${lbEsc(lbSame(top.name, d.me) ? 'You' : lbName(top.name))} ${lbEsc(lbValue(b, top))}${top.note ? ` · ${lbEsc(top.note)}` : ''}` : 'Nobody on it yet'}</small></span>
        <span class="lb-you">${mine ? `you<b>#${mine.rank}</b>` : ''}</span>
        ${lbSvg('chev', 16)}
      </button>`;
  }).join('');
  const transition = `<div class="lb-tile is-later" style="${lbAcc('transition')}">
      <span class="lb-ic">${lbSvg('transition')}</span>
      <span class="lb-who"><b>Leader Transition List</b><small>Comes back with the list</small></span>
    </div>`;
  return `${banner}<section class="tr-card lb-tiles">${rows}${transition}</section>`;
}

function lbRender(){
  const root = document.getElementById('leaderboardsRoot');
  if(!root) return;
  const d = lbData[lbPeriod];
  if(lbDenied){ root.innerHTML = `<div class="tr-card"><p class="lb-empty">Sign in to see the leaderboards.</p></div>`; return; }
  const tabs = d ? d.tabs || ['team'] : [];
  if(d && !tabs.includes(lbTab)) lbTab = tabs[0];
  const head = `<div class="lb-head"><h2 class="tr-h">Leaderboards</h2><p class="tr-sub">Who’s leading the way</p></div>`;
  const seg = tabs.length > 1 ? `<div class="tr-seg" role="tablist">${tabs.map(t =>
    `<button type="button" class="tr-seg-b${lbTab === t ? ' is-on' : ''}" role="tab" aria-selected="${lbTab === t}" data-lb-tab="${t}">${LB_TAB_NAMES[t]}</button>`).join('')}</div>` : '';
  let body = '';
  if(!d) body = `<div class="tr-card"><p class="lb-empty">${lbEsc(lbError || 'Loading the boards…')}</p></div>`;
  else if(lbTab === 'leaders') body = lbLeadersHtml(d);
  else if(lbTab === 'trainers') body = lbTrainersHtml(d);
  else body = lbTeamHtml(d);
  root.innerHTML = head + seg + lbPeriodHtml() + body;
}

document.addEventListener('click', e => {
  const root = document.getElementById('leaderboardsRoot');
  if(!root || !root.contains(e.target)) return;
  const t = e.target.closest('[data-lb-tab]');
  if(t){
    lbTab = t.dataset.lbTab;
    try{ localStorage.setItem(LB_TAB_KEY, lbTab); }catch(err){ /* not kept */ }
    lbRender();
    return;
  }
  const p = e.target.closest('[data-lb-period]');
  if(p){ lbPeriod = p.dataset.lbPeriod; lbRender(); lbLoad(false); return; }
  const b = e.target.closest('[data-lb-board]');
  if(b){ lbPick[lbTab] = b.dataset.lbBoard; lbRender(); if(lbTab === 'leaders') window.scrollTo(0, 0); }
});

// ----- Set Ups ready on time -----
// After this device saves, for today and the next two days, each side's AM
// (dayparts before 2 PM) and PM halves: how many spots the roster still
// needs filled (open), how many are filled, how many this save filled
// (gained) and how many are on the schedule. The server keeps the first
// moment a half had none open, and who filled its spots
// (/api/leaderboards/setups). Saved data coming in from another device only
// moves the starting count, so nobody is credited with someone else's spots.
const LB_SU_DAYS = 3;
let lbSuBase = null, lbSuSent = {}, lbSuTimer = null, lbSuPending = false;

function lbSuIso(offset){
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return typeof toLocalISODate === 'function' ? toLocalISODate(d) : d.toISOString().slice(0, 10);
}
function lbSuCounts(){
  if(typeof suDaypartModel !== 'function' || typeof suDaypartsFor !== 'function') return null;
  const out = {};
  for(let i = 0; i < LB_SU_DAYS; i++){
    const date = lbSuIso(i);
    ['foh', 'boh'].forEach(side => {
      suDaypartsFor(side).forEach((dp, j) => {
        const half = String(dp.time || '').padStart(5, '0') >= '14:00' ? 'pm' : 'am';
        const k = `${date}|${side}|${half}`;
        const c = out[k] || (out[k] = {date, side, half, open: 0, filled: 0, roster: 0});
        try{
          const m = suDaypartModel(side, date, dp, j);
          c.open += m.tiles.filter(t => t.needed).length;
          c.filled += m.filled;
          c.roster += m.onShift || 0;
        }catch(err){ /* a daypart that can't be drawn counts for nothing */ }
      });
    });
  }
  return out;
}
function lbSuCheck(local){
  lbSuPending = false;
  const now = lbSuCounts();
  if(!now) return;
  const named = typeof siIdentity !== 'undefined' && siIdentity && (siIdentity.name || siIdentity.device);
  Object.keys(now).forEach(k => {
    const c = now[k], was = lbSuBase && lbSuBase[k];
    if(!was) return;                                   // nothing to compare with yet
    const gained = local ? Math.max(0, c.filled - was.filled) : 0;
    const moved = c.filled !== was.filled || c.open !== was.open || (c.roster > 0) !== (was.roster > 0);
    const sig = `${c.open}|${c.filled}|${c.roster > 0}`;
    if(local && named && moved && lbSuSent[k] !== sig && (c.filled || c.roster)){
      lbSuSent[k] = sig;
      fetch(`${API_BASE}/api/leaderboards/setups`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({date: c.date, side: c.side, half: c.half, open: c.open, filled: c.filled, gained, roster: c.roster})}).catch(() => {});
    }
  });
  lbSuBase = now;
}
function lbSetupsNote(){
  lbSuPending = true;
  clearTimeout(lbSuTimer);
  lbSuTimer = setTimeout(() => lbSuCheck(true), 1500);
}
(function lbSuWatch(){
  // Wrapped once every script has run: a save from this device notes it;
  // saved data from elsewhere only moves the starting count.
  function wrap(){
    if(typeof saveState === 'function' && !saveState.lbWrapped){
      const save = saveState;
      saveState = function(){ const r = save.apply(this, arguments); try{ lbSetupsNote(); }catch(e){ /* never in a save's way */ } return r; };
      saveState.lbWrapped = true;
    }
    if(typeof stateRerender === 'function' && !stateRerender.lbWrapped){
      const redraw = stateRerender;
      stateRerender = function(){
        try{ if(lbSuPending){ clearTimeout(lbSuTimer); lbSuCheck(true); } }catch(e){ /* nothing */ }
        const r = redraw.apply(this, arguments);
        try{ lbSuBase = lbSuCounts(); }catch(e){ /* nothing */ }
        return r;
      };
      stateRerender.lbWrapped = true;
    }
    if(!lbSuBase) setTimeout(() => { try{ if(!lbSuBase) lbSuBase = lbSuCounts(); }catch(e){ /* nothing */ } }, 4000);
  }
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wrap);
  else wrap();
})();
