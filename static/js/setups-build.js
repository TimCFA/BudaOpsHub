// ===== SET UPS: BUILD (Tim, Dec 24 2026) =====
// "Separately a really useful and easy to use setup build function": several
// parts of the day side by side ("if somebody's outside for one of the day
// parts, they have to be rotated inside, and leaders wouldn't know that unless
// they're able to look at multiple day parts at once"), and "more flags
// warning about things like a team member being in the same position for longer
// than 3 hours, or P suggestions". He picked "Yes, build it" on the mock-ups
// (project files, setups-elite/builder.png). It took Coach's place.
//
//   The grid    a spot a row, a part of the day a column: three at once on a
//               phone (swipe for the rest), the whole day on a computer. The
//               spots in blocks, each in its zone's soft colour (Tim, Dec 25
//               2026: "Build just needs to look higher quality", then "C. Soft").
//   Checks      what needs someone (red), who is in one position too long
//               (amber), what the PEAs suggest (blue). A phone counts them at
//               its foot and a tap goes through one kind; a computer has the
//               next one beside the grid with the rest under it. The one being
//               fixed is shown in the grid as it would be, before the yes.
//   A name      tapped, then a spot in the same column: they trade, or move to
//               an open one. Drag and drop works too (setups-board.js).
//   Fill        every open spot from now to close, through setup-fill.js.
//
// Every change is one step with Undo (setups-view.js svEdit), and it writes
// the same posAssignments the view reads. Team Leads and up (svRole). Prefix
// bd. Front is English only; the kitchen's side carries Spanish (spanish.js).

const SU_BUILD_CARDS = false;            // true brings back the day's cards and Coach in Build
const BD_LIMIT_MIN = 180;                // one position for longer than this is worth a look
const BD_SOON_MIN = 45;                  // a stretch, or a part of the day, with less than this left is let be
const BD_STRONGER = 0.5;                 // how much better someone has to be for a trade to be suggested
const BD_PEAS = 3;                       // PEA suggestions of each kind at a time
const BD_MANY = 6;                       // this many open spots in one part of the day is one check: fill it
const BD_SMOOTH = 12;                    // trades Fill makes among the people it placed itself, so nobody stays in one spot too long
const BD_UNDO_MS = 20000;                // Fill changes a lot at once: longer to take it back
const BD_GOT_KEY = 'cfaBudaBuildGotIt';  // "Got it" on a PEA that is due, for the day, on this device
const BD_ZONES = {foh: ['ipos', 'omd', 'bagging', 'drinks', 'host', 'extra'], boh: ['primary', 'secondary', 'raw', 'extra']};
const BD_TAGS = {need: ['Needs someone', 'is-need', 'To place'], long: ['Too long in one position', 'is-long', 'Too long'], pea: ['PEA suggestions', 'is-pea', 'PEA ideas']};
const BD_ALONE = '(hover:none) and (pointer:coarse), (max-width:999px)';      // the screen to itself (setups-build.css says the same)
const BD_SWAP = SV_I('<path d="M7 4v16M7 20l-3-3M7 4l3 3M17 4v16M17 4l-3 3M17 20l3-3"/>', 16);
let bdOf = '';           // "section|date" the picks below belong to
let bdPick = null;       // {i, slot} a spot tapped, or {i, name} someone with no spot
let bdGroup = '';        // the kind of check a phone is going through; '' is its counts
let bdAt = 0;            // where in them it is
let bdAll = false;       // spots nobody uses today, too
let bdGo = false;        // bring what is outlined into view after the next draw
let bdList = [];         // the checks on the screen

function bdPart(name){ return suShortDaypart(name).replace(/^Early Breakfast$/, 'Early'); }
function bdShown(){ return !svOn() && !SU_BUILD_CARDS; }
// The first part of the day still to come or on the clock; past the last on a day gone by.
function bdFrom(section, date){ return date < today ? suDaypartsFor(section).length : date === today ? svNowIndex(section) : 0; }
function bdDays(section, date){ return suDaypartsFor(section).map((dp, i) => svDay(section, date, i)); }

// ----- the rows: one spot across the day -----
// A spot has another saved name in each daypart ("Drink 3", "Drinks 3 / Runner"),
// so a row goes by its short name.
function bdRows(section, date){
  const from = bdFrom(section, date), rows = {}, stems = {};
  const days = bdDays(section, date), has = new Set(days.flatMap(d => d.rows.map(r => r.label)));
  days.forEach((d, i) => d.rows.forEach(r => {
    // "OMD" where there is one of them is "OMD 1" where there are two.
    let k = has.has(`${r.label} 1`) && !d.rows.some(x => x.label === `${r.label} 1`) ? `${r.label} 1` : r.label;
    const label = k;
    while(rows[k] && rows[k].cells[i]) k += '\u200b';
    const row = rows[k] || (rows[k] = {label, zone: r.zone, stem: label.replace(/\s*\d+$/, ''), n: +(label.match(/(\d+)$/) || [0, 0])[1], cells: {}, used: false, now: false});
    row.cells[i] = r;
    stems[row.stem] = Math.min(stems[row.stem] || 99, r.rank);
    if(r.names.length || (i >= from && d.on.length && r.rank <= d.head)) row.used = true;
    if(row.used && i >= from) row.now = true;
  }));
  const z = x => { const i = BD_ZONES[section].indexOf(x.zone); return i < 0 ? 9 : i; };
  return Object.values(rows).sort((a, b) => z(a) - z(b) || stems[a.stem] - stems[b.stem] || a.stem.localeCompare(b.stem) || a.n - b.n);
}

