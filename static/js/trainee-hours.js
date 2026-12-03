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
// The six-week plan (Tim, Dec 2 2026: "a clear, easy to read schedule with
// what positions new hires are assigned to and have already completed", for
// 15-20 new hires at once). Above the cards, one board a side: a row a new
// hire, a column a week, the week's position in the header (the same order
// for everyone, TRAINING_PLAN in trainee_hours.py). Weeks are calendar weeks
// from Day 1 and count true shifts worked, not hours (Tim). A cell is green
// once its week has ended with the position worked, ink while its week runs,
// red when its week ended without a shift there, pale ahead. Under a week is
// their PEA on that position at the end of it (Tim: "so leaders dont just
// see a checkmark"), tinted by Levelset's tier. Anyone with a missed week
// comes first; a row opens their card.

const TH_FRESH_MS = 60 * 1000;
const TH_CORE = {
  foh: ['iPOS', 'Bagging', 'Drinks 1/3', 'Drinks 2', 'OMD', 'Host', 'Runner'],
  boh: ['Breader', 'Primary', 'Secondary', 'Machines', 'Fries', 'Prep']
};
const TH_SIDE_LABEL = {foh: 'Front of house', boh: 'Kitchen'};

let thData = null, thAt = 0, thLoading = false, thError = '';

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

