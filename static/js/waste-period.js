// ===== WASTE BY PERIOD (the Scoreboard's Waste panel) =====
// Tim, Dec 3 2026: "make it easier for the team to specify the day, week,
// month, trends, different views of waste tracking". One card for everyone:
//
//   Day / Week / Month, then ‹ the period › (a tap on its name picks a date;
//   weeks are the store's, Monday to Sunday). The period's total against the
//   one before it (at the same point, while it's still running), Front and
//   Kitchen, and how many days stayed under the daily limit. A trend of the
//   periods around it (tap a bar to open that one), then one view at a time:
//   Items, Categories, Dayparts, Days.
//
// The rows are the waste log cut down to day, side, item and quarter hour:
// [day, side, prodId, name, unit, qty, cost, quarter]. A manager's device has
// the whole log and builds them itself; a team device holds two days of
// entries, so it reads the kept 90 days from /api/waste/rows (no initials)
// and lays its own fresher days over them. Nothing here is saved.
//
// A director's Waste Summary (waste-dash.js) follows the same period and
// side, so the hub has one date picker for waste, not two.
//
// Custom (Tim, Dec 6 2026: "i need a custom option"): a From and a To date,
// with Last 7 / 30 / 90 days a tap away, inside the 90 days kept. It drives
// everything the other periods do: the total, Front and Kitchen, the days
// under the limit, the views and the Waste Summary. It is compared with the
// same number of days just before it, once those are kept too; its trend is
// a bar a day up to 31 days and a bar a week past that.

const WP_KEY = 'cfaBudaWastePeriod';
const WASTE_DAYS_KEPT_CLIENT = 90;   // app.py WASTE_DAYS_KEPT, waste-dash.js WASTE_KEEP_DAYS
const WP_TTL = 2 * 60 * 1000;
const WP_TREND_DAYS = 14, WP_TREND_WEEKS = 13;
const WP_TOP = 10;
const WP_MODES = [['day', 'Day'], ['week', 'Week'], ['month', 'Month'], ['custom', 'Custom']];
const WP_QUICK = [7, 30, 90];
const WP_ISO = /^\d{4}-\d{2}-\d{2}$/;
const WP_SIDES = [['all', 'Both'], ['foh', 'Front'], ['boh', 'Kitchen']];
const WP_VIEWS = [['items', 'Items'], ['cats', 'Categories'], ['parts', 'Dayparts'], ['days', 'Days']];

let wpMode = 'day', wpAnchor = '', wpSide = 'all', wpView = 'items', wpAll = false;
let wpFrom = '', wpTo = '';   // Custom's own dates
let wpServer = null, wpServerAt = 0, wpServerFrom = '', wpLoading = false;
// A read that failed waits a minute before the next (Dec 13 2026: every draw
// asked again, so a failed read on Scoreboards → Waste was asked for dozens
// of times a second, for as long as the page was open).
let wpFailedAt = 0;
const WP_RETRY_MS = 60 * 1000;

(function(){
  try{
    const s = JSON.parse(localStorage.getItem(WP_KEY) || '{}');
    if(WP_MODES.some(m => m[0] === s.mode)) wpMode = s.mode;
    if(WP_SIDES.some(m => m[0] === s.side)) wpSide = s.side;
    if(WP_VIEWS.some(m => m[0] === s.view)) wpView = s.view;
    if(WP_ISO.test(s.from || '') && WP_ISO.test(s.to || '')){ wpFrom = s.from; wpTo = s.to; }
  }catch(e){ /* private mode: defaults */ }
})();
function wpRemember(){
  try{ localStorage.setItem(WP_KEY, JSON.stringify({mode: wpMode, side: wpSide, view: wpView, from: wpFrom, to: wpTo})); }catch(e){}
}

// ---------- pure helpers (tests/test_waste_period.py runs these) ----------

function wpDow(iso){ return new Date(iso + 'T00:00:00').getDay(); }
function wpMonday(iso){ return isoAddDays(iso, -((wpDow(iso) + 6) % 7)); }
function wpMonthStart(iso){ return iso.slice(0, 8) + '01'; }
function wpMonthEnd(iso){ const d = new Date(iso.slice(0, 7) + '-01T00:00:00'); return toLocalISODate(new Date(d.getFullYear(), d.getMonth() + 1, 0)); }

// The period a day falls in: [first day, last day].
function wpRange(mode, anchor){
  if(mode === 'week'){ const m = wpMonday(anchor); return [m, isoAddDays(m, 6)]; }
  if(mode === 'month') return [wpMonthStart(anchor), wpMonthEnd(anchor)];
  return [anchor, anchor];
}

// The same kind of period n steps away.
function wpShift(mode, anchor, n){
  if(mode === 'week') return isoAddDays(wpMonday(anchor), 7 * n);
  if(mode === 'month'){ const d = new Date(anchor.slice(0, 7) + '-01T00:00:00'); return toLocalISODate(new Date(d.getFullYear(), d.getMonth() + n, 1)); }
  return isoAddDays(anchor, n);
}