// ----- how long someone stays in one position -----
function bdKey(section, r){ return peaPositionsForSlot(section, r.slot).join('/') || r.label.replace(/\s*\d+$/, ''); }
// Everyone's day as it is set: {name: [{i, r, name, from, to, leads}]}, clipped
// to their shift and to a hand-off.
function bdSpans(section, date){
  const id = `spans|${section}|${date}`;
  if(svMemo[id]) return svMemo[id];
  const all = {};
  bdDays(section, date).forEach((d, i) => d.rows.forEach(r => r.names.forEach((name, k) => {
    const t = suTimingFor(d.timing, name);
    if(!t) return;
    const then = r.names.length > 1 ? svHolder(d.timing, r.names, false).then : null, at = then ? then.at : null;
    const from = k && at !== null ? Math.max(t.from, at) : t.from, to = !k && at !== null ? Math.min(t.to, at) : t.to;
    if(to > from) (all[svLo(name)] = all[svLo(name)] || []).push({i, r, name, from, to, leads: section === 'foh' && svLo(dlLeadOf(date, d.dp.name) || '') === svLo(name)});
  })));
  Object.values(all).forEach(list => list.sort((a, b) => a.from - b.from));
  return svMemo[id] = all;
}
function bdRuns(list, same){
  const out = [];
  list.forEach(s => {
    const run = out[out.length - 1], last = run && run[run.length - 1];
    if(last && s.from - last.to <= 5 && same(last, s)) run.push(s); else out.push([s]);
  });
  return out;
}
// The longest stretch past a limit, or null: one position for over three
// hours (in the kitchen, where Lunch alone is three and a half, only from two
// parts of the day in a row), or outside for over three and a half. Whoever
// leads a part of the day works a spot they step away from: that isn't counted.
function bdTooLong(section, list, learning){
  if(!list || !list.length) return null;
  const min = run => run.reduce((n, s) => n + s.to - s.from, 0), out = s => suIsOutside(section, s.r.slot), found = [];
  if(!learning) bdRuns(list.filter(s => !s.leads), (a, b) => bdKey(section, a.r) === bdKey(section, b.r)).forEach(run => {
    if(min(run) > BD_LIMIT_MIN && (section === 'foh' || run.length > 1)) found.push({run, min: min(run), out: run.every(out), one: true});
  });
  bdRuns(list.filter(out), () => true).forEach(run => { if(min(run) > SU_OUTSIDE_LIMIT_MIN) found.push({run, min: min(run), out: true, one: false}); });
  found.sort((a, b) => b.min - a.min || b.one - a.one);
  return found.length ? {name: found[0].run[0].name, ...found[0]} : null;
}
// A new hire stays on the week's position to learn it.
function bdLearning(section, date, name){ return typeof nhNewHireOn === 'function' && !!nhNewHireOn(section, date, name); }
// Everyone in one place too long, from now on: {name: stretch}.
function bdLong(section, date){
  const id = `long|${section}|${date}`;
  if(svMemo[id]) return svMemo[id];
  const from = bdFrom(section, date), out = {};
  Object.entries(bdSpans(section, date)).forEach(([k, list]) => {
    const x = bdTooLong(section, list, bdLearning(section, date, list[0].name));
    if(!x) return;
    const last = x.run[x.run.length - 1];
    if(last.i >= from && !(date === today && last.to - svNow() < BD_SOON_MIN)) out[k] = x;      // nearly over: they move by themselves
  });
  return svMemo[id] = out;
}
// Minutes in one position if `name` also worked `slot` from `a` to `b` (setup-fill.js steers away from a long one).
function bdRunWith(section, date, name, i, slot, a, b){
  const r = {slot, label: svLabel(slot)}, list = [...(bdSpans(section, date)[svLo(name)] || []).filter(s => s.i !== i), {i, r, name, from: a, to: b}].sort((x, y) => x.from - y.from);
  const run = bdRuns(list, (x, y) => bdKey(section, x.r) === bdKey(section, y.r)).find(x => x.some(s => s.r === r));
  return run.reduce((n, s) => n + s.to - s.from, 0);
}

// ----- who can trade -----
function bdPts(section, slot, name){ const c = svScore(section, slot, name); return c ? c.avg : 1.6; }
function bdPos(section, r){ return (peaPositionsForSlot(section, r.slot)[0] || r.label.replace(/\s*\d+$/, '')).replace(/^DT /, ''); }
function bdCanMove(d, r){ return r.held && r.names.length === 1 && !r.gone && svHere(d, r.who) && !svPaired(d, r.who) && !bdLearning(d.section, d.date, r.who) && !(d.running && d.to - svNow() < BD_SOON_MIN); }
// What the day would look like for both after they trade in one part of it.
function bdAfterTrade(d, r, x){
  const {section, date, i} = d, all = bdSpans(section, date);
  const look = (name, to) => bdTooLong(section, (all[svLo(name)] || []).map(s => s.i === i ? {...s, r: to} : s), bdLearning(section, date, name));
  return {a: look(r.who, x), b: look(x.who, r)};
}
// The trade that breaks up a stretch best: {d, r, x} or null. `among` keeps it
// to some spots (Fill's own).
function bdBreakUp(section, date, stretch, used, among){
  const from = bdFrom(section, date), long = bdLong(section, date);
  let best = null;
  stretch.run.forEach(s => {
    const d = svDay(section, date, s.i), r = s.r;
    const ok = y => !among || among.has(`${s.i}|${y.slot}`);
    if(s.i < from || !ok(r) || !bdCanMove(d, r)) return;
    d.rows.forEach(x => {
      if(x === r || !ok(x) || !bdCanMove(d, x) || used.has(`${s.i}|${x.slot}`) || used.has(svLo(x.who))) return;
      if(stretch.one ? bdKey(section, x) === bdKey(section, r) : suIsOutside(section, x.slot)) return;
      if(!svMayHold(d, x.slot, r.who) || !svMayHold(d, r.slot, x.who)) return;
      const after = bdAfterTrade(d, r, x), was = long[svLo(x.who)];
      if(after.a && after.a.min >= stretch.min) return;
      if(after.b && !(was && after.b.min < was.min)) return;
      const both = !!was && !after.b;
      const n = bdPts(section, x.slot, r.who) + bdPts(section, r.slot, x.who) + (both ? 1 : 0) - (after.a ? after.a.min / 60 : 0) - (after.b ? after.b.min / 60 : 0) - (d.running ? 0.4 : 0);
      if(!best || n > best.n) best = {n, d, r, x, both};
    });
  });
  return best;
}

