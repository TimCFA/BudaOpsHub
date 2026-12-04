// ===== NEW HIRES: HOURS AT EACH POSITION (Tim, Dec 2 2026) =====
// "A way to track the number of hours each trainee works in each position
// during their first 60 days. It will help me track their development and
// how much experience they have in each position."
//
// Its own page (/newhires, Hub → People), for those who see hire dates in
// Our Team (directors, the manager PIN, the Admin Team: hcAllowed). The
// server works the hours out (trainee_hours.py, app.py /api/newhires/hours)
// from where Set Ups placed someone and when the schedule had them on; this
// page only draws what it sends. Day numbers, never hire dates.
//
// In Home's language: a navy banner for the one number (how many are in
// their first 60 days), then a white card a person: their day of 60 as a bar,
// the hours so far in big type, and a row a position with its hours drawn as
// a bar. The positions of their side they haven't worked yet show as "Not
// yet", so a gap stands out. English only: this page is the directors'.
//
// The training plan (Tim, Dec 2 2026: "a clear, easy to read schedule with
// what positions new hires are assigned to and have already completed", for
// 15-20 new hires at once). Above the cards, one board a side: a row a new
// hire, a column a week, the week's position in each cell. Each new hire has
// their own rotation (the New Hire Journey page: every week each new hire is
// on a different position), set on their card by whoever sees this page
// (Change plan; trainee_hours.PLANS_PATH); until then the default order. Weeks
// are the store's calendar weeks, Week 1 the one the first shift falls in, and count
// true shifts worked, not hours (Tim). A cell is green once its week has
// ended with the position worked, ink while its week runs, red when its week
// ended without a shift there, pale ahead. Under a week is their PEA on that
// position at the end of it (Tim: "so leaders dont just see a checkmark"),
// tinted by Levelset's tier. Anyone with a missed week comes first; a row
// opens their card.
//
// A PEA for every shift (Tim, Dec 3 2026: "verify if a pea was completed for
// their corresponding shifts and track which days are missing PEA
// submissions"). The server matches each finished shift day to Levelset's
// ratings of that new hire (trainee_hours.pea_shifts; app.py
// _new_hire_peas): a day has its PEA when one is dated that day, store time
// (before 4 AM counts for the night before), on any position. The board's
// row says how many shifts have none; the card lists the days without one
// in red first, then the ones with one (position, who, when).

const TH_FRESH_MS = 60 * 1000;
const TH_CORE = {
  foh: ['iPOS', 'Bagging', 'Drinks 1/3', 'Drinks 2', 'OMD', 'Host', 'Runner'],
  boh: ['Breader', 'Primary', 'Secondary', 'Machines', 'Fries', 'Prep']
};
const TH_SIDE_LABEL = {foh: 'Front of house', boh: 'Kitchen'};

let thData = null, thAt = 0, thLoading = false, thError = '';
let thEdit = null;   // {name, side, weeks, saving, error} while a plan is being changed

function thShown(){ return typeof hcAllowed === 'function' && hcAllowed(); }
function thEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s); }
function thInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
// 90 -> "1.5 h", 45 -> "45 min", 0 -> "0 h".
function thHours(min){
  if(!min) return '0 h';
  if(min < 60) return `${Math.round(min)} min`;
  const h = Math.round(min / 6) / 10;
  return `${h % 1 ? h.toFixed(1) : h} h`;
}
function thDate(iso, long){
  const d = typeof parseLocalISODate === 'function' ? parseLocalISODate(iso) : new Date(iso + 'T12:00');
  return d.toLocaleDateString('en-US', long ? {weekday: 'short', month: 'short', day: 'numeric'} : {month: 'short', day: 'numeric'});
}
const thPlural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

async function thLoad(force){
  if(thLoading || !thShown()) return;
  if(!force && thData && Date.now() - thAt < TH_FRESH_MS) return;
  thLoading = true;
  thRender();
  try{
    const res = await fetch(`${API_BASE}/api/newhires/hours`, {credentials: 'same-origin', cache: 'no-store'});
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    thData = data;
    thAt = Date.now();
    thError = '';
  }catch(err){
    thError = err.message || 'The hub couldn’t be reached.';
  }finally{
    thLoading = false;
    thRender();
  }
}

// The page opened (navigation.js).
function thActivate(){
  thRender();
  thLoad(false);
}