const WP_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WP_MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WP_DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function wpMd(iso){ return WP_MON[+iso.slice(5, 7) - 1] + ' ' + (+iso.slice(8, 10)); }

// "Today", "Yesterday", "Thu, Dec 3"; "This week", "Week of Nov 23 – 29";
// "This month", "November 2026".
function wpLabel(mode, anchor, todayIso){
  const r = wpRange(mode, anchor), cur = wpRange(mode, todayIso);
  if(mode === 'day'){
    if(anchor === todayIso) return 'Today';
    if(anchor === isoAddDays(todayIso, -1)) return 'Yesterday';
    return WP_DAY[wpDow(anchor)] + ', ' + wpMd(anchor);
  }
  if(mode === 'week'){
    if(r[0] === cur[0]) return 'This week';
    if(r[0] === isoAddDays(cur[0], -7)) return 'Last week';
    const end = r[1].slice(5, 7) === r[0].slice(5, 7) ? String(+r[1].slice(8, 10)) : wpMd(r[1]);
    return 'Week of ' + wpMd(r[0]) + ' – ' + end;
  }
  if(r[0] === cur[0]) return 'This month';
  return WP_MONTH[+anchor.slice(5, 7) - 1] + ' ' + anchor.slice(0, 4);
}

// ---------- Custom ----------

// A custom range kept inside what can be read: in order, no earlier than the
// oldest day kept, no later than today. Nothing picked yet is the last 30 days.
function wpCustomRange(from, to, oldest, todayIso){
  let a = WP_ISO.test(from || '') ? from : isoAddDays(todayIso, -29);
  let b = WP_ISO.test(to || '') ? to : todayIso;
  if(a > b){ const t = a; a = b; b = t; }
  if(b > todayIso) b = todayIso;
  if(a < oldest) a = oldest;
  if(b < a) b = a;
  return [a, b];
}

// The last n days, today included.
function wpLastDays(n, todayIso, oldest){ return wpCustomRange(isoAddDays(todayIso, -(n - 1)), todayIso, oldest, todayIso); }

// "Nov 7 – Dec 6", "Thu, Dec 3" for one day; and how many days it holds.
function wpCustomLabel(range){
  if(range[0] === range[1]) return WP_DAY[wpDow(range[0])] + ', ' + wpMd(range[0]);
  const y = range[0].slice(0, 4) !== range[1].slice(0, 4) ? ', ' + range[0].slice(0, 4) : '';
  return wpMd(range[0]) + y + ' – ' + wpMd(range[1]);
}
function wpDaysIn(range){ return wpDaysBetween(range[0], range[1]) + 1; }

// The same number of days just before it.
function wpPrevCustom(range){
  const n = wpDaysIn(range);
  return {range: [isoAddDays(range[0], -n), isoAddDays(range[0], -1)], partial: false};
}

// The rows a device can build from the entries it holds.
function wpRowsFromEntries(list){
  const rows = {};
  (list || []).forEach(e => {
    if(!e || typeof e.ts !== 'number') return;
    const c = Number(e.cost);
    if(!isFinite(c)) return;
    const day = wasteEntryDay(e), t = new Date(e.ts);
    const q = Math.floor((t.getHours() * 60 + t.getMinutes()) / 15);
    const side = e.section === 'boh' ? 'boh' : 'foh';
    const k = [day, side, e.prodId || '', e.name || '', q].join('|');
    const r = rows[k] || (rows[k] = [day, side, String(e.prodId || ''), String(e.name || ''), String(e.unit || ''), 0, 0, q]);
    r[5] += Number(e.qty) || 0;
    r[6] = Math.round((r[6] + c) * 100) / 100;
  });
  return Object.values(rows);
}

// Every row of a period on a side, added up.
function wpSum(rows, from, to, side){
  const out = {total: 0, foh: 0, boh: 0, byDay: {}, items: {}, quarters: {}};
  rows.forEach(r => {
    if(r[0] < from || r[0] > to || (side !== 'all' && r[1] !== side)) return;
    const c = Number(r[6]) || 0;
    out.total += c; out[r[1]] += c;
    out.byDay[r[0]] = (out.byDay[r[0]] || 0) + c;
    const key = r[2] || r[3];
    const it = out.items[key] || (out.items[key] = {prodId: r[2], name: r[3], unit: r[4], qty: 0, cost: 0});
    it.qty += Number(r[5]) || 0; it.cost += c;
    out.quarters[r[7]] = (out.quarters[r[7]] || 0) + c;
  });
  out.total = Math.round(out.total * 100) / 100;
  return out;
}