// ----- the checks -----
function bdHours(min){ return String(+(min / 60).toFixed(1)); }
function bdClock(m){ return suClock(m); }
function bdShort(m){ return suClock(m).replace(':00', ''); }                // "3" for 3:00, where a cell is tight
function bdNeeds(section, date){
  const out = [];
  bdDays(section, date).forEach((d, i) => {
    if(i < bdFrom(section, date) || !d.on.length) return;
    const part = suShortDaypart(d.dp.name), es = esDaypart(d.dp.name);
    if(!d.any || d.open.length >= BD_MANY){
      out.push({group: 'need', title: d.any ? `${d.open.length} spots are open at ${part}` : `Nobody is placed at ${part}`, es: d.any ? esText('N spots are open at PART', d.open.length, es) : esText('Nobody is placed at PART', es),
        say: `${d.on.length} on shift, ${d.head} spots.`, sayEs: esText('N on shift, M spots', d.on.length, d.head), btn: `Fill ${bdPart(d.dp.name)}`, btnEs: esText('Fill PART', es), cells: [], act: {kind: 'fill', i}});
      return;
    }
    svFixes(section, date, i, true).forEach(f => out.push({group: 'need', title: f.title, es: f.es, say: f.say, sayEs: f.sayEs, btn: f.btn, btnEs: f.btnEs, cells: f.slot ? [[i, f.slot], ...(f.from ? [[i, f.from]] : [])] : [], act: {...f, i}}));
  });
  return out;
}
function bdLongChecks(section, date, used){
  const long = Object.values(bdLong(section, date)).sort((a, b) => b.min - a.min), out = [], done = new Set();
  const place = x => { const l = [...new Set(x.run.map(s => s.r.label))]; return !x.one ? 'outside' : l.length === 1 ? l[0] : bdPos(section, x.run[0].r); };
  long.forEach(x => {
    if(done.has(svLo(x.name))) return;
    done.add(svLo(x.name));
    const a = suDisplayName(x.name), h = bdHours(x.min), at = place(x), first = x.run[0], last = x.run[x.run.length - 1], fix = bdBreakUp(section, date, x, used);
    const keep = x.run.map(s => [s.i, s.r.slot]);
    const time = `${bdClock(first.from)} to ${bdClock(last.to)}`, timeEs = esText('TIME to TIME', bdClock(first.from), bdClock(last.to)), on = x.one ? `on ${at}` : at;
    if(!fix){
      const s = x.run.filter(y => y.i >= bdFrom(section, date)).pop();
      out.push({group: 'long', title: `${a}: ${h} hours ${on}`, es: esText('NAME: N hours on SPOT', a, h, esPlace(at) || at), say: `${time}. No even trade for this one, so pick who goes in.`, sayEs: `${timeEs}. ${esText('No even trade, pick who goes in')}`,
        btn: 'Choose', btnEs: esText('Choose'), keep, cells: [[s.i, s.r.slot]], act: {kind: 'look', i: s.i, slot: s.r.slot}});
      return;
    }
    const {d, r} = fix, y = fix.x, b = suDisplayName(y.who), part = suShortDaypart(d.dp.name), partEs = esDaypart(d.dp.name), other = fix.both ? bdLong(section, date)[svLo(y.who)] : null;
    [`${d.i}|${r.slot}`, `${d.i}|${y.slot}`, svLo(r.who), svLo(y.who)].forEach(k => used.add(k));
    const check = {group: 'long', btn: 'Trade them', btnEs: esText('Trade them'), keep, cells: [[d.i, r.slot], [d.i, y.slot]], act: {kind: 'trade', i: d.i, slot: r.slot, to: y.slot}};
    if(other){
      done.add(svLo(y.who));
      const hb = bdHours(other.min), bAt = place(other);
      out.push({...check, title: h === hb ? `${a} and ${b}: ${h} hours each` : `${a}: ${h} hours, ${b}: ${hb} hours`, es: esText('NAME and NAME: hours', a, b, h, hb),
        say: `${at === 'outside' ? 'Outside' : at} and ${bAt}. Trade them ${d.running ? 'now' : `at ${part}`}.`, sayEs: d.running ? esText('Trade them now') : esText('Trade them at PART', partEs)});
    } else out.push({...check, title: `${a}: ${h} hours ${on}`, es: esText('NAME: N hours on SPOT', a, h, esPlace(at) || at),
      say: `${time}${x.one && x.out ? ', all of it outside' : ''}. ${b} can trade ${d.running ? 'now' : `at ${part}`}.`, sayEs: `${timeEs}. ${d.running ? esText('NAME can trade now', b) : esText('NAME can trade at PART', b, partEs)}`});
  });
  return out;
}
// Two people who are each stronger, or ready, on the other's spot.
function bdStronger(section, date, used){
  const from = bdFrom(section, date) + (date === today ? 1 : 0), long = bdLong(section, date), all = [];
  bdDays(section, date).forEach((d, i) => {
    if(i < from) return;
    const rows = d.rows.filter(r => bdCanMove(d, r) && peaPositionsForSlot(section, r.slot).length && !used.has(`${i}|${r.slot}`));
    rows.forEach(r => rows.forEach(x => {           // r.who is stronger on x's spot
      if(r === x || bdKey(section, r) === bdKey(section, x)) return;
      const a = svScore(section, x.slot, r.who), b = svScore(section, x.slot, x.who), back = svScore(section, r.slot, x.who);
      if(!a || !b || !back || a.avg - b.avg < BD_STRONGER || back.tier.key === 'notyet') return;
      const gain = a.avg - b.avg + back.avg - bdPts(section, r.slot, r.who);
      if(gain < BD_STRONGER || !svMayHold(d, x.slot, r.who) || !svMayHold(d, r.slot, x.who)) return;
      const after = bdAfterTrade(d, r, x);
      if((after.a && !long[svLo(r.who)]) || (after.b && !long[svLo(x.who)])) return;
      all.push({d, r, x, a, b, n: gain - x.rank * 0.02});
    }));
  });
  const seen = new Set(), out = [];
  all.sort((p, q) => q.n - p.n).forEach(({d, r, x, a, b}) => {
    if(out.length >= BD_PEAS || seen.has(svLo(r.who)) || seen.has(svLo(x.who))) return;
    seen.add(svLo(r.who)); seen.add(svLo(x.who));
    const who = suDisplayName(r.who), other = suDisplayName(x.who), part = suShortDaypart(d.dp.name), pos = bdPos(section, x);
    out.push({group: 'pea', title: `${who} is stronger on ${pos} at ${part}`, es: esText('NAME is stronger on SPOT at PART', who, esPlace(pos) || pos, esDaypart(d.dp.name)),
      say: `${a.avg.toFixed(1)} to ${other}’s ${b.avg.toFixed(1)}, and ${other} is ready for ${r.label}.`, sayEs: esText('SCORE to SCORE, NAME is ready for SPOT', a.avg.toFixed(1), b.avg.toFixed(1), other, esPlace(r.label) || r.label),
      btn: 'Trade them', btnEs: esText('Trade them'), cells: [[d.i, r.slot], [d.i, x.slot]], act: {kind: 'trade', i: d.i, slot: r.slot, to: x.slot}});
  });
  return out;
}
function bdGot(){ try{ const g = JSON.parse(localStorage.getItem(BD_GOT_KEY) || '{}'); return g.on === today ? g.ids : []; }catch(e){ return []; } }
// On a position today whose last PEA there is over 30 days old.
function bdDue(section, date){
  const got = bdGot(), due = {};
  bdDays(section, date).forEach((d, i) => {
    if(i < bdFrom(section, date)) return;
    d.rows.forEach(r => {
      const c = r.held && !r.gone ? svScore(section, r.slot, r.who) : null;
      if(!c || !c.last || svIsLead(section, date, r.who)) return;
      const days = suDaysBetween(c.last, date), id = `${date}|${svLo(r.who)}|${c.pos}`;
      if(days < SU_RATING_STALE_DAYS || got.includes(id) || due[svLo(r.who)]) return;
      due[svLo(r.who)] = {id, days, c, d, r};
    });
  });
  return Object.values(due).sort((a, b) => b.days - a.days).slice(0, BD_PEAS).map(({id, days, c, d, r}) => {
    const who = suDisplayName(r.who), pos = c.pos.replace(/^DT /, ''), part = suShortDaypart(d.dp.name);
    return {group: 'pea', title: `${who} is due a PEA on ${pos}`, es: esText('NAME is due a PEA on SPOT', who, esPlace(pos) || pos), say: `Last one was ${days} days ago. On ${r.label} at ${part}.`, sayEs: esText('Last PEA N days ago, on SPOT at PART', days, esPlace(r.label) || r.label, esDaypart(d.dp.name)),
      btn: 'Got it', btnEs: esText('Got it'), cells: [[d.i, r.slot]], act: {kind: 'got', i: d.i, id}};
  });
}
function bdChecks(section, date){
  if(date < today) return [];
  const needs = bdNeeds(section, date), used = new Set(needs.flatMap(c => c.cells.map(([i, s]) => `${i}|${s}`)));
  return [...needs, ...bdLongChecks(section, date, used), ...bdStronger(section, date, used), ...bdDue(section, date)];
}

