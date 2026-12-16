// ===== SYSTEMS (Scoreboards → Systems; Tim, Dec 9 2026) =====
// "For the sake of systems completion tracking, to track waste logging, the
// two deadlines will be 2pm and 10:30pm (on weekdays) and 11:30pm (on
// weekends)." Each open day, each side (Front and Kitchen) has two checks:
// waste logged by lunch (2:00 PM) and by close (10:30 PM, 11:30 PM on the
// late nights, Friday and Saturday). The server works them out from the
// waste log's own times (systems_api.py): on time, late (within two hours)
// or missed. Nobody types anything; "Nothing to log" on the Waste page marks
// a window where nothing was wasted.
//
// Two places, prefix `sy`:
//   - the board, Scoreboards → Systems, Team Leads and up (`syShown`): on
//     top, systems completion against its goal (90% to start; directors
//     change it there, Dec 15 2026) (Dec 14 2026, below);
//     then waste's share on time for a week, month or quarter, each window a row, the
//     days as a grid, the misses and late ones, and the deadlines (directors
//     change them there).
//   - one line on the Waste page for the side being logged (`syWasteLine`):
//     the next deadline, then "logged", never a pop-up. The kitchen's side
//     carries Spanish.

const SY_TZ = 'America/Chicago';
const SY_WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];       // Python's weekday(): Monday is 0
const SY_SIDES = [['foh', 'Front'], ['boh', 'Kitchen']];
const SY_WINDOWS = [['lunch', 'by lunch'], ['close', 'by close']];
const SY_FRESH_MS = 60 * 1000;
const SY_SOON_MIN = 60;          // the Waste page's line turns red this close to a deadline

let syPeriod = 'week';           // week | month | quarter
let syBack = 0;                  // periods back from this one
let syData = null, syAt = 0, syKey = '', syLoading = false, syError = '';
let syEditing = false;
let syGoalEditing = false;       // a director changing the completion goal
let syCmpMonth = null;           // a month tapped in Month by month (null: this one)
let syToday = null, syTodayAt = 0, syTodayLoading = false;

function syEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function syShown(){ return typeof siLeadOrUp === 'function' && siLeadOrUp(); }
function syIso(d){ return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function syDay(iso){ const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); }
function syTime(ms, ampm){
  const s = new Date(ms).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: SY_TZ});
  return ampm ? s : s.replace(/\s?[AP]M$/, '');
}
function syClock(hhmm){
  const [h, m] = String(hhmm || '').split(':').map(Number);
  if(isNaN(h)) return '';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
function syInitials(name){
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  if(!w.length) return '?';
  return (w.length === 1 ? w[0].slice(0, 2) : w[0][0] + w[w.length - 1][0]).toUpperCase();
}
function syPct(r){ return r == null ? '–' : Math.floor(r * 100 + 1e-9) + '%'; }
// A bold bar with its share inside (Progress: rings and bold bars, theme-cfa.css).
function syMeter(r, goal, label){
  const p = r == null ? 0 : Math.max(0, Math.min(100, Math.round(r * 100)));
  return `<span class="hub-meter is-${goal ? syToneTo(r, goal) : syTone(r)}${p < 30 ? ' is-low' : ''}" style="--p:${p}" role="img" aria-label="${syEsc((label ? label + ': ' : '') + syPct(r))}"><i style="width:${p}%"></i><b>${syEsc(syPct(r))}</b>${goal ? `<s style="left:${Math.round(goal * 100)}%"></s>` : ''}</span>`;
}
// Against the completion goal: green at it or over, amber within 15 points.
function syToneTo(r, goal){ return r == null ? 'none' : r >= goal - 1e-9 ? 'good' : r >= goal - 0.15 ? 'warn' : 'bad'; }
function syTone(r){ return r == null ? 'none' : r >= 0.9 ? 'good' : r >= 0.75 ? 'warn' : 'bad'; }

// The period's first and last day (store weeks are Monday to Sunday).
function syRange(){
  const now = new Date();
  if(syPeriod === 'week'){
    const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - 7 * syBack);
    return [mon, new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6)];
  }
  if(syPeriod === 'month'){
    const a = new Date(now.getFullYear(), now.getMonth() - syBack, 1);
    return [a, new Date(a.getFullYear(), a.getMonth() + 1, 0)];
  }
  const q = Math.floor(now.getMonth() / 3) - syBack;
  const a = new Date(now.getFullYear(), q * 3, 1);
  return [a, new Date(a.getFullYear(), a.getMonth() + 3, 0)];
}
function syRangeLabel(){
  const [a, b] = syRange();
  if(syPeriod === 'month') return a.toLocaleDateString('en-US', {month: 'long', year: 'numeric'});
  if(syPeriod === 'quarter') return `Q${Math.floor(a.getMonth() / 3) + 1} ${a.getFullYear()}`;
  const f = d => d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
  return syBack === 0 ? `This week · ${f(a)} – ${f(b)}` : `${f(a)} – ${f(b)}`;
}
function syPeriodWord(){ return syBack === 0 ? {week: 'this week', month: 'this month', quarter: 'this quarter'}[syPeriod] : syRangeLabel(); }

