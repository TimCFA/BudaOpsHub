// Loads the Training Guides page (static/js/position-guides.js) with the
// glossary and the guides it reads, and reports what
// tests/test_position_guides.py checks: every position, each card against
// its guide, and what the page draws for a front and a kitchen position.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const js = n => fs.readFileSync(path.join(__dirname, '..', 'static', 'js', n), 'utf8');

const root = {innerHTML: ''};
const ctx = {
  console,
  escapeHtml: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])),
  window: {addEventListener(){}, scrollTo(){}},
  document: {addEventListener(){}, getElementById: id => id === 'guidesRoot' ? root : null},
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
      'From the Training Guide', 'You are winning when', 'Ask for boost when', 'Open all', 'Close all', 'Kitchen', 'Trainer'].map(k => [k, esText(k)]),
    list: draw(''),
    omd: draw('omd'),
    omdOpen: draw('omd', true),
    primary: draw('primary'),
    primaryOpen: draw('primary', true),
    host: draw('host'),
    fries: draw('fries'),
    unknown: (pgSet('nowhere'), pgOpen),
    sidesFoh: pgSides(),
  };
})()`, ctx);
process.stdout.write(JSON.stringify(out));
