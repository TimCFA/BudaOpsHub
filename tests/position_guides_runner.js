// Loads the Training Guides page (static/js/position-guides.js) with the
// glossary and the guides it reads, and reports what
// tests/test_position_guides.py checks: every position, each card against
// its guide, what the page draws for a front and a kitchen position, the
// search, the kitchen's three languages and "your position today".
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const js = n => fs.readFileSync(path.join(__dirname, '..', 'static', 'js', n), 'utf8');

const root = {innerHTML: ''};
const store = {};
const ctx = {
  localStorage: {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }},
  console,
  escapeHtml: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
  window: {addEventListener(){}, scrollTo(){}},
  document: {addEventListener(){}, activeElement: null, getElementById: id => id === 'guidesRoot' ? root : null},
  location: {hash: '', pathname: '/talent/guides', search: ''},
  history: {},
};
vm.createContext(ctx);
vm.runInContext(js('spanish.js'), ctx);
const tg = js('training-guides.js');
vm.runInContext(tg.slice(0, tg.indexOf('function renderTrainingGuides')), ctx);
vm.runInContext(js('position-guides.js'), ctx);

ctx.root = root;
const out = vm.runInContext(`(() => {
  const draw = (key, open) => { pgSet(key); if(open) pgSteps = new Set(pgEvery(pgFind(key))); pgRender(); return root.innerHTML; };
  const noNum = t => String(t).replace(/^\\s*\\d+\\.\\s*/, '');
  return {
    all: pgAll().map(p => ({key: p.key, side: p.side, name: p.name, card: !!p.card, es: pgNameEs(p), steps: (p.guide.sections || []).length})),
    cards: Object.keys(PG_CARDS).map(id => {
      const c = PG_CARDS[id], p = pgFind(id);
      return {id, side: p && p.side, name: c.name, role: c.role, steps: c.steps, win: c.win, boost: c.boost, es: c.es || null,
        guide: p ? p.guide.sections.map(s => noNum(s.title)) : [],
        guideEs: p && p.guide.sectionsEs ? p.guide.sectionsEs.map(s => noNum(s.title)) : []};
    }),
    labels: ['Card and guide', 'Guide', 'Positional Excellence Card', 'Training Guide', 'Role description', 'The five steps',
      'From the Training Guide', 'You are winning when', 'Ask for boost when', 'Open all', 'Close all', 'Kitchen', 'Trainer',
      'Your position today', 'Your positions today', 'Open the guide', 'Find in the guides', 'Found', 'Nothing in the guides says',
      'Previous', 'Next', 'Both'].map(k => [k, esText(k)]),
    list: draw(''),
    omd: draw('omd'),
    omdOpen: draw('omd', true),
    primary: draw('primary'),
    primaryOpen: draw('primary', true),
    host: draw('host'),
    fries: draw('fries'),
    unknown: (pgSet('nowhere'), pgOpen),
    sidesFoh: pgSides(),
    // find in the guides
    search: Object.fromEntries(['mobile', 'MAQUINAS', 'pedidos moviles', 'lead car', 'a', '  ', 'zzzz', 'omd'].map(q => {
      const f = pgSearch(q);
      return [q, f && f.map(r => ({key: r.key, step: r.step, where: r.where, isName: !!r.isName, inEs: !!r.inEs, shown: r.shown || ''}))];
    })),
    found: (pgQuery = 'Lead Car', pgSet(''), pgRender(), root.innerHTML),
    foundNone: (pgQuery = 'zzzz', pgListBodyHtml()),
    marked: pgMarked('Mobile first, then <Lead Car>', 'lead mobile'),
    listAgain: (pgQuery = '', pgListBodyHtml()),
    stepFromSearch: (pgSet('runner', 1), [...pgSteps]),
    // a redraw of the open page (saved data came in) keeps what is open
    redraw: (pgSet('omd', 2), pgActivate(false), {open: pgOpen, steps: [...pgSteps]}),
    arrive: (pgSet('omd', 2), pgActivate(true), {open: pgOpen, steps: [...pgSteps]}),
    // the kitchen's three languages; the front has none
    lang: (() => {
      const o = {start: pgLang()};
      pgSetLang('es'); o.es = draw('primary', true); o.esStored = localStorage.getItem(PG_LANG_KEY); o.omdEs = draw('omd', true);
      pgSetLang('en'); o.en = draw('primary', true);
      pgSetLang('both'); o.bothStored = localStorage.getItem(PG_LANG_KEY); o.both = pgLang();
      return o;
    })(),
    // your position today, from Set Ups' spots
    today: (() => {
      const spots = {
        'Maya Torres': [{side: 'foh', dp: {name: 'Lunch (10:30-1:00)'}, slot: 'OMD 1'}, {side: 'foh', dp: {name: 'Transition (1:00-2:00)'}, slot: 'OMD 1'},
          {side: 'foh', dp: {name: 'Mid (2:00-5:00)'}, slot: 'Zone 2 OMD'}, {side: 'foh', dp: {name: 'Dinner (5:00-8:00)'}, slot: 'Lead Captain'}],
        'Diego Ramos': [{side: 'boh', dp: {name: 'Lunch (10:30-2:00)'}, slot: 'Primary 1'}, {side: 'boh', dp: {name: 'Mid (2:00-5:00)'}, slot: 'Fries'}],
      };
      let who = {role: 'none', name: ''};
      globalThis.rnViewer = () => who;
      globalThis.rnSpotsFor = names => spots[names[0]] || [];
      globalThis.peaPositionsForSlot = (side, slot) => /zone/i.test(slot) ? [] : [['foh', /\\bomd\\b/i, 'OMD'], ['boh', /primar/i, 'Primary'], ['boh', /fries/i, 'Fries']].filter(r => r[0] === side && r[1].test(slot)).map(r => r[2]);
      const o = {signedOut: pgToday()};
      who = {role: 'member', name: 'Maya Torres'}; o.maya = pgToday(); o.mayaHtml = draw('');
      who = {role: 'member', name: 'Diego Ramos'}; o.diego = pgToday(); o.diegoHtml = pgTodayHtml();
      who = {role: 'member', name: 'Nobody Placed'}; o.nobody = pgToday();
      delete globalThis.rnViewer;
      return o;
    })(),
  };
})()`, ctx);
process.stdout.write(JSON.stringify(out));