// The period before, to the same point while this one is still running
// (Thursday's week so far against last week to its Thursday).
function wpPrevRange(mode, anchor, todayIso){
  const r = wpRange(mode, anchor), p = wpRange(mode, wpShift(mode, anchor, -1));
  if(todayIso >= r[0] && todayIso < r[1]){
    const elapsed = wpDaysBetween(r[0], todayIso);
    const end = isoAddDays(p[0], elapsed);
    return {range: [p[0], end < p[1] ? end : p[1]], partial: true};
  }
  return {range: p, partial: false};
}
function wpDaysBetween(a, b){ return Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000); }

// The bars of the trend: each a period, oldest first, up to today.
//   day   the 14 days to the end of the picked day's week (Sundays only
//         when something was logged; the store is closed)
//   week  the last 13 weeks (the 90 days kept)
//   month every month the kept days touch
function wpTrend(mode, anchor, rows, side, todayIso, oldest){
  const total = (f, t) => wpSum(rows, f, t, side).total;
  let periods = [];
  if(mode === 'day'){
    let end = isoAddDays(wpMonday(anchor), 6);
    if(end > todayIso) end = todayIso;
    for(let i = WP_TREND_DAYS - 1; i >= 0; i--) periods.push(isoAddDays(end, -i));
    periods = periods.map(d => ({from: d, to: d, label: WP_DAY[wpDow(d)].slice(0, 2), sub: String(+d.slice(8, 10))}));
  } else if(mode === 'week'){
    const cur = wpMonday(todayIso);
    for(let i = WP_TREND_WEEKS - 1; i >= 0; i--){ const m = isoAddDays(cur, -7 * i); periods.push({from: m, to: isoAddDays(m, 6), label: (+m.slice(5, 7)) + '/' + (+m.slice(8, 10)), sub: ''}); }
  } else {
    for(let m = wpMonthStart(oldest); m <= todayIso; m = wpShift('month', m, 1)) periods.push({from: m, to: wpMonthEnd(m), label: WP_MON[+m.slice(5, 7) - 1], sub: ''});
  }
  return periods.map(p => {
    const v = total(p.from, p.to);
    return {...p, total: v, partial: p.from < oldest || p.to > todayIso, future: p.from > todayIso, on: anchor >= p.from && anchor <= p.to};
  }).filter(p => !(p.from === p.to && wpDow(p.from) === 0 && !p.total && !p.on));
}

// Custom's bars: a day each up to 31 days (closed Sundays only when something
// was logged), else a store week each, the weeks cut by the range marked partial.
function wpCustomTrend(range, rows, side){
  const total = (f, t) => wpSum(rows, f, t, side).total;
  const out = [];
  if(wpDaysIn(range) <= 31){
    for(let d = range[0]; d <= range[1]; d = isoAddDays(d, 1)){
      const v = total(d, d);
      if(wpDow(d) === 0 && !v) continue;
      out.push({from: d, to: d, label: WP_DAY[wpDow(d)].slice(0, 2), sub: String(+d.slice(8, 10)), total: v, partial: false, future: false, on: false, day: true});
    }
    return out;
  }
  for(let m = wpMonday(range[0]); m <= range[1]; m = isoAddDays(m, 7)){
    const f = m < range[0] ? range[0] : m, e = isoAddDays(m, 6), t = e > range[1] ? range[1] : e;
    out.push({from: f, to: t, label: (+m.slice(5, 7)) + '/' + (+m.slice(8, 10)), sub: '', total: total(f, t), partial: f !== m || t !== e, future: false, on: false, week: m});
  }
  return out;
}

// Which daypart a quarter hour falls in (waste-dash.js's dayparts).
function wpPartOf(quarter){
  const m = quarter * 15;
  let cur = 'Before open';
  wdDayparts().forEach(dp => { if(m >= dp.start) cur = dp.name; });
  return cur;
}

// ---------- the rows on this device ----------

function wpWholeLog(){ return typeof launchManager !== 'undefined' && !!launchManager; }
function wpOldest(){ return isoAddDays(today, -WASTE_DAYS_KEPT_CLIENT); }

function wpRows(){
  const mine = wpRowsFromEntries(entries);
  if(wpWholeLog() || !wpServer) return mine;
  // A team device's own entries cover yesterday and today in full.
  const fresh = isoAddDays(today, -1);
  return wpServer.filter(r => r[0] < fresh).concat(mine.filter(r => r[0] >= fresh));
}

async function wpFetch(force){
  if(wpWholeLog() || wpLoading) return;
  if(typeof hubLockedOut === 'function' && hubLockedOut()) return;   // signed out, sign-in required: no waste data
  if(!force && wpServer && Date.now() - wpServerAt < WP_TTL) return;
  if(!force && wpFailedAt && Date.now() - wpFailedAt < WP_RETRY_MS) return;
  wpLoading = true;
  let got = false;
  try{
    const r = await fetch(`${API_BASE}/api/waste/rows`);
    if(r.ok){
      const body = await r.json();
      if(body && Array.isArray(body.rows)){ wpServer = body.rows; wpServerAt = Date.now(); wpServerFrom = body.from || ''; got = true; }
    }
  }catch(e){ /* offline: what the device holds */ }
  wpFailedAt = got ? 0 : Date.now();
  wpLoading = false;
  const view = document.getElementById('scoreboardView');
  if(view && view.classList.contains('active')) renderWastePeriod();
}

