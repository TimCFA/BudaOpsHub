// Runs the numbers' own reading (static/js/schedule-numbers.js) for
// tests/test_schedule_numbers.py: the 15-minute sales export, and which of the
// Forecast page's figures a builder's page sends. Reads {files: [text],
// send: {data, plan, lastYear, history, today}} on stdin.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
const ctx = {console, document: {addEventListener(){}}};
vm.createContext(ctx);
// What the builder's script and the Forecast page give it on the real page.
vm.runInContext(`
  var sdData = null, sdWeek = '', sdScreen = 'week', sdSheet = null, sdBusy = '';
  var FC_YEAR_DAYS = 364, salesHistory = {};
  function sdToday(){ return sdData.today; }
  function sdNum(n){ return String(n); }
  function sdShown(){ return true; }
  function fcAddDays(iso, n){ const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
`, ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'static', 'js', 'schedule-numbers.js'), 'utf8'), ctx);
const out = {files: (input.files || []).map(text => { try{ return ctx.snReadQuarter(text); }catch(e){ return {error: e.message}; } })};
if(input.send){
  const s = input.send;
  ctx.plan = s.plan; ctx.lastYear = s.lastYear; ctx.data = s.data; ctx.history = s.history;
  vm.runInContext(`
    sdData = data; salesHistory = history;
    function fcNumbersPlan(dates){ return plan.filter(p => dates.includes(p.date)); }
    function fcLastYearMap(){ return lastYear; }
  `, ctx);
  out.send = vm.runInContext('snToSend()', ctx);
  vm.runInContext('salesHistory = {}', ctx);
  out.sendWithoutSales = vm.runInContext('snToSend()', ctx);
}
process.stdout.write(JSON.stringify(out));
