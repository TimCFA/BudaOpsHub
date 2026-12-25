// ===== RIGHT NOW (Tim, Oct 19 2026) =====
// Home opens on the welcome banner and the quote: culture first, always
// (Tim). Under it, this card: what matters this minute, for whoever is
// holding the phone. Who that is comes from the sign-in (accounts.js
// acUser, launch-mode.js launchManager):
//  - Team Member: their spot now, next and later today, their shift, the
//    zone they reset at the coming handoff, the tickets handed to them on
//    the Tasks tab, their own PEA scores, and the day's marketing events
//    (Tim, Oct 28 2026: "what all they need to see"; no break or waste line).
//    On break, the time left counts down first thing (Tim, Oct 30 2026).
//  - Trainer: the same (the open spots on their side came off: Tim, Nov 23
//    2026).
//  - Team Lead: their side's shift: open spots, people on the floor with no
//    spot, the handoff's zones, breaks coming up, waste, Food Safety.
//  - Admin Team (Ashley, Oct 20 2026): the day's roster at a glance, FOH,
//    BOH, truck and admin, who's on now and who's in next, in a panel of
//    its own above the rest (Tim, Oct 20 2026: easier to notice). The
//    headcount, permits and last to leave are Our Team's, not right-now
//    items, so they stay on that page.
//  - Director (or the manager PIN): the whole store now, the rest of the
//    day, the leaders on, tomorrow's Set Ups, waste, Food Safety, and the
//    day's roster a tap away.
//  - A phone nobody signed in on: the day's marketing events and a way to
//    sign in (Tim, Oct 28 2026: no leader numbers before sign-in). The
//    kitchen iPad's side keeps its prep, breaks and Food Safety.
// Nov 18 2026 (Tim): Home is one glance at your own day, every line a tap
// to where it lives. Vision, Mission and Values and the Leadership Wins left
// Home. A Team Member and a Trainer also see who's leading the shift. A Team
// Lead sees the tickets waiting on them (or a well done) and no waste or
// Food Safety line. A director (and the Admin Team, the same card for now)
// sees how many people FOH and BOH each have for the daypart, the breaks
// left in each house (AM shifts' until 1 PM, then PM), the tickets waiting
// on them, and the rest folded under "More about today". The signed-out
// Front card shows the counter timers due.
// Nov 20 2026 (Tim): someone in their first 60 days (30 until Dec 17 2026) gets a new hire's card
// (rnNewHireCard).
// Nov 21 2026 (Tim: "more dynamic and engaging"): the look, further down
// ("The look"). The welcome above carries the person's name (rnGreet), so
// the card has no greeting of its own; the day's events are quiet lines.
// It reads only what that phone already has (a team PIN never reads the
// private sections), and every row opens the screen that fixes it. On the
// kitchen's side the lines carry Spanish; FOH stays English.

const RN_ICON_TEAM = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6"/><path d="M17.5 14.2c1.8.6 3 2.2 3.5 4.8"/></svg>';
const RN_ICON_EDIT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/></svg>';
const RN_ICON_GO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

function rnNowMins(){ const d = new Date(); return d.getHours() * 60 + d.getMinutes(); }

// 14:05 → "2:05"
function rnClock(min){
  const h = Math.floor(min / 60) % 24, m = min % 60;
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}`;
}
function rnShort(dpName){ return String(dpName || '').replace(/\s*\(.*\)\s*$/, ''); }
// End a sentence once, even after a short name ("Alyssa C.").
function rnSentence(t){ return /[.!?]$/.test(t) ? t : t + '.'; }
function rnFirst(name){ return String(name || '').trim().split(/\s+/)[0] || ''; }

// Names from the PIN list and the schedule can differ by a middle or second
// last name ("Ana Ruiz" / "Ana Ruiz Lopez"): same first name, and the
// shorter one's last name somewhere in the longer.
// Accents don't count ("José" / "Jose"), as on the Schedule tab (dirKey).
function rnSame(a, b){
  const words = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  const x = words(a), y = words(b);
  if(!x.length || !y.length) return false;
  if(x.join(' ') === y.join(' ')) return true;
  if(x[0] !== y[0] || x.length < 2 || y.length < 2) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return long.slice(1).includes(short[short.length - 1]);
}

function rnViewer(){
  const role = typeof acUser !== 'undefined' && acUser ? acUser.role : '';
  // The Admin Team's sign-in is a manager session too (so Manage opens), but
  // their Home is their own (Tim, Dec 6 2026; it was the director's card).
  if(role === 'admin') return {role, name: acUser.name || ''};
  if(typeof launchManager !== 'undefined' && launchManager) return {role: role === 'manager' ? 'manager' : 'director', name: (acUser && acUser.name) || ''};
  if(['lead', 'trainer', 'member', 'admin'].includes(role)) return {role, name: acUser.name || ''};
  return {role: 'none', name: ''};
}

function rnAddDays(iso, n){
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return toLocalISODate(d);
}

// The store's day: open Monday to Saturday from the first daypart to the end
// of Close. Before it opens, the first daypart is "next"; after it closes
// (and on Sunday) the card looks at the next open day.
// The store closes at 11 on Friday and Saturday, 10 the other days (CLAUDE.md;
// Tim, Oct 23 2026). The last daypart (Close) ends at 10 whatever the day, so
// the card asked it and called Friday over at 10 (Tim, Oct 30 2026: a team
// member on break at 10:45 saw Saturday instead).
const RN_LATE_DAYS = [5, 6];          // Date.getDay(): Friday, Saturday
const RN_LATE_CLOSE = 23 * 60;
function rnCloseAt(dow){
  const last = daypartTimeWindow(fohDayparts, fohDayparts.length - 1).endMin;
  return RN_LATE_DAYS.includes(dow) ? Math.max(last, RN_LATE_CLOSE) : last;
}
function rnDay(){
  const now = rnNowMins();
  const dow = new Date().getDay();
  const sunday = dow === 0;
  const last = fohDayparts[fohDayparts.length - 1];
  const closeAt = rnCloseAt(dow);
  const closed = sunday || now >= closeAt;
  let next = rnAddDays(today, 1);
  if(new Date(next + 'T12:00:00').getDay() === 0) next = rnAddDays(next, 1);
  return {now, closed, opensAt: parseDaypartTimeToMinutes(fohDayparts[0].time), closeAt, last, next};
}

// The daypart on the clock for a side today (the first one before opening).
function rnDaypartIndex(side, now){
  const dps = suDaypartsFor(side);
  let i = 0;
  dps.forEach((dp, n) => { if(parseDaypartTimeToMinutes(dp.time) <= now) i = n; });
  return i;
}

function rnRoster(side, date){
  return ((side === 'foh' ? fohRoster : bohRoster)[date]) || [];
}

// The viewer on the schedule: [{side, entry}] for the day, from all four
// schedules the Schedule tab reads. Truck and office shifts count too (Tim,
// Oct 25 2026: an office shift on Monday, and the card said he wasn't on);
// only FOH and BOH have Set Ups spots and breaks.
const RN_FLOOR = ['foh', 'boh'];
const RN_OFF_FLOOR = {truck: 'Truck', admin: 'Office'};
function rnOnRoster(name, date){
  if(!name) return [];
  const out = [];
  [...RN_FLOOR, ...Object.keys(RN_OFF_FLOOR)].forEach(side => rnRosterList(side, date).forEach(p => { if(rnSame(p.name, name)) out.push({side, entry: p}); }));
  const at = o => { const m = rnShiftStart(o.entry); return m === null ? 1440 : m; };
  return out.sort((a, b) => at(a) - at(b));
}
// "11:30a–2:30p (Office)"; FOH and BOH go without a label, as before.
function rnShiftsText(on){
  return on.map(o => rnShiftText(o.entry) + (RN_OFF_FLOOR[o.side] ? ` (${RN_OFF_FLOOR[o.side]})` : '')).join(', ');
}

// Where someone is placed on a day: [{side, dpIndex, dp, slot}] in time order.
function rnSpotsFor(names, date){
  const out = [];
  ['foh', 'boh'].forEach(side => {
    const posMap = side === 'foh' ? fohPositions : bohPositions;
    suDaypartsFor(side).forEach((dp, dpIndex) => {
      [...(posMap[dp.name] || []), SU_LEAD_CAPTAIN].forEach(slot => {
        const placed = suSplitNames(posAssignments[[side, date, dp.name, slot].join('||')]);
        if(placed.some(n => names.some(x => rnSame(n, x)))) out.push({side, dpIndex, dp, slot});
      });
    });
  });
  return out.sort((a, b) => parseDaypartTimeToMinutes(a.dp.time) - parseDaypartTimeToMinutes(b.dp.time));
}

function rnShiftText(entry){
  return (entry.blocks && entry.blocks.length > 1 ? entry.blocks : [entry]).map(b => `${b.start}–${b.end}`).join(', ');
}

function rnShiftStart(entry){
  const b = entry.blocks && entry.blocks.length ? entry.blocks[0] : entry;
  return parseShiftTimeToMinutes(b.start);
}

// The coming Zone Reset handoff (FOH): its zones, who owns them, how far along.
function rnHandoff(date){
  const name = zrCurrentHandoff();
  const h = zoneResetDayparts.find(x => x.name === name);
  if(!h) return null;
  const zones = ALL_ZONE_NAMES.map(z => {
    const c = getZoneCompletion(date, name, z);
    return {zone: z, done: c.total > 0 && c.checked === c.total, checked: c.checked, total: c.total, owners: zrZoneOwners(date, name, z).all};
  });
  return {name, title: zrHandoffParts(name).title, at: parseDaypartTimeToMinutes(h.time), zones};
}

// Breaks starting from 15 minutes ago to 30 minutes from now, not yet taken.
function rnBreaksSoon(side, now){
  const plan = typeof breakPlanFor === 'function' ? breakPlanFor(side, today) : {breaks: []};
  return (plan.breaks || []).filter(b => b.start !== null && b.start >= now - 15 && b.start <= now + 30 && !completedBreaks[breakKeyFor(b.name, today, side)])
    .sort((a, b) => a.start - b.start);
}

// The open spots, the people on the floor with no spot, for a side's daypart.
function rnDaypartGaps(side, date, dpIndex){
  const dp = suDaypartsFor(side)[dpIndex];
  const m = suDaypartModel(side, date, dp, dpIndex);
  const open = m.tiles.filter(t => t.needed);
  return {dp, m, open, unplaced: m.unplaced};
}

function rnWaste(){
  const limit = Number(wasteTarget) || 0;
  const total = wasteTodayTotal('foh') + wasteTodayTotal('boh');
  return {total, limit, over: limit > 0 && total > limit, near: limit > 0 && total >= limit * 0.8};
}
function rnMoney(n){ return n >= 100 ? '$' + Math.round(n) : '$' + n.toFixed(2).replace(/\.00$/, ''); }

function rnFoodSafety(){
  // A complete walkthrough today counts; otherwise the latest one under way.
  const rec = typeof fsRounds === 'function' ? ((fsRounds(today).find(r => r.rec.completedAt) || {}).rec || fsLatest(today)) : null;
  const t = typeof fsTotals === 'function' ? fsTotals(rec) : null;
  return t && t.total ? t : null;
}

// One row: big value, line, its Spanish (BOH), and where a tap goes.
function rnRow(n, text, es, go, tone){ return {n, text, es: es || '', go: go || '', tone: tone || ''}; }
// What the look adds to a row (Nov 21 2026): icon ('clock', 'pin'), who (a name: their initials lead the line), bar (0 to 1), note (a detail that isn't part of its sentence).
function rnWith(row, extra){ return Object.assign(row, extra); }
// The banner's parts, beside its sentence (`text` stays whole for the tests,
// the Spanish and a screen reader): a small label, the words that matter in
// big type, the detail, and its colour ('bad' needs someone, 'ok' all covered).
function rnHead(first, k, big, sub, tone){ return Object.assign(first, {k: k || '', big: big || '', sub: sub || '', tone: tone || ''}); }
// 100 → "1 h 40 min"
function rnDur(min){
  const m = Math.max(0, Math.round(min));
  return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`;
}
// How far through today's shift someone is: {bar, note, es, end}. A split
// shift runs from its first block to its last.
function rnShiftProgress(on, now){
  const spans = on.flatMap(o => (o.entry.blocks && o.entry.blocks.length ? o.entry.blocks : [o.entry]).map(b => [parseShiftTimeToMinutes(b.start), parseShiftTimeToMinutes(b.end)]))
    .filter(([s, e]) => s !== null && e !== null).map(([s, e]) => [s, e <= s ? e + 1440 : e]);
  if(!spans.length) return null;
  const start = Math.min(...spans.map(x => x[0])), end = Math.max(...spans.map(x => x[1]));
  if(now < start) return {bar: 0, end, note: `starts in ${rnDur(start - now)}`, es: esText('Starts in TIME', rnDur(start - now))};
  if(now >= end) return {bar: 1, end, note: 'done for today', es: esText('Done for today')};
  return {bar: (now - start) / (end - start), end, note: `${rnDur(end - now)} left`, es: esText('TIME left', rnDur(end - now))};
}

// A day off (Tim, Dec 6 2026: "Enjoy your day off, here's your next shift"):
// the banner for someone who isn't on `date`, with their next shift from the
// schedules this phone holds (two weeks), or that none is on it yet.
const RN_NEXT_SHIFT_DAYS = 14;
function rnNextShift(name, after){
  for(let i = 1; i <= RN_NEXT_SHIFT_DAYS; i++){
    const date = rnAddDays(after, i), on = rnOnRoster(name, date);
    if(on.length) return {date, on, text: rnShiftsText(on), soon: i === 1};
  }
  return null;
}
function rnDayOff(name, date, label){
  const nx = rnNextShift(name, date);
  const k = label ? `Off ${label}` : 'Off today';
  if(!nx){
    // No shift in sight could be a schedule that hasn't come in: no "day off" then.
    return rnHead({text: `You’re not on ${label ? label + '’s' : 'today’s'} schedule. Your next shift isn’t on the schedule yet.`, es: esText('Not on the schedule, no shift yet')},
      label || 'Today', 'No shift on the schedule', 'Your next shift isn’t on it yet');
  }
  const day = rnWeekday(nx.date);
  return rnHead({text: `${label ? `You’re off ${label}` : 'Enjoy your day off'}. Your next shift is ${day}, ${nx.text}.`,
    es: esText('Enjoy your day off, next shift DAY TIME', esWeekday(day), nx.text), go: `myweek:${nx.date}`},
    k, 'Enjoy your day off', `Next shift ${day}, ${nx.text}`);
}