// The period the Waste Summary shows too.
function wpCurrentRange(){
  if(wpMode === 'custom') return wpCustomRange(wpFrom, wpTo, wpOldestShown(), today);
  return wpRange(wpMode, wpAnchor || today);
}
function wpOldestShown(){ return wpServerFrom && !wpWholeLog() ? wpServerFrom : wpOldest(); }

// ---------- drawing ----------

const wpMoney = n => '$' + (Number(n) || 0).toFixed(2);
const wpMoney0 = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US');
const wpEs = (en, ...a) => typeof esHtml === 'function' ? esHtml(en, ...a) : '';

function wpSeg(list, cur, attr, label){
  return `<div class="wp-seg" role="tablist" aria-label="${label}">${list.map(([k, en]) =>
    `<button type="button" role="tab" data-${attr}="${k}" aria-selected="${k === cur}" class="${k === cur ? 'is-on' : ''}">${en}${wpEs(en)}</button>`).join('')}</div>`;
}

function wpTrendHtml(bars, mode, side){
  if(!bars.length) return '';
  const limit = Number(wasteTarget) || 0;
  const daily = mode === 'day' || (mode === 'custom' && bars[0].day);
  const showLimit = daily && side === 'all' && limit > 0;
  const top = Math.max(1, ...bars.map(b => b.total), showLimit ? limit * 1.1 : 0);
  const title = mode === 'day' ? 'Two weeks' : mode === 'week' ? 'Last 13 weeks' : mode === 'custom' ? (daily ? 'By day' : 'By week') : 'By month';
  return `<div class="wp-trend">
    <div class="wp-k">${title}${wpEs(title)}${showLimit ? `<span class="wp-k-limit">- - Daily limit ${wpMoney0(limit)}</span>` : ''}</div>
    <div class="wp-bars${showLimit ? ' has-limit' : ''}${bars.length > 14 ? ' is-many' : ''}" style="--n:${bars.length};--y:${showLimit ? (limit / top * 100).toFixed(1) : 0}%">
      ${bars.map(b => {
        const over = showLimit && b.total > limit;
        const h = b.total > 0 ? Math.max(3, b.total / top * 100) : 0;
        const tip = `${b.from === b.to ? WP_DAY[wpDow(b.from)] + ' ' + wpMd(b.from) : wpMd(b.from) + ' – ' + wpMd(b.to)}: ${wpMoney(b.total)}`;
        return `<button type="button" class="wp-bar${b.on ? ' is-on' : ''}${over ? ' is-over' : ''}${b.partial ? ' is-partial' : ''}" ${mode === 'custom' ? `data-wp-open="${b.day ? 'day' : 'week'}"` : ''} data-wp-pick="${b.week || b.from}" ${b.future ? 'disabled' : ''} aria-label="${tip}" title="${tip}">
          <span class="wp-bar-v">${b.total > 0 ? wpMoney0(b.total) : ''}</span>
          <span class="wp-bar-col"><i style="height:${h.toFixed(1)}%"></i></span>
          <span class="wp-bar-l">${b.label}${b.sub ? `<small>${b.sub}</small>` : ''}</span>
        </button>`;
      }).join('')}
    </div>
  </div>`;
}

function wpRowsHtml(list, total, opts){
  if(!list.length) return `<div class="wp-empty">Nothing logged.${wpEs('Nothing logged.')}</div>`;
  const shown = opts && opts.cut && !wpAll ? list.slice(0, WP_TOP) : list;
  const most = Math.max(0, ...list.map(r => r.value));
  return `<ol class="wp-list">${shown.map(r => {
    const share = total > 0 && r.value > 0 ? r.value / total * 100 : 0;
    const width = opts && opts.byMost ? (most > 0 ? r.value / most * 100 : 0) : share;
    return `<li class="wp-row">
      <div class="wp-row-top"><span class="wp-nm">${r.dot ? `<i class="wp-dot" style="--c:${r.dot}"></i>` : ''}${escapeHtml(r.label)}${r.es ? ` <span class="es" lang="es">${escapeHtml(r.es)}</span>` : ''}</span>
        <span class="wp-m">${wpMoney(r.value)}</span></div>
      <div class="wp-row-bot"><span class="hub-meter is-sm wp-track${width < 30 ? ' is-low' : ''}" style="--p:${width ? Math.max(1, width).toFixed(1) : 0};${r.dot ? `--c:${r.dot}` : ''}"><i style="width:${width ? Math.max(1, width).toFixed(1) : 0}%"></i><b>${opts && opts.byMost ? '' : `${share ? (share < 1 ? '<1' : Math.round(share)) + '%' : '0%'}`}</b></span>
        ${(opts && opts.byMost ? r.sub : r.sub) ? `<span class="wp-sub">${escapeHtml(r.sub)}</span>` : ''}</div>
    </li>`;
  }).join('')}</ol>${opts && opts.cut && list.length > WP_TOP ? `<button type="button" class="wp-more" data-wp-all>${wpAll ? 'Show the top 10' : `Show all ${list.length}`}</button>` : ''}`;
}