async function syLoad(force){
  const [a, b] = syRange();
  const key = `${syIso(a)}_${syIso(b)}`;
  if(syLoading || (!force && syKey === key && syData && Date.now() - syAt < SY_FRESH_MS)) return;
  syLoading = true; syError = '';
  try{
    const res = await fetch(`${API_BASE}/api/systems?from=${syIso(a)}&to=${syIso(b)}`, {credentials: 'same-origin'});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t load the systems board.');
    syData = body; syKey = key; syAt = Date.now();
  }catch(e){
    syError = e.message || 'Couldn’t load the systems board.';
    if(syKey !== key) syData = null;
  }finally{
    syLoading = false;
  }
  syRender();
}

// ----- the board ---------------------------------------------------------------

function syCell(c){
  if(!c) return '<td></td>';
  const t = c.who ? ` role="button" tabindex="0" data-sy-who="${syEsc((c.nothing ? 'Nothing to log, marked by ' : 'Logged by ') + c.who + ' at ' + syTime(c.at, true))}"` : '';
  if(c.status === 'ok') return `<td><span class="sy-d is-ok"${t}>${c.nothing ? 'None ' : ''}${syEsc(syTime(c.at))}</span></td>`;
  if(c.status === 'late') return `<td><span class="sy-d is-late"${t}>${syEsc(syTime(c.at))}</span></td>`;
  if(c.status === 'miss') return '<td><span class="sy-d is-miss">Missed</span></td>';
  if(c.status === 'overdue') return `<td><span class="sy-d is-now">Due ${syEsc(syTime(c.due))}</span></td>`;
  return `<td><span class="sy-d is-wait">by ${syEsc(syTime(c.due))}</span></td>`;
}

function syMissesHtml(days){
  const rows = [];
  days.slice().reverse().forEach(d => {
    d.checks.filter(c => c.status === 'miss' || c.status === 'late').forEach(c => {
      const side = c.side === 'boh' ? 'Kitchen' : 'Front';
      const win = c.window === 'lunch' ? `by ${syTime(c.due, true)}` : 'by close';
      const when = syDay(d.date).toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
      const late = c.status === 'late' ? Math.round((c.at - c.due) / 60000) : 0;
      const det = c.status === 'miss'
        ? `Nothing logged by ${syTime(c.due, true)}, or in the two hours after`
        : `${c.nothing ? 'Nothing to log marked' : 'First logged'} ${syTime(c.at, true)}${c.who ? ` by ${c.who}` : ''}, ${late} min late`;
      rows.push(`<div class="tr-row sy-miss is-${c.status}">
        <span class="sy-ini">${c.status === 'miss' ? '!' : syEsc(syInitials(c.who))}</span>
        <span class="tr-grow"><b>${syEsc(side)} ${syEsc(win)} · ${syEsc(when)}</b><span class="sy-sub">${syEsc(det)}</span></span></div>`);
    });
  });
  if(!rows.length) return '';
  const shown = rows.slice(0, 12).join('');
  const more = rows.length > 12 ? `<details class="sy-more"><summary>${rows.length - 12} more</summary>${rows.slice(12).join('')}</details>` : '';
  return `<section class="tr-card"><h3 class="tr-eyebrow">Missed and late <span class="tr-count">${syEsc(syPeriodWord())}</span></h3>${shown}${more}</section>`;
}