function thPositionRows(p){
  const worked = {foh: [], boh: []};
  p.positions.forEach(x => { if(worked[x.side]) worked[x.side].push(x); });
  const max = Math.max(1, ...p.positions.map(x => x.minutes));
  const sides = ['foh', 'boh'].filter(s => worked[s].length);
  if(!sides.length) return '<p class="th-none">No hours on Set Ups yet.</p>';
  return sides.map(side => {
    const have = new Set(worked[side].map(x => x.position));
    const rows = worked[side].map(x => `<li class="th-pos">
        <span class="th-pos-name">${thEsc(x.position)}</span>
        <span class="th-track" aria-hidden="true"><i style="width:${Math.max(4, Math.round(x.minutes / max * 100))}%"></i></span>
        <span class="th-pos-val"><b>${thHours(x.minutes)}</b><small>${thPlural(x.days, 'shift')}${x.estMinutes ? ' · est.' : ''}</small></span>
      </li>`);
    const gaps = TH_CORE[side].filter(pos => !have.has(pos));
    return `<div class="th-side">
      <div class="th-side-k">${TH_SIDE_LABEL[side]}</div>
      <ul class="th-pos-list">${rows.join('')}</ul>
      ${gaps.length ? `<p class="th-gaps"><span>Not yet</span> ${gaps.map(g => `<em>${thEsc(g)}</em>`).join('')}</p>` : ''}
    </div>`;
  }).join('');
}

function thDaysHtml(p){
  if(!p.days.length) return '';
  const line = d => d.positions.map(x => `${x.position || 'Not on Set Ups'} ${thHours(x.minutes)}`).join(' · ');
  return `<details class="th-days"><summary>By day</summary><ol>${p.days.map(d => `<li>
      <span class="th-day-k">Day ${d.day}<small>${thEsc(thDate(d.date, true))}</small></span>
      <span class="th-day-v">${thEsc(line(d))}${d.source === 'history' ? ' <small>(est.)</small>' : ''}</span>
    </li>`).join('')}</ol></details>`;
}

// Positions by their full names everywhere (Tim, Dec 2 2026: "Bag should be
// bagging"); only the flex week is shortened in a board cell.
const TH_SHORT = {'Strengthen weakest': 'Weakest'};
const TH_STATUS = {done: 'Done', now: 'This week', behind: 'Missed', next: 'Coming up'};
const TH_CHECK = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const thShort = pos => TH_SHORT[pos] || pos;
const thId = name => 'th-p-' + String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
const thPea = pea => pea ? `<span class="th-pea is-${thEsc(pea.tier)}" title="${thEsc(pea.label)} on Day ${pea.day}">${pea.score.toFixed(2)}</span>` : '';
const thShifts = n => `${n} shift${n === 1 ? '' : 's'}`;
// Shifts that week on other positions (Tim, Dec 2 2026: a new hire who
// worked Host in their OMD week read as not having worked at all): "+1 Host",
// or "+3 other" when it was more than one position.
function thElsewhere(w){
  const e = w.elsewhere || [];
  if(!e.length) return '';
  const n = e.reduce((s, x) => s + x[1], 0);
  return `<small class="th-off">+${n} ${thEsc(e.length === 1 ? thShort(e[0][0]) : 'other')}</small>`;
}
// "1 of 3": shifts on the week's position out of the shifts they were
// scheduled for that week (Tim, Dec 2 2026: use the HotSchedules roster; a
// call-in or no spot on Set Ups explains a short week). The roster only holds
// two weeks, so a week with nothing scheduled says only what they worked.
const thOf = w => w.scheduled > w.shifts ? `of ${w.scheduled}` : (w.shifts === 1 ? 'shift' : 'shifts');
const TH_MISSED_SHORT = {'called in': 'call-in', 'no call, no show': 'no-show', 'sent home': 'sent home', 'left early': 'left early'};
// The one reason that fits under a cell: a call-in or no-show first, then
// shifts on another position, then shifts with no spot on Set Ups.
function thWhy(w){
  const m = w.missed || [];
  if(m.length){
    const n = m.reduce((s, x) => s + x[1], 0);
    return `${n} ${thEsc(m.length === 1 ? TH_MISSED_SHORT[m[0][0]] || m[0][0] : 'missed')}`;
  }
  const e = w.elsewhere || [];
  if(e.length) return `+${e.reduce((s, x) => s + x[1], 0)} ${thEsc(e.length === 1 ? thShort(e[0][0]) : 'other')}`;
  if(w.notPlaced) return `${w.notPlaced} no spot`;
  return '';
}
// Every cell is the same three lines, so the board reads as one grid (Tim,
// Dec 2 2026: "sharp ... and uniform"): the week's position; one thing in
// the middle (the PEA at the end of a finished week, else a tick; the shifts
// so far this week; 0 on a missed week; the shifts scheduled ahead); one line
// under it. Everything else is on the person's card.
function thCellParts(w){
  if(w.status === 'done') return [w.pea ? thPea(w.pea) : `<span class="th-ok">${TH_CHECK}</span>`, `${w.shifts} ${thOf(w)}`];
  if(w.status === 'behind') return ['<b>0</b>', thWhy(w) || (w.scheduled ? `of ${w.scheduled}` : 'none sched.')];
  if(w.status === 'now') return [`<b>${w.shifts}</b>`, thOf(w)];
  return w.scheduled ? [`<b>${w.scheduled}</b>`, 'sched.'] : ['', ''];
}
function thCellLabel(w){
  const [main, note] = thCellParts(w);
  return `<span class="th-c"><span class="th-cpos">${thEsc(thShort(w.position))}</span><span class="th-cmain">${main}</span><span class="th-cnote">${note}</span></span>`;
}
// Everything behind the count, for the card and for a screen reader.
function thWeekDetail(w){
  const bits = [];
  if(w.scheduled) bits.push(`${thPlural(w.scheduled, 'shift')} scheduled`);
  (w.elsewhere || []).forEach(x => bits.push(`${x[1]} on ${x[0]}`));
  (w.missed || []).forEach(x => bits.push(`${x[1]} ${x[0]}`));
  if(w.notPlaced) bits.push(`${w.notPlaced} not on Set Ups`);
  if(w.toCome) bits.push(`${w.toCome} still to come`);
  return bits.join(' · ');
}

