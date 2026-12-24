// ===== SCHEDULE BUILDER (Tim, Dec 3 2026) =====
// "creating a hotschedules substitute for creating schedules, allowing for
// releasing and picking up shifts." Phase 1 of the plan he was shown: the
// schedule lives in the hub. Casey builds the week as a spreadsheet and used
// to type every shift into HotSchedules ("the manual inputs required for
// switching over the actual shifts from the claude spreadsheet. thats pretty
// much it"). Here the spreadsheet is brought in, checked and published.
//
// Its own page (/schedule/build, Hub → People, and a button on Schedule),
// for directors, the manager PIN and the Admin Team. The server has the
// rules (schedule_api.py) and sends the week worked out: its shifts, what
// the rules flag, the totals. This page draws it and sends what someone does.
//
//   The week: a row a person, a column a day, Team Leads first; a shift
//   wears what the rules say about it (red must be fixed, amber is worth a
//   look). The rules check sits beside it; a tap goes to the shift.
//   A day: people on by the hour, then the day's shifts, earliest first.
//   A shift: times typed however (shift-time.js), the side, Team Leader, In
//   training. One shift can be added to several days at once.
//   Bring in a schedule: a spreadsheet, a CSV, a paste, or what Set Ups
//   already holds for the week (schedule-import.js reads it); the hub shows
//   what it read, the names to match and what it couldn't read, and nothing
//   is kept until "Bring in".
//   Rules: the list Tim can see and change ("keep a list record of rules
//   that i can see and change"), with every change kept.
//   Publish: the draft becomes what the team sees. The published week goes
//   into the rosters Set Ups reads through the HotSchedules import's own
//   path (weekly-roster-import.js wriApplyDay), today and later only, so a
//   hand-added person, someone taken off a day and someone who has left are
//   kept the same way. A week that was only drafted touches nothing.
//   All (Tim, Dec 4 2026): a tab with everyone's shifts on one grid, each
//   person once, under the side most of their hours are on.
//   Drag and drop (Tim, Dec 4 2026): on the week's grid a shift is dragged to
//   another day or another person; the last move can be undone.
//   A published week asks first (Tim, Dec 4 2026: "clear confirmation when
//   beginning an edit and then publishing a new version"): nothing in it
//   changes until the builder says yes, every change is listed before the
//   new version goes out, and the changes can be dropped.
//
// English only: the builder is the leadership team's.

const SD_WIDE = window.matchMedia ? window.matchMedia('(min-width: 1100px)') : {matches: false};
const SD_ROOM = window.matchMedia ? window.matchMedia('(min-width: 940px)') : {matches: false};   // room for the week's six columns: a tablet on its side, a computer
const SD_WEEKS_BACK = 9, SD_WEEKS_AHEAD = 16;        // schedule_api.py WEEKS_BACK / WEEKS_AHEAD
const SD_SIDES = [['foh', 'Front'], ['boh', 'Kitchen'], ['truck', 'Truck'], ['office', 'Office']];
const SD_SIDE_LABEL = {foh: 'Front', boh: 'Kitchen', truck: 'Truck', office: 'Office'};
const SD_TABS = [['all', 'All'], ['foh', 'Front'], ['boh', 'Kitchen'], ['other', 'Truck & office']];   // All: everyone on one grid (Tim, Dec 4 2026)
const SD_SIDE_KEY = 'cfaBudaBuilderSide';            // the tab last open, kept on the device
const SD_ROLE = {member: 'Team Member', trainer: 'Trainer', lead: 'Team Lead', admin: 'Admin Team', director: 'Director'};
const SD_LEVEL = {fix: 'Must fix', look: 'Worth a look', note: 'Good to know'};
const SD_FIRST_HOUR = 5, SD_LAST_HOUR = 24;          // the hours the coverage bars show
const SD_WEEK_KEY = 'cfaBudaBuilderWeek';
const SD_DRAG_HOLD = 350, SD_DRAG_SLOP = 6;          // a finger picks a shift up after a hold (ms); a mouse once it has moved (px)

let sdWeek = '';            // the Monday of the week open
let sdData = null, sdLoading = false, sdError = '', sdDenied = false, sdBusy = '';
let sdSide = 'foh';         // all / foh / boh / other
try{ const kept = localStorage.getItem(SD_SIDE_KEY); if(SD_TABS.some(t => t[0] === kept)) sdSide = kept; }catch(e){ /* opens on Front */ }
let sdMode = '';            // week / day ('' until the screen's width picks one)
let sdDay = '';             // the day open in the day view
let sdScreen = 'week';      // week / rules / bring / requests (the team's requests: schedule-requests.js) / numbers (schedule-numbers.js)
let sdSheet = null;         // the sheet up: {type, ...}
let sdRules = null;         // /api/schedule/rules
let sdBring = null;         // bringing a schedule in: {step, read, file, names, sides, replace}
let sdIdx = {flagOf: {}, people: new Map(), weekTone: {}};
let sdStepChecked = '';     // the week whose taken-off records are in (roster-off.js)
let sdEditing = '';         // the published week being edited: nothing in a published week changes until the builder says so
let sdMoved = null;         // the last shift dragged, for Undo: {week, id, was, to, text}
let sdDrag = null;          // a shift picked up on the week's grid
let sdDragJust = 0;         // when a drag last ended: the click that follows a drop is not a tap

function sdEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
const sdKey = name => String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
const sdSlug = name => sdKey(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);   // schedule_api.py's key for a remembered name
const sdPlural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
const sdNum = n => Number(n).toLocaleString('en-US', {maximumFractionDigits: 1});
const sdHrs = min => sdNum(Math.round(min / 6) / 10);
function sdClock(min){ const h = Math.floor(min / 60) % 24, m = min % 60; return `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`; }
const sdSpan = s => `${sdClock(s.start)}–${sdClock(s.end)}`;
function sdInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
function sdDate(iso){ return new Date(String(iso) + 'T12:00:00'); }
function sdIso(d){ return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function sdAddDays(iso, n){ const d = sdDate(iso); d.setDate(d.getDate() + n); return sdIso(d); }
function sdMondayOf(iso){ const d = sdDate(iso); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return sdIso(d); }
function sdToday(){ return (sdData && sdData.today) || (typeof today !== 'undefined' ? today : sdIso(new Date())); }
function sdShort(iso){ return sdDate(iso).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}); }
function sdLong(iso){ return sdDate(iso).toLocaleDateString('en-US', {weekday: 'long', month: 'short', day: 'numeric'}); }
function sdWeekday(iso){ return sdDate(iso).toLocaleDateString('en-US', {weekday: 'long'}); }
function sdWeekRange(monday){
  const a = sdDate(monday), b = sdDate(sdAddDays(monday, 5));
  const m = d => d.toLocaleDateString('en-US', {month: 'short'});
  return a.getMonth() === b.getMonth() ? `${m(a)} ${a.getDate()} – ${b.getDate()}` : `${m(a)} ${a.getDate()} – ${m(b)} ${b.getDate()}`;
}
function sdWeekOff(monday){ return Math.round((sdDate(monday) - sdDate(sdMondayOf(sdToday()))) / (7 * 864e5)); }
function sdWeekPast(){ return !!sdData && sdAddDays(sdData.week, 5) < sdToday(); }
function sdWeekName(monday){
  const off = sdWeekOff(monday);
  return off === 0 ? 'This week' : off === 1 ? 'Next week' : off === -1 ? 'Last week' : off > 0 ? `In ${off} weeks` : `${-off} weeks ago`;
}
function sdWhen(ms){
  if(!ms) return '';
  const d = new Date(ms);
  const time = d.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}).replace(' AM', 'a').replace(' PM', 'p');
  return `${sdIso(d) === sdToday() ? 'today' : d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'})}, ${time}`;
}

const SD_ICON = {
  back: '<path d="M15 6l-6 6 6 6"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  up: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  rules: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6h.01M4 12h.01M4 18h.01"/>',
  send: '<path d="M4 12h14M13 6l6 6-6 6"/>',
  inbox: '<path d="M4 13l2.5-8h11L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 13h5a3 3 0 0 0 6 0h5"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  alert: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  tools: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  ring: '<circle cx="12" cy="12" r="9"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>'
};
function sdSvg(k, s){ return `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SD_ICON[k]}</svg>`; }

// ----- who sees it: the people who see hire dates and birthdays (headcount.js) -----
function sdShown(){ return typeof hcAllowed === 'function' && hcAllowed(); }

// The way in from the team's Schedule page (team-schedule.js), for those who build it.
function sdScheduleRow(){
  if(!sdShown()) return '';
  return `<button type="button" class="sd-way" data-sd-open><span class="sd-way-i">${sdSvg('rules', 18)}</span><span><b>Schedule Builder</b><small>Build a week, check it against the rules and publish it</small></span>${sdSvg('chev', 18)}</button>`;
}

// ----- the server -----
async function sdApi(path, body){
  const res = await fetch(`${API_BASE}/api/schedule/${path}`, body
    ? {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}
    : {credentials: 'same-origin', cache: 'no-store'});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){
    const err = new Error(data.error || (res.status >= 500 ? 'Couldn’t reach the server. Nothing was changed; try again.' : `HTTP ${res.status}`));
    err.status = res.status;
    throw err;
  }
  return data;
}

// What the page works out once from the week the server sent.
function sdTake(data){
  sdData = data;
  sdWeek = data.week;
  const rank = {fix: 0, look: 1, note: 2};
  const flagOf = {}, weekTone = {};
  (data.flags || []).forEach(f => {
    (f.shifts || []).forEach(id => { if(!flagOf[id] || rank[f.level] < rank[flagOf[id].level]) flagOf[id] = f; });
    if(f.name && !f.date){ const k = sdKey(f.name); if(!weekTone[k] || rank[f.level] < rank[weekTone[k]]) weekTone[k] = f.level; }
  });
  const people = new Map();
  (data.shifts || []).forEach(s => {
    const k = sdKey(s.name);
    if(!people.has(k)) people.set(k, {key: k, name: s.name, role: (data.roles || {})[k] || '', shifts: []});
    people.get(k).shifts.push(s);
  });
  people.forEach(p => { p.minutes = sdMinutes(p.shifts); p.home = sdHomeTab(p.shifts); });
  sdIdx = {flagOf, people, weekTone};
  if(sdMoved){            // Undo is for the last move only, while the shift is still where it was dropped
    const now = (data.shifts || []).find(x => x.id === sdMoved.id);
    if(data.week !== sdMoved.week || !now || now.date !== sdMoved.to.date || sdKey(now.name) !== sdKey(sdMoved.to.name)) sdMoved = null;
  }
  if(!sdDay || !data.days.some(d => d.iso === sdDay)) sdDay = (data.days.find(d => d.iso >= data.today) || data.days[0]).iso;
  try{ sessionStorage.setItem(SD_WEEK_KEY, sdWeek); }catch(e){ /* this visit only */ }
}
const sdTabOf = side => side === 'truck' || side === 'office' ? 'other' : side;
// Where someone is listed on All: the tab most of their hours are on.
function sdHomeTab(shifts){
  const by = {foh: 0, boh: 0, other: 0};
  shifts.forEach(x => { by[sdTabOf(x.side)] += x.end - x.start; });
  return ['foh', 'boh', 'other'].reduce((best, k) => by[k] > by[best] ? k : best, 'foh');
}
// Minutes scheduled, a stretch two shifts share counted once (schedule_api.py minutes_of).
function sdMinutes(shifts){
  const by = {};
  shifts.forEach(s => { (by[s.date] = by[s.date] || []).push([s.start, s.end]); });
  let sum = 0;
  Object.values(by).forEach(spans => {
    let at = -1;
    spans.sort((a, b) => a[0] - b[0]).forEach(([a, b]) => { if(b > at){ sum += b - Math.max(a, at); at = b; } });
  });
  return sum;
}

async function sdLoad(force){
  if(sdLoading) return;
  if(!sdWeek){
    let kept = '';
    try{ kept = sessionStorage.getItem(SD_WEEK_KEY) || ''; }catch(e){}
    // The schedule being built is next week's, so that's the week that opens.
    sdWeek = /^\d{4}-\d{2}-\d{2}$/.test(kept) && Math.abs(sdWeekOff(kept)) <= SD_WEEKS_BACK ? kept : sdAddDays(sdMondayOf(sdToday()), 7);
  }
  sdLoading = true;
  if(!sdData || sdData.week !== sdWeek) sdRender();
  try{
    sdTake(await sdApi(`week?week=${sdWeek}${force ? '&fresh=1' : ''}`));
    sdError = '';
    sdDenied = false;
  }catch(err){
    sdDenied = err.status === 401 || err.status === 403;
    sdError = err.message || 'Couldn’t load the schedule.';
  }finally{
    sdLoading = false;
    sdRender();
  }
  sdCheckStep();
  if(sdData && typeof snAfterLoad === 'function') snAfterLoad();      // the week's sales (schedule-numbers.js)
}
// Whoever a leader took off a day stays off it (roster-off.js): those
// records have to be in before the page can say whether Set Ups is in step.
function sdCheckStep(){
  const days = sdRosterDays();
  if(!days.length || sdStepChecked === sdWeek || typeof roLoadRange !== 'function') return;
  sdStepChecked = sdWeek;
  Promise.resolve(roLoadRange(days[0], days[days.length - 1], 6000)).then(() => { if(sdOnPage() && sdScreen === 'week' && !sdTyping()) sdRender(); }).catch(() => {});
}

function sdOnPage(){ const v = document.getElementById('builderView'); return !!(v && v.classList.contains('active')); }
function sdTyping(){
  const a = document.activeElement;
  return !!(a && a.matches && a.matches('input, textarea, select') && a.closest('#builderRoot'));
}
function sdActivate(){
  if(!sdMode) sdMode = 'week';      // a phone opens on the week too, drawn small (Tim, Dec 15 2026)
  sdFromAddress();
  if(sdData && sdTyping()) return;          // a redraw while someone types (saved data came in) keeps their place
  sdLoad(false);
  if(sdScreen === 'rules' && !sdRules) sdLoadRules();
  if(sdScreen === 'requests' && typeof sqLoadRequests === 'function') sqLoadRequests();
  if(sdScreen === 'numbers') snLoadInfo();
  sdRender();
}

