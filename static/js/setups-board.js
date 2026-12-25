// ===== SET UPS BOARD (TIM-41 redesign) =====
// The daypart cards with their spots as rows (setups-sheet.js draws the
// rows). Coach (Nov 30 2026) is the same cards and rows, with each open
// card's game plan on top (Develop, Evaluate and Plan B on its lines, each
// opening its result in a bottom sheet), every row's PEA score, and the
// daypart's breaks and PEAs to do under the rows. Tapping a filled spot in
// Coach opens that person's sheet (their scores and Plan B); an empty one
// opens the usual assign list.
//
// Priority: each slot's number is its place in the daypart's position list
// (#1 = first). With N people on shift, slots #1–N should be filled; an empty
// one in that range is "Needed", and empty slots past it fold away until
// there are extra people.

// Zones, in display order. A slot goes in the first zone whose pattern
// matches its name; everything else is "Extra hands". Tim may regroup these.
// BOH (Tim): three zones — Primary (with Fries), Secondary (with
// Biscuit/Eggs) and Raw (Breaders, Machines, Filters). "Primary/Machines"
// counts as Primary. Prep, Dishes, Floors and Breaks are extra hands.
const SU_ZONES = {
  foh: [
    {key: 'ipos', name: 'iPOS', re: /ipos/i},
    {key: 'bagging', name: 'Bagging', re: /bagg/i},
    {key: 'drinks', name: 'Drinks', re: /drink|lemonade/i},
    {key: 'omd', name: 'OMD', re: /\bomd\b/i},
    {key: 'host', name: 'Host', re: /host|din+ing|restroom|outside/i}
  ],
  boh: [
    {key: 'primary', name: 'Primary', re: /primar|fries/i},
    {key: 'secondary', name: 'Secondary', re: /secondar|biscuit|eggs/i},
    {key: 'raw', name: 'Raw', re: /breader|machines|filters/i}
  ]
};
const SU_EXTRA_ZONE = {key: 'extra', name: 'Extra hands'};

let suSelectedDaypart = {foh: '', boh: ''};   // daypart name per section
// Set up view: every daypart card starts closed; a tap opens one, and any
// number can be open at once so leaders can compare dayparts (Tim, Oct
// 2026). suSelectedDaypart is the one being worked on: the card last tapped.
let suOpenCards = {foh: new Set(), boh: new Set()};
let suCardsTouched = {foh: false, boh: false};   // a card opened or closed by hand this visit (else today's "now" daypart opens itself)
let suAutoOpened = '';                           // the card that opened itself, for renderAllDayparts to scroll to once
let suSelectedDate = '';
let suExpandedZones = new Set();              // zones showing their optional slots
let suSheet = null;                           // {kind: 'develop'|'fill'|'evaluate'|'planb'|'person', slot}

function suShortDaypart(name){
  return name.replace(/\s*\(.*\)\s*$/, '');
}

function suDaypartsFor(section){
  return section === 'foh' ? fohDayparts : bohDayparts;
}

// Today: the daypart on the clock right now. Another day: the one with the
// most people scheduled (usually the peak), else the first.
function suDefaultDaypart(section, date){
  const dayparts = suDaypartsFor(section);
  if(date !== today){
    let best = dayparts[0].name, most = 0;
    dayparts.forEach((dp, i) => { const n = availableForDaypart(date, i, dayparts, section).length; if(n > most){ most = n; best = dp.name; } });
    return best;
  }
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  let pick = dayparts[0].name;
  dayparts.forEach(dp => { if(parseDaypartTimeToMinutes(dp.time) <= mins) pick = dp.name; });
  return pick;
}

function suCurrentDaypart(section, date){
  if(suSelectedDate !== date){
    suSelectedDate = date;
    suSelectedDaypart = {foh: '', boh: ''};
    suOpenCards = {foh: new Set(), boh: new Set()};
    suCardsTouched = {foh: false, boh: false};
    suExpandedZones.clear();
    suSheet = null;
    suTrayPick = null;
  }
  const dayparts = suDaypartsFor(section);
  if(!dayparts.some(d => d.name === suSelectedDaypart[section])) suSelectedDaypart[section] = suDefaultDaypart(section, date);
  const dpIndex = dayparts.findIndex(d => d.name === suSelectedDaypart[section]);
  return {dp: dayparts[dpIndex], dpIndex};
}

// Board names: first name only. When two people share a first name, each
// gets their last-name initials — "Daniel M.", and "Daniel V.C." for a
// two-word last name (Van Cleave). If the initials match too, the full last
// name. A nickname in parentheses is used as the first name. Built from
// everyone on the saved rosters, so a name reads the same every day.
let suNameMap = null;