const TH_SHORT = {'Drinks 1/3': 'D 1/3', 'Drinks 2': 'D 2', 'Bagging': 'Bag', 'Primary': 'Prim', 'Secondary': 'Sec', 'Machines': 'Mach', 'Breader': 'Brdr'};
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
    return `<small class="th-off">${n} ${thEsc(m.length === 1 ? TH_MISSED_SHORT[m[0][0]] || m[0][0] : 'missed')}</small>`;
  }
  if((w.elsewhere || []).length) return thElsewhere(w);
  if(w.notPlaced) return `<small class="th-off">${w.notPlaced} no spot</small>`;
  return '';
}
function thCellLabel(w){
  if(w.status === 'done') return `${w.pea ? thPea(w.pea) : `<span class="th-ok">${TH_CHECK}</span>`}<small>${w.shifts} ${thOf(w)}</small>${thWhy(w)}`;
  if(w.status === 'behind') return `<b>0</b><small>${w.scheduled ? `of ${w.scheduled}` : 'none sched.'}</small>${thWhy(w)}`;
  if(w.status === 'now') return `<b>${w.shifts}</b><small>${thOf(w)}</small>${w.pea ? thPea(w.pea) : ''}${thWhy(w)}`;
  return w.scheduled ? `<small class="th-sched"><b>${w.scheduled}</b>sched.</small>` : '';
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

function thBoardHtml(people, plan){
  return ['foh', 'boh'].map(side => {
    const mine = people.filter(p => p.side === side && p.plan && p.plan.length);
    if(!mine.length) return '';
    mine.sort((a, b) => (b.behind - a.behind) || (b.day - a.day) || a.name.localeCompare(b.name));
    const head = (plan.positions[side] || []).map((pos, i) => `<th scope="col"><small>Wk ${i + 1}</small>${thEsc(thShort(pos))}</th>`).join('');
    const rows = mine.map(p => `<tr data-th-open="${thEsc(thId(p.name))}" class="${p.behind ? 'is-behind' : ''}">
        <th scope="row"><span class="th-b-name">${thEsc(p.name)}</span><small>Day ${p.day}${p.week > plan.weeks ? ' · plan done' : ''}</small></th>
        ${p.plan.map(w => `<td class="th-cell is-${w.status}" aria-label="Week ${w.week}, ${thEsc(w.position)}: ${TH_STATUS[w.status]}${w.status === 'next' ? '' : `, ${thShifts(w.shifts)} on it`}${thWeekDetail(w) ? `, ${thEsc(thWeekDetail(w))}` : ''}${w.pea ? `, PEA ${w.pea.score.toFixed(2)}` : ''}">${thCellLabel(w)}</td>`).join('')}
      </tr>`).join('');
    const behind = mine.filter(p => p.behind).length;
    return `<section class="th-board">
      <div class="th-board-k"><span>${TH_SIDE_LABEL[side]}</span><span>${thPlural(mine.length, 'new hire')}${behind ? ` · <b>${behind} with a missed week</b>` : ''}</span></div>
      <div class="th-board-scroll"><table class="th-grid"><thead><tr><th scope="col" class="th-b-who">Six weeks</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    </section>`;
  }).join('') + `<p class="th-legend"><span class="th-cell is-done"></span>Done · PEA at the end of its week <span class="th-cell is-now"></span>This week <span class="th-cell is-behind"></span>Missed <span class="th-cell is-next"></span>Coming up</p>`;
}

function thPlanHtml(p){
  if(!p.plan || !p.plan.length) return '';
  return `<div class="th-side"><div class="th-side-k">Training plan · Week ${Math.min(p.week, 6)} of 6</div>
    <ol class="th-plan">${p.plan.map(w => `<li class="is-${w.status}">
      <span class="th-plan-wk">Wk ${w.week}</span>
      <span class="th-plan-pos">${thEsc(w.position)}</span>
      <span class="th-plan-st">${TH_STATUS[w.status]}${w.status === 'next' ? '' : `<small>${thShifts(w.shifts)}${w.minutes ? ` · ${thHours(w.minutes)}` : ''}</small>`}</span>
      <span class="th-plan-pea">${w.pea ? `${thPea(w.pea)}<small>${thEsc(w.pea.label)}</small>` : (w.status === 'next' ? '' : '<small>No PEA</small>')}</span>
      ${thWeekDetail(w) ? `<span class="th-plan-why">${thEsc(thWeekDetail(w))}</span>` : ''}
    </li>`).join('')}</ol></div>`;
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
      <div><button type="button" class="th-back" data-launch-go="talent">‹ Talent</button><h2 class="th-title">New Hires</h2><p class="th-sub">Their six-week plan, and hours at each position in their first 60 days</p></div>
      <button type="button" class="th-refresh" data-th-refresh ${thLoading ? 'disabled' : ''}>${thLoading ? 'Loading…' : 'Refresh'}</button>
    </div>`;
  if(!thData){
    root.innerHTML = head + `<div class="th-banner ${thError ? 'is-bad' : 'is-loading'}"><span class="th-k">New hires</span><b>${thEsc(thError || 'Counting the hours…')}</b></div>`;
    return;
  }
  const people = thData.people || [];
  const total = people.reduce((s, p) => s + p.minutes, 0);
  const behindAll = people.filter(p => p.behind).length;
  const banner = `<div class="th-banner">
      <span class="th-k">In their first 60 days</span>
      <b>${people.length}</b>
      <span>${people.length ? (behindAll ? `${thPlural(behindAll, 'new hire')} with a missed week on the six-week plan · ` : 'Everyone on track with the six-week plan · ') + `${thHours(total)} at their positions so far` : 'Nobody’s hire date in Our Team is inside the last 60 days.'}</span>
    </div>`;
  const untracked = (thData.untracked || []).length
    ? `<p class="th-untracked"><b>No hire date to count from:</b> ${thEsc(thData.untracked.join(', '))}. They’re “In training” on the schedule; add a hire date in Our Team and their hours show here.</p>` : '';
  root.innerHTML = head + banner + (thError ? `<p class="th-untracked">${thEsc(thError)}</p>` : '') + untracked
    + (people.length && thData.plan ? thBoardHtml(people, thData.plan) : '')
    + (people.length ? `<ul class="th-people">${people.map(thPersonHtml).join('')}</ul>` : '')
    + `<details class="th-how"><summary>How the hours are counted</summary>
        <p>Where: the spot Set Ups shows them on at the end of each day. When: their shift on the schedule from HotSchedules. A spot gets the part of the shift inside its daypart; opening and closing time counts at the first and last daypart's spot. Two spots in one daypart share it.</p>
        <p>Day 1 is the hire date in Our Team, or their first shift on the schedule if that came first (up to two weeks before). Someone “In training” on the schedule with no hire date starts from their first shift.</p>
        <p>It’s scheduled time, breaks included, not clocked time. A swap or a move nobody put on Set Ups isn’t seen, and a day without a set up has no hours.</p>
        <p>The plan: one position a week from Day 1, the same order for everyone, 3H Week alongside Week 1. Each week is a calendar week from Day 1, and then they move on to the next position. What counts is the shifts they worked on that week’s position: a week that ended with at least one is done, a week that ended with none is missed. Shifts that week on other positions show under it (“+1 Host”) but don’t count toward the week. “1 of 3” is the shifts on the week’s position out of the shifts they were scheduled for that week: the days they worked, the days they came off the roster as a call-in, no-show, sent home or left early (a shift swap or a mistake isn’t counted), and the days still to come on the schedule. A shift on the schedule with no spot on Set Ups counts as scheduled but not toward the position. The PEA under a week is their last one on that position by the end of that week.</p>
        <p>Days from before mid-November 2026, when the hub began keeping these, kept only the spots and not the shifts, so they count the whole daypart and are marked “est.”</p>
      </details>`;
}

document.addEventListener('click', e => {
  if(e.target.closest('[data-th-refresh]')) thLoad(true);
  const row = e.target.closest('[data-th-open]');
  if(row){
    const card = document.getElementById(row.getAttribute('data-th-open'));
    if(card){
      card.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
      card.classList.remove('is-picked'); void card.offsetWidth; card.classList.add('is-picked');
    }
  }
});