// ----- the address: /schedule/build#rules, #bring, #requests and #numbers, a step back undoes -----
function sdAddress(screen, how){
  if(!window.history || !history.pushState || !sdOnPage()) return;
  if(typeof PL_PATHS !== 'undefined' && location.pathname.replace(/\/+$/, '') !== PL_PATHS.builder) return;
  const hash = screen && screen !== 'week' ? '#' + screen : '';
  if(location.hash === hash) return;
  history[how === 'push' ? 'pushState' : 'replaceState']({view: 'builder'}, '', location.pathname + location.search + hash);
}
function sdFromAddress(){
  const h = location.hash.slice(1);
  sdScreen = h === 'rules' ? 'rules' : h === 'requests' && typeof sqRequestsScreen === 'function' ? 'requests'
    : h === 'numbers' && typeof snScreen === 'function' ? 'numbers' : h === 'bring' && sdBring ? 'bring' : 'week';
}
window.addEventListener('popstate', () => {
  if(!sdOnPage()) return;
  sdFromAddress();
  sdCloseSheet();
  if(sdScreen === 'rules' && !sdRules) sdLoadRules();
  if(sdScreen === 'requests') sqLoadRequests();
  if(sdScreen === 'numbers') snLoadInfo();
  sdRender();
});
function sdGo(screen){
  sdScreen = screen;
  sdAddress(screen, screen === 'week' ? 'replace' : 'push');
  sdRender();
  window.scrollTo(0, 0);
}
function sdBack(){
  if(location.hash && history.state && history.state.view === 'builder') history.back();
  else sdGo('week');
}

// ----- the week -----
function sdOnTab(s){ return sdSide === 'all' || sdTabOf(s.side) === sdSide; }
function sdTabName(){ return SD_TABS.find(t => t[0] === sdSide)[1]; }
function sdDayShifts(iso, tab){
  const t = tab === undefined ? sdSide : tab;
  return (sdData.shifts || []).filter(s => s.date === iso && (t === 'all' || sdTabOf(s.side) === t));
}
function sdTone(s){ const f = sdIdx.flagOf[s.id]; return !f ? '' : f.level === 'fix' ? 'bad' : f.level === 'look' ? 'warn' : ''; }
function sdTag(s, other, own){
  const f = sdIdx.flagOf[s.id];
  if(f && f.level !== 'note' && f.tag) return f.tag;
  if(other || sdTabOf(s.side) === 'other') return SD_SIDE_LABEL[s.side];
  // On All someone is listed under the side most of their hours are on: a shift on the other side says so
  // (own: the shift is drawn under its own side already).
  if(sdSide === 'all' && !own){ const p = sdIdx.people.get(sdKey(s.name)); if(p && p.home !== s.side) return SD_SIDE_LABEL[s.side]; }
  return s.leader ? 'Team Lead' : s.training ? 'In training' : '';
}
// People on by the hour: [{hour, n, low}]; low marks an hour with no Team Leader or under the
// side's floor (the rules' own gaps). An hour under its floor shows the fewest it has on.
function sdCover(iso, tab){
  const t = tab || sdSide, all = t === 'all', shifts = sdDayShifts(iso, t);
  const mine = (sdData.flags || []).filter(f => f.date === iso && (all ? !!f.side : f.side === t));   // All: low where either side is
  const gaps = mine.filter(f => f.rule === 'leader').flatMap(f => f.gaps || []);
  const short = mine.filter(f => f.rule.startsWith('floor_')).flatMap(f => f.short || []);
  const out = [];
  for(let h = SD_FIRST_HOUR; h < SD_LAST_HOUR; h++){
    const a = h * 60, b = a + 60, under = short.filter(g => g[0] < b && g[1] > a);
    out.push({hour: h, n: under.length && !all ? Math.min(...under.map(g => g[2])) : shifts.filter(s => s.start < b && s.end > a).length,
      low: under.length > 0 || gaps.some(g => g[0] < b && g[1] > a)});
  }
  return out;
}
function sdSpark(iso){
  const cover = sdCover(iso), top = Math.max(1, ...cover.map(c => c.n));
  return `<span class="sd-spark" aria-hidden="true">${cover.slice(0, 18).map(c => `<i class="${c.low ? 'is-low' : ''}" style="height:${Math.max(8, Math.round(c.n / top * 100))}%"></i>`).join('')}</span>`;
}
function sdRowsFor(){
  const rows = [...sdIdx.people.values()].filter(p => p.shifts.some(sdOnTab));
  const leads = p => p.role === 'lead' || p.role === 'director' || p.shifts.some(s => s.leader && sdOnTab(s));
  rows.sort((a, b) => a.name.localeCompare(b.name));
  const split = (list, pre) => [[pre + 'Team Leads', list.filter(leads)], [pre + 'Team', list.filter(p => !leads(p))]];
  if(sdSide === 'other') return [['', rows]];
  // All: everyone once, under the side most of their hours are on.
  if(sdSide === 'all') return [...split(rows.filter(p => p.home === 'foh'), 'Front · '), ...split(rows.filter(p => p.home === 'boh'), 'Kitchen · '),
    ['Truck & office', rows.filter(p => p.home === 'other')]].filter(g => g[1].length);
  return split(rows, '').filter(g => g[1].length);
}
function sdShiftChip(s, other){
  const tone = sdTone(s), tag = sdTag(s, other);
  const cls = tone ? `is-${tone}` : other ? 'is-off' : s.leader ? 'is-lead' : '';
  return `<button type="button" class="sd-shift ${cls}" data-sd-shift="${sdEsc(s.id)}" aria-label="${sdEsc(`${s.name}, ${sdWeekday(s.date)} ${sdSpan(s)}${tag ? ', ' + tag : ''}`)}"><b>${sdSpan(s)}</b>${tag ? `<span>${sdEsc(tag)}</span>` : ''}</button>`;
}
function sdGridHtml(){
  if(!SD_ROOM.matches) return sdPhoneWeekHtml();
  const d = sdData, groups = sdRowsFor(), tabName = sdTabName(), locked = sdLocked();
  const count = groups.reduce((n, g) => n + g[1].length, 0);
  let h = `<div class="sd-gh sd-gh-who"><span class="sd-small">${sdEsc(tabName)} · ${sdPlural(count, 'person', 'people')}</span></div>`;
  d.days.forEach(day => {
    const shifts = sdDayShifts(day.iso), people = new Set(shifts.map(s => sdKey(s.name))).size;
    h += `<button type="button" class="sd-gh${day.iso === d.today ? ' is-today' : ''}" data-sd-day="${day.iso}" aria-label="${sdEsc(sdLong(day.iso))}: open the day">
      <b>${day.name}<small>${sdDate(day.iso).getDate()}</small></b><em>${shifts.length ? `${sdHrs(shifts.reduce((n, s) => n + s.end - s.start, 0))} h · ${sdPlural(people, 'person', 'people')}` : 'No shifts'}</em>${sdSpark(day.iso)}${typeof snGridHead === 'function' ? snGridHead(day.iso) : ''}</button>`;
  });
  h += '<div class="sd-gh sd-gh-tot"><span class="sd-small">Hours</span></div>';
  groups.forEach(([label, rows]) => {
    if(label) h += `<div class="sd-grp"><span class="sd-small">${label} · ${rows.length}</span></div>`;
    rows.forEach(p => {
      const lead = p.role === 'lead' || p.role === 'director';
      const training = p.shifts.some(s => s.training);
      const tone = sdIdx.weekTone[p.key];
      h += `<div class="sd-who"><span class="sd-ini${lead ? ' is-lead' : ''}">${sdEsc(sdInitials(p.name))}</span><span class="sd-who-n"><b>${sdEsc(p.name)}</b><span>${sdEsc(training ? 'In training' : SD_ROLE[p.role] || 'Not on the team list')}</span></span></div>`;
      d.days.forEach(day => {
        const mine = p.shifts.filter(s => s.date === day.iso).sort((a, b) => a.start - b.start);
        h += `<div class="sd-cell" data-sd-cell="${day.iso}" data-sd-who="${sdEsc(p.name)}">${mine.map(s => sdShiftChip(s, !sdOnTab(s))).join('')}${mine.length ? '' : `<button type="button" class="sd-cell-add" data-sd-add data-sd-name="${sdEsc(p.name)}" data-sd-date="${day.iso}" aria-label="${sdEsc(`Add a shift for ${p.name} on ${sdWeekday(day.iso)}`)}">${sdSvg('plus', 16)}</button>`}</div>`;
      });
      h += `<div class="sd-tot${tone === 'fix' ? ' is-bad' : tone === 'look' ? ' is-warn' : ''}">${sdHrs(p.minutes)}<small>h</small></div>`;
    });
  });
  if(!count) h += `<p class="sd-empty">${sdSide === 'all' ? 'No shifts in this week yet.' : `No ${sdEsc(tabName)} shifts in this week yet.`}</p>`;
  h += `<button type="button" class="sd-addrow" data-sd-add>${sdSvg('plus', 16)} Add someone to this week</button>`;
  // A shift is dragged to another day or person; a published week first asks to be edited.
  if(count && !locked) h += '<p class="sd-hint">Drag a shift to another day or another person to move it. On a touch screen, hold it first.</p>';
  return `<div class="sd-grid-scroll"><div class="sd-grid${locked ? ' is-locked' : ''}" role="group" aria-label="${sdEsc(tabName)} shifts, ${sdEsc(sdWeekRange(d.week))}">${h}</div></div>`;
}

// ----- the week on a phone (Tim, Dec 15 2026: he didn't like a bar for a shift; he picked "week grid,
// tap a day for list"): a row a person, a small cell a day with the start over the end; a day's name
// opens that day as a list. Nothing scrolls sideways and nothing is dragged: a shift moves from its sheet.
// "Jordan Reyes" is "Jordan R." in a phone's narrow column; the full name opens with the shift.
function sdShortName(name){ const w = String(name || '').trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0] || ''; }
const sdClockShort = min => sdClock(min).replace(':00', '');
function sdPhoneWeekHtml(){
  const d = sdData, groups = sdRowsFor(), tabName = sdTabName();
  const count = groups.reduce((n, g) => n + g[1].length, 0);
  let h = `<div class="sd-pw-h"><span class="sd-small">${sdEsc(tabName)} · ${count}</span>${d.days.map(day => `<button type="button" class="sd-pw-d${day.iso === d.today ? ' is-today' : ''}" data-sd-day="${day.iso}" aria-label="${sdEsc(sdLong(day.iso))}: open the day">${day.name}<small>${sdDate(day.iso).getDate()}</small></button>`).join('')}</div>`;
  groups.forEach(([label, rows]) => {
    if(label) h += `<div class="sd-pw-g"><span class="sd-small">${label} · ${rows.length}</span></div>`;
    rows.forEach(p => {
      const lead = p.role === 'lead' || p.role === 'director', tone = sdIdx.weekTone[p.key];
      const sub = [p.shifts.some(s => s.training) ? 'New' : lead ? 'TL' : '', `${sdHrs(p.minutes)} h`].filter(Boolean).join(' · ');
      h += `<div class="sd-pw-r"><span class="sd-pw-n"><b title="${sdEsc(p.name)}">${sdEsc(sdShortName(p.name))}</b><small class="${tone === 'fix' ? 'is-bad' : tone === 'look' ? 'is-warn' : ''}">${sdEsc(sub)}</small></span>${d.days.map(day => {
        const mine = p.shifts.filter(x => x.date === day.iso).sort((a, b) => a.start - b.start);
        if(!mine.length) return `<button type="button" class="sd-pw-c is-none" data-sd-add data-sd-name="${sdEsc(p.name)}" data-sd-date="${day.iso}" aria-label="${sdEsc(`Add a shift for ${p.name} on ${sdWeekday(day.iso)}`)}"></button>`;
        return `<span class="sd-pw-cs">${mine.map(x => {
          const t = sdTone(x), other = !sdOnTab(x);
          return `<button type="button" class="sd-pw-c${t ? ' is-' + t : other ? ' is-off' : x.leader ? ' is-lead' : ''}" data-sd-shift="${sdEsc(x.id)}" aria-label="${sdEsc(`${x.name}, ${sdWeekday(x.date)} ${sdSpan(x)}`)}"><b>${sdClockShort(x.start)}</b><small>${sdClockShort(x.end)}</small></button>`;
        }).join('')}</span>`;
      }).join('')}</div>`;
    });
  });
  if(!count) h += `<p class="sd-empty">${sdSide === 'all' ? 'No shifts in this week yet.' : `No ${sdEsc(tabName)} shifts in this week yet.`}</p>`;
  h += `<button type="button" class="sd-addrow" data-sd-add>${sdSvg('plus', 16)} Add someone to this week</button>`;
  return `<div class="sd-pw" role="group" aria-label="${sdEsc(tabName)} shifts, ${sdEsc(sdWeekRange(d.week))}">${h}</div>`;
}
// A day on a phone: each shift as its times in words, grouped the way the floor talks about it.
const SD_PARTS = [['open', 'Opening'], ['mid', 'Mid'], ['close', 'Closing']];
const sdPartOf = s => s.end >= 21 * 60 && s.start >= 12 * 60 ? 'close' : s.start < 10 * 60 + 30 ? 'open' : 'mid';
function sdTimeRow(s){
  const t = sdTone(s), tag = sdTag(s, false, true), lead = s.leader;
  return `<button type="button" class="sd-tl${t ? ' is-' + t : ''}" data-sd-shift="${sdEsc(s.id)}"><span class="sd-tl-t"><b>${sdClockShort(s.start)}</b><small>to ${sdClockShort(s.end)} · ${sdNum(Math.round((s.end - s.start) / 6) / 10)} h</small></span>
    <span class="sd-ini${lead ? ' is-lead' : ''}">${sdEsc(sdInitials(s.name))}</span><span class="sd-tl-n"><b>${sdEsc(s.name)}</b>${tag ? `<small>${sdEsc(tag)}</small>` : ''}</span></button>`;
}
function sdTimeListHtml(shifts){
  const sides = sdSide === 'all' ? SD_TABS.slice(1).map(([k, label]) => [label + ' · ', shifts.filter(x => sdTabOf(x.side) === k)]) : [['', shifts]];
  return sides.filter(([, list]) => list.length).map(([pre, list]) => SD_PARTS.map(([k, label]) => {
    const rows = list.filter(x => sdPartOf(x) === k);
    return rows.length ? `<div class="sd-pw-g"><span class="sd-small">${pre}${label}</span><span class="sd-count">${sdPlural(new Set(rows.map(x => sdKey(x.name))).size, 'person', 'people')}</span></div>${rows.map(sdTimeRow).join('')}` : '';
  }).join('')).join('');
}

