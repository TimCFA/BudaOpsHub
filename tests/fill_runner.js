// Runs Set Ups' Fill (fillEmptySlots in static/js/setup-fill.js) on cases
// from tests/test_fill.py: reads {cases: [{now, dp, people, placed, offNames}]}
// on stdin and writes one {proposals, notes, leftOver} each. The real Set Ups
// scripts are loaded whole; the page around them is a stub that answers
// anything. Names are made up.
process.env.TZ = 'America/Chicago';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const js = n => fs.readFileSync(path.join(__dirname, '..', 'static', 'js', n), 'utf8');
const RealDate = Date;

// Anything the scripts reach for on the page: callable, indexable, never throws.
const stub = () => new Proxy(function(){}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === Symbol.iterator ? function*(){} : k === 'then' ? undefined : stub(),
  apply: () => stub(), construct: () => stub(), set: () => true, has: () => true
});
const FILES = ['state-and-utils.js', 'waste-catalog.js', 'setup-history.js', 'pea-ratings.js', 'setup-evaluate.js', 'setup-develop.js', 'setup-planb.js', 'spanish.js',
  'setups-board.js', 'setups-sheet.js', 'setup-leaders.js', 'setup-rules.js', 'break-planner.js', 'setup-fill.js', 'zone-reset.js', 'daypicker-and-positions.js', 'roster-changes.js', 'pea-coach.js', 'all-green.js', 'shift-time.js', 'know-numbers.js'];
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const out = input.cases.map(c => {
  const T = new RealDate(c.now).getTime();
  const ctx = {console: {log(){}, warn(){}, error(){}}, document: stub(), window: stub(), localStorage: {getItem: () => null, setItem(){}, removeItem(){}},
    navigator: stub(), location: stub(), fetch: () => new Promise(() => {}), setInterval(){}, setTimeout(){}, clearTimeout(){}, requestAnimationFrame(){},
    matchMedia: () => ({matches: false, addEventListener(){}}), addEventListener(){}, MutationObserver: function(){ return {observe(){}}; },
    Date: class extends RealDate { constructor(...a){ if(a.length) super(...a); else super(T); } static now(){ return T; } }};
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  const loaded = [];
  FILES.forEach(f => { try{ vm.runInContext(js(f), ctx, {filename: f}); loaded.push(f); }catch(e){ loaded.push(f + ' FAILED: ' + e.message); } });
  vm.runInContext(`
    launchManager = true;
  `, ctx);
  ctx.__case = c;
  const failed = loaded.filter(f => f.includes('FAILED'));
  if(failed.length) return {failed};
  return vm.runInContext(`(() => {
    const c = __case;
    const positions = ['iPOS', 'Bagging', 'Drinks 1/3', 'Drinks 2', 'OMD', 'Host', 'Runner'];
    const roles = ['Team Member', 'Trainer', 'Team Lead'];
    const rows = [];
    c.people.forEach((p, i) => positions.forEach((pos, j) => { const v = (p.pea && p.pea[pos]) || 2.3; for(let k = 0; k < 3; k++) rows.push(['2026-11-1' + k + 'T12:00', i, roles.indexOf(p.role || 'Team Member'), 0, j, v, v, v, v, v, v]); }));
    peaRatings = {names: c.people.map(p => p.name), positions, roles, rows, uploads: []};
    fohRoster[today] = (c.people.filter(p => !(c.offNames || []).includes(p.name)).map(p => ({name: p.name, start: p.start, end: p.end, leader: p.role === 'Team Lead'})));
    Object.keys(posAssignments).forEach(k => delete posAssignments[k]);
    Object.entries(c.placed || {}).forEach(([s, n]) => { posAssignments['foh||' + today + '||' + c.dp + '||' + s] = n; });
    const dps = suDaypartsFor('foh');
    const i = dps.findIndex(d => d.name === c.dp);
    const r = fillEmptySlots('foh', today, dps[i], i);
    return {proposals: r.proposals.map(p => ({slot: p.slot, rank: p.rank, name: p.name, why: p.why, expect: p.expect})), notes: r.notes, leftOver: r.leftOver};
  })()`, ctx);
});
process.stdout.write(JSON.stringify(out));
