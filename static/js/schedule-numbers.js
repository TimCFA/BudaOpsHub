// ===== THE NUMBERS A WEEK IS BUILT FROM (Tim, Dec 4 2026: "Build the numbers first") =====
// Phase 3 of the scheduler, part 1 of 2 (the automatic draft is the part
// after): the sales a week is forecast to make, how they fall through each
// day, the people that calls for every 15 minutes and the productivity the
// schedule comes to, beside the schedule itself. The server works all of it
// out (schedule_numbers.py) and sends it with the week (`sdData.numbers`);
// this draws it and sends what someone does. Prefix `sn`; it rides on the
// builder's page, sheets and look (schedule-builder.js).
//
//   The numbers (/schedule/build#numbers): sales by day, each with last
//   year's and its curve; people needed every 15 minutes; how the last four
//   weeks went; what the page reads and what is missing.
//   On the builder: the week's forecast and productivity in the tiles, each
//   day's under its name, and a day opens on people on against people needed.
//
// Where the figures come from:
//   A day's sales are the Forecast page's own (forecast.js fcNumbersPlan),
//   never a second forecast: a builder's page that holds them sends them to
//   the server for the days still to come (snSync), so the check runs there
//   and everyone who builds sees the same week. A figure typed over one is
//   for this week only.
//   A day's shape is the store's 15-minute sales export (the files Manage →
//   Uploads already takes for Know the Numbers, analytics-reports.js): its
//   quarter hours, catering left out, are kept for the schedule as each file
//   is filed there (snKeepQuarter), or added here.
//
// English only: the builder is the leadership team's.

let snInfo = null, snInfoErr = '', snInfoBusy = false;      // /api/schedule/numbers: the files on file, the weeks before, who is off
let snSide = 'foh';         // the side "people needed" shows
let snDay = '';             // and its day
let snSyncKey = '';         // the figures last sent, so the same ones aren't sent twice
let snNote = '';            // what the last files said
let snRm = '';              // the day of 15-minute sales about to be taken off (a second tap does it)
let snAllFiles = false;

const SN_FILES_AT_ONCE = 14;                 // schedule_numbers.py MAX_FILES
const SN_DAY_MOST = 500000;                  // schedule_numbers.py MAX_SALES
const snN = () => (sdData && sdData.numbers) || null;
const snMoney = n => n == null || isNaN(n) ? '–' : '$' + Math.round(n).toLocaleString('en-US');
const snCents = n => n == null || isNaN(n) ? '–' : '$' + Number(n).toFixed(2);
const snH = n => sdNum(Math.round(n * 10) / 10);
const snTone = t => t === 'bad' ? ' is-bad' : t === 'warn' ? ' is-warn' : '';
function snVsLastYear(sales, last){
  if(!(sales > 0) || !(last > 0)) return '';
  const pct = Math.round((sales / last - 1) * 1000) / 10;
  return pct === 0 ? 'the same as last year’s same week' : `${sdNum(Math.abs(pct))}% ${pct > 0 ? 'over' : 'under'} last year’s same week`;
}

// ----- sales by day, from the Forecast page -----
// The days still to come whose figure on the server isn't the Forecast
// page's any more (a dollar or more apart). A day that has passed keeps what
// it was built on. Nothing is sent from a device that holds no sales.
function snToSend(){
  const n = snN();
  if(!n || typeof fcNumbersPlan !== 'function' || typeof salesHistory === 'undefined' || !salesHistory || !Object.keys(salesHistory).length) return null;
  const days = sdData.days.map(d => d.iso).filter(iso => iso >= sdToday());
  if(!days.length) return null;
  let plan, last;
  try{ plan = fcNumbersPlan(days); last = typeof fcLastYearMap === 'function' ? fcLastYearMap() : {}; }
  catch(e){ return null; }
  const send = {};
  plan.forEach(p => {
    const have = n.days[p.date] || {}, fc = Math.round(p.sales), rec = {};
    if(!(fc > 0)) return;
    const ly = last[fcAddDays(p.date, -FC_YEAR_DAYS)];
    if(have.forecast == null || Math.abs(have.forecast - fc) >= 1) rec.forecast = fc;
    if(ly > 0 && (have.lastYear == null || Math.abs(have.lastYear - ly) >= 1)) rec.lastYear = Math.round(ly * 100) / 100;
    if(Object.keys(rec).length) send[p.date] = rec;
  });
  return Object.keys(send).length ? send : null;
}
async function snSync(){
  const send = snToSend();
  if(!send) return;
  const week = sdData.week, key = week + '|' + JSON.stringify(send);
  if(key === snSyncKey) return;
  snSyncKey = key;
  try{
    const res = await sdApi('numbers', {week, days: send});
    if(!sdData || sdData.week !== week || sdWeek !== week) return;        // they moved on to another week
    sdTake(res);
    if(sdOnPage() && !sdTyping()) sdRender();
  }catch(e){ /* the week keeps the figures it had; the next load asks again */ }
}
async function snLoadInfo(){
  if(!sdWeek || snInfoBusy) return;
  const week = sdWeek;
  snInfoBusy = true;
  try{
    const res = await sdApi(`numbers?week=${week}`);
    if(week === sdWeek){ snInfo = res; snInfoErr = ''; }
  }catch(err){ snInfoErr = err.message || 'Couldn’t load the numbers.'; }
  snInfoBusy = false;
  if(sdScreen === 'numbers' && sdOnPage() && !sdTyping()) sdRender();
}
// After the builder has loaded a week.
function snAfterLoad(){
  snSync();
  if(sdScreen === 'numbers' && (!snInfo || snInfo.week !== sdWeek)) snLoadInfo();
}