function wpViewHtml(S, range){
  const total = S.total;
  if(wpView === 'cats'){
    const by = {};
    Object.values(S.items).forEach(it => { const p = wasteItemFor({prodId: it.prodId, name: it.name, unit: it.unit}); by[p.cat] = (by[p.cat] || 0) + it.cost; });
    const list = Object.keys(by).map(c => ({label: c, value: by[c], es: wpSide !== 'foh' && typeof esText === 'function' ? esText(c) : '', dot: (typeof WASTE_CAT_COLOR !== 'undefined' && WASTE_CAT_COLOR[c]) || '#575757'})).sort((a, b) => b.value - a.value);
    return wpRowsHtml(list, total);
  }
  if(wpView === 'parts'){
    const by = {};
    Object.keys(S.quarters).forEach(q => { const p = wpPartOf(+q); by[p] = (by[p] || 0) + S.quarters[q]; });
    const list = wdDayparts().map(p => ({label: p.name, value: by[p.name] || 0, es: typeof esDaypart === 'function' && wpSide !== 'foh' ? esDaypart(p.name) : ''})).filter(r => r.value > 0 || r.label !== 'Before open');
    return wpRowsHtml(list, total) + `<div class="wp-note">Front of house's daypart times; Transition counts in Lunch.</div>`;
  }
  if(wpView === 'days' && !(range[0] === range[1])){
    const days = [];
    for(let d = range[0]; d <= range[1] && d <= today; d = isoAddDays(d, 1)) days.push(d);
    if(wpMode === 'week' || (wpMode === 'custom' && wpDaysIn(range) <= 31)){
      const list = days.filter(d => wpDow(d) !== 0 || S.byDay[d]).map(d => ({label: WP_DAY[wpDow(d)] + ' ' + wpMd(d), value: S.byDay[d] || 0, es: wpSide !== 'foh' && typeof esWeekday === 'function' ? esWeekday(WP_DAY[wpDow(d)]) : ''}));
      return wpRowsHtml(list, total);
    }
    // A month: each weekday's average over the days logged.
    const by = {};
    days.forEach(d => { if(!S.byDay[d]) return; const w = wpDow(d); (by[w] = by[w] || {sum: 0, n: 0}); by[w].sum += S.byDay[d]; by[w].n += 1; });
    const names = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
    const list = [1, 2, 3, 4, 5, 6, 0].filter(w => by[w]).map(w => ({label: names[w], value: by[w].sum / by[w].n, sub: `average of ${by[w].n} ${by[w].n === 1 ? 'day' : 'days'}`, es: wpSide !== 'foh' && typeof esWeekday === 'function' ? esWeekday(names[w].slice(0, -1), true) : ''}));
    return wpRowsHtml(list, 0, {byMost: true}) + `<div class="wp-note">An average day on each weekday ${wpMode === 'custom' ? 'in these dates' : 'this month'}.</div>`;
  }
  const list = Object.values(S.items).map(it => {
    const p = wasteItemFor({prodId: it.prodId, name: it.name, unit: it.unit});
    return {label: p.name || it.name, value: it.cost, dot: typeof wasteItemColor === 'function' ? wasteItemColor(p) : '', sub: `${Math.round(it.qty * 100) / 100} ${(p.unit || it.unit || '').replace(/^portion$/, it.qty === 1 ? 'portion' : 'portions')}`.trim(), es: wpSide !== 'foh' && p.es ? p.es : ''};
  }).sort((a, b) => b.value - a.value);
  return wpRowsHtml(list, total, {cut: true});
}

// Custom's From and To, each the device's own date picker, and the quick picks.
function wpCustomNavHtml(range, oldest){
  const cal = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
  const field = (k, en, v, min, max) => `<label class="wp-when wp-when-c"><span class="wp-when-r">${cal}${en}${wpEs(en)}</span><span class="wp-when-l">${wpMd(v)}</span>
    <input type="date" data-wp-${k} value="${v}" min="${min}" max="${max}" aria-label="${en}"></label>`;
  const quick = WP_QUICK.map(q => { const r = wpLastDays(q, today, oldest); const on = r[0] === range[0] && r[1] === range[1];
    const en = `Last ${q} days`; return `<button type="button" data-wp-last="${q}" class="${on ? 'is-on' : ''}" aria-pressed="${on}">${en}${wpEs(en)}</button>`; }).join('');
  return `<div class="wp-nav wp-nav-c">${field('from', 'From', range[0], oldest, today)}<span class="wp-dash" aria-hidden="true">–</span>${field('to', 'To', range[1], oldest, today)}</div>
    <div class="wp-quick">${quick}</div>`;
}