// ----- the grid -----
// What sits at the right of a name: the one thing worth knowing about them there.
function bdMark(d, r, long, over){
  const t = suTimingFor(d.timing, r.who);
  if(over) return {cls: '', html: ''};
  const em = (en, es) => `<em>${escapeHtml(en)}${es ? esSpan(es, true) : ''}</em>`;
  if(r.off || r.away.length) return {cls: ' is-bad is-off', html: em('off', esText('Off today'))};
  if(r.gone) return {cls: ' is-bad', html: em('left', esText('left'))};
  if(long) return {cls: ' is-long', html: em(`${bdHours(long.min)}h`)};
  if(r.names.length > 1) return {cls: '', html: ''};
  if(t && t.leaves !== null) return {cls: ' is-part', html: em(`to ${bdShort(t.leaves)}`, '')};
  if(t && t.arrives !== null && !(d.running && svNow() >= t.arrives)) return {cls: ' is-part', html: em(`from ${bdShort(t.arrives)}`, '')};
  if(r.with) return {cls: '', html: em(`+${suDisplayName(r.with)}`, '')};
  const nh = typeof nhNewHireOn === 'function' ? nhNewHireOn(d.section, d.date, r.who) : null;
  if(nh) return {cls: '', html: svChip(nh.day ? `Day ${nh.day}` : 'New', '')};
  const c = svScore(d.section, r.slot, r.who);
  return {cls: '', html: c ? `<i class="su-tier-dot is-${c.tier.key}"></i>` : ''};
}
function bdCellHtml(d, r, x){
  const {from, long, look, pick, fix, edge} = x, over = d.i < from;
  if(!r) return `<span class="bd-c is-none${edge}"></span>`;
  const id = `${d.i}|${r.slot}`, need = d.open.includes(r) && !over && d.on.length, part = suShortDaypart(d.dp.name), lit = look[id] ? ` ${look[id]}` : '';
  const same = pick && pick.i === d.i, who = pick && pick.who, own = !!who && r.names.some(n => svLo(n) === svLo(who));
  const picked = same && pick.slot === r.slot ? ' is-me' : own ? ' is-mine' : same && !r.names.length && (who || pick.name) ? ' is-can' : '';
  const attrs = `type="button" data-bd-cell="${d.i}" data-su-card="${escapeHtml(d.dp.name)}" data-su-tile="${escapeHtml(r.slot)}"`;
  if(fix[id]) return `<button ${attrs} class="bd-c is-look is-new${edge}" aria-label="${escapeHtml(`${r.label} at ${part}: would be ${fix[id].name}`)}"><b>${escapeHtml(suDisplayName(fix[id].name))}</b>${fix[id].icon}</button>`;
  if(!r.names.length) return `<button ${attrs} class="bd-c ${need ? 'is-open' : 'is-none'}${edge}${lit}${picked}" aria-label="${escapeHtml(`${r.label} at ${part}: ${need ? 'open' : 'not used'}`)}">${need ? `<b>Open${esHtml('Open spot')}</b>` : ''}</button>`;
  const run = !over && r.names.map(n => long[svLo(n)]).find(s => s && s.run.some(p => p.i === d.i && p.r === r)), m = bdMark(d, r, run, over);
  return `<button ${attrs} class="bd-c${over ? ' is-over' : ''}${edge}${m.cls}${lit}${picked}" aria-label="${escapeHtml(`${r.label} at ${part}: ${r.names.join(', then ')}`)}"><b>${escapeHtml(r.names.map(suDisplayName).join(' / '))}</b>${m.html}</button>`;
}
// The spots as they would be with a check's button pressed: {'i|slot': {name, icon}}.
function bdAsFixed(section, date, c){
  if(!c) return {};
  const {kind, i, slot, to, name, from, then} = c.act, at = (s, n, icon) => n ? {[`${i}|${s}`]: {name: n, icon}} : {};
  if(kind === 'put') return at(slot, name, SV_ADD);
  if(kind === 'chain') return {...at(slot, name, BD_SWAP), ...at(from, then, SV_ADD)};
  if(kind !== 'trade') return {};
  const on = s => (r => r ? r.who : '')(svDay(section, date, i).rows.find(r => r.slot === s));
  return {...at(slot, on(to), BD_SWAP), ...at(to, on(slot), BD_SWAP)};
}
function bdHeadHtml(d, from, fix){
  const {section, date, i} = d, over = i < from, last = i === suDaypartsFor(section).length - 1, now = d.running;
  const mark = !over && d.left && d.on.length ? `<span class="sv-cnt" aria-label="${d.left} to place">${d.left}</span>` : '';
  const lead = section === 'foh' ? dlLeadOf(date, d.dp.name) : '', sales = typeof getNumbersForDaypart === 'function' ? suNumbersParts(date, d.dp).sales : '';
  const start = now ? `<i class="is-now">Now${section === 'boh' ? esHtml('Now') : ''}</i>` : bdClock(d.from), who = lead ? escapeHtml(suDisplayName(lead)) : over || !d.on.length ? '' : '<i class="is-bad">no lead</i>';
  const sub = section === 'foh' ? `${start}${who ? `, ${who}` : ''}` : `${start} to ${last ? 'close' : now ? bdShort(d.to) : bdClock(d.to)}`;
  const inner = `<span class="bd-hn"><span>${escapeHtml(bdPart(d.dp.name))}${esSpan(esDaypart(d.dp.name), true)}</span>${mark}</span><small>${sub}</small>${sales ? `<small class="bd-sales">${escapeHtml(sales)}${over ? '' : section === 'foh' ? ' projected' : ` sales${esHtml('sales')}`}</small>` : ''}`;
  const cls = `bd-h${now ? ' is-now' : ''}${over ? ' is-over' : ''}${fix && fix.act.i === i ? ' is-look' : ''}`;
  return section === 'foh' && date >= today && suCanChooseLead() ? `<button type="button" class="${cls}" data-dl-open="${dlBlockOf(d.dp.name).id}" data-dl-date="${date}"${lead ? ` aria-label="${escapeHtml(`${suShortDaypart(d.dp.name)}, ${suDisplayName(lead)} leads`)}"` : ''}>${inner}</button>` : `<div class="${cls}">${inner}</div>`;
}
function bdGridHtml(section, date, checks){
  const days = bdDays(section, date), from = bdFrom(section, date), rows = bdRows(section, date), long = bdLong(section, date);
  // A spot only used earlier today is off a phone, where that part of the day has scrolled by.
  const was = r => date === today && !r.now && bdAlone(), shown = rows.filter(r => bdAll || (r.used && !was(r))), more = shown.length < rows.length, side = section === 'foh' ? 'boh' : 'foh';
  const at = bdCheck(checks), look = {};
  if(at){ (at.keep || []).forEach(([i, s]) => look[`${i}|${s}`] = 'is-keep'); at.cells.forEach(([i, s]) => look[`${i}|${s}`] = 'is-look'); }
  const x = {from, long, look, fix: bdAsFixed(section, date, at), pick: bdPick ? {...bdPick, who: bdWho()} : null};
  // Each zone is a block of its own: its first and last rows round it off.
  const edge = r => { const k = shown.indexOf(r), end = x => !x || x.zone !== r.zone; return `${end(shown[k - 1]) ? ' is-first' : ''}${end(shown[k + 1]) ? ' is-last' : ''}`; };
  const label = r => `<span class="bd-l su-z-${r.zone}${edge(r)}"><span>${escapeHtml(r.label)}${esSpan(esPlace(r.label), true)}</span></span>`;
  const loose = days.map((d, i) => i >= from && d.any ? [...d.free, ...d.floats] : []);
  const free = loose.some(l => l.length) ? `<span class="bd-l is-free"><span>No spot${esLine('No spot yet')}</span></span>${days.map((d, i) => `<span class="bd-c is-free">${loose[i].map(n => `<button type="button" class="${bdPick && bdPick.i === i && svLo(bdPick.name) === svLo(n) ? 'is-me' : d.floats.includes(n) ? 'is-quiet' : ''}" data-bd-free="${i}" data-name="${escapeHtml(n)}">${escapeHtml(suDisplayName(n))}</button>`).join('')}</span>`).join('')}` : '';
  // On a computer the parts already over take less of the width.
  const cols = days.map((d, i) => `minmax(0,${i < from && from < days.length ? '.74' : '1'}fr)`).join(' ');
  return `<div class="bd-grid${at && !bdPick ? ' is-fix' : ''}" data-key="${section}|${date}" tabindex="-1"><div class="bd-gd" style="--bd-n:${days.length};--bd-m:${shown.length};--bd-cols:${cols}">
      <button type="button" class="bd-h bd-side" data-sv-side="${side}" aria-label="${svSideName(section)}. Show the ${svSideName(side)}"><span>${svSideName(section)}${esLine(svSideName(section))}</span>${BD_SWAP}</button>${days.map(d => bdHeadHtml(d, from, at)).join('')}
      ${shown.map(r => label(r) + days.map((d, i) => bdCellHtml(d, r.cells[i], {...x, edge: edge(r) + (i === days.length - 1 ? ' is-end' : '')})).join('')).join('')}
      ${free}
    </div>${bdFootHtml(date, more)}</div>`;
}
function bdFootHtml(date, more){
  const stamp = suUpdatedStamp(lastUpdated[date]);
  return `<div class="bd-foot">${more || bdAll ? `<button type="button" class="bd-link" data-bd-all="1">${bdAll ? `Fewer spots${esHtml('Fewer spots')}` : `More spots${esHtml('More spots')}`}</button>` : ''}${typeof dlOwner === 'function' && dlOwner() && currentPosSection === 'foh' ? `<button type="button" class="bd-link" data-dl-week="${date}">Who leads this week</button>` : ''}${typeof posEditChipHtml === 'function' ? posEditChipHtml() : ''}
    <span role="status">${suRefresh.busy ? `Checking${esHtml('Checking')}` : stamp ? `Updated ${escapeHtml(stamp)}${esHtml('Updated')}` : ''}</span><button type="button" class="su-status-refresh su-refresh-btn ${suRefresh.busy ? 'is-busy' : ''}" data-su-refresh="1" aria-label="Refresh the set up"${suRefresh.busy ? ' disabled' : ''}>${SU_ICON_REFRESH}</button></div>`;
}

