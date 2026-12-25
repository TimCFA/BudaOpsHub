// The floor right now as the page has it, for tests/test_watch.py: reads
// {cases: [{now, foh, boh, placed, pairs}]} on stdin and writes
// {foh: {on, open}, boh: {on, open}} for each, from Home's own rnDaypartGaps
// (what the computer's Right now card says). The real Set Ups scripts are
// loaded whole; the page around them answers anything. Names are made up.
process.env.TZ = 'America/Chicago';
const fs = require('fs'), path = require('path'), vm = require('vm');
const js = n => fs.readFileSync(path.join(__dirname, '..', 'static', 'js', n), 'utf8');
const RealDate = Date;
const stub = () => new Proxy(function(){}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => '' : k === 'length' ? 0 : k === Symbol.iterator ? function*(){} : k === 'then' ? undefined : stub(),
  apply: () => stub(), construct: () => stub(), set: () => true, has: () => true
});
const FILES = ['state-and-utils.js', 'waste-catalog.js', 'setup-history.js', 'pea-ratings.js', 'setup-evaluate.js', 'setup-develop.js', 'setup-planb.js', 'spanish.js',
  'setups-board.js', 'setups-sheet.js', 'setup-leaders.js', 'setup-rules.js', 'break-planner.js', 'zone-reset.js', 'daypicker-and-positions.js', 'roster-changes.js',
  'shift-time.js', 'know-numbers.js', 'new-hires.js', 'right-now.js'];
const out = JSON.parse(fs.readFileSync(0, 'utf8')).cases.map(c => {
  const T = new RealDate(c.now).getTime();
  const ctx = {console: {log(){}, warn(){}, error(){}}, document: stub(), window: stub(), localStorage: {getItem: () => null, setItem(){}, removeItem(){}},
    navigator: stub(), location: stub(), fetch: () => new Promise(() => {}), setInterval(){}, setTimeout(){}, clearTimeout(){}, requestAnimationFrame(){},
    matchMedia: () => ({matches: false, addEventListener(){}}), addEventListener(){}, MutationObserver: function(){ return {observe(){}}; },
    Date: class extends RealDate { constructor(...a){ if(a.length) super(...a); else super(T); } static now(){ return T; } }};
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  FILES.forEach(f => vm.runInContext(js(f), ctx, {filename: f}));
  ctx.__case = c;
  return vm.runInContext(`(() => {
    const c = __case;
    fohRoster[today] = c.foh; bohRoster[today] = c.boh;
    Object.keys(posAssignments).forEach(k => delete posAssignments[k]);
    Object.assign(posAssignments, c.placed);
    Object.assign(trainPairs, c.pairs);
    const now = new Date(), out = {};
    ['foh', 'boh'].forEach(side => {
      const g = rnDaypartGaps(side, today, rnDaypartIndex(side, now.getHours() * 60 + now.getMinutes()));
      out[side] = {daypart: g.dp.name.split(' (')[0], on: g.m.onShift, open: g.open.map(t => t.slot)};
    });
    return out;
  })()`, ctx);
});
process.stdout.write(JSON.stringify(out));
