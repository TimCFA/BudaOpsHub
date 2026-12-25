// Runs Set Ups' view for each role and its builder (static/js/setups-view.js,
// setups-build.js) with the hub's own scripts beside them, for
// tests/test_setups_view.py and tests/test_setups_build.py: reads {now, who, state,
// run: [expression, ...]} on stdin, writes back one answer an expression. The
// page's boxes are stand-ins that take anything; what is checked is what the
// view works out and the HTML it writes.
const fs = require('fs'), path = require('path'), vm = require('vm');
const JS = path.join(__dirname, '..', 'static', 'js');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const [day, clock] = input.now.split('T');

const box = () => {
  const own = {style: {}, dataset: {}, value: day, innerHTML: '', textContent: '', className: '', classList: {add(){}, remove(){}, toggle(){}, contains: () => false}, children: [], childNodes: []};
  return new Proxy(function(){}, {
    get: (t, k) => k in own ? own[k] : k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? function*(){} : k === 'length' ? 0
      : ['querySelector', 'closest', 'nextElementSibling', 'parentElement'].includes(k) ? (k === 'querySelector' || k === 'closest' ? () => null : null)
      : k === 'querySelectorAll' ? () => [] : k === 'getContext' ? () => null : box(),
    set: (t, k, v) => { own[k] = v; return true; },
    apply: () => box(), construct: () => box(),
  });
};
const real = Date, at = new real(`${day}T${clock}:00`).getTime();
class Now extends real { constructor(...a){ super(...(a.length ? a : [at])); } static now(){ return at; } }
const kept = {};
const ctx = {console, Date: Now, setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){}, requestAnimationFrame: () => 0,
  fetch: () => new Promise(() => {}), location: {origin: '', pathname: '/setups', hash: '', search: '', href: ''}, navigator: {userAgent: '', maxTouchPoints: 0},
  history: {pushState(){}, replaceState(){}}, screen: {}, URLSearchParams, URL, MutationObserver: class { observe(){} disconnect(){} }, IntersectionObserver: class { observe(){} disconnect(){} },
  localStorage: {getItem: k => k in kept ? kept[k] : null, setItem: (k, v) => { kept[k] = String(v); }, removeItem: k => { delete kept[k]; }},
  sessionStorage: {getItem: () => null, setItem(){}, removeItem(){}},
  matchMedia: q => ({matches: /pointer:coarse/.test(q) ? input.touch !== false : false, addEventListener(){}, addListener(){}}),
  addEventListener(){}, removeEventListener(){}, scrollTo(){}, innerWidth: 393, innerHeight: 852, getComputedStyle: () => ({getPropertyValue: () => ''})};
ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx;
ctx.document = {getElementById: () => box(), querySelector: () => null, querySelectorAll: () => [], createElement: () => box(), addEventListener(){}, removeEventListener(){},
  documentElement: box(), body: box(), head: box(), visibilityState: 'visible', cookie: '', fonts: {status: 'loaded'}};
vm.createContext(ctx);
// The page's own order (tests/test_first_load.py keeps it).
const first = ['state-and-utils', 'waste-catalog', 'setup-history', 'pea-ratings', 'setup-evaluate', 'setup-develop', 'setup-planb', 'spanish', 'setups-board', 'setups-sheet', 'new-hires', 'setup-leaders', 'daypart-leads',
  'setup-rules', 'setups-view', 'setups-build', 'break-planner', 'setup-fill', 'zone-reset', 'events', 'shift-time', 'daypicker-and-positions', 'roster-changes', 'accounts', 'sign-in', 'right-now'];
first.forEach(f => vm.runInContext(fs.readFileSync(path.join(JS, f + '.js'), 'utf8'), ctx, {filename: f + '.js'}));

const state = input.state || {}, who = input.who || {};
vm.runInContext(`
  var saves = 0, said = [];
  saveState = () => { saves++; }; showToast = t => { said.push(t); }; renderAllDayparts = () => { svMemo = {}; }; serverNow = () => Date.now(); var serverClockOffset = 0;
  peaTrend = () => null; siOpen = () => {}; siWhy = () => '';      // from scripts that load later, or that open a sheet
  // Changed in place: some of these are const on the page.
  var fill = (map, v) => { Object.keys(map).forEach(k => { delete map[k]; }); Object.assign(map, v || {}); };
  fill(fohRoster, ${JSON.stringify(state.foh || {})}); fill(bohRoster, ${JSON.stringify(state.boh || {})});
  fill(posAssignments, ${JSON.stringify(state.spots || {})}); fill(trainPairs, ${JSON.stringify(state.pairs || {})}); fill(posNotes, ${JSON.stringify(state.notes || {})});
  if(${JSON.stringify(state.slots || null)}) fill(fohPositions, ${JSON.stringify(state.slots || {})});
  siIdentity = {...siIdentity, known: true, name: ${JSON.stringify(who.name || '')}, role: ${JSON.stringify(who.role || '')}};
  launchManager = ${JSON.stringify(who.role === 'director')};
  siMayChange = () => ${JSON.stringify(input.may !== false)};
  // Scores: {name: {position: average, or [average, the last PEA's day]}}, as Levelset's would come out.
  peaStrengthByPerson = () => Object.fromEntries(Object.entries(${JSON.stringify(state.scores || {})}).map(([n, p]) => [n, {positions: Object.fromEntries(Object.entries(p).map(([k, x]) => [k, [].concat(x)]).map(([k, [avg, last]]) => [k, {avg, last: last || null, tier: {key: avg >= 2.75 ? 'crushing' : avg >= 1.75 ? 'rise' : 'notyet'}}]))}]));
  currentPosSection = ${JSON.stringify(state.side || 'foh')};
`, ctx);
process.stdout.write(JSON.stringify(input.run.map(x => { const r = vm.runInContext(x, ctx); return r === undefined ? null : r; })));