// ----- Per role -----
// A Trainer's card is a Team Member's (Tim, Nov 23 2026: trainers don't
// need the count of open spots on their side).
function rnPersonCard(v, day){
  const date = day.closed ? day.next : today;
  const on = rnOnRoster(v.name, date);
  const floor = on.filter(o => RN_FLOOR.includes(o.side));
  const side = floor.length ? floor[0].side : 'foh';
  const names = [v.name, ...on.map(o => o.entry.name)];
  const spots = rnSpotsFor(names, date);
  const rows = [];
  let first = null;
  const first1 = rnFirst(v.name);

  if(day.closed){
    const dayName = new Date(date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long'});
    if(!on.length){
      first = rnDayOff(v.name, date, dayName);
    } else {
      const s = spots[0];
      first = s
        ? {text: `${dayName}: ${s.slot} at ${rnShort(s.dp.name)}.`, es: esText('Next: SPOT at DP', esPlace(s.slot) || s.slot, esDaypart(s.dp.name)), go: `setups:${s.side}|${date}|${s.dp.name}`}
        : {text: `${dayName}: your shift is ${rnShiftsText(on)}.${floor.length ? ' No spot yet.' : ''}`, es: esText('Your shift starts at TIME', rnShiftText(on[0].entry))};
      rnHead(first, s ? `${dayName} · you’re on` : `${dayName} · your shift`, s ? s.slot : rnShiftsText(on), s ? `at ${rnShort(s.dp.name)}` : floor.length ? 'No spot yet' : '');
      rows.push(rnWith(rnRow('', `Your shift ${dayName}: ${rnShiftsText(on)}`, esText('Your shift'), `myweek:${date}`), {icon: 'clock'}));
      spots.forEach(x => rows.push(rnRow(rnClock(parseDaypartTimeToMinutes(x.dp.time)), `${x.slot} at ${rnShort(x.dp.name)}`, esPlace(x.slot), `setups:${x.side}|${date}|${x.dp.name}`)));
    }
    return {side, first, rows, team: true, kicker: `${dayName}`, title: `Hi, ${first1}`};
  }

  const entry = floor.length ? floor[0].entry : null;   // breaks and spots are the floor's
  const starts = on.map(o => rnShiftStart(o.entry)).filter(m => m !== null);
  const startsAt = starts.length ? Math.min(...starts) : null;
  const offFloor = !floor.length && on.length ? on[0] : null;
  const nowSpot = spots.find(s => s.dpIndex === rnDaypartIndex(s.side, day.now) && parseDaypartTimeToMinutes(s.dp.time) <= day.now);
  const nextSpot = spots.find(s => parseDaypartTimeToMinutes(s.dp.time) > day.now);
  const hand = side === 'foh' ? rnHandoff(today) : null;
  const myZones = hand ? hand.zones.filter(z => z.owners.some(o => names.some(n => rnSame(o, n)))) : [];
  // On break: when it ends (a leader started it on Set Ups; it reaches this
  // phone with the next sync).
  const brkUntil = entry ? Number(breakCountdowns[breakKeyFor(entry.name, today, side)]) || 0 : 0;
  const onBreak = brkUntil > serverNow();
  let nowFirst = false;
  const prog = on.length ? rnShiftProgress(on, day.now) : null;   // how far through today's shift

  if(!on.length && !spots.length){
    first = rnDayOff(v.name, today, '');
    first.kind = 'dayoff';
  } else if(onBreak){
    const back = rnClock(day.now + Math.round((brkUntil - serverNow()) / 60000));
    first = {text: `On break, back at ${back}.`, es: esText('On break, back at TIME', back), until: brkUntil, back};
    rnHead(first, 'On break', '', `back at ${back}`);
    first.kind = 'break';
  } else if(myZones.some(z => !z.done) && day.now >= hand.at - 30){
    const z = myZones.find(x => !x.done);
    first = {text: `Reset ${z.zone} for the ${hand.title} handoff (${z.checked} of ${z.total} done).`, go: `myzone:${hand.name}|${z.zone}`};
    rnHead(first, 'Reset your zone', z.zone, `for the ${hand.title} handoff · ${z.checked} of ${z.total} done`, 'bad');
    first.bar = z.total ? z.checked / z.total : 0;
    first.kind = 'zone';
  } else if(nowSpot){
    nowFirst = true;
    const end = daypartTimeWindow(suDaypartsFor(nowSpot.side), nowSpot.dpIndex).endMin;
    first = {text: `You’re on ${nowSpot.slot} until ${rnClock(end)}.`, es: esText('You are on SPOT until TIME', esPlace(nowSpot.slot) || nowSpot.slot, rnClock(end)), go: `setups:${nowSpot.side}|${today}|${nowSpot.dp.name}`};
    rnHead(first, 'You’re on', nowSpot.slot, `until ${rnClock(end)}`);
    const began = parseDaypartTimeToMinutes(nowSpot.dp.time);
    if(end > began) first.bar = (day.now - began) / (end - began);   // how far through the daypart
    first.kind = 'spot';
  } else if(startsAt !== null && startsAt > day.now){
    first = {text: `Your shift starts at ${rnClock(startsAt)}${nextSpot ? `, on ${nextSpot.slot}` : ''}.`, es: esText('Your shift starts at TIME', rnClock(startsAt))};
    rnHead(first, 'Your shift starts at', rnClock(startsAt), [nextSpot ? `on ${nextSpot.slot}` : '', `in ${rnDur(startsAt - day.now)}`].filter(Boolean).join(' · '));
    first.kind = 'starts';
  } else if(prog && prog.bar === 1){
    // Their shift is over (it used to say "No spot yet, check with your leader": Nov 21 2026).
    const at = rnClock(prog.end % 1440);
    first = {text: `You’re done for today. Your shift ended at ${at}.`, es: esText('Done for today, shift ended at TIME', at)};
    rnHead(first, `Your shift ended at ${at}`, 'Done for today', 'Thank you for today.', 'ok');
    first.kind = 'done';
  } else if(offFloor && !spots.length){
    first = {text: `Your ${RN_OFF_FLOOR[offFloor.side]} shift today: ${rnShiftText(offFloor.entry)}.`};
    rnHead(first, `Your ${RN_OFF_FLOOR[offFloor.side]} shift today`, rnShiftText(offFloor.entry), '');
  } else {
    const dp = suDaypartsFor(side)[rnDaypartIndex(side, day.now)];
    first = {text: `No spot yet for ${rnShort(dp.name)}. Check with your leader.`, es: esText('No spot yet for DP', esDaypart(dp.name)), go: `setups:${side}|${today}|${dp.name}`};
    rnHead(first, `No spot yet for ${rnShort(dp.name)}`, 'Check with your leader', '', 'bad');
    first.kind = 'nospot';
  }

  if(nowSpot && !nowFirst) rows.push(rnWith(rnRow('', `Now: ${nowSpot.slot} (${rnShort(nowSpot.dp.name)})`, esText('Your spot now') + (esPlace(nowSpot.slot) ? ': ' + esPlace(nowSpot.slot) : ''), `setups:${nowSpot.side}|${today}|${nowSpot.dp.name}`), {icon: 'pin'}));
  if(nextSpot) rows.push(rnRow(rnClock(parseDaypartTimeToMinutes(nextSpot.dp.time)), `Next: ${nextSpot.slot} (${rnShort(nextSpot.dp.name)})`, esText('Next spot') + (esPlace(nextSpot.slot) ? ': ' + esPlace(nextSpot.slot) : ''), `setups:${nextSpot.side}|${today}|${nextSpot.dp.name}`));
  // Every spot after that today, so the whole day's Set Ups are here.
  spots.filter(x => x !== nextSpot && parseDaypartTimeToMinutes(x.dp.time) > day.now).forEach(x =>
    rows.push(rnRow(rnClock(parseDaypartTimeToMinutes(x.dp.time)), `Later: ${x.slot} (${rnShort(x.dp.name)})`, esText('Later spot') + (esPlace(x.slot) ? ': ' + esPlace(x.slot) : ''), `setups:${x.side}|${today}|${x.dp.name}`)));
  // A tap opens the Schedule on their week (Tim, Oct 28 2026).
  if(on.length){
    // How far through it they are: a bar, and the time left (Tim, Nov 21 2026).
    rows.push(rnWith(rnRow('', `Your shift: ${rnShiftsText(on)}`, esText('Your shift') + (prog ? ' · ' + prog.es : ''), `myweek:${today}`), {icon: 'clock', ...(prog ? {bar: prog.bar, note: prog.note} : {})}));
  }
  // Who's leading the shift (Tim, Nov 18 2026): the Lead Captain on Set Ups
  // for the daypart on the clock, on their side. Not when that's them.
  if(floor.length){
    const lead = rnLeading(side, today, rnDaypartIndex(side, day.now)).filter(n => !names.some(x => rnSame(n, x)));
    const dpNow = suDaypartsFor(side)[rnDaypartIndex(side, day.now)];
    if(lead.length) rows.push(rnWith(rnRow('', `Leading the shift: ${lead.map(suDisplayName).join(', ')}`, esText('Leading the shift'), `setups:${side}|${today}|${dpNow.name}`), {who: lead[0]}));
  }
  // Their own zone opens its list right here, over Home (Tim, Dec 1 2026:
  // "reduce the number of taps to get to the list" without adding clutter).
  // Nothing new on Home: the same banner and line they already had, and both
  // go when the zone is reset.
  myZones.forEach(z => rows.push(rnRow(`${z.checked}/${z.total}`, `your zone: ${z.zone} · ${hand.title} at ${rnClock(hand.at)}`, '', `myzone:${hand.name}|${z.zone}`, z.done ? 'ok' : '')));
  rnTicketRows(day).forEach(r => rows.push(r));
  return {side, first, rows, team: true, title: `Hi, ${first1}`};
}

// The Lead Captain(s) on Set Ups for a side's daypart.
function rnLeading(side, date, dpIndex){
  const dp = suDaypartsFor(side)[dpIndex];
  return dp ? suSplitNames(posAssignments[[side, date, dp.name, SU_LEAD_CAPTAIN].join('||')]) : [];
}

// ----- Mine: my tickets and my PEA (Tim, Oct 28 2026) -----
// Read for a signed-in Team Member or Trainer, at most every RN_MINE_EVERY
// while Home is up: the tickets handed to them on the Tasks tab (pass.js;
// the server sends a team member only their own) and their own PEA scores
// (app.py /api/me/pea: only theirs, never anyone else's). Until they're in,
// or offline, the card simply doesn't have those lines.
const RN_MINE_EVERY = 5 * 60 * 1000;
const RN_TICKETS_SHOWN = 4;
// Leaders (Team Leads, the Admin Team, directors and the shared PINs) get
// their tickets too, as one count (Tim, Nov 18 2026); the PEA scores are a
// Team Member's and a Trainer's.
let rnMine = {who: '', at: 0, pea: null, tickets: null, counts: null};
const RN_MINE_NONE = () => ({who: '', at: 0, pea: null, tickets: null, counts: null, badges: null});
function rnMineLoad(){
  if(typeof fetch !== 'function') return;
  const v = rnViewer();
  const team = ['member', 'trainer'].includes(v.role);
  // The shared PINs carry no name: one key for whoever holds the PIN.
  const who = v.role === 'none' ? '' : team || v.name ? v.name : '(' + v.role + ')';
  if(!who){ if(rnMine.who) rnMine = RN_MINE_NONE(); return; }
  if(rnMine.who === who && Date.now() - rnMine.at < RN_MINE_EVERY) return;
  if(rnMine.who !== who) rnMine = {...RN_MINE_NONE(), who};
  rnMine.at = Date.now();
  const get = url => fetch(url, {credentials: 'same-origin', cache: 'no-store'}).then(r => (r.ok ? r.json() : null)).catch(() => null);
  // View as (Tim only, view-as.js): the person's PEA and badges (asked for as
  // them, vaUrl), and no tickets (the server would send his own, not theirs).
  const as = typeof vaActive === 'function' && vaActive() ? v.name : '';
  const seen = url => (as && typeof vaUrl === 'function' ? vaUrl(url) : url);
  Promise.all([team ? get('/api/me/pea' + (as ? '?as=' + encodeURIComponent(as) : '')) : null, as || (typeof tasksShown === 'function' && !tasksShown()) ? null : get('/api/pass/state'), v.name ? get(seen('/api/me/badges')) : null]).then(([pea, pass, badges]) => {
    if(rnMine.who !== who) return;
    rnMine.badges = badges && Array.isArray(badges.new) ? badges.new : null;
    rnMine.pea = pea && Array.isArray(pea.positions) ? pea : null;
    rnMine.tickets = pass ? rnTicketsFrom(pass) : null;
    rnMine.counts = pass ? rnTicketCounts(pass) : null;
    const home = document.getElementById('homeView');
    if(home && home.classList.contains('active')) renderRightNow();
  });
}
// Open tickets I own, in the order they need me: say it back, late, a
// check-in due, working, waiting on a new time, turned in.
function rnTicketsFrom(pass){
  if(typeof PassEngine === 'undefined' || !pass.me || !Array.isArray(pass.events)) return [];
  const E = PassEngine, now = Date.now(), rank = {say: 0, late: 1, checkin: 2, working: 3, counter: 4, turned: 5};
  return Object.values(E.fold(pass.events)).filter(t => t.owner === pass.me.id && E.OPEN.includes(t.status)).map(t => {
    const r = E.derive(t, now);
    const state = t.status === 'delegated' ? 'say' : t.status === 'negotiating' ? 'counter' : t.status === 'submitted' ? 'turned' : r.late ? 'late' : r.checkinDue ? 'checkin' : 'working';
    return {id: t.id, title: t.title, due: t.due, state};
  }).sort((a, b) => rank[a.state] - rank[b.state] || a.due - b.due);
}
// A leader's open tickets, by whose move it is (pass-engine.js derive's
// actor): mine to do, mine to approve (turned in, or a new time asked for),
// and the ones out with the team. `late`: one of mine to do is past due.
function rnTicketCounts(pass){
  if(typeof PassEngine === 'undefined' || !pass.me || !Array.isArray(pass.events)) return null;
  const E = PassEngine, now = Date.now(), me = pass.me.id, c = {todo: 0, approve: 0, out: 0, late: false};
  Object.values(E.fold(pass.events)).filter(t => E.OPEN.includes(t.status) && (t.owner === me || t.delegator === me)).forEach(t => {
    const r = E.derive(t, now);
    if(r.actor !== me) { if(t.delegator === me) c.out++; return; }
    if(t.owner === me){ c.todo++; if(r.late) c.late = true; } else c.approve++;
  });
  return c;
}
// One row for a leader: what's waiting on them, or a well done when nothing
// is (Tim, Nov 18 2026). Nothing until the tickets are in.
function rnLeaderTicketRow(boh){
  const c = rnMine.counts;
  if(!c) return null;
  const waiting = c.todo + c.approve;
  const out = c.out ? `${c.out} out with the team` : '';
  if(!waiting){
    return rnRow('0', c.out ? `Nothing waiting on you · ${out}` : 'No open tickets. Nicely done.', boh ? esText(c.out ? 'Nothing waiting on you' : 'No open tickets, nicely done') : '', 'tickets', 'ok');
  }
  const parts = [c.todo ? `${c.todo} to do` : '', c.approve ? `${c.approve} to approve` : '', out].filter(Boolean);
  return rnRow(String(waiting), `ticket${waiting === 1 ? '' : 's'} waiting on you: ${parts.join(' · ')}`, boh ? esText('Tickets waiting on you') : '', 'tickets', c.late ? 'bad' : 'warn');
}

function rnDueText(ts){
  const d = new Date(ts), iso = toLocalISODate(d), min = d.getHours() * 60 + d.getMinutes();
  if(iso === today) return rnClock(min);
  return d.toLocaleDateString('en-US', {weekday: 'short'});
}
function rnTicketRows(day){
  const list = rnMine.tickets || [];
  const hint = {say: ['say it back', 'Say it back'], late: ['late', 'Late'], checkin: ['check-in due', 'Check-in due'], working: ['', ''], counter: ['waiting on a new time', 'Waiting on a new time'], turned: ['turned in', 'Turned in']};
  const rows = list.slice(0, RN_TICKETS_SHOWN).map(t => {
    const [h, key] = hint[t.state];
    const n = t.state === 'late' ? 'Late' : t.state === 'turned' ? '' : rnDueText(t.due);
    const tone = t.state === 'late' ? 'bad' : t.state === 'say' || t.state === 'checkin' ? 'warn' : t.state === 'turned' ? 'ok' : '';
    return rnRow(n, `ticket: ${t.title}${h ? ' · ' + h : ''}`, esText('Your ticket') + (key ? ' · ' + esText(key) : ''), `ticket:${t.id}`, tone);
  });
  if(list.length > RN_TICKETS_SHOWN) rows.push(rnRow(`+${list.length - RN_TICKETS_SHOWN}`, 'more tickets on the Tasks tab', esText('More tickets'), 'tickets', ''));
  return rows;
}
// Their PEA: every position they're rated on, as one row of small chips,
// best first, each its score and a dot for its tier (Tim, Dec 11 2026: "mainly
// communicate all their PEA scores like how we had previously", without the
// grid's room; it was one line of the best position from Dec 6, a grid before
// that). A chip opens that position's card and Training Guide ("click on one
// and navigate to the PEC and training guide"); a position with no guide
// (Team Lead, the new hires' week) opens all their scores, as does "All".
// The dot is the tier: green Crushing It, yellow On the Rise, red Not Yet
// (Tim, Dec 11 2026: "On the rise should be yellow and not yet should be red"). The
// line's text is still the best position, for the banner and Edit Home.
function rnPeaRow(boh){
  const pea = rnMine.pea;
  if(!pea || !pea.positions.length) return null;
  const list = pea.positions.slice().sort((a, b) => Number(b.avg) - Number(a.avg)), best = list[0], n = list.length;
  const chips = list.map(p => ({position: p.position, avg: Number(p.avg).toFixed(2), tier: p.tier, tierLabel: p.tierLabel, go: 'peaguide:' + p.position}));
  return rnWith(rnRow('', `Your PEA: ${best.position} ${Number(best.avg).toFixed(2)} · ${best.tierLabel}${n > 1 ? ` · ${n} positions rated, see them all` : ''}`,
    boh ? esText('Your PEA, tap a position') : '', 'mypea', ''), {icon: 'chart', chips});
}
// The row of chips, the card's full width (rnLineHtml draws every other line).
function rnPeaChipsHtml(r, es){
  const n = r.chips.length;
  const chip = c => `<button type="button" class="rn-pea-chip is-${escapeHtml(c.tier)}" data-rn-go="${escapeHtml(c.go)}" aria-label="${escapeHtml(`${c.position} ${c.avg}, ${c.tierLabel}. Open its card and guide`)}"><i aria-hidden="true"></i><span>${escapeHtml(c.position)}</span><b>${escapeHtml(c.avg)}</b></button>`;
  return `<div class="rn-row rn-pea-row">
          <span class="rn-t">
            <span class="rn-pea-top"><small class="rn-k">Your PEA · ${n} position${n === 1 ? '' : 's'}</small><button type="button" class="rn-pea-all" data-rn-go="mypea">All scores${RN_ICON_GO}</button></span>
            <span class="rn-pea-chips">${r.chips.map(chip).join('')}</span>${es(r.es)}
          </span>
        </div>`;
}
// A chip's position to its guide (position-guides.js, read at the tap: it
// loads after Home is first drawn). No guide: every score of theirs.
function rnOpenPeaGuide(position){
  const map = typeof PG_OF_POSITION !== 'undefined' ? Object.assign({Trainer: 'trainer'}, PG_OF_POSITION) : {};
  const key = map[position];
  if(key && typeof pgGo === 'function' && (typeof pgFind !== 'function' || pgFind(key))) pgGo(key);
  else if(typeof pfOpenMine === 'function') pfOpenMine('growth');
}
const PEA_RECENT_RATINGS_RN = 4;   // pea_mine.py RECENT, pea-ratings.js PEA_RECENT_RATINGS

// A director's requests for their time, waiting on an answer (week.js,
// Directors' Week on the Calendar tab; Tim, Nov 18 2026): the first row.
function rnWeekRows(){
  const n = typeof dwPendingCount === 'function' ? dwPendingCount() : 0;
  return n ? [rnRow(String(n), `request${n === 1 ? '' : 's'} for your time waiting on you`, '', 'week', 'bad')] : [];
}
// A director's banner (Tim, Dec 8 2026: one empty Breader spot was "fairly
// insignificant" for the top of Home). The first of these that is true: no
// leader on a side's floor; a side RN_SHORT_FLOOR or more spots short now;
// a daypart running with no pre-huddle; then the Scoreboard, the lead
// measure furthest behind this week with the $12M goal under it, or green
// when every one is on track (home-lines.js). One or two open spots stay on
// the Staffed tile, flagged; they are the Team Lead's banner.
const RN_SHORT_FLOOR = 3;
const RN_SIDE_NAME = {foh: 'Front', boh: 'Kitchen'};
function rnDirectorHead(sides, gaps, day){
  if(day.now >= day.opensAt){
    const on = side => rnRoster(side, today).filter(p => rosterOverlaps(p, day.now, day.now + 1));
    const none = sides.filter(side => on(side).length && !on(side).some(p => p.leader));
    if(none.length){
      const where = none.map(s => RN_SIDE_NAME[s]).join(' and '), dp = gaps[sides.indexOf(none[0])].dp;
      return rnHead({text: `No leader on the floor: ${where}.`, go: `setups:${none[0]}|${today}|${dp.name}`, kind: 'leader'},
        'No leader on the floor', where, 'Nobody on the schedule right now is a leader', 'bad');
    }
  }
  const short = gaps.map((g, i) => ({g, side: sides[i]})).filter(x => x.g.open.length >= RN_SHORT_FLOOR).sort((a, b) => b.g.open.length - a.g.open.length)[0];
  if(short){
    const {g, side} = short, n = g.open.length;
    return rnHead({text: `${RN_SIDE_NAME[side]} is ${n} spots short for ${rnShort(g.dp.name)}.`, go: `spot:${side}|${g.dp.name}|${g.open[0].slot}`, kind: 'short'},
      `Short on the floor · ${rnShort(g.dp.name)}`, `${n} open spots`, `${RN_SIDE_NAME[side]} · ${g.open.slice(0, 4).map(o => o.slot).join(', ')}${n > 4 ? '…' : ''}`, 'bad');
  }
  const huddle = typeof hlHuddleMissingHead === 'function' ? hlHuddleMissingHead(sides) : null;
  if(huddle) return huddle;
  const score = typeof hlScoreHead === 'function' ? hlScoreHead() : null;
  if(score) return score;
  // Until the Scoreboard is in: who is on the floor, never one empty spot.
  const dp = gaps[0].dp;
  const counts = gaps.map((g, i) => ({side: sides[i], n: typeof g.m.onShift === 'number' ? g.m.onShift : g.m.filled + g.unplaced.length}));
  const total = counts.reduce((t, x) => t + x.n, 0);
  return rnHead({text: `${total} on the floor for ${rnShort(dp.name)}.`, go: `setups:${sides[0]}|${today}|${dp.name}`, kind: 'floor'},
    `Right now · ${rnShort(dp.name)}`, `${total} on the floor`, counts.length > 1 ? counts.map(x => `${RN_SIDE_NAME[x.side]} ${x.n}`).join(' · ') : '', '');
}
function rnLeadCard(v, day, store){
  const on = v.name ? rnOnRoster(v.name, today) : [];
  const onFloor = on.filter(o => RN_FLOOR.includes(o.side));
  const sides = store || !onFloor.length ? ['foh', 'boh'] : [...new Set(onFloor.map(o => o.side))];
  const rows = rnWeekRows();
  let first = null;
  // A Team Lead's own day first (Tim, Dec 6 2026): their shift, the dayparts
  // they are Lead Captain for and their huddle. No time left: "people don't
  // necessarily need to see time left on their homepage".
  if(!store && v.name) rnLeadOwnRows(v, on, day.closed ? day.next : today, day).forEach(r => rows.push(r));
  // Their own pre-huddle, once it opens, before anything on the floor (Tim, Dec 8 2026).
  if(!store && v.name && !day.closed && typeof hlPreHuddleHead === 'function') first = hlPreHuddleHead(on);

  if(day.closed){
    const date = day.next;
    const dayName = new Date(date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long'});
    sides.forEach(side => {
      let open = 0, spots = 0;
      suDaypartsFor(side).forEach((dp, i) => { const g = rnDaypartGaps(side, date, i); open += g.open.length; spots += g.m.filled + g.open.length; });
      rows.push(rnRow(`${spots - open}/${spots}`, `${side.toUpperCase()} Set Ups filled for ${dayName}`, side === 'boh' ? esText('Set Ups filled') : '', `setups:${side}|${date}|`, open ? 'warn' : 'ok'));
      if(!first && open) first = rnHead({text: `${dayName}’s ${side.toUpperCase()} Set Ups have ${open} open spot${open === 1 ? '' : 's'}.`, go: `setups:${side}|${date}|`}, `${dayName}’s ${side.toUpperCase()} Set Ups`, `${open} open spot${open === 1 ? '' : 's'}`, '', 'bad');
    });
    if(!first) first = rnHead({text: `${dayName}’s Set Ups are filled. Rest up.`}, '', `${dayName}’s Set Ups are filled`, 'Rest up', 'ok');
    // A director's closed day: the week's scoreboard (home-lines.js), when it's in.
    const score = store && typeof hlScoreHead === 'function' ? hlScoreHead() : null;
    if(score) first = score;
    // The hospitality order isn't a shift's: it shows on a closed day too (hospitality.js).
    const hsClosed = typeof hsHomeRow === 'function' ? hsHomeRow(sides.length === 1 && sides[0] === 'boh') : null;
    if(hsClosed) rows.push(hsClosed);
    return {side: sides.length === 1 ? sides[0] : 'foh', first, rows, fold: !!store, kicker: `${dayName}`, title: v.name ? `Hi, ${rnFirst(v.name)}` : 'Tomorrow'};
  }

  // Now, side by side. A Team Lead reads the open spots on their side; a
  // director reads how many people each house has for the daypart, FOH and
  // BOH apart, with the open spots after it (Tim, Nov 18 2026).
  const gaps = sides.map(side => rnDaypartGaps(side, today, rnDaypartIndex(side, day.now)));
  gaps.forEach(g => {
    const side = sides[gaps.indexOf(g)];
    const label = sides.length > 1 ? `${side.toUpperCase()} ` : '';
    const go = g.open.length ? `spot:${side}|${g.dp.name}|${g.open[0].slot}` : `setups:${side}|${today}|${g.dp.name}`;
    if(store){
      const staffed = typeof g.m.onShift === 'number' ? g.m.onShift : g.m.filled + g.unplaced.length;
      rows.push(rnRow(String(staffed), `${side.toUpperCase()} staffed for ${rnShort(g.dp.name)}${g.open.length ? ` · ${g.open.length} open spot${g.open.length === 1 ? '' : 's'}` : ''}`, '', go, g.open.length ? 'flag' : ''));
    } else {
      rows.push(rnRow(String(g.open.length), `${label}open spot${g.open.length === 1 ? '' : 's'} for ${rnShort(g.dp.name)}`, side === 'boh' ? esText('Open spots now') : '', go, g.open.length ? 'bad' : 'ok'));
    }
    if(!first && !store && g.open.length) first = rnHead({text: `Nobody is on ${g.open[0].slot} for ${rnShort(g.dp.name)}${sides.length > 1 ? ` (${side.toUpperCase()})` : ''}.`, es: side === 'boh' ? esText('Nobody is on SPOT for DP', esPlace(g.open[0].slot) || g.open[0].slot, esDaypart(g.dp.name)) : '', go: `spot:${side}|${g.dp.name}|${g.open[0].slot}`}, 'Nobody is on', g.open[0].slot, `for ${rnShort(g.dp.name)}${sides.length > 1 ? ` (${side.toUpperCase()})` : ''}`, 'bad');
  });
  // Someone on both schedules counts once.
  const seen = new Set();
  const unplaced = gaps.flatMap((g, i) => g.unplaced.map(n => ({n, side: sides[i], dp: g.dp})))
    .filter(x => { const k = x.n.trim().toLowerCase(); if(seen.has(k)) return false; seen.add(k); return true; });
  if(unplaced.length){
    const u = unplaced[0];
    const when = day.now < day.opensAt ? `scheduled for ${rnShort(u.dp.name)}` : 'on the clock';
    rows.push(rnRow(String(unplaced.length), `${when} with no spot: ${unplaced.slice(0, 3).map(x => suDisplayName(x.n)).join(', ')}${unplaced.length > 3 ? '…' : ''}`, sides.includes('boh') ? esText('Scheduled with no spot') : '', `setups:${u.side}|${today}|${u.dp.name}`, 'bad'));
    if(!first && !store) first = rnHead({text: rnSentence(`${unplaced.length} ${when} with no spot, starting with ${suDisplayName(u.n)}`), go: `setups:${u.side}|${today}|${u.dp.name}`}, `${when} with no spot`, unplaced.slice(0, 3).map(x => suDisplayName(x.n)).join(', ') + (unplaced.length > 3 ? ` +${unplaced.length - 3}` : ''), '', 'bad');
  }
  // The Zone Reset handoff (FOH).
  if(sides.includes('foh')){
    const hand = rnHandoff(today);
    if(hand){
      const done = hand.zones.filter(z => z.done).length, nobody = hand.zones.filter(z => !z.owners.length && !z.done).length;
      rows.push(rnRow(`${done}/${hand.zones.length}`, `zones reset · ${hand.title} at ${rnClock(hand.at)}${nobody ? ` · ${nobody} with nobody` : ''}`, '', `zone:${hand.name}`, done === hand.zones.length ? 'ok' : day.now >= hand.at ? 'bad' : ''));
      if(!first && !store && done < hand.zones.length && day.now >= hand.at - 30) first = rnHead({text: `${hand.zones.length - done} zone${hand.zones.length - done === 1 ? '' : 's'} still to reset for ${hand.title}.`, go: `zone:${hand.name}`}, `Still to reset for ${hand.title}`, `${hand.zones.length - done} zone${hand.zones.length - done === 1 ? '' : 's'}`, '', 'bad');
    }
  }
  // Breaks: a Team Lead reads the ones coming up; a director reads how many
  // are left to run in each house, the AM shifts' until 1 PM on FOH (2 PM in
  // the kitchen, as on its iPad) and the PM shifts' after (Tim, Nov 20 2026).
  if(store){
    sides.forEach(side => {
      const br = rnBreaksLeft(side, day.now, side === 'foh' ? RN_PM_SHOWN_FROM : RN_PM_FROM);
      if(!br.total) return;
      const next = br.left[0];
      rows.push(rnWith(rnRow(String(br.left.length), `${side.toUpperCase()} ${br.pm ? 'PM' : 'AM'} break${br.left.length === 1 ? '' : 's'} left (of ${br.total})${next ? ` · next: ${suDisplayName(next.name)} ${rnClock(next.start)}` : ''}`, '', `breaks:${side}`, br.left.length ? '' : 'ok'), {bar: (br.total - br.left.length) / br.total}));
    });
  } else {
    const soon = sides.flatMap(side => rnBreaksSoon(side, day.now).map(b => ({...b, side})));
    if(soon.length){
      rows.push(rnRow(String(soon.length), `break${soon.length === 1 ? '' : 's'} due: ${soon.slice(0, 3).map(b => `${suDisplayName(b.name)} ${rnClock(b.start)}`).join(', ')}`, sides.includes('boh') ? esText('Breaks due soon') : '', `breaks:${soon[0].side}`, ''));
    }
  }
  // What's waiting on them on the Tasks tab.
  const tk = rnLeaderTicketRow(sides.length === 1 && sides[0] === 'boh');
  if(tk) rows.push(tk);
  // The live PEA scoreboard (pea-board.js; Tim, Dec 1 2026: "i want my
  // leaders accessing this information more"): one line, a tap to the board.
  const pea = typeof pscHomeRow === 'function' ? pscHomeRow(sides.length === 1 && sides[0] === 'boh') : null;
  if(pea) rows.push(pea);
  // The new hires on today, first 60 days (new-hires.js; Tim, Dec 2 2026).
  const nh = typeof nhHomeRow === 'function' ? nhHomeRow(sides, sides.length === 1 && sides[0] === 'boh') : null;
  if(nh) rows.push(nh);
  // Hospitality Supplies (hospitality.js; Tim, Dec 6 2026): the order when
  // it's due or asks wait (directors), an ask of theirs ordered or arrived.
  const hs = typeof hsHomeRow === 'function' ? hsHomeRow(sides.length === 1 && sides[0] === 'boh') : null;
  if(hs) rows.push(hs);
  // The director's extras: the day's huddles and the Scoreboard (home-lines.js;
  // Tim, Dec 6 2026), the leaders on, and under "More about today" the rest
  // of the day and Food Safety (a Team Lead's card has neither: Tim, Nov 18 2026).
  if(store){
    (typeof hlDirectorRows === 'function' ? hlDirectorRows(day) : []).forEach(r => rows.push(r));
    const later = [];
    sides.forEach(side => suDaypartsFor(side).forEach((dp, i) => {
      if(parseDaypartTimeToMinutes(dp.time) <= day.now) return;
      const g = rnDaypartGaps(side, today, i);
      if(g.open.length) later.push({side, dp, n: g.open.length});
    }));
    const leaders = sides.flatMap(side => rnRoster(side, today).filter(p => p.leader && rosterOverlaps(p, day.now, day.now + 1)).map(p => p.name));
    // Every leader on rides along as `people` (the line's words stop at four),
    // so the box's circles and names never come up short of its count.
    rows.push(rnWith(rnRow(String(leaders.length), leaders.length ? `leader${leaders.length === 1 ? '' : 's'} on: ${leaders.slice(0, 4).map(suDisplayName).join(', ')}${leaders.length > 4 ? '…' : ''}` : 'leaders on the schedule right now', '', '', leaders.length ? '' : 'bad'), {people: leaders.map(suDisplayName)}));
    const more = r => { r.more = true; rows.push(r); };
    if(later.length) more(rnRow(String(later.reduce((s, x) => s + x.n, 0)), `open later today: ${later.slice(0, 3).map(x => `${rnShort(x.dp.name)} ${x.side.toUpperCase()} ${x.n}`).join(', ')}`, '', `setups:${later[0].side}|${today}|${later[0].dp.name}`, 'warn'));
    // Waste is off Home (Tim, Dec 6 2026): it has the chip in the header and its own scoreboard.
    const fs = rnFoodSafety();
    more(rnRow(fs ? `${fs.done}/${fs.total}` : '0', 'Food Safety walkthrough today', '', 'foodsafety', fs && fs.done === fs.total ? 'ok' : ''));
  }
  if(store) first = rnDirectorHead(sides, gaps, day);
  if(!first){
    const dp = gaps[0].dp;
    first = rnHead({text: `${rnShort(dp.name)} is covered. Go catch someone doing it right.`, es: sides.length === 1 && sides[0] === 'boh' ? esText('Everything is covered for DP', esDaypart(dp.name)) : ''}, '', `${rnShort(dp.name)} is covered`, 'Go catch someone doing it right', 'ok');
  }
  return {side: sides.length === 1 ? sides[0] : 'foh', first, rows, fold: !!store, title: v.name ? `Hi, ${rnFirst(v.name)}` : ''};
}

// A Team Lead's own lines: their shift (a tap opens their week), the
// dayparts Set Ups has them as Lead Captain, and their huddle (home-lines.js).
function rnLeadOwnRows(v, on, date, day){
  const rows = [], mine = r => rnWith(r, {mine: true});
  if(!on.length && date !== today) on = rnOnRoster(v.name, date);
  if(!on.length) return rows;
  const names = [v.name, ...on.map(o => o.entry.name)];
  const boh = on.every(o => o.side === 'boh');
  const dayName = date === today ? '' : ' ' + rnWeekday(date);
  rows.push(mine(rnWith(rnRow('', `Your shift${dayName}: ${rnShiftsText(on)}`, boh ? esText('Your shift') : '', `myweek:${date}`), {icon: 'clock'})));
  const cap = [];
  ['foh', 'boh'].forEach(side => suDaypartsFor(side).forEach((dp, i) => {
    if(rnLeading(side, date, i).some(n => names.some(x => rnSame(n, x)))) cap.push({side, dp});
  }));
  if(cap.length) rows.push(mine(rnWith(rnRow('', `Lead Captain: ${cap.map(c => rnShort(c.dp.name)).join(', ')}`, '', `setups:${cap[0].side}|${date}|${cap[0].dp.name}`), {icon: 'flag'})));
  if(date === today && !day.closed && typeof hlHuddleRows === 'function') hlHuddleRows(on, day).forEach(r => rows.push(mine(r)));
  return rows;
}

// ----- The day's roster -----
// Everyone on the schedule for a day, in start order, by group. On today's
// open hours each person reads on now, later or done; a split shift between
// its blocks reads later.
const RN_ROSTER_GROUPS = [['foh', 'FOH'], ['boh', 'BOH'], ['truck', 'Truck'], ['admin', 'Admin']];

function rnRosterList(key, date){
  const src = key === 'foh' ? fohRoster : key === 'boh' ? bohRoster
    : key === 'truck' ? (typeof truckShifts !== 'undefined' ? truckShifts : {}) : (typeof adminShifts !== 'undefined' ? adminShifts : {});
  return Array.isArray(src[date]) ? src[date].filter(p => p && p.name && !(typeof teamHasLeft === 'function' && teamHasLeft(p.name, date))) : [];   // not someone who left
}

function rnDayRoster(date, now){
  const live = now !== null && date === today;
  return RN_ROSTER_GROUPS.map(([key, label]) => {
    const people = rnRosterList(key, date).map(p => {
      const blocks = p.blocks && p.blocks.length ? p.blocks : [p];
      const start = parseShiftTimeToMinutes(blocks[0].start);
      let end = parseShiftTimeToMinutes(blocks[blocks.length - 1].end);
      if(start !== null && end !== null && end <= start) end += 1440;
      const state = !live ? '' : rosterOverlaps(p, now, now + 1) ? 'now' : end !== null && end <= now ? 'done' : 'later';
      const leader = !!p.leader || (key !== 'admin' && typeof leaderListed === 'function' && leaderListed(p.name));
      return {name: p.name, time: rnShiftText(p), start, state, leader, training: !!p.training};
    }).sort((a, b) => (a.start === null ? 9999 : a.start) - (b.start === null ? 9999 : b.start) || a.name.localeCompare(b.name));
    return {key, label, live, people, onNow: people.filter(x => x.state === 'now').length};
  }).filter(g => g.people.length);
}

// Heads, not shifts: someone on FOH and BOH the same day counts once.
function rnHeadcount(groups, state){
  return new Set(groups.flatMap(g => g.people.filter(p => !state || p.state === state).map(p => p.name.trim().toLowerCase()))).size;
}

// The roster in a panel of its own: who's on and when, time first, the
// people on now marked. The Schedule tab draws its "Who's working" with it
// too (Tim, Oct 25 2026: one look for both), marking the viewer (me).
function rnRosterHtml(groups, head, me, tap){
  if(!groups.length) return '';
  const tag = t => `<span class="rn-rp-tag">${t}</span>`;
  const mine = p => me && rnSame(p.name, me) ? ' is-me' : '';
  // On the Schedule tab a name opens that person's week (team-schedule.js).
  const open = p => tap ? ` data-ts-person="${escapeHtml(p.name)}" role="button" tabindex="0"` : '';
  return `<div class="rn-roster">
    ${head ? `<div class="rn-roster-h"><span class="rn-roster-ic">${RN_ICON_TEAM}</span><b>${escapeHtml(head.title)}${head.es ? esSpan(head.es, true) : ''}</b><span>${escapeHtml(head.sub || '')}</span></div>` : ''}
    <div class="rn-roster-grid">${groups.map(g => `
    <section class="rn-rg">
      <h3 class="rn-rg-h">${escapeHtml(g.label)}<span>${g.people.length} on the day${g.live ? ` · ${g.onNow} now` : ''}</span></h3>
      <ul class="rn-rg-list">${g.people.map(p => `
        <li class="rn-rp${p.state ? ' is-' + p.state : ''}${mine(p)}"${open(p)}><span class="rn-rp-time">${escapeHtml(p.time)}</span><span class="rn-rp-name">${escapeHtml(p.name)}${p.leader ? tag('Leader') : ''}${p.training ? tag('Training') : ''}</span>${p.state === 'now' ? '<span class="rn-rp-now">On now</span>' : ''}</li>`).join('')}
      </ul>
    </section>`).join('')}</div></div>`;
}
// "Who's on today" / "Who's on Tuesday", and the date.
function rnRosterHead(date, day){
  const d = new Date(date + 'T12:00:00');
  return {title: `Who’s on ${date === today && !day.closed ? 'today' : d.toLocaleDateString('en-US', {weekday: 'long'})}`,
          sub: d.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'})};
}

// Admin Team: their own Home (Tim, Dec 6 2026; it was the director's card,
// because their sign-in is a manager session). Clerical and administrative
// only (Tim, Dec 6 2026, that night: "Admin team is never in restaurant so
// their need for operational knowledge is fairly minimal"): nothing about
// who is on the clock or arriving. The banner is the Forms inbox
// (home-lines.js); under it the hospitality order, uniform credit to
// review (team-extras.js) and celebrations coming up. No floor tiles, no
// roster line.
function rnAdminCard(v, day){
  const n = typeof hlFormsWaiting === 'function' ? hlFormsWaiting() : null;
  const rows = [];
  let first = n === null ? rnHead({text: 'Your admin work for today.'}, 'Today', 'Your admin work', 'Forms, orders and celebrations')
    : n ? rnHead({text: `${n} form${n === 1 ? '' : 's'} waiting in the inbox.`, go: 'forms'}, 'Waiting on you', `${n} form${n === 1 ? '' : 's'}`, 'in the Forms inbox')
    : rnHead({text: 'The Forms inbox is clear.', go: 'forms'}, 'Forms inbox', 'The inbox is clear', 'Nothing waiting on you', 'ok');
  // The hospitality kits' order (hospitality.js): due, late or asks waiting.
  const hs = typeof hsHomeRow === 'function' ? hsHomeRow(false) : null;
  // A late order goes before the inbox (Tim, Dec 8 2026: the banner is the most important thing).
  if(hs && hs.tone === 'bad') first = rnHead({text: rnSentence(rnCap(hs.text)), go: hs.go, kind: 'hospitality'}, 'Late', 'Hospitality order', hs.text.replace(/^hospitality order /, ''), 'bad');
  else if(hs) rows.push(hs);
  return {side: 'foh', first, rows, floorTitle: 'On your desk', title: v.name ? `Hi, ${rnFirst(v.name)}` : ''};
}

// Directors', the Admin Team's and Team Leads' cards: the day's roster is a
// tap away on the Schedule tab, which draws it the same way, with who's not
// working for a call-in (Tim, Oct 25 2026: a link, not a roster on the card).
function rnWithRoster(card, day){
  const date = day.closed ? day.next : today;
  const total = rnHeadcount(rnDayRoster(date, null));
  if(!total) return card;
  const when = day.closed ? new Date(date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long'}) : 'today';
  // A Team Lead's is a quiet line, not a tile (Tim, Dec 6 2026); the Admin
  // Team's banner already says it.
  if(card.floorTitle) return card;
  const row = card.quietRoster
    ? rnWith(rnRow('', `On the schedule ${when}: ${total} ${total === 1 ? 'person' : 'people'} · see who’s working`, '', `schedule:${date}`, ''), {icon: 'team'})
    : rnRow(String(total), `on the schedule ${when} · see who’s working`, '', `schedule:${date}`, '');
  if(card.fold) row.more = true;
  card.rows.push(row);
  return card;
}

// ----- This iPad's side (Tim, Oct 23 2026) -----
// A shared iPad lives up front or in the kitchen. Without a sign-in, a
// switch on the card picks which, remembered on the iPad: the kitchen gets
// its own card (in Spanish too), and Set Ups and Waste open on its side.
const RN_SIDE_KEY = 'cfaBudaSide';
const RN_PM_FROM = 14 * 60;      // PM shifts start at 2 PM: the break count switches to them then
const RN_PM_SHOWN_FROM = 13 * 60;   // a director's card shows FOH's PM breaks from 1 PM; the kitchen's stay at 2 PM (Tim, Nov 20 2026)
function rnDeviceSide(){
  try{ return localStorage.getItem(RN_SIDE_KEY) === 'boh' ? 'boh' : 'foh'; }catch(e){ return 'foh'; }
}
function rnSetDeviceSide(side){
  try{ localStorage.setItem(RN_SIDE_KEY, side === 'boh' ? 'boh' : 'foh'); }catch(e){ /* this visit only */ }
  rnApplyDeviceSide();
  renderRightNow();
}
// The side Set Ups and Waste open on. The saved Front / Back is the
// device's, for an iPad nobody is signed in on (and the shared PINs, which
// name nobody). Someone signed in by name opens on their own side instead
// (Tim, Dec 1 2026: "why when I'm signed in does it default me to BOH
// view?" — his phone had kept Back from the signed-out card): the kitchen
// if that's the only floor they're scheduled on today, else Front.
function rnOpeningSide(){
  const v = rnViewer();
  if(v.role === 'none' || !v.name) return rnDeviceSide();
  const sides = rnOnRoster(v.name, today).map(o => o.side);
  return sides.includes('boh') && !sides.includes('foh') ? 'boh' : 'foh';
}
// Applied when the hub loads and when who's signed in changes, never on a
// plain redraw: the pages' own switches still work until then.
let rnSideFor = null;
function rnApplySideOnChange(v){
  const who = `${v.role}|${rnPrefKey(v.name)}`;
  if(rnSideFor === who) return;
  const first = rnSideFor === null;
  rnSideFor = who;
  if(!first) rnApplyDeviceSide();   // the first one is the load's (stateLoaded, below)
}
function rnApplyDeviceSide(){
  const side = rnOpeningSide();
  ['#posToggle', '#logToggle'].forEach(sel => {
    const b = document.querySelector(`${sel} .toggle-btn[data-section="${side}"]`);
    if(b && !b.classList.contains('active')) b.click();
  });
}

// What's left to make on the Prep Board today: [{name, left}], and the totals.
function rnPrepLeft(){
  if(typeof pbForecast !== 'function' || typeof pbMade !== 'function') return null;
  const items = (pbForecast(today).stats || []).filter(it => it.buildTo > 0);
  if(!items.length) return null;
  const left = items.map(it => ({name: it.name, left: Math.max(0, it.buildTo - pbMade(today, it.name))})).filter(x => x.left > 0)
    .sort((a, b) => b.left - a.left);
  return {left, units: left.reduce((t, x) => t + x.left, 0)};
}

// The breaks not yet marked taken: the morning shifts' until 2 PM, then the
// afternoon's (Tim: PM shifts start at 2). After the switch the count still
// carries the earlier shifts' breaks that fall in the afternoon, and any
// earlier one not yet taken by someone still on the clock, so it matches the
// breaks roster on Set Ups (Tim, Nov 23 2026: a mid shift from 11 with its
// break at 3:45 was missing from "PM breaks left").
function rnBreaksLeft(side, now, pmShownFrom){
  const plan = typeof breakPlanFor === 'function' ? breakPlanFor(side, today) : {breaks: []};
  const all = (plan.breaks || []).filter(b => b.start !== null);
  const open = b => !completedBreaks[breakKeyFor(b.name, today, side)];
  const from = pmShownFrom || RN_PM_FROM;
  const pmNow = now >= from;
  const list = pmNow
    ? all.filter(b => b.from >= RN_PM_FROM || b.start >= from || (open(b) && !(b.to <= now)))
    : all.filter(b => b.from < RN_PM_FROM);
  const left = list.filter(open).sort((a, b) => a.start - b.start);
  return {pm: pmNow, total: list.length, left};
}

// The day's kitchen waste and the item that cost the most.
function rnKitchenWaste(){
  const mine = (typeof entries !== 'undefined' ? entries : []).filter(e => e.section === 'boh' && wasteEntryDay(e) === today);
  const by = {};
  mine.forEach(e => { by[e.name] = (by[e.name] || 0) + (Number(e.cost) || 0); });
  const top = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
  return {total: wasteTodayTotal('boh'), top: top ? {name: top[0], cost: top[1]} : null};
}

// The kitchen iPad, nobody signed in: what to make, the breaks left, Food
// Safety, the kitchen's waste.
function rnKitchenCard(day){
  const rows = [];
  let first = null;
  if(!day.closed){
    const prep = rnPrepLeft();
    // The banner (Tim, Dec 8 2026: every Home has one): what's still to prep,
    // else the Food Safety walkthrough not done yet, else all prep made.
    const fs0 = rnFoodSafety();
    if(prep && prep.left.length){
      first = rnHead({text: `${prep.units} still to prep.`, es: esText('Still to prep', prep.units), go: 'prepboard', kind: 'prep'},
        'Still to prep', `${prep.units} to make`, prep.left.slice(0, 3).map(x => `${x.name} ${x.left}`).join(' · ') + (prep.left.length > 3 ? ` · ${prep.left.length - 3} more` : ''), '');
    } else if(fs0 && fs0.done < fs0.total){
      first = rnHead({text: `Food Safety walkthrough: ${fs0.done} of ${fs0.total} done.`, es: esText('Food Safety walkthrough'), go: 'foodsafety', kind: 'foodsafety'},
        'Food Safety walkthrough', `${fs0.done} of ${fs0.total} done`, '', '');
      first.bar = fs0.done / fs0.total;
    } else if(prep){
      first = rnHead({text: 'All prep made for today.', es: esText('All prep made today'), go: 'prepboard', kind: 'prep'}, 'Prep', 'All prep made', 'for today', 'ok');
    }
    if(prep && !(first && first.kind === 'prep')){
      rows.push(prep.left.length
        ? rnRow(String(prep.units), `still to prep: ${prep.left.slice(0, 3).map(x => `${x.name} ${x.left}`).join(' · ')}${prep.left.length > 3 ? ` · ${prep.left.length - 3} more` : ''}`, esText('Still to prep', prep.units), 'prepboard', 'warn')
        : rnRow('0', 'All prep made for today', esText('All prep made today'), 'prepboard', 'ok'));
    }
    const br = rnBreaksLeft('boh', day.now);
    if(br.total){
      const next = br.left[0];
      const label = br.pm ? 'PM' : 'AM';
      rows.push(rnWith(rnRow(String(br.left.length), `${label} break${br.left.length === 1 ? '' : 's'} left (of ${br.total})${next ? ` · next: ${suDisplayName(next.name)} ${rnClock(next.start)}` : ''}`,
        [esText(br.pm ? 'PM breaks left' : 'AM breaks left', br.left.length, br.total), next ? esText('Next break', suDisplayName(next.name), rnClock(next.start)) : ''].filter(Boolean).join(' · '),
        `breaks:boh`, br.left.length ? '' : 'ok'), {bar: (br.total - br.left.length) / br.total}));
    }
    const fs = rnFoodSafety();
    if(!(first && first.kind === 'foodsafety')) rows.push(rnRow(fs ? `${fs.done}/${fs.total}` : '0', 'Food Safety walkthrough today', esText('Food Safety walkthrough'), 'foodsafety', fs && fs.done === fs.total ? 'ok' : ''));
    const w = rnKitchenWaste();
    rows.push(rnRow(rnMoney(w.total), `kitchen waste today${w.top ? ` · most: ${w.top.name} ${rnMoney(w.top.cost)}` : ''}`,
      [esText('Kitchen waste today'), w.top ? esText('Most wasted', w.top.name, rnMoney(w.top.cost)) : ''].filter(Boolean).join(' · '), 'waste', ''));
  }
  rows.push(rnRow('', 'Sign in with your clock-in PIN to see your spot', esText('Sign in to see your spot'), 'signin', ''));
  return {side: 'boh', first, rows, team: true, title: '', sideSwitch: true};
}

// Nobody signed in: the day's marketing events and a way to sign in (Tim,
// Oct 28 2026: the spots set, zones and waste are the leaders'), or the
// kitchen's card on a kitchen iPad.
function rnTeamCard(day){
  if(typeof hubLockedOut === 'function' && hubLockedOut()) return rnLockedCard();
  if(rnDeviceSide() === 'boh') return rnKitchenCard(day);
  // The front counter (Tim, Dec 6 2026; it was the timers alone): who's
  // leading the shift, where the zone handoff stands (a count, never red:
  // what's wrong is the leaders'), the timers, and the day's events after.
  const rows = [];
  let first = null;
  if(!day.closed){
    const i = rnDaypartIndex('foh', day.now), dp = fohDayparts[i];
    const hand = rnHandoff(today);
    // The banner (Tim, Dec 8 2026): a timer that's late, else the next one
    // due, else the zone handoff as a count (never red: what's wrong is the leaders').
    first = rnTimerHead();
    if(hand){
      const done = hand.zones.filter(z => z.done).length;
      if(!first) first = rnHead({text: `${done} of ${hand.zones.length} zones reset for ${hand.title}.`, go: `zone:${hand.name}`, kind: 'zones'},
        `Zones reset · ${hand.title} at ${rnClock(hand.at)}`, `${done} of ${hand.zones.length}`, '', done === hand.zones.length ? 'ok' : '');
      else rows.push(rnRow(`${done}/${hand.zones.length}`, `zones reset · ${hand.title} at ${rnClock(hand.at)}`, '', `zone:${hand.name}`, done === hand.zones.length ? 'ok' : ''));
    }
    if(!first || first.kind !== 'timer') rnTimerRows().forEach(r => rows.push(r));
    const lead = day.now >= day.opensAt ? rnLeading('foh', today, i) : [];
    if(lead.length) rows.push(rnWith(rnRow('', `Leading the shift: ${lead.map(suDisplayName).join(', ')}`, '', `setups:foh|${today}|${dp.name}`), {who: lead[0]}));
  }
  rows.push(rnRow('', 'Sign in with your clock-in PIN to see your spot', '', 'signin', ''));
  return {side: 'foh', first, rows, team: true, title: '', sideSwitch: true, floorTitle: 'Today'};
}

// A phone nobody signed in on, with sign-in required (Tim, Dec 6 2026:
// "greatly restrict what a non-signed in phone can access to mainly just
// content about Our Why, Training Guides, and other cultural pages"): the
// greeting and the quote stay; the banner asks for a sign-in, and the pages
// open to everyone are a tap away. No floor, no calendar, no side switch.
function rnLockedCard(){
  const rows = [
    rnWith(rnRow('', 'Our Why: vision, mission, values and how we win', '', 'ourwhy', ''), {icon: 'why'}),
    rnWith(rnRow('', 'Training Guides: what good looks like at each position', '', 'guides', ''), {icon: 'guide'}),
    rnRow('', 'Sign in with your clock-in PIN', '', 'signin', ''),
  ];
  return {side: 'foh', rows, team: true, title: '', locked: true, floorTitle: 'Open to everyone',
          first: {k: 'Signed out', big: 'Sign in to see today', text: 'Sign in to see today',
                  sub: 'Set Ups, the schedule, Lists and the rest open with your clock-in PIN', go: 'signin', tone: ''}};
}

// Under it (Tim, Dec 6 2026: "I like 1 and 3"): a welcome for someone new,
// who often isn't on the PIN report yet, with the "Before your shift" lines
// directors type in Manage → Home Page (homeData, sent to a locked-out phone),
// and how to sign in. Both carry Spanish: whoever holds a signed-out phone
// may be the kitchen's.
function rnStepHome(){
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  return /CriOS\//.test(ua) ? 'Tap Share in the address bar, then Add to Home Screen.'
    : /iPhone|iPad|iPod/.test(ua) ? 'Tap Share at the bottom of Safari, then Add to Home Screen.'
    : 'Open the browser menu, then Add to Home screen or Install app.';
}
function rnLockedExtraHtml(){
  const step = rnStepHome();
  const es = t => esSpan(esText(t), true);
  const before = rnBeforeShift(true);
  const welcome = `<section class="rn-sec rn-new rn-welcome" aria-label="New here?">
      <h3 class="rn-sec-h">${RN_SEC_ICONS.new}<span>New here?${esSpan(esText('New here?'), false)}</span></h3>
      <p>We’re glad you’re here. Ask anything, anytime.${es('Glad you are here')}</p>
      ${before ? `<div class="rn-new-before"><h4>Before your shift${esSpan(esText('Before your shift'), false)}</h4><ul>${before.en.map(l => `<li>${escapeHtml(l)}</li>`).join('')}${before.es.map(l => `<li class="es" lang="es">${escapeHtml(l)}</li>`).join('')}</ul></div>` : ''}
      <p class="rn-welcome-go"><button type="button" class="ld-link" data-rn-go="guides">Learn your first position in the Training Guides</button>${es('Learn your first position')}</p>
    </section>`;
  const how = `<section class="rn-sec rn-howto" aria-label="How to sign in">
      <h3 class="rn-sec-h">${RN_SEC_ICONS.day}<span>How to sign in${esSpan(esText('How to sign in'), false)}</span></h3>
      <ol class="rn-howto-steps">
        <li><b>Your clock-in PIN</b> is the 6-digit PIN you clock in with. Tap Sign in and type it.${es('Sign in with the PIN you clock in with')}</li>
        <li><b>Not working?</b> You may not be on the hub’s list yet. Ask a director or the Admin Team.${es('Ask a director or the Admin Team')}</li>
        <li><b>Once is enough.</b> Your phone stays signed in until you sign out.${es('Your phone stays signed in')}</li>
        <li><b>Add Ops Hub to your Home Screen.</b> ${escapeHtml(step)}${es(step)}</li>
      </ol>
    </section>`;
  return {welcome, how};
}

// The counter tablet's timers on the signed-out Front card (Tim, Nov 18
// 2026): the ones due now, else the next one coming. Read from the Timers
// page's own rules (timers.js TimersPage.peek) once the rest of the hub has
// loaded, at most every RN_TIMERS_EVERY while Home is up; until then, or
// offline, the card simply doesn't have the line.
const RN_TIMERS_EVERY = 60 * 1000;
let rnTimers = {at: 0, list: null};
function rnTimersLoad(){
  // Timers are Team Leads' and up and the store devices' (sign-in.js
  // siTimersOpen; Tim, Dec 14 2026): any other phone has no timer lines.
  if(!(typeof siTimersOpen === 'function' && siTimersOpen())){ rnTimers.list = null; return; }
  if(typeof TimersPage === 'undefined' || typeof TimersPage.peek !== 'function') return;
  if(typeof mgrStatusKnown !== 'undefined' && !mgrStatusKnown) return;     // not until it's known nobody is signed in (manage-and-import.js)
  if(Date.now() - rnTimers.at < RN_TIMERS_EVERY) return;
  rnTimers.at = Date.now();
  TimersPage.peek().then(list => {
    rnTimers.list = list;
    const home = document.getElementById('homeView');
    if(home && home.classList.contains('active')) renderRightNow();
  }).catch(() => {});
}
function rnTimerRows(){
  rnTimersLoad();
  const list = rnTimers.list || [];
  const due = list.filter(t => t.cls === 'late' || t.cls === 'missed');
  if(due.length) return [rnRow(String(due.length), `timer${due.length === 1 ? '' : 's'} due now: ${due.map(t => t.name).join(', ')}`, '', 'timers', 'bad')];
  const next = list.filter(t => t.cls === 'ok' || t.cls === 'soon').sort((a, b) => a.left - b.left)[0];
  if(!next) return [];
  const min = Math.max(1, Math.round(next.left / 60000));
  return [rnRow(`${min}m`, `until the next timer: ${next.name}`, '', 'timers', next.cls === 'soon' ? 'warn' : '')];
}

// The front counter's banner: a timer that's late or missed, else the next one due.
function rnTimerHead(){
  rnTimersLoad();
  const list = rnTimers.list || [];
  const due = list.filter(t => t.cls === 'late' || t.cls === 'missed');
  if(due.length){
    const t = due[0], also = due.slice(1).map(x => x.name).join(', ');
    return rnHead({text: `Timer due now: ${due.map(x => x.name).join(', ')}.`, go: 'timers', kind: 'timer'},
      'Timer due now', t.name, [t.cls === 'missed' ? 'missed' : 'late', also ? `also ${also}` : ''].filter(Boolean).join(' · '), 'bad');
  }
  const next = list.filter(t => t.cls === 'ok' || t.cls === 'soon').sort((a, b) => a.left - b.left);
  if(!next.length) return null;
  const min = m => Math.max(1, Math.round(m.left / 60000));
  return rnHead({text: `Next timer: ${next[0].name}, due in ${min(next[0])} min.`, go: 'timers', kind: 'timer'},
    'Next timer', next[0].name, [`due in ${min(next[0])} min`, next[1] ? `then ${next[1].name} in ${min(next[1])} min` : ''].filter(Boolean).join(' · '), '');
}

// The Front / Kitchen switch on a signed-out card.
function rnSideSwitchHtml(){
  const side = rnDeviceSide();
  const btn = (s, en, es) => `<button type="button" class="rn-side-btn${side === s ? ' is-on' : ''}" data-rn-side="${s}" aria-pressed="${side === s}">${en} <span class="rn-side-es" lang="es">${es}</span></button>`;
  return `<div class="rn-side" role="group" aria-label="This iPad: front or back of house">${btn('foh', 'Front', esText('Front'))}${btn('boh', 'Back', esText('Back'))}</div>`;
}

// A Team Member's, Trainer's and new hire's banner, past what their card
// worked out (Tim, Dec 8 2026: "the most important piece of information to
// that team member"; home-lines.js has the parts): a break and their zone
// stay first. A Trainer on the clock: who they're training now. A new hire
// on their spot: their day, and a tap to its Training Guide. Before a shift
// or on a day off: their birthday or work anniversary. A line the banner
// now says leaves the rows (`drop`).
function rnBannerFor(v, card, day){
  const f = card.first;
  if(!f || !card.team || card.sideSwitch || card.locked || !v.name) return;
  const boh = card.side === 'boh';
  let head = null;
  if(v.role === 'trainer' && (f.kind === 'spot' || f.kind === 'nospot') && typeof hlTrainingHead === 'function') head = hlTrainingHead(day, boh);
  if(!head && card.newHire && f.kind === 'spot' && typeof hlNewHireHead === 'function') head = hlNewHireHead(f, card);
  if(!head && (f.kind === 'starts' || f.kind === 'dayoff') && typeof hlCelebrateHead === 'function') head = hlCelebrateHead(v, boh);
  if(!head) return;
  card.first = head;
  if(typeof head.drop === 'function') card.rows = card.rows.filter(r => !head.drop(r));
}
function rnCardFor(v, day){
  const card = rnCardForRole(v, day);
  // My level, PTO and uniform credit, and the Admin Team's requests to review
  // (team-extras.js; Tim, Oct 28 2026). Only the signed-in person's own.
  // Someone in a Trainer or Team Lead trial: one line, where they are and
  // what's next, a tap to their trial (trials.js; Tim, Dec 3 2026).
  const trial = card.team && typeof trHomeRow === 'function' ? trHomeRow(v, card.side === 'boh') : null;
  if(trial) card.rows.push(trial);
  const own = card.team && !card.sideSwitch;
  // A Trainer's new hires today, the PEA for each and their own PEAs given
  // (home-lines.js; Tim, Dec 6 2026).
  if(own && v.role === 'trainer' && typeof hlTrainerRows === 'function') hlTrainerRows(v, card, day).forEach(r => card.rows.push(r));
  // Their PEA: every score as a row of chips, a tap to that position's card
  // and guide (Tim, Dec 11 2026; one line from Dec 6, a grid before that).
  const pea = own ? rnPeaRow(card.side === 'boh') : null;
  if(pea) card.rows.push(pea);
  // What's being celebrated about them today, first; a planner's count of
  // what's coming (home-lines.js).
  const cel = v.name && typeof hlCelebrateRows === 'function' ? hlCelebrateRows(v, card) : [];
  card.rows = cel.filter(r => r.mine).concat(card.rows);
  if(v.name && typeof apRightNowRows === 'function') card.rows = card.rows.concat(apRightNowRows());
  card.rows = card.rows.concat(cel.filter(r => !r.mine));
  // The day's events: quiet lines after the person's own, above the way to
  // sign in on a signed-out card. Not on a new hire's card.
  if(!card.newHire && !card.locked){
    const evs = rnEventRows(day, card.side === 'boh', !!card.team);
    const at = card.sideSwitch && card.rows.length ? card.rows.length - 1 : card.rows.length;
    card.rows = card.rows.slice(0, at).concat(evs, card.rows.slice(at));
  }
  rnBannerFor(v, card, day);
  // What needs someone stays on top; the rest folds under "More about today".
  if(card.fold) card.rows = card.rows.filter(r => !r.more).concat(card.rows.filter(r => r.more));
  return card;
}
// ----- New hires (Tim, Nov 20 2026) -----
// Someone in their first 60 days gets a card made for them: a welcome by
// name with their day number, who's with them on their spot, who to find
// when they walk in, the positions they've worked so far, and what to know
// before a shift (the store's own words, typed in Manage → Home Page). The
// hub knows them by the "In training" tag HotSchedules puts on their shifts
// (weekly-roster-import.js), today or in the coming week, or by a hire date
// in Our Team inside the 60 days (team-extras.js apMine, their own only).
// One mark since Dec 17 2026 (Tim: "address the disunity between profiles,
// new hires, pin reports"; onboarding.js): the server's answer for them
// (`apMine.training`, app.py _training_of) is their day counted from their
// first shift, as New Hires counts it, or `off` when Profiles marks them not
// in training or done, which the roster's tag doesn't undo. A server that
// sends no answer leaves the hire date, as before. 60 days, New Hires' window.
const RN_NEW_DAYS = 60;
function rnNewHire(v, date){
  const mine = typeof apMine !== 'undefined' && apMine && rnSame(apMine.name, v.name) ? apMine : null;
  const said = mine && mine.training && typeof mine.training === 'object' ? mine.training : null;
  if(said && said.off) return null;
  const hired = !said && mine && /^\d{4}-\d{2}-\d{2}$/.test(mine.hireDate || '') ? mine.hireDate : '';
  const n = said ? (said.day > 0 ? said.day : null)
    : hired ? Math.round((new Date(today + 'T12:00:00') - new Date(hired + 'T12:00:00')) / 86400000) + 1 : null;
  const inDays = n !== null && n >= 1 && n <= RN_NEW_DAYS;
  let tagged = false;
  for(let i = 0; i < 7 && !tagged; i++) tagged = rnOnRoster(v.name, rnAddDays(date, i)).some(o => o.entry.training);
  if(n !== null && n > RN_NEW_DAYS && !tagged) return null;
  return tagged || inDays ? {day: inDays ? n : null} : null;
}
// The positions someone has been placed on up to today, by how often, by the
// spot's family ("iPOS 2 LANE 1" is iPOS, "Host 1 (Captain)" is Host).
function rnPositionsSoFar(names){
  const count = {};
  Object.keys(posAssignments).forEach(key => {
    const [side, date, dpName, slot] = key.split('||');
    if(!slot || date > today || slot === SU_LEAD_CAPTAIN) return;
    if(date === today){            // today's count once the daypart has started
      const dp = (side === 'foh' || side === 'boh' ? suDaypartsFor(side) : []).find(d => d.name === dpName);
      if(!dp || parseDaypartTimeToMinutes(dp.time) > rnNowMins()) return;
    }
    if(!suSplitNames(posAssignments[key]).some(n => names.some(x => rnSame(n, x)))) return;
    const pos = slot.replace(/\s*\(.*$/, '').replace(/\s*\d.*$/, '').trim() || slot;
    count[pos] = (count[pos] || 0) + 1;
  });
  return Object.keys(count).sort((a, b) => count[b] - count[a] || a.localeCompare(b));
}
function rnBeforeShift(boh){
  const d = typeof homeData !== 'undefined' && homeData && homeData.newHire ? homeData.newHire : {};
  const lines = s => String(s || '').split('\n').map(x => x.trim()).filter(Boolean);
  const en = lines(d.en), es = boh ? lines(d.es) : [];
  return en.length || es.length ? {en, es} : null;
}
function rnNewHireCard(card, v, day){
  const date = day.closed ? day.next : today;
  const nh = rnNewHire(v, date);
  if(!nh) return card;
  const on = rnOnRoster(v.name, date);
  const names = [v.name, ...on.map(o => o.entry.name)];
  const mine = n => names.some(x => rnSame(n, x));
  const boh = card.side === 'boh';
  const rows = [];
  // Today's position opens its Training Guide, and this week's position on
  // their plan (home-lines.js; Tim, Dec 6 2026: "Yes definitely").
  if(typeof hlNewHireRows === 'function') hlNewHireRows(v, boh, date).forEach(r => rows.push(r));
  // Who's on their spot with them, now or at their next one: their trainer, most days.
  const spots = rnSpotsFor(names, date);
  const at = s => parseDaypartTimeToMinutes(s.dp.time);
  const spot = day.closed ? spots[0] : spots.filter(s => daypartTimeWindow(suDaypartsFor(s.side), s.dpIndex).endMin > day.now)[0];
  if(spot){
    const others = suSplitNames(posAssignments[[spot.side, date, spot.dp.name, spot.slot].join('||')]).filter(n => !mine(n));
    if(others.length) rows.push(rnWith(rnRow('', `With you on ${spot.slot}: ${others.map(suDisplayName).join(', ')}`, esText('With you on your spot'), `setups:${spot.side}|${date}|${spot.dp.name}`), {who: others[0]}));
  }
  // Their trainer for that stretch, from Set Ups (new-hires.js; Tim, Dec 1 2026), when not on the same spot.
  const tr = spot && typeof nhTrainerFor === 'function' ? nhTrainerFor(spot.side, date, spot.dpIndex, v.name) : null;
  if(tr && !suSplitNames(posAssignments[[spot.side, date, spot.dp.name, spot.slot].join('||')]).some(n => rnSame(n, tr.name))){
    const at = Object.keys(posAssignments).find(k => k.startsWith([spot.side, date, spot.dp.name].join('||') + '||') && suSplitNames(posAssignments[k]).some(n => rnSame(n, tr.name)));
    rows.push(rnWith(rnRow('', `Your trainer: ${suDisplayName(tr.name)}${at ? ` on ${at.split('||')[3]}` : ''}`, esText('Your trainer'), `setups:${spot.side}|${date}|${spot.dp.name}`), {who: tr.name}));
  }
  // Who to find when they walk in: the Lead Captain when their shift starts.
  const starts = on.map(o => rnShiftStart(o.entry)).filter(m => m !== null);
  const startsAt = starts.length ? Math.min(...starts) : null;
  const floor = on.filter(o => RN_FLOOR.includes(o.side));
  if(floor.length && startsAt !== null && (day.closed || startsAt > day.now)){
    const side = floor[0].side, i = rnDaypartIndex(side, startsAt);
    const lead = rnLeading(side, date, i).filter(n => !mine(n));
    if(lead.length){
      rows.push(rnWith(rnRow('', `When you walk in, find ${lead.map(suDisplayName).join(' or ')}`, esText('When you walk in, find NAME', lead.map(suDisplayName).join(' o ')), `setups:${side}|${date}|${suDaypartsFor(side)[i].name}`), {who: lead[0]}));
      card.rows = card.rows.filter(r => !r.text.startsWith('Leading the shift'));   // said once
    }
  }
  // What to know before a shift, until theirs has started.
  const before = day.closed || startsAt === null || startsAt > day.now;
  const so = rnPositionsSoFar(names);
  if(so.length) rows.push(rnRow(String(so.length), `position${so.length === 1 ? '' : 's'} so far: ${so.slice(0, 5).join(', ')}${so.length > 5 ? '…' : ''}`, esText('Positions so far'), 'mine', ''));
  // Under their spot and shift, above the rest.
  const keep = card.rows.findIndex(r => !/^(Now|Next|Later|Your shift)\b/.test(r.text) && !/^\d+:\d+$/.test(r.n));
  const cut = keep === -1 ? card.rows.length : keep;
  card.rows = card.rows.slice(0, cut).concat(rows, card.rows.slice(cut));
  card.title = `Welcome, ${rnFirst(v.name)}`;
  card.newHire = {day: nh.day, of: RN_NEW_DAYS, before: before ? rnBeforeShift(boh) : null};
  if(typeof hlWantPlan === 'function') hlWantPlan();
  return card;
}
// One encouraging line on the new hire's card (Tim, Dec 8 2026): Day 1 says
// everyone started there; their last day of the card says how far they've
// come; every other day, glad you're here.
function rnNewHireCheer(nh, esLine){
  if(nh.day === 1) return `<p>Everyone here started on Day 1. Ask anything, anytime.${esLine(esText('Everyone here started on Day 1'))}</p>`;
  if(nh.day && nh.day === nh.of) return `<p>${nh.of} days in. Look how far you’ve come.${esLine(esText('N days in, look how far you have come', nh.of))}</p>`;
  return `<p>We’re glad you’re here. Ask anything, anytime.${esLine(esText('Glad you are here'))}</p>`;
}
function rnNewHireHtml(nh, boh){
  if(!nh) return '';
  const es = t => boh && t ? esSpan(t, false) : '';
  const esLine = t => boh && t ? esSpan(t, true) : '';
  return `<section class="rn-sec rn-new" aria-label="Your first ${nh.of} days">
      <h3 class="rn-sec-h">${RN_SEC_ICONS.new}<span>Your first ${nh.of} days${es(esText('Your first 60 days'))}</span></h3>
      ${nh.day ? `<div class="rn-new-day"><b>Day ${nh.day}</b><span>of ${nh.of}${es(esText('Day N of M', nh.day, nh.of))}</span>${rnRingHtml(nh.day / nh.of)}</div>` : ''}
      ${rnNewHireCheer(nh, esLine)}
      ${nh.before ? `<div class="rn-new-before"><h4>Before your shift${es(esText('Before your shift'))}</h4><ul>${nh.before.en.map(l => `<li>${escapeHtml(l)}</li>`).join('')}${nh.before.es.map(l => `<li class="es" lang="es">${escapeHtml(l)}</li>`).join('')}</ul></div>` : ''}
    </section>`;
}

function rnCardForRole(v, day){
  if(v.role === 'member') return rnNewHireCard(rnPersonCard(v, day), v, day);
  if(v.role === 'trainer') return rnPersonCard(v, day);
  if(v.role === 'lead') return rnWithRoster(Object.assign(rnLeadCard(v, day, false), {quietRoster: true}), day);
  if(v.role === 'admin') return rnWithRoster(rnAdminCard(v, day), day);
  if(v.role === 'director' || v.role === 'manager') return rnWithRoster(rnLeadCard(v, day, true), day);
  return rnTeamCard(day);
}

// ----- Today on the calendar (Tim, Oct 25 2026; quiet lines since Nov 21 2026: rnEventRows) -----
// A store event on a Thursday was missed, and it cost us. So the day's
// events from the Calendar (events.js) open every Right Now card, for every
// role, signed in or not, in a block nobody scrolls past: what's on, and
// whether it's on now, coming up or over. The short ones (a week or less:
// Family Night, Free Breakfast Tuesday, No School) get the block; the
// month-long ones (the samples) ride along on one quieter "Also running"
// line, so the block only stands out when something is special. The next
// open day's events sit under it, a day's warning. Before opening it shows
// today's; after close and on Sunday, the next open day's. A tap opens that
// one event on its own, not the whole calendar. Leadership meetings show
// only to managers, as on the Calendar (eventsList).
const RN_EV_SPECIAL_DAYS = 7;          // longer than a week: "Also running"
// What team members see (Tim, Oct 28 2026): the marketing events, In store
// and Drive Thru (the promos, Free Breakfast Tuesday, Family Night, Pack the
// Drive Thru). Community Outreach and the samples are leaders' only.
const RN_TEAM_KINDS = ['instore', 'drivethru'];
const RN_EV_SOON = 120;                // "in 45 min" within two hours
const RN_ICON_CAL = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>';
const RN_ICON_X = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function rnEvSpecial(ev){ return typeof evSpanDays !== 'function' || evSpanDays(ev) <= RN_EV_SPECIAL_DAYS; }

// Where an event stands at `now` on its day: {state, text, es}. `live` is
// false when the card looks ahead to a day that hasn't started.
function rnEvWhen(ev, now, live){
  const s = evMinutes(ev.from), e = evMinutes(ev.to);
  if(s === null) return {state: 'allday', text: 'All day', es: esText('All day')};
  const at = evClock(ev.from), until = e === null ? '' : evClock(ev.to);
  if(!live || now < s){
    const soon = live && s - now <= RN_EV_SOON;
    const left = s - now >= 60 ? `${Math.floor((s - now) / 60)} h${(s - now) % 60 ? ' ' + (s - now) % 60 + ' min' : ''}` : `${s - now} min`;
    return {state: soon ? 'soon' : 'later', text: `${evTimeText(ev)}${soon ? ` · starts in ${left}` : ''}`, es: esText('Starts at TIME', at)};
  }
  if(e === null || now < e) return {state: 'now', text: until ? `Happening now · until ${until}` : 'Happening now', es: esText('Happening now until TIME', until)};
  return {state: 'done', text: `Ended at ${until}`, es: esText('Ended at TIME', until)};
}

// The block's model: the day it's for, its special events (now first, then
// coming up, all day, and over last), the long ones, and the next day's.
function rnEvents(day, team){
  if(typeof eventsOn !== 'function') return null;
  const live = !day.closed;
  const date = live ? today : day.next;
  const on = d => eventsOn(d).filter(ev => !team || RN_TEAM_KINDS.includes(ev.kind));
  const all = on(date);
  const order = {now: 0, soon: 1, later: 2, allday: 3, done: 4};
  const special = all.filter(rnEvSpecial).map(ev => ({ev, when: rnEvWhen(ev, day.now, live)}))
    .sort((a, b) => order[a.when.state] - order[b.when.state]);
  const ongoing = all.filter(ev => !rnEvSpecial(ev));
  let next = null;
  if(live){
    const ids = new Set(all.map(ev => ev.id));
    const list = on(day.next).filter(rnEvSpecial).filter(ev => !ids.has(ev.id));
    if(list.length) next = {date: day.next, list};
  }
  if(!special.length && !ongoing.length && !next) return null;
  return {date, live, special, ongoing, next};
}

function rnWeekday(iso){ return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long'}); }

// Quiet lines among the card's others (Tim, Nov 21 2026: the navy block
// under the title was louder than a person's own day; it had been there
// since Oct 25, after a missed event). One line an event still to come or
// on now ("Now" in red while it runs), one for the all-day and long ones, one for the
// next open day. An event that's over drops off. A tap still opens the
// event on its own. New hires don't get them (rnCardFor).
function rnEventRows(day, boh, team){
  const m = rnEvents(day, team);
  if(!m) return [];
  const go = (ev, date) => `event:${ev.id}|${date}`;
  const dot = (row, ev) => { row.color = (EVENT_KINDS[ev.kind] || EVENT_KINDS.note).color; return row; };
  const head = m.live ? 'today' : rnWeekday(m.date);
  const rows = m.special.filter(x => x.when.state !== 'done' && x.when.state !== 'allday').map(({ev, when}) =>
    dot(rnRow(when.state === 'now' ? 'Now' : '', `${head}: ${ev.title} · ${when.text}`, boh ? when.es || esText('Today on the calendar') : '', go(ev, m.date), when.state === 'now' ? 'bad' : ''), ev));
  // All day and the long ones share one line.
  const also = m.special.filter(x => x.when.state === 'allday').map(x => x.ev).concat(m.ongoing);
  if(also.length) rows.push(dot(rnRow('', `${rows.length ? 'also ' : ''}${head}: ${also.map(ev => ev.title).join(', ')}`, boh ? esText('Also running') : '', go(also[0], m.date), ''), also[0]));
  if(m.next){
    const label = m.next.date === rnAddDays(today, 1) ? 'tomorrow' : rnWeekday(m.next.date);
    const ev = m.next.list[0], more = m.next.list.length - 1;
    rows.push(dot(rnRow('', `${label}: ${ev.title}${ev.from ? ` · ${evClock(ev.from)}` : ''}${more ? ` · +${more} more` : ''}`, boh && label === 'tomorrow' ? esText('Tomorrow') : '', go(ev, m.next.date), ''), ev));
  }
  return rows;
}

// One event on its own: what it is, when, where it stands, the detail and
// the notes, with the calendar a tap further for anyone who wants it.
function rnEventSheetHtml(ev, date, boh){
  const es = t => boh && t ? esSpan(t, true) : '';
  const k = EVENT_KINDS[ev.kind] || EVENT_KINDS.note;
  const live = date === today && !rnDay().closed;
  const when = rnEvWhen(ev, rnNowMins(), live);
  const dayText = new Date(date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric'});
  const runs = ev.end && ev.end !== ev.date ? evWhenText(ev).split(' · ')[0] : '';
  // The calendar's notes, then the events page's details (events.js).
  const notes = (Array.isArray(ev.notes) ? ev.notes : []).concat(Array.isArray(ev.details) ? ev.details : []);
  return `<div class="rn-evs-card" role="dialog" aria-modal="true" aria-labelledby="rnEvsTitle" style="--ev:${k.color}">
      <button type="button" class="rn-evs-x" data-rn-evs-close aria-label="Close">${RN_ICON_X}</button>
      <span class="rn-evs-kind"><i aria-hidden="true"></i>${escapeHtml(k.label)}</span>
      <h2 id="rnEvsTitle">${escapeHtml(ev.title)}</h2>
      <p class="rn-evs-when">${escapeHtml(dayText)} · ${escapeHtml(ev.from ? evTimeText(ev) : 'All day')}</p>
      ${when.state !== 'allday' && when.state !== 'later' ? `<p class="rn-evs-state is-${when.state}">${escapeHtml(when.text)}${es(when.es)}</p>` : ''}
      ${runs ? `<p class="rn-evs-runs">Runs ${escapeHtml(runs)}</p>` : ''}
      ${ev.detail ? `<p class="rn-evs-detail">${escapeHtml(ev.detail)}</p>` : ''}
      ${notes.length ? `<h3>What to know${es(esText('What to know'))}</h3><ul>${notes.map(n => `<li>${escapeHtml(n)}</li>`).join('')}</ul>` : ''}
      <button type="button" class="rn-evs-cal" data-rn-evs-cal>${RN_ICON_CAL}Open the calendar${es(esText('Open the calendar'))}</button>
    </div>`;
}

let rnEvsReturn = null;   // the row that opened the sheet: focus goes back to it
function rnOpenEvent(id, date, from){
  const ev = typeof eventsList === 'function' ? eventsList().find(x => x.id === id) : null;
  if(!ev) return;
  let sheet = document.getElementById('rnEvSheet');
  if(!sheet){
    sheet = document.createElement('div');
    sheet.id = 'rnEvSheet';
    sheet.className = 'rn-evs';
    document.body.appendChild(sheet);
    sheet.addEventListener('click', e => {
      if(e.target === sheet || e.target.closest('[data-rn-evs-close]')){ rnCloseEvent(); return; }
      if(e.target.closest('[data-rn-evs-cal]')){
        const d = sheet.dataset.date;
        rnCloseEvent();
        calMonth = evMonthOf(d);
        calDay = d;
        launchShowTab('calendar');
        window.scrollTo({top: 0});
      }
    });
    document.addEventListener('keydown', e => { if(e.key === 'Escape' && sheet.classList.contains('is-open')) rnCloseEvent(); });
  }
  const boh = (document.getElementById('rightNow').className || '').includes('rn-boh');
  sheet.classList.toggle('is-boh', boh);
  sheet.dataset.date = date;
  sheet.innerHTML = rnEventSheetHtml(ev, date, boh);
  sheet.classList.add('is-open');
  document.body.classList.add('rn-evs-on');
  rnEvsReturn = from || null;
  const x = sheet.querySelector('[data-rn-evs-close]');
  if(x) x.focus();
}
function rnCloseEvent(){
  const sheet = document.getElementById('rnEvSheet');
  if(!sheet) return;
  sheet.classList.remove('is-open');
  document.body.classList.remove('rn-evs-on');
  if(rnEvsReturn && document.body.contains(rnEvsReturn)) rnEvsReturn.focus();
  rnEvsReturn = null;
}

let rnMoreOpen = false;   // "More about today" stays as the person left it through the minute's redraw
const RN_ROLE_LABELS = {member: 'Team Member', trainer: 'Trainer', lead: 'Team Lead', admin: 'Admin Team', director: 'Director', manager: 'Manager', none: ''};

// A badge earned in the last few days (badges.py; Tim, Nov 23 2026): one
// line, the newest, that opens the Me page. It goes once its owner has seen
// their badges there (me-page.js keeps when, on this phone) or after three
// days (the server's NEW_DAYS).
function rnBadgeRow(card){
  const fresh = rnMine.badges || [];
  let seen = 0;
  try{ seen = +localStorage.getItem('hubBadgesSeen') || 0; }catch(e){ /* private mode */ }
  const unseen = fresh.filter(b => b.at > seen);
  if(!unseen.length) return;
  const b = unseen[0], more = unseen.length - 1;
  const level = b.levelName && b.levelName !== 'Earned' ? ' · ' + b.levelName : '';
  card.rows.push(rnWith(rnRow('', `New badge: ${b.name}${level}${more ? ` · and ${more} more` : ''}`, esText('New badge'), 'mine', 'ok'), {icon: 'badge'}));
}

// ----- Each person's own Home (Tim, Nov 25 2026) -----
// Under the banner, someone signed in by name can hide what they don't need
// and put the rest in their own order (home-edit.js draws the sheet and
// keeps it on the server under homePrefs; a copy stays on the phone so Home
// draws at once). Fixed for everyone: the greeting, the quote, the banner, a
// new hire's card and the way to sign in. A hidden line still shows while it
// needs someone (red), so hiding it never means missing it. Nothing changes
// for someone who never opens the sheet; a section added later shows, in
// its default place. Shared devices, the shared PINs and View as keep the
// default. Each line's section comes from where it taps through to
// (rnItemOf); a line that fits none always shows.
const RN_LAYOUTS = {
  team: ['celebrate', 'spots', 'guide', 'plan', 'shift', 'leading', 'zone', 'tickets', 'trial', 'training', 'given', 'pea', 'badge', 'cal'],
  lead: ['celebrate', 'shift', 'captain', 'huddle', 'openspots', 'unplaced', 'zone', 'breaks', 'tickets', 'peascores', 'newhires', 'hospitality', 'roster', 'badge', 'cal'],
  admin: ['celebrate', 'hospitality', 'review', 'coming', 'badge', 'cal'],
  // "more": everything after it folds under More about today.
  director: ['celebrate', 'week', 'openspots', 'unplaced', 'zone', 'breaks', 'tickets', 'peascores', 'newhires', 'hospitality', 'huddles', 'scoreboard', 'leaders', 'review', 'badge', 'cal', 'more', 'later', 'foodsafety', 'coming', 'roster'],
};
// Tasks off every tab for now (TASKS_SHOWN, launch-mode.js): no ticket lines
// on the card, so no "Your tickets" on Edit Home either. A saved order that
// names it is fine: rnOrderOf drops what the layout doesn't have.
if(typeof tasksShown === 'function' && !tasksShown()){
  for(const k of Object.keys(RN_LAYOUTS)) RN_LAYOUTS[k] = RN_LAYOUTS[k].filter(x => x !== 'tickets');
}
// What the sheet calls each one (the kitchen's Spanish is in the glossary).
const RN_ITEM_LABELS = {
  spots: 'Your spots', shift: 'Your shift', leading: 'Who’s leading the shift', zone: 'Your zone reset',
  tickets: 'Your tickets', trial: 'Your trial', pea: 'Your PEA', badge: 'New badges', cal: 'On the calendar',
  openspots: 'Open spots', unplaced: 'On the clock with no spot', breaks: 'Breaks due', roster: 'Today’s schedule',
  week: 'Requests for your time', leaders: 'Leaders on', review: 'Uniform credit to review',
  peascores: 'PEAs', newhires: 'New hires on today', hospitality: 'Hospitality supplies', later: 'Open later today', foodsafety: 'Food Safety walkthrough', more: 'More about today',
  // Dec 6 2026 (Tim's list): uniform credit and waste are off Home.
  celebrate: 'Celebrating you', guide: 'Today’s training guide', plan: 'Your training plan', training: 'Who you’re training', given: 'PEAs you’ve given',
  captain: 'Lead Captain', huddle: 'Your huddle', huddles: 'Huddles today', scoreboard: 'Scoreboard', forms: 'Forms waiting', coming: 'Celebrations coming up',
};
const RN_LEADER_LABELS = {zone: 'Zone resets', tickets: 'Tickets waiting on you'};
const RN_DIRECTOR_LABELS = {openspots: 'Staffed now', breaks: 'Breaks left'};
const RN_NEEDS = ['bad', 'flag'];      // a line that needs someone shows even when hidden
const RN_PREFS_KEY = 'hubHomePrefs';    // {person: {order, hidden, banner, at, dirty}}

// What the banner shows (Tim, Dec 8 2026: "Could have the ability to choose
// what shows on the banner as well? ... I really don't want to add decision
// fatigue though, because only a minority of people will go in and
// customize to that level, so they are better off with the defaults"):
// Automatic (rnBannerFor, rnDirectorHead) unless they pick one of a few of
// their sections; that section's line then becomes the banner. What needs
// them right away still wins (a red banner, a break's countdown), and a
// pick with nothing to say today leaves it Automatic. Kept with their Edit
// Home choices (`banner`, '' is Automatic).
const RN_BANNER_PICKS = {
  team: ['shift', 'pea', 'leading', 'cal'],
  lead: ['shift', 'peascores', 'newhires', 'roster', 'cal'],
  admin: ['hospitality', 'coming', 'cal'],
  director: ['peascores', 'newhires', 'huddles', 'leaders', 'cal'],
};
function rnApplyBanner(card, v, pick){
  const layout = rnLayoutOf(v);
  if(!pick || !card.first || card.sideSwitch || !(RN_BANNER_PICKS[layout] || []).includes(pick)) return card;
  const f = card.first;
  // What needs them first. A red banner that is someone else's to do (a
  // director's missed pre-huddle, `soft`) gives way to their pick (Tim, Dec
  // 11 2026: "When I try to select other banner options it still only shows
  // pre-huddle").
  if((f.tone === 'bad' && !f.soft) || f.until || f.kind === 'break' || f.kind === 'zone') return card;
  const r = card.rows.find(x => rnItemOf(x, card) === pick);
  if(!r) return card;
  const p = rnParts(r.text), big = (r.n && !/^\d+\/\d+$/.test(r.n) ? r.n + ' ' : '') + rnCap(p.value);
  const head = rnHead({text: rnSentence(rnCap(r.text)), es: r.es || '', go: r.go || '', kind: 'pick'},
    p.kicker || rnItemLabel(pick, layout), big.length <= 40 ? big : '', big.length <= 40 ? [/^\d+\/\d+$/.test(r.n) ? r.n : '', p.detail, r.note].filter(Boolean).join(' · ') : '', r.tone === 'ok' ? 'ok' : '');
  if(big.length > 40) head.text = rnSentence(big);
  const bar = rnBarOf(r);
  if(bar !== null) head.bar = bar;
  card.first = head;
  card.rows = card.rows.filter(x => x !== r);
  return card;
}

function rnLayoutOf(v){
  return ['member', 'trainer'].includes(v.role) ? 'team' : v.role === 'lead' ? 'lead' : v.role === 'admin' ? 'admin' : ['director', 'manager'].includes(v.role) ? 'director' : '';
}
function rnItemLabel(id, layout){
  return (layout === 'director' && RN_DIRECTOR_LABELS[id]) || (layout !== 'team' && RN_LEADER_LABELS[id]) || RN_ITEM_LABELS[id] || id;
}
// Only someone signed in by name, as themselves.
function rnMayEdit(v){
  return !!(v && v.name && rnLayoutOf(v) && !(typeof vaActive === 'function' && vaActive()));
}
function rnPrefKey(name){ return String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' '); }
function rnPrefsAll(){
  try{ const all = JSON.parse(localStorage.getItem(RN_PREFS_KEY) || '{}'); return all && typeof all === 'object' ? all : {}; }catch(e){ return {}; }
}
function rnPrefsFor(name){ const p = rnPrefsAll()[rnPrefKey(name)]; return p && Array.isArray(p.order) ? p : null; }
function rnPrefsKeep(name, prefs){
  const all = rnPrefsAll();
  if(prefs) all[rnPrefKey(name)] = prefs; else delete all[rnPrefKey(name)];
  try{ localStorage.setItem(RN_PREFS_KEY, JSON.stringify(all)); }catch(e){ /* private mode: this visit only */ }
}
// The saved order for a layout: what it no longer has drops out, and what
// it gained since goes in after the one before it in the default.
function rnOrderOf(saved, layout){
  const out = (saved || []).filter((k, i, a) => layout.includes(k) && a.indexOf(k) === i);
  layout.forEach((k, i) => {
    if(out.includes(k)) return;
    const before = layout.slice(0, i).reverse().find(x => out.includes(x));
    out.splice(before ? out.indexOf(before) + 1 : 0, 0, k);
  });
  return out;
}
// Which section a line belongs to, by where it taps through to.
function rnItemOf(r, card){
  const g = r.go || '', t = r.text || '';
  if(/^event:/.test(g)) return 'cal';
  if(/^tickets?(:|$)/.test(g)) return 'tickets';
  if(g === 'mine') return 'badge';
  if(g === 'mypea') return 'pea';
  if(g === 'celebrate') return r.mine ? 'celebrate' : 'coming';
  if(/^guide:/.test(g)) return 'guide';
  if(/^plan:/.test(g)) return 'plan';
  if(/^training:/.test(g)) return 'training';
  if(g === 'givepea') return 'given';
  if(g === 'forms') return 'forms';
  if(g === 'huddle') return r.mine ? 'huddle' : 'huddles';
  if(g === 'scoreboard') return 'scoreboard';
  if(/^Lead Captain: /.test(t)) return 'captain';
  if(g === 'headcount') return 'review';
  if(g === 'week') return 'week';
  if(/^myweek:/.test(g)) return 'shift';
  if(/^(my)?zone:/.test(g)) return 'zone';      // myzone: a team member's own, opened over Home
  if(g === 'trial') return 'trial';               // the person's own trial (trials.js)
  if(g === 'pea') return 'peascores';           // the PEA scoreboard's line (pea-board.js)
  if(/^newhires(:|$)/.test(g)) return 'newhires';   // the new hires on today (new-hires.js)
  if(g === 'hospitality') return 'hospitality';     // the kits' order and the asks (hospitality.js)
  if(/^breaks:/.test(g)) return 'breaks';
  if(g === 'foodsafety') return 'foodsafety';
  if(/^schedule:/.test(g)) return 'roster';
  if(/^Leading the shift: /.test(t)) return 'leading';
  if(/^open later today/.test(t)) return 'later';
  if(/ with no spot/.test(t)) return 'unplaced';
  if(/^leaders? (on|on the schedule)\b/.test(t)) return 'leaders';
  if(/^(setups|spot):/.test(g)) return card.team ? 'spots' : 'openspots';
  return '';
}
// View as (Tim, Dec 7 2026: "identical to what they would see"): the Edit
// Home choices of the person he is looking as, read from the server as them
// (view-as.js vaUrl) and kept in memory only, never beside his own on the
// phone. A look: they can't be changed from here (rnMayEdit). The Admin
// Team's card is under his own name, so it goes by the role's default.
let rnAsPrefs = {who: '', at: 0, prefs: null};
function rnSeenPrefs(v){
  if(!(typeof vaActive === 'function' && vaActive() && typeof vaUrl === 'function') || !v || !v.name || v.role === 'admin' || typeof fetch !== 'function') return null;
  const who = v.role + '|' + v.name;
  if(rnAsPrefs.who !== who || Date.now() - rnAsPrefs.at >= RN_MINE_EVERY){
    rnAsPrefs = {who, at: Date.now(), prefs: rnAsPrefs.who === who ? rnAsPrefs.prefs : null};
    fetch(vaUrl('/api/me/home'), {credentials: 'same-origin', cache: 'no-store'}).then(r => (r.ok ? r.json() : null)).catch(() => null).then(got => {
      if(rnAsPrefs.who !== who || !got) return;
      const was = JSON.stringify(rnAsPrefs.prefs);
      rnAsPrefs.prefs = got.at ? {order: got.order || [], hidden: got.hidden || [], banner: got.banner || '', at: got.at} : null;
      if(JSON.stringify(rnAsPrefs.prefs) !== was && typeof renderRightNow === 'function'){
        const home = document.getElementById('homeView');
        if(home && home.classList.contains('active')) renderRightNow();
      }
    });
  }
  return rnAsPrefs.who === who ? rnAsPrefs.prefs : null;
}

// Each role's default Home (Tim, Dec 6 2026: directors "set (and lock)
// each role's default Home"; home-edit.js draws the sheet, app.py keeps it
// under homeDefaults/<layout>): a director picks the order, what is hidden
// and what is locked for Team Members and Trainers, Team Leads, the Admin
// Team and directors. A person's own choice still goes over their role's
// default; a locked section stays as the director set it, shown or hidden.
// The server's copy rides on /api/me/home's read and is kept on the phone.
const RN_ROLE_KEY = 'hubHomeRoles';
function rnRoleDefaults(){
  try{ const all = JSON.parse(localStorage.getItem(RN_ROLE_KEY) || '{}'); return all && typeof all === 'object' ? all : {}; }catch(e){ return {}; }
}
function rnRoleKeep(roles){
  try{ localStorage.setItem(RN_ROLE_KEY, JSON.stringify(roles && typeof roles === 'object' ? roles : {})); }catch(e){ /* private mode: this visit only */ }
}
function rnRoleOf(layout){
  const r = rnRoleDefaults()[layout];
  return r && Array.isArray(r.order) ? {order: r.order, hidden: r.hidden || [], locked: r.locked || []} : null;
}
// What a Home goes by: the person's own choice (`mine`, or none) over their role's default.
function rnEffectivePrefs(v, mine){
  const layout = rnLayoutOf(v), role = rnRoleOf(layout);
  const own = mine && (mine.order.length || (mine.hidden || []).length) ? mine : null;
  if(!role) return own || (mine && mine.banner ? {order: [], hidden: [], banner: mine.banner} : null);
  const order = rnOrderOf(own && own.order.length ? own.order : role.order, RN_LAYOUTS[layout]);
  const hidden = (own ? own.hidden || [] : role.hidden).filter(k => !role.locked.includes(k)).concat(role.hidden.filter(k => role.locked.includes(k)));
  // The layout's own order is kept as none: the lines stay as the card made them.
  return {order: JSON.stringify(order) === JSON.stringify(RN_LAYOUTS[layout]) ? [] : order, hidden, banner: own ? own.banner || '' : mine && mine.banner || ''};
}
// Hide, then order: lines by their section's place, keeping their own order
// inside it; a line of no section stays after the one before it. On a
// director's card the place of "more" says what folds.
function rnApplyPrefs(card, v, prefs){
  if(!prefs || card.sideSwitch) return card;
  const layout = RN_LAYOUTS[rnLayoutOf(v)];
  if(!layout) return card;
  // An empty order is the default one: lines stay as the card made them.
  const own = prefs.order.length > 0;
  const order = rnOrderOf(prefs.order, layout), hidden = new Set(prefs.hidden || []);
  const at = k => order.indexOf(k), moreAt = own ? at('more') : -1;
  let last = -1;
  const ranked = card.rows.map((r, i) => {
    const k = rnItemOf(r, card), n = k ? at(k) : -1;
    if(n >= 0){ last = n; if(card.fold && moreAt >= 0) r.more = n > moreAt; }
    return {r, k, rank: n >= 0 ? n : last + 0.5, i};
  });
  card.rows = ranked.filter(x => !(x.k && hidden.has(x.k) && !RN_NEEDS.includes(x.r.tone)))
    .sort((a, b) => (own ? a.rank - b.rank : 0) || a.i - b.i).map(x => x.r);
  if(own) card.order = order;
  return card;
}

function renderRightNow(){
  const root = document.getElementById('rightNow');
  if(!root) return;
  rnMineLoad();
  if(typeof heSync === 'function') heSync();
  let card, day, v;
  try{
    day = rnDay();
    v = rnViewer();
    rnApplySideOnChange(v);
    card = rnCardFor(v, day);
    rnBadgeRow(card);
    // Their own Home over their role's default; View as shows that person's
    // own choices too (rnSeenPrefs), so it is the Home they see.
    if(v.name && rnLayoutOf(v)){
      const prefs = rnEffectivePrefs(v, rnMayEdit(v) ? rnPrefsFor(v.name) : rnSeenPrefs(v));
      rnApplyPrefs(card, v, prefs);
      rnApplyBanner(card, v, prefs && prefs.banner);
    }
  }catch(err){
    console.warn('Right Now card:', err);
    root.innerHTML = '';
    return;
  }
  rnGreet(v, card);
  const boh = card.side === 'boh';
  rnShownSide = card.side;
  const dp = day.closed ? null : suDaypartsFor(card.side)[rnDaypartIndex(card.side, day.now)];
  const kicker = card.kicker ? `Next up · ${card.kicker}` : day.closed ? 'The store is closed' : day.now < day.opensAt ? `Before open · ${rnShort(dp.name)} at ${rnClock(day.opensAt)}` : `Right now · ${rnShort(dp.name)}`;
  const kickerEs = card.kicker || day.closed ? '' : esText('Right now') + ' · ' + esDaypart(dp.name);
  const roleLabel = card.newHire ? 'In training' : typeof acUser !== 'undefined' && acUser && acUser.role === 'admin' ? RN_ROLE_LABELS.admin : RN_ROLE_LABELS[v.role];
  const es = t => boh && t ? esSpan(t, true) : '';
  const esIn = t => boh && t ? esSpan(t, false) : '';
  const go = g => g ? ` data-rn-go="${escapeHtml(g)}" role="button" tabindex="0"` : '';
  const groups = {day: [], floor: [], people: [], order: [], tix: [], cal: [], cta: [], more: []};
  // A leader's boxes go under headings by what they are about (RN_BOX_GROUPS);
  // a shared device's, a locked phone's and the Admin Team's keep one heading.
  const split = !card.floorTitle && !card.sideSwitch && !card.kicker && !card.locked;
  card.rows.forEach(r => {
    let g = rnGroupOf(r, card);
    if(g === 'floor' && !rnBoxShown(r, card)) return;
    if(g === 'floor' && split) g = r.n !== '' ? RN_BOX_GROUP_OF[rnItemOf(r, card)] || 'floor' : RN_FLOOR_LINES.includes(rnItemOf(r, card)) ? 'floor' : 'day';
    groups[g].push(r);
  });
  // The counts are boxes that say what they are; a line with no count reads as a line.
  const boxes = list => rnBoxesHtml(list.filter(r => r.n !== ''), card, es, go);
  const sec = (key, title, body, aside) => body ? `<section class="rn-sec rn-sec-${key}"><h3 class="rn-sec-h">${RN_SEC_ICONS[key] || ''}<span>${escapeHtml(title)}${esText(title) === title ? '' : esIn(esText(title))}</span>${aside ? `<small class="rn-sec-aside">${escapeHtml(aside)}</small>` : ''}</h3>${body}</section>` : '';
  const lines = list => list.length ? `<div class="rn-list">${list.map(r => rnLineHtml(r, es, go)).join('')}</div>` : '';
  const head = Object.fromEntries(RN_BOX_GROUPS);
  const floorTitle = card.floorTitle || (card.sideSwitch ? 'Today' : card.kicker ? 'Set Ups' : head.floor);
  const nowAside = split && dp && day.now >= day.opensAt ? `${rnShort(dp.name)}, now` : '';
  // Two columns on a tablet or a computer: what's theirs to do, then what's around it.
  const parts = {
    day: sec('day', 'Your day', lines(groups.day)),
    floor: sec('floor', floorTitle, boxes(groups.floor) + lines(groups.floor.filter(r => r.n === '')), nowAside),
    people: sec('people', head.people, boxes(groups.people)),
    order: sec('order', head.order, boxes(groups.order)),
    tix: sec('tix', 'Tickets', lines(groups.tix)),
    cal: sec('cal', 'On the calendar', lines(groups.cal)),
  };
  // Someone's own order (rnApplyPrefs): the sections go by their first
  // line's place, the first of them in the left column.
  // A leader's own day (their shift, Lead Captain, huddle) comes first; with
  // none of it, the floor does, and their other lines follow the boxes.
  const floorFirst = split && !groups.day.some(r => r.mine);
  let flow = floorFirst ? ['floor', 'people', 'order', 'day', 'tix', 'cal'] : ['day', 'floor', 'people', 'order', 'tix', 'cal'], lead = floorFirst ? 1 : 2;
  if(card.order){
    const place = k => Math.min(...groups[k].map(r => { const n = card.order.indexOf(rnItemOf(r, card)); return n < 0 ? 999 : n; }), 999);
    flow = flow.filter(k => parts[k]).sort((a, b) => place(a) - place(b));
    lead = 1;
  }
  const extra = card.locked ? rnLockedExtraHtml() : null;   // a phone locked out: welcome and how to sign in
  const main = rnNewHireHtml(card.newHire, boh) + flow.slice(0, lead).map(k => parts[k]).join('') + (extra ? extra.welcome : '');
  const side = flow.slice(lead).map(k => parts[k]).join('')
    + (groups.more.length ? `<details class="rn-more rn-sec" data-rn-more${rnMoreOpen ? ' open' : ''}><summary>More about ${escapeHtml(card.kicker || 'today')} <span>${groups.more.length}</span>${RN_ICON_GO}</summary>${lines(groups.more)}</details>` : '')
    + groups.cta.map(r => `<button type="button" class="rn-cta" data-rn-go="${escapeHtml(r.go)}"><span class="rn-cta-main"><b>${escapeHtml(r.text)}</b>${RN_ICON_GO}</span>${es(r.es)}</button>`).join('')
    + (extra ? extra.how : '');
  const edit = rnMayEdit(v) && !card.sideSwitch && typeof heOpen === 'function' ? `<button type="button" class="rn-edit" data-rn-edit>${RN_ICON_EDIT}<span>Edit Home${esIn(esText('Edit Home'))}</span></button>` : '';
  // It rises in when Home is opened or someone signs in, once the saved data
  // is in (or early-paint.js has drawn it): never on the minute's redraw.
  const who = v.role + '|' + v.name;
  if(who !== rnSeen){ rnSeen = who; rnEnter = true; }
  root.className = `rn${boh ? ' rn-boh' : ''}${rnEnter ? ' rn-enter' : ''}`;
  if(typeof hubStarted === 'undefined' || hubStarted || hubWarming) rnEnter = false;
  const quoteBox = document.getElementById('homeQuoteBox');   // the quote's Spanish goes with the card's side
  if(quoteBox) quoteBox.classList.toggle('is-boh', boh);
  root.innerHTML = `
    <div class="rn-top${card.sideSwitch ? ' is-switch' : ''}">
      <h2 class="rn-kicker">${escapeHtml(kicker)}${day.closed ? '' : ` · <b>${escapeHtml(rnClock(day.now))}</b>`}${boh && kickerEs ? `<span class="es" lang="es">${escapeHtml(kickerEs)}</span>` : ''}</h2>
      ${roleLabel ? `<span class="rn-role">${escapeHtml(roleLabel)}</span>` : ''}
      ${card.sideSwitch ? rnSideSwitchHtml() : ''}
    </div>
    ${card.first ? rnHeroHtml(card.first, boh, es, go) : ''}
    <div class="rn-cols${main && side ? '' : ' is-one'}">${main ? `<div class="rn-col">${main}</div>` : ''}${side ? `<div class="rn-col">${side}</div>` : ''}${edit}</div>`;
}

// ----- The look (Tim, Nov 21 2026) -----
// "Clinical and boring" was a list of same-weight rows. Now the card is in
// compartments, each a kind of information with its own header and shape:
// the First thing as a banner (red when it needs someone, green when all is
// covered, navy for where you are) with the words that matter in big type;
// "Your day" as lines; the floor's counts as big-number tiles; tickets; the
// calendar; the way to sign in as a button. Every line splits into a small
// label, the words that matter in bold, and the detail after: "Next: Drinks
// 1 (Mid)" reads NEXT / Drinks 1 (Mid). A count out of a total draws a bar.
// On a tablet or a computer the compartments sit in two columns. The card
// rises in once when Home opens, never on the minute's redraw. Colours keep
// their one meaning (CLAUDE.md, Tab bar and header).
const rnSvg = (d, size, weight) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const RN_SEC_ICONS = {
  day: rnSvg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 15, 2.2),
  floor: rnSvg('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6"/><path d="M17.5 14.2c1.8.6 3 2.2 3.5 4.8"/>', 17, 2.2),
  tix: rnSvg('<path d="M4 8.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1.6a1.9 1.9 0 0 0 0 3.8v1.6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1.6a1.9 1.9 0 0 0 0-3.8z"/><path d="M14 7v10" stroke-dasharray="2 2.5"/>', 15, 2.2),
  cal: rnSvg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', 15, 2.2),
  new: rnSvg('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>', 15, 2.2),
  pea: rnSvg('<path d="M5 20V11M12 20V4M19 20v-6"/>', 15, 2.4),
  people: rnSvg('<path d="M12 21v-8"/><path d="M12 13c0-4-3-6.5-7.5-6.5C4.5 10.5 7.5 13 12 13zM12 11c0-3.2 2.4-5.5 7-5.5 0 3.2-2.4 5.5-7 5.5z"/>', 17, 2.2),
  order: rnSvg('<path d="M3.5 7.5L12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5L12 11.5l8.5-4M12 11.5v9"/>', 17, 2.2),
};
// A line with no count leads with what kind of line it is.
const RN_ICONS = {
  clock: rnSvg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', 20, 2),
  pin: rnSvg('<path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.4 12 21 12 21z"/><circle cx="12" cy="10.5" r="2.3"/>', 20, 2),
  check: rnSvg('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 20, 2.6),
  badge: rnSvg('<circle cx="12" cy="9.5" r="5.5"/><path d="M8.6 13.8L7 21l5-2.6 5 2.6-1.6-7.2"/>', 20, 2),
  chart: rnSvg('<path d="M5 20V11M12 20V4M19 20v-6"/>', 20, 2.2),
  flag: rnSvg('<path d="M5 21V4M5 4.5h11l-2 4 2 4H5"/>', 20, 2),
  team: rnSvg('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6"/><path d="M17.5 14.2c1.8.6 3 2.2 3.5 4.8"/>', 20, 2),
  gift: rnSvg('<rect x="3.5" y="9" width="17" height="4" rx="1"/><path d="M5.5 13v7h13v-7M12 9v11"/><path d="M12 9c-1.5-4-5.5-4-5.5-1.8S10 9 12 9zM12 9c1.5-4 5.5-4 5.5-1.8S14 9 12 9z"/>', 20, 2),
  heart: rnSvg('<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>', 20, 2),
  why: rnSvg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>', 20, 2),   // the bar's own for Our Why and Training Guides
  guide: rnSvg('<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 2h13M9 8h6M9 12h4"/>', 20, 2),
  book: rnSvg('<path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12.5v15H7a2.5 2.5 0 0 0-2.5 2.5z"/><path d="M4.5 20.5A2.5 2.5 0 0 1 7 18h12.5v3H7a2.5 2.5 0 0 1-2.5-.5z"/>', 20, 2),
  huddle: rnSvg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', 20, 2),
};
let rnEnter = true, rnSeen = null, rnShownSide = 'foh';   // rnShownSide: the Edit Home sheet's Spanish follows the card
function rnArrive(){ rnEnter = true; }       // navigation.js: Home was opened

// One greeting, not two: the welcome's own line carries the name, and a new
// hire's says welcome.
function rnGreet(v, card){
  const el = document.getElementById('homeGreeting');
  if(!el) return;
  const h = new Date().getHours(), name = rnFirst(v.name);
  const hello = card.newHire ? 'Welcome' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  el.textContent = `${hello}${name ? ', ' + name : ''}.`;
}
// "Priya Shah" → "PS"
function rnInitials(name){
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase();
}
// Which compartment a line belongs in, by where its tap goes.
function rnGroupOf(r, card){
  if(r.more) return 'more';
  if(/^event:/.test(r.go)) return 'cal';
  if(/^tickets?(:|$)/.test(r.go)) return 'tix';
  if(r.go === 'signin') return 'cta';
  if(card.locked) return 'floor';   // the pages open to everyone (rnLockedCard)
  return r.mine || (card.team && !card.sideSwitch) ? 'day' : 'floor';
}
// A line's label, its words that matter, and the detail after.
function rnParts(text){
  const i = text.indexOf(': ');
  const kicker = i > 0 && i <= 28 && !text.slice(0, i).includes(' · ') ? text.slice(0, i) : '';
  const rest = kicker ? text.slice(i + 2) : text;
  const j = rest.indexOf(' · ');
  return {kicker, value: j > 0 ? rest.slice(0, j) : rest, detail: j > 0 ? rest.slice(j + 3) : ''};
}
// A line's words start with a capital ("open spots" → "Open spots"), but a
// name that carries its own capitals is left alone (iPOS stays iPOS).
function rnCap(s){ return /^[a-z]+([\s,]|$)/.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
// A bar for a count out of a total: the row's own (bar, 0 to 1), or read off "3/9".
function rnBarOf(r){
  if(typeof r.bar === 'number') return r.bar;
  const m = /^(\d+)\/(\d+)$/.exec(r.n);
  return m && Number(m[2]) ? Number(m[1]) / Number(m[2]) : null;
}
// A ring for how much of one thing is done (Tim, Dec 14 2026: no more thin
// lines; he picked "By job": a ring for done-of-total, a bold bar to compare;
// "Progress: rings and bold bars" in theme-cfa.css). `inner` is what sits in
// its middle (the count, an icon), `cls` its size and look.
function rnRingHtml(part, tone, attrs, inner, cls){
  const pct = Math.round(Math.max(0, Math.min(1, part)) * 100);
  const t = tone === 'ok' ? ' is-good' : tone && tone !== 'flag' ? ' is-' + tone : '';
  return `<span class="hub-ring ${cls || 'is-sm'}${t}" style="--p:${pct}"${attrs || ''} aria-hidden="true"><b>${inner || ''}</b></span>`;
}
// A break's share left, of the break's length (break-planner.js BREAK_LEN).
function rnBreakPart(until){
  const len = (typeof BREAK_LEN === 'number' ? BREAK_LEN : 30) * 60000;
  return (until - serverNow()) / len;
}
function rnHeroHtml(f, boh, es, go){
  const onBreak = !!f.until;
  const big = onBreak ? `<b class="rn-break-left" data-rn-break-until="${Number(f.until)}">${rnBreakLeft(f.until)}</b>` : escapeHtml(f.big || f.text);
  const sub = onBreak ? `left · ${f.sub}` : f.sub;
  const ring = onBreak ? rnRingHtml(rnBreakPart(f.until), '', ` data-rn-break-bar="${Number(f.until)}"`, '', 'is-on-navy rn-hero-ring')
    : typeof f.bar === 'number' ? rnRingHtml(f.bar, '', '', '', 'is-on-navy rn-hero-ring') : '';
  return `<div class="rn-hero${f.tone ? ' is-' + f.tone : ''}${f.big || onBreak ? '' : ' is-text'}${f.go ? ' is-go' : ''}"${go(f.go)}>
      <span class="rn-hero-b">
        <small>${escapeHtml(f.k || 'First thing')}${boh && !f.k ? `<span class="es" lang="es"> · ${escapeHtml(esText('First thing'))}</span>` : ''}</small>
        <span class="rn-hero-big">${big}</span>
        ${sub ? `<span class="rn-hero-sub">${escapeHtml(sub)}</span>` : ''}${es(f.es)}
      </span>
      ${ring}
      ${f.go ? `<span class="rn-hero-go">${RN_ICON_GO}</span>` : ''}
    </div>`;
}
function rnLineHtml(r, es, go){
  if(r.chips) return rnPeaChipsHtml(r, es);
  const p = rnParts(r.text), tone = r.tone && r.tone !== 'flag' ? ' is-' + r.tone : '';
  const done = r.go === 'tickets' && r.tone === 'ok';     // nothing waiting on them: a tick, not a zero
  const bar = rnBarOf(r);
  // A count out of a total is a ring with the count in its middle; a share
  // with no count (a shift's time left) rings the row's own icon.
  const ring = bar === null || done || String(r.n).length > 5 ? ''
    : rnRingHtml(bar, r.tone, '', r.n !== '' ? escapeHtml(r.n) : RN_ICONS[r.icon] || '', 'is-sm rn-row-ring' + (String(r.n).length > 4 ? ' is-wide' : ''));
  const lead = ring || (done ? `<i class="rn-ic is-ok">${RN_ICONS.check}</i>`
    : r.n !== '' ? `<b class="rn-pill${tone}">${escapeHtml(r.n)}</b>`
    : r.color ? `<i class="rn-dot" style="--dot:${escapeHtml(r.color)}"></i>`
    : r.who ? `<i class="rn-ic rn-av">${escapeHtml(rnInitials(r.who))}</i>`
    : RN_ICONS[r.icon] ? `<i class="rn-ic">${RN_ICONS[r.icon]}</i>` : '<i class="rn-dot"></i>');
  const detail = [p.detail, r.note].filter(Boolean).join(' · ');
  return `<div class="rn-row${tone}${r.go ? ' is-go' : ''}"${go(r.go)}>
          <span class="rn-n"${r.n !== '' && !done ? '' : ' aria-hidden="true"'}>${lead}</span>
          <span class="rn-t">${p.kicker ? `<small class="rn-k">${escapeHtml(p.kicker)}</small>` : ''}<b class="rn-v">${escapeHtml(rnCap(p.value))}</b>${detail ? `<span class="rn-d">${escapeHtml(detail)}</span>` : ''}${es(r.es)}</span>
          ${r.go ? `<span class="rn-go">${RN_ICON_GO}</span>` : ''}
        </div>`;
}
// ----- Boxes that say what they are (Tim, Dec 12 2026) -----
// "I have to start reading the numbers to get context as to what I'm looking
// at": a box on Home opens with its icon and its name, then the number with a
// word after it ("16 on", "0 of 9 done"), then the detail, then where it
// stands in words on a tag ("2 open spots", "All spots filled") with a
// coloured edge, so the colour never has to be read off a number. A leader's
// boxes sit under plain headings by what they are about (RN_BOX_GROUPS): the
// floor now, our people, what to order. Front and Kitchen breaks share one
// box, and the lead measures box goes while the banner is the Scoreboard's.
// Only the look: the rows, their taps and Edit Home are as they were.
const RN_BOX_ICONS = {
  front: rnSvg('<path d="M4 10h16v9H4zM3 10l2-5h14l2 5"/><path d="M10 19v-5h4v5"/>', 16, 2.2),
  kitchen: rnSvg('<path d="M6 13h12v7H6zM4.5 13h15"/><path d="M8 13a4 4 0 0 1 8 0"/><path d="M12 6v3"/>', 16, 2.2),
  zone: rnSvg('<path d="M4 7h10M4 12h10M4 17h6"/><path d="M15.5 16l2.2 2.2L21 14"/>', 16, 2.2),
  breaks: rnSvg('<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16"/><path d="M9 3.5v2.5M12.5 3.5v2.5"/>', 16, 2.2),
  leaders: rnSvg('<path d="M12 3.5l8.5 6-8.5 6-8.5-6z"/><path d="M6.5 13.5v4.5c3.5 2.5 7.5 2.5 11 0v-4.5"/>', 16, 2.2),
  pea: rnSvg('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>', 16, 2.2),
  sprout: rnSvg('<path d="M12 21v-8"/><path d="M12 13c0-4-3-6.5-7.5-6.5C4.5 10.5 7.5 13 12 13zM12 11c0-3.2 2.4-5.5 7-5.5 0 3.2-2.4 5.5-7 5.5z"/>', 16, 2.2),
  box: rnSvg('<path d="M3.5 7.5L12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5L12 11.5l8.5-4M12 11.5v9"/>', 16, 2.2),
  trophy: rnSvg('<path d="M8 20h8M12 16v4M7 4h10v5a5 5 0 0 1-10 0zM17 6h3v1a3 3 0 0 1-3 3M7 6H4v1a3 3 0 0 0 3 3"/>', 16, 2.2),
  people: rnSvg('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6"/><path d="M17.5 14.2c1.8.6 3 2.2 3.5 4.8"/>', 16, 2.2),
  check: rnSvg('<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 12.5l2.7 2.7L16 10"/>', 16, 2.2),
  huddle: rnSvg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>', 16, 2.2),
  timer: rnSvg('<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 2M9.5 2.5h5"/>', 16, 2.2),
  heart: rnSvg('<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7.2 4.3 4.3 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10z"/>', 16, 2.2),
  dot: rnSvg('<circle cx="12" cy="12" r="3.5"/>', 16, 2.2),
};
// The headings a leader's boxes sit under, in this order, and which box goes where.
const RN_BOX_GROUPS = [['floor', 'The floor'], ['people', 'Our people'], ['order', 'To order']];
const RN_BOX_GROUP_OF = {peascores: 'people', newhires: 'people', coming: 'people', hospitality: 'order'};
// A leader's line with no count stays with the floor only when it is about
// the floor; the rest (their schedule, a new badge) go with their own day.
const RN_FLOOR_LINES = ['leading', 'openspots', 'unplaced', 'zone', 'breaks', 'leaders', 'later'];
const RN_SIDE_WORD = {FOH: 'Front', BOH: 'Kitchen'};
const rnPlural = (n, one, many) => `${n} ${Number(n) === 1 ? one : many || one + 's'}`;

// What a box says, from the row the card made: {icon, name, val, unit, detail,
// chip: [tone, words], who: [names]}. A row nobody has taught it yet still
// reads name first: its own words over its count.
function rnBoxOf(r, card){
  const k = rnItemOf(r, card), t = r.text || '', p = rnParts(t), n = String(r.n);
  const frac = /^(\d+)\/(\d+)$/.exec(n);
  const sideM = /^(FOH|BOH)\b/.exec(t), side = sideM ? RN_SIDE_WORD[sideM[1]] : '';
  const box = {icon: 'dot', name: rnCap(p.kicker || p.value), val: frac ? frac[1] : n, unit: frac ? `of ${frac[2]}` : '',
    detail: p.kicker ? [p.value, p.detail].filter(Boolean).join(' · ') : p.detail, chip: null};
  const after = s => (s.split(' · ').slice(1).join(' · '));
  if(k === 'openspots' && / staffed for /.test(t)){
    const open = /(\d+) open spots?/.exec(t);
    Object.assign(box, {icon: side === 'Kitchen' ? 'kitchen' : 'front', name: side || box.name, unit: 'on', detail: '',
      chip: open ? [r.tone === 'flag' ? 'bad' : r.tone || 'bad', rnPlural(open[1], 'open spot')] : ['ok', 'All spots filled']});
  } else if(k === 'openspots' && / open spots? for /.test(t)){
    Object.assign(box, {icon: side === 'Kitchen' ? 'kitchen' : 'front', name: side || 'Open spots', unit: Number(n) === 1 ? 'open spot' : 'open spots', detail: '',
      chip: Number(n) ? ['bad', 'Needs someone'] : ['ok', 'All filled']});
  } else if(k === 'openspots' && / Set Ups filled /.test(t)){
    const left = frac ? frac[2] - frac[1] : 0;
    Object.assign(box, {icon: side === 'Kitchen' ? 'kitchen' : 'front', name: `${side} Set Ups`, unit: frac ? `of ${frac[2]} filled` : 'filled', detail: '',
      chip: left > 0 ? ['warn', `${left} to fill`] : ['ok', 'All filled']});
  } else if(k === 'zone'){
    const nobody = /(\d+) with nobody/.exec(t);
    Object.assign(box, {icon: 'zone', name: 'Zone resets', unit: frac ? `of ${frac[2]} done` : 'done',
      detail: after(t).split(' · ').filter(x => !/ with nobody$/.test(x)).join(' · '),
      chip: nobody ? ['bad', `${rnPlural(nobody[1], 'zone')} with nobody`] : frac && frac[1] === frac[2] ? ['ok', 'All done'] : null});
  } else if(k === 'breaks' && / due: /.test(t)){
    Object.assign(box, {icon: 'breaks', name: 'Breaks due', unit: '', detail: p.value});
  } else if(k === 'peascores'){
    Object.assign(box, {icon: 'pea', name: 'PEAs a day', unit: 'this month', detail: after(t)});
  } else if(k === 'newhires'){
    Object.assign(box, {icon: 'sprout', name: 'New hires', unit: '', detail: p.value});
  } else if(k === 'hospitality'){
    const days = /^(\d+)d$/.exec(n);
    const order = /^hospitality order (for .+)$/.exec(t.split(' · ')[0]);
    Object.assign(box, {icon: 'box', name: order ? 'Hospitality order' : /^your /.test(t) ? 'Your hospitality ask' : 'Hospitality asks',
      val: days ? days[1] : n, unit: days ? (days[1] === '1' ? 'day left' : 'days left') : '',
      detail: order ? [rnCap(order[1]), after(t)].filter(Boolean).join(' · ') : p.kicker ? p.value : ''});
  } else if(k === 'scoreboard'){
    Object.assign(box, {icon: 'trophy', name: 'Lead measures', unit: frac ? `of ${frac[2]} on track` : 'on track', detail: after(t)});
  } else if(k === 'leaders'){
    const names = Array.isArray(r.people) ? r.people.filter(Boolean)
      : (p.detail ? '' : p.value).split(', ').map(x => x.replace(/…$/, '')).filter(x => x && !/^leaders?/.test(x));
    Object.assign(box, {icon: 'leaders', name: 'Leaders on', unit: 'on the floor', detail: '', who: names});
    if(!Number(n)) Object.assign(box, {unit: '', chip: ['bad', 'No leader on']});
  } else if(k === 'unplaced'){
    Object.assign(box, {icon: 'people', name: 'No spot yet', unit: 'on the clock', detail: p.value});
  } else if(k === 'later'){
    Object.assign(box, {icon: 'people', name: 'Open later today', unit: Number(n) === 1 ? 'spot' : 'spots', detail: p.value});
  } else if(k === 'foodsafety'){
    Object.assign(box, {icon: 'check', name: 'Food Safety walkthrough', unit: frac ? `of ${frac[2]} done` : 'done', detail: ''});
  } else if(k === 'huddles'){
    Object.assign(box, {icon: 'huddle', name: 'Huddles today', unit: frac ? `of ${frac[2]} set` : 'set', detail: after(t)});
  } else if(k === 'coming'){
    Object.assign(box, {icon: 'heart', name: 'Celebrations', unit: 'this week', detail: p.value});
  } else if(k === 'roster'){
    Object.assign(box, {icon: 'people', name: 'On the schedule today', unit: 'people', detail: ''});
  } else if(/break/.test(t)){
    Object.assign(box, {icon: 'breaks'});
  } else if(/^timers?:|timer/i.test(r.go || '') || /timer/i.test(t)){
    Object.assign(box, {icon: 'timer'});
  }
  if(!box.chip && (r.tone === 'ok')) box.edge = 'ok';
  return box;
}
// Front's and the Kitchen's breaks left, side by side in one box; each half
// still opens its own side's roster.
function rnBreaksBoxHtml(rows, es, go){
  const parts = rows.map(r => {
    const m = /^(FOH|BOH)\b[^·]*?\(of (\d+)\)/.exec(r.text || ''), next = /next: (.+)$/.exec(r.text || '');
    const side = m ? RN_SIDE_WORD[m[1]] : rnCap(rnParts(r.text).value);
    return `<span class="rn-box-part${r.tone ? ' is-' + r.tone : ''}${r.go ? ' is-go' : ''}"${go(r.go)}><b>${escapeHtml(side)} ${escapeHtml(String(r.n))}</b>${next ? `<small>next: ${escapeHtml(next[1])}</small>` : ''}${r.go ? `<span class="rn-box-part-go">${RN_ICON_GO}</span>` : ''}</span>`;
  }).join('');
  const total = rows.reduce((s, r) => s + (Number(r.n) || 0), 0), pm = rows.some(r => / PM break/.test(r.text));
  const bad = rows.some(r => r.tone === 'bad') ? ' is-bad' : '';
  return `<div class="rn-box rn-box-breaks${bad}">
          <span class="rn-box-name">${RN_BOX_ICONS.breaks}<span>${pm ? 'PM breaks left' : 'Breaks left'}</span></span>
          <span class="rn-box-val"><b>${total}</b></span>
          <span class="rn-box-parts">${parts}</span>${rows.map(r => es(r.es)).join('')}
        </div>`;
}
const RN_WHO_CIRCLES = 4;
function rnBoxHtml(r, card, es, go){
  const b = rnBoxOf(r, card), tone = b.chip ? b.chip[0] : r.tone === 'flag' ? 'bad' : r.tone || b.edge || '';
  const bar = rnBarOf(r);
  // Who: four circles at most, then "+N" for the rest, and every name under
  // them, wrapping rather than running off the box's edge (Tim, Dec 14 2026).
  const more = b.who ? b.who.length - RN_WHO_CIRCLES : 0;
  const who = b.who && b.who.length ? `<span class="rn-box-who">${b.who.slice(0, more > 0 ? RN_WHO_CIRCLES - 1 : RN_WHO_CIRCLES).map(w => `<i title="${escapeHtml(w)}">${escapeHtml(rnInitials(w))}</i>`).join('')}${more > 0 ? `<i class="is-more">+${more + 1}</i>` : ''}<small>${escapeHtml(b.who.join(', '))}</small></span>` : '';
  return `<div class="rn-box${tone ? ' is-' + tone : ''}${r.go ? ' is-go' : ''}"${go(r.go)}>
          <span class="rn-box-name">${RN_BOX_ICONS[b.icon] || RN_BOX_ICONS.dot}<span>${escapeHtml(b.name)}</span></span>
          <span class="rn-box-val${bar === null ? '' : ' has-ring'}"><span><b>${escapeHtml(b.val)}</b>${b.unit ? ` <small>${escapeHtml(b.unit)}</small>` : ''}</span>${bar === null ? '' : rnRingHtml(bar, r.tone)}</span>
          ${b.detail ? `<small class="rn-box-d">${escapeHtml(rnCap(b.detail))}</small>` : ''}${who}${es(r.es)}
          ${b.chip ? `<span class="rn-box-chip is-${b.chip[0]}">${escapeHtml(b.chip[1])}</span>` : ''}
          ${r.go ? `<span class="rn-box-go">${RN_ICON_GO}</span>` : ''}
        </div>`;
}
// A run of boxes: the two sides' breaks left become one box where it stood.
function rnBoxesHtml(rows, card, es, go){
  const isLeft = r => rnItemOf(r, card) === 'breaks' && / breaks? left /.test(r.text || '');
  const left = rows.filter(isLeft);
  let done = false;
  const html = rows.map(r => {
    if(!isLeft(r) || left.length < 2) return rnBoxHtml(r, card, es, go);
    if(done) return '';
    done = true;
    return rnBreaksBoxHtml(left, es, go);
  }).join('');
  return html ? `<div class="rn-boxes">${html}</div>` : '';
}
// The banner already says how the lead measures stand: no box for it too.
function rnBoxShown(r, card){
  return !(rnItemOf(r, card) === 'scoreboard' && card.first && card.first.go === 'scoreboard');
}

// Taps: open the screen that fixes it.
function rnOpenSetups(side, date, dpName){
  launchShowTab('positions');
  if(currentPosSection !== side){
    const b = document.querySelector(`#posToggle .toggle-btn[data-section="${side}"]`);
    if(b) b.click();
  }
  const pill = date && document.querySelector(`#dayPicker .day-pill[data-date="${date}"]`);
  if(pill && document.getElementById('daySelect').value !== date) pill.click();
  if(dpName){
    suSelectedDaypart[side] = dpName;
    suOpenCards[side].add(dpName);
    svTouched(side);                    // the view stays on it (setups-view.js)
    renderAllDayparts();
    const card = [...document.querySelectorAll('#allDayparts [data-su-card]')].find(c => c.dataset.suCard === dpName);
    if(card) card.scrollIntoView({block: 'start'}); else window.scrollTo({top: 0});
  } else {
    window.scrollTo({top: 0});
  }
}

// A line about breaks opens Set Ups on that side today, at the roster, showing
// who still has a break to take (Tim, Nov 23 2026: a line on Home goes
// straight to its item, not to the top of its page). The roster's own
// All / Breaks left choice on this device isn't changed for next time.
function rnOpenBreaks(side){
  rnOpenSetups(side, today, '');
  if(typeof rosterView !== 'undefined' && typeof renderRoster === 'function'){ rosterView = 'breaks'; renderRoster(); }
  const card = document.getElementById('rosterContainer');
  if(card && card.style.display !== 'none') card.scrollIntoView({block: 'start'});
}

function rnGo(g){
  const [what, rest = ''] = g.split(/:(.*)/s);
  const parts = rest.split('|');
  if(what === 'setups') rnOpenSetups(parts[0], parts[1] || today, parts[2] || '');
  else if(what === 'breaks') rnOpenBreaks(parts[0] === 'boh' ? 'boh' : 'foh');
  else if(what === 'spot'){
    const [side, dpName, slot] = parts;
    rnOpenSetups(side, today, dpName);
    openPosModal([side, today, dpName, slot].join('||'), slot, dpName);
  }
  else if(what === 'myzone'){
    // The person's own zone: its list on the sheet, over Home (zone-page.js).
    // Before that file has loaded, its handoff on the Zone Resets page.
    const cut = rest.lastIndexOf('|'), handoff = rest.slice(0, cut), zone = rest.slice(cut + 1);
    if(!(typeof zrOpenFromHome === 'function' && zrOpenFromHome(handoff, zone, g))) rnGo(`zone:${handoff}`);
  }
  else if(what === 'zone'){
    currentZoneDaypart = rest;
    currentChecklistZone = '';
    launchShowTab('zonereset');
    window.scrollTo({top: 0});
  }
  else if(what === 'waste'){ launchShowTab('wastelog'); window.scrollTo({top: 0}); }
  else if(what === 'event') rnOpenEvent(parts[0], parts[1] || today, document.activeElement);
  else if(what === 'timers'){ launchShowTab('timers'); window.scrollTo({top: 0}); }
  else if(what === 'headcount'){ launchShowTab('headcount'); window.scrollTo({top: 0}); }
  else if(what === 'schedule' && typeof tsShowDay === 'function') tsShowDay(rest);
  else if(what === 'myweek' && typeof tsShowWeek === 'function') tsShowWeek(rest);
  else if(what === 'foodsafety'){ launchShowTab('foodsafety'); window.scrollTo({top: 0}); }
  else if(what === 'prepboard'){ launchShowTab('prepboard'); window.scrollTo({top: 0}); }
  else if(what === 'pea'){ launchShowTab('pea'); window.scrollTo({top: 0}); }
  else if(what === 'trial'){ launchShowTab('trials'); window.scrollTo({top: 0}); }
  else if(what === 'hospitality'){ launchShowTab('hospitality'); window.scrollTo({top: 0}); }
  else if(what === 'newhires'){
    // Their hours at each position for those who can open the page; today's Set Ups otherwise.
    if(typeof hcTalentFull === 'function' && hcTalentFull()){ launchShowTab('newhires'); window.scrollTo({top: 0}); }
    else rnOpenSetups(rest === 'boh' ? 'boh' : 'foh', today, '');
  }
  else if(what === 'peaguide') rnOpenPeaGuide(rest);   // one PEA chip: its card and Training Guide
  else if(what === 'mypea' && typeof pfOpenMine === 'function') pfOpenMine('growth');   // every PEA score of their own (profiles.js)
  else if((what === 'guide' || what === 'plan') && typeof pgGo === 'function') pgGo(rest);   // a position's Training Guide (position-guides.js)
  else if(what === 'training') rnOpenSetups(parts[0] === 'boh' ? 'boh' : 'foh', today, parts[1] || '');
  else if(['celebrate', 'forms', 'huddle', 'scoreboard', 'ourwhy', 'guides'].includes(what)){ launchShowTab(what); window.scrollTo({top: 0}); }
  else if(what === 'givepea'){ launchShowTab('pea'); window.scrollTo({top: 0}); }
  else if(what === 'mine' && typeof pfOpenMine === 'function') pfOpenMine('growth');   // your own profile (profiles.js): positions so far, a new badge
  else if(what === 'ticket' || what === 'tickets'){ launchShowTab('tasks'); window.scrollTo({top: 0}); if(what === 'ticket' && typeof psOpenTicket === 'function') psOpenTicket(rest); }
  else if(what === 'week' && typeof dwShow === 'function') dwShow();
  else if(what === 'signin' && typeof siOpen === 'function') siOpen();
  else if(what === 'signin'){ launchShowTab('manage'); window.scrollTo({top: 0}); const pin = document.getElementById('pinInput'); if(pin) pin.focus(); }
}

document.getElementById('rightNow').addEventListener('click', e => {
  const sw = e.target.closest('[data-rn-side]');
  if(sw){ rnSetDeviceSide(sw.dataset.rnSide); return; }
  const ev = e.target.closest('[data-rn-ev]');
  if(ev){ rnOpenEvent(ev.dataset.rnEv, ev.dataset.rnEvDate, ev); return; }
  if(e.target.closest('[data-rn-edit]')){ if(typeof heOpen === 'function') heOpen(); return; }
  const t = e.target.closest('[data-rn-go]');
  if(t) rnGo(t.dataset.rnGo);
});
document.getElementById('rightNow').addEventListener('toggle', e => {
  if(e.target && e.target.matches && e.target.matches('[data-rn-more]')) rnMoreOpen = e.target.open;
}, true);
document.getElementById('rightNow').addEventListener('keydown', e => {
  const ev = e.target.closest('[data-rn-ev]');
  if(ev && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); rnOpenEvent(ev.dataset.rnEv, ev.dataset.rnEvDate, ev); return; }
  const t = e.target.closest('[data-rn-go]');
  if(t && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); rnGo(t.dataset.rnGo); }
});

// A break's time left, counting down: the banner's big number and its bar
// tick every second.
function rnBreakLeft(until){
  const s = Math.max(0, Math.round((until - serverNow()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
setInterval(() => {
  const els = document.querySelectorAll('#rightNow [data-rn-break-until]');
  if(!els.length || document.visibilityState !== 'visible') return;
  let over = false;
  els.forEach(el => { const until = Number(el.dataset.rnBreakUntil); el.textContent = rnBreakLeft(until); if(until <= serverNow()) over = true; });
  document.querySelectorAll('#rightNow [data-rn-break-bar]').forEach(el => {
    el.style.setProperty('--p', Math.round(Math.max(0, Math.min(1, rnBreakPart(Number(el.dataset.rnBreakBar)))) * 100));
  });
  if(over) renderRightNow();
}, 1000);

// The minute moves on: keep it current while Home is showing.
setInterval(() => {
  if(document.visibilityState === 'visible' && document.getElementById('homeView').classList.contains('active')) renderRightNow();
}, 60000);

// Set Ups and Waste open on this iPad's side once the saved data is in.
if(typeof stateLoaded !== 'undefined') stateLoaded.then(rnApplyDeviceSide).catch(() => {});