function renderWastePeriod(){
  const root = document.getElementById('wastePeriodRoot');
  if(!root) return;
  if(!wpAnchor || wpAnchor > today) wpAnchor = today;
  if(!wpWholeLog()) wpFetch();
  const oldest = wpOldestShown();
  const rows = wpRows();
  const custom = wpMode === 'custom';
  const range = wpCurrentRange();
  const S = wpSum(rows, range[0], range[1], wpSide);
  const prev = custom ? wpPrevCustom(range) : wpPrevRange(wpMode, wpAnchor, today);
  const P = wpSum(rows, prev.range[0], prev.range[1], wpSide);
  const label = custom ? wpCustomLabel(range) : wpLabel(wpMode, wpAnchor, today);
  const isCur = custom || (range[0] <= today && today <= range[1]);
  const nDays = wpDaysIn(range);
  const canBack = range[0] > oldest, canFwd = range[1] < today;
  const limit = Number(wasteTarget) || 0;
  const waiting = !wpWholeLog() && !wpServer && range[0] < isoAddDays(today, -1);

  // Against the period before (only once that one is fully kept).
  let vs = '';
  const prevWord = {day: 'yesterday', week: 'last week', month: 'last month'}[wpMode];
 const prevName = custom ? (nDays === 1 ? 'the day before' : `the ${nDays} days before`) : wpMode === 'day' ? (wpAnchor === today ? 'yesterday' : 'the day before') : (isCur ? prevWord + ' at this point' : (wpMode === 'week' ? 'the week before' : 'the month before'));
  if(prev.range[0] >= oldest && P.total > 0){
    const pct = Math.round((S.total - P.total) / P.total * 100);
    const better = S.total <= P.total;
    vs = `<span class="wp-vs ${better ? 'is-good' : 'is-bad'}"><b>${better ? '▼' : '▲'} ${Math.abs(pct)}%</b> vs ${prevName} (${wpMoney0(P.total)})</span>`;
  } else if(!waiting && custom && prev.range[0] < oldest){
    vs = `<span class="wp-vs">${prevName[0].toUpperCase() + prevName.slice(1)} aren’t kept, so nothing to compare with</span>`;
  } else if(!waiting){
    vs = `<span class="wp-vs">Nothing to compare with ${prevName}</span>`;
  }

  // Days under the daily limit, and the average logged day (week / month).
  let facts = [];
  if(wpSide === 'all' && limit > 0){
    if(range[0] === range[1]){
      if(S.total > 0) facts.push(S.total < limit ? `<span class="is-good">Under the ${wpMoney0(limit)} limit</span>` : `<span class="is-bad">${wpMoney(S.total - limit)} over the ${wpMoney0(limit)} limit</span>`);
    } else {
      const logged = Object.keys(S.byDay).filter(d => S.byDay[d] > 0 && d < today);
      const under = logged.filter(d => S.byDay[d] < limit).length;
      if(logged.length) facts.push(`<span class="${under === logged.length ? 'is-good' : ''}">${under} of ${logged.length} days under the ${wpMoney0(limit)} limit</span>`);
    }
  }
  if(range[0] !== range[1]){
    const n = Object.keys(S.byDay).filter(d => S.byDay[d] > 0).length;
    if(n) facts.push(`<span>${wpMoney(S.total / n)} a day</span>`);
  }

  const trend = custom ? wpCustomTrend(range, rows, wpSide) : wpTrend(wpMode, wpAnchor, rows, wpSide, today, oldest);
  const views = WP_VIEWS.filter(v => !(v[0] === 'days' && range[0] === range[1]));
  if(!views.some(v => v[0] === wpView)) wpView = 'items';

  const pickLabel = wpMode === 'day' ? 'Pick a day' : wpMode === 'week' ? 'Pick a week' : 'Pick a month';
  root.innerHTML = `<section class="wp-card standup-card" aria-label="Waste by period">
    <div class="wp-head"><h3>Waste by period${wpEs('Waste by period')}</h3>
      ${custom ? `<span class="wp-ndays">${nDays} ${nDays === 1 ? 'day' : 'days'}</span>` : ''}
      ${!isCur && !custom ? `<button type="button" class="wp-now" data-wp-now>${wpMode === 'day' ? 'Today' : wpMode === 'week' ? 'This week' : 'This month'}${wpEs(wpMode === 'day' ? 'Today' : wpMode === 'week' ? 'This week' : 'This month')}</button>` : ''}</div>
    ${wpSeg(WP_MODES, wpMode, 'wp-mode', 'Period')}
    ${custom ? wpCustomNavHtml(range, oldest) : `<div class="wp-nav">
      <button type="button" class="wp-step" data-wp-step="-1" ${canBack ? '' : 'disabled'} aria-label="Earlier">‹</button>
      <label class="wp-when"><span class="wp-when-l">${escapeHtml(label)}</span><span class="wp-when-r"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>${range[0] === range[1] ? pickLabel : wpMd(range[0]) + ' – ' + wpMd(range[1] > today ? today : range[1])}</span>
        <input type="date" data-wp-date value="${wpAnchor}" min="${oldest}" max="${today}" aria-label="${pickLabel}"></label>
      <button type="button" class="wp-step" data-wp-step="1" ${canFwd ? '' : 'disabled'} aria-label="Later">›</button>
    </div>`}
    <div class="wp-hero">
      <div class="wp-total">${waiting ? '…' : wpMoney(S.total)}</div>
      <div class="wp-hero-sub">${waiting ? 'Loading the waste log…' : vs}</div>
      ${facts.length && !waiting ? `<div class="wp-facts">${facts.join('')}</div>` : ''}
    </div>
    ${wpSide === 'all' ? `<div class="wp-split">
      <div class="wp-tile"><small>Front</small><b>${wpMoney(S.foh)}</b></div>
      <div class="wp-tile"><small>Kitchen${wpEs('Kitchen')}</small><b>${wpMoney(S.boh)}</b></div>
    </div>` : ''}
    ${wpSeg(WP_SIDES, wpSide, 'wp-side', 'Side')}
    ${wpTrendHtml(trend, wpMode, wpSide)}
    ${wpSeg(views, wpView, 'wp-view', 'View')}
    <div class="wp-view">${waiting ? '' : wpViewHtml(S, range)}</div>
    <div class="wp-foot">The last ${WASTE_DAYS_KEPT_CLIENT} days are kept, from ${wpMd(oldest)}.</div>
  </section>`;
  if(!waiting) renderWastePatterns(rows, oldest);
}