function syDaysLine(cfg){
  const late = (cfg.lateDays || []).map(d => SY_WD[d]);
  const closed = (cfg.closedDays || []).map(d => SY_WD[d]);
  return `By lunch ${syClock(cfg.lunch)} · by close ${syClock(cfg.close)}${late.length ? `, ${syClock(cfg.closeLate)} on ${late.join(' and ')}` : ''}${closed.length ? ` · closed ${closed.join(' and ')}` : ''}`;
}

function syChips(name, on){
  return `<div class="sy-chips" role="group">${SY_WD.map((d, i) =>
    `<button type="button" class="sy-chip${on.includes(i) ? ' is-on' : ''}" data-sy-chip="${name}" data-day="${i}" aria-pressed="${on.includes(i)}">${d}</button>`).join('')}</div>`;
}

function syDeadlinesHtml(cfg){
  const canSet = syData && syData.canSet && !(typeof vaActive === 'function' && vaActive());
  if(!syEditing){
    return `<section class="tr-card"><h3 class="tr-eyebrow">The deadlines</h3>
      <p class="tr-pad sy-note">${syEsc(syDaysLine(cfg))}. Logged within two hours after a deadline is late; after that it’s missed. “Nothing to log” on the Waste page counts for a window where nothing was wasted.</p>
      ${canSet ? '<button type="button" class="tr-link" data-sy-edit>Change the deadlines</button>' : ''}</section>`;
  }
  return `<section class="tr-card sy-set" id="sySet"><h3 class="tr-eyebrow">The deadlines</h3>
    <label class="sy-f"><span>By lunch</span><input type="time" id="syLunch" value="${syEsc(cfg.lunch)}"></label>
    <label class="sy-f"><span>By close</span><input type="time" id="syClose" value="${syEsc(cfg.close)}"></label>
    <label class="sy-f"><span>By close on the late nights</span><input type="time" id="syCloseLate" value="${syEsc(cfg.closeLate)}"></label>
    <div class="sy-f is-col"><span>Late nights</span>${syChips('late', cfg.lateDays || [])}</div>
    <div class="sy-f is-col"><span>Closed (no checks)</span>${syChips('closed', cfg.closedDays || [])}</div>
    <div class="sy-actions"><button type="button" class="tr-btn is-quiet" data-sy-cancel>Cancel</button><button type="button" class="tr-btn" data-sy-save>Save</button></div>
  </section>`;
}

// ----- Systems completion (Tim, Dec 14 2026) ------------------------------------
// "One of our goals for 2027 will be to end the year at a 90% systems
// completion." The one number on top of the board: waste logged by its
// deadlines, timers reset on time and zone resets done by their hand-off,
// each the share of what came due that was done in time (late isn't), the
// number their plain average. A month at a time (this one so far, or a
// month tapped in the bars), the year so far beside it. The server keeps a
// record a day (systems_api.py `completion`); nothing is worked out here.

function syMonthName(m, long){
  const [y, mo] = String(m || '').split('-').map(Number);
  if(!y) return '';
  return new Date(y, mo - 1, 1).toLocaleDateString('en-US', long ? {month: 'long'} : {month: 'short'});
}
function syCount(key, v){
  if(!v || !v.d) return 'Nothing came due';
  if(key === 'waste') return `${v.n} of ${v.d} deadlines met`;
  if(key === 'timers') return `${v.n} of ${v.d} resets on time`;
  return `${v.n} of ${v.d} zones done by their hand-off`;
}