// ----- A PEA for every shift (Tim, Dec 3 2026) -----
const thHasPeaCheck = p => Array.isArray(p.peaShifts);
function thPeaMissLine(p){
  if(!thHasPeaCheck(p) || !p.peaShifts.length) return '';
  return p.peaMissing ? `<small class="th-b-nopea">${p.peaMissing} without a PEA</small>` : '<small class="th-b-pea">PEA every shift</small>';
}
const thWorked = x => x.worked.length ? x.worked.join(', ') : 'Not on Set Ups';
// "12:15 PM", and what Set Ups had them on when the PEA was for another position.
function thPeaWhen(x){
  const t = x.peas.map(e => { const [h, m] = String(e.at || '').split(':').map(Number); return isNaN(h) ? '' : `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; }).filter(Boolean).join(', ');
  const other = x.peas.some(e => !x.worked.includes(e.position));
  return [t, other ? `worked ${thWorked(x)}` : ''].filter(Boolean).join(' · ');
}
// Days not counted (Tim, Dec 3 2026: two days he didn't work read as
// missing): on the schedule with no spot on Set Ups, or off the roster.
const TH_SKIP = {nospot: 'on the schedule, no spot on Set Ups', off: 'came off the roster'};
function thPeaSkippedHtml(p){
  const s = p.peaSkipped || [];
  if(!s.length) return '';
  return `<p class="th-peas-skip">Not counted: ${s.map(x => `Day ${x.day} (${thEsc(thDate(x.date, true))}, ${TH_SKIP[x.skip] || x.skip})`).join('; ')}.</p>`;
}
function thPeaShiftsHtml(p){
  if(!thHasPeaCheck(p)) return '';
  const list = p.peaShifts, total = list.length;
  const head = '<div class="th-side-k">PEA each shift</div>';
  if(!total) return `<div class="th-side th-peas">${head}<p class="th-none">No finished shifts on Set Ups yet.</p>${thPeaSkippedHtml(p)}</div>`;
  const done = total - p.peaMissing;
  const missing = list.filter(x => !x.peas.length), had = list.filter(x => x.peas.length);
  const who = x => x.peas.map(e => `${thEsc(e.position)}${e.by ? ` · ${thEsc(e.by)}` : ''}`).join('; ');
  return `<div class="th-side th-peas">${head}
    <div class="th-peas-sum ${p.peaMissing ? 'is-bad' : 'is-good'}"><b>${done} of ${total}</b><span>shifts have a PEA${p.peaMissing ? ` · <em>${p.peaMissing} missing</em>` : ''}</span>
      <span class="th-track" aria-hidden="true"><i style="width:${Math.round(done / total * 100)}%"></i></span></div>
    ${p.peaName ? '' : `<p class="th-peas-note">No PEA in Levelset under “${thEsc(p.name)}” yet. If they’ve had one, Levelset spells their name differently: link it in Manage → Levelset → Name Matching.</p>`}
    ${missing.length ? `<ol class="th-peas-list is-missing" aria-label="Shifts without a PEA">${missing.map(x => `<li>
        <span class="th-day-k">Day ${x.day}<small>${thEsc(thDate(x.date, true))}</small></span>
        <span class="th-day-v"><b>No PEA</b><small>${thEsc(thWorked(x))}</small></span></li>`).join('')}</ol>` : ''}
    ${thPeaSkippedHtml(p)}
    ${had.length ? `<details class="th-days th-peas-had"><summary>${thPlural(had.length, 'shift')} with a PEA</summary><ol class="th-peas-list">${had.map(x => `<li>
        <span class="th-day-k">Day ${x.day}<small>${thEsc(thDate(x.date, true))}</small></span>
        <span class="th-day-v"><b>${TH_CHECK} ${who(x)}</b><small>${thEsc(thPeaWhen(x))}</small></span></li>`).join('')}</ol></details>` : ''}
  </div>`;
}

function thBoardHtml(people, plan){
  return ['foh', 'boh'].map(side => {
    const mine = people.filter(p => p.side === side && p.plan && p.plan.length);
    if(!mine.length) return '';
    mine.sort((a, b) => (b.behind - a.behind) || (b.day - a.day) || a.name.localeCompare(b.name));
    const cols = Math.max(...mine.map(p => p.plan.length));
    const head = Array.from({length: cols}, (_, i) => `<th scope="col">Wk ${i + 1}</th>`).join('');
    const rows = mine.map(p => `<tr data-th-open="${thEsc(thId(p.name))}" class="${p.behind ? 'is-behind' : ''}">
        <th scope="row"><span class="th-b-name">${thEsc(p.name)}</span><small>Day ${p.day}${p.week > p.plan.length ? ' · plan done' : ''}</small>${thPeaMissLine(p)}</th>
        ${p.plan.map(w => `<td class="th-cell is-${w.status}" aria-label="Week ${w.week}, ${thEsc(w.position)}: ${TH_STATUS[w.status]}${w.status === 'next' ? '' : `, ${thShifts(w.shifts)} on it`}${thWeekDetail(w) ? `, ${thEsc(thWeekDetail(w))}` : ''}${w.pea ? `, PEA ${w.pea.score.toFixed(2)}` : ''}">${thCellLabel(w)}</td>`).join('')}
        ${'<td></td>'.repeat(cols - p.plan.length)}
      </tr>`).join('');
    const behind = mine.filter(p => p.behind).length;
    return `<section class="th-board">
      <div class="th-board-k"><span>${TH_SIDE_LABEL[side]}</span><span>${thPlural(mine.length, 'new hire')}${behind ? ` · <b>${behind} with a missed week</b>` : ''}</span></div>
      <div class="th-board-scroll"><table class="th-grid"><thead><tr><th scope="col" class="th-b-who">${cols} weeks</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    </section>`;
  }).join('') + `<p class="th-legend"><span class="th-cell is-done"></span>Done · PEA at the end of its week <span class="th-cell is-now"></span>This week <span class="th-cell is-behind"></span>Missed <span class="th-cell is-next"></span>Coming up</p>`;
}

// "Dec 1–5", "Dec 28–Jan 2": the store days of a plan week.
function thRange(a, b){
  const x = thDate(a), y = thDate(b);
  return x.split(' ')[0] === y.split(' ')[0] ? `${x}–${y.split(' ')[1]}` : `${x}–${y}`;
}

function thPlanHtml(p){
  if(thEdit && thEdit.name === p.name) return thEditHtml(p);
  if(!p.plan || !p.plan.length) return '';
  const n = p.plan.length;
  return `<div class="th-side"><div class="th-side-k th-plan-k"><span>Training plan · ${p.week > n ? 'done' : `Week ${p.week} of ${n}`}${p.ownPlan ? '' : ' · default order'}</span>
      <button type="button" class="th-plan-edit" data-th-edit="${thEsc(p.name)}">Change plan</button></div>
    <ol class="th-plan">${p.plan.map(w => `<li class="is-${w.status}">
      <span class="th-plan-wk">Wk ${w.week}<small>${thEsc(thRange(w.from, w.to))}</small></span>
      <span class="th-plan-pos">${thEsc(w.position)}</span>
      <span class="th-plan-st">${TH_STATUS[w.status]}${w.status === 'next' ? '' : `<small>${thShifts(w.shifts)}${w.minutes ? ` · ${thHours(w.minutes)}` : ''}</small>`}</span>
      <span class="th-plan-pea">${w.pea ? `${thPea(w.pea)}<small>${thEsc(w.pea.label)}</small>` : (w.status === 'next' || w.flex ? '' : '<small>No PEA</small>')}</span>
      ${thWeekDetail(w) ? `<span class="th-plan-why">${thEsc(thWeekDetail(w))}</span>` : ''}
    </li>`).join('')}</ol></div>`;
}

// Change plan: a position a week, from the side's choices (Drinks 1/3 and
// Drinks 2 are separate positions; Strengthen weakest is the flex week, picked at the
// Week 5 touchpoint). Behind on a position? Add it again ("Extend it a week").
function thEditHtml(p){
  const plan = thData.plan || {};
  const choices = [...((plan.choices || {})[thEdit.side] || []), plan.weakest || 'Strengthen weakest'];
  const opts = cur => choices.map(c => `<option value="${thEsc(c)}"${c === cur ? ' selected' : ''}>${thEsc(c)}</option>`).join('');
  const shift = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dates = i => (p.plan[0] ? thRange(shift(p.plan[0].from, 7 * i), shift(p.plan[0].from, 7 * i + 5)) : '');
  return `<div class="th-side th-editor"><div class="th-side-k">Change ${thEsc(p.name.split(' ')[0])}’s plan</div>
    <div class="th-ed-side" role="group" aria-label="Side">${['foh', 'boh'].map(sd => `<button type="button" data-th-ed-side="${sd}" class="${thEdit.side === sd ? 'is-on' : ''}">${TH_SIDE_LABEL[sd]}</button>`).join('')}</div>
    <ol class="th-ed-weeks">${thEdit.weeks.map((w, i) => `<li>
      <span class="th-plan-wk">Wk ${i + 1}<small>${thEsc(dates(i))}</small></span>
      <select data-th-ed-week="${i}" aria-label="Week ${i + 1}">${opts(w)}</select>
      <button type="button" class="th-ed-x" data-th-ed-drop="${i}" aria-label="Take out week ${i + 1}" ${thEdit.weeks.length < 2 ? 'disabled' : ''}>×</button>
    </li>`).join('')}</ol>
    ${thEdit.weeks.length < (plan.max || 10) ? '<button type="button" class="th-ed-add" data-th-ed-add>Add a week</button>' : ''}
    ${thEdit.error ? `<p class="th-ed-err">${thEsc(thEdit.error)}</p>` : ''}
    <div class="th-ed-actions">
      <button type="button" class="th-ed-save" data-th-ed-save ${thEdit.saving ? 'disabled' : ''}>${thEdit.saving ? 'Saving…' : 'Save plan'}</button>
      <button type="button" class="th-ed-cancel" data-th-ed-cancel>Cancel</button>
      ${p.ownPlan ? '<button type="button" class="th-ed-reset" data-th-ed-reset>Back to the default order</button>' : ''}
    </div></div>`;
}

async function thSavePlan(body){
  thEdit.saving = true; thEdit.error = '';
  thRender();
  try{
    const res = await fetch(`${API_BASE}/api/newhires/plan`, {method: 'POST', credentials: 'same-origin',
      headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    thEdit = null;
    await thLoad(true);
  }catch(err){
    if(thEdit){ thEdit.saving = false; thEdit.error = err.message || 'Not saved, try again.'; }
    thRender();
  }
}

function thPersonHtml(p){
  const pct = Math.min(100, Math.round(p.day / p.of * 100));
  const notes = [];
  if(p.noHireDate) notes.push('No hire date in Our Team, so Day 1 is their first shift on the schedule');
  if(p.unseen) notes.push('Not found on the schedule under this name. Check that their name in Our Team matches HotSchedules');
  if(p.beforeHire) notes.push(`Day 1 is their first shift on the schedule, ${thPlural(p.beforeHire, 'day')} before the hire date in Our Team`);
  if(p.notPlaced) notes.push(`${thHours(p.notPlaced)} on the schedule but not on a spot in Set Ups`);
  if(p.estMinutes) notes.push(`${thHours(p.estMinutes)} estimated from older set ups (the full daypart; their shift times weren’t kept then)`);
  return `<li class="th-person" id="${thEsc(thId(p.name))}">
    <div class="th-top">
      <span class="th-init" aria-hidden="true">${thEsc(thInitials(p.name))}</span>
      <div class="th-who">
        <div class="th-name">${thEsc(p.name)}</div>
        <div class="th-dayline"><span>Day ${p.day} of ${p.of}</span><span class="th-track is-day" aria-hidden="true"><i style="width:${pct}%"></i></span></div>
      </div>
      <div class="th-total"><b>${thHours(p.minutes)}</b><small>${thPlural(p.shifts, 'shift')}</small></div>
    </div>
    ${thPlanHtml(p)}
    ${thPeaShiftsHtml(p)}
    ${thPositionRows(p)}
    ${notes.length ? `<ul class="th-notes">${notes.map(n => `<li>${thEsc(n)}</li>`).join('')}</ul>` : ''}
    ${thDaysHtml(p)}
  </li>`;
}

function thRender(){
  const root = document.getElementById('newhiresRoot');
  if(!root) return;
  if(!thShown()){
    root.innerHTML = '<p class="th-none">For directors and the Admin Team.</p>';
    return;
  }
  const head = `<div class="th-head">
      <div><button type="button" class="th-back" data-launch-go="talent">‹ Talent</button><h2 class="th-title">New Hires</h2><p class="th-sub">Their training plan, and hours at each position in their first 60 days</p></div>
      <button type="button" class="th-refresh" data-th-refresh ${thLoading ? 'disabled' : ''}>${thLoading ? 'Loading…' : 'Refresh'}</button>
    </div>`;
  if(!thData){
    root.innerHTML = head + `<div class="th-banner ${thError ? 'is-bad' : 'is-loading'}"><span class="th-k">New hires</span><b>${thEsc(thError || 'Counting the hours…')}</b></div>`;
    return;
  }
  const people = thData.people || [];
  const total = people.reduce((s, p) => s + p.minutes, 0);
  const behindAll = people.filter(p => p.behind).length;
  const noPea = people.reduce((s, p) => s + (p.peaMissing || 0), 0);
  const banner = `<div class="th-banner">
      <span class="th-k">In their first 60 days</span>
      <b>${people.length}</b>
      <span>${people.length ? (behindAll ? `${thPlural(behindAll, 'new hire')} with a missed week on their training plan · ` : 'Everyone on track with their training plan · ') + `${thHours(total)} at their positions so far` + (noPea ? ` · ${thPlural(noPea, 'shift')} without a PEA` : '') : 'Nobody’s hire date in Our Team is inside the last 60 days.'}</span>
    </div>`;
  const untracked = (thData.untracked || []).length
    ? `<p class="th-untracked"><b>No hire date to count from:</b> ${thEsc(thData.untracked.join(', '))}. They’re “In training” on the schedule; add a hire date in Our Team and their hours show here.</p>` : '';
  // Where the PEAs came from: Levelset itself, else the last sync.
  const peaNote = people.length && thData.peaSource === 'saved' ? '<p class="th-untracked">Levelset didn’t answer, so the PEAs here are from the last Levelset sync. A PEA given since may show as missing.</p>'
    : people.length && !thData.peaSource ? '<p class="th-untracked">The PEAs couldn’t be read, so no shift says whether it had one. Try Refresh in a minute.</p>' : '';
  root.innerHTML = head + banner + (thError ? `<p class="th-untracked">${thEsc(thError)}</p>` : '') + peaNote + untracked
    + (people.length && thData.plan ? thBoardHtml(people, thData.plan) : '')
    + (people.length ? `<ul class="th-people">${people.map(thPersonHtml).join('')}</ul>` : '')
    + `<details class="th-how"><summary>How the hours are counted</summary>
        <p>Where: the spot Set Ups shows them on at the end of each day. When: their shift on the schedule from HotSchedules. A spot gets the part of the shift inside its daypart; opening and closing time counts at the first and last daypart's spot. Two spots in one daypart share it.</p>
        <p>Day 1 is the hire date in Our Team, or their first shift on the schedule if that came first (up to two weeks before). Someone “In training” on the schedule with no hire date starts from their first shift.</p>
        <p>It’s scheduled time, breaks included, not clocked time. A swap or a move nobody put on Set Ups isn’t seen, and a day without a set up has no hours.</p>
        <p>The plan: one position a week, each new hire with their own rotation (Change plan on their card; until then the default order). Weeks are the store’s calendar weeks, Week 1 the one their first shift falls in (a hire date with no shifts that week, such as orientation, doesn’t start the plan), and then they move on to the next position. Drinks 1/3 and Drinks 2 are separate weeks; Strengthen weakest is the flex week, picked at the Week 5 touchpoint, and counts any shift until it’s picked. Behind on a position? Add it again to extend it a week. What counts is the shifts they worked on that week’s position: a week that ended with at least one is done, a week that ended with none is missed. Shifts that week on other positions show under it (“+1 Host”) but don’t count toward the week. “1 of 3” is the shifts on the week’s position out of the shifts they were scheduled for that week: the days they worked, the days they came off the roster as a call-in, no-show, sent home or left early (a shift swap or a mistake isn’t counted), and the days still to come on the schedule. A shift on the schedule with no spot on Set Ups counts as scheduled but not toward the position. The PEA under a week is their last one on that position by the end of that week.</p>
        <p>A PEA each shift: a shift is a finished day Set Ups had them on a spot (a day only on the schedule, or one they came off the roster as a call-in, no-show, sent home or left early, isn’t counted unless a PEA was given that day). It has its PEA when Levelset has a rating of them dated that day (store time; one given before 4 AM counts for the close the night before), on any position. The PEAs are read from Levelset when the page loads. Only finished days count, so today’s shift shows tomorrow. Their name is matched to Levelset the way the rest of the hub matches it (a link made in Name Matching, the same name, or one close match), so a PEA is never put on the wrong person.</p>
        <p>Days from before mid-November 2026, when the hub began keeping these, kept only the spots and not the shifts, so they count the whole daypart and are marked “est.”</p>
      </details>`;
}

document.addEventListener('change', e => {
  const sel = e.target.closest && e.target.closest('[data-th-ed-week]');
  if(sel && thEdit) thEdit.weeks[+sel.getAttribute('data-th-ed-week')] = sel.value;
});

document.addEventListener('click', e => {
  if(e.target.closest('[data-th-refresh]')) thLoad(true);
  const ed = e.target.closest('[data-th-edit]');
  if(ed && thData){
    const p = (thData.people || []).find(x => x.name === ed.getAttribute('data-th-edit'));
    if(p) thEdit = {name: p.name, side: p.side, weeks: p.plan.map(w => w.position), saving: false, error: ''};
    thRender();
    return;
  }
  if(thEdit){
    const sd = e.target.closest('[data-th-ed-side]');
    if(sd && sd.getAttribute('data-th-ed-side') !== thEdit.side){
      thEdit.side = sd.getAttribute('data-th-ed-side');
      thEdit.weeks = [...(thData.plan.positions[thEdit.side] || [])];
      return thRender();
    }
    if(e.target.closest('[data-th-ed-add]')){
      thEdit.weeks.push(thEdit.weeks[thEdit.weeks.length - 1]);
      return thRender();
    }
    const drop = e.target.closest('[data-th-ed-drop]');
    if(drop){
      thEdit.weeks.splice(+drop.getAttribute('data-th-ed-drop'), 1);
      return thRender();
    }
    if(e.target.closest('[data-th-ed-cancel]')){ thEdit = null; return thRender(); }
    if(e.target.closest('[data-th-ed-save]')) return thSavePlan({name: thEdit.name, side: thEdit.side, weeks: thEdit.weeks});
    if(e.target.closest('[data-th-ed-reset]')) return thSavePlan({name: thEdit.name, reset: true});
  }
  const row = e.target.closest('[data-th-open]');
  if(row){
    const card = document.getElementById(row.getAttribute('data-th-open'));
    if(card){
      card.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
      card.classList.remove('is-picked'); void card.offsetWidth; card.classList.add('is-picked');
    }
  }
});