// ---------- Streaks and patterns ----------
// Under the card, in its language (Tim, Dec 6 2026: the foot of Waste still
// had the old look). It took the place of Active Streaks (rings), Waste Trend
// (this week and month against the last, which the card above already does
// at the same point; the month one set a month so far against a whole one)
// and Day-of-Week Patterns. The streak is the one Waste always kept
// (`wasteStreak`, storage.js); a manager also sees Food Safety's (hidden on
// the simplified site, like the rest of what isn't waste). The OE
// Walkthrough's streak is gone with the walkthrough (hidden since Sept 2026).
// The weekdays are every finished day logged in the kept 90 days, on the
// side picked above.
function wpWeekdays(rows, side, todayIso, oldest){
  const byDay = {};
  rows.forEach(r => {
    if(r[0] >= todayIso || r[0] < oldest || (side !== 'all' && r[1] !== side)) return;
    byDay[r[0]] = (byDay[r[0]] || 0) + (Number(r[6]) || 0);
  });
  const days = [1, 2, 3, 4, 5, 6].map(dow => ({dow, sum: 0, n: 0}));
  Object.keys(byDay).forEach(d => {
    const dow = wpDow(d);
    if(dow === 0 || !(byDay[d] > 0)) return;
    days[dow - 1].sum += byDay[d]; days[dow - 1].n += 1;
  });
  days.forEach(w => { w.avg = w.n ? w.sum / w.n : 0; });
  return days;
}