// The goal (Tim, Dec 15 2026: "Yes directors should be able to change the
// goal"): a link under the systems for directors and the manager PIN
// (`canSet`, the deadlines' rule), never under View as; a whole percent, 1
// to 100, kept as a `goal` event. It counts for every month shown, past ones
// too: the days kept don't change, only what they're measured against.
function syGoalHtml(c, goalPct){
  const canSet = syData && syData.canSet && !(typeof vaActive === 'function' && vaActive());
  const set = c.goalSet && c.goalSet.who
    ? `Goal set by ${syEsc(c.goalSet.who)}${c.goalSet.at ? ` on ${syEsc(new Date(c.goalSet.at).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}))}` : ''}.` : '';
  if(!syGoalEditing){
    return (set ? `<p class="sy-foot">${set}</p>` : '')
      + (canSet ? '<button type="button" class="tr-link" data-sy-goal-edit>Change the goal</button>' : '');
  }
  return `<div class="sy-set sy-goal-set" id="syGoalSet">
    <label class="sy-f"><span>Systems completion goal</span><span class="sy-goal-in"><input type="number" id="syGoal" min="1" max="100" step="1" inputmode="numeric" value="${goalPct}" aria-label="Goal in percent">%</span></label>
    <p class="sy-foot">Every month on the board is measured against it, past months too.</p>
    <div class="sy-actions"><button type="button" class="tr-btn is-quiet" data-sy-goal-cancel>Cancel</button><button type="button" class="tr-btn" data-sy-goal-save>Save</button></div></div>`;
}

function syCompletionHtml(c){
  if(!c){
    return `<div class="tr-banner is-navy sy-banner sy-kpi"><span class="tr-banner-k">Systems completion</span>
      <span class="tr-banner-sub">${syEsc(syData ? 'Couldn’t read the days kept. Try again in a moment.' : 'Loading…')}</span></div>`;
  }
  const months = c.months || [];
  const cur = c.month || {};
  const picked = syCmpMonth && months.find(m => m.month === syCmpMonth);
  const m = picked || cur;
  const isCur = !picked || m.month === cur.month;
  const goal = c.goal || 0.9, goalPct = Math.round(goal * 100);
  const label = isCur ? `${syMonthName(m.month, true)} so far` : `${syMonthName(m.month, true)} ${String(m.month).slice(0, 4)}`;
  const year = c.year || {};
  const sub = m.rate == null
    ? (c.since ? 'Nothing has come due yet this month.' : 'The first days are counted tonight.')
    : `Goal ${goalPct}%${year.rate != null ? ` · ${syEsc(year.year)} so far ${syPct(year.rate)}` : ''}`;
  const p = m.rate == null ? 0 : Math.round(m.rate * 100);
  const banner = `<div class="tr-banner is-navy sy-banner sy-kpi"><span class="tr-banner-k">Systems completion · ${syEsc(label)}</span>
    <span class="sy-kpi-row"><span class="hub-ring is-lg is-on-navy has-goal${m.rate != null ? ' is-' + syToneTo(m.rate, goal) : ''}" style="--p:${p};--g:${goalPct}" role="img" aria-label="${syEsc(`${syPct(m.rate)} against a ${goalPct}% goal`)}"><b>${syEsc(syPct(m.rate))}</b></span>
    <span class="tr-banner-sub">${sub}</span></span></div>`;
  const rows = (c.systems || []).map(({key, label: name}) => {
    const v = m[key] || {};
    return `<div class="tr-row sy-sys is-${syToneTo(v.rate, goal)}"><span class="tr-grow"><b>${syEsc(name)}</b>
      <span class="sy-sub">${syEsc(syCount(key, v))}</span>
      ${syMeter(v.rate, goal, name)}</span></div>`;
  }).join('');
  const card = `<section class="tr-card"><h3 class="tr-eyebrow">The systems <span class="tr-count">${syEsc(label)}</span></h3>${rows}
    <p class="sy-foot">Each is the share of what came due that was done by its deadline; late counts as not done. The number is the average of the three, so each counts the same. Leadership transition lists join once they’re set.</p>${syGoalHtml(c, goalPct)}</section>`;
  const bars = months.length ? `<section class="tr-card"><h3 class="tr-eyebrow">Month by month <span class="tr-count">goal ${goalPct}%</span></h3>
    <div class="sy-months" role="group" aria-label="Systems completion by month">
      ${months.map(x => `<button type="button" class="sy-mo is-${syToneTo(x.rate, goal)}${x.month === m.month ? ' is-on' : ''}" data-sy-month="${syEsc(x.month)}" aria-pressed="${x.month === m.month}" aria-label="${syEsc(syMonthName(x.month, true))}: ${syEsc(syPct(x.rate))}">
        <span class="sy-mo-v">${syEsc(syPct(x.rate))}</span><span class="sy-mo-col"><i style="height:${Math.round((x.rate || 0) * 100)}%"></i><b class="sy-mo-goal" style="bottom:${goalPct}%" aria-hidden="true"></b></span><span class="sy-mo-k">${syEsc(syMonthName(x.month))}</span></button>`).join('')}
    </div>
    <p class="sy-foot">Tap a month to see its three systems. Counted from ${syEsc(syDay(c.since).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}))}; days are added each night.</p></section>` : '';
  return banner + card + bars;
}