// ----- the 15-minute sales export -----
// → {total, catering, first, slots}: a day's sales each quarter hour from
// `first` (minutes), catering left out (an order for hundreds lands in one
// quarter hour and isn't how the floor is busy). The file names no date.
function snReadQuarter(text){
  const rows = typeof duParseTsv === 'function' ? duParseTsv(text) : String(text).split(/\r?\n/).map(l => l.split('\t'));
  const num = v => { const x = parseFloat(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return isNaN(x) ? null : x; };
  const head = rows.find(r => r.some(c => String(c || '').trim() === 'Catering'));
  const cat = head ? head.findIndex(c => String(c || '').trim() === 'Catering') : -1;
  const totalRow = rows.find(r => String(r[0] || '').trim() === 'Total' && String(r[1] || '').trim() === 'Total');
  const at = {};
  rows.forEach(r => {
    const m = String(r[1] || '').trim().match(/^(\d{1,2}):(\d{2}) ([AP])M$/i), v = num(r[2]);
    if(!m || v === null) return;
    const t = (+m[1] % 12 + (/p/i.test(m[3]) ? 12 : 0)) * 60 + +m[2];
    if(t % 15) return;
    at[t] = Math.max(0, Math.round((v - (cat >= 0 ? num(r[cat]) || 0 : 0)) * 100) / 100);
  });
  const times = Object.keys(at).map(Number).sort((a, b) => a - b);
  if(times.length < 4) throw new Error('No 15-minute rows in this file.');
  const first = times[0], slots = [];
  for(let t = first; t <= times[times.length - 1]; t += 15) slots.push(at[t] || 0);
  const sum = slots.reduce((a, b) => a + b, 0), catering = totalRow && cat >= 0 ? num(totalRow[cat]) || 0 : 0;
  return {first, slots, catering, total: totalRow && num(totalRow[2]) !== null ? num(totalRow[2]) : Math.round((sum + catering) * 100) / 100};
}
// From Manage → Uploads (analytics-reports.js anFileQuarter), once the file's
// day is known: the same file feeds the schedule. Quiet when it can't.
async function snKeepQuarter(iso, text, fileName){
  if(!sdShown()) return false;
  try{
    const rec = snReadQuarter(text);
    const res = await sdApi('sales15', {days: [Object.assign(rec, {date: iso, file: fileName || ''})]});
    if(snInfo) snInfo.files = res.files;
    return true;
  }catch(e){ return false; }
}
async function snKeepDays(days){
  sdBusy = 'sn';
  sdRender();
  try{
    const res = await sdApi('sales15', {days});
    if(snInfo) snInfo.files = res.files;
    sdCloseSheet();
    if(typeof showToast === 'function') showToast(`Kept ${sdPlural(days.length, 'day')} of 15-minute sales`);
    sdBusy = '';
    sdLoad(true);                 // each day's shape follows
    return;
  }catch(err){
    if(sdSheet) sdSheet.error = err.message; else snNote = err.message;
  }
  sdBusy = '';
  sdRender();
}
// Files picked on the numbers screen: each is dated by its total, the way
// Uploads dates it (anDateQuarter); one that matches no day asks which day.
async function snTakeFiles(list){
  const files = Array.from(list || []), ready = [], ask = [], bad = [];
  for(const file of files.slice(0, SN_FILES_AT_ONCE)){
    try{
      const text = typeof pbDecodeText === 'function' ? pbDecodeText(await file.arrayBuffer()) : await file.text();
      const rec = Object.assign(snReadQuarter(text), {file: file.name || ''});
      let iso = null;
      try{ iso = typeof anDateQuarter === 'function' ? anDateQuarter(rec.total) : null; }catch(e){ iso = null; }
      if(iso) ready.push(Object.assign(rec, {date: iso})); else ask.push(rec);
    }catch(e){ bad.push(file.name || 'a file'); }
  }
  snNote = [bad.length ? `${bad.join(', ')}: not a 15-minute sales file the hub can read.` : '',
    files.length > SN_FILES_AT_ONCE ? `Only the first ${SN_FILES_AT_ONCE} files were read; add the rest next.` : ''].filter(Boolean).join(' ');
  if(ask.length){
    sdSheet = {type: 'snDays', ready, ask, error: ''};
    sdRender();
    return;
  }
  if(ready.length) await snKeepDays(ready);
  else sdRender();
}

// ----- the plots: a column every 15 minutes -----
function snAxis(sl){
  const n = sl.foh.on.length, end = sl.from + n * 15, first = Math.ceil(sl.from / 120) * 120;
  const out = first > sl.from ? [`<span style="flex:${(first - sl.from) / 15}"></span>`] : [];
  for(let t = first; t < end; t += 120){
    const h = t / 60 % 24;
    out.push(`<span style="flex:${Math.min(120, end - t) / 15}">${(h % 12 || 12) + (t === first ? (h < 12 ? 'a' : 'p') : h === 12 ? 'p' : '')}</span>`);
  }
  return `<div class="sn-axis" aria-hidden="true">${out.join('')}</div>`;
}
function snSalesPlot(sl, small){
  const top = Math.max(1, ...sl.sales);
  return `<div class="sn-plot${small ? ' is-small' : ''}" role="img" aria-label="Sales forecast each 15 minutes">${sl.sales.map(v => `<span><i class="is-sales" style="height:${(v / top * 100).toFixed(1)}%"></i></span>`).join('')}</div>`;
}
const snNoShape = iso => `No 15-minute sales for a ${sdWeekday(iso)} on file yet, so the hub knows the day’s total but not when it comes.`;

// ----- on the builder -----
function snTilesHtml(){
  const n = snN();
  if(!n || !n.week.days) return '';
  const t = sdData.totals, w = n.week, all = sdData.days.length;
  const vs = snVsLastYear(w.sales, w.lastYear);
  return `<div class="sd-tiles">
    <div class="sd-tile is-navy"><span class="sd-small">Hours scheduled</span><b>${sdHrs(t.minutes)}</b><span>Front ${sdHrs(t.foh)} · Kitchen ${sdHrs(t.boh)}${t.other ? ` · Other ${sdHrs(t.other)}` : ''}</span></div>
    <div class="sd-tile"><span class="sd-small">Sales forecast</span><b>${snMoney(w.sales)}</b><span>${w.days < all ? `${w.days} of ${all} days have a forecast` : vs || 'for the week'}</span></div>
    <div class="sd-tile"><span class="sd-small">Productivity</span><b class="sn-fig${snTone(w.tone)}">${snCents(w.prod)}</b><span>${w.prod == null ? 'no shifts on a forecast day yet' : `a labour hour · goal $${sdNum(n.goal)}, floor $${sdNum(n.floor)}`}</span></div>
    <div class="sd-tile"><span class="sd-small">People</span><b>${t.people}</b><span>${sdPlural(t.shifts, 'shift')}${t.training ? ` · ${t.training} in training` : ''}</span></div>
  </div>`;
}
// Under a day's name on the week: its sales and what the day comes to (the whole store's, whichever side is open).
function snGridHead(iso){
  const n = snN(), d = n && n.days[iso];
  if(!d || d.sales == null) return '';
  return `<span class="sn-gh-sales">${snMoney(d.sales)}</span>${d.prod == null ? '' : `<span class="sn-prod${snTone(d.tone)}" title="Sales for each labour hour, the whole store">${snCents(d.prod)}</span>`}`;
}
// A day on Front or Kitchen that has a forecast: '' leaves the builder its own "people on, by hour".
// On All it is Front and Kitchen together: a quarter hour is red or amber when either side is.
function snDaySide(sl){
  if(sdSide !== 'all') return sl[sdSide] ? Object.assign({label: SD_SIDE_LABEL[sdSide]}, sl[sdSide], {tone: sl[sdSide].on.map((v, i) => v < sl[sdSide].fewest[i] ? 'low' : v < sl[sdSide].need[i] ? 'short' : '')}) : null;
  const f = sl.foh, b = sl.boh;
  if(!f || !b) return null;
  const add = k => f[k].map((v, i) => v + b[k][i]), tone = (x, i) => x.on[i] < x.fewest[i] ? 2 : x.on[i] < x.need[i] ? 1 : 0;
  return {label: 'Front and Kitchen', on: add('on'), need: add('need'), fewest: add('fewest'), tone: f.on.map((v, i) => ['', 'short', 'low'][Math.max(tone(f, i), tone(b, i))])};
}
function snDayTop(iso, hours){
  const n = snN(), d = n && n.days[iso], sl = n && n.slots[iso];
  const s = d && d.sales != null && sl ? snDaySide(sl) : null;
  if(!s) return '';
  const top = Math.max(1, ...s.on, ...s.need);
  const low = s.tone.includes('low'), short = s.tone.includes('short');
  const cols = s.on.map((v, i) => `<span><i class="${s.tone[i] ? 'is-' + s.tone[i] : ''}" style="height:${(v / top * 100).toFixed(1)}%"></i>${s.need[i] ? `<u style="bottom:${(s.need[i] / top * 100).toFixed(1)}%"></u>` : ''}</span>`).join('');
  return `<p class="sd-day-sum"><b>${sdEsc(sdLong(iso))}</b> · ${sdSide === 'all' ? '' : s.label + ' '}${hours} · forecast ${snMoney(d.sales)}${d.prod == null ? '' : ` · ${snCents(d.prod)} a labour hour for the day`}</p>
    <div class="sn-need">
      <div class="sn-need-h"><b>People on against people needed</b><span>every 15 minutes</span></div>
      <div class="sn-plot is-on is-tall" role="img" aria-label="${sdEsc(`${s.label}: people on and people needed each 15 minutes${low ? ', under the fewest the rules allow at times' : short ? ', short of what sales call for at times' : ', never short'}`)}">${cols}</div>
      ${snAxis(sl)}
      <div class="sn-key"><span><i class="is-on"></i>On the schedule</span><span><i class="is-line"></i>Needed</span>${low ? '<span><i class="is-low"></i>Under the fewest the rules allow</span>' : ''}${short ? '<span><i class="is-short"></i>Short of what sales call for</span>' : ''}</div>
      ${sl.sales ? `<div class="sn-need-h"><b>Sales forecast</b><span>busiest quarter hour ${snMoney(Math.max(...sl.sales))}</span></div>${snSalesPlot(sl, true)}${snAxis(sl)}`
        : `<p class="sn-quiet">${sdEsc(snNoShape(iso))} Needed is the fewest the rules allow.</p>`}
    </div>
    ${d.parts ? `<div class="sn-need sn-need-parts"><div class="sn-need-h"><b>Productivity by daypart</b><span>Front and Kitchen together, the hours on the schedule</span></div></div>
    <div class="sn-parts4">${d.parts.map(p => `<div class="sd-tile is-inset"><span class="sd-small">${sdEsc(p.name)}</span><b>${snCents(p.prod)}</b><span>${snMoney(p.sales)}${p.minutes ? ` over ${sdHrs(p.minutes)} h` : ' · nobody on'}</span></div>`).join('')}</div>` : ''}`;
}

// ----- the numbers screen -----
function snSrc(ok, title, text, extra){
  return `<div class="sn-src${ok ? '' : ' is-warn'}">${sdSvg(ok ? 'check' : 'alert', 18)}<span><b>${title}</b><span>${text}</span>${extra || ''}</span></div>`;
}
function snPastHtml(){
  const n = snN(), past = (snInfo && snInfo.past) || [];
  const hist = typeof salesHistory !== 'undefined' && salesHistory ? salesHistory : {}, log = typeof forecastLog !== 'undefined' && forecastLog ? forecastLog : {};
  const rows = past.map(w => {
    let fc = 0, fcDays = 0, act = 0, actDays = 0, fcBoth = 0, actBoth = 0, hrs = 0, hrsSales = 0;
    w.days.forEach(iso => {
      const f = w.sales[iso] != null ? w.sales[iso] : (log[iso] && log[iso].sales > 0 ? log[iso].sales : null), h = hist[iso];
      if(f != null){ fc += f; fcDays++; }
      if(h && h.sales > 0){
        act += h.sales; actDays++;
        if(f != null){ fcBoth += f; actBoth += h.sales; }
        if(h.laborHours > 0){ hrs += h.laborHours; hrsSales += h.sales; }
      }
    });
    const off = fcBoth > 0 ? (actBoth / fcBoth - 1) * 100 : null;
    const planned = w.paid && fcDays ? fc / (w.paid / 60 + n.senior * fcDays / w.days.length) : null;
    return {week: w.week, fc: fcDays ? fc : null, act: actDays ? act : null, off, planned, actual: hrs > 0 ? hrsSales / hrs : null, fcBoth, actBoth};
  });
  if(!rows.some(r => r.fc != null || r.act != null)) return '';
  const pill = v => v == null ? '–' : `<span class="sd-pill is-${v < n.floor ? 'bad' : v < n.goal ? 'warn' : 'good'}">${snCents(v)}</span>`;
  const both = rows.reduce((a, r) => [a[0] + r.fcBoth, a[1] + r.actBoth], [0, 0]);
  const run = both[0] > 0 ? (both[1] / both[0] - 1) * 100 : null;
  return `<section class="sd-card"><h2 class="sd-eyebrow">How the last four weeks went<span class="sd-count">Forecast against what happened</span></h2>
    <table class="sn-table"><thead><tr><th>Week</th><th class="is-wide">Forecast</th><th>Actual sales</th><th>Off by</th><th class="is-wide">Productivity planned</th><th>Productivity actual</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td>${sdEsc(sdWeekRange(r.week))}</td><td class="is-wide">${snMoney(r.fc)}</td><td>${snMoney(r.act)}</td><td>${r.off == null ? '–' : `${r.off >= 0 ? '+' : '−'}${Math.abs(r.off).toFixed(1)}%`}</td><td class="is-wide">${snCents(r.planned)}</td><td>${pill(r.actual)}</td></tr>`).join('')}
    </tbody></table>
    <p class="sn-foot">${run == null ? '' : `Sales ran ${Math.abs(run).toFixed(1)}% ${run >= 0 ? 'over' : 'under'} forecast across the days that have both. `}Actual productivity is sales over the labour hours uploaded for those days; planned is the forecast over the published hours and the senior leaders’ hours.</p>
  </section>`;
}
function snFilesHtml(){
  const files = (snInfo && snInfo.files) || [];
  if(!files.length) return '';
  const shown = snAllFiles ? files : files.slice(0, 6);
  return `<section class="sd-card"><h2 class="sd-eyebrow">15-minute sales on file<span class="sd-count">${sdPlural(files.length, 'day')}</span></h2>
    ${shown.map(f => `<div class="sn-file"><span><b>${sdEsc(sdDate(f.date).toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}))} · ${snMoney(f.total)}</b>
      <span>${f.catering > 0 ? `catering ${snMoney(f.catering)} left out` : 'no catering'}${f.by ? ` · ${sdEsc(f.by)}` : ''}</span></span>
      <button type="button" class="sd-link${snRm === f.date ? ' is-bad' : ''}" data-sn-rm="${f.date}">${snRm === f.date ? 'Tap again' : 'Take off'}</button></div>`).join('')}
    ${files.length > shown.length ? `<button type="button" class="sd-more" data-sn-all-files>Show all ${files.length}</button>` : ''}
    <p class="sd-pad sd-quiet">A day is spread on the last four of its weekday on file. Days older than twelve weeks fall away as new ones come in.</p></section>`;
}
function snRailHtml(){
  const n = snN(), d = sdData, w = n.week, all = d.days.length;
  const files = (snInfo && snInfo.files) || [], team = snInfo && snInfo.team;
  const noShape = d.days.filter(x => !(n.days[x.iso].shape || []).length);
  const typed = d.days.filter(x => n.days[x.iso].hand != null).length;
  let banner;
  if(!w.days) banner = '<div class="sd-banner is-navy"><span class="sd-banner-k">This week’s numbers</span><span class="sd-banner-big">No sales forecast yet</span><span class="sd-banner-sub">The schedule is still checked against every other rule.</span></div>';
  else if(w.days < all || noShape.length) banner = `<div class="sd-banner is-navy"><span class="sd-banner-k">This week’s numbers</span><span class="sd-banner-big">${w.days < all ? `${w.days} of ${all} days have a forecast` : noShape.length === all ? 'Sales by day only' : `${sdPlural(noShape.length, 'day')} without a shape`}</span><span class="sd-banner-sub">${w.days < all ? 'A day without one has no productivity and no people for the sales.' : 'Add the 15-minute sales and the hub knows when each day’s sales come.'}</span></div>`;
  else banner = '<div class="sd-banner is-ok"><span class="sd-banner-k">This week’s numbers</span><span class="sd-banner-big">All six days are in</span><span class="sd-banner-sub">Each day’s sales and how they fall through the day.</span></div>';
  const fileSpan = files.length ? `${sdShort(files[files.length - 1].date)} to ${sdShort(files[0].date)}` : '';
  const add = `<label class="sn-add">${sdBusy === 'sn' ? 'Reading…' : 'Add 15-minute sales files'}<input type="file" accept=".csv,.tsv,.txt" multiple data-sn-files hidden></label>`;
  return `${banner}
    <section class="sd-card"><h2 class="sd-eyebrow">What it reads</h2>
      ${snSrc(w.days === all, 'Sales by day', w.days ? `The Forecast page’s figures${n.at ? `, sent ${sdEsc(sdWhen(n.at))}${n.by ? ` by ${sdEsc(n.by)}` : ''}` : ''}.${typed ? ` ${typed} typed in for this week.` : ''}` : 'Nothing yet. The figures come across when someone who sees the Forecast page opens this week, or type one for each day.', '<button type="button" class="sd-link" data-sn-forecast>Open Forecast</button>')}
      ${snSrc(files.length && !noShape.length, '15-minute sales', files.length ? `${sdPlural(files.length, 'day')} on file, ${sdEsc(fileSpan)}.${noShape.length ? ` None for a ${sdEsc(noShape.map(x => sdWeekday(x.iso)).join(', '))} yet.` : ''}` : 'None on file yet. The files dropped in Manage → Uploads each week are kept here from now on.', `${add}${snNote ? `<span class="sn-bad" role="alert">${sdEsc(snNote)}</span>` : ''}`)}
      ${team ? snSrc(true, 'Time off and availability', `${team.offDays ? `${sdPlural(team.offDays, 'approved day')} off for ${sdPlural(team.off, 'person', 'people')} this week` : 'No approved time off this week'}; ${team.avail ? `${sdPlural(team.avail, 'person has', 'people have')} availability on file` : 'no availability on file yet'}. The rules flag a shift on either.`, typeof sqRequestsScreen === 'function' ? '<button type="button" class="sd-link" data-sd-requests>Open Requests</button>' : '') : ''}
      ${snSrc(n.rules.prod && n.rules.need, 'The rules', `Productivity is switched ${n.rules.prod ? 'on' : 'off'}; People for the sales is switched ${n.rules.need ? 'on' : 'off'}.`, '<button type="button" class="sd-link" data-sd-rules>See or change the rules</button>')}
    </section>
    <section class="sd-card"><h2 class="sd-eyebrow">The goal</h2>
      <div class="sn-vals"><button type="button" class="sd-val" data-sd-rules><small>Goal</small>$${sdNum(n.goal)} a labour hour</button><button type="button" class="sd-val" data-sd-rules><small>Floor</small>$${sdNum(n.floor)}</button><button type="button" class="sd-val" data-sd-rules><small>Senior leaders</small>${sdNum(n.senior)} h a week</button></div>
      <p class="sd-pad sd-quiet">Productivity is forecast sales over every paid hour on the schedule plus the hours set aside for senior leaders, a sixth of them a day. These three are on the rules list.</p>
    </section>
    ${snFilesHtml()}`;
}
function snScreen(){
  const d = sdData, n = snN();
  const head = `<div class="sd-top"><div class="sd-top-l"><button type="button" class="sd-crumb" data-sd-back>${sdSvg('back', 16)} Schedule Builder</button>
      <h1 class="sd-h1">The numbers</h1><p class="sd-sub">What the week of ${sdEsc(sdWeekRange(sdWeek))} is built from: the sales forecast, how the sales fall through each day, and the hours they pay for.</p></div>
    <div class="sd-top-r">${sdWeekStepHtml()}${d ? `<button type="button" class="sd-btn is-quiet" data-sd-rules>${sdSvg('rules', 16)} Rules</button>` : ''}</div></div>`;
  if(sdDenied) return `${head}<section class="sd-card"><p class="sd-empty">The Schedule Builder is for directors and the Admin Team.</p></section>`;
  if(!d || !n) return `${head}<section class="sd-card"><p class="sd-empty">${sdError ? sdEsc(sdError) : d ? 'The numbers aren’t in yet. Try again in a moment.' : 'Loading the numbers…'}</p>${sdError || d ? '<p class="sd-pad sd-center"><button type="button" class="sd-btn is-quiet" data-sd-reload>Try again</button></p>' : ''}</section>`;
  const w = n.week, t = d.totals, all = d.days.length, today = sdToday();
  if(!snDay || !d.days.some(x => x.iso === snDay)) snDay = (d.days.find(x => x.iso >= today) || d.days[0]).iso;
  const vs = snVsLastYear(w.sales, w.lastYear);
  const tiles = `<div class="sd-tiles">
    <div class="sd-tile is-navy"><span class="sd-small">Sales forecast</span><b>${snMoney(w.sales)}</b><span>${!w.days ? 'no forecast yet' : w.days < all ? `${w.days} of ${all} days` : vs || 'for the week'}</span></div>
    <div class="sd-tile"><span class="sd-small">Hours at the goal</span><b>${w.hoursGoal == null ? '–' : snH(Math.max(0, w.hoursGoal))}</b><span>paid hours at $${sdNum(n.goal)} a labour hour</span></div>
    <div class="sd-tile"><span class="sd-small">Hours at the floor</span><b>${w.hoursFloor == null ? '–' : snH(Math.max(0, w.hoursFloor))}</b><span>the most $${sdNum(n.floor)} allows</span></div>
    <div class="sd-tile"><span class="sd-small">On the schedule</span><b>${snH(w.paid / 60)}</b><span>${!t.shifts ? 'no shifts yet' : w.prod == null ? 'paid hours' : `paid hours · <b class="sn-inline${snTone(w.tone)}">${snCents(w.prod)}</b> a labour hour`}</span></div>
  </div>`;
  const days = `<section class="sd-card"><h2 class="sd-eyebrow">Sales by day<span class="sd-count">From the Forecast page</span></h2>
    <div class="sn-days">${d.days.map(x => {
      const day = n.days[x.iso], sl = n.slots[x.iso], past = x.iso < today;
      const curve = sl && sl.sales ? sl.sales.map((v, i) => [sl.from + i * 15, v]).filter(([tm]) => tm >= 360 && tm < sl.close) : null;
      const top = curve ? Math.max(1, ...curve.map(c => c[1])) : 1;
      return `<div class="sn-day"><b>${x.name}<small>${sdDate(x.iso).getDate()}</small></b>
        <button type="button" class="sn-money${day.hand != null ? ' is-changed' : ''}" data-sn-hand="${x.iso}"${past ? ' disabled' : ''} aria-label="${sdEsc(`${sdWeekday(x.iso)}: ${day.sales == null ? 'no forecast' : snMoney(day.sales)}${past ? '' : ', type a figure for this week'}`)}">${day.sales == null ? '<span class="sn-none">Type a figure</span>' : snMoney(day.sales)}${past ? '' : sdSvg('pencil', 14)}</button>
        <span class="sn-ly">${day.lastYear != null ? `Last year ${snMoney(day.lastYear)}` : 'No last year on file'}</span>
        ${curve ? `<div class="sn-curve" role="img" aria-label="Sales through ${sdEsc(sdWeekday(x.iso))}">${curve.map(([tm, v]) => `<i class="${(tm >= 630 && tm < 840) || tm >= 1020 ? 'is-b' : ''}" style="height:${Math.round(v / top * 100)}%"></i>`).join('')}</div>` : '<div class="sn-curve is-none">No shape yet</div>'}
        ${day.parts ? `<ul class="sn-parts">${day.parts.map(p => `<li>${sdEsc(p.name)}<b>${snMoney(p.sales)}</b></li>`).join('')}</ul>` : ''}
        ${day.hand != null ? `<span class="sd-pill is-quiet">Typed in${day.forecast != null ? ` · Forecast ${snMoney(day.forecast)}` : ''}</span>` : ''}</div>`;
    }).join('')}</div>
    <p class="sn-foot">A day’s total is the Forecast page’s. Its shape through the day is the average of the last four of its weekday in the 15-minute sales on file, catering left out. Tap a figure to type your own for this week only; a day that has passed keeps what it was built on.</p>
  </section>`;
  const sl = n.slots[snDay], s = sl[snSide], top = Math.max(1, ...s.need), day = n.days[snDay];
  const need = `<section class="sd-card"><div class="sd-card-h">${sdSeg([['foh', 'Front'], ['boh', 'Kitchen']], snSide, 'data-sn-side')}<span class="sd-small">People needed, every 15 minutes</span></div>
    <div class="sd-chips" role="tablist" aria-label="Day">${d.days.map(x => `<button type="button" role="tab" aria-selected="${x.iso === snDay}" class="sd-chip${x.iso === snDay ? ' is-on' : ''}" data-sn-day="${x.iso}">${x.name}<small>${sdDate(x.iso).getDate()}</small></button>`).join('')}</div>
    <div class="sn-need">
      <div class="sn-need-h"><b>${sdEsc(sdLong(snDay))} · ${SD_SIDE_LABEL[snSide]}</b><span>${snH(s.need.reduce((a, b) => a + b, 0) / 4)} hours on the floor${s.on.some(Boolean) ? ` · ${snH(s.on.reduce((a, b) => a + b, 0) / 4)} on the schedule` : ''}</span></div>
      <div class="sn-plot" role="img" aria-label="${sdEsc(`People needed on ${SD_SIDE_LABEL[snSide]} each 15 minutes`)}">${s.need.map((v, i) => `<span><i class="${v > s.fewest[i] ? 'is-up' : ''}" style="height:${(v / top * 100).toFixed(1)}%"></i></span>`).join('')}</div>
      ${snAxis(sl)}
      <div class="sn-key"><span><i></i>The fewest the rules allow</span><span><i class="is-on"></i>More, because sales call for it</span></div>
      ${sl.sales ? `<div class="sn-need-h"><b>Sales forecast</b><span>${snMoney(day.sales)} · busiest quarter hour ${snMoney(Math.max(...sl.sales))}</span></div>${snSalesPlot(sl, true)}${snAxis(sl)}`
        : `<p class="sn-quiet">${sdEsc(day.sales == null ? `No sales forecast for ${sdWeekday(snDay)} yet, so this is the fewest the rules allow.` : `${snNoShape(snDay)} This is the fewest the rules allow.`)}</p>`}
    </div>
    <p class="sn-foot">Needed is the fewest people the rules allow, or more where sales call for it${n.per ? `: one person on Front for every $${sdNum(n.per.foh)} of sales an hour, one in the Kitchen for every $${sdNum(n.per.boh)}` : ' (People for the sales is switched off)'}. Those numbers are on the rules list.</p>
  </section>`;
  return `${head}${sdError ? `<p class="sd-err" role="alert">${sdEsc(sdError)}</p>` : ''}${snInfoErr ? `<p class="sd-err" role="alert">${sdEsc(snInfoErr)}</p>` : ''}
    <div class="sd-cols"><div class="sd-main">${tiles}${days}${need}${snPastHtml()}</div>
      <aside class="sd-rail" aria-label="What the numbers read">${snRailHtml()}</aside></div>`;
}

// ----- the sheets (drawn in the builder's own sheet: sdSheetHtml hands `sn…` types here) -----
function snHandRead(){
  const s = sdSheet, text = String(s.text || '').trim();
  if(!text) return {ok: false, bad: false, text: ''};
  const v = Number(text.replace(/[$,\s]/g, ''));
  if(!isFinite(v) || v <= 0 || v > SN_DAY_MOST) return {ok: false, bad: true, text: 'A day’s sales in dollars, like 31,500.'};
  const fc = (snN().days[s.iso] || {}).forecast;
  const pct = fc > 0 ? Math.round((v / fc - 1) * 1000) / 10 : null;
  return {ok: true, value: Math.round(v * 100) / 100, text: `${snMoney(v)}${pct == null ? '' : pct === 0 ? ' · the Forecast page’s own figure' : ` · ${sdNum(Math.abs(pct))}% ${pct > 0 ? 'over' : 'under'} the Forecast page`}`};
}
function snSheetHtml(){
  const s = sdSheet, n = snN();
  if(s.type === 'snHand'){
    const day = n.days[s.iso], read = snHandRead();
    return `<span class="sd-small">Sales forecast · this week only</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">${sdEsc(sdLong(s.iso))}</h2>
      <p class="sd-sheet-sub">${day.forecast != null ? `The Forecast page says ${snMoney(day.forecast)}${day.lastYear != null ? `; last year was ${snMoney(day.lastYear)}` : ''}. ` : 'The Forecast page has no figure for this day yet. '}A figure typed here is what this week is checked against; the Forecast page keeps its own.</p>
      <label class="sd-field sd-field-wide"><span>Sales for the day</span><input class="sd-input" type="text" inputmode="decimal" autocomplete="off" data-sd-f="text" value="${sdEsc(s.text)}" placeholder="${day.forecast != null ? Math.round(day.forecast).toLocaleString('en-US') : '31,500'}"></label>
      <p class="sd-read${read.bad ? ' is-bad' : ''}" id="sdRead">${sdEsc(read.text)}</p>
      ${s.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(s.error)}</p>` : ''}
      <button type="button" class="sd-btn is-red is-wide" data-sn-save${read.ok && sdBusy !== 'sn' ? '' : ' disabled'}>${sdBusy === 'sn' ? 'Saving…' : 'Save'}</button>
      <div class="sd-sheet-links">${day.hand != null ? `<button type="button" class="sd-link" data-sn-hand-clear>${day.forecast != null ? `Back to the Forecast page’s ${snMoney(day.forecast)}` : 'Take the figure off'}</button>` : ''}<button type="button" class="sd-link" data-sd-close>Cancel</button></div>`;
  }
  if(s.type === 'snDays'){
    const picked = s.ask.filter((_f, i) => /^\d{4}-\d{2}-\d{2}$/.test(s['d' + i] || '')).length, count = s.ready.length + picked;
    return `<span class="sd-small">15-minute sales</span>
      <h2 class="sd-sheet-title" id="sdSheetTitle">Which day is ${s.ask.length === 1 ? 'this file' : 'each file'}?</h2>
      <p class="sd-sheet-sub">The export names no date, and ${s.ask.length === 1 ? 'this file’s total matches' : 'these totals match'} no day’s sales on file. ${s.ask.length === 1 ? 'Pick its day.' : 'Pick each one’s day; a file left empty is skipped.'}${s.ready.length ? ` ${sdPlural(s.ready.length, 'other file')} found ${s.ready.length === 1 ? 'its' : 'their'} day.` : ''}</p>
      ${s.ask.map((f, i) => `<label class="sd-field sd-field-wide"><span>${sdEsc(f.file || 'File ' + (i + 1))} · ${snMoney(f.total)}</span><input class="sd-input" type="date" data-sd-f="d${i}" max="${sdAddDays(sdToday(), -1)}" value="${sdEsc(s['d' + i] || '')}"></label>`).join('')}
      ${s.error ? `<p class="sd-note is-bad" role="alert">${sdEsc(s.error)}</p>` : ''}
      <button type="button" class="sd-btn is-red is-wide" data-sn-save${count && sdBusy !== 'sn' ? '' : ' disabled'}>${sdBusy === 'sn' ? 'Keeping…' : count ? `Keep ${sdPlural(count, 'day')}` : 'Pick a day'}</button>
      <button type="button" class="sd-btn is-ghost is-wide" data-sd-close>Cancel</button>`;
  }
  return '';
}
// Typing in one of these sheets: only the words under the box and the button change.
function snSheetInput(){
  const sheet = document.querySelector('#builderModal .sheet'), s = sdSheet;
  if(!sheet || !s) return;
  const btn = sheet.querySelector('[data-sn-save]');
  if(s.type === 'snHand'){
    const read = snHandRead(), line = sheet.querySelector('#sdRead');
    if(line){ line.textContent = read.text; line.classList.toggle('is-bad', !!read.bad); }
    if(btn) btn.disabled = !read.ok;
  }else if(s.type === 'snDays'){
    const count = s.ready.length + s.ask.filter((_f, i) => /^\d{4}-\d{2}-\d{2}$/.test(s['d' + i] || '')).length;
    if(btn){ btn.disabled = !count; btn.textContent = count ? `Keep ${sdPlural(count, 'day')}` : 'Pick a day'; }
  }
}
async function snSaveHand(iso, value){
  sdBusy = 'sn';
  sdDrawSheet();
  try{
    sdTake(await sdApi('numbers', {week: sdData.week, hand: {[iso]: value}}));
    sdCloseSheet();
    if(typeof showToast === 'function') showToast(value == null ? 'Back to the Forecast page’s figure' : 'Saved for this week');
  }catch(err){
    if(sdSheet) sdSheet.error = err.message;
  }
  sdBusy = '';
  sdRender();
}