// ----- the checks: how many of each, one at a time, the rest -----
function bdAlone(){ return !!(window.matchMedia && window.matchMedia(BD_ALONE).matches); }
function bdIn(checks){ return bdGroup ? checks.filter(c => c.group === bdGroup) : checks; }
// The check being looked at, or null: a phone starts on its counts.
function bdCheck(checks){ return bdPick || (bdAlone() && !bdGroup) ? null : bdIn(checks)[bdAt] || null; }
function bdDoneHtml(date, any){
  if(any) return `<p class="bd-done">${SV_TICK}<span>Nothing left to fix${esLine('Nothing left to fix')}</span></p>`;
  return `<p class="bd-done is-none">${date < today ? 'This day is over. Tap a name to put it right.' : `No schedule for this day yet.${esLine('No schedule for this day yet.')}`}</p>`;
}
function bdFixHtml(c, checks){
  const list = bdIn(checks), [en, cls] = BD_TAGS[c.group];
  return `<div class="bd-fix ${cls}"><p class="bd-kind"><i aria-hidden="true"></i><b>${en}${esHtml(en)}</b><span>${bdAt + 1} of ${list.length}</span></p>
      <h3>${escapeHtml(c.title)}${esSpan(c.es, true)}</h3><p>${escapeHtml(c.say)}${esSpan(c.sayEs, true)}</p>
      <div class="bd-do"><button type="button" class="bd-btn is-go" data-bd-do="${checks.indexOf(c)}"><span>${escapeHtml(c.btn)}${esSpan(c.btnEs, true)}</span></button><button type="button" class="bd-btn is-quiet" data-bd-leave="1"><span>Leave it${esLine('Leave it')}</span></button></div></div>`;
}
// Beside the grid on a computer: the one to do next, then the rest. A tap brings one up.
function bdSideHtml(date, checks, any){
  const c = checks[bdAt];
  if(!c) return bdDoneHtml(date, any && date >= today);
  const rest = checks.map((x, k) => x === c ? '' : `<li><button type="button" data-bd-see="${k}"><i class="${BD_TAGS[x.group][1]}" aria-label="${BD_TAGS[x.group][0]}" role="img"></i><span><b>${escapeHtml(x.title)}${esSpan(x.es, true)}</b><small>${escapeHtml(x.say)}</small></span></button></li>`).join('');
  return `${bdFixHtml(c, checks)}${rest ? `<ul class="bd-rest">${rest}</ul>` : ''}`;
}
// Who the tapped spot or name is, as it stands now.
function bdWho(){
  if(!bdPick) return '';
  if(bdPick.name) return bdPick.name;
  const [section, date] = bdOf.split('|'), d = svDay(section, date, bdPick.i), r = d && d.rows.find(x => x.slot === bdPick.slot);
  return r && r.names.length ? r.who : '';
}
function bdPickHtml(section, date){
  const d = svDay(section, date, bdPick.i), part = suShortDaypart(d.dp.name), partEs = esDaypart(d.dp.name), who = bdWho();
  const cancel = `<button type="button" class="bd-btn" data-bd-cancel="1">Cancel${esLine('Cancel')}</button>`;
  if(!who){
    const r = d.rows.find(x => x.slot === bdPick.slot), list = svCovers(d, r, 8);
    return `<div class="bd-dock is-pick"><div class="bd-d1"><p><b>${escapeHtml(r.label)} at ${escapeHtml(part)}: who takes it?${esLine('SPOT at PART: who?', esPlace(r.label) || r.label, partEs)}</b></p>${cancel}</div>
      <div class="bd-chips">${list.map(c => { const s = svScore(section, r.slot, c.name); return `<button type="button" data-bd-put="${escapeHtml(c.name)}">${s ? `<i class="su-tier-dot is-${s.tier.key}"></i>` : ''}${escapeHtml(suDisplayName(c.name))}<span>${c.row ? escapeHtml(c.row.label) : `no spot${esHtml('No spot yet')}`}</span></button>`; }).join('')}<button type="button" data-bd-else="1">Someone else${esHtml('Someone else')}</button></div></div>`;
  }
  const blocks = (e => e ? suShiftBlocks(e) : [])(suRosterFor(section, date).find(p => svLo(p.name) === svLo(who)));
  const time = blocks.map(([a, b]) => `${bdClock(a)} to ${bdClock(b)}`).join(', '), day = (bdSpans(section, date)[svLo(who)] || []).map(s => `${suShortDaypart(suDaypartsFor(section)[s.i].name)} ${s.r.label}`).join(', ');
  return `<div class="bd-dock is-pick"><div class="bd-d1"><p><b>${escapeHtml(suDisplayName(who))}${time ? `, ${time}` : ''}</b></p>${bdPick.slot ? `<button type="button" class="bd-btn" data-bd-more="1">More${esLine('More')}</button>` : ''}${cancel}</div>
    <p class="bd-d2">${day ? `${escapeHtml(day)}. ` : ''}<strong>${bdPick.slot ? `Tap who to trade with at ${escapeHtml(part)}.${esLine('Tap who to trade with at PART', partEs)}` : `Tap where they go at ${escapeHtml(part)}.${esLine('Tap where they go at PART', partEs)}`}</strong></p></div>`;
}
// The foot of a phone: who is picked, the check it is on, or how many there are of each kind.
function bdDockHtml(section, date, checks){
  if(bdPick) return bdPickHtml(section, date);
  const c = bdCheck(checks), any = date >= today && bdDays(section, date).some(d => d.on.length);
  if(!bdAlone()) return '';
  if(c) return `<div class="bd-dock is-check">${bdFixHtml(c, checks)}</div>`;
  if(!checks.length) return `<div class="bd-dock is-check${any ? ' is-ok' : ''}">${bdDoneHtml(date, any)}</div>`;
  return `<div class="bd-dock is-count">${Object.keys(BD_TAGS).map(g => { const n = checks.filter(x => x.group === g).length, [, cls, en] = BD_TAGS[g]; return `<button type="button" class="${n ? cls : 'is-none'}" data-bd-group="${g}"${n ? '' : ' disabled'}><b>${n}</b><span>${en}${esLine(en)}</span></button>`; }).join('')}</div>`;
}