function suNameParts(full){
  let s = String(full).trim();
  if(s && s === s.toUpperCase()) s = s.toLowerCase().replace(/(^|[\s'-])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  const nick = (s.match(/\(([^)]+)\)/) || [])[1];
  const words = s.replace(/\([^)]*\)/g, ' ').split(/\s+/).filter(Boolean);
  return {first: nick ? nick.trim() : (words[0] || s), last: words.slice(1)};
}

function suBuildNameMap(){
  const all = new Set();
  [fohRoster, bohRoster].forEach(r => Object.values(r).forEach(list => (Array.isArray(list) ? list : []).forEach(p => p && p.name && all.add(p.name.trim()))));
  Object.values(posAssignments).forEach(v => suSplitNames(v).forEach(n => all.add(n)));
  const byFirst = {};
  [...all].forEach(n => { const k = suNameParts(n).first.toLowerCase(); (byFirst[k] = byFirst[k] || new Set()).add(n.toLowerCase()); });
  const fulls = {};
  [...all].forEach(n => { fulls[n.toLowerCase()] = n; });
  const map = {};
  Object.values(byFirst).forEach(group=>{
    const names = [...group].map(k => fulls[k]);
    if(names.length === 1){ map[names[0].toLowerCase()] = suNameParts(names[0]).first; return; }
    const withInitials = names.map(n => { const p = suNameParts(n); return {n, p, label: p.last.length ? `${p.first} ${p.last.map(w => w[0].toUpperCase() + '.').join('')}` : p.first}; });
    withInitials.forEach(x=>{
      const clash = withInitials.filter(y => y.label === x.label).length > 1;
      map[x.n.toLowerCase()] = clash && x.p.last.length ? `${x.p.first} ${x.p.last.join(' ')}` : x.label;
    });
  });
  return map;
}

function suDisplayName(full){
  if(!full) return '';
  if(!suNameMap) suNameMap = suBuildNameMap();
  return suNameMap[String(full).trim().toLowerCase()] || suNameParts(full).first;
}

function suInitials(name){
  const parts = String(name).replace(/\(.*?\)/g, ' ').split(/[\s,]+/).filter(Boolean);
  return ((parts[0] || '?')[0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

// Everything the board needs for one daypart, computed once per render.
function suDaypartModel(section, date, dp, dpIndex){
  const posMap = section === 'foh' ? fohPositions : bohPositions;
  const slots = posMap[dp.name] || [];
  const key = suEvalKey(section, date, dp.name);
  const onShift = availableForDaypart(date, dpIndex, suDaypartsFor(section), section);
  const timing = suDaypartTiming(section, date, dpIndex);
  const strength = peaStrengthByPerson();
  const peaNames = Object.keys(strength);
  const dev = setupDevelopResults[key];
  const devNames = new Set(dev ? dev.result.picks.map(p => p.name.toLowerCase()) : []);

  const tiles = slots.map((slot, i)=>{
    const names = suSplitNames(posAssignments[key + '||' + slot]);
    const positions = peaPositionsForSlot(section, slot);
    const first = names[0] || null;
    const peaName = first && peaNames.length ? peaMatchName(first, peaNames) : null;
    const person = peaName ? strength[peaName] : null;
    const cell = person ? positions.map(p => person.positions[p]).filter(Boolean).sort((a, b) => b.avg - a.avg)[0] || null : null;
    return {
      slot, rank: i + 1, names, positions, cell,
      tier: !first ? 'open' : !positions.length ? 'na' : cell ? cell.tier.key : 'unrated',
      develop: first ? devNames.has(first.toLowerCase()) : false,
      newHire: first && typeof nhNewHireOn === 'function' ? nhNewHireOn(section, date, first) : null,   // new-hires.js
      planTag: first && typeof nhPlanTagHtml === 'function' ? nhPlanTagHtml(section, date, first, slot, 'row') : '',   // off their training plan
      pair: typeof nhPairNoteHtml === 'function' ? nhPairNoteHtml(section, date, dpIndex, key, names) : '',   // a new hire and their trainer
      trainer: typeof nhTrainerRow === 'function' ? nhTrainerRow(section, date, dpIndex, key, names) : null,
      flagged: !!posVacancyFlags[key + '||' + slot],
      off: typeof rosterIsOff === 'function' && names.some(n => rosterIsOff(date, section, n)),   // off today, still placed
      unsched: suOffSchedule(section, date, timing, names),   // placed, not on the schedule this daypart (setup-rules.js)
      notes: posNotesFor(key + '||' + slot).length,
      timeNote: suSlotTimeNote(timing, names),
      coming: suNotHereYet(section, date, dp, timing, names)
    };
  });
  // A mid-daypart handoff pair shares one spot, so it counts once.
  // A trainer on their new hire's spot shares it too (new-hires.js).
  const shadowing = typeof nhShadowing === 'function' ? nhShadowing(section, date, dpIndex, key) : [];
  const shadowLo = new Set(shadowing.map(n => n.trim().toLowerCase()));
  const sharing = onShift.filter(p => shadowLo.has(p.name.trim().toLowerCase())).length;
  const headcount = Math.max(0, (timing.people.length ? timing.effective : onShift.length) - sharing);
  tiles.forEach(t => { t.needed = !t.names.length && headcount > 0 && t.rank <= headcount; });

  const zoneDefs = SU_ZONES[section] || [];
  const zones = [...zoneDefs, SU_EXTRA_ZONE].map(z => ({...z, tiles: []}));
  tiles.forEach(t=>{
    const i = zoneDefs.findIndex(z => z.re.test(t.slot));
    zones[i === -1 ? zones.length - 1 : i].tiles.push(t);
  });

  const placed = new Set(tiles.flatMap(t => t.names.map(n => n.toLowerCase())));
  suSplitNames(posAssignments[key + '||' + SU_LEAD_CAPTAIN]).forEach(n => placed.add(n.toLowerCase()));
  shadowLo.forEach(n => placed.add(n));
  tiles.forEach(t => { t.leaderRole = t.names.length ? suLeaderRole(section, date, t.names[0], strength) : null; });
  const unplaced = onShift.filter(p => !placed.has(p.name.trim().toLowerCase())).map(p => p.name);
  const filled = tiles.filter(t => t.names.length).length;
  return {key, tiles, zones: zones.filter(z => z.tiles.length), headcount, onShift: onShift.length, timing, unplaced, filled};
}

// ----- Pieces -----

// The banner's count: spots assigned / people on shift ("9/10"), red while
// a spot up to the headcount is still empty, "3 placed" with no roster, or
// "—". For a while in Oct 2026 it read "3 open" instead; Tim asked for the
// assigned / available count back (Oct 27).
function suDaypartOpenCount(section, date, dp, i){
  const posMap = section === 'foh' ? fohPositions : bohPositions;
  const key = suEvalKey(section, date, dp.name);
  const slots = posMap[dp.name] || [];
  // A spot held only by someone who's off today, or not on the schedule
  // this daypart (suOffSchedule), is as good as open.
  const timing = suDaypartTiming(section, date, i);
  const held = s => {
    const v = posAssignments[key + '||' + s];
    if(!v) return false;
    const names = suSplitNames(v);
    if(typeof rosterIsOff === 'function' && names.every(n => rosterIsOff(date, section, n))) return false;
    const away = suOffSchedule(section, date, timing, names);
    return !(away && away.length === names.length);
  };
  // A trainer on their new hire's spot is assigned too: they count with the
  // filled, and the two need one spot between them (new-hires.js).
  const sharing = typeof nhShadowing === 'function' ? nhShadowing(section, date, i, key).length : 0;
  const filled = slots.filter(held).length + sharing;
  const onShift = timing.effective;
  const open = slots.slice(0, Math.max(0, onShift - sharing)).filter(s => !held(s)).length;
  return {filled, onShift, open};
}
function suDaypartFillText(section, date, dp, i, count){
  const {filled, onShift, open} = count || suDaypartOpenCount(section, date, dp, i);
  // Spots assigned / people on shift (Tim, Oct 27 2026: back from "1 open"):
  // red while a spot up to the headcount is still empty (suDaypartFillHtml).
  return onShift ? `${filled}/${onShift}` : filled ? `${filled} placed${esLine('N placed', filled)}` : '—';
}
// Red only while it can still be acted on: a daypart already over (earlier
// today, or any daypart of a past day) shows its open count in grey.
function suDaypartFillHtml(section, date, dp, i){
  const count = suDaypartOpenCount(section, date, dp, i);
  const full = count.onShift && !count.open && count.filled >= count.onShift;   // every spot placed: green
  return `<span class="su-dp-fill ${count.open && !suDaypartIsOver(section, date, dp) ? 'is-short' : full ? 'is-full' : ''}">${suDaypartFillText(section, date, dp, i, count)}</span>`;
}

// Where this daypart sits against the clock: its index and today's.
function suDaypartClock(section, date, dp){
  const dayparts = suDaypartsFor(section);
  return {i: dayparts.findIndex(d => d.name === dp.name), nowIdx: date === today ? dayparts.findIndex(d => d.name === suDefaultDaypart(section, date)) : -1};
}
function suDaypartIsOver(section, date, dp){
  if(date < today) return true;
  const {i, nowIdx} = suDaypartClock(section, date, dp);
  return date === today && i < nowIdx;
}

// "Lead: choose" presses only where it's pressing: today's daypart on the
// clock and the next one. Dayparts already over, later ones and other days
// keep it grey (still a tap away), so a day being planned isn't six red
// labels (Oct 2026).
function suLeadIsPressing(section, date, dp){
  if(date !== today) return false;
  const {i, nowIdx} = suDaypartClock(section, date, dp);
  return i >= nowIdx && i <= nowIdx + 1;
}

// Each daypart's sky: a soft gradient and a small scene. East is on the
// left: the sun rises there at Early Breakfast, is overhead by Lunch, and
// sinks to the right (west) through the Afternoon; then a moon and stars for
// Dinner and Close.
// A daypart's start hour on the 24-hour clock, from the hub's own lists
// (Close's "8:00" is 20:00); null for a name that isn't one of them.
function suDaypartStartHour(name){
  const dp = [...fohDayparts, ...bohDayparts].find(d => d.name === name);
  if(!dp) return null;
  const [h, m] = String(dp.time).split(':').map(Number);
  return h + (m || 0) / 60;
}
function suDaypartSky(name){
  const h = suDaypartStartHour(name);
  if(h !== null) return h < 8 ? 'dawn' : h < 10.5 ? 'morning' : h < 14 ? 'midday' : h < 17 ? 'afternoon' : h < 20 ? 'dusk' : 'night';
  const n = name.toLowerCase();
  return /early/.test(n) ? 'dawn' : /breakfast/.test(n) ? 'morning' : /lunch|transition/.test(n) ? 'midday'
    : /afternoon|mid/.test(n) ? 'afternoon' : /dinner/.test(n) ? 'dusk' : /clos|night/.test(n) ? 'night' : 'midday';
}

// A class per daypart on its banner (and on the Zone Reset handoff it hands
// off from). Banners are all one color; Close uses it for a dark moon badge.
function suDaypartColor(name){
  const n = name.toLowerCase();
  return /early/.test(n) ? 'eb' : /breakfast/.test(n) ? 'b' : /lunch/.test(n) ? 'l' : /transition/.test(n) ? 't'
    : /afternoon|mid/.test(n) ? 'a' : /dinner/.test(n) ? 'd' : /clos|night/.test(n) ? 'c' : 'l';
}

function suSkyArt(sky){
  const sun = (cx, cy, r, rays) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#F4A73A"/>` + (rays ? [0, 45, 90, 135, 180, 225, 270, 315].map(a=>{
    const t = a * Math.PI / 180, x1 = cx + Math.cos(t) * (r + 2), y1 = cy + Math.sin(t) * (r + 2), x2 = cx + Math.cos(t) * (r + 4.5), y2 = cy + Math.sin(t) * (r + 4.5);
    return `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="#F4A73A" stroke-width="1.6" stroke-linecap="round"/>`;
  }).join('') : '');
  const horizon = '<line x1="2" y1="22" x2="34" y2="22" stroke="#C9A27A" stroke-width="1.5" stroke-linecap="round" opacity="0.7"/>';
  const star = (x, y, s, c) => `<path d="M${x} ${y - s}L${x + s * 0.3} ${y - s * 0.3}L${x + s} ${y}L${x + s * 0.3} ${y + s * 0.3}L${x} ${y + s}L${x - s * 0.3} ${y + s * 0.3}L${x - s} ${y}L${x - s * 0.3} ${y - s * 0.3}Z" fill="${c}"/>`;
  // Crescent: the left half of a circle, closed by a flatter arc back up.
  const moon = (cx, cy, r, c) => `<path d="M${cx} ${cy - r}A${r} ${r} 0 1 0 ${cx} ${cy + r}A${r * 1.35} ${r * 1.35} 0 0 1 ${cx} ${cy - r}Z" fill="${c}"/>`;
  const art = {
    dawn: `<path d="M4 22A6 6 0 0 1 16 22Z" fill="#F4A73A"/>` + horizon,
    morning: sun(12, 14, 4.5, true) + horizon,
    midday: sun(18, 10, 5, true),
    afternoon: sun(25, 14, 4.5, true) + horizon,
    dusk: moon(19, 13, 8, '#8C6FC9') + star(29, 6, 2.6, '#8C6FC9'),
    night: moon(17, 13, 8, '#F6E7A6') + star(28, 6, 2.4, '#F6E7A6') + star(32, 16, 1.6, '#F6E7A6') + star(25, 21, 1.3, '#F6E7A6')
  }[sky];
  return `<svg viewBox="0 0 36 26" width="36" height="26" aria-hidden="true">${art}</svg>`;
}

// Set up view: every daypart as a card down the page, one open at a time
// (the selected daypart, which every tool and pop-up works on). Tap a card
// to open it; tap the open one to close it. The banner carries the daypart,
// how full it is, the day type and (FOH) the Lead Captain; the open one adds
// Fill when spots are open. The body is just the positions.
// Fill is off in the simplified (launch) view for now: leaders build set ups
// by hand until the fill rules are reworked. The full site keeps it.
function suFillAvailable(){
  return !(typeof launchIsOn === 'function' && launchIsOn());
}

// Know the Numbers for the daypart, as a short line on the card: projected
// sales, the productivity goal, and any special event; once actual sales
// are typed, the actual and how far off projection. Nothing when none are
// entered.
// The store's events (events.js) that run during this daypart, as chips on
// its banner: Free Breakfast Tuesday on Breakfast, the Friday drive thru
// push on Lunch, Family Night on Dinner. All-day ones sit above the cards.
// Managers only while the Calendar is (evCalendarShown).
function suEventsLineHtml(section, date, dp, i){
  if(typeof eventsInWindow !== 'function' || i < 0 || !evCalendarShown()) return '';
  const {startMin, endMin} = daypartTimeWindow(suDaypartsFor(section), i);
  // The ones counting for Know the Numbers are on the numbers line already.
  // All-day events (a promotion, a sampling day) belong to every daypart, so
  // they're here too, not in a row of pills over the cards (Tim, Oct 26 2026).
  const list = [...(typeof eventsAllDay === 'function' ? eventsAllDay(date) : []), ...eventsInWindow(date, startMin, endMin)].filter(ev => !evCountsForNumbers(ev));
  return list.length ? `<div class="su-dp-events">${list.map(eventChipHtml).join('')}</div>` : '';
}

// The row under the status line: "2 spots to fix" when someone off today
// is still placed (roster-changes.js), and on a phone the FOH/BOH switch.
// Nothing else: the day's events are on the daypart cards, and the list of
// every shift change is gone (Tim, Oct 26 2026: duplicate information,
// "can't decipher the information at one glance").
// On a phone the FOH/BOH switch sits at the end of this row, big enough to
// hit without aiming (Tim, Oct 26 2026: "I want to be able to click it with
// less precision"); a tap anywhere on it flips the side. Wider screens keep
// it in the day strip (theme-cfa.css hides one or the other).
function suSideSwitchHtml(section){
  const boh = section === 'boh';
  return `<button type="button" class="su-side-switch ${boh ? 'is-boh' : ''}" role="switch" aria-checked="${boh}" aria-label="Kitchen side (BOH)" data-su-side>
      <span class="su-side-knob" aria-hidden="true"></span>
      <span class="su-side-opt ${boh ? '' : 'is-on'}">FOH<i>Frente</i></span>
      <span class="su-side-opt ${boh ? 'is-on' : ''}">BOH<i>Atrás</i></span>
    </button>`;
}

function suChipsRowHtml(section, date){
  const fix = typeof rosterFixChipHtml === 'function' ? rosterFixChipHtml(section, date) : '';
  // Directors and the Admin Team: arrange the positions (positions-editor.js).
  const edit = typeof posEditChipHtml === 'function' ? posEditChipHtml() : '';
  return `<div class="su-chips-line">${fix}${edit}${suSideSwitchHtml(section)}</div>`;
}

// A daypart's numbers, as text: {sales, goal, actual, off, ev}.
function suNumbersParts(date, dp){
  const n = getNumbersForDaypart(date, dp) || {};
  const money = v => { const x = parseMoney(v); return x == null ? '' : x >= 10000 ? `$${(x / 1000).toFixed(1)}k` : `$${Math.round(x).toLocaleString('en-US')}`; };
  const ev = typeof knSpecialEventsText === 'function' ? knSpecialEventsText(n.specialEvents, date, dp) : String(n.specialEvents || '').trim();
  const sales = money(n.projectedSales), goal = money(n.productivityGoal);
  const actual = money(n.actualSales), vs = knVersus(n.actualSales, n.projectedSales);
  const off = vs && vs.pct !== null ? ` <span class="su-dp-vs ${vs.diff >= 0 ? 'is-up' : 'is-down'}">${vs.pct < 0 ? '−' : '+'}${Math.abs(vs.pct).toFixed(1)}%</span>` : '';
  return {sales, goal, actual, off, ev};
}

// A closed card's second line: the Lead (tap to pick), then the numbers.
function suDaypartBriefHtml(section, date, dp){
  const {sales, goal} = suNumbersParts(date, dp);
  const lead = section === 'foh' ? posAssignments[suEvalKey(section, date, dp.name) + '||' + SU_LEAD_CAPTAIN] : '';
  const leadHtml = section !== 'foh' ? ''
    : suCanChooseLead() ? `<button type="button" class="su-dp-brief-lead ${lead ? '' : 'is-none'} ${!lead && !suLeadIsPressing(section, date, dp) ? 'is-quiet' : ''}" data-su-lead-open="1" data-su-lead-dp="${escapeHtml(dp.name)}">${lead ? `Lead: ${escapeHtml(suDisplayName(lead))}` : 'Lead: choose'}</button>`
    : lead ? `<span class="su-dp-brief-lead is-static">Lead: ${escapeHtml(suDisplayName(lead))}</span>` : '';
  const nums = [sales ? `<span><b>${escapeHtml(sales)}</b> projected${esHtml('projected')}</span>` : '', goal ? `<span><b>${escapeHtml(goal)}</b>/labor hr${esHtml('per labor hour')}</span>` : ''].filter(Boolean);
  if(!leadHtml && !nums.length) return '';
  return `<div class="su-dp-brief" data-su-dp-toggle="${escapeHtml(dp.name)}">${[leadHtml, ...nums].filter(Boolean).join('<i class="su-dp-brief-dot" aria-hidden="true">·</i>')}</div>`;
}

function suNumbersLineHtml(date, dp, pill){
  const {sales, goal, actual, off, ev} = suNumbersParts(date, dp);
  if(!sales && !goal && !ev && !actual) return '';
  // Team Leads and up: the daypart's goals in full on Know the Numbers (kn-page.js).
  const n = typeof knDaypartOf === 'function' ? knDaypartOf(dp) : null;
  const more = goal && n && typeof knPageShown === 'function' && knPageShown()
    ? `<button type="button" class="su-dp-kn" data-launch-go="knownumbers" data-kn-open="${escapeHtml(n.name.replace(/\s*\(.*$/, ''))}" data-kn-date="${escapeHtml(date)}">Goals${esHtml('Goals')}</button>` : '';
  // The events sit on a line of their own under the numbers and wrap, each
  // title kept whole where it fits, so a long one is never cut off (Tim,
  // Nov 23 2026).
  const evs = ev ? ev.split(' · ').filter(Boolean) : [];
  const evHtml = evs.length ? `<span class="su-dp-num is-event">${evs.map((t, k) => `<span class="su-dp-ev">${escapeHtml(t)}${k < evs.length - 1 ? ' ·' : ''}</span>`).join(' ')}</span>` : '';
  return `<div class="su-dp-nums"${pill ? '' : ` data-su-dp-toggle="${escapeHtml(dp.name)}"`}>${sales ? `<span class="su-dp-num"><b>${escapeHtml(sales)}</b> projected${esHtml('projected')}</span>` : ''}${actual ? `<span class="su-dp-num"><b>${escapeHtml(actual)}</b> actual${esHtml('actual')}${off}</span>` : ''}${goal ? `<span class="su-dp-num"><b>${escapeHtml(goal)}</b>/labor hr${esHtml('per labor hour')}</span>` : ''}${more}${evHtml}</div>`;
}

// ----- Layout: daypart pills (Oct 2026) or the stacked cards -----
// 'pills': a row of daypart pills across the top, the chosen daypart's card
// below it (always open), with a tray of who's on shift and not placed yet:
// tap a name, then a spot. 'cards': every daypart as a card down the page,
// one open at a time (the layout before). Tim is trying the pills; to go
// back, set this to 'cards'. Nothing about the set up's data differs between
// the two: both read and write the same posAssignments.
const SU_LAYOUT = 'cards';

// Every open card gets its own spots, worked out for its own daypart. On
// today, until someone opens or closes a card, the daypart on the clock
// opens by itself (Tim, Oct 18 2026). The tier key shows once, under the
// cards, when any is open.
// Today the cards start at the daypart on the clock, and the ones already
// over move to the bottom under "Earlier today" (Tim, Oct 23 2026: what's
// needed now first, the earlier ones still a scroll away).
let suNowDaypart = {foh: null, boh: null};   // the daypart on the clock at the last draw, today
function suDaypartCardsHtml(section, date){
  const open = suOpenCards[section];
  if(date === today && !open.size && !suCardsTouched[section]){
    const now = suDefaultDaypart(section, date);
    open.add(now);
    suSelectedDaypart[section] = now;
    suAutoOpened = now;
  }
  const card = (dp, i) => {
    if(!open.has(dp.name)) return suDaypartCardHtml(section, date, dp, i, false, '', null, false);
    const m = suDaypartModel(section, date, dp, i);
    // Coach (Nov 30 2026): the same card and rows, with the daypart's game
    // plan on top and each row's score; nothing moves between the views.
    const body = suMode === 'coach'
      ? suGamePlanHtml(section, date, dp, i, m) + suSheetViewHtml(section, date, dp, i, m) + suBreaksCardHtml(section, date, i) + suPeaTodoHtml(section, date, dp)
      : suSheetViewHtml(section, date, dp, i, m);
    return suDaypartCardHtml(section, date, dp, i, true, body, m, false);
  };
  const dayparts = suDaypartsFor(section);
  const nowIdx = date === today ? Math.max(0, dayparts.findIndex(dp => dp.name === suDefaultDaypart(section, date))) : 0;
  suNowDaypart[section] = date === today ? dayparts[nowIdx].name : null;
  const ahead = dayparts.map((dp, i) => [dp, i]).filter(([, i]) => i >= nowIdx);
  const earlier = dayparts.map((dp, i) => [dp, i]).filter(([, i]) => i < nowIdx);
  const cards = ahead.map(([dp, i]) => card(dp, i)).join('')
    + (earlier.length ? `<div class="su-dp-earlier" role="separator"><span>Earlier today${esHtml('Earlier today')}</span></div>${earlier.map(([dp, i]) => card(dp, i)).join('')}` : '');
  return `<div class="su-dp-list">${cards}</div>${open.size && typeof suTierKeyHtml === 'function' ? suTierKeyHtml() : ''}`;
}

// The pills: each daypart with how full it is; the chosen one in navy.
function suDaypartPillsHtml(section, date, current){
  return `<nav class="su-dpp" role="tablist" aria-label="Daypart">${suDaypartsFor(section).map((dp, i)=>{
    const active = dp.name === current;
    const count = suDaypartOpenCount(section, date, dp, i);
    const fill = suDaypartFillText(section, date, dp, i, count);
    const done = count.onShift && !count.open;
    return `<button type="button" role="tab" aria-selected="${active}" class="su-dpp-pill ${active ? 'active' : ''}" data-su-daypart="${escapeHtml(dp.name)}">
      <span class="su-dpp-name">${escapeHtml(suShortDaypart(dp.name))}${esSpan(esDaypart(dp.name), true)}</span>
      <span class="su-dpp-count ${done ? 'is-done' : ''}">${escapeHtml(fill)}</span>
    </button>`;
  }).join('')}</nav>`;
}

// The tray: who's on shift this daypart and not in a spot yet (handoff
// partners and the Lead Captain count as placed). Tap a name to pick it,
// then an open spot; tap it again to put it down.
let suTrayPick = null;   // {key: daypart key, name}
function suTrayHtml(section, date, dp, m){
  if(!m.onShift) return '';
  const pick = suTrayPick && suTrayPick.key === m.key ? suTrayPick.name : null;
  const hint = pick ? `Now tap a spot for ${suDisplayName(pick)}${esLine('Now tap a spot for NAME', suDisplayName(pick))}` : `Tap a name, then a spot${esLine('Tap a name, then a spot')}`;
  const pills = m.unplaced.map(name => {
    const t = suTimingFor(m.timing, name);
    const out = t && t.leaves === null && t.arrives === null && t.out !== null && t.out !== undefined;
    const when = t && t.arrives !== null ? `in ${suClock(t.arrives)}` : t && t.leaves !== null ? `till ${suClock(t.leaves)}` : out ? `till ${suClock(t.out)}` : '';
    const on = pick === name;
    return `<button type="button" class="su-tray-pill ${on ? 'active' : ''}" aria-pressed="${on}" data-su-tray="${escapeHtml(name)}">${escapeHtml(suDisplayName(name))}${when ? `<span class="su-tray-when ${out ? 'is-out' : ''}">${out ? SU_ICON_OUT : ''}${escapeHtml(when)}</span>` : ''}</button>`;
  }).join('');
  return `<section class="su-tray" aria-label="Not placed yet">
      <div class="su-tray-head"><h3>Not placed yet${esHtml('Not placed yet')}</h3>${m.unplaced.length ? `<span>${hint}</span>` : ''}</div>
      ${m.unplaced.length ? `<div class="su-tray-pills">${pills}</div>` : `<p class="su-tray-done">Everyone on shift is placed.${esLine('Everyone on shift is placed.')}</p>`}
    </section>`;
}

// One daypart's card. `pill`: the pills layout, where the card stays open
// and its banner doesn't toggle.
function suDaypartCardHtml(section, date, dp, i, open, openHtml, m, pill){
    const toggle = pill ? '' : ` data-su-dp-toggle="${escapeHtml(dp.name)}"`;
    const time = (dp.name.match(/\(([^)]*)\)/) || [])[1] || '';
    const lead = section === 'foh' ? posAssignments[suEvalKey(section, date, dp.name) + '||' + SU_LEAD_CAPTAIN] : '';
    // Only the Lead Captain's name opens the Lead picker; the rest of the
    // banner opens and closes the card. Just the name: the spot they also
    // work is on its own row below (Tim dropped the "· iPOS 1" label).
    const leadBtn = section !== 'foh' ? ''
      : suCanChooseLead() ? `<span class="su-dp-k">Lead</span><button type="button" class="su-dp-lead" data-su-lead-open="1" data-su-lead-dp="${escapeHtml(dp.name)}">${lead ? `<b>${escapeHtml(suDisplayName(lead))}</b>` : '<em>Choose</em>'}</button>`
      : `<span class="su-dp-k">Lead</span><span class="su-dp-lead is-static">${lead ? `<b>${escapeHtml(suDisplayName(lead))}</b>` : '<em>Not set</em>'}</span>`;
    // Spots to fill: needed ones, and ones held by someone who's off today or
    // not on the schedule this daypart (Fill refills those).
    const needed = open && m ? m.tiles.filter(x => x.needed || ((x.off || (x.unsched && x.unsched.length === x.names.length)) && (!m.headcount || x.rank <= m.headcount))).length : 0;
    const fillBtn = needed && m.unplaced.length && suFillAvailable() ? `<button type="button" class="su-dp-fillbtn" data-su-tool="fill">Fill ${needed} open${esLine('Fill N open', needed)}</button>` : '';
    const sky = suDaypartSky(dp.name);
    // Today's daypart on the clock wears a NOW tag (red, like Zone Reset's).
    const isNow = date === today && suDefaultDaypart(section, date) === dp.name;
    const headInner = `
          <span class="su-dp-art">${suSkyArt(sky)}</span>
          <span class="su-dp-name">${escapeHtml(suShortDaypart(dp.name))}${time ? ` <span class="su-dp-time">${escapeHtml(time)}</span>` : ''}${isNow ? '<span class="su-dp-now">now</span>' : ''}${esSpan(esDaypart(dp.name), true)}</span>
          ${suDaypartFillHtml(section, date, dp, i)}`;
    // A closed card is two lines: the head, then a brief (Lead, numbers).
    // Open, the banner carries the numbers line, the events and the Lead
    // and Fill buttons as before.
    return `<section class="su-dp su-col-${suDaypartColor(dp.name)} ${open ? 'is-open' : ''} ${pill ? 'is-pill' : ''} ${isNow ? 'is-now' : ''}" data-su-card="${escapeHtml(dp.name)}" aria-label="${escapeHtml(suShortDaypart(dp.name))}">
      <div class="su-dp-banner">
        ${pill ? `<div class="su-dp-head">${headInner}</div>` : `<button type="button" class="su-dp-head"${toggle} aria-expanded="${open}">${headInner}
          <span class="su-dp-chev" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>
        </button>`}
        ${open || pill ? suNumbersLineHtml(date, dp, pill) : ''}
        ${open || pill ? suEventsLineHtml(section, date, dp, i) : ''}
        ${(open || pill) && (leadBtn || fillBtn) ? `<div class="su-dp-sub"${toggle}>${leadBtn}${fillBtn}</div>` : ''}
        ${!open && !pill ? suDaypartBriefHtml(section, date, dp) : ''}
      </div>
      ${open ? `<div class="su-dp-body">${openHtml}</div>` : ''}
    </section>`;
}

function suGamePlanHtml(section, date, dp, dpIndex, m){
  const t = suDayType(section, date, dp);
  const nums = getNumbersForDaypart(date, dp) || {};
  const specials = typeof knSpecialEventsText === 'function' ? knSpecialEventsText(nums.specialEvents, date, dp) : (nums.specialEvents || '');
  // Sales and the goal are on the card's own line just above.
  const facts = [specials, `${m.onShift} on shift`, m.timing.pairs.length ? `${m.timing.pairs.length} handoff${m.timing.pairs.length === 1 ? '' : 's'} = ${m.headcount} spots` : ''].filter(Boolean);

  const dev = setupDevelopResults[m.key];
  const devStale = dev && dev.signature !== suDevelopSignature(section, date, dp, dpIndex);
  const pick = dev && dev.result.picks[0];
  const devText = !dev ? 'Pick who to grow this shift.'
    : pick ? `${suDisplayName(pick.name)}${pick.target ? ` on ${pick.target.pos}` : ''}${pick.pair ? `, with ${suDisplayName(pick.pair.name)}` : ''}${dev.result.picks.length > 1 ? ` · +${dev.result.picks.length - 1} more` : ''}`
    : dev.result.room ? 'Nobody needs a development focus right now.' : 'No room to develop this daypart.';

  const ev = setupEvaluations[m.key];
  const evStale = ev && ev.signature !== suSetupSignature(section, date, dp.name);
  const risk = ev && ev.result.risks[0];
  const watchText = !ev ? 'Check the set up for risks.' : risk ? `${risk.name} ${risk.text}${ev.result.risks.length > 1 ? ` · +${ev.result.risks.length - 1} more` : ''}` : 'No risks in this set up.';

  const needed = m.tiles.filter(x => x.needed);
  const openText = needed.length
    ? `${needed.slice(0, 3).map(x => `${x.slot} (#${x.rank})`).join(', ')}${needed.length > 3 ? ` +${needed.length - 3}` : ''}${m.unplaced.length ? `, ${m.unplaced.slice(0, 3).map(suDisplayName).join(', ')} ${m.unplaced.length === 1 ? 'is' : 'are'} on shift, not placed` : ''}`
    : m.unplaced.length ? `All priority spots filled · not placed: ${m.unplaced.slice(0, 4).map(suDisplayName).join(', ')}` : m.headcount ? 'Every priority spot is filled.' : 'No roster for this daypart yet.';

  return `
    <section class="su-plan" aria-label="Game plan">
      <div class="su-plan-head">
        <h2>Game plan${esHtml('Game plan')}</h2>
        <button type="button" class="su-daytype-btn su-${t.type}" data-su-toggle-daytype="${t.type === 'game' ? 'practice' : 'game'}" title="${escapeHtml(t.overridden ? 'Set by a leader, tap to switch' : (t.reasons.length ? 'Auto: ' + t.reasons.join(' + ') : 'Auto: weekday, no event or high numbers') + ', tap to switch')}">${t.type === 'game' ? 'Game Day' : 'Practice Day'}${esLine(t.type === 'game' ? 'Game Day' : 'Practice Day')}</button>
      </div>
      <div class="su-plan-facts">${facts.map(escapeHtml).join(' · ')}</div>
      ${suStrengthHtml(m)}
      <div class="su-plan-lines">
        ${section === 'foh' ? suLeadCaptainLineHtml(date, dp) : ''}
        <div class="su-plan-line"><span class="su-plan-tag is-dev">Develop${esLine('Develop')}</span><span>${escapeHtml(devText)}${!dev ? esLine('Pick who to grow this shift.') : ''}${devStale ? ' <em>· out of date</em>' : ''}</span>${suPlanToolHtml('develop', 'Develop' + esLine('Develop'))}</div>
        <div class="su-plan-line"><span class="su-plan-tag is-watch">Watch${esLine('Watch')}</span><span>${escapeHtml(watchText)}${!ev ? esLine('Check the set up for risks.') : ''}${evStale ? ' <em>· out of date</em>' : ''}</span>${suPlanToolHtml('evaluate', 'Evaluate' + esLine('Evaluate'))}</div>
        <div class="su-plan-line"><span class="su-plan-tag is-dev">Plan B</span><span>Who to send if someone falls behind.${esLine('Who to send if someone falls behind.')}</span>${suPlanToolHtml('planb', 'Plan B')}</div>
        ${suChangesLineHtml(m)}
        <div class="su-plan-line su-plan-open"><span class="su-plan-tag is-open">Open${esLine('Open spots')}</span><span>${escapeHtml(openText)}</span></div>
      </div>
    </section>`;
}

// People arriving or leaving part-way through the daypart, and the handoffs
// that keep their spots covered. "Split" writes the ready handoffs into the
// leavers' spots.
function suSplitsReady(m){
  const lo = s => s.trim().toLowerCase();
  const placed = new Set(m.tiles.flatMap(t => t.names.map(lo)));
  return m.timing.pairs.map(pr => ({pr, tile: m.tiles.find(t => t.names.length === 1 && lo(t.names[0]) === lo(pr.out))}))
    .filter(x => x.tile && !placed.has(lo(x.pr.in)));
}

function suChangesLineHtml(m){
  const t = m.timing;
  if(!t.pairs.length && !t.arrivals.length && !t.leavers.length) return '';
  const first = suDisplayName;
  const bits = [
    ...t.pairs.map(p => `${first(p.out)} → ${first(p.in)} @ ${suClock(p.at)}${p.gap > 5 ? ` (${first(p.in)} in ${suClock(p.arrives)})` : ''}`),
    ...t.leavers.map(p => `${first(p.name)} leaves ${suClock(p.leaves)}`),
    ...t.arrivals.map(p => `${first(p.name)} arrives ${suClock(p.arrives)}`)
  ];
  const ready = suSplitsReady(m);
  return `<div class="su-plan-line"><span class="su-plan-tag is-watch">Changes${esLine('Changes')}</span><span>${escapeHtml(bits.join(' · '))}</span>${ready.length ? `<button type="button" class="su-plan-link" data-su-apply-splits="1">Split ${ready.length}</button>` : ''}</div>`;
}

// The coaching tools sit on their own lines of the game plan card (Nov 30
// 2026): the floating bar they used to have was a second bar over the tab
// bar on a phone, and covered the tiles.
function suPlanToolHtml(kind, label){
  return `<button type="button" class="su-plan-link ${suSheet && suSheet.kind === kind ? 'active' : ''}" data-su-tool="${kind}">${label}</button>`;
}

// ----- Sheets -----

// `head`: a sheet's own heading in place of the plain title (the spot's
// sheet leads with the person).
function suSheetFrame(title, body, head){
  return `
    <div class="su-sheet-backdrop" data-su-close-sheet="1"></div>
    <div class="su-sheet" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
      <div class="su-sheet-grab" aria-hidden="true"></div>
      <div class="su-sheet-head${head ? ' has-own' : ''}">${head || `<h2>${escapeHtml(title)}</h2>`}<button type="button" class="su-sheet-close" data-su-close-sheet="1" aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
      <div class="su-sheet-body">${body}</div>
    </div>`;
}

function suPersonSheetHtml(section, date, dp, dpIndex, m, slot){
  const t = m.tiles.find(x => x.slot === slot);
  if(!t || !t.names.length) return '';
  const name = t.names[0];
  const strength = peaStrengthByPerson();
  const peaName = Object.keys(strength).length ? peaMatchName(name, Object.keys(strength)) : null;
  const person = peaName ? strength[peaName] : null;
  const cert = person ? suCertification(person, section) : null;
  const last = person ? suLastPositionalRating(person, section) : null;
  const dev = setupDevelopResults[m.key];
  const pick = dev ? dev.result.picks.find(p => p.name.toLowerCase() === name.toLowerCase()) : null;

  const plan = planBForDaypart(section, date, dp, dpIndex);
  const row = [...plan.watch, ...plan.rest].find(r => r.slot === slot && r.name.toLowerCase() === name.toLowerCase());
  const trend = peaName && t.cell ? peaTrendFor(peaName, t.positions) : null;
  const stat = (k, v, sub, cls) => `<div class="su-stat ${cls || ''}"><span class="su-stat-k">${k}</span><span class="su-stat-v">${v}</span><span class="su-stat-s">${sub}</span></div>`;
  const posLabel = t.positions.length ? t.positions.join('/') : 'This spot';

  const stats = `<div class="su-stats">
    ${t.positions.length ? stat(escapeHtml(posLabel), t.cell ? `${t.cell.avg.toFixed(2)}${peaTrendMark(trend)}` : '—', t.cell ? `${escapeHtml(t.cell.tier.label)} · ${t.cell.total} rating${t.cell.total === 1 ? '' : 's'}${trend && trend.dir !== 'flat' ? ` · ${trend.dir === 'up' ? 'rising' : 'slipping'}` : ''}` : 'Not rated here', t.cell ? 'is-' + t.cell.tier.key : '') : stat('Spot', '—', 'Not a Levelset position')}
    ${stat('Green', cert && cert.rated ? `${cert.green} / ${cert.rated}` : '—', cert && cert.allGreen ? `all green · ${cert.rated}/${cert.total} rated` : cert && cert.rated ? 'rated positions' : 'no position ratings', cert && cert.allGreen ? 'is-crushing' : '')}
    ${stat('Last PEA', last ? `${suDaysBetween(last, today)}d` : '—', last ? peaFormatDate(last) : person ? 'no position ratings' : 'no Levelset match')}
  </div>`;

  const greenNote = !cert || SU_LEADER_ROLES.includes(person.role) ? ''
    : cert.allGreen ? `<div class="su-note is-green"><b>All green.</b> Ready for certification, or already certified.${cert.unrated.length ? ` Not rated yet: ${escapeHtml(cert.unrated.join(', '))}.` : ''}</div>`
    : `<p class="su-green-left">Not green yet: ${escapeHtml(agNotGreenText(person, section))}</p>`;
  // What to coach in the position they're working now.
  const coachOn = peaName ? t.positions.map(pos => ({pos, w: peaWeakest(peaName, pos)})).filter(x => x.w) : [];
  const coachNote = coachOn.map(x => `<p class="su-coach-on">Coach on <b>${escapeHtml(x.w.label)}</b> at ${escapeHtml(x.pos)} <span>· ${x.w.avg.toFixed(1)} over the last ${x.w.n} rating${x.w.n === 1 ? '' : 's'}</span></p>`).join('');
  const devNote = pick ? `<div class="su-note is-dev"><b>★ Develop today.</b> ${escapeHtml(pick.reasons.join('; '))}${pick.pair ? `, pair with ${escapeHtml(pick.pair.name)}` : ''}${pick.peaDue && pick.target ? `, then complete a ${escapeHtml(pick.target.pos)} PEA` : ''}.</div>` : '';

  let fallBehind = '';
  if(row){
    const focus = coachOn.length ? `focus on ${coachOn[0].w.label}` : '';
    const coach = row.coach ? `<div class="su-pb-row"><span class="su-pb-k">Coach</span><span class="su-pb-v"><b>${escapeHtml(row.coach.name)}</b><span>${escapeHtml([row.coach.kind, ...row.coach.notes, focus].filter(Boolean).join(' · '))}</span></span></div>` : '';
    const first = name.split(/\s+/)[0];
    const swaps = row.swaps.map(s=>{
      const stepIn = s.kind === 'in';
      const detail = stepIn
        ? `Not placed · ${s.role} · Crushing It ${s.avg.toFixed(2)}`
        : `${s.role} · Crushing It ${s.avg.toFixed(2)} · ${first} takes ${s.theirSlot}${s.hold ? ` (${s.hold})` : ''}`;
      return `<div class="su-pb-row"><span class="su-pb-k">${stepIn ? 'Step in' : 'Trade'}</span><span class="su-pb-v"><b>${escapeHtml(s.name)}</b><span>${escapeHtml(detail)}</span></span>
        <button type="button" class="${stepIn ? 'su-btn-dark' : 'su-btn-line'}" data-su-swap="${escapeHtml(s.name)}" data-su-swap-kind="${stepIn ? 'in' : 'trade'}" data-su-swap-slot="${escapeHtml(slot)}" data-su-swap-out="${escapeHtml(name)}">${stepIn ? 'Swap in' : 'Trade'}${esLine(stepIn ? 'Swap in' : 'Trade')}</button></div>`;
    }).join('');
    fallBehind = `<span class="sp-eyebrow sp-sec">If ${escapeHtml(first)} falls behind${esHtml('If NAME falls behind', first)}</span>
      ${suSheet && suSheet.confirm ? suSwapConfirmHtml(suSheet.confirm) : `<div class="su-pb">${coach}${swaps || `<div class="su-pb-row"><span class="su-pb-k">Swap</span><span class="su-pb-v"><span>No one else on shift is Crushing It on ${escapeHtml(posLabel)}, coach only</span></span></div>`}</div>`}`;
  } else if(!t.positions.length){
    fallBehind = '<div class="su-note">This spot isn’t a Levelset position, so there’s no coach or swap suggestion.</div>';
  }

  // The person leads, as on the spot's own sheet (setups-sheet.js).
  const head = `<div class="sp-head">
      <span class="ro-initials" aria-hidden="true">${escapeHtml(typeof rnInitials === 'function' ? rnInitials(name) : suInitials(name))}</span>
      <div class="sp-head-main"><span class="sp-eyebrow">${escapeHtml(slot)} · #${t.rank}</span><h2 class="sp-name">${escapeHtml(name)}</h2><div class="sp-meta">${escapeHtml(suShortDaypart(dp.name))}${t.names.length > 1 ? ` · then ${escapeHtml(t.names.slice(1).join(', '))}` : ''}${person && person.role ? ` · ${escapeHtml(person.role)}` : ''}</div></div>
    </div>`;
  const act = (attr, icon, label, hint) => `<button type="button" class="sp-act" ${attr}="${escapeHtml(slot)}">
      <span class="sp-act-icon">${SP_ICON[icon]}</span>
      <span class="sp-act-text"><b>${label}${esSpan(esText(label))}</b><small>${hint}${esSpan(esText(hint))}</small></span></button>`;
  const body = `
    ${stats}
    ${greenNote}
    ${coachNote}
    ${devNote}
    ${fallBehind}
    <span class="sp-eyebrow sp-sec">This spot${esSpan(esText('This spot'))}</span>
    <div class="sp-acts is-three">
      ${act('data-su-change', 'change', 'Change', 'Put someone else here')}
      ${act('data-su-handoff', 'handoff', 'Hand off', 'Split it mid-shift')}
      ${act('data-su-note', 'note', 'Note', 'For the next person')}
    </div>`;
  return suSheetFrame(`${slot} · #${t.rank}`, body, head);
}

function suSheetHtml(section, date, dp, dpIndex, m){
  if(!suSheet) return '';
  if(/^sv/.test(suSheet.kind)) return svSheetHtml(section, date, dpIndex);   // setups-view.js
  if(/^bd/.test(suSheet.kind)) return bdSheetHtml(section, date);            // setups-build.js
  if(suSheet.kind === 'person') return suPersonSheetHtml(section, date, dp, dpIndex, m, suSheet.slot);
  if(suSheet.kind === 'row') return suRowSheetHtml(section, date, dp, m, suSheet.slot);
  if(suSheet.kind === 'note') return suNoteSheetHtml(section, date, dp, m, suSheet.slot);
  if(suSheet.kind === 'fill') return suFillSheetHtml(section, date, dp, dpIndex);
  const titles = {develop: 'Develop this shift', evaluate: 'Evaluate', planb: 'Plan B'};
  const body = suSheet.kind === 'develop' ? renderSetupDevelop(section, date, dp, dpIndex)
    : suSheet.kind === 'evaluate' ? renderSetupEvaluation(section, date, dp)
    : renderSetupPlanB(section, date, dp, dpIndex);
  return suSheetFrame(`${titles[suSheet.kind]} · ${suShortDaypart(dp.name)}`, body);
}

// ----- Board -----

function renderSetupsBoard(date){
  const section = currentPosSection;
  suNameMap = null;   // rebuilt from the current rosters on first use
  breakPlanReset();
  if(svOn()) return svBoardHtml(section, date);   // the view for each role (setups-view.js)
  if(bdShown()) return bdBoardHtml(section, date);   // Build (setups-build.js); the cards below are what it was before
  const {dp, dpIndex} = suCurrentDaypart(section, date);
  const m = suDaypartModel(section, date, dp, dpIndex);
  // Set up and Coach draw the same daypart cards and rows; Coach adds the
  // game plan, scores, breaks and PEAs to do to each open card.
  return `
    <div class="su-board is-sheet ${suMode === 'coach' ? 'is-coach' : ''}">
      ${section === 'foh' && typeof dlRowHtml === 'function' ? dlRowHtml(date) : ''}
      ${suChipsRowHtml(section, date)}
      ${SU_LAYOUT === 'pills'
        ? suDaypartPillsHtml(section, date, dp.name) + suDaypartCardHtml(section, date, dp, dpIndex, true, suTrayHtml(section, date, dp, m) + suSheetViewHtml(section, date, dp, dpIndex, m), m, true) + (typeof suTierKeyHtml === 'function' ? suTierKeyHtml() : '')
        : suDaypartCardsHtml(section, date)}
      ${suSheetHtml(section, date, dp, dpIndex, m)}
    </div>`;
}

function suRunTool(kind){
  if(kind === 'fill' && !suFillAvailable()) return;
  const section = currentPosSection;
  const date = document.getElementById('daySelect').value;
  const {dp, dpIndex} = suCurrentDaypart(section, date);
  const key = suEvalKey(section, date, dp.name);
  if(kind === 'develop') setupDevelopResults[key] = {at: Date.now(), signature: suDevelopSignature(section, date, dp, dpIndex), result: developShift(section, date, dp, dpIndex)};
  if(kind === 'evaluate') setupEvaluations[key] = {at: Date.now(), signature: suSetupSignature(section, date, dp.name), result: evaluateSetup(section, date, dp.name)};
  if(kind === 'fill') setupFillResults[key] = {at: Date.now(), signature: suDevelopSignature(section, date, dp, dpIndex), result: fillEmptySlots(section, date, dp, dpIndex)};
  if(kind === 'planb') setupPlanBResults[key] = {at: Date.now(), signature: suDevelopSignature(section, date, dp, dpIndex), result: planBForDaypart(section, date, dp, dpIndex)};
  suSheet = {kind};
}

// A Swap in or Trade from the person sheet asks once, on the sheet itself
// (no browser pop-up): the first tap shows what will happen with Cancel and
// one red button; that button makes the change.
function suSwapPlan(d){
  const date = document.getElementById('daySelect').value;
  const {dp} = suCurrentDaypart(currentPosSection, date);
  const prefix = suEvalKey(currentPosSection, date, dp.name) + '||';
  const theirSlot = d.kind === 'in' ? null : setupsSlotsFor(dp.name).find(s => suSplitNames(posAssignments[prefix + s]).some(n => n.toLowerCase() === d.incoming.toLowerCase()));
  return {date, prefix, theirSlot};
}
function suSwapConfirmHtml(c){
  const first = n => escapeHtml(String(n).split(/\s+/)[0]);
  const {theirSlot} = suSwapPlan(c);
  const text = c.kind === 'in'
    ? `<b>${first(c.incoming)}</b> steps into ${escapeHtml(c.slot)}; <b>${first(c.outgoing)}</b> comes off it for now.`
    : `<b>${first(c.incoming)}</b> takes ${escapeHtml(c.slot)} and <b>${first(c.outgoing)}</b> takes ${escapeHtml(theirSlot || 'their spot')}.`;
  return `<div class="su-swap-confirm" role="group" aria-label="Confirm the change">
      <p>${text}</p>
      <div class="su-person-actions">
        <button type="button" class="su-btn-line" data-su-swap-cancel="1">Cancel${esLine('Cancel')}</button>
        <button type="button" class="su-btn-red" data-su-swap-yes="1">${c.kind === 'in' ? 'Swap in' : 'Trade'}${esLine(c.kind === 'in' ? 'Swap in' : 'Trade')}</button>
      </div>
    </div>`;
}

function suApplySwap(c){
  if(typeof siMayChange === 'function' && !siMayChange('posAssignments')){ siOpen(siWhy(['posAssignments'])); return; }
  const {date, prefix, theirSlot} = suSwapPlan(c);
  const {slot, incoming, outgoing} = c;
  const replaceIn = (s, from, to) => suSplitNames(posAssignments[prefix + s]).map(n => n.toLowerCase() === from.toLowerCase() ? to : n).join('/');
  if(c.kind === 'in'){
    posAssignments[prefix + slot] = replaceIn(slot, outgoing, incoming);
    nhEndPairing(currentPosSection, date, prefix.split('||')[2], [outgoing], incoming);
  } else {
    if(!theirSlot){ showToast(`${incoming.split(/\s+/)[0]} isn’t placed in this daypart any more`); suSheet = {kind: 'person', slot}; renderAllDayparts(); return; }
    posAssignments[prefix + theirSlot] = replaceIn(theirSlot, incoming, outgoing);
    posAssignments[prefix + slot] = replaceIn(slot, outgoing, incoming);
    delete posVacancyFlags[prefix + theirSlot];
  }
  // Someone stronger is on it now: a coverage flag on the spot comes off, as
  // it does when the picker places someone.
  delete posVacancyFlags[prefix + slot];
  touchLastUpdated(date);
  suSheet = null;
  renderAllDayparts();
  showToast(c.kind === 'in' ? `${incoming.split(/\s+/)[0]} → ${slot}` : `Traded: ${incoming.split(/\s+/)[0]} ↔ ${outgoing.split(/\s+/)[0]}`);
  saveState();
}

function setupsSlotsFor(dpName){
  return (currentPosSection === 'foh' ? fohPositions : bohPositions)[dpName] || [];
}

// With several cards open, a tap, hold or drag inside one makes its daypart
// the one worked on before anything else handles it, so the picker, notes,
// Fill, the Lead sheet and drag all act on the card that was touched. (A
// capture listener: it runs ahead of every other handler on the board.)
function suTakeCard(e){
  const card = e.target.closest && e.target.closest('#allDayparts [data-su-card]');
  if(card && !e.target.closest('[data-su-dp-toggle]')) suSelectedDaypart[currentPosSection] = card.dataset.suCard;
}
document.getElementById('allDayparts').addEventListener('pointerdown', suTakeCard, true);
document.getElementById('allDayparts').addEventListener('click', suTakeCard, true);

document.getElementById('allDayparts').addEventListener('click', e=>{
  const t = e.target;
  if(t.closest('[data-rc-fix]')){
    // Open the first spot to fix and bring it into view.
    const first = rosterSpotsToFix(document.getElementById('daySelect').value, currentPosSection)[0];
    if(!first) return;
    suSelectedDaypart[currentPosSection] = first.dp; suOpenCards[currentPosSection].add(first.dp); suCardsTouched[currentPosSection] = true;
    renderAllDayparts();
    const row = [...document.querySelectorAll('#allDayparts [data-su-tile].is-off')].find(r => r.dataset.suTile === first.slot) || document.querySelector('#allDayparts [data-su-tile].is-off');
    if(row) row.scrollIntoView({block: 'center', behavior: 'smooth'});
    return;
  }
  if(t.closest('[data-su-side]')){
    const other = document.querySelector(`#posToggle .toggle-btn[data-section="${currentPosSection === 'boh' ? 'foh' : 'boh'}"]`);
    if(other) other.click();
    return;
  }
  const daypart = t.closest('[data-su-daypart]');
  if(daypart){ suSelectedDaypart[currentPosSection] = daypart.dataset.suDaypart; suOpenCards[currentPosSection].add(daypart.dataset.suDaypart); suCardsTouched[currentPosSection] = true; suExpandedZones.clear(); suSheet = null; suTrayPick = null; renderAllDayparts(); return; }
  const dpToggle = t.closest('[data-su-dp-toggle]');
  if(dpToggle && !t.closest('[data-su-lead-open],[data-su-tool]')){
    // Opens or closes just this card; the others stay as they are.
    const sec = currentPosSection, name = dpToggle.dataset.suDpToggle, open = suOpenCards[sec];
    suCardsTouched[sec] = true;
    if(open.has(name)){ open.delete(name); suExpandedZones.delete('all|' + name); }
    else { open.add(name); suSelectedDaypart[sec] = name; }
    suSheet = null;
    renderAllDayparts();
    // Keep the tapped card where the finger is.
    const head = [...document.querySelectorAll('#allDayparts .su-dp-head')].find(b => b.dataset.suDpToggle === name);
    if(head && open.has(name)) head.scrollIntoView({block: 'nearest'});
    return;
  }
  const more = t.closest('[data-su-zone-more]');
  if(more){ suExpandedZones.add(more.dataset.suZoneMore); renderAllDayparts(); return; }
  const less = t.closest('[data-su-zone-less]');
  if(less){ suExpandedZones.delete(less.dataset.suZoneLess); renderAllDayparts(); return; }
  const tool = t.closest('[data-su-tool]');
  if(tool){ suRunTool(tool.dataset.suTool); renderAllDayparts(); return; }
  if(t.closest('[data-su-close-sheet]')){ suSheet = null; renderAllDayparts(); return; }
  const date = document.getElementById('daySelect').value;
  const {dp} = suCurrentDaypart(currentPosSection, date);
  const keyFor = slot => suEvalKey(currentPosSection, date, dp.name) + '||' + slot;
  const noteBtn = t.closest('[data-su-note]');
  if(noteBtn){ suSheet = {kind: 'note', slot: noteBtn.dataset.suNote}; renderAllDayparts(); const ta = document.getElementById('suNoteText'); if(ta && window.matchMedia && window.matchMedia('(pointer: fine)').matches) ta.focus(); return; }
  if(t.closest('[data-su-note-initials]')){ beginEditInitials(); return; }
  if(t.closest('[data-su-note-save]') && suSheet && suSheet.kind === 'note'){
    const ta = document.getElementById('suNoteText');
    const text = ta ? ta.value.trim() : '';
    const by = getInitials();
    if(!by){ showToast('Sign in first (top right)'); beginEditInitials(); return; }
    if(!text){ showToast('Write the note first'); if(ta) ta.focus(); return; }
    addPosNote(keyFor(suSheet.slot), text, by);
    suNoteDraft = {key: '', text: ''};
    suSheet = null;
    renderAllDayparts();
    showToast(`Note added, signed ${by}`);
    saveState();
    return;
  }
  const rm = t.closest('[data-su-note-rm]');
  if(rm && suSheet && suSheet.kind === 'note'){
    removePosNote(keyFor(suSheet.slot), parseInt(rm.dataset.suNoteRm, 10));
    renderAllDayparts();
    saveState();
    return;
  }
  if(t.closest('[data-su-resets-toggle]')){ suToggleResets(); renderAllDayparts(); return; }
  const reset = t.closest('[data-su-reset]');
  if(reset){
    const handoff = zrHandoffForDaypart(dp.name);
    if(handoff) zrOpenOwnerModal(date, handoff.name, reset.dataset.suReset, renderAllDayparts);
    return;
  }
  const tray = t.closest('[data-su-tray]');
  if(tray){
    const key = suEvalKey(currentPosSection, date, dp.name), name = tray.dataset.suTray;
    suTrayPick = suTrayPick && suTrayPick.key === key && suTrayPick.name === name ? null : {key, name};
    renderAllDayparts();
    return;
  }
  const tile = t.closest('[data-su-tile]');
  if(tile && suTrayPick && suTrayPick.key === suEvalKey(currentPosSection, date, dp.name)){
    const slot = tile.dataset.suTile;
    if(posAssignments[keyFor(slot)]){ showToast(`${slot} is taken: pick an open spot, or tap ${suDisplayName(suTrayPick.name)} again to cancel`); return; }
    suTrayPlace(keyFor(slot), slot, dp.name);
    return;
  }
  if(tile){
    const slot = tile.dataset.suTile;
    // Sign-in required: Team Leads change Set Ups (sign-in.js).
    if(typeof siMayChange === 'function' && !siMayChange('posAssignments')){ siOpen(siWhy(['posAssignments'])); return; }
    if(posAssignments[keyFor(slot)]){ suSheet = {kind: suMode === 'coach' ? 'person' : 'row', slot}; renderAllDayparts(); }
    else openPosModal(keyFor(slot), slot, dp.name);
    return;
  }
  const change = t.closest('[data-su-change]');
  if(change){ suSheet = null; renderAllDayparts(); openPosModal(keyFor(change.dataset.suChange), change.dataset.suChange, dp.name); return; }
  const handoff = t.closest('[data-su-handoff]');
  if(handoff){ suSheet = null; renderAllDayparts(); openVacancyModal(keyFor(handoff.dataset.suHandoff), handoff.dataset.suHandoff, dp.name); return; }
  const swap = t.closest('[data-su-swap]');
  if(swap && suSheet && suSheet.kind === 'person'){
    suSheet = {...suSheet, confirm: {kind: swap.dataset.suSwapKind === 'in' ? 'in' : 'trade', slot: swap.dataset.suSwapSlot, incoming: swap.dataset.suSwap, outgoing: swap.dataset.suSwapOut}};
    renderAllDayparts();
    const box = document.querySelector('#allDayparts .su-swap-confirm');
    if(box) box.scrollIntoView({block: 'nearest'});
    return;
  }
  if(t.closest('[data-su-swap-cancel]') && suSheet){ suSheet = {kind: suSheet.kind, slot: suSheet.slot}; renderAllDayparts(); return; }
  if(t.closest('[data-su-swap-yes]') && suSheet && suSheet.confirm){ suApplySwap(suSheet.confirm); return; }
  if(t.closest('[data-su-apply-splits]')){
    const {dpIndex} = suCurrentDaypart(currentPosSection, date);
    const ready = suSplitsReady(suDaypartModel(currentPosSection, date, dp, dpIndex));
    ready.forEach(({pr, tile}) => { posAssignments[keyFor(tile.slot)] = `${tile.names[0]}/${pr.in}`; });
    renderAllDayparts();
    saveState();
    showToast(`${ready.length} handoff${ready.length === 1 ? '' : 's'} added`);
    return;
  }
  const dayType = t.closest('[data-su-toggle-daytype]');
  if(dayType){
    const key = suEvalKey(currentPosSection, date, dp.name);
    delete setupDayTypes[key];
    if(suDayType(currentPosSection, date, dp).auto !== dayType.dataset.suToggleDaytype) setupDayTypes[key] = dayType.dataset.suToggleDaytype;
    renderAllDayparts();
    saveState();
  }
});

// Puts the tray's picked name in an open spot. A spot above still open asks
// first, the same choice the picker gives (Put them in the open spot / Keep
// them here); otherwise it's placed straight away.
function suTrayPlace(key, slot, dpName){
  const name = suTrayPick.name;
  suTrayPick = null;
  if(suFirstOpenAbove(key)){
    openPosModal(key, slot, dpName);
    suPickWasOpen = false;     // after the choice, close: don't walk on to the next spot
    commitPosAssignment(name);
    renderAllDayparts();
    return;
  }
  posAssignments[key] = name;
  delete posVacancyFlags[key];
  touchLastUpdated(key.split('||')[1]);
  renderAllDayparts();
  showToast(`${name.split(/\s+/)[0]} → ${slot}`);
  saveState();
}

document.getElementById('allDayparts').addEventListener('input', e=>{
  if(e.target.id === 'suNoteText' && suSheet && suSheet.kind === 'note'){
    const date = document.getElementById('daySelect').value;
    const {dp} = suCurrentDaypart(currentPosSection, date);
    suNoteDraft = {key: suEvalKey(currentPosSection, date, dp.name) + '||' + suSheet.slot, text: e.target.value};
  }
});

document.addEventListener('keydown', e=>{
  if(e.key === 'Escape' && suTrayPick && !suSheet && document.getElementById('positionsView').classList.contains('active')){
    suTrayPick = null;
    renderAllDayparts();
    return;
  }
  if(e.key === 'Escape' && suSheet && document.getElementById('positionsView').classList.contains('active')){
    if(suDrag) suDragEnd();
    suSheet = null;
    renderAllDayparts();
  }
});

// ----- Drag to move -----
// Hold a placed name (a mouse can just drag), then drop it on another spot in
// the same daypart: an open spot takes the person, a filled spot trades with
// them. Notes and resets stay with the spot; a coverage flag clears, as it
// does when the picker places someone.
const SU_DRAG_HOLD_MS = 350;
const SU_DRAG_LIFT = 38;     // how far above the fingertip the floating name rides, px
let suDrag = null;          // {slot, x0, y0, x, y, pointerId, mouse, active, timer, ghost, over, raf, scroller}
let suDragEndedAt = 0;

function suDragKey(slot){
  const date = document.getElementById('daySelect').value;
  const {dp} = suCurrentDaypart(currentPosSection, date);
  return suEvalKey(currentPosSection, date, dp.name) + '||' + slot;
}

const suFirstNames = v => suSplitNames(v).map(n => n.split(/\s+/)[0]).join('/');

// The spot at a point, in the same card (a name moves within its own
// daypart, even with other cards open): the tile, 'source' for the spot the
// name came from, or null where there's no spot.
function suDragTileAt(x, y){
  const el = document.elementFromPoint(x, y);
  const tile = el && el.closest('#allDayparts [data-su-tile]');
  if(!tile || !suDragSameCard(tile)) return null;
  return tile.dataset.suTile === suDrag.slot ? 'source' : tile;
}
function suDragSameCard(tile){
  const card = tile.closest('[data-su-card]');
  return !suDrag.card || !!(card && card.dataset.suCard === suDrag.card);
}
// The tile the name came from: several parts of the day show the same spots.
function suDragSource(){ return [...document.querySelectorAll('#allDayparts [data-su-tile]')].find(t => t.dataset.suTile === suDrag.slot && suDragSameCard(t)); }
// Where the name would land: the spot on the fingertip's row. The floating
// name rides beside the fingertip on that same row, so what it shows and
// where it drops never disagree (Tim, Nov 11 2026: the name landed a row
// off the floating name; Dec 19 2026: the floating name "gets stuck for a
// moment" and trails the finger, dropping on the wrong spot). The row is
// read across the middle of the row it came from on the list, so a fingertip
// over the pencil or the edge still finds its row; the board's tiles go by
// the fingertip. A mouse aims with its pointer.
function suDragTarget(){
  const d = suDrag;
  let hit = null;
  if(!d.mouse && d.midX != null) hit = suDragTileAt(d.midX, d.y);
  if(!hit) hit = suDragTileAt(d.x, d.y);
  return hit === 'source' ? null : hit;
}

function suDragStart(){
  const d = suDrag;
  clearTimeout(d.timer);
  const moving = posAssignments[suDragKey(d.slot)];
  if(!moving){ suDragEnd(); return; }
  d.active = true;
  if(navigator.vibrate) navigator.vibrate(12);
  const ghost = document.createElement('div');
  ghost.className = 'su-drag-ghost';
  ghost.setAttribute('aria-hidden', 'true');
  ghost.innerHTML = `${SU_ICON_GRIP}<span>${escapeHtml(suFirstNames(moving))}</span>`;
  document.body.appendChild(ghost);
  d.ghost = ghost;
  d.ghostW = ghost.offsetWidth; d.ghostH = ghost.offsetHeight;
  const from = suDragSource();
  if(from && from.closest('.su-sheet-list')){ const r = from.getBoundingClientRect(); d.midX = r.left + r.width / 2; }   // a list of rows; the board's tiles aim with the fingertip
  document.getElementById('allDayparts').classList.add('su-dragging');
  suDragMove();
  d.raf = requestAnimationFrame(suDragAutoScroll);
}

function suDragMove(){
  const d = suDrag;
  if(!d || !d.ghost) return;
  // A finger: the floating name sits just left of the fingertip, on its row,
  // moving with it from the first pixel (no lift that grows as it moves).
  // A mouse: just above and right of the pointer, as before.
  const gx = d.mouse ? d.x - 24 : Math.max(8, d.x - d.ghostW - 18);
  const gy = d.mouse ? d.y - 18 - SU_DRAG_LIFT : d.y - d.ghostH / 2;
  d.ghost.style.transform = `translate(${Math.round(gx)}px, ${Math.round(gy)}px)`;
  // Marked afresh each move: a sync can redraw the list mid-drag.
  const source = suDragSource();
  if(source) source.classList.add('is-drag-source');
  const over = suDragTarget();
  if(over === d.over) return;
  if(d.over) d.over.classList.remove('is-drop-target');
  if(over) over.classList.add('is-drop-target');
  d.over = over;
}

// Near the top or bottom of the screen the page scrolls, so a spot further
// down the list can be reached in one drag. (The page scrolls inside body.)
function suScrollParent(){
  const grid = document.querySelector('#allDayparts .bd-grid');      // Build scrolls inside its own grid
  if(grid && grid.scrollHeight > grid.clientHeight) return grid;
  for(let el = document.getElementById('allDayparts'); el; el = el.parentElement){
    if(/auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) return el;
  }
  return document.scrollingElement;
}

function suDragAutoScroll(){
  const d = suDrag;
  if(!d || !d.active) return;
  const edge = 70, h = window.innerHeight;
  const v = d.y < edge ? -Math.ceil((edge - d.y) / 5) : d.y > h - edge ? Math.ceil((d.y - (h - edge)) / 5) : 0;
  if(v){ d.scroller = d.scroller || suScrollParent(); d.scroller.scrollTop += v; suDragMove(); }
  d.raf = requestAnimationFrame(suDragAutoScroll);
}

function suDragEnd(){
  const d = suDrag;
  if(!d) return;
  clearTimeout(d.timer);
  cancelAnimationFrame(d.raf);
  cancelAnimationFrame(d.moveRaf);
  if(d.ghost) d.ghost.remove();
  if(d.active) suDragEndedAt = Date.now();
  document.querySelectorAll('#allDayparts .is-drag-source, #allDayparts .is-drop-target').forEach(t => t.classList.remove('is-drag-source', 'is-drop-target'));
  document.getElementById('allDayparts').classList.remove('su-dragging');
  suDrag = null;
}

// The person on one spot goes to another; whoever was there takes the first
// spot. A handoff ("A/B") moves whole. Returns {moving, there}, or null.
function suMoveSpot(from, to){
  const moving = posAssignments[from], there = posAssignments[to] || null;
  if(!moving || from === to) return null;
  posAssignments[to] = moving;
  if(there) posAssignments[from] = there;
  else delete posAssignments[from];
  delete posVacancyFlags[from];
  delete posVacancyFlags[to];
  return {moving, there};
}

function suDragDrop(fromSlot, toSlot){
  const from = suDragKey(fromSlot), to = suDragKey(toSlot), moving = posAssignments[from], there = posAssignments[to];
  if(!moving || from === to) return;
  suSheet = null;
  svEdit(document.getElementById('daySelect').value, there ? `${suFirstNames(moving)} and ${suFirstNames(there)} traded` : `${suFirstNames(moving)} is on ${svLabel(toSlot)}`, () => suMoveSpot(from, to));
}

document.getElementById('allDayparts').addEventListener('pointerdown', e=>{
  if(suDrag || e.button > 0 || e.target.closest('.su-sheet')) return;
  const tile = e.target.closest('[data-su-tile]');
  if(!tile || !posAssignments[suDragKey(tile.dataset.suTile)]) return;
  const card = tile.closest('[data-su-card]');
  suDrag = {slot: tile.dataset.suTile, card: card ? card.dataset.suCard : null, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, pointerId: e.pointerId, mouse: e.pointerType === 'mouse', active: false};
  if(!suDrag.mouse) suDrag.timer = setTimeout(suDragStart, SU_DRAG_HOLD_MS);
});

document.addEventListener('pointermove', e=>{
  const d = suDrag;
  if(!d || e.pointerId !== d.pointerId) return;
  d.x = e.clientX; d.y = e.clientY;
  if(!d.active){
    const moved = Math.hypot(d.x - d.x0, d.y - d.y0);
    if(d.mouse && moved > 6) suDragStart();
    else if(!d.mouse && moved > 10) suDragEnd();   // a scroll, not a hold
    return;
  }
  e.preventDefault();
  // One redraw a frame: a phone sends more moves than it draws, and each
  // finds the spot under the finger.
  if(!d.moveRaf) d.moveRaf = requestAnimationFrame(() => { if(suDrag === d){ d.moveRaf = 0; suDragMove(); } });
});

document.addEventListener('pointerup', e=>{
  const d = suDrag;
  if(!d || e.pointerId !== d.pointerId) return;
  const target = d.active && d.over ? d.over.dataset.suTile : null;
  suDragEnd();
  if(target) suDragDrop(d.slot, target);
});

document.addEventListener('pointercancel', e=>{ if(suDrag && e.pointerId === suDrag.pointerId) suDragEnd(); });
// While a name is held the finger drags it, not the page.
document.addEventListener('touchmove', e=>{ if(suDrag && suDrag.active) e.preventDefault(); }, {passive: false});
document.getElementById('allDayparts').addEventListener('contextmenu', e=>{ if(suDrag) e.preventDefault(); });
// A drag never ends by opening the spot it started or stopped on.
document.getElementById('allDayparts').addEventListener('click', e=>{
  if(Date.now() - suDragEndedAt < 400){ e.stopImmediatePropagation(); e.preventDefault(); }
}, true);