// ----- one day -----
function sdDayHtml(){
  const d = sdData, day = d.days.find(x => x.iso === sdDay) || d.days[0];
  const shifts = sdDayShifts(day.iso).sort((a, b) => a.start - b.start || a.end - b.end || a.name.localeCompare(b.name));
  const chips = `<div class="sd-chips" role="tablist" aria-label="Day">${d.days.map(x => `<button type="button" role="tab" aria-selected="${x.iso === day.iso}" class="sd-chip${x.iso === day.iso ? ' is-on' : ''}" data-sd-day="${x.iso}">${x.name}<small>${sdDate(x.iso).getDate()}</small></button>`).join('')}</div>`;
  if(!shifts.length){
    return `${chips}<p class="sd-empty">Nobody on ${sdSide === 'all' ? '' : sdEsc(sdTabName()) + ' on '}${sdEsc(sdWeekday(day.iso))} yet.</p>
      <button type="button" class="sd-addrow" data-sd-add data-sd-date="${day.iso}">${sdSvg('plus', 16)} Add someone to ${sdEsc(sdWeekday(day.iso))}</button>`;
  }
  const from = Math.max(SD_FIRST_HOUR, Math.floor(Math.min(...shifts.map(s => s.start)) / 60)), to = Math.min(SD_LAST_HOUR, Math.ceil(Math.max(...shifts.map(s => s.end)) / 60));
  const cover = sdCover(day.iso).filter(c => c.hour >= from && c.hour < to), top = Math.max(1, ...cover.map(c => c.n));
  const hourLabel = h => (h % 12 || 12) + (h === 12 ? 'p' : h === from ? (h < 12 ? 'a' : 'p') : '');
  const flags = (d.flags || []).map((f, i) => [f, i]).filter(([f]) => f.date === day.iso && f.level !== 'note' && (f.shifts.length ? f.shifts.some(id => shifts.some(s => s.id === id)) : (!f.side || sdSide === 'all' || f.side === sdSide)));
  const people = new Set(shifts.map(s => sdKey(s.name))).size;
  const span = (to - from) * 60;
  const hours = `${sdHrs(shifts.reduce((n, s) => n + s.end - s.start, 0))} h · ${sdPlural(people, 'person', 'people')}`;
  // A day with a sales forecast: people on against people needed every 15 minutes, its sales and its productivity (schedule-numbers.js).
  const numbers = typeof snDayTop === 'function' ? snDayTop(day.iso, hours) : '';
  const bar = s => {
    const tone = sdTone(s), tag = sdTag(s, false, true);
    return `<button type="button" class="sd-bar" data-sd-shift="${sdEsc(s.id)}"><span class="sd-bar-t"><b>${sdEsc(s.name)}</b><span>${sdSpan(s)}${tag ? ' · ' + sdEsc(tag) : ''}</span></span>
        <span class="sd-track"><i class="${tone ? 'is-' + tone : s.leader ? 'is-lead' : ''}" style="left:${Math.max(0, (s.start - from * 60) / span * 100).toFixed(1)}%;width:${Math.min(100, (s.end - s.start) / span * 100).toFixed(1)}%"></i></span></button>`;
  };
  if(!SD_ROOM.matches){
    return `${chips}<p class="sd-day-sum"><b>${sdEsc(sdLong(day.iso))}</b> · ${hours}</p>
      <div class="sd-tls">${sdTimeListHtml(shifts)}</div>
      <button type="button" class="sd-addrow" data-sd-add data-sd-date="${day.iso}">${sdSvg('plus', 16)} Add someone to ${sdEsc(sdWeekday(day.iso))}</button>
      ${flags.map(([f, i]) => sdFlagRow(f, i)).join('')}
      ${numbers || `<div class="sd-cov-wrap"><span class="sd-small">People on, by hour</span>
        <div class="sd-cov" role="img" aria-label="People on each hour, ${hourLabel(from)} to ${hourLabel(to)}">${cover.map(c => `<i class="${c.low ? 'is-low' : ''}" style="height:${Math.round(c.n / top * 100)}%"><s>${c.n || ''}</s></i>`).join('')}</div>
        <div class="sd-hours" aria-hidden="true">${cover.map((c, i) => `<span>${i % 2 === 0 ? hourLabel(c.hour) : ''}</span>`).join('')}</div></div>`}`;
  }
  return `${chips}
    ${numbers || `<p class="sd-day-sum"><b>${sdEsc(sdLong(day.iso))}</b> · ${hours}</p>
    <div class="sd-cov-wrap"><span class="sd-small">People on, by hour</span>
      <div class="sd-cov" role="img" aria-label="People on each hour, ${hourLabel(from)} to ${hourLabel(to)}">${cover.map(c => `<i class="${c.low ? 'is-low' : ''}" style="height:${Math.round(c.n / top * 100)}%"><s>${c.n || ''}</s></i>`).join('')}</div>
      <div class="sd-hours" aria-hidden="true">${cover.map((c, i) => `<span>${i % 2 === 0 ? hourLabel(c.hour) : ''}</span>`).join('')}</div>
    </div>`}
    ${flags.map(([f, i]) => sdFlagRow(f, i)).join('')}
    <div class="sd-bars">${sdSide === 'all'
      ? SD_TABS.slice(1).map(([k, label]) => {          // All: the day under each side's name
        const list = shifts.filter(s => sdTabOf(s.side) === k);
        return list.length ? `<div class="sd-grp"><span class="sd-small">${label} · ${sdPlural(new Set(list.map(s => sdKey(s.name))).size, 'person', 'people')}</span></div>${list.map(bar).join('')}` : '';
      }).join('')
      : shifts.map(bar).join('')}</div>
    <button type="button" class="sd-addrow" data-sd-add data-sd-date="${day.iso}">${sdSvg('plus', 16)} Add someone to ${sdEsc(sdWeekday(day.iso))}</button>`;
}

// ----- the rules check -----
function sdFlagRow(f, i){
  return `<button type="button" class="sd-flag" data-sd-flag="${i}"><i class="sd-dot${f.level === 'look' ? ' is-warn' : f.level === 'note' ? ' is-note' : ''}"></i><span><b>${sdEsc(f.title)}</b><span>${sdEsc(f.text)}</span><em>${sdEsc(f.label)}</em></span></button>`;
}
function sdRailHtml(){
  const d = sdData, c = d.counts || {fix: 0, look: 0, note: 0};
  const by = lv => (d.flags || []).map((f, i) => [f, i]).filter(([f]) => f.level === lv);
  // An empty week says so inside the schedule itself (sdEmptyHtml), with its ways to start (Tim, Dec 15 2026).
  let banner;
  if(!d.shifts.length) banner = '';
  else if(c.fix) banner = `<div class="sd-banner is-bad"><span class="sd-banner-k">Rules check</span><span class="sd-banner-big">${c.fix} to fix before you publish</span><span class="sd-banner-sub">${c.look ? `and ${c.look} worth a look. ` : ''}Tap one to go to the shift.</span></div>`;
  else if(c.look) banner = `<div class="sd-banner is-navy"><span class="sd-banner-k">Rules check</span><span class="sd-banner-big">${c.look} worth a look</span><span class="sd-banner-sub">Nothing that has to be fixed.</span></div>`;
  else banner = '<div class="sd-banner is-ok"><span class="sd-banner-k">Rules check</span><span class="sd-banner-big">Nothing to fix</span><span class="sd-banner-sub">Every rule that is switched on is met.</span></div>';
  const card = (lv, open) => {
    const rows = by(lv);
    if(!rows.length) return '';
    const shown = open ? rows : rows.slice(0, lv === 'note' ? 3 : 6);
    return `<section class="sd-card"><h2 class="sd-eyebrow">${SD_LEVEL[lv]}<span class="sd-count">${rows.length}</span></h2>${shown.map(([f, i]) => sdFlagRow(f, i)).join('')}${rows.length > shown.length ? `<button type="button" class="sd-more" data-sd-all="${lv}">Show all ${rows.length}</button>` : ''}</section>`;
  };
  return `${banner}${card('fix', true)}${card('look', sdShowAll.look)}${card('note', sdShowAll.note)}${sdChangesHtml()}${sdSetupsHtml()}
    <button type="button" class="sd-link sd-rules-link" data-sd-rules>See or change the rules</button>`;
}
const sdShowAll = {look: false, note: false};

const sdDayShort = iso => sdDate(iso).toLocaleDateString('en-US', {weekday: 'short'});
// One change in words: "added 6:00a–2:00p", "removed (was 6:00a–2:00p)", "6:00a–2:00p (was Tue, Leo Park’s)".
function sdChangeLine(c){
  if(c.kind === 'add') return `added ${c.now}`;
  if(c.kind === 'remove') return `removed (was ${c.was})`;
  const was = [[c.wasDate ? sdDayShort(c.wasDate) : '', c.was || ''].filter(Boolean).join(' '), c.wasName ? `${c.wasName}’s` : ''].filter(Boolean).join(', ');
  return was ? `${c.now} (was ${was})` : `${c.now}, changed`;
}
const sdChangeRow = c => `<p class="sd-change"><b>${sdEsc(c.name)} · ${sdEsc(sdDayShort(c.date))}</b> ${sdEsc(sdChangeLine(c))}</p>`;
function sdChangesHtml(){
  const ch = sdData.changes || [];
  if(sdData.status !== 'changed' || !ch.length) return '';
  return `<section class="sd-card"><h2 class="sd-eyebrow">Not published yet<span class="sd-count">${ch.length}</span></h2>
    ${ch.slice(0, 10).map(sdChangeRow).join('')}
    ${ch.length > 10 ? `<p class="sd-change">and ${ch.length - 10} more</p>` : ''}</section>`;
}
// Every change, what was removed first: what the builder reads before a new version goes out, or before the changes are dropped.
function sdChangeListHtml(){
  const ch = sdData.changes || [];
  return `<div class="sd-chlist" role="group" aria-label="What changes">${[['remove', 'Removed'], ['change', 'Changed'], ['add', 'Added']].map(([k, label]) => {
    const list = ch.filter(c => c.kind === k);
    return list.length ? `<p class="sd-chlist-h${k === 'remove' ? ' is-bad' : ''}">${label}<span class="sd-count">${list.length}</span></p>${list.map(sdChangeRow).join('')}` : '';
  }).join('')}</div>`;
}

// ----- a published week: nothing changes until the builder says so (Tim, Dec 4 2026) -----
function sdPublished(){ return !!sdData && (sdData.status === 'published' || sdData.status === 'changed'); }
function sdLocked(){ return sdPublished() && sdEditing !== sdData.week; }
// A change runs now, or once the builder has said yes to editing the published week.
function sdEdit(run, shift){
  if(!sdLocked()){ run(); return; }
  sdSheet = {type: 'edit', run, shift: shift || '', error: ''};
  sdDrawSheet();
}
function sdStartEdit(){
  const run = sdSheet && sdSheet.run;
  sdEditing = sdData.week;
  sdCloseSheet();
  sdRender();
  if(run) run();
}
// The strip over the week: published and locked, changes waiting, or an edit under way; and the last move, with Undo.
function sdEditBandHtml(){
  const d = sdData, n = (d.changes || []).length;
  let h = '';
  if(sdMoved && sdMoved.week === d.week){
    h += `<div class="sd-strip is-moved" role="status"><span>${sdSvg('check', 16)}<span><b>Moved.</b> ${sdEsc(sdMoved.text)}</span></span>
      <span class="sd-strip-r"><button type="button" class="sd-btn is-quiet is-small" data-sd-undo${sdBusy ? ' disabled' : ''}>${sdSvg('undo', 16)} Undo</button></span></div>`;
  }
  if(!sdPublished()) return h;
  const discard = `<button type="button" class="sd-btn is-quiet is-small" data-sd-discard>Discard ${sdPlural(n, 'change')}</button>`;
  if(sdLocked()){
    return h + (n
      ? `<div class="sd-strip is-warn"><span>${sdSvg('lock', 16)}<span><b>${sdPlural(n, 'change')} not published.</b> The team still sees the published week.</span></span>
          <span class="sd-strip-r">${discard}<button type="button" class="sd-btn is-quiet is-small" data-sd-edit>${sdSvg('pencil', 16)} Keep editing</button></span></div>`
      : `<div class="sd-strip"><span>${sdSvg('lock', 16)}<span><b>Published.</b> The team sees this week. Nothing changes until you start an edit.</span></span>
          <span class="sd-strip-r"><button type="button" class="sd-btn is-quiet is-small" data-sd-edit>${sdSvg('pencil', 16)} Edit this week</button></span></div>`);
  }
  return h + `<div class="sd-strip is-edit"><span>${sdSvg('pencil', 16)}<span><b>Editing the published week${n ? ` · ${sdPlural(n, 'change')}` : ''}.</b> The team keeps the published one until you publish ${n ? 'the' : 'a'} new version.</span></span>
    <span class="sd-strip-r">${n ? discard : ''}<button type="button" class="sd-btn is-quiet is-small" data-sd-stop-edit>${n ? 'Stop editing' : 'Done'}</button></span></div>`;
}

// ----- Set Ups: the published week in the rosters it reads -----
function sdRosterDays(){ return sdData && sdData.roster ? sdData.days.map(d => d.iso).filter(iso => iso >= sdToday() && sdData.roster.days[iso]) : []; }
function sdOutOfStep(){
  if(typeof wriDayRosters !== 'function' || typeof fohRoster === 'undefined') return [];
  const floor = list => (list || []).filter(p => p && p.name && p.source !== 'manual').map(p => [sdKey(p.name), p.start, p.end, (p.blocks || []).map(b => `${b.start}-${b.end}`).join(','), !!p.leader, !!p.training].join('|')).sort().join(';');
  const hours = list => (list || []).filter(p => p && p.name).map(p => [sdKey(p.name), p.start, p.end].join('|')).sort().join(';');
  return sdRosterDays().filter(iso => {
    const want = wriDayRosters(iso, sdData.roster.days[iso]);
    return floor(want.foh) !== floor(fohRoster[iso]) || floor(want.boh) !== floor(bohRoster[iso]) || hours(want.truck) !== hours(truckShifts[iso]) || hours(want.admin) !== hours(adminShifts[iso]);
  });
}
function sdSetupsHtml(){
  const days = sdRosterDays();
  if(!days.length) return '';
  const off = sdOutOfStep();
  const names = off.map(iso => sdDate(iso).toLocaleDateString('en-US', {weekday: 'short'})).join(', ');
  return `<section class="sd-card"><h2 class="sd-eyebrow">Set Ups</h2>
    ${off.length ? `<p class="sd-pad"><span class="sd-pill is-warn">Different on ${sdEsc(names)}</span></p>
      <p class="sd-pad sd-quiet">Set Ups’ roster for ${off.length === 1 ? 'that day' : 'those days'} isn’t the published schedule. Sending it keeps anyone added by hand on Set Ups and anyone taken off a day.</p>
      <p class="sd-pad"><button type="button" class="sd-btn is-quiet" data-sd-send${sdBusy === 'send' ? ' disabled' : ''}>${sdSvg('send', 16)} ${sdBusy === 'send' ? 'Sending…' : 'Send the schedule to Set Ups'}</button></p>`
    : `<p class="sd-pad sd-instep">${sdSvg('check', 16)} Set Ups has the published schedule for ${days.length === 1 ? 'the day' : `the ${days.length} days`} still to come.</p>`}
  </section>`;
}
async function sdSendToSetUps(){
  const days = sdRosterDays();
  if(!days.length || typeof wriApplyDay !== 'function') return 0;
  if(typeof roLoadRange === 'function') await roLoadRange(days[0], days[days.length - 1], 4000);
  days.forEach(iso => wriApplyDay(iso, sdData.roster.days[iso]));
  if(typeof rosterPrunePosted === 'function') rosterPrunePosted();
  if(typeof duRecord === 'function') duRecord('roster', {file: 'Schedule Builder', summary: `${sdShort(days[0])} – ${sdShort(days[days.length - 1])}`});
  await saveState();
  [typeof renderRoster === 'function' && renderRoster, typeof renderAllDayparts === 'function' && renderAllDayparts, typeof renderDataUploads === 'function' && renderDataUploads]
    .forEach(fn => { try{ if(fn) fn(); }catch(e){ /* Set Ups draws itself when it opens */ } });
  return days.length;
}

