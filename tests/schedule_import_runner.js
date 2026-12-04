// Runs the Schedule Builder's spreadsheet reader (static/js/schedule-import.js)
// with Set Ups' shift times (shift-time.js) for tests/test_schedule_import.py:
// reads {sheets: [{rows | text, weekDays}], cells: [...], ranges: [[a, b]]} on stdin.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const js = f => fs.readFileSync(path.join(__dirname, '..', 'static', 'js', f), 'utf8');
const ctx = {console, module: {}};
vm.createContext(ctx);
vm.runInContext(js('shift-time.js'), ctx);
vm.runInContext(js('schedule-import.js'), ctx);
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify({
  sheets: (input.sheets || []).map(s => ctx.sdiRead(s.text !== undefined ? ctx.sdiRowsFromText(s.text) : s.rows, {weekDays: s.weekDays})),
  cells: (input.cells || []).map(c => ctx.sdiCell(c)),
  ranges: (input.ranges || []).map(([a, b]) => ctx.sdiRange(a, b)),
  days: (input.days || []).map(([t, wd]) => ctx.sdiDay(t, wd)),
}));
