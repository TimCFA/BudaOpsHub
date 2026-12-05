// Runs the builder's own page logic (static/js/schedule-builder.js) for
// tests/test_schedule_edits.py: the All tab's rows, what a dragged shift
// becomes, the words for a change, and a published week asking before it is
// edited. Reads {data, side} on stdin: data is what /api/schedule/week sends.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const store = {};
const el = () => ({classList: {add(){}, remove(){}, contains(){ return false; }}, addEventListener(){}, querySelector(){ return null; }});
const ctx = {
  console, setTimeout, clearTimeout, Date, Math, JSON, Map, Set,
  API_BASE: '',
  localStorage: {getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }},
  sessionStorage: {getItem: () => null, setItem(){}},
  document: {addEventListener(){}, getElementById(){ return null; }, querySelector(){ return null; }, documentElement: el(), body: el()},
  location: {hash: '', pathname: '/schedule/build', search: ''},
  history: {},
  navigator: {},
};
ctx.window = {matchMedia: () => ({matches: true, addEventListener(){}}), addEventListener(){}};
vm.createContext(ctx);
if(input.keptSide) store.cfaBudaBuilderSide = input.keptSide;
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'schedule-builder.js'), 'utf8'), ctx);
ctx.input = input;
const out = vm.runInContext(`(() => {
  const out = {startSide: sdSide, tabs: SD_TABS.map(t => t[0])};
  sdTake(input.data);
  const rows = side => { sdSide = side; return sdRowsFor().map(([label, list]) => [label, list.map(p => p.name)]); };
  out.rows = {all: rows('all'), foh: rows('foh'), boh: rows('boh'), other: rows('other')};
  sdSide = 'all';
  out.home = Object.fromEntries([...sdIdx.people.values()].map(p => [p.name, p.home]));
  out.tags = Object.fromEntries(sdData.shifts.map(s => [s.id, sdTag(s)]));
  out.dayAll = sdDayShifts(sdData.days[0].iso).map(s => s.id);
  out.newSide = Object.fromEntries((input.newSideFor || []).map(n => [n, sdNewSide(n)]));
  sdSide = 'foh';
  out.dayFront = sdDayShifts(sdData.days[0].iso).map(s => s.id);
  out.newSideFront = sdNewSide('');
  out.moves = (input.moves || []).map(([id, name, date]) => sdMovedShift(sdData.shifts.find(s => s.id === id), name, date));
  out.moveText = (input.moves || []).map(([id, name, date]) => { const s = sdData.shifts.find(x => x.id === id); return sdMoveText(s, sdMovedShift(s, name, date)); });
  out.lines = (sdData.changes || []).map(sdChangeLine);
  // a published week asks first
  out.published = sdPublished();
  out.locked = sdLocked();
  let ran = 0;
  sdDrawSheet = () => {};
  sdRender = () => {};
  sdEdit(() => { ran++; }, 'x1');
  out.ranBeforeYes = ran;
  out.asked = sdSheet ? {type: sdSheet.type, shift: sdSheet.shift} : null;
  out.dragOkLocked = sdDragOk();
  if(sdSheet){ sdStartEdit(); }
  out.ranAfterYes = ran;
  out.lockedAfterYes = sdLocked();
  out.dragOkEditing = sdDragOk();
  sdEdit(() => { ran++; });
  out.ranWhileEditing = ran;
  return out;
})()`, ctx);
process.stdout.write(JSON.stringify(out));