// ----- the page -----
function bdBoardHtml(section, date){
  svMemo = {};
  suCurrentDaypart(section, date);       // a new day starts fresh
  if(bdOf !== `${section}|${date}`){ bdOf = `${section}|${date}`; bdPick = null; bdGroup = ''; bdAt = 0; bdAll = false; }
  if(bdPick){                            // changed under the pick: let go of it
    const d = svDay(section, date, bdPick.i), r = bdPick.slot && d.rows.find(x => x.slot === bdPick.slot);
    if(bdPick.slot ? !r || (r.names.length ? r.who : '') !== bdPick.was : !d.free.includes(bdPick.name) && !d.floats.includes(bdPick.name)) bdPick = null;
  }
  const checks = bdList = bdChecks(section, date);
  if(bdGroup && (!bdAlone() || !bdIn(checks).length)) bdGroup = '';          // the last of its kind is done: back to the counts
  bdAt = Math.max(0, Math.min(bdAt, bdIn(checks).length - 1));
  const {dp, dpIndex} = suCurrentDaypart(section, date);
  return `<div class="su-board bd is-${section}">
      <div class="bd-main">${bdGridHtml(section, date, checks)}${bdDockHtml(section, date, checks)}</div>
      ${bdAlone() ? '' : `<aside class="bd-side-list" aria-label="Checks">${bdSideHtml(date, checks, bdDays(section, date).some(d => d.on.length))}</aside>`}
      ${suSheet ? suSheetHtml(section, date, dp, dpIndex, null) : ''}
    </div>`;
}
function bdStatusHtml(date){
  const left = date >= today && bdDays(currentPosSection, date).some((d, i) => i >= bdFrom(currentPosSection, date) && d.on.length && d.left);
  return `<h2 class="bd-t">Build${esHtml('Build')}</h2><button type="button" class="bd-date" data-sv-days="1" aria-expanded="${svDaysOpen}" aria-controls="suStrip">${escapeHtml(suShortDate(date))}${SV_DOWN}</button>
    <button type="button" class="bd-btn bd-fill" data-bd-fill="1"${left ? '' : ' disabled'}><span>Fill<i> open spots</i>${esLine('Fill')}</span></button><button type="button" class="bd-btn is-go" data-sv-done="1"><span>Done${esLine('Done')}</span></button>`;
}
// After each draw (setups-view.js svAfter): the grid stays where it was; first
// drawn, the part of the day on the clock is the first column.
function bdAfter(was){
  const grid = document.querySelector('#allDayparts .bd-grid');
  if(!grid || !grid.clientWidth) return;
  const edge = grid.querySelector('.bd-side').offsetWidth, top = grid.querySelector('.bd-side').offsetHeight;
  grid.dataset.of = grid.dataset.key;
  if(was && was.of === grid.dataset.of){ grid.scrollLeft = was.x; grid.scrollTop = was.y; }
  else { const now = grid.querySelector('.bd-h.is-now'); if(now) grid.scrollLeft = now.offsetLeft - edge; }
  const c = bdGo && grid.querySelector('.bd-c.is-look, .bd-c.is-me');
  bdGo = false;
  if(!c) return;
  const x = c.offsetLeft - edge, y = c.offsetTop - top;
  if(x < grid.scrollLeft) grid.scrollLeft = x; else if(x + edge + c.offsetWidth > grid.scrollLeft + grid.clientWidth) grid.scrollLeft = x + edge + c.offsetWidth - grid.clientWidth;
  if(y < grid.scrollTop) grid.scrollTop = y; else if(y + top + c.offsetHeight > grid.scrollTop + grid.clientHeight) grid.scrollTop = y + top + c.offsetHeight - grid.clientHeight;
}