function syRender(){
  const root = document.getElementById('sbSystemsRoot');
  if(!root) return;
  if(!syShown()){ root.innerHTML = '<p class="tr-pad sy-note">Team Leads and up see the systems board.</p>'; return; }
  const seg = `<div class="tr-seg" role="tablist">${[['week', 'Week'], ['month', 'Month'], ['quarter', 'Quarter']].map(([k, l]) =>
    `<button type="button" class="tr-seg-b${syPeriod === k ? ' is-on' : ''}" data-sy-period="${k}" role="tab" aria-selected="${syPeriod === k}">${l}</button>`).join('')}</div>`;
  const nav = `<div class="sy-nav"><button type="button" class="sy-step" data-sy-step="1" aria-label="Before">‹</button>
    <span class="sy-when">${syEsc(syRangeLabel())}</span>
    <button type="button" class="sy-step" data-sy-step="-1" aria-label="After"${syBack === 0 ? ' disabled' : ''}>›</button></div>`;
  if(!syData){
    root.innerHTML = syCompletionHtml(null) + '<h2 class="sy-h">Waste logging, day by day</h2>' + seg + nav + `<p class="tr-pad sy-note">${syEsc(syError || 'Loading…')}</p>`;
    return;
  }
  const w = syData.systems.waste, s = w.summary, cfg = syData.config;
  const all = s.all;
  const wasteSub = all.checks
    ? `${all.ok} of ${all.checks} checks on time${all.late ? ` · ${all.late} late` : ''}${all.miss ? ` · ${all.miss} missed` : ''}`
    : 'Nothing to count yet: a check counts once its deadline has passed.';
  const lateNights = (cfg.lateDays || []).map(d => SY_WD[d]).join(' and ');
  const rows = SY_WINDOWS.map(([k]) => {
    const v = s[k], tone = syTone(v.rate);
    const name = k === 'lunch' ? `Waste logged by ${syClock(cfg.lunch)}` : 'Waste logged by close';
    const when = k === 'lunch' ? 'Front and Kitchen' : `${syClock(cfg.close)}${lateNights ? `, ${syClock(cfg.closeLate)} ${lateNights}` : ''}`;
    return `<div class="tr-row sy-sys is-${tone}"><span class="tr-grow"><b>${syEsc(name)}</b>
      <span class="sy-sub">${syEsc(when)} · ${v.checks ? `${v.ok} of ${v.checks} on time` : 'nothing to count yet'}</span>
      ${syMeter(v.rate, 0, name)}</span></div>`;
  }).join('');
  const sysCard = `<section class="tr-card"><h3 class="tr-eyebrow">Waste logged <span class="tr-count">${syEsc(syPeriodWord())}</span></h3>
    <div class="tr-row sy-sys is-${syTone(all.rate)} sy-all"><span class="hub-ring is-${syTone(all.rate)}" style="--p:${Math.round((all.rate || 0) * 100)}" role="img" aria-label="${syEsc('On time: ' + syPct(all.rate))}"><b>${syEsc(syPct(all.rate))}</b></span>
      <span class="tr-grow"><b>On time, both deadlines</b><span class="sy-sub">${syEsc(wasteSub)}</span></span></div>${rows}</section>`;
  const head = `<tr><th scope="col"></th>${SY_SIDES.map(([, sl]) => SY_WINDOWS.map(([wk]) => `<th scope="col">${sl}<br>${wk === 'lunch' ? syEsc(syClock(cfg.lunch).replace(':00', '')) : 'close'}</th>`).join('')).join('')}</tr>`;
  const body = w.days.slice().reverse().map(d => {
    const by = {}; d.checks.forEach(c => { by[c.side + c.window] = c; });
    const dd = syDay(d.date), label = `${dd.toLocaleDateString('en-US', {weekday: 'short'})} ${dd.getDate()}`;
    return `<tr${d.date === syData.today ? ' class="is-today"' : ''}><th scope="row">${syEsc(label)}</th>${SY_SIDES.map(([sk]) => SY_WINDOWS.map(([wk]) => syCell(by[sk + wk])).join('')).join('')}</tr>`;
  }).join('');
  const grid = `<section class="tr-card"><h3 class="tr-eyebrow">Day by day <span class="tr-count">newest first</span></h3>
    ${w.days.length ? `<div class="sy-scroll"><table class="sy-grid"><thead>${head}</thead><tbody>${body}</tbody></table></div>
    <p class="sy-foot">Each cell is when that side first logged waste for that deadline. Green on time, amber late, red missed. Tap a time to see who logged it.</p>`
      : '<p class="tr-pad sy-note">No open days in this period yet.</p>'}</section>`;
  root.innerHTML = syCompletionHtml(syData.completion) + '<h2 class="sy-h">Waste logging, day by day</h2>'
    + seg + nav + sysCard + grid + syMissesHtml(w.days) + syDeadlinesHtml(cfg);
}

