// ===== CALENDAR: THE PAGE (Tim, Dec 23 2026) =====
// "I want it to be really high quality and elite." He picked this look from
// four rounds of mock-ups (project files, uniform-look/calendar/): bold color
// tiles, every event by name on its day, and the color key as the switch for
// what shows. The events themselves, and changing them, are events.js.
//
//   A phone opens on what's on now, then each day of this week and the next
//   by name; the month is a tap away, Monday to Saturday (Sunday only when
//   something is on it).
//   A tablet or computer opens on the whole month with the day picked
//   beside it (under it on a narrow one).
//
// What shows is each person's own choice (Tim: "make a way for people to
// make persisting decisions on what shows up on their calendar"): a tap on a
// kind in the key turns it off or on. Team Members through Team Leads start
// with In-store and Drive-thru ("events that impact them in restaurant");
// directors and the Admin Team with everything. Heads-ups (No School, a
// holiday) always show. Only the changes from that start are kept: on the
// phone first, marked unsent, then /api/me/calendar (calendarPrefs/<Pass id>
// in Firebase, never a saved-state section), so they follow the person to any
// device. A device nobody signed in on keeps its own. Only this page goes by
// them: Set Ups, Home and Know the Numbers read the calendar as before.
// English only.

const CAL_KINDS = ['instore', 'drivethru', 'food', 'app', 'cow', 'social'];   // the key, in its order
const CAL_TEAM_KINDS = ['instore', 'drivethru'];
const CAL_LONG_DAYS = 14;            // a run longer than this is a line of its own, not a bar on every week
const CAL_PREFS_KEY = 'hubCalKinds'; // {person: {kinds: {food: false}, at, dirty}}
const CAL_EVERY = 10 * 60 * 1000;    // read the server's copy at most this often
const CAL_RETRY = [5000, 30000, 120000];
const CAL_ICON = d => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CAL_I = {
  prev: CAL_ICON('<path d="m15 6-6 6 6 6"/>'), next: CAL_ICON('<path d="m9 6 6 6-6 6"/>'),
  month: CAL_ICON('<rect x="4" y="5" width="16" height="15" rx="3"/><path d="M4 10h16M9 5V3M15 5V3"/>'),
  list: CAL_ICON('<path d="M4 7h16M4 12h16M4 17h10"/>'), more: CAL_ICON('<path d="m6 9 6 6 6-6"/>'),
};

let calPhoneMonth = false;   // the phone's month, in place of its days
let calKeyOpen = false;      // the phone's key with every kind in it
let calOpen = {};            // tiles opened: 'id|date'
let calSeen = {who: '', kinds: null};           // View as: that person's choices, in memory only
let calRead = {who: '', at: 0}, calTry = 0, calTimer = null;