// ----- what a tap does -----
document.addEventListener('click', e => {
  const inPage = e.target.closest('#builderRoot'), inSheet = e.target.closest('#builderModal');
  if((!inPage && !inSheet) || !sdData) return;
  const q = sel => e.target.closest(sel);
  let b;
  if(q('[data-sn-open]')){ sdGo('numbers'); snLoadInfo(); return; }
  if(q('[data-sn-forecast]')){ if(typeof launchShowTab === 'function') launchShowTab('forecast'); window.scrollTo(0, 0); return; }
  if((b = q('[data-sn-side]'))){ snSide = b.dataset.snSide; sdRender(); return; }
  if((b = q('[data-sn-day]'))){ snDay = b.dataset.snDay; sdRender(); return; }
  if((b = q('[data-sn-hand]')) && !b.disabled){
    const day = snN().days[b.dataset.snHand];
    sdSheet = {type: 'snHand', iso: b.dataset.snHand, text: day.hand != null ? String(day.hand) : '', error: ''};
    sdDrawSheet();
    const box = document.querySelector('#builderModal [data-sd-f="text"]');
    if(box) box.focus({preventScroll: true});
    return;
  }
  if(q('[data-sn-all-files]')){ snAllFiles = true; sdRender(); return; }
  if((b = q('[data-sn-rm]'))){
    const iso = b.dataset.snRm;
    if(snRm !== iso){ snRm = iso; sdRender(); return; }
    snRm = '';
    sdApi('sales15', {remove: iso}).then(res => { if(snInfo) snInfo.files = res.files; sdLoad(true); }).catch(err => { snNote = err.message; sdRender(); });
    return;
  }
  if(!sdSheet) return;
  if(q('[data-sn-hand-clear]')){ snSaveHand(sdSheet.iso, null); return; }
  if((b = q('[data-sn-save]')) && !b.disabled){
    if(sdSheet.type === 'snHand'){ const r = snHandRead(); if(r.ok) snSaveHand(sdSheet.iso, r.value); }
    else if(sdSheet.type === 'snDays'){
      const s = sdSheet;
      const picked = s.ask.map((f, i) => /^\d{4}-\d{2}-\d{2}$/.test(s['d' + i] || '') ? Object.assign({}, f, {date: s['d' + i]}) : null).filter(Boolean);
      if(s.ready.length + picked.length) snKeepDays(s.ready.concat(picked));
    }
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if(el.matches && el.matches('#builderRoot [data-sn-files]') && el.files && el.files.length){ snTakeFiles(el.files); el.value = ''; }
});