function syActivate(){
  if(!syShown()) { syRender(); return; }
  syRender();
  syLoad(false);
}

// The tab shows to Team Leads and up only (bottom-nav.js BOARDS, `lead`).
function sySyncTab(){
  const btn = document.querySelector('.sb-subtab-btn[data-sb-subtab="systems"]');
  if(btn) btn.hidden = !syShown();
}

async function sySaveConfig(){
  const box = document.getElementById('sySet');
  if(!box) return;
  const pick = name => [...box.querySelectorAll(`[data-sy-chip="${name}"].is-on`)].map(b => Number(b.dataset.day));
  const data = {lunch: document.getElementById('syLunch').value, close: document.getElementById('syClose').value,
    closeLate: document.getElementById('syCloseLate').value, lateDays: pick('late'), closedDays: pick('closed')};
  try{
    const res = await fetch(`${API_BASE}/api/systems/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({type: 'config', cid: 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), data})});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t save the deadlines.');
    syEditing = false;
    if(typeof showToast === 'function') showToast('Deadlines saved');
    syTodayAt = 0;
    await syLoad(true);
  }catch(e){
    if(typeof showToast === 'function') showToast(e.message);
  }
}

async function sySaveGoal(){
  const box = document.getElementById('syGoal');
  if(!box) return;
  const pct = Number(box.value);
  if(!Number.isInteger(pct) || pct < 1 || pct > 100){
    if(typeof showToast === 'function') showToast('Pick a goal from 1% to 100%.');
    return;
  }
  try{
    const res = await fetch(`${API_BASE}/api/systems/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({type: 'goal', cid: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), data: {pct}})});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t save the goal.');
    syGoalEditing = false;
    if(typeof showToast === 'function') showToast(`Goal saved: ${pct}%`);
    await syLoad(true);
  }catch(e){
    if(typeof showToast === 'function') showToast(e.message);
  }
}