const WP_DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function wpPatternsHtml(rows, oldest){
  const limit = Number(wasteTarget) || 0;
  const streak = typeof wasteStreak === 'number' ? wasteStreak : 0;
  const fs = typeof foodSafetyStreak === 'number' ? foodSafetyStreak : 0;
  const inRow = n => n === 1 ? 'day in a row' : 'days in a row';
  // Two days or more under the limit: keep it going (Tim, Dec 8 2026).
  const cheer = streak >= 2 ? `<em class="wp-cheer">Keep it going${wpEs('Keep it going')}</em>` : '';
  const tile = (k, n, sub, cls) => `<div class="wp-streak${cls ? ' ' + cls : ''}"><small>${k}</small><b>${n}</b><span>${sub}</span></div>`;
  const streaks = `<div class="wp-streaks">
    ${tile('Under the limit' + wpEs('Under the limit'), streak, inRow(streak) + wpEs(inRow(streak)) + cheer, streak > 0 ? 'is-good' : '')}
    ${tile('Food safety', fs, inRow(fs), 'sb-not-waste' + (fs > 0 ? ' is-good' : ''))}
  </div>`;

  const days = wpWeekdays(rows, wpSide, today, oldest);
  const logged = days.reduce((s, w) => s + w.n, 0);
  const side = {all: '', foh: ' · Front', boh: ' · Kitchen'}[wpSide] || '';
  let week = '';
  if(logged){
    const showLimit = wpSide === 'all' && limit > 0;
    const top = Math.max(1, ...days.map(w => w.avg), showLimit ? limit * 1.1 : 0);
    const seen = days.filter(w => w.n);
    const hi = seen.reduce((a, b) => b.avg > a.avg ? b : a), lo = seen.reduce((a, b) => b.avg < a.avg ? b : a);
    const title = 'An average day';
    week = `<div class="wp-trend wp-week">
      <div class="wp-k">${title}${wpEs(title)}${side}${showLimit ? `<span class="wp-k-limit">- - Daily limit ${wpMoney0(limit)}</span>` : ''}</div>
      <div class="wp-bars${showLimit ? ' has-limit' : ''}" style="--n:6;--y:${showLimit ? (limit / top * 100).toFixed(1) : 0}%">
        ${days.map(w => {
          const over = showLimit && w.avg > limit;
          const h = w.avg > 0 ? Math.max(3, w.avg / top * 100) : 0;
          const tip = `${WP_DAY_LONG[w.dow]}: ${wpMoney(w.avg)} on an average day, ${w.n} logged`;
          return `<div class="wp-bar${w === hi && seen.length > 1 ? ' is-hi' : ''}${over ? ' is-over' : ''}" role="img" aria-label="${tip}" title="${tip}">
            <span class="wp-bar-v">${w.n ? wpMoney0(w.avg) : ''}</span>
            <span class="wp-bar-col"><i style="height:${h.toFixed(1)}%"></i></span>
            <span class="wp-bar-l">${WP_DAY[w.dow]}</span>
          </div>`;
        }).join('')}
      </div>
      <p class="wp-week-say">${seen.length > 1 && hi.avg > lo.avg
        ? `<b>${WP_DAY_LONG[hi.dow]}s</b> run highest, ${wpMoney(hi.avg)} on an average day; ${WP_DAY_LONG[lo.dow]}s lowest, ${wpMoney(lo.avg)}.`
        : `${wpMoney(hi.avg)} on an average ${WP_DAY_LONG[hi.dow]}.`} From ${logged} logged ${logged === 1 ? 'day' : 'days'} in the last ${WASTE_DAYS_KEPT_CLIENT}, today left out.</p>
    </div>`;
  }
  return `<section class="wp-card wp-patterns standup-card" aria-label="Streaks and patterns">
    <div class="wp-head"><h3>Streaks and patterns${wpEs('Streaks and patterns')}</h3></div>
    ${streaks}
    ${week}
  </section>`;
}

function renderWastePatterns(rows, oldest){
  const root = document.getElementById('wastePatternsRoot');
  if(!root) return;
  root.innerHTML = wpPatternsHtml(rows, oldest);
}

(function(){
  const root = document.getElementById('wastePeriodRoot');
  if(!root) return;
  const redraw = () => { wpRemember(); renderWastePeriod(); if(typeof renderWasteDashboard === 'function') renderWasteDashboard(); };
  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if(!b || b.disabled) return;
    if(b.dataset.wpMode){
      // Custom starts from what was showing (this month opens as this month so far), once.
      if(b.dataset.wpMode === 'custom' && wpMode !== 'custom' && !wpFrom){ const r = wpRange(wpMode, wpAnchor || today); wpFrom = r[0]; wpTo = r[1] > today ? today : r[1]; }
      wpMode = b.dataset.wpMode; wpAll = false; redraw(); return;
    }
    if(b.dataset.wpLast){ [wpFrom, wpTo] = wpLastDays(+b.dataset.wpLast, today, wpOldestShown()); wpAll = false; redraw(); return; }
    if(b.dataset.wpSide){ wpSide = b.dataset.wpSide; redraw(); return; }
    if(b.dataset.wpView){ wpView = b.dataset.wpView; wpAll = false; redraw(); return; }
    if(b.dataset.wpStep){ const n = wpShift(wpMode, wpAnchor || today, +b.dataset.wpStep); wpAnchor = n > today ? today : n; wpAll = false; redraw(); return; }
    if(b.dataset.wpOpen){ wpMode = b.dataset.wpOpen; wpAnchor = b.dataset.wpPick > today ? today : b.dataset.wpPick; wpAll = false; redraw(); return; }
    if(b.dataset.wpPick){ wpAnchor = b.dataset.wpPick > today ? today : b.dataset.wpPick; wpAll = false; redraw(); return; }
    if(b.hasAttribute('data-wp-now')){ wpAnchor = today; redraw(); return; }
    if(b.hasAttribute('data-wp-all')){ wpAll = !wpAll; renderWastePeriod(); }
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if(t.matches('[data-wp-from], [data-wp-to]')){
      if(!WP_ISO.test(t.value)) return;
      const cur = wpCurrentRange();
      const r = t.matches('[data-wp-from]') ? [t.value, cur[1]] : [cur[0], t.value];
      [wpFrom, wpTo] = wpCustomRange(r[0], r[1], wpOldestShown(), today);
      wpAll = false; redraw(); return;
    }
    if(!e.target.matches('[data-wp-date]') || !/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) return;
    wpAnchor = e.target.value > today ? today : e.target.value;
    wpAll = false; redraw();
  });
})();
