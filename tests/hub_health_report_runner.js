// Runs Manage → Health's download (hhReportText in hub-health.js) in node
// on a made-up week and prints the file (tests/test_hub_health.py).
const fs = require('fs'), path = require('path'), vm = require('vm');
const el = () => ({addEventListener(){}, getAttribute(){ return 'false'; }});
const ctx = {console, Date, Math, JSON, Object, Array, String, Number, setTimeout, setInterval: () => 0,
  document: {getElementById: el, addEventListener(){}, visibilityState: 'visible'},
  window: {addEventListener(){}}, performance: {now: () => 0}, navigator: {},
  escapeHtml: s => String(s), toLocalISODate: d => d.toISOString().slice(0, 10), today: '2026-12-17', API_BASE: ''};
ctx.window = Object.assign(ctx.window, ctx);
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'hub-health.js'), 'utf8'), ctx);
const data = {build: 'abc1234', liveSince: Date.UTC(2026, 11, 17, 4), lastSaveAt: Date.UTC(2026, 11, 17, 22),
  today: '2026-12-17', now: Date.UTC(2026, 11, 18, 4),
  days: {'2026-12-16': {saves: 10, visits: 4, app: 2, ready: [900, 2100], views: {home: 6, positions: 2}, roles: {lead: 3, none: 1},
                        refused: {'400': 1}, retried: 2, opens: {home: [120, 1400]}, fbDown: {state: 2e6}, webOut: {'state~sync': 3e6}, webCalls: {'state~sync': 900}},
         '2026-12-17': {saves: 5, visits: 2, ready: [700], views: {home: 3}, roles: {member: 2}}},
  stuck: [{ts: Date.UTC(2026, 11, 17, 15), kind: 'taps', n: 3, view: 'manage', device: 'iPad', role: 'director', build: 'abc1234'}]};
process.stdout.write(ctx.hhReportText(data, Date.UTC(2026, 11, 18, 4, 30)));