document.addEventListener('click', e => {
  const root = e.target.closest('#sbSystemsRoot');
  if(!root) return;
  const p = e.target.closest('[data-sy-period]');
  if(p){ syPeriod = p.dataset.syPeriod; syBack = 0; syData = null; syRender(); syLoad(true); return; }
  const st = e.target.closest('[data-sy-step]');
  if(st){ syBack = Math.max(0, syBack + Number(st.dataset.syStep)); syData = null; syRender(); syLoad(true); return; }
  const mo = e.target.closest('[data-sy-month]');
  if(mo){ syCmpMonth = mo.dataset.syMonth === ((syData && syData.completion && syData.completion.month) || {}).month ? null : mo.dataset.syMonth; syRender(); return; }
  const chip = e.target.closest('[data-sy-chip]');
  if(chip){ chip.classList.toggle('is-on'); chip.setAttribute('aria-pressed', chip.classList.contains('is-on')); return; }
  if(e.target.closest('[data-sy-edit]')){ syEditing = true; syRender(); return; }
  if(e.target.closest('[data-sy-cancel]')){ syEditing = false; syRender(); return; }
  if(e.target.closest('[data-sy-save]')) sySaveConfig();
  if(e.target.closest('[data-sy-goal-edit]')){ syGoalEditing = true; syRender(); const g = document.getElementById('syGoal'); if(g) g.focus(); return; }
  if(e.target.closest('[data-sy-goal-cancel]')){ syGoalEditing = false; syRender(); return; }
  if(e.target.closest('[data-sy-goal-save]')) sySaveGoal();
  const who = e.target.closest('[data-sy-who]');
  if(who && typeof showToast === 'function') showToast(who.dataset.syWho);
});
document.addEventListener('keydown', e => {
  if(e.key === 'Enter' && e.target && e.target.id === 'syGoal'){ e.preventDefault(); sySaveGoal(); }
});

// ----- the Waste page's line -----------------------------------------------------
// Today's checks come from the server (it knows the deadlines and any
// "Nothing to log"); what this device just logged counts at once.

async function syLoadToday(force){
  if(syTodayLoading || (!force && syToday && Date.now() - syTodayAt < 5 * 60 * 1000)) return;
  syTodayLoading = true;
  try{
    const res = await fetch(`${API_BASE}/api/systems/today`, {credentials: 'same-origin'});
    if(res.ok){ syToday = await res.json(); syTodayAt = Date.now(); }
  }catch(e){ /* the line waits for the next try */ }
  finally{ syTodayLoading = false; }
  syWasteLine();
}

// Today's checks for a side, with this device's own entries counted.
function syTodayChecks(side){
  if(!syToday || !syToday.open) return [];
  const now = Date.now(), late = (syToday.lateMin || 120) * 60000;
  const mine = (typeof entries !== 'undefined' ? entries : []).filter(e => (e.section === 'boh' ? 'boh' : 'foh') === side && typeof e.ts === 'number').map(e => e.ts).sort((a, b) => a - b);
  const out = [];
  let after = syToday.start;           // the store day starts at 4 AM (systems_api.DAY_STARTS)
  syToday.checks.filter(c => c.side === side).forEach(c => {
    const x = Object.assign({}, c);
    if(!['ok', 'late'].includes(x.status)){
      const hit = mine.find(t => t >= after && t <= x.due + late);
      if(hit != null){ x.status = hit <= x.due ? 'ok' : 'late'; x.at = hit; }
      else if(now > x.due + late) x.status = 'miss';
      else if(now > x.due) x.status = 'overdue';
    }
    after = x.status === 'late' && x.at ? Math.max(x.due, x.at + 30 * 60000) : x.due;
    out.push(x);
  });
  return out;
}