// ----- the page -----
function sdStatusLine(){
  const d = sdData, m = d.meta || {};
  if(d.status === 'none') return !sdWeekPast() && sdFromRosters().length ? 'Not built here yet. The team sees the roster in Set Ups until you publish.' : 'No shifts yet. The team sees nothing from this week until you publish.';
  if(d.status === 'draft') return !sdWeekPast() && sdFromRosters().length ? 'Draft. The team sees the roster in Set Ups until you publish.' : 'Draft. The team sees nothing from this week until you publish.';
  if(d.status === 'changed') return `${sdPlural(d.changes.length, 'change')} since it was published. The team still sees the published one.`;
  return `Published ${sdWhen(m.publishedAt)}${m.publishedBy ? ` by ${m.publishedBy}` : ''}. The team sees it on Schedule.`;
}
// The week in one line: hours and people, and with a forecast its sales and productivity (schedule-numbers.js).
// It took four big tiles over the week until Dec 15 2026 (Tim: "first thing i want to see is the actual schedule").
function sdStats(){
  const t = sdData.totals, sales = typeof snStats === 'function' ? snStats() : null;
  const out = [[`${sdHrs(t.minutes)} h`, 'scheduled', '']];
  if(sales) out.push([sales.sales, 'forecast', ''], [sales.prod, 'a labor hour', sales.tone]);
  else out.push([String(t.people), t.people === 1 ? 'person' : 'people', '']);
  return out;
}
function sdStatsHtml(){
  if(!sdData.shifts.length) return '';
  return `<span class="sd-stats">${sdStats().map(([v, k, tone]) => `<span><b class="${tone ? 'is-' + tone : ''}">${sdEsc(v)}</b> ${sdEsc(k)}</span>`).join('')}</span>`;
}
// The rules check as one chip on a phone: a tap goes to the list under the week.
function sdCheckChip(){
  const d = sdData, c = d.counts || {fix: 0, look: 0};
  if(!d.shifts.length) return '';
  const [tone, text] = c.fix ? ['bad', `${c.fix} to fix`] : c.look ? ['warn', `${c.look} worth a look`] : ['good', 'Nothing to fix'];
  return `<button type="button" class="sd-glc is-${tone}" data-sd-check><i></i>${text}</button>`;
}
// A week with no shifts: the ways to start sit in the empty schedule itself, and only here.
function sdEmptyHtml(){
  const d = sdData;
  if(sdWeekPast()) return '<p class="sd-empty">Nothing was built here for this week.</p>';
  // A week not built here that Set Ups already holds (a roster brought in through Uploads): the team
  // sees that one, so say so and offer it in one tap (Dec 13 2026). Publishing it here is what lets
  // the team release and pick up its shifts.
  const held = d.status === 'none' ? sdFromRosters().length : 0;
  const head = held
    ? `<h2 class="sd-start-h">The team already sees this week</h2><p class="sd-start-p">${sdPlural(held, 'shift')} in Set Ups, from the roster brought in. Start from them to change the week here and publish it; once it’s published, the team can release and pick up its shifts.</p>`
    : `<h2 class="sd-start-h">Nothing on ${sdEsc(sdWeekRange(d.week))} yet</h2><p class="sd-start-p">The team sees nothing from this week until you publish.</p>`;
  return `<div class="sd-start">${head}<div class="sd-start-b">
    ${held ? `<button type="button" class="sd-btn is-quiet" data-sd-from-setups>${sdSvg('send', 16)} Start from those ${held} shifts</button>` : ''}
    <button type="button" class="sd-btn is-quiet" data-sd-copy>${sdSvg('copy', 16)} Copy last week</button>
    <button type="button" class="sd-btn is-quiet" data-sd-bring>${sdSvg('up', 16)} Bring in a schedule</button>
    <button type="button" class="sd-btn is-ghost" data-sd-add>${sdSvg('plus', 16)} Add a shift</button></div></div>`;
}
// Where the week stands, in two words under its dates.
function sdWeekState(){
  const d = sdData;
  if(!d || d.week !== sdWeek) return '';
  return d.status === 'published' ? 'published' : d.status === 'changed' ? sdPlural((d.changes || []).length, 'change') : d.shifts.length ? 'draft' : 'nothing yet';
}
function sdWeekStepHtml(){
  const off = sdWeekOff(sdWeek);
  return `<span class="sd-week"><button type="button" data-sd-step="-1" aria-label="The week before"${off <= -SD_WEEKS_BACK ? ' disabled' : ''}>${sdSvg('back', 18)}</button>
        <span>${sdEsc(sdWeekRange(sdWeek))}<small>${sdEsc(sdWeekName(sdWeek))}${sdWeekState() ? `<span class="sd-wk-state">${sdWeekName(sdWeek) ? ' · ' : ''}${sdEsc(sdWeekState())}</span>` : ''}</small></span>
        <button type="button" data-sd-step="1" aria-label="The week after"${off >= SD_WEEKS_AHEAD ? ' disabled' : ''}>${sdSvg('chev', 18)}</button></span>`;
}
// The head: on a computer the week, how it stands, Publish, and every tool one click away in a row under it;
// on a phone the week, a Tools button and Publish in one row, then a line, then the schedule (Tim, Dec 15
// 2026: he picked "One toolbar"; the phone is for speed, the computer is the whole workspace).
function sdToolsList(){
  const d = sdData;
  return [
    typeof snScreen === 'function' ? ['data-sn-open', 'chart', 'Numbers', 'Sales, people needed, productivity', ''] : null,
    ['data-sd-copy', 'copy', 'Copy last week', `Start from ${sdWeekRange(sdAddDays(d.week, -7))}`, ''],
    ['data-sd-bring', 'up', 'Bring in a schedule', 'A spreadsheet, a CSV or a paste', ''],
    ['data-sd-rules', 'rules', 'Rules', 'See or change the rules', ''],
    typeof sqRequestsScreen === 'function' ? ['data-sd-requests', 'inbox', 'Requests', 'Time off, pick-ups, availability', d.requests || ''] : null
  ].filter(Boolean);
}
function sdHeadHtml(){
  const d = sdData;
  const n = d ? (d.changes || []).length : 0;
  const publish = !d ? '' : d.status === 'published'
    ? `<button type="button" class="sd-btn is-quiet sd-pub" disabled>${sdSvg('check', 16)} Published</button>`
    : `<button type="button" class="sd-btn is-red sd-pub" data-sd-publish${d.shifts.length ? '' : ' disabled'}>${d.status === 'changed' ? `Publish<span class="sd-wk-state"> ${sdPlural(n, 'change')}</span>` : 'Publish'}</button>`;
  const waiting = d && d.requests ? `<span class="sd-dot-n">${d.requests}</span>` : '';
  return `<div class="sd-top">
    <div class="sd-top-l"><button type="button" class="sd-crumb" data-sd-schedule>${sdSvg('back', 16)} Schedule</button>
      <h1 class="sd-h1">Schedule Builder</h1><p class="sd-sub">${d ? sdEsc(sdStatusLine()) : ''}</p></div>
    <div class="sd-top-r">
      ${sdWeekStepHtml()}
      ${d ? `${sdStatsHtml()}<button type="button" class="sd-btn is-quiet sd-tools-b" data-sd-tools aria-label="Tools">${sdSvg('tools', 18)}${waiting}</button>${publish}` : ''}
    </div>
  </div>
  ${d ? `<div class="sd-tools" role="toolbar" aria-label="Tools">${sdToolsList().map(([attr, icon, label, , count]) => `<button type="button" class="sd-btn is-quiet" ${attr}>${sdSvg(icon, 16)} ${label}${count ? ` <span class="sd-pill is-bad">${count}</span>` : ''}</button>`).join('')}</div>
  <div class="sd-glance">${sdCheckChip()}${d.shifts.length ? `<span class="sd-glc">${sdStats().map(([v, k]) => sdEsc(/^\d+$/.test(v) ? `${v} ${k}` : v)).join(' · ')}</span>` : ''}</div>` : ''}`;
}
function sdSeg(items, on, attr, full){
  return `<div class="sd-seg${full ? ' is-full' : ''}" role="group">${items.map(([k, label]) => `<button type="button" class="sd-seg-b${k === on ? ' is-on' : ''}" aria-pressed="${k === on}" ${attr}="${k}">${sdEsc(label)}</button>`).join('')}</div>`;
}
function sdWeekScreen(){
  if(sdDenied) return `${sdHeadHtml()}<section class="sd-card"><p class="sd-empty">The Schedule Builder is for directors and the Admin Team.</p></section>`;
  if(!sdData) return `${sdHeadHtml()}<section class="sd-card"><p class="sd-empty">${sdError ? sdEsc(sdError) : 'Loading the schedule…'}</p>${sdError ? '<p class="sd-pad sd-center"><button type="button" class="sd-btn is-quiet" data-sd-reload>Try again</button></p>' : ''}</section>`;
  return `${sdHeadHtml()}${sdError ? `<p class="sd-err" role="alert">${sdEsc(sdError)}</p>` : ''}
    <div class="sd-cols">
      <div class="sd-main">${sdEditBandHtml()}
        <section class="sd-card">${sdData.shifts.length ? `<div class="sd-card-h">${sdSeg(SD_TABS, sdSide, 'data-sd-side')}${sdSeg([['week', 'Week'], ['day', 'Day']], sdMode, 'data-sd-mode')}</div>
          ${sdMode === 'day' ? sdDayHtml() : sdGridHtml()}` : sdEmptyHtml()}</section></div>
      <aside class="sd-rail" aria-label="Rules check">${sdRailHtml()}</aside>
    </div>`;
}
function sdRender(){
  const root = document.getElementById('builderRoot');
  if(!root || !sdOnPage()) return;
  if(!sdMode) sdMode = 'week';      // a phone opens on the week too, drawn small (Tim, Dec 15 2026)
  root.className = `sd-page is-${sdScreen}${sdLoading ? ' is-loading' : ''}`;
  root.innerHTML = sdScreen === 'rules' ? sdRulesScreen() : sdScreen === 'requests' && typeof sqRequestsScreen === 'function' ? sqRequestsScreen()
    : sdScreen === 'numbers' && typeof snScreen === 'function' ? snScreen() : sdScreen === 'bring' && sdBring ? sdBringScreen() : sdWeekScreen();
  sdDrawSheet();
}