// ----- What shows: each person's own -----
function calWho(){
  const v = typeof rnViewer === 'function' ? rnViewer() : {role: 'director', name: ''};
  return {role: v.role, name: v.name || ''};
}
function calLooking(){ return typeof vaActive === 'function' && vaActive(); }
// Talent's and Meetings' own kinds (calendar-tabs.js) are ids of their own in
// the same record, on until someone turns one off.
const calTabKind = kind => /^(talent|meet)_/.test(kind);
function calDefault(kind, role){
  return calTabKind(kind) || ['director', 'manager', 'admin'].includes(role) || CAL_TEAM_KINDS.includes(kind);
}
function calWhoKey(v){ return v.name ? v.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ') : '~' + (['director', 'manager', 'admin'].includes(v.role) ? 'manager' : 'device'); }
function calPrefsAll(){
  try{ const all = JSON.parse(localStorage.getItem(CAL_PREFS_KEY) || '{}'); return all && typeof all === 'object' ? all : {}; }catch(e){ return calPrefsAll.mem || {}; }
}
function calPrefsKeep(key, rec){
  const all = calPrefsAll();
  if(rec) all[key] = rec; else delete all[key];
  calPrefsAll.mem = all;
  try{ localStorage.setItem(CAL_PREFS_KEY, JSON.stringify(all)); }catch(e){ /* private mode: this visit only */ }
}
function calChoices(){
  const v = calWho();
  if(calLooking()) return (calSeen.who === calWhoKey(v) && calSeen.kinds) || {};
  const rec = calPrefsAll()[calWhoKey(v)];
  return (rec && rec.kinds) || {};
}
function calKindOn(kind){
  if(!CAL_KINDS.includes(kind) && !calTabKind(kind)) return true;       // heads-ups and meetings aren't in the key
  const c = calChoices();
  return typeof c[kind] === 'boolean' ? c[kind] : calDefault(kind, calWho().role);
}
function calSetKind(kind, on){
  const v = calWho(), kinds = Object.assign({}, calChoices());
  if(on === calDefault(kind, v.role)) delete kinds[kind]; else kinds[kind] = on;
  calPrefsKeep(calWhoKey(v), {kinds, at: Date.now(), dirty: !!v.name});
  calTry = 0;
  calSend();
}
function calApi(method, body){
  const url = method === 'GET' && typeof vaUrl === 'function' ? vaUrl('/api/me/calendar') : '/api/me/calendar';
  return fetch(url, {method, credentials: 'same-origin', cache: 'no-store',
    headers: body ? {'Content-Type': 'application/json'} : undefined, body: body ? JSON.stringify(body) : undefined})
    .then(r => (r.ok ? r.json() : Promise.reject(r)));
}
function calSend(){
  const v = calWho(), key = calWhoKey(v), rec = calPrefsAll()[key];
  if(!v.name || calLooking() || !rec || !rec.dirty || typeof fetch !== 'function') return;
  clearTimeout(calTimer);
  const sent = JSON.stringify(rec.kinds);
  calApi('POST', {kinds: rec.kinds}).then(got => {
    calTry = 0;
    const now = calPrefsAll()[key];
    if(!now) return;
    if(JSON.stringify(now.kinds) === sent) calPrefsKeep(key, {kinds: now.kinds, at: got.at}); else calSend();   // changed while it was out
  }).catch(() => {
    if(calTry < CAL_RETRY.length) calTimer = setTimeout(calSend, CAL_RETRY[calTry++]);   // then the next time the page opens
  });
}
// The page opened: send what's unsent, else take the server's copy now and then.
function calSync(){
  const v = calWho(), key = calWhoKey(v), looking = calLooking();
  if(!v.name || typeof fetch !== 'function') return;
  const mine = calPrefsAll()[key];
  if(!looking && mine && mine.dirty){ calSend(); return; }
  const who = (looking ? 'as ' : '') + key;
  if(calRead.who === who && Date.now() - calRead.at < CAL_EVERY) return;
  calRead = {who, at: Date.now()};
  calApi('GET').then(got => {
    if(calWhoKey(calWho()) !== key || calLooking() !== looking) return;
    const was = JSON.stringify(calChoices());
    if(looking) calSeen = {who: key, kinds: got.kinds || {}};
    else{
      const local = calPrefsAll()[key];
      if(local && local.dirty) return;
      calPrefsKeep(key, got.at ? {kinds: got.kinds || {}, at: got.at} : null);
    }
    if(JSON.stringify(calChoices()) !== was) evRerender();
  }).catch(() => { calRead.at = 0; });
}

// Someone signed in or out while the page is up (sign-in.js).
function calSyncPerson(){
  const view = document.getElementById('calendarView');
  if(view && view.classList.contains('active')) renderCalendarView();
}

// ----- The events on a day, as this person sees them -----
function calIsLong(ev){ return evSpanDays(ev) > CAL_LONG_DAYS; }
function calOn(iso){ return eventsOn(iso).filter(ev => calKindOn(ev.kind) && !calIsLong(ev)); }
function calHiddenOn(iso){ return eventsOn(iso).filter(ev => !calKindOn(ev.kind) && !calIsLong(ev)); }
function calLongIn(ym){
  const first = ym + '-01', last = evMonthEnd(ym);
  return eventsList().filter(ev => !EVENT_MONTH_KINDS.includes(ev.kind) && calIsLong(ev) && calKindOn(ev.kind) && ev.date <= last && ev.end >= first);
}
// The month's own items of a kind (goals, Pre-Checklist): any that touch it.
function eventsForMonth(ym, kind){
  const first = ym + '-01', last = evMonthEnd(ym);
  return eventsList().filter(ev => ev.kind === kind && ev.date <= last && (ev.end || ev.date) >= first);
}
// The weeks on the page: the Sunday on or before the 1st through the
// Saturday on or after the last day.
function evMonthWeeks(ym){
  let iso = evAddDays(ym + '-01', -evWeekday(ym + '-01'));
  const last = evMonthEnd(ym), weeks = [];
  while(iso <= last){
    const week = [];
    for(let i = 0; i < 7; i++){ week.push(iso); iso = evAddDays(iso, 1); }
    weeks.push(week);
  }
  return weeks;
}
// One week laid out. An event running several days in a row becomes a bar
// across them (the shorter ones on top); the rest sit in their day.
function evWeekLayout(week, on = calOn){
  const multi = new Map();
  week.forEach((iso, c) => on(iso).forEach(ev => {
    if(!ev.end || ev.end === ev.date) return;
    if(!multi.has(ev.id)) multi.set(ev.id, {ev, cols: []});
    multi.get(ev.id).cols.push(c);
  }));
  const bars = [...multi.values()]
    .filter(m => m.cols.length > 1 && m.cols[m.cols.length - 1] - m.cols[0] === m.cols.length - 1)
    .sort((x, y) => x.cols.length - y.cols.length || x.ev.date.localeCompare(y.ev.date))
    .map(m => ({ev: m.ev, a: m.cols[0], b: m.cols[m.cols.length - 1]}));
  const lanes = [];
  bars.forEach(bar => {
    let lane = lanes.findIndex(l => l.every(o => o.b < bar.a || o.a > bar.b));
    if(lane < 0){ lanes.push([]); lane = lanes.length - 1; }
    lanes[lane].push(bar);
    bar.lane = lane;
  });
  const inBars = new Set(bars.map(b => b.ev.id));
  return {bars, lanes: lanes.length, days: week.map(iso => on(iso).filter(ev => !inBars.has(ev.id)))};
}

// ----- Words -----
function calDay_(iso, opts){ return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', opts); }
function calAway(iso){
  const n = Math.round((new Date(iso + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 1 && n < 14 ? `In ${n} days` : '';
}
function calNowMins(){ const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
function calSpan(mins){ const h = Math.floor(mins / 60), m = mins % 60; return [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ') || '1 min'; }
function calPieces(ev){ return String(ev.detail || '').split(' · ').map(s => s.trim()).filter(Boolean); }
// The line under a name: when, how long it runs, then the detail.
function calLine(ev){
  const run = ev.end && ev.end !== ev.date ? `Through ${calDay_(ev.end, {weekday: 'long', month: 'short', day: 'numeric'})}` : '';
  return [evTimeText(ev), run, ...calPieces(ev)].filter(Boolean).join(' · ');
}

// ----- Pieces -----
function calMoreHtml(ev){
  const li = list => `<ul>${list.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`;
  return `${Array.isArray(ev.notes) && ev.notes.length ? li(ev.notes) : ''}${Array.isArray(ev.details) && ev.details.length ? `<details class="cal-dayp-more"><summary>More from the events page</summary>${li(ev.details)}</details>` : ''}`;
}
// One event as a tile; a tap opens its notes under it.
function calTileHtml(ev, iso, soft){
  const later = ev.end && iso > ev.date && iso !== today;      // a run's other days say only that it's still on
  const more = later ? '' : calMoreHtml(ev), key = `${ev.id}|${iso}`, open = !!calOpen[key];
  const line = later ? (iso === ev.end ? 'Last day' : `Through ${calDay_(ev.end, {weekday: 'long'})}`) : calLine(ev);
  const words = `<span class="cal-ti-w"><b>${escapeHtml(ev.title)}</b>${line ? `<span>${escapeHtml(line)}</span>` : ''}</span>`;
  return `<div class="cal-ti ${soft ? 'is-soft' : ''} ${open ? 'is-open' : ''}" style="--c:${evKind(ev).color}">
      ${more ? `<button type="button" data-cal-tile="${escapeHtml(key)}" aria-expanded="${open}">${words}${CAL_I.more}</button>` : `<div class="cal-ti-b">${words}</div>`}
      ${more && open ? `<div class="cal-ti-more">${more}</div>` : ''}
    </div>`;
}
// The key is the switch. `full` has every kind; the phone's folded one has
// what's on and "N more".
function calKeyHtml(full){
  const list = CAL_KINDS.map(k => ({k, on: calKindOn(k), t: EVENT_KINDS[k].short || EVENT_KINDS[k].label, c: EVENT_KINDS[k].color}));
  const off = list.filter(x => !x.on).length;
  const btn = x => `<button type="button" class="${x.on ? '' : 'is-off'}" style="--c:${x.c}" data-cal-kind="${x.k}" aria-pressed="${x.on}" aria-label="${escapeHtml(x.t)}: ${x.on ? 'showing' : 'off'}"><i aria-hidden="true"></i>${escapeHtml(x.t)}</button>`;
  if(full) return `<div class="cal-key" role="group" aria-label="Show on my calendar">${list.map(btn).join('')}</div>`;
  return `<div class="cal-key is-line" role="group" aria-label="Show on my calendar">${(calKeyOpen ? list : list.filter(x => x.on)).map(btn).join('')}${
    calKeyOpen ? '<button type="button" class="cal-key-more" data-cal-key>Done</button>' : off ? `<button type="button" class="cal-key-more" data-cal-key>${off === list.length ? 'Choose what shows' : `${off} more`}</button>` : ''}</div>`;
}
function calLongHtml(ym, tiles){
  const long = calLongIn(ym);
  if(!long.length) return '';
  const when = ev => ev.date <= ym + '-06' && ev.end >= evAddDays(evMonthEnd(ym), -2) ? 'All month' : ev.end <= evMonthEnd(ym) ? `Through ${calDay_(ev.end, {month: 'short', day: 'numeric'})}` : `From ${calDay_(ev.date, {month: 'short', day: 'numeric'})}`;
  if(tiles) return `<h3 class="cal-sec">Running now</h3>${long.map(ev => `<div class="cal-run" style="--c:${evKind(ev).color}"><b>${when(ev)}</b><span>${escapeHtml(ev.title)}</span></div>`).join('')}`;
  return `<div class="cal-runs">${long.map(ev => `<div class="cal-run" style="--c:${evKind(ev).color}"><b>${when(ev)}</b><span>${escapeHtml(ev.title)}</span></div>`).join('')}</div>`;
}

// ----- The phone's first screen: now, then the days -----
// The one that matters today: on now, else the next one today, else what
// runs all day.
function calHeroOf(){
  const now = calNowMins(), list = calOn(today).filter(ev => ev.kind !== 'note');
  const timed = list.filter(ev => evMinutes(ev.from) !== null && evMinutes(ev.to) !== null);
  const on = timed.find(ev => evMinutes(ev.from) <= now && now < evMinutes(ev.to));
  if(on) return {ev: on, label: 'On now', live: true, foot: `Ends in ${calSpan(evMinutes(on.to) - now)}`};
  const next = timed.find(ev => evMinutes(ev.from) > now);
  if(next) return {ev: next, label: 'Later today', foot: `Starts in ${calSpan(evMinutes(next.from) - now)}`};
  const all = list.find(ev => evMinutes(ev.from) === null);
  return all ? {ev: all, label: 'Today', foot: 'All day'} : null;
}
function calHeroHtml(h){
  if(!h) return '';
  const ev = h.ev, more = calMoreHtml(ev), key = `${ev.id}|hero`, open = !!calOpen[key];
  const last = ev.end && ev.end !== ev.date ? `Through ${calDay_(ev.end, {weekday: 'long', month: 'short', day: 'numeric'})}` : '';
  const words = `<span class="cal-hero-k"><span class="${h.live ? 'is-live' : ''}">${h.label}</span><span>${calDay_(today, {weekday: 'long', month: 'short', day: 'numeric'})}</span></span>
      <b>${escapeHtml(ev.title)}</b>
      ${calPieces(ev).length ? `<span class="cal-hero-d">${escapeHtml(calPieces(ev).join(' · '))}</span>` : ''}
      <span class="cal-hero-f"><span>${escapeHtml(evTimeText(ev) || last)}</span><span>${escapeHtml(h.foot)}</span></span>`;
  return `<section class="cal-hero ${open ? 'is-open' : ''}">${more ? `<button type="button" data-cal-tile="${escapeHtml(key)}" aria-expanded="${open}">${words}</button>` : `<div class="cal-ti-b">${words}</div>`}${more && open ? `<div class="cal-ti-more">${more}</div>` : ''}</section>`;
}
function calRowHtml(iso, list, soft){
  return `<div class="cal-row ${list.length ? '' : 'is-none'}"><div class="cal-row-d"><span>${iso === today ? 'Today' : calDay_(iso, {weekday: 'short'})}</span><b>${+iso.slice(8)}</b></div>
      <div class="cal-row-e">${list.length ? list.map(ev => calTileHtml(ev, iso, soft || ev.kind === 'note' || (iso !== ev.date && iso !== today))).join('') : '<p>Nothing on your calendar</p>'}</div></div>`;
}
function calListHtml(){
  const current = calMonth === evMonthOf(today), hero = current ? calHeroOf() : null;
  const sun = evAddDays(today, -evWeekday(today)), monthEnd = evMonthEnd(calMonth);
  const from = current ? today : calMonth + '-01';
  const to = current && evAddDays(sun, 13) > monthEnd ? evAddDays(sun, 13) : monthEnd;
  const weeks = [];
  for(let iso = from; iso <= to; iso = evAddDays(iso, 1)){
    const w = evAddDays(iso, -evWeekday(iso)), n = Math.round((new Date(w + 'T12:00:00') - new Date(sun + 'T12:00:00')) / 604800000);
    const near = current && n === 0;                // this week: every open day, even an empty one
    const list = calOn(iso).filter(ev => !(hero && iso === today && ev.id === hero.ev.id));
    if(!list.length && (!near || evWeekday(iso) === 0 || iso === today)) continue;
    let g = weeks[weeks.length - 1];
    if(!g || g.w !== w){ g = {w, title: current && n === 0 ? 'This week' : current && n === 1 ? 'Next week' : `Week of ${calDay_(w < from && !current ? from : evAddDays(w, 1), {month: 'long', day: 'numeric'})}`, rows: []}; weeks.push(g); }
    g.rows.push(calRowHtml(iso, list, current && n > 0));
  }
  return `${calHeroHtml(hero)}
    ${weeks.map(g => `<h3 class="cal-sec">${g.title}</h3>${g.rows.join('')}`).join('') || `<p class="cal-none">Nothing on your calendar in ${calDay_(calMonth + '-01', {month: 'long'})}.</p>`}
    ${calLongHtml(calMonth, true)}`;
}

// ----- The month -----
// The other tabs (calendar-tabs.js) give an event its own color and small line.
const calColor = ev => ev.color || evKind(ev).color;
function evCellHtml(ev, sel){
  const d = calPieces(ev)[0] || '', small = ev.small != null ? ev.small : d && d.length <= 24 ? d : evTimeText(ev);
  return `<div class="cal-ev ${sel ? 'is-solid' : ''}" style="--c:${calColor(ev)}">${escapeHtml(ev.tile || ev.title)}${small ? `<span>${escapeHtml(small)}</span>` : ''}</div>`;
}
function evWeekHtml(week, on = calOn, sel = calDay, month = calMonth){
  const L = evWeekLayout(week, on);
  const rows = `auto${L.lanes ? ` repeat(${L.lanes},auto)` : ''} minmax(var(--cal-room),1fr)`;
  const cells = week.map((iso, c) => {
    const titles = on(iso).map(ev => ev.title);
    const label = calDay_(iso, {weekday: 'long', month: 'long', day: 'numeric'}) + (titles.length ? ': ' + titles.join(', ') : '');
    return `<button type="button" class="cal-cell ${iso === sel ? 'is-sel' : ''}" style="grid-column:${c + 1};grid-row:1 / -1" data-cal-day="${iso}" aria-label="${escapeHtml(label)}" aria-pressed="${iso === sel}"></button>`;
  }).join('');
  const nums = week.map((iso, c) => `<span class="cal-num ${evMonthOf(iso) !== month ? 'is-out' : ''} ${iso === today ? 'is-today' : iso === sel ? 'is-sel' : ''}" style="grid-column:${c + 1};grid-row:1"><i>${+iso.slice(8)}</i></span>`).join('');
  const bars = L.bars.map(bar => `<div class="cal-ev cal-bar is-solid" style="--c:${calColor(bar.ev)};grid-column:${bar.a + 1} / ${bar.b + 2};grid-row:${bar.lane + 2}">${escapeHtml(bar.ev.title)}</div>`).join('');
  const days = week.map((iso, c) => L.days[c].length ? `<div class="cal-day" style="grid-column:${c + 1};grid-row:${L.lanes + 2}">${L.days[c].map(ev => evCellHtml(ev, iso === sel)).join('')}</div>` : '').join('');
  return `<div class="cal-week" style="grid-template-rows:${rows}">${cells}${nums}${bars}${days}</div>`;
}
function evDayPanelHtml(){
  const list = calOn(calDay), hidden = calHiddenOn(calDay), away = calAway(calDay);
  const head = calDay_(calDay, {weekday: 'long', month: 'long', day: 'numeric'});
  const tile = (ev, i) => { const line = calLine(ev), more = calMoreHtml(ev); return `<article class="cal-ti is-open ${i ? '' : 'is-first'}" style="--c:${evKind(ev).color}">
        ${i ? '' : `<span class="cal-big" aria-hidden="true">${+calDay.slice(8)}</span>`}
        <div class="cal-ti-b"><span class="cal-ti-w"><b>${escapeHtml(ev.title)}</b>${line ? `<span>${escapeHtml(line)}</span>` : ''}</span></div>
        ${more ? `<div class="cal-ti-more">${more}</div>` : ''}
      </article>`; };
  return `<section class="cal-dayp" id="calDayPanel">
      <div class="cal-dayp-head"><h3>${escapeHtml(head)}</h3>${away ? `<span>${away}</span>` : ''}</div>
      ${list.map(tile).join('') || `<p class="cal-none">${evWeekday(calDay) === 0 ? 'Closed Sunday. ' : ''}Nothing on your calendar this day.${hidden.length ? ` ${[...new Set(hidden.map(ev => EVENT_KINDS[ev.kind].short || EVENT_KINDS[ev.kind].label))].join(' and ')} is turned off.` : ''}</p>`}
    </section>`;
}
function calSideHtml(){
  const goals = eventsForMonth(calMonth, 'goal').flatMap(calPieces);
  const check = eventsForMonth(calMonth, 'checklist').flatMap(c => c.notes || []);
  const ul = list => `<ul class="cal-list">${list.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>`;
  return `${goals.length ? `<h3 class="cal-side-h">This month’s goals</h3>${ul(goals)}` : ''}
    ${check.length ? `<h3 class="cal-side-h">Before the month starts</h3>${ul(check)}` : ''}
    <div class="cal-side-key"><h3 class="cal-side-h">Show on my calendar</h3>${calKeyHtml(true)}</div>
    ${evCalendarShown() ? '<p class="cal-how">To add or change events: Manage → Calendar.</p>' : ''}`;
}

function renderCalendarView(){
  const root = document.getElementById('calendarRoot');
  if(!root) return;
  if(!calMonth) calMonth = evMonthOf(today);
  const current = calMonth === evMonthOf(today);
  if(!calDay || evMonthOf(calDay) !== calMonth){
    let d = current ? today : calMonth + '-01';
    if(!current) while(!calOn(d).length && d < evMonthEnd(calMonth)) d = evAddDays(d, 1);   // another month: its first day with something on
    calDay = calOn(d).length || current ? d : calMonth + '-01';
  }
  const weeks = evMonthWeeks(calMonth), noSun = !weeks.some(w => calOn(w[0]).length);
  const focus = document.activeElement && root.contains(document.activeElement) ? ['calKind', 'calTile', 'calDay', 'calMonth'].map(k => [k, document.activeElement.dataset[k]]).find(x => x[1]) : null;
  root.innerHTML = `
    <div class="cal-page ${calPhoneMonth ? 'is-month' : 'is-list'} ${noSun ? 'is-nosun' : ''}" id="calPage">
      <div class="cal-head">
        <h2 class="cal-title">${calDay_(calMonth + '-01', {month: 'long'})} <small>${calMonth.slice(0, 4)}</small></h2>
        <div class="cal-nav">
          ${current ? '' : '<button type="button" class="cal-today" data-cal-today="1">Today</button>'}
          <button type="button" class="cal-step" data-cal-month="-1" aria-label="Previous month">${CAL_I.prev}</button>
          <button type="button" class="cal-step" data-cal-month="1" aria-label="Next month">${CAL_I.next}</button>
          <button type="button" class="cal-flip" data-cal-flip aria-label="${calPhoneMonth ? 'Show the days' : 'Show the month'}">${calPhoneMonth ? CAL_I.list : CAL_I.month}</button>
        </div>
      </div>
      ${calKeyHtml(false)}
      <div class="cal-days">${calListHtml()}</div>
      <div class="cal-body">
        <div class="cal-main">
          ${calLongHtml(calMonth)}
          <div class="cal-grid">
            <div class="cal-wdays" aria-hidden="true">${EV_WEEKDAYS.map(d => `<span>${d}</span>`).join('')}</div>
            ${weeks.map(w => evWeekHtml(w)).join('')}
          </div>
        </div>
        <div class="cal-pick">${evDayPanelHtml()}</div>
        <aside class="cal-side">${calSideHtml()}</aside>
      </div>
    </div>`;
  if(focus){
    const attr = 'data-' + focus[0].replace(/[A-Z]/g, c => '-' + c.toLowerCase());
    const el = [...root.querySelectorAll(`[${attr}]`)].find(x => x.dataset[focus[0]] === focus[1] && x.offsetParent);
    if(el) el.focus({preventScroll: true});
  }
  calSync();
}

// On a phone the day's panel sits under the grid: bring it up.
function evShowDayPanel(){
  const p = document.getElementById('calDayPanel');
  if(p && p.getBoundingClientRect().top > window.innerHeight - 160) p.scrollIntoView({behavior: 'smooth', block: 'center'});
}

document.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target : null;
  if(!t || !t.closest('#calendarRoot')) return;
  const kind = t.closest('[data-cal-kind]');
  if(kind){
    if(calLooking()){ if(typeof showToast === 'function') showToast('View as: a look only. Nothing changes.'); return; }
    const k = kind.dataset.calKind;
    calSetKind(k, !calKindOn(k));
    calKeyOpen = true;                    // it stays in sight, hollow, so it can go straight back on
    renderCalendarView();
    return;
  }
  if(t.closest('[data-cal-key]')){ calKeyOpen = !calKeyOpen; renderCalendarView(); return; }
  const tile = t.closest('[data-cal-tile]');
  if(tile){ const k = tile.dataset.calTile; calOpen[k] = !calOpen[k]; renderCalendarView(); return; }
  if(t.closest('[data-cal-flip]')){
    calPhoneMonth = !calPhoneMonth;
    if(!calPhoneMonth){ calMonth = evMonthOf(today); calDay = today; }   // the days start from today again
    renderCalendarView();
    window.scrollTo({top: 0});
    return;
  }
  const step = t.closest('[data-cal-month]');
  if(step){
    const d = new Date(calMonth + '-01T00:00:00');
    d.setMonth(d.getMonth() + +step.dataset.calMonth);
    calMonth = toLocalISODate(d).slice(0, 7);
    calDay = null;
    renderCalendarView();
    return;
  }
  if(t.closest('[data-cal-today]')){ calMonth = evMonthOf(today); calDay = today; renderCalendarView(); return; }
  const day = t.closest('[data-cal-day]');
  if(day){
    calDay = day.dataset.calDay;
    calMonth = evMonthOf(calDay);
    renderCalendarView();
    evShowDayPanel();
  }
});

// "On now" moves with the clock while the page is up.
if(typeof setInterval === 'function') setInterval(() => {
  const el = document.hidden ? null : document.querySelector('#calendarView.active .cal-hero');
  if(!el || (typeof stateMoving === 'function' && stateMoving())) return;
  const h = calHeroOf(), foot = el.querySelector('.cal-hero-f span:last-child'), k = el.querySelector('.cal-hero-k span');
  if(!h || !foot || !k || k.textContent !== h.label) renderCalendarView(); else foot.textContent = h.foot;
}, 60000);