function syWasteLine(){
  const el = document.getElementById('wasteDueLine');
  if(!el) return;
  const side = typeof currentSection !== 'undefined' && currentSection === 'boh' ? 'boh' : 'foh';
  const checks = syTodayChecks(side);
  if(!checks.length){ el.innerHTML = ''; el.hidden = true; return; }
  const es = side === 'boh';
  const E = (fn) => es ? fn() : '';
  const now = Date.now();
  const open = checks.find(c => c.status === 'overdue') || checks.find(c => c.status === 'due');
  const done = checks.filter(c => c.status === 'ok' || c.status === 'late');
  const next = checks.find(c => c.status === 'later' || c.status === 'due');
  let tone, title, sub, btn = '';
  if(open){
    const t = syTime(open.due, true), lunch = open.window === 'lunch';
    const left = Math.round((open.due - now) / 60000);
    if(open.status === 'overdue'){
      tone = 'bad';
      title = (lunch ? `Lunch waste was due at ${t}` : `Close waste was due at ${t}`) + E(() => lunch ? esHtml('Lunch waste was due at TIME', t) : esHtml('Close waste was due at TIME', t));
      sub = 'Nothing logged on this side yet · log it now' + E(() => esHtml('Nothing logged on this side yet · log it now'));
    }else{
      tone = left <= SY_SOON_MIN ? 'bad' : 'navy';
      title = (lunch ? `Lunch waste due by ${t}` : `Close waste due by ${t}`) + E(() => lunch ? esHtml('Lunch waste due by TIME', t) : esHtml('Close waste due by TIME', t));
      sub = 'Nothing logged on this side yet' + E(() => esHtml('Nothing logged on this side yet'));
      if(left <= SY_SOON_MIN) sub += ` · ${left} min left` + E(() => esHtml('N min left', left));
    }
    if(now >= open.due - (syToday.noneOpensMin || 90) * 60000){
      btn = `<button type="button" class="sy-none" data-sy-none="${open.window}">Nothing to log${E(() => esHtml('Nothing to log'))}</button>`;
    }
  }else if(done.length){
    const last = done[done.length - 1], t = syTime(last.at, true), lunch = last.window === 'lunch';
    tone = last.status === 'late' ? 'warn' : 'good';
    title = last.nothing
      ? `Marked: nothing to log` + E(() => esHtml('Marked: nothing to log'))
      : (lunch ? `Lunch waste logged · ${t}` : `Close waste logged · ${t}`) + E(() => lunch ? esHtml('Lunch waste logged · TIME', t) : esHtml('Close waste logged · TIME', t));
    sub = next && next.window === 'close'
      ? `Next: by close, ${syTime(next.due, true)}` + E(() => esHtml('Next: by close, TIME', syTime(next.due, true)))
      : 'All logged for today' + E(() => esHtml('All logged for today'));
  }else{
    el.innerHTML = ''; el.hidden = true; return;
  }
  el.hidden = false;
  el.className = `sy-line is-${tone}`;
  el.innerHTML = `<span class="sy-line-t"><b>${title}</b><span>${sub}</span></span>${btn}`;
}

async function syMarkNone(win){
  const who = typeof wasteRequireInitials === 'function' ? wasteRequireInitials() : (typeof getInitials === 'function' ? getInitials() : '');
  if(!who) return;
  const side = currentSection === 'boh' ? 'boh' : 'foh';
  try{
    const res = await fetch(`${API_BASE}/api/systems/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({type: 'none', cid: 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), data: {side, window: win, who}})});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t save that. Try again in a moment.');
    await syLoadToday(true);
  }catch(e){
    if(typeof showToast === 'function') showToast(e.message);
  }
}

document.addEventListener('click', e => {
  const b = e.target.closest('#wasteDueLine [data-sy-none]');
  if(b){ b.disabled = true; syMarkNone(b.dataset.syNone); }
});
// The line follows the Front / Back switch and what's logged.
document.addEventListener('click', e => {
  if(e.target.closest('#logToggle [data-section]')) setTimeout(syWasteLine, 0);
});
setInterval(() => {
  const v = document.getElementById('wastelogView');
  if(v && v.classList.contains('active')) syLoadToday(false).then(syWasteLine);
}, 60 * 1000);