// ----- the sheets -----
function sdModal(){
  let el = document.getElementById('builderModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay sd-overlay';
    el.id = 'builderModal';
    el.innerHTML = '<div class="sheet sd-sheet" role="dialog" aria-modal="true" aria-labelledby="sdSheetTitle"></div>';
    el.addEventListener('click', e => { if(e.target === el) sdCloseSheet(); });
    document.body.appendChild(el);
  }
  return el;
}
function sdCloseSheet(){ sdSheet = null; const el = document.getElementById('builderModal'); if(el) el.classList.remove('active'); }
function sdDrawSheet(){
  const el = sdSheet ? sdModal() : document.getElementById('builderModal');
  if(!el) return;
  if(!sdSheet){ el.classList.remove('active'); return; }
  const sheet = el.querySelector('.sheet');
  const active = document.activeElement, field = active && sheet.contains(active) && active.dataset ? active.dataset.sdF : '';
  sheet.innerHTML = sdSheetHtml();
  el.classList.add('active');
  if(field){
    const back = sheet.querySelector(`[data-sd-f="${field}"]`);
    if(back){ back.focus(); if(back.setSelectionRange && back.type === 'text') back.setSelectionRange(back.value.length, back.value.length); }
  }
}
function sdOpenShift(id){
  const s = (sdData.shifts || []).find(x => x.id === id);
  if(!s) return;
  sdSheet = {type: 'shift', id, name: s.name, fixedName: true, date: s.date, days: [s.date], side: s.side, start: sdClock(s.start), end: sdClock(s.end),
    leader: !!s.leader, training: !!s.training, note: s.note || '', sure: false, error: ''};
  sdDrawSheet();
}
// The side a new shift starts on: the tab's, and on All the side that person is already on.
function sdNewSide(name){
  if(sdSide === 'other') return 'truck';
  if(sdSide !== 'all') return sdSide;
  const p = name ? sdIdx.people.get(sdKey(name)) : null;
  if(!p) return 'foh';
  return p.home === 'other' ? (p.shifts.find(x => sdTabOf(x.side) === 'other') || {side: 'truck'}).side : p.home;
}
function sdNewShift(name, date, more){
  const person = name ? sdPerson(name) : null;
  const side = (more && more.side) || sdNewSide(name);
  const day = date || (sdMode === 'day' ? sdDay : (sdData.days.find(d => d.iso >= sdData.today) || sdData.days[0]).iso);
  sdSheet = {type: 'shift', id: '', name: name || '', fixedName: !!name, date: day, days: [day], side, start: '', end: '',
    leader: !!(person && person.role === 'lead') && (side === 'foh' || side === 'boh'), training: false, note: '', sure: false, error: ''};
  sdDrawSheet();
  const first = document.querySelector(`#builderModal [data-sd-f="${name ? 'start' : 'name'}"]`);
  if(first) first.focus({preventScroll: true});
}
// Someone on the team list or already on this week's schedule, by name.
function sdPerson(name){
  const k = sdKey(name);
  const on = (sdData.people || []).find(p => sdKey(p.name) === k);
  return on || (sdIdx.people.has(k) ? {name: sdIdx.people.get(k).name, role: sdIdx.people.get(k).role} : null);
}
function sdSheetRange(){ return typeof sdiRange === 'function' ? sdiRange(sdSheet.start, sdSheet.end) : null; }
function sdReadLine(){
  const s = sdSheet, r = sdSheetRange();
  if(!s.start.trim() && !s.end.trim()) return {text: 'Type the times however you like: 6a, 530, 2:30p, 14:30.', ok: false, bad: false};
  if(!r) return {text: s.start.trim() && s.end.trim() ? 'Those times don’t read as a shift. Try 6a and 2p.' : '', ok: false, bad: !!(s.start.trim() && s.end.trim())};
  return {text: `${sdClock(r.start)} – ${sdClock(r.end)} · ${sdNum((r.end - r.start) / 60)} h`, ok: true, bad: false, range: r};
}
function sdBreakNote(){
  const r = sdSheetRange(), rule = sdData.breakRule;
  return r && rule && r.end - r.start >= rule.from * 60 ? `${sdNum(rule.from)} h or more: a ${rule.minutes}-minute unpaid break. Set Ups places it on the day.` : '';
}
function sdSheetHtml(){
  const s = sdSheet, d = sdData;
  if(String(s.type).startsWith('sn')) return typeof snSheetHtml === 'function' ? snSheetHtml() : '';      // the numbers' own sheets
  if(s.type === 'shift'){
    const person = s.name ? sdPerson(s.name) : null, onWeek = sdIdx.people.get(sdKey(s.name));
    const floor = s.side === 'foh' || s.side === 'boh';
    const read = sdReadLine(), brk = sdBreakNote();
    const flags = s.id ? (d.flags || []).filter(f => f.level !== 'note' && (f.shifts.includes(s.id) || (f.name && !f.date && sdKey(f.name) === sdKey(s.name)))) : [];
    const sub = [person ? SD_ROLE[person.role] || '' : s.name ? 'Not on the team list' : '', onWeek ? `${sdHrs(onWeek.minutes)} h this week` : ''].filter(Boolean).join(' · ');
    return `<span class="sd-small">${sdEsc(s.id || s.days.length === 1 ? `${sdLong(s.days[0] || s.date)} · ${SD_SIDE_LABEL[s.side]}` : `${sdPlural(s.days.length, 'day')} · ${SD_SIDE_LABEL[s.side]}`)}</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">${s.fixedName ? sdEsc(s.name) : 'Add a shift'}</h2>
      ${sub ? `<p class="sd-sheet-sub" id="sdSheetSub">${sdEsc(sub)}</p>` : '<p class="sd-sheet-sub" id="sdSheetSub"></p>'}
      ${s.fixedName ? '' : `<label class="sd-field sd-field-wide"><span>Who</span><input class="sd-input" type="text" data-sd-f="name" list="sdNames" autocomplete="off" autocapitalize="words" value="${sdEsc(s.name)}" placeholder="Start typing a name"></label>
        <datalist id="sdNames">${(d.people || []).map(p => `<option value="${sdEsc(p.name)}"></option>`).join('')}</datalist>`}
      <div class="sd-times">
        <label class="sd-field"><span>Starts</span><input class="sd-input" type="text" data-sd-f="start" autocomplete="off" autocapitalize="off" value="${sdEsc(s.start)}" placeholder="6a"></label>
        <label class="sd-field"><span>Ends</span><input class="sd-input" type="text" data-sd-f="end" autocomplete="off" autocapitalize="off" value="${sdEsc(s.end)}" placeholder="2p"></label>
      </div>
      <p class="sd-read${read.bad ? ' is-bad' : ''}" id="sdRead">${sdEsc(read.text)}</p>
      ${flags.map(f => `<p class="sd-note is-${f.level === 'fix' ? 'bad' : 'warn'}"><b>${sdEsc(f.label)}</b>${sdEsc(f.text)}</p>`).join('')}
      <p class="sd-note is-quiet" id="sdBreak"${brk ? '' : ' hidden'}>${sdEsc(brk)}</p>
      <div class="sd-sheet-gap">${sdSeg(SD_SIDES, s.side, 'data-sd-pick-side', true)}</div>
      ${floor ? `<button type="button" class="sd-sw" role="switch" aria-checked="${s.leader}" data-sd-tog="leader"><span>Team Lead<small>Counts for leader coverage and Lead Captain</small></span><i class="sd-tog${s.leader ? ' is-on' : ''}"></i></button>
      <button type="button" class="sd-sw" role="switch" aria-checked="${s.training}" data-sd-tog="training"><span>In training<small>Tagged on Set Ups</small></span><i class="sd-tog${s.training ? ' is-on' : ''}"></i></button>` : ''}
      <div class="sd-sheet-gap"><span class="sd-small">${s.id ? 'Day' : 'On'}</span><div class="sd-chips" role="group" aria-label="${s.id ? 'Day' : 'Days'}">${d.days.map(x => `<button type="button" class="sd-chip${s.days.includes(x.iso) ? ' is-on' : ''}" aria-pressed="${s.days.includes(x.iso)}" data-sd-also="${x.iso}">${x.name}<small>${sdDate(x.iso).getDate()}</small></button>`).join('')}</div></div>
      ${s.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(s.error)}</p>` : ''}
      <button type="button" class="sd-btn is-red is-wide" data-sd-save-shift${read.ok && s.name.trim() && s.days.length && sdBusy !== 'shift' ? '' : ' disabled'}>${sdBusy === 'shift' ? 'Saving…' : s.id ? 'Save shift' : s.days.length > 1 ? `Add ${s.days.length} shifts` : 'Add shift'}</button>
      ${s.id ? `<div class="sd-sheet-links"><button type="button" class="sd-link" data-sd-second>Add a second shift this day</button><button type="button" class="sd-link is-bad" data-sd-remove>${s.sure ? 'Tap again to remove' : 'Remove shift'}</button></div>`
        : '<button type="button" class="sd-btn is-ghost is-wide" data-sd-close>Cancel</button>'}`;
  }
  if(s.type === 'publish'){
    const c = d.counts, t = d.totals, days = d.days.filter(x => x.iso >= d.today).length;
    const first = lv => (d.flags || []).filter(f => f.level === lv).slice(0, 3).map(f => `${f.title}: ${f.text}`).join(' ');
    // A week that is already out: a new version, with every change listed before it replaces what the team sees.
    const again = d.status === 'changed', n = (d.changes || []).length, gone = (d.changes || []).filter(x => x.kind === 'remove').length;
    return `<span class="sd-small">${sdEsc(sdWeekRange(d.week))}${again && d.meta.publishedAt ? ` · published ${sdEsc(sdWhen(d.meta.publishedAt))}` : ''}</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">${again ? 'Publish a new version?' : 'Publish this week?'}</h2>
      <p class="sd-sheet-sub">${days ? `The team sees ${again ? 'the new version' : 'it'} on Schedule right away, and Set Ups gets ${days === 6 ? 'each day’s roster' : `the roster for the ${sdPlural(days, 'day')} still to come`}.` : 'This week is over, so Set Ups and the team’s Schedule keep what they have.'}</p>
      <div class="sd-tiles is-three"><div class="sd-tile is-inset"><span class="sd-small">People</span><b>${t.people}</b></div><div class="sd-tile is-inset"><span class="sd-small">Shifts</span><b>${t.shifts}</b></div><div class="sd-tile is-inset"><span class="sd-small">Hours</span><b>${sdHrs(t.minutes)}</b></div></div>
      ${again ? `${gone ? `<p class="sd-note is-bad"><b>${sdPlural(gone, 'shift')} removed</b>Check each one below was meant.</p>` : ''}${sdChangeListHtml()}` : ''}
      ${c.fix ? `<p class="sd-note is-bad"><b>${c.fix} still to fix</b>${sdEsc(first('fix'))}${c.fix > 3 ? ' …' : ''}</p>` : ''}
      ${c.look ? `<p class="sd-note is-warn"><b>${c.look} worth a look</b>${sdEsc(first('look'))}${c.look > 3 ? ' …' : ''}</p>` : ''}
      ${s.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(s.error)}</p>` : ''}
      <div class="sd-foot"><button type="button" class="sd-btn is-quiet" data-sd-close>Back to the week</button>
        <button type="button" class="sd-btn is-red" data-sd-do-publish${sdBusy === 'publish' ? ' disabled' : ''}>${sdBusy === 'publish' ? 'Publishing…' : `${again ? `Publish ${sdPlural(n, 'change')}` : 'Publish'}${c.fix ? ` with ${c.fix} to fix` : ''}`}</button></div>`;
  }
  if(s.type === 'edit'){
    const sh = s.shift ? d.shifts.find(x => x.id === s.shift) : null, n = (d.changes || []).length;
    const flags = sh ? (d.flags || []).filter(f => f.level !== 'note' && f.shifts.includes(sh.id)) : [];
    return `<span class="sd-small">${sdEsc(sdWeekRange(d.week))} · published ${sdEsc(sdWhen(d.meta.publishedAt))}</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">${sh ? sdEsc(sh.name) : 'Edit the published week?'}</h2>
      ${sh ? `<p class="sd-sheet-sub">${sdEsc(`${sdLong(sh.date)} · ${sdSpan(sh)} · ${SD_SIDE_LABEL[sh.side]}${sh.leader ? ' · Team Lead' : sh.training ? ' · In training' : ''}`)}</p>
        ${flags.map(f => `<p class="sd-note is-${f.level === 'fix' ? 'bad' : 'warn'}"><b>${sdEsc(f.label)}</b>${sdEsc(f.text)}</p>`).join('')}` : ''}
      <p class="sd-note is-quiet"><b>${sh ? 'This week is published' : 'The team keeps the published week'}</b>What you change is kept as a draft. The team and Set Ups keep the published schedule until you publish a new version, and every change is listed before you do.${n ? ` ${sdPlural(n, 'change')} ${n === 1 ? 'is' : 'are'} in the draft already.` : ''}</p>
      <div class="sd-foot"><button type="button" class="sd-btn is-quiet" data-sd-close>${sh ? 'Close' : 'Cancel'}</button>
        <button type="button" class="sd-btn is-ink" data-sd-do-edit>${n ? 'Keep editing this week' : 'Edit this week'}</button></div>`;
  }
  if(s.type === 'discard'){
    const n = (d.changes || []).length;
    return `<span class="sd-small">${sdEsc(sdWeekRange(d.week))}</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">Discard ${sdPlural(n, 'change')}?</h2>
      <p class="sd-sheet-sub">The draft goes back to the week as it was published ${sdEsc(sdWhen(d.meta.publishedAt))}. The team’s schedule and Set Ups don’t change.</p>
      ${sdChangeListHtml()}
      ${s.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(s.error)}</p>` : ''}
      <div class="sd-foot"><button type="button" class="sd-btn is-quiet" data-sd-close>Keep them</button>
        <button type="button" class="sd-btn is-red" data-sd-do-discard${sdBusy === 'discard' ? ' disabled' : ''}>${sdBusy === 'discard' ? 'Discarding…' : `Discard ${sdPlural(n, 'change')}`}</button></div>`;
  }
  if(s.type === 'tools'){      // a phone's tools, one tap from the head
    const c = d.counts || {fix: 0, look: 0};
    const check = d.shifts.length ? [['data-sd-check', 'ring', 'Rules check', c.fix || c.look ? [c.fix ? `${c.fix} to fix` : '', c.look ? `${c.look} worth a look` : ''].filter(Boolean).join(', ') : 'Nothing to fix', c.fix || '']] : [];
    return `<span class="sd-small">${sdEsc(sdWeekRange(d.week))}</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">Tools</h2>
      <div class="sd-tool-list">${check.concat(sdToolsList()).map(([attr, icon, label, about, count]) => `<button type="button" class="sd-tool" ${attr}><span class="sd-tool-i">${sdSvg(icon, 18)}</span><span><b>${label}</b><small>${sdEsc(about)}</small></span>${count ? `<span class="sd-pill is-bad">${count}</span>` : ''}</button>`).join('')}</div>
      <button type="button" class="sd-btn is-ghost is-wide" data-sd-close>Close</button>`;
  }
  if(s.type === 'copy'){
    const from = sdAddDays(d.week, -7);
    return `<span class="sd-small">${sdEsc(sdWeekRange(d.week))}</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">Copy last week?</h2>
      <p class="sd-sheet-sub">Every shift from ${sdEsc(sdWeekRange(from))} lands on the same weekday here, as a draft.${d.shifts.length ? ` It replaces the ${sdPlural(d.shifts.length, 'shift')} in this week’s draft.` : ''}</p>
      ${s.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(s.error)}</p>` : ''}
      <div class="sd-foot"><button type="button" class="sd-btn is-quiet" data-sd-close>Cancel</button>
        <button type="button" class="sd-btn is-red" data-sd-do-copy${sdBusy === 'copy' ? ' disabled' : ''}>${sdBusy === 'copy' ? 'Copying…' : `Copy ${sdEsc(sdWeekRange(from))}`}</button></div>`;
  }
  if(s.type === 'val'){
    const rule = (sdRules.rules || []).find(r => r.id === s.rule), v = rule && rule.vals.find(x => x.k === s.k);
    if(!v) return '';
    const read = sdValRead();
    const input = v.type === 'monthday' ? `<input class="sd-input" type="date" data-sd-f="text" value="${sdEsc(s.text)}">`
      : v.type === 'time' ? `<input class="sd-input" type="text" data-sd-f="text" autocomplete="off" autocapitalize="off" value="${sdEsc(s.text)}" placeholder="7p">`
      : `<input class="sd-input" type="number" inputmode="decimal" min="0" step="${v.type === 'minutes' ? 5 : v.type === 'count' || v.type === 'money' ? 1 : 0.25}" data-sd-f="text" value="${sdEsc(s.text)}">`;
    return `<span class="sd-small">${sdEsc(rule.label)}</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">${sdEsc(v.label)}</h2>
      <p class="sd-sheet-sub">${sdEsc(rule.about || '')}</p>
      <label class="sd-field sd-field-wide"><span>${v.type === 'time' ? 'Time' : v.type === 'monthday' ? 'Date' : v.type === 'minutes' ? 'Minutes' : v.type === 'count' ? 'How many' : v.type === 'money' ? 'Dollars' : 'Hours'}</span>${input}</label>
      <p class="sd-read${read.bad ? ' is-bad' : ''}" id="sdRead">${sdEsc(read.text)}</p>
      ${s.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(s.error)}</p>` : ''}
      <button type="button" class="sd-btn is-red is-wide" data-sd-save-val${read.ok && sdBusy !== 'val' ? '' : ' disabled'}>${sdBusy === 'val' ? 'Saving…' : 'Save'}</button>
      <div class="sd-sheet-links"><button type="button" class="sd-link" data-sd-val-default>Back to ${sdEsc(sdValText(v, v.default))}</button><button type="button" class="sd-link" data-sd-close>Cancel</button></div>`;
  }
  return '';
}

// ----- the rules -----
function sdValText(v, val){
  const x = val === undefined ? v.v : val;
  if(v.type === 'time') return sdClock(x);
  if(v.type === 'hours') return `${sdNum(x)} h`;
  if(v.type === 'minutes') return `${sdNum(x)} min`;
  if(v.type === 'count') return sdNum(x);
  if(v.type === 'money') return `$${sdNum(x)}`;
  return new Date(2024, +String(x).slice(0, 2) - 1, +String(x).slice(3)).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}
// What's typed for a rule's number, as the server takes it.
function sdValRead(){
  const s = sdSheet, rule = (sdRules.rules || []).find(r => r.id === s.rule), v = rule && rule.vals.find(x => x.k === s.k);
  const text = String(s.text || '').trim();
  if(!v || !text) return {ok: false, bad: false, text: ''};
  if(v.type === 'monthday'){
    const m = text.match(/^\d{4}-(\d{2})-(\d{2})$/);
    return m ? {ok: true, value: `${m[1]}-${m[2]}`, text: sdValText(v, `${m[1]}-${m[2]}`)} : {ok: false, bad: true, text: 'Pick a date.'};
  }
  if(v.type === 'time'){
    const p = typeof shiftTimeParse === 'function' ? shiftTimeParse(text) : null;
    if(!p) return {ok: false, bad: true, text: 'Try 7p, 9:30p or 21:00.'};
    // Without a.m. or p.m. the time keeps the half of the day the rule's own default is in.
    let min = p.fixed !== undefined ? p.fixed : (v.default % 1440 >= 720 ? p.pm : p.am);
    if(min < 4 * 60) min += 1440;                 // 12:30a is after the close, not before the open
    return {ok: true, value: min, text: sdClock(min)};
  }
  const n = Number(text);
  const top = v.top || (v.type === 'minutes' ? 120 : v.type === 'count' ? 60 : v.type === 'money' ? 2000 : 80);      // schedule_api.py clean_val
  if(!isFinite(n) || n < 0 || n > top || (v.type === 'count' && n % 1)) return {ok: false, bad: true, text: v.type === 'count' ? `A whole number up to ${top}.` : `Between 0 and ${top}.`};
  return {ok: true, value: n, text: sdValText(v, n)};
}
async function sdLoadRules(){
  try{ sdRules = await sdApi('rules'); sdError = ''; }
  catch(err){ sdError = err.message; }
  if(sdScreen === 'rules') sdRender();
}
function sdRulesScreen(){
  const head = `<div class="sd-top"><div class="sd-top-l"><button type="button" class="sd-crumb" data-sd-back>${sdSvg('back', 16)} Schedule Builder</button>
    <h1 class="sd-h1">Rules</h1><p class="sd-sub">What the builder checks every schedule against. Flip a switch or tap a number to change it; every change is kept below.</p></div></div>`;
  if(!sdRules) return `${head}<section class="sd-card"><p class="sd-empty">${sdError ? sdEsc(sdError) : 'Loading the rules…'}</p></section>`;
  const may = sdRules.may && sdRules.may.rules;
  const groups = [];
  sdRules.rules.forEach(r => { let g = groups.find(x => x[0] === r.group); if(!g) groups.push(g = [r.group, []]); g[1].push(r); });
  const rule = r => `<div class="sd-rule${r.on ? '' : ' is-off'}"><div class="sd-rule-b"><b>${sdEsc(r.label)}</b> <span class="sd-pill is-${r.level === 'fix' ? 'bad' : r.level === 'look' ? 'warn' : 'quiet'}">${SD_LEVEL[r.level]}</span>
      ${r.about ? `<p>${sdEsc(r.about)}</p>` : ''}
      ${r.vals.length ? `<div class="sd-vals">${r.vals.map(v => `<button type="button" class="sd-val${v.v !== v.default ? ' is-changed' : ''}" data-sd-val="${r.id}|${v.k}"${may ? '' : ' disabled'}><small>${sdEsc(v.label)}</small>${sdEsc(sdValText(v))}</button>`).join('')}</div>` : ''}</div>
    <button type="button" class="sd-tog-b" role="switch" aria-checked="${r.on}" aria-label="${sdEsc(r.label)}" data-sd-rule-on="${r.id}"${may ? '' : ' disabled'}><i class="sd-tog${r.on ? ' is-on' : ''}"></i></button></div>`;
  const log = sdRules.log || [];
  return `${head}${sdError ? `<p class="sd-err" role="alert">${sdEsc(sdError)}</p>` : ''}<div class="sd-rules">
    ${groups.map(([g, rules]) => `<section class="sd-card"><h2 class="sd-eyebrow">${sdEsc(g)}</h2>${rules.map(rule).join('')}</section>`).join('')}
    <section class="sd-card"><h2 class="sd-eyebrow">Changes<span class="sd-count">${log.length ? 'newest first' : ''}</span></h2>
      ${log.length ? log.map(e => `<p class="sd-log"><b>${sdEsc(e.label)}${e.what ? ` · ${sdEsc(e.what)}` : ''}</b> ${e.what ? `${sdEsc(e.from)} to ${sdEsc(e.to)}` : `switched ${sdEsc(e.to)}`} · ${sdEsc(e.by)} · ${sdEsc(sdWhen(e.at))}</p>`).join('')
        : '<p class="sd-log">Nothing has been changed. These are the starting rules.</p>'}</section></div>`;
}
async function sdSaveRule(body, busy){
  sdBusy = busy;
  if(sdSheet) sdDrawSheet();
  try{
    sdRules = await sdApi('rules', body);
    sdError = '';
    sdCloseSheet();
    sdLoad(true);                      // the week's flags follow the rules
  }catch(err){
    if(sdSheet) sdSheet.error = err.message; else sdError = err.message;
  }finally{
    sdBusy = '';
    sdRender();
  }
}

// ----- bringing a schedule in -----
function sdUsualSide(name){ return typeof wriSideFromRoster === 'function' ? wriSideFromRoster(name) : null; }
// The person a spreadsheet's name is: {to, sure}. Sure when it's the team's
// own spelling or a match someone picked before; a near match is offered.
function sdMatch(raw){
  const people = sdData.people || [], k = sdKey(raw);
  const exact = people.find(p => sdKey(p.name) === k);
  if(exact) return {to: exact.name, sure: true};
  const kept = (sdData.names || {})[sdSlug(raw)];
  if(kept) return {to: kept, sure: true};
  let near = typeof rnSame === 'function' ? people.filter(p => rnSame(p.name, raw)) : [];
  if(!near.length){
    // "Bella O.": a first name and the start of a last name, when only one person fits. Offered, never taken as sure.
    const m = k.match(/^(\S+)\s+(\S+?)\.?$/);
    if(m && m[2].length <= 3) near = people.filter(p => { const w = sdKey(p.name).split(' '); return w.length > 1 && w[0] === m[1] && w[w.length - 1].startsWith(m[2]); });
  }
  return near.length === 1 ? {to: near[0].name, sure: false} : {to: '', sure: !people.length};
}
function sdStartBring(read, file){
  const names = {}, sides = {};
  const seen = new Map();
  read.shifts.forEach(s => { const k = sdKey(s.name); if(!seen.has(k)) seen.set(k, {name: s.name, n: 0, side: s.side, needs: false}); const p = seen.get(k); p.n++; if(!s.side) p.needs = true; });
  seen.forEach((p, k) => {
    const m = sdMatch(p.name);
    names[k] = {from: p.name, to: m.to, sure: m.sure, n: p.n, side: p.side};
    if(p.needs){ const guess = sdUsualSide(m.to || p.name) || sdUsualSide(p.name); sides[k] = {name: p.name, side: guess || 'foh', guessed: !!guess}; }
  });
  sdBring = {step: 'preview', read, file, names, sides, replace: true, error: ''};
  sdGo('bring');
}
async function sdReadFile(file){
  const weekDays = sdData.days.map(d => d.iso);
  sdBring = Object.assign(sdBring || {}, {busy: true, error: ''});
  sdRender();
  try{
    let best = null;
    if(/\.(xlsx|xlsm|xls)$/i.test(file.name || '')){
      await xlsxReady();
      const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), {type: 'array'});
      wb.SheetNames.forEach(n => {
        const r = sdiRead(XLSX.utils.sheet_to_json(wb.Sheets[n], {header: 1, raw: false, defval: ''}), {weekDays});
        r.sheet = wb.SheetNames.length > 1 ? n : '';
        if(!best || r.shifts.length > best.shifts.length) best = r;
      });
    }else{
      best = sdiRead(sdiRowsFromText(await file.text()), {weekDays});
    }
    if(!best || !best.shifts.length) throw new Error((best && best.error) || 'The hub found no shifts in that file.');
    sdStartBring(best, file.name || 'a file');
  }catch(err){
    sdBring = {step: 'pick', error: err.message || 'That file couldn’t be read.', paste: (sdBring && sdBring.paste) || ''};
    sdRender();
  }
}
function sdReadPaste(){
  const text = (sdBring && sdBring.paste) || '';
  const read = sdiRead(sdiRowsFromText(text), {weekDays: sdData.days.map(d => d.iso)});
  if(!read.shifts.length){ sdBring.error = read.error || 'The hub found no shifts in what was pasted.'; sdRender(); return; }
  sdStartBring(read, 'what you pasted');
}
// What Set Ups holds for the week (from HotSchedules), as shifts.
function sdFromRosters(){
  const out = [];
  if(typeof fohRoster === 'undefined') return out;
  const times = (a, b) => {
    const s = parseShiftTimeToMinutes(a); let e = parseShiftTimeToMinutes(b);
    if(s === null || e === null) return null;
    if(e <= s) e += 1440;
    return e - s > 16 * 60 ? null : {start: s, end: e};
  };
  sdData.days.forEach((d, day) => {
    [['foh', fohRoster], ['boh', bohRoster], ['truck', truckShifts], ['office', adminShifts]].forEach(([side, src]) => {
      ((src && src[d.iso]) || []).forEach(p => {
        if(!p || !p.name) return;
        (Array.isArray(p.blocks) && p.blocks.length ? p.blocks : [p]).forEach(b => { const t = times(b.start, b.end); if(t) out.push({name: p.name, day, start: t.start, end: t.end, side, leader: !!p.leader, training: !!p.training, row: 0}); });
      });
    });
  });
  return out;
}
function sdBringShifts(){
  // The shifts as they'd be kept: names matched, sides filled in.
  const b = sdBring, lead = name => { const p = sdPerson(name); return !!(p && p.role === 'lead'); };
  return b.read.shifts.map(s => {
    const k = sdKey(s.name), name = (b.names[k] && b.names[k].to) || s.name;
    const side = s.side || (b.sides[k] ? b.sides[k].side : 'foh'), floor = side === 'foh' || side === 'boh';
    return {name, date: sdData.days[s.day].iso, side, start: s.start, end: s.end, leader: floor && (s.leader || (!b.read.saysLeaders && lead(name))), training: floor && !!s.training};
  });
}
function sdBringScreen(){
  const b = sdBring, d = sdData;
  const head = (title, sub) => `<div class="sd-top"><div class="sd-top-l"><button type="button" class="sd-crumb" data-sd-back>${sdSvg('back', 16)} Schedule Builder</button>
    <span class="sd-small sd-top-k">${sdEsc(sdWeekRange(d.week))} · ${sdEsc(sdWeekName(d.week))}</span><h1 class="sd-h1">${title}</h1><p class="sd-sub">${sub}</p></div></div>`;
  if(b.step === 'pick'){
    const held = sdFromRosters().length;
    return `${head('Bring in a schedule', 'A spreadsheet, a CSV, or a paste. The hub shows what it read first; nothing is kept until you bring it in.')}
      <div class="sd-bring">
      ${b.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(b.error)}</p>` : ''}
      <section class="sd-card"><label class="sd-drop" data-sd-drop><b>${b.busy ? 'Reading…' : 'Choose the schedule file'}</b>or drop it here. Excel (.xlsx) or CSV.
        <input type="file" accept=".xlsx,.xlsm,.xls,.csv,.tsv,.txt" data-sd-file hidden></label></section>
      <section class="sd-card"><h2 class="sd-eyebrow">Or paste it</h2>
        <div class="sd-pad"><textarea class="sd-paste" data-sd-f="paste" rows="5" placeholder="Copy the cells in the spreadsheet (the names, the days and the shifts) and paste them here.">${sdEsc(b.paste || '')}</textarea>
        <button type="button" class="sd-btn is-quiet" data-sd-read-paste>Read what I pasted</button></div></section>
      ${held ? `<section class="sd-card"><h2 class="sd-eyebrow">Or start from Set Ups</h2>
        <div class="sd-pad"><p class="sd-quiet">Set Ups already holds ${sdPlural(held, 'shift')} for this week from the roster brought in.</p>
        <button type="button" class="sd-btn is-quiet" data-sd-from-setups>Start from those ${held} shifts</button></div></section>` : ''}
      <section class="sd-card"><h2 class="sd-eyebrow">What it reads</h2>
        <p class="sd-pad sd-quiet">A row for each person with a column for each day, Monday to Saturday, and the shift in the cell: 6a-2p, 6:00 AM - 2:00 PM, two shifts as 6-10 / 2-6, or Off. A row that only says FOH or Kitchen heads the people under it. It also reads one row a shift (Name, Day, Start, End) and the HotSchedules Weekly Roster export.</p></section>
      </div>`;
  }
  const shifts = sdBringShifts();
  const people = new Set(shifts.map(s => sdKey(s.name))).size;
  const minutes = shifts.reduce((n, s) => n + s.end - s.start, 0);
  const perDay = d.days.map(x => shifts.filter(s => s.date === x.iso).length);
  const toMatch = Object.entries(b.names).filter(([, n]) => !n.sure);
  const noSide = Object.entries(b.sides).sort((a, c) => (a[1].guessed ? 1 : 0) - (c[1].guessed ? 1 : 0) || a[1].name.localeCompare(c[1].name));
  const unplaced = noSide.filter(([, s]) => !s.guessed).length;
  const unread = b.read.unread || [];
  const options = to => `<option value=""${to ? '' : ' selected'}>Keep as typed (not on the team list)</option>${(d.people || []).slice().sort((a, c) => a.name.localeCompare(c.name)).map(p => `<option value="${sdEsc(p.name)}"${p.name === to ? ' selected' : ''}>${sdEsc(p.name)}</option>`).join('')}`;
  const other = b.read.fileMonday && b.read.fileMonday !== d.week ? b.read.fileMonday : '';
  const dayName = n => (n >= 0 && d.days[n] ? sdWeekday(d.days[n].iso) : '');
  return `${head('Bring in a schedule', `Read from <b>${sdEsc(b.file)}</b>${b.read.sheet ? ` (the ${sdEsc(b.read.sheet)} sheet)` : ''}. Nothing is kept until you bring it in.`)}
    <div class="sd-bring">
    ${other ? `<p class="sd-note is-warn"><b>The file says the week of ${sdEsc(sdShort(other))}</b>You have ${sdEsc(sdWeekRange(d.week))} open. <button type="button" class="sd-link" data-sd-other-week="${other}">Open the week of ${sdEsc(sdShort(other))} instead</button></p>` : ''}
    <section class="sd-card"><h2 class="sd-eyebrow">What the hub read<span class="sd-count">${sdPlural(people, 'person', 'people')} · ${sdPlural(shifts.length, 'shift')} · ${sdHrs(minutes)} h</span></h2>
      <div class="sd-days">${d.days.map((x, i) => `<div class="sd-dayn"><span>${x.name}</span><b>${perDay[i]}</b><span>${perDay[i] === 1 ? 'shift' : 'shifts'}</span></div>`).join('')}</div>
      ${b.read.saysLeaders ? '' : '<p class="sd-pad sd-quiet">The sheet doesn’t mark leaders’ shifts, so every Team Lead’s shift counts as one. Change any shift on the grid.</p>'}</section>
    ${toMatch.length ? `<section class="sd-card"><h2 class="sd-eyebrow">${sdPlural(toMatch.length, 'name')} to match<span class="sd-count">pick once, the hub remembers</span></h2>
      ${toMatch.map(([k, n]) => `<label class="sd-match"><b>${sdEsc(n.from)}<small>${sdPlural(n.n, 'shift')}${n.side ? ` · ${SD_SIDE_LABEL[n.side]}` : ''}</small></b><select class="sd-pick" data-sd-name-for="${sdEsc(k)}">${options(n.to)}</select></label>`).join('')}</section>` : ''}
    ${noSide.length ? `<section class="sd-card"><h2 class="sd-eyebrow">Front or Kitchen<span class="sd-count">${unplaced ? `${unplaced} to place` : 'check these'}</span></h2>
      <p class="sd-pad sd-quiet">The sheet doesn’t say which side ${noSide.length === 1 ? 'this person is' : 'these people are'} on. The hub filled in where each has worked lately${unplaced ? `; the first ${unplaced === 1 ? 'one' : unplaced} it couldn’t place` : ''}.</p>
      ${noSide.map(([k, s]) => `<div class="sd-match"><b>${sdEsc(s.name)}${s.guessed ? '' : '<small>not on a roster lately</small>'}</b>${sdSeg([['foh', 'Front'], ['boh', 'Kitchen']], s.side, `data-sd-side-for="${sdEsc(k)}" data-sd-to`)}</div>`).join('')}</section>` : ''}
    ${unread.length ? `<section class="sd-card"><h2 class="sd-eyebrow">Not read<span class="sd-count">${unread.length} left out</span></h2>
      ${unread.slice(0, 40).map(u => `<div class="sd-flag is-still"><i class="sd-dot is-warn"></i><span><b>${u.row ? `Row ${u.row} · ` : ''}${sdEsc(u.name)}${dayName(u.day) ? ` · ${sdEsc(dayName(u.day))}` : ''}</b><span>“${sdEsc(u.text)}”: ${sdEsc(u.why)}. Add the shift on the grid.</span></span></div>`).join('')}
      ${unread.length > 40 ? `<p class="sd-pad sd-quiet">and ${unread.length - 40} more</p>` : ''}</section>` : ''}
    ${b.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(b.error)}</p>` : ''}
    <div class="sd-bring-foot">${d.shifts.length ? sdSeg([['1', `Replace this week’s ${sdPlural(d.shifts.length, 'shift')}`], ['0', 'Add to them']], b.replace ? '1' : '0', 'data-sd-replace') : '<span></span>'}
      <span class="sd-bring-go"><button type="button" class="sd-btn is-ghost" data-sd-back>Cancel</button>
      <button type="button" class="sd-btn is-red" data-sd-do-bring${sdBusy === 'bring' ? ' disabled' : ''}>${sdBusy === 'bring' ? 'Bringing it in…' : `Bring in ${sdPlural(shifts.length, 'shift')}`}</button></span></div>
    </div>`;
}
async function sdDoBring(){
  const b = sdBring, shifts = sdBringShifts();
  const names = {};
  Object.values(b.names).forEach(n => { if(n.to && sdKey(n.to) !== sdKey(n.from)) names[n.from] = n.to; });
  sdBusy = 'bring';
  sdRender();
  try{
    sdTake(await sdApi('shifts', {week: sdData.week, ops: shifts.map(shift => ({op: 'set', shift})), replace: !!b.replace && sdData.shifts.length > 0, names, source: b.file}));
    sdBring = null;
    sdBusy = '';
    sdGo('week');
    if(typeof showToast === 'function') showToast(`Brought in ${sdPlural(shifts.length, 'shift')}`);
  }catch(err){
    sdBusy = '';
    b.error = err.message;
    sdRender();
  }
}

// ----- what a tap does -----
async function sdSaveShift(){
  const s = sdSheet, r = sdSheetRange();
  if(!r || !s.name.trim() || !s.days.length) return;
  const person = sdPerson(s.name), name = person ? person.name : s.name.replace(/\s+/g, ' ').trim();
  const floor = s.side === 'foh' || s.side === 'boh';
  const base = {name, side: s.side, start: r.start, end: r.end, leader: floor && s.leader, training: floor && s.training, note: s.note};
  const ops = s.id ? [{op: 'set', shift: Object.assign({id: s.id, date: s.date}, base)}] : s.days.map(date => ({op: 'set', shift: Object.assign({date}, base)}));
  sdBusy = 'shift';
  sdDrawSheet();
  try{
    sdTake(await sdApi('shifts', {week: sdData.week, ops}));
    sdBusy = '';
    sdCloseSheet();
    const mine = sdData.shifts.filter(x => sdKey(x.name) === sdKey(name) && (s.id ? x.id === s.id : s.days.includes(x.date) && x.start === r.start && x.end === r.end));
    const fix = mine.filter(x => sdTone(x) === 'bad').length;
    if(typeof showToast === 'function') showToast(fix ? `Saved · ${fix} to fix` : 'Saved');
  }catch(err){
    sdBusy = '';
    s.error = err.message;
  }
  sdRender();
}
async function sdRemoveShift(){
  const s = sdSheet;
  if(!s.sure){ s.sure = true; sdDrawSheet(); return; }
  sdBusy = 'shift';
  sdDrawSheet();
  try{
    sdTake(await sdApi('shifts', {week: sdData.week, ops: [{op: 'del', id: s.id}]}));
    sdCloseSheet();
    if(typeof showToast === 'function') showToast('Shift removed');
  }catch(err){
    s.error = err.message;
  }
  sdBusy = '';
  sdRender();
}
async function sdDoPublish(){
  sdBusy = 'publish';
  sdDrawSheet();
  try{
    sdTake(await sdApi('publish', {week: sdData.week, anyway: true}));     // the sheet is the second ask
    sdCloseSheet();
    sdEditing = '';                // published: the week asks again before its next change
    sdMoved = null;
    let days = 0;
    try{ days = await sdSendToSetUps(); }catch(e){ sdError = 'Published. Set Ups didn’t take the roster yet: use “Send the schedule to Set Ups”.'; }
    if(typeof showToast === 'function') showToast(days ? `Published · Set Ups has ${sdPlural(days, 'day')}` : 'Published');
  }catch(err){
    if(sdSheet) sdSheet.error = err.message;
  }
  sdBusy = '';
  sdRender();
}
async function sdDoCopy(){
  sdBusy = 'copy';
  sdDrawSheet();
  try{
    sdTake(await sdApi('copy', {week: sdData.week, from: sdAddDays(sdData.week, -7)}));
    sdCloseSheet();
    if(typeof showToast === 'function') showToast(`Copied ${sdPlural(sdData.shifts.length, 'shift')}`);
  }catch(err){
    if(sdSheet) sdSheet.error = err.message;
  }
  sdBusy = '';
  sdRender();
}
async function sdDoDiscard(){
  sdBusy = 'discard';
  sdDrawSheet();
  try{
    sdTake(await sdApi('discard', {week: sdData.week}));
    sdCloseSheet();
    sdEditing = '';
    sdMoved = null;
    if(typeof showToast === 'function') showToast('Back to the published week');
  }catch(err){
    if(sdSheet) sdSheet.error = err.message;
  }
  sdBusy = '';
  sdRender();
}

// ----- drag a shift to another day or another person (the week's grid; Tim, Dec 4 2026) -----
// What a shift becomes where it is dropped. With the same person only the day changes; handed to someone
// else it is theirs: a Team Leader's if they are one, in training if they are.
function sdMovedShift(s, name, date){
  const same = sdKey(name) === sdKey(s.name), floor = s.side === 'foh' || s.side === 'boh';
  const person = same ? null : sdPerson(name), on = same ? null : sdIdx.people.get(sdKey(name));
  return {id: s.id, date, name: same ? s.name : person ? person.name : name, side: s.side, start: s.start, end: s.end,
    leader: floor && (same ? !!s.leader : !!(person && person.role === 'lead')),
    training: floor && (same ? !!s.training : !!(on && on.shifts.some(x => x.training))), note: s.note || ''};
}
function sdMoveText(was, to){
  const day = iso => sdWeekday(iso), same = sdKey(was.name) === sdKey(to.name);
  if(same) return `${to.name}’s ${sdSpan(to)} went from ${day(was.date)} to ${day(to.date)}.`;
  return was.date === to.date ? `${day(to.date)} ${sdSpan(to)} went from ${was.name} to ${to.name}.`
    : `${sdSpan(to)} went from ${was.name} on ${day(was.date)} to ${to.name} on ${day(to.date)}.`;
}
// back: the shift as it was, to undo the last move.
async function sdMoveShift(id, name, date, back){
  const s = (sdData.shifts || []).find(x => x.id === id);
  if(!s || sdBusy || sdLocked()) return;
  if(!back && sdKey(name) === sdKey(s.name) && date === s.date) return;
  const was = {id, date: s.date, name: s.name, side: s.side, start: s.start, end: s.end, leader: !!s.leader, training: !!s.training, note: s.note || ''};
  const shift = back || sdMovedShift(s, name, date);
  sdBusy = 'move';
  try{
    sdTake(await sdApi('shifts', {week: sdData.week, ops: [{op: 'set', shift}]}));
    sdError = '';
    sdMoved = back ? null : {week: sdData.week, id, was, to: shift, text: sdMoveText(was, shift)};
    const now = sdData.shifts.find(x => x.id === id), fix = now && sdTone(now) === 'bad';
    if(typeof showToast === 'function') showToast(back ? 'Put back' : fix ? 'Moved · 1 to fix' : 'Moved');
  }catch(err){
    sdError = err.message;
  }
  sdBusy = '';
  sdRender();
}
function sdDragOk(){ return !!sdData && sdScreen === 'week' && sdMode !== 'day' && !sdSheet && !sdBusy && !sdLocked(); }
function sdDragSame(cell){
  const s = sdDrag && (sdData.shifts || []).find(x => x.id === sdDrag.id);
  return !s || (cell.dataset.sdCell === s.date && sdKey(cell.dataset.sdWho) === sdKey(s.name));
}
function sdDragBegin(){
  const d = sdDrag, r = d.chip.getBoundingClientRect();
  d.on = true;
  d.dx = d.x0 - r.left;
  d.dy = d.y0 - r.top;
  const g = d.ghost = d.chip.cloneNode(true);
  g.removeAttribute('data-sd-shift');
  g.classList.add('sd-ghost');
  g.style.width = r.width + 'px';
  document.body.appendChild(g);
  d.chip.classList.add('is-lifted');
  document.documentElement.classList.add('sd-dragging');
  if(d.touch && navigator.vibrate){ try{ navigator.vibrate(10); }catch(e){ /* no buzz on this phone */ } }
  sdDragMove();
  d.tick = requestAnimationFrame(sdDragTick);
}
function sdDragMove(){
  const d = sdDrag;
  d.ghost.style.transform = `translate(${Math.round(d.x - d.dx)}px,${Math.round(d.y - d.dy)}px)`;
  const under = document.elementFromPoint(d.x, d.y);
  const cell = under && under.closest ? under.closest('#builderRoot .sd-cell[data-sd-cell]') : null;
  if(cell === d.cell) return;
  if(d.cell) d.cell.classList.remove('is-drop');
  d.cell = cell;
  if(cell && !sdDragSame(cell)) cell.classList.add('is-drop');
}
// Near an edge the page (or the grid, sideways) scrolls under the shift being carried.
function sdDragTick(){
  const d = sdDrag;
  if(!d || !d.on) return;
  const edge = 70, step = 14, box = document.querySelector('#builderRoot .sd-grid-scroll');
  let moved = false;
  if(d.y < edge){ window.scrollBy(0, -step); moved = true; }
  else if(d.y > window.innerHeight - edge){ window.scrollBy(0, step); moved = true; }
  if(box){
    const r = box.getBoundingClientRect();
    if(d.x > r.right - 40 && box.scrollLeft < box.scrollWidth - box.clientWidth){ box.scrollLeft += step; moved = true; }
    else if(d.x < r.left + 240 && box.scrollLeft > 0){ box.scrollLeft -= step; moved = true; }
  }
  if(moved) sdDragMove();
  d.tick = requestAnimationFrame(sdDragTick);
}
function sdDragEnd(drop){
  const d = sdDrag;
  if(!d) return;
  clearTimeout(d.timer);
  sdDrag = null;
  if(!d.on) return;                 // never picked up: a tap, and the click opens the shift
  cancelAnimationFrame(d.tick);
  d.ghost.remove();
  d.chip.classList.remove('is-lifted');
  if(d.cell) d.cell.classList.remove('is-drop');
  document.documentElement.classList.remove('sd-dragging');
  sdDragJust = Date.now();
  const s = (sdData.shifts || []).find(x => x.id === d.id);
  if(drop && d.cell && s && !(d.cell.dataset.sdCell === s.date && sdKey(d.cell.dataset.sdWho) === sdKey(s.name))) sdMoveShift(d.id, d.cell.dataset.sdWho, d.cell.dataset.sdCell);
}
document.addEventListener('pointerdown', e => {
  if(sdDrag || (e.pointerType === 'mouse' && e.button !== 0) || !e.target.closest) return;
  const chip = e.target.closest('#builderRoot .sd-grid .sd-shift[data-sd-shift]');
  if(!chip || !sdDragOk()) return;
  const d = sdDrag = {id: chip.dataset.sdShift, chip, pid: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, on: false, touch: e.pointerType === 'touch', cell: null, ghost: null, timer: 0, tick: 0};
  if(d.touch) d.timer = setTimeout(() => { if(sdDrag === d) sdDragBegin(); }, SD_DRAG_HOLD);
});
document.addEventListener('pointermove', e => {
  const d = sdDrag;
  if(!d || e.pointerId !== d.pid) return;
  d.x = e.clientX;
  d.y = e.clientY;
  if(!d.on){
    const far = Math.hypot(d.x - d.x0, d.y - d.y0) > (d.touch ? 10 : SD_DRAG_SLOP);
    if(far && d.touch) sdDragEnd(false);          // a swipe before the hold: the page scrolls
    else if(far) sdDragBegin();
    return;
  }
  e.preventDefault();
  sdDragMove();
});
document.addEventListener('pointerup', e => { if(sdDrag && e.pointerId === sdDrag.pid) sdDragEnd(true); });
document.addEventListener('pointercancel', e => { if(sdDrag && e.pointerId === sdDrag.pid) sdDragEnd(false); });
// A finger carrying a shift doesn't scroll the page, and a hold opens no menu.
document.addEventListener('touchmove', e => { if(sdDrag && sdDrag.on && e.cancelable) e.preventDefault(); }, {passive: false});
document.addEventListener('contextmenu', e => { if(sdDrag && sdDrag.touch) e.preventDefault(); });

function sdOpenFlag(i){
  const f = (sdData.flags || [])[i];
  if(!f) return;
  const s = f.shifts.length ? sdData.shifts.find(x => x.id === f.shifts[0]) : null;
  const side = s ? s.side : f.side;
  if(side && sdSide !== 'all') sdSide = sdTabOf(side);            // All shows every side already
  if(s || f.date){ sdDay = s ? s.date : f.date; if(!s) sdMode = 'day'; }
  else if(f.name){
    const p = sdIdx.people.get(sdKey(f.name));
    if(p && !p.shifts.some(sdOnTab)){ const first = p.shifts[0].side; sdSide = first === 'truck' || first === 'office' ? 'other' : first; }
  }
  sdRender();
  if(s) sdEdit(() => sdOpenShift(s.id), s.id);
  else if(!SD_WIDE.matches){ const card = document.querySelector('#builderRoot .sd-main .sd-card'); if(card) card.scrollIntoView({block: 'start'}); }
}

document.addEventListener('click', e => {
  if(e.target.closest('[data-sd-open]')){ if(typeof launchShowTab === 'function') launchShowTab('builder'); window.scrollTo(0, 0); return; }
  const inPage = e.target.closest('#builderRoot'), inSheet = e.target.closest('#builderModal');
  if(!inPage && !inSheet) return;
  if(inPage && Date.now() - sdDragJust < 400 && e.target.closest('.sd-grid')) return;        // the click that ends a drag
  const q = sel => e.target.closest(sel);
  let b;
  if(q('[data-sd-close]')){ sdCloseSheet(); return; }
  if(q('[data-sd-schedule]')){ if(typeof launchShowTab === 'function') launchShowTab('schedule'); window.scrollTo(0, 0); return; }
  if(q('[data-sd-back]')){ if(sdScreen === 'bring') sdBring = null; sdBack(); return; }
  if(q('[data-sd-reload]')){ sdLoad(true); return; }
  if((b = q('[data-sd-step]')) && !b.disabled){ sdWeek = sdAddDays(sdWeek, 7 * +b.dataset.sdStep); sdData = null; sdDay = ''; sdError = ''; sdEditing = ''; sdMoved = null; sdCloseSheet(); sdLoad(false); return; }
  if(!sdData) return;
  if(inSheet && sdSheet && sdSheet.type === 'tools' && q('.sd-tool')) sdCloseSheet();     // a tool picked from the phone's sheet
  if(q('[data-sd-tools]')){ sdSheet = {type: 'tools', error: ''}; sdDrawSheet(); return; }
  if(q('[data-sd-check]')){ const at = document.querySelector('#builderRoot .sd-rail .sd-card, #builderRoot .sd-rail .sd-banner'); if(at) at.scrollIntoView({block: 'start', behavior: 'smooth'}); return; }
  if(q('[data-sd-rules]')){ sdGo('rules'); sdLoadRules(); return; }
  if(q('[data-sd-requests]')){ sdGo('requests'); sqLoadRequests(); return; }
  // Anything that changes a published week first asks to edit it (sdEdit).
  if(q('[data-sd-bring]')){ sdEdit(() => { sdBring = {step: 'pick', error: '', paste: ''}; sdGo('bring'); }); return; }
  if(q('[data-sd-copy]')){ sdEdit(() => { sdSheet = {type: 'copy', error: ''}; sdDrawSheet(); }); return; }
  if(q('[data-sd-edit]')){ sdEdit(() => {}); return; }
  if(q('[data-sd-do-edit]')){ sdStartEdit(); return; }
  if(q('[data-sd-stop-edit]')){ sdEditing = ''; sdRender(); return; }
  if(q('[data-sd-discard]')){ sdSheet = {type: 'discard', error: ''}; sdDrawSheet(); return; }
  if((b = q('[data-sd-do-discard]')) && !b.disabled){ sdDoDiscard(); return; }
  if((b = q('[data-sd-undo]')) && !b.disabled){ if(sdMoved) sdMoveShift(sdMoved.id, sdMoved.was.name, sdMoved.was.date, sdMoved.was); return; }
  if((b = q('[data-sd-publish]')) && !b.disabled){ sdSheet = {type: 'publish', error: ''}; sdDrawSheet(); return; }
  if(q('[data-sd-send]')){
    sdBusy = 'send'; sdRender();
    sdSendToSetUps().then(n => { if(typeof showToast === 'function') showToast(`Set Ups has ${sdPlural(n, 'day')}`); }).catch(() => { sdError = 'Set Ups didn’t take the roster. Try again.'; }).then(() => { sdBusy = ''; sdRender(); });
    return;
  }
  if((b = q('[data-sd-side]'))){ sdSide = b.dataset.sdSide; try{ localStorage.setItem(SD_SIDE_KEY, sdSide); }catch(err){ /* this visit only */ } sdRender(); return; }
  if((b = q('[data-sd-mode]'))){ sdMode = b.dataset.sdMode; sdRender(); return; }
  if((b = q('[data-sd-all]'))){ sdShowAll[b.dataset.sdAll] = true; sdRender(); return; }
  if((b = q('[data-sd-shift]'))){ const id = b.dataset.sdShift; sdEdit(() => sdOpenShift(id), id); return; }
  if((b = q('[data-sd-add]'))){ const name = b.dataset.sdName || '', date = b.dataset.sdDate || ''; sdEdit(() => sdNewShift(name, date)); return; }
  if((b = q('[data-sd-flag]'))){ sdOpenFlag(+b.dataset.sdFlag); return; }
  if((b = q('[data-sd-day]'))){ sdDay = b.dataset.sdDay; sdMode = 'day'; sdRender(); return; }
  // Rules.
  if((b = q('[data-sd-rule-on]')) && !b.disabled){
    const r = sdRules.rules.find(x => x.id === b.dataset.sdRuleOn);
    if(r){ r.on = !r.on; sdRender(); sdSaveRule({rule: r.id, on: r.on}, 'rule'); }
    return;
  }
  if((b = q('[data-sd-val]')) && !b.disabled){
    const [rule, k] = b.dataset.sdVal.split('|');
    const v = sdRules.rules.find(x => x.id === rule).vals.find(x => x.k === k);
    sdSheet = {type: 'val', rule, k, error: '', text: v.type === 'time' ? sdClock(v.v) : v.type === 'monthday' ? `2024-${v.v}` : String(v.v)};
    sdDrawSheet();
    return;
  }
  // Bringing one in.
  if(q('[data-sd-read-paste]')){ sdReadPaste(); return; }
  if(q('[data-sd-from-setups]')){ sdStartBring({layout: 'setups', shifts: sdFromRosters(), unread: [], fileMonday: null, saysLeaders: true, error: ''}, 'the roster in Set Ups'); return; }
  if((b = q('[data-sd-other-week]'))){ sdWeek = b.dataset.sdOtherWeek; sdData = null; sdLoad(false); return; }
  if((b = q('[data-sd-side-for]'))){ const s = sdBring.sides[b.dataset.sdSideFor]; if(s){ s.side = b.dataset.sdTo; s.guessed = true; sdRender(); } return; }
  if((b = q('[data-sd-replace]'))){ sdBring.replace = b.dataset.sdReplace === '1'; sdRender(); return; }
  if((b = q('[data-sd-do-bring]')) && !b.disabled){ sdDoBring(); return; }
  // In a sheet.
  if(!sdSheet) return;
  if((b = q('[data-sd-pick-side]'))){ sdSheet.side = b.dataset.sdPickSide; sdDrawSheet(); return; }
  if((b = q('[data-sd-tog]'))){ sdSheet[b.dataset.sdTog] = !sdSheet[b.dataset.sdTog]; sdDrawSheet(); return; }
  if((b = q('[data-sd-also]'))){
    const iso = b.dataset.sdAlso, at = sdSheet.days.indexOf(iso);
    if(sdSheet.id){ sdSheet.date = iso; sdSheet.days = [iso]; sdSheet.sure = false; sdDrawSheet(); return; }     // a shift already on the week moves to that day
    if(at < 0) sdSheet.days.push(iso); else sdSheet.days.splice(at, 1);
    sdSheet.days.sort();
    sdDrawSheet();
    return;
  }
  if((b = q('[data-sd-save-shift]')) && !b.disabled){ sdSaveShift(); return; }
  if(q('[data-sd-remove]')){ sdRemoveShift(); return; }
  if(q('[data-sd-second]')){ const s = sdSheet; sdNewShift(s.name, s.date, {side: s.side}); return; }
  if((b = q('[data-sd-do-publish]')) && !b.disabled){ sdDoPublish(); return; }
  if((b = q('[data-sd-do-copy]')) && !b.disabled){ sdDoCopy(); return; }
  if((b = q('[data-sd-save-val]')) && !b.disabled){ const r = sdValRead(); if(r.ok) sdSaveRule({rule: sdSheet.rule, vals: {[sdSheet.k]: r.value}}, 'val'); return; }
  if(q('[data-sd-val-default]')){
    const v = sdRules.rules.find(x => x.id === sdSheet.rule).vals.find(x => x.k === sdSheet.k);
    sdSaveRule({rule: sdSheet.rule, vals: {[sdSheet.k]: v.default}}, 'val');
  }
});
document.addEventListener('input', e => {
  const el = e.target;
  if(!el.dataset || !el.dataset.sdF) return;
  if(el.closest('#builderRoot') && sdBring && el.dataset.sdF === 'paste'){ sdBring.paste = el.value; return; }
  if(!sdSheet || !el.closest('#builderModal')) return;
  sdSheet[el.dataset.sdF] = el.value;
  sdSheet.sure = false;
  if(String(sdSheet.type).startsWith('sn')){ if(typeof snSheetInput === 'function') snSheetInput(); return; }
  // Only the words under the boxes and the button change; a redraw would lose the keyboard.
  const sheet = document.querySelector('#builderModal .sheet'), read = sdSheet.type === 'val' ? sdValRead() : sdReadLine();
  const line = sheet.querySelector('#sdRead');
  if(line){ line.textContent = read.text; line.classList.toggle('is-bad', !!read.bad); }
  if(sdSheet.type === 'shift'){
    const brk = sheet.querySelector('#sdBreak'), note = sdBreakNote();
    if(brk){ brk.textContent = note; brk.hidden = !note; }
    const p = sdSheet.name ? sdPerson(sdSheet.name) : null, sub = sheet.querySelector('#sdSheetSub');
    if(sub && !sdSheet.fixedName) sub.textContent = p ? SD_ROLE[p.role] || '' : sdSheet.name.trim().length > 2 ? 'Not on the team list' : '';
    const btn = sheet.querySelector('[data-sd-save-shift]');
    if(btn) btn.disabled = !(read.ok && sdSheet.name.trim() && sdSheet.days.length);
  }else{
    const btn = sheet.querySelector('[data-sd-save-val]');
    if(btn) btn.disabled = !read.ok;
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if(!el.closest || !el.closest('#builderRoot') || !sdBring) return;
  if(el.matches('[data-sd-file]') && el.files && el.files[0]){ sdReadFile(el.files[0]); return; }
  if(el.matches('[data-sd-name-for]')){ const n = sdBring.names[el.dataset.sdNameFor]; if(n) n.to = el.value; }
});
// A file dropped on the box.
['dragover', 'drop'].forEach(type => document.addEventListener(type, e => {
  const zone = e.target.closest && e.target.closest('#builderRoot [data-sd-drop]');
  if(!zone) return;
  e.preventDefault();
  if(type === 'drop' && e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]) sdReadFile(e.dataTransfer.files[0]);
}));
document.addEventListener('keydown', e => {
  if(e.key === 'Escape' && sdDrag){ sdDragEnd(false); return; }
  if(e.key === 'Escape' && sdSheet){ sdCloseSheet(); return; }
  if(e.key === 'Enter' && sdSheet && e.target.matches && e.target.matches('#builderModal input')){
    const btn = document.querySelector('#builderModal [data-sd-save-shift], #builderModal [data-sd-save-val], #builderModal [data-sn-save]');
    if(btn && !btn.disabled){ e.preventDefault(); btn.click(); }
  }
});
if(SD_WIDE.addEventListener) SD_WIDE.addEventListener('change', () => { if(sdOnPage() && !sdTyping()) sdRender(); });
if(SD_ROOM.addEventListener) SD_ROOM.addEventListener('change', () => { if(sdOnPage() && !sdTyping()) sdRender(); });
// The Schedule page may have been drawn before this script ran: give it its way in.
(function(){
  const view = document.getElementById('scheduleView');
  if(view && view.classList.contains('active') && typeof renderTeamSchedule === 'function' && sdShown()) renderTeamSchedule();
})();
