// Runs Profiles → Team's Turnover over time (static/js/turnover-trend.js) in
// node for tests/test_turnover_trend.py: reads {data, today, range?, open?}
// on stdin, writes back {trend, html}. Names are made up.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const ctx = {
  console,
  document: {getElementById: () => null},
  escapeHtml: s => (s === null || s === undefined) ? '' : String(s).replace(/[&<>"']/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[ch])),
  hcTypeLabel: id => ({quit: 'Quit', 'let-go': 'Let go', 'no-show': 'No-call / no-show', moved: 'School or moved', transfer: 'Transfer', other: 'Other'})[id] || '',
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'turnover-trend.js'), 'utf8'), ctx);
vm.runInContext(`var today = ${JSON.stringify(input.today)}; var hcData = ${JSON.stringify(input.data)};
  ttRange = ${JSON.stringify(input.range || '12')}; ttOpenMonth = ${JSON.stringify(input.open || '')};`, ctx);
const out = vm.runInContext('({trend: ttTrend(hcData, today), html: ttHtml()})', ctx);
process.stdout.write(JSON.stringify(out));