// ----- doing something -----
function bdDraw(go){ bdGo = !!go; renderAllDayparts(); }
function bdTake(i, slot){
  const [section, date] = bdOf.split('|'), r = svDay(section, date, i).rows.find(x => x.slot === slot);
  bdPick = r ? {i, slot, was: r.names.length ? r.who : ''} : null;
}
function bdSwap(i, slot, to){
  const [section, date] = bdOf.split('|'), d = svDay(section, date, i), a = d.rows.find(r => r.slot === slot), b = d.rows.find(r => r.slot === to), k = d.key + '||';
  bdPick = null;
  svEdit(date, b.names.length ? `${suDisplayName(a.who)} and ${suDisplayName(b.who)} traded` : `${suDisplayName(a.who)} is on ${b.label}`, () => suMoveSpot(k + slot, k + to));
}
// Every open spot from now to close, one part of the day after another, so
// each knows where people were just before (setup-fill.js).
function bdSmooth(section, date, mine){
  for(let n = 0; n < BD_SMOOTH; n++){
    svMemo = {};
    let fix = null;
    Object.values(bdLong(section, date)).sort((a, b) => b.min - a.min).some(x => fix = bdBreakUp(section, date, x, new Set(), mine));
    if(!fix) return;
    suMoveSpot(`${fix.d.key}||${fix.r.slot}`, `${fix.d.key}||${fix.x.slot}`);
  }
}
function bdFill(section, date, only){
  if(typeof siMayChange === 'function' && !siMayChange('posAssignments')){ siOpen(siWhy(['posAssignments'])); return; }
  let n = 0;
  const from = bdFrom(section, date), mine = new Set();
  bdPick = null;
  const done = svEdit(date, () => `${n} spot${n === 1 ? '' : 's'} filled`, () => {
    suDaypartsFor(section).forEach((dp, i) => {
      if(only === undefined ? i < from : i !== only) return;
      svMemo = {};
      fillEmptySlots(section, date, dp, i).proposals.forEach(p => {
        const k = `${suEvalKey(section, date, dp.name)}||${p.slot}`, was = posAssignments[k];
        if(p.slot === SU_LEAD_CAPTAIN || (p.expect !== undefined ? was !== p.expect : was)) return;
        posAssignments[k] = p.name;
        mine.add(`${i}|${p.slot}`);
        delete posVacancyFlags[k];
        if(was && !p.split && typeof nhEndPairing === 'function') nhEndPairing(section, date, dp.name, suSplitNames(was), p.name);
        n++;
      });
    });
    if(n) bdSmooth(section, date, mine);
  }, BD_UNDO_MS);
  if(!done){
    svMemo = {};
    const left = bdDays(section, date).filter((d, i) => (only === undefined ? i >= from : i === only) && d.on.length), lead = left.some(d => d.free.length && d.open.length && d.open.every(r => SU_CAPTAIN_RE.test(r.slot)));
    bdDraw();
    showToast(lead ? 'The spots left take a Team Lead or Trainer, and none is free' : 'Nobody is free for the open spots');
  }
}
function bdDo(k){
  const c = bdList[k], [section, date] = bdOf.split('|');
  if(!c) return;
  const {kind, i, slot, name, to, id, from, then} = c.act, d = svDay(section, date, i);
  if(kind === 'put'){ svPut(section, date, i, slot, name); return; }
  if(kind === 'hand'){ svEdit(date, `${suDisplayName(name)} takes over ${svLabel(slot)}`, () => { posAssignments[d.key + '||' + slot] = [...suSplitNames(posAssignments[d.key + '||' + slot]), name].join('/'); }); return; }
  if(kind === 'chain'){ svEdit(date, `${suDisplayName(name)} is on ${svLabel(slot)}, ${suDisplayName(then)} on ${svLabel(from)}`, () => [[slot, name], [from, then]].forEach(([s, n]) => { posAssignments[`${d.key}||${s}`] = n; delete posVacancyFlags[`${d.key}||${s}`]; })); return; }
  if(kind === 'trade'){ bdSwap(i, slot, to); return; }
  if(kind === 'fill'){ bdFill(section, date, i); return; }
  if(kind === 'got'){ try{ localStorage.setItem(BD_GOT_KEY, JSON.stringify({on: today, ids: [...bdGot(), id]})); }catch(e){} bdDraw(); return; }
  suSheet = null;                        // pick, who, look: the grid takes it from here
  if(kind === 'who') bdPick = {i, name}; else bdTake(i, slot);
  bdDraw(true);
}
function bdTap(i, slot){
  const [section, date] = bdOf.split('|'), d = svDay(section, date, i), r = d.rows.find(x => x.slot === slot), p = bdPick, who = bdWho();
  if(!r) return;
  if(!p || p.i !== i){ bdTake(i, slot); bdDraw(); return; }
  if(p.slot === slot){ bdPick = null; bdDraw(); return; }
  if(p.name){ bdPick = null; svPut(section, date, i, slot, p.name); return; }
  if(who){ bdSwap(i, p.slot, slot); return; }
  if(r.names.length) bdSwap(i, slot, p.slot); else { bdTake(i, slot); bdDraw(); }       // an open spot was tapped first: this name goes there
}
// Ahead of the cards' own taps (setups-board.js), which know these spots too.
document.getElementById('positionsView').addEventListener('click', e => {
  if(!bdShown()) return;
  const t = e.target, on = a => t.closest(`[data-bd-${a}]`), [section, date] = bdOf.split('|');
  let b;
  if((b = on('cell'))){ if(Date.now() - suDragEndedAt > 400) bdTap(+b.dataset.bdCell, b.dataset.suTile); }
  else if((b = on('do'))) bdDo(+b.dataset.bdDo);
  else if((b = on('free'))){ const i = +b.dataset.bdFree, name = b.dataset.name; bdPick = bdPick && bdPick.i === i && bdPick.name === name ? null : {i, name}; bdDraw(); }
  else if((b = on('put'))){ const {i, slot} = bdPick, name = b.dataset.bdPut; bdPick = null; svPut(section, date, i, slot, name); }
  else if(on('else')){ const {i, slot} = bdPick, d = svDay(section, date, i); bdPick = null; bdDraw(); openPosModal(d.key + '||' + slot, slot, d.dp.name); }
  else if(on('more')){ suSelectedDaypart[section] = svDay(section, date, bdPick.i).dp.name; suSheet = {kind: 'svSpot', slot: bdPick.slot}; bdPick = null; bdDraw(); }
  else if((b = on('clear'))){
    const d = svDay(section, date, suCurrentDaypart(section, date).dpIndex), r = d.rows.find(x => x.slot === b.dataset.bdClear), k = `${d.key}||${r.slot}`;
    suSheet = null;
    svEdit(date, `${r.label} is empty`, () => { delete posAssignments[k]; delete posVacancyFlags[k]; if(typeof nhEndPairing === 'function') nhEndPairing(section, date, d.dp.name, r.names); });
  }
  else if(on('cancel')){ bdPick = null; bdDraw(); }
  else if((b = on('group'))){ bdGroup = b.dataset.bdGroup; bdAt = 0; bdDraw(true); }
  else if((b = on('see'))){ bdAt = +b.dataset.bdSee; bdDraw(true); }
  else if(on('leave')){ if(++bdAt >= bdIn(bdList).length){ bdAt = 0; bdGroup = ''; } bdDraw(true); }      // past the last: a phone is back to its counts
  else if(on('all')){ bdAll = !bdAll; bdDraw(); }
  else if(on('fill')) bdFill(section, date);
  else return;
  e.stopPropagation(); e.preventDefault();
}, true);
// A computer: pointing at a check outlines the spots it is about.
document.getElementById('positionsView').addEventListener('pointerover', e => {
  const li = e.pointerType === 'mouse' && e.target.closest('.bd-side-list') ? e.target.closest('[data-bd-see]') : null, c = li && bdList[+li.dataset.bdSee];
  document.querySelectorAll('.bd-c.is-hint').forEach(x => x.classList.remove('is-hint'));
  if(c) document.querySelectorAll('.bd-c[data-bd-cell]').forEach(x => { if(c.cells.some(([i, s]) => i === +x.dataset.bdCell && s === x.dataset.suTile)) x.classList.add('is-hint'); });
});
if(window.matchMedia && window.matchMedia(BD_ALONE).addEventListener) window.matchMedia(BD_ALONE).addEventListener('change', () => { if(bdOf && bdShown() && document.getElementById('positionsView').classList.contains('active')) bdDraw(); });
document.addEventListener('keydown', e => { if(e.key === 'Escape' && bdPick && !suSheet && bdShown() && document.getElementById('positionsView').classList.contains('active')){ bdPick = null; bdDraw(); } });
