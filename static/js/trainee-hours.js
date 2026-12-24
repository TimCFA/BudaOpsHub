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
const thPlanOpen = new Set();   // whose training plan is unfolded
let thEdit = null;   // {name, side, weeks, saving, error} while a plan is being changed
// A row a new hire, open on a tap, and a find box (Tim, Dec 17 2026: "make
// each team member a dropdown option ... there's a lot of info on that page
// when we have multiple new hires. Also a search for team member option on
// that page, we will have like 20 people"). Kept in memory for the visit.
const thOpen = new Set();   // whose card is open
let thFind = '';            // what is typed in Find a new hire

// Progress the hub's one way (Tim, Dec 14 2026, "By job"; "Progress: rings
// and bold bars" in theme-cfa.css): a ring for how much is done, a bold bar
// to compare positions.
function thRing(part, tone, inner, cls){
  const pct = Math.round(Math.max(0, Math.min(1, part || 0)) * 100);
  return `<span class="hub-ring is-sm${tone ? ' ' + tone : ''}${cls ? ' ' + cls : ''}" style="--p:${pct}" aria-hidden="true"><b>${inner || ''}</b></span>`;
}
function thMeter(pct, label){
  return `<span class="hub-meter is-sm th-track${pct < 30 ? ' is-low' : ''}" style="--p:${pct}" aria-hidden="true"><i style="width:${pct}%"></i><b>${thEsc(label)}</b></span>`;
}
function thShown(){ return typeof hcTalentFull === 'function' && hcTalentFull(); }   // a Talent Leader too (Dec 11 2026)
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
        ${thMeter(Math.max(4, Math.round(x.minutes / max * 100)), thHours(x.minutes))}
        <span class="th-pos-val"><small>${thPlural(x.days, 'shift')}${x.estMinutes ? ' · est.' : ''}</small></span>
      </li>`);
    const gaps = TH_CORE[side].filter(pos => !have.has(pos));
    return `<div class="th-side">
      ${sides.length > 1 ? `<div class="th-side-k">${TH_SIDE_LABEL[side]}</div>` : ''}
      <ul class="th-pos-list">${rows.join('')}</ul>
      ${gaps.length ? `<p class="th-gaps"><span>Not yet</span> ${gaps.map(g => `<em>${thEsc(g)}</em>`).join('')}</p>` : ''}
    </div>`;
  }).join('');
}

function thDaysHtml(p){
  if(!p.days.length) return '';
  const line = d => d.positions.map(x => `${x.position || 'Not on Set Ups'} ${thHours(x.minutes)}`).join(' · ');
  return `<details class="th-days th-fold"><summary>Day by day</summary><ol>${p.days.map(d => `<li>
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
const TH_BACK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const TH_X = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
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
// Every PEA received since Day 1, today's too (more than one a shift counts
// each); an older server without the count falls back to the shifts' PEAs.
const thPeaGot = p => p.peaReceived ? p.peaReceived.total
  : (p.peaShifts || []).reduce((n, x) => n + x.peas.length, 0);
function thPeaGotHtml(p){
  const r = p.peaReceived;
  if(!r || !r.total) return '';
  return `<div class="ro-eyebrow">PEAs received</div><p class="th-ps-got"><b>${thPlural(r.total, 'PEA')} in all</b>${
    r.positions.map(([pos, n]) => ` <span>${thEsc(pos)} ${n}</span>`).join('')}</p>`;
}
const thWorked = x => x.worked.length ? x.worked.join(', ') : 'Not on Set Ups';
// Each PEA given that day with its score and the rater's note (Tim, Dec 17
// 2026: "can it attach the score and notes from the PEA as well?"): the
// score as the board's tier chip, the position and who gave it, the time,
// then the note as written. Notes come only to those My PEAs lets read
// them (Trainers and up, never their own; app.py _new_hire_peas); a long
// one folds past TH_NOTE_FOLD characters.
const TH_NOTE_FOLD = 180;
function thPeaNoteHtml(note){
  const t = String(note || '').trim();
  if(!t) return '';
  if(t.length <= TH_NOTE_FOLD) return `<p class="th-pea-note">${thEsc(t)}</p>`;
  const cut = t.slice(0, TH_NOTE_FOLD).replace(/\s+\S*$/, '');
  return `<details class="th-pea-note is-long"><summary><span>${thEsc(cut)}…</span><b>Read all</b></summary><p>${thEsc(t)}</p></details>`;
}
function thPeaGivenHtml(x){
  return x.peas.map(e => `<span class="th-pea-given">
      <span class="th-pea-head">${typeof e.score === 'number' ? `<span class="th-pea is-${thEsc(e.tier)}" title="${thEsc(e.label)}">${e.score.toFixed(2)}</span>` : TH_CHECK}<b>${thEsc(e.position)}${e.by ? ` · ${thEsc(e.by)}` : ''}</b></span>
      ${e.label || e.at ? `<small>${thEsc([e.label, thClock(e.at)].filter(Boolean).join(' · '))}</small>` : ''}
      ${thPeaNoteHtml(e.note)}
    </span>`).join('') + (x.peas.some(e => !x.worked.includes(e.position)) ? `<small>Worked ${thEsc(thWorked(x))}</small>` : '');
}
function thClock(at){
  const [h, m] = String(at || '').split(':').map(Number);
  return isNaN(h) ? '' : `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
// Days not counted (Tim, Dec 3 2026: two days he didn't work read as
// missing): on the schedule with no spot on Set Ups, or off the roster.
const TH_SKIP = {nospot: 'on the schedule, no spot on Set Ups', off: 'came off the roster'};
function thPeaSkippedHtml(p){
  const s = p.peaSkipped || [];
  if(!s.length) return '';
  return `<details class="th-fold"><summary>${thPlural(s.length, 'day')} not counted</summary><ol class="th-peas-list">${s.map(x => `<li>
      <span class="th-day-k">${thEsc(thDate(x.date, true))}<small>Day ${x.day}</small></span>
      <span class="th-day-v">${thEsc(TH_SKIP[x.skip] || x.skip)}</span></li>`).join('')}</ol></details>`;
}
// A PEA each shift, in the order the eye wants it (Tim, Dec 4 2026: "easy
// for the human eye to decipher quickly"): the count is the tile at the top
// of the card; here are the days that still need one, newest first, three
// in sight and the rest folded; the days that have one and the days not
// counted fold under them.
const TH_MISS_SHOWN = 3;
function thPeaShiftsHtml(p){
  if(!thHasPeaCheck(p)) return '';
  const list = p.peaShifts, total = list.length;
  const missing = list.filter(x => !x.peas.length), had = list.filter(x => x.peas.length);
  const missRow = x => `<li>
      <span class="th-day-k">${thEsc(thDate(x.date, true))}<small>Day ${x.day}</small></span>
      <span class="th-day-v"><b>No PEA</b><small>${thEsc(thWorked(x))} · ${thEsc(thTrainerLine(x))}</small></span></li>`;
  const head = missing.length
    ? `<div class="th-sec-k is-bad">${thPlural(missing.length, 'shift')} without a PEA</div>`
    : '<div class="th-sec-k">PEA each shift</div>';
  const body = !total ? '<p class="th-none">No finished shifts on Set Ups yet.</p>'
    : !missing.length ? `<p class="th-allgood">${TH_CHECK} Every shift has a PEA</p>`
    : `<ol class="th-peas-list is-missing" aria-label="Shifts without a PEA">${missing.slice(0, TH_MISS_SHOWN).map(missRow).join('')}</ol>
      ${missing.length > TH_MISS_SHOWN ? `<details class="th-fold is-bad"><summary>${missing.length - TH_MISS_SHOWN} more without a PEA</summary><ol class="th-peas-list is-missing">${missing.slice(TH_MISS_SHOWN).map(missRow).join('')}</ol></details>` : ''}`;
  return `<section class="th-sec th-peas">${head}
    ${p.peaName ? '' : `<p class="th-peas-note">No PEA in Levelset under “${thEsc(p.name)}” yet. If they’ve had one, Levelset spells their name differently: link it in Manage → Levelset → Name Matching.</p>`}
    ${body}
    ${had.length ? `<details class="th-fold"><summary>${thPlural(had.length, 'shift')} with a PEA</summary><ol class="th-peas-list">${had.map(x => `<li>
        <span class="th-day-k">${thEsc(thDate(x.date, true))}<small>Day ${x.day}</small></span>
        <span class="th-day-v">${thPeaGivenHtml(x)}</span></li>`).join('')}</ol></details>` : ''}
    ${thPeaSkippedHtml(p)}
  </section>`;
}

// ----- The PEA days, on a sheet (Tim, Dec 6 2026: "click on that little
// card and see a visual on which day's were completed or missed and which
// trainer missed submitting a pea") -----
// The PEAs tile opens it. Every day from Day 1 through yesterday on a
// calendar, Monday to Sunday: green with a PEA, red without, grey when the
// day isn't counted (on the schedule with no spot, or off the roster), pale
// when they weren't on. A tap on a day says what happened; under it, each
// trainer Set Ups paired them with and how many of those shifts have no PEA,
// then the days without one. The trainer is Set Ups' pairing (the day's
// pick, else the standing trainer when they worked that side that day), kept
// for good by the server; a day nobody was paired says so. Nothing here is
// new data beyond that: the days are the card's own.
let thPeaSheet = null;   // {name, pick: date}

function thTrainerLine(x){
  const t = x.trainers || [];
  return t.length ? `Trainer: ${t.join(' & ')}` : 'No trainer paired on Set Ups';
}
function thIsoAdd(iso, n){
  const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// {date: {state, x}}: 'pea', 'miss', 'skip'; anything else wasn't a shift.
function thPeaDays(p){
  const by = {};
  (p.peaShifts || []).forEach(x => { by[x.date] = {state: x.peas.length ? 'pea' : 'miss', x}; });
  (p.peaSkipped || []).forEach(x => { if(!by[x.date]) by[x.date] = {state: 'skip', x}; });
  return by;
}
function thDayOne(p){
  const d = (p.days || [])[0] || (p.peaShifts || [])[0];
  return d ? thIsoAdd(d.date, 1 - d.day) : '';
}
// Each trainer and the shifts they had with them: [{name, shifts, missing}],
// the most missing first; shifts with nobody paired at the end.
function thTrainerTally(p){
  const out = [];
  let none = 0, noneMissing = 0;
  (p.peaShifts || []).forEach(x => {
    const t = x.trainers || [];
    if(!t.length){ none++; if(!x.peas.length) noneMissing++; return; }
    t.forEach(n => {
      let row = out.find(r => r.name.toLowerCase() === n.toLowerCase());
      if(!row){ row = {name: n, shifts: 0, missing: 0}; out.push(row); }
      row.shifts++;
      if(!x.peas.length) row.missing++;
    });
  });
  out.sort((a, b) => (b.missing - a.missing) || (b.shifts - a.shifts) || a.name.localeCompare(b.name));
  return {rows: out, none, noneMissing};
}

const TH_PEA_STATE = {pea: 'PEA given', miss: 'No PEA', skip: 'Not counted'};
function thPeaCalHtml(p, pick){
  const one = thDayOne(p), through = thData.through || '';
  if(!one || !through) return '';
  const by = thPeaDays(p);
  const dow = (new Date(one + 'T12:00').getDay() + 6) % 7;   // Monday first
  const end = new Date(through + 'T12:00'), endDow = (end.getDay() + 6) % 7;
  let d = thIsoAdd(one, -dow);
  const last = thIsoAdd(through, 6 - endDow);
  const cells = [];
  for(; d <= last; d = thIsoAdd(d, 1)){
    const n = +d.slice(8), got = by[d];
    if(d < one || d > through){ cells.push(`<span class="th-cal-d is-out" aria-hidden="true"><b>${n}</b></span>`); continue; }
    const state = got ? got.state : 'none';
    const label = `${thDate(d, true)}: ${got ? TH_PEA_STATE[state] : 'not on'}`;
    const mark = state === 'pea' ? TH_CHECK : state === 'miss' ? TH_ICON.behind : '';
    cells.push(got
      ? `<button type="button" class="th-cal-d is-${state}${pick === d ? ' is-pick' : ''}" data-th-peaday="${d}" aria-label="${thEsc(label)}" aria-pressed="${pick === d}"><b>${n}</b><i>${mark}</i></button>`
      : `<span class="th-cal-d is-none" aria-label="${thEsc(label)}"><b>${n}</b></span>`);
  }
  const months = [...new Set([one, through].map(x => new Date(x + 'T12:00').toLocaleDateString('en-US', {month: 'long'})))].join(' – ');
  return `<div class="th-cal">
    <div class="th-cal-k">${thEsc(months)}</div>
    <div class="th-cal-grid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(x => `<span class="th-cal-h" aria-hidden="true">${x}</span>`).join('')}${cells.join('')}</div>
    <p class="th-cal-legend"><span><i class="is-pea"></i>PEA</span><span><i class="is-miss"></i>No PEA</span><span><i class="is-skip"></i>Not counted</span><span><i class="is-none"></i>Not on</span></p>
  </div>`;
}
function thPeaDayHtml(p, date){
  const got = thPeaDays(p)[date];
  if(!got) return '';
  const x = got.x;
  const head = `<span class="th-pd-k">${thEsc(thDate(date, true))} · Day ${x.day}</span>`;
  if(got.state === 'skip') return `<div class="th-pd is-skip">${head}<b>Not counted</b><small>${thEsc(TH_SKIP[x.skip] || x.skip)}</small></div>`;
  if(got.state === 'pea') return `<div class="th-pd is-pea">${head}${thPeaGivenHtml(x)}
    ${(x.trainers || []).length ? `<small>${thEsc(thTrainerLine(x))}</small>` : ''}</div>`;
  return `<div class="th-pd is-miss">${head}<b>No PEA · ${thEsc(thTrainerLine(x))}</b><small>Worked ${thEsc(thWorked(x))}</small></div>`;
}
function thPeaSheetHtml(p){
  const total = p.peaShifts.length, done = total - p.peaMissing;
  const missing = p.peaShifts.filter(x => !x.peas.length);
  const pick = thPeaSheet.pick;
  const tally = thTrainerTally(p);
  const trainerRows = tally.rows.map(r => `<li class="${r.missing ? 'is-bad' : ''}">
      <span class="th-ps-init" aria-hidden="true">${thEsc(thInitials(r.name))}</span>
      <span class="th-ps-who"><b>${thEsc(r.name)}</b><small>${thPlural(r.shifts, 'shift')} training them</small></span>
      <span class="th-ps-n">${r.missing ? `${r.missing} without a PEA` : `${TH_CHECK} Every one`}</span></li>`).join('')
    + (tally.none ? `<li class="is-none">
      <span class="th-ps-init" aria-hidden="true">–</span>
      <span class="th-ps-who"><b>No trainer paired</b><small>${thPlural(tally.none, 'shift')} with nobody paired on Set Ups</small></span>
      <span class="th-ps-n">${tally.noneMissing ? `${tally.noneMissing} without a PEA` : `${TH_CHECK} Every one`}</span></li>` : '');
  return `<div class="th-ps-head">
      <span class="ro-initials" aria-hidden="true">${thEsc(thInitials(p.name))}</span>
      <div><h2 class="th-ps-title">${thEsc(p.name)}</h2><div class="th-ps-when">Day ${p.day} · ${thPlural(thPeaGot(p), 'PEA')} received · on ${done} of ${thPlural(total, 'shift')}</div></div>
      <button type="button" class="th-ps-x" data-th-peas-close aria-label="Close">${TH_X}</button>
    </div>
    <div class="th-ps-banner ${p.peaMissing ? 'is-bad' : 'is-good'}"><b>${p.peaMissing ? thPlural(p.peaMissing, 'shift') + ' without a PEA' : 'A PEA every shift'}</b>${thRing(done / Math.max(total, 1), p.peaMissing ? '' : 'is-good', `${done}<small>/${total}</small>`)}</div>
    ${thPeaGotHtml(p)}
    ${thPeaCalHtml(p, pick)}
    <div class="th-ps-day" aria-live="polite">${pick ? thPeaDayHtml(p, pick) : '<p class="th-ps-hint">Tap a day to see what happened.</p>'}</div>
    ${p.peaShifts.length ? `<div class="ro-eyebrow">Who was training them</div><ul class="th-ps-trainers">${trainerRows}</ul>` : ''}
    ${missing.length ? `<div class="ro-eyebrow">Days without a PEA</div><ol class="th-peas-list is-missing">${missing.map(x => `<li>
      <span class="th-day-k">${thEsc(thDate(x.date, true))}<small>Day ${x.day}</small></span>
      <span class="th-day-v"><b>${thEsc(thTrainerLine(x))}</b><small>Worked ${thEsc(thWorked(x))}</small></span></li>`).join('')}</ol>` : ''}
    <p class="th-ps-foot">The trainer is who Set Ups paired them with that day . A PEA from anyone that day counts.</p>`;
}
function thPeaSheetDraw(){
  const el = document.getElementById('thPeaModal');
  const p = thPeaSheet && thData && (thData.people || []).find(x => x.name === thPeaSheet.name);
  if(!el) return;
  if(!p || !thHasPeaCheck(p)){ thPeaSheetClose(); return; }
  el.querySelector('.sheet').innerHTML = thPeaSheetHtml(p);
}
function thPeaSheetOpen(name){
  const p = thData && (thData.people || []).find(x => x.name === name);
  if(!p || !thHasPeaCheck(p)) return;
  const miss = p.peaShifts.find(x => !x.peas.length);   // newest without a PEA
  thPeaSheet = {name, pick: miss ? miss.date : ''};
  let el = document.getElementById('thPeaModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay ro-overlay th-ps-overlay';
    el.id = 'thPeaModal';
    el.innerHTML = '<div class="sheet ro-sheet th-ps-sheet" role="dialog" aria-modal="true" aria-label="PEA days"></div>';
    el.addEventListener('click', e => { if(e.target === el) thPeaSheetClose(); });
    document.body.appendChild(el);
  }
  thPeaSheetDraw();
  el.classList.add('active');
}
function thPeaSheetClose(){
  const el = document.getElementById('thPeaModal');
  if(el) el.classList.remove('active');
  thPeaSheet = null;
}
document.addEventListener('keydown', e => { if(e.key === 'Escape' && thPeaSheet) thPeaSheetClose(); });
document.addEventListener('click', e => {
  const open = e.target.closest('[data-th-peas]');
  if(open){ thPeaSheetOpen(open.getAttribute('data-th-peas')); return; }
  if(!e.target.closest('#thPeaModal') || !thPeaSheet) return;
  if(e.target.closest('[data-th-peas-close]')) return thPeaSheetClose();
  const day = e.target.closest('[data-th-peaday]');
  if(day){ thPeaSheet.pick = day.getAttribute('data-th-peaday'); thPeaSheetDraw(); }
});

function thBoardHtml(people, plan){
  return ['foh', 'boh'].map(side => {
    const mine = people.filter(p => p.side === side && p.plan && p.plan.length);
    if(!mine.length) return '';
    mine.sort((a, b) => (b.behind - a.behind) || (b.day - a.day) || a.name.localeCompare(b.name));
    const cols = Math.max(...mine.map(p => p.plan.length));
    const head = Array.from({length: cols}, (_, i) => `<th scope="col">Wk ${i + 1}</th>`).join('');
    const rows = mine.map(p => `<tr data-th-open="${thEsc(thId(p.name))}" data-th-name="${thEsc(thFold(p.name))}" class="${p.behind ? 'is-behind' : ''}">
        <th scope="row"><span class="th-b-name">${thEsc(p.name)}</span><small>Day ${p.day}${p.week > p.plan.length ? ' · plan done' : ''}</small>${thPeaMissLine(p)}</th>
        ${p.plan.map(w => `<td class="th-cell is-${w.status}" aria-label="Week ${w.week}, ${thEsc(w.position)}: ${TH_STATUS[w.status]}${w.status === 'next' ? '' : `, ${thShifts(w.shifts)} on it`}${thWeekDetail(w) ? `, ${thEsc(thWeekDetail(w))}` : ''}${w.pea ? `, PEA ${w.pea.score.toFixed(2)}` : ''}">${thCellLabel(w)}</td>`).join('')}
        ${'<td></td>'.repeat(cols - p.plan.length)}
      </tr>`).join('');
    const behind = mine.filter(p => p.behind).length;
    return `<section class="th-board">
      <div class="th-board-k"><span>${TH_SIDE_LABEL[side]}</span><span>${thPlural(mine.length, 'new hire')}${behind ? ` · <b>${behind} with a missed week</b>` : ''}</span></div>
      <div class="th-board-scroll"><table class="th-grid"><thead><tr><th scope="col" class="th-b-who">${cols} weeks</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    </section>`;
  }).join('') + `<p class="th-legend">${[['done', 'Done · PEA at the end of its week'], ['now', 'This week'], ['behind', 'Missed'], ['next', 'Coming up']].map(([k, l]) => `<span class="th-key"><span class="th-cell is-${k}"></span>${l}</span>`).join('')}</p>`;
}

// "Dec 1–5", "Dec 28–Jan 2": the store days of a plan week.
function thRange(a, b){
  const x = thDate(a), y = thDate(b);
  return x.split(' ')[0] === y.split(' ')[0] ? `${x}–${y.split(' ')[1]}` : `${x}–${y}`;
}

// ----- The person's card, read top to bottom (Tim, Dec 4 2026: "make it
// more intuitive and easy for the human eye to decipher quickly") -----
// 1. Who and one word on how the plan is going (On track / N missed weeks).
// 2. This week: the position in big type, its PEA, and the week's shifts as
//    a row of dots (on the position, elsewhere, no spot, missed, to come)
//    with one plain sentence under them.
// 3. Three numbers: weeks done, PEA each shift, hours.
// 4. What needs someone: the shifts without a PEA.
// 5. The plan, a line a week (the week's position first, its dates small).
// 6. Hours at each position; then what is folded (by day, notes).
// Nothing here is new data: every number is the one the server already sent.

const thMissedN = w => (w.missed || []).reduce((s, x) => s + x[1], 0);
// The week's scheduled shifts split so they add up: on the position, on
// other positions only, worked with no spot on Set Ups, came off the
// roster, still to come.
function thSplit(w){
  const missed = thMissedN(w), toCome = w.toCome || 0, nospot = w.notPlaced || 0, on = w.shifts || 0;
  const other = Math.max(0, (w.scheduled || 0) - on - nospot - missed - toCome);
  return {on, other, nospot, missed, toCome, total: Math.max(w.scheduled || 0, on + other + nospot + missed + toCome)};
}
// The same week in plain words: "2 on OMD · 1 no-show · 1 still to come".
function thWeekPlain(w, withOn){
  const s = thSplit(w), bits = [];
  if(withOn && s.on) bits.push(`${s.on} on ${w.flex ? 'the floor' : thEsc(w.position)}`);
  (w.elsewhere || []).forEach(x => bits.push(`${x[1]} on ${thEsc(x[0])}`));
  (w.missed || []).forEach(x => bits.push(`${x[1]} ${thEsc(TH_MISSED_SHORT[x[0]] || x[0])}`));
  if(s.nospot) bits.push(`${s.nospot} with no spot on Set Ups`);
  if(s.toCome) bits.push(`${s.toCome} still to come`);
  return bits.join(' · ');
}
function thDots(w){
  const s = thSplit(w);
  const dot = (n, cls) => `<i class="${cls}"></i>`.repeat(n);
  return `<span class="th-dots" aria-hidden="true">${dot(s.on, 'is-on')}${dot(s.other, 'is-other')}${dot(s.nospot, 'is-nospot')}${dot(s.missed, 'is-missed')}${dot(s.toCome, 'is-tocome')}</span>`;
}

function thPill(p){
  if(!p.plan || !p.plan.length) return '';
  if(p.behind) return `<span class="th-pill is-bad">${thPlural(p.behind, 'missed week')}</span>`;
  if(p.week > p.plan.length) return `<span class="th-pill is-good">${TH_CHECK} Plan done</span>`;
  return `<span class="th-pill is-good">On track</span>`;
}

function thNowHtml(p){
  if(!p.plan || !p.plan.length) return '';
  const w = p.plan.find(x => x.status === 'now');
  if(!w) return '';
  const s = thSplit(w);
  const pos = w.flex ? 'any position' : w.position;
  const head = s.total > s.on ? `${s.on} of ${thPlural(s.total, 'shift')}` : thPlural(s.on, 'shift');
  const rest = thWeekPlain(w, false);
  return `<div class="th-now">
    <div class="th-now-k">This week · Week ${w.week} of ${p.plan.length} · ${thEsc(thRange(w.from, w.to))}</div>
    <div class="th-now-row">
      <b class="th-now-pos">${thEsc(w.position)}</b>
      ${w.pea ? `<span class="th-now-pea">${thPea(w.pea)}<small>${thEsc(w.pea.label)}</small></span>` : ''}
    </div>
    ${s.total ? thDots(w) : ''}
    <p class="th-now-line"><b>${head} on ${thEsc(pos)}</b>${rest ? ` <span>· ${rest}</span>` : ''}</p>
  </div>`;
}

function thStatsHtml(p){
  const tiles = [];
  if(p.plan && p.plan.length){
    const done = p.plan.filter(w => w.status === 'done').length;
    tiles.push(`<div class="th-stat${p.behind ? ' is-bad' : ''}"><span class="th-stat-k">Weeks</span><b>${done}<small> of ${p.plan.length} done</small></b>
      <span class="th-stat-v">${p.behind ? `${p.behind} missed` : 'None missed'}</span></div>`);
  }
  if(thHasPeaCheck(p) && p.peaShifts.length){
    const total = p.peaShifts.length, done = total - p.peaMissing;
    // A tap opens the days, PEA or not, and who was training them (Tim, Dec 6 2026).
    // Missing PEAs keep the tile in the same shade as the others, never red
    // (Tim, Dec 9 2026: "I don't like it being red if we miss a single submission");
    // green still marks every shift covered.
    // The big number is every PEA they've received (Tim, Dec 18 2026: "track
    // how many PEAs total they have received"); the shifts covered sit under it.
    const got = thPeaGot(p);
    tiles.push(`<button type="button" class="th-stat is-tap${p.peaMissing ? '' : ' is-good'}" data-th-peas="${thEsc(p.name)}" aria-haspopup="dialog" aria-label="${thPlural(got, 'PEA')} received, on ${done} of ${total} shifts${p.peaMissing ? `, ${p.peaMissing} missing` : ''}. Show the days"><span class="th-stat-k">PEAs</span><b>${got}<small> received</small></b>
      <span class="th-stat-v">${p.peaMissing ? `On ${done} of ${total} shifts` : 'Every shift'}<span class="th-stat-go" aria-hidden="true">›</span></span>
      ${thRing(done / total, p.peaMissing ? '' : 'is-good', '', 'th-stat-ring')}</button>`);
  }
  tiles.push(`<div class="th-stat"><span class="th-stat-k">Hours</span><b>${thHours(p.minutes)}</b>
    <span class="th-stat-v">${thPlural(p.shifts, 'shift')}</span></div>`);
  return `<div class="th-stats">${tiles.join('')}</div>`;
}

const TH_ICON = {
  done: TH_CHECK,
  behind: '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>',
  now: '', next: ''
};
function thPlanHtml(p){
  if(thEdit && thEdit.name === p.name) return thEditHtml(p);
  if(!p.plan || !p.plan.length) return '';
  const right = w => {
    if(w.status === 'next') return w.scheduled ? `<small>${w.scheduled} scheduled</small>` : '';
    if(w.status === 'now') return '<em>This week</em>';
    const s = thSplit(w);
    const count = `<span>${s.total > s.on ? `${s.on} of ${s.total}` : thPlural(s.on, 'shift')}</span>`;
    return `${count}${w.pea ? thPea(w.pea) : ''}`;
  };
  const why = w => (w.status === 'done' || w.status === 'behind') ? thWeekPlain(w, false) : '';
  // Folded shut (Tim, Dec 4 2026: "make each of their training plans a
  // dropdown so it takes up less space"); This week above already says
  // where they are. Kept open across a redraw once someone opens it.
  const n = p.plan.length;
  return `<details class="th-sec th-plan-fold" data-th-plan="${thEsc(p.name)}"${thPlanOpen.has(p.name) ? ' open' : ''}>
    <summary><span class="th-sec-k">Training plan</span><span class="th-plan-sum">${p.week > n ? 'Done' : `Week ${p.week} of ${n}`}${p.ownPlan ? '' : ' · default order'}</span></summary>
    <div class="th-plan-k"><button type="button" class="th-plan-edit" data-th-edit="${thEsc(p.name)}">Change plan</button><button type="button" class="th-plan-edit" data-th-done="${thEsc(p.name)}">Done training</button></div>
    <ol class="th-plan">${p.plan.map(w => `<li class="is-${w.status}" aria-label="Week ${w.week}, ${thEsc(w.position)}: ${TH_STATUS[w.status]}">
      <span class="th-plan-ic" aria-hidden="true">${TH_ICON[w.status] || w.week}</span>
      <span class="th-plan-main"><span class="th-plan-pos">${thEsc(w.position)}</span><small>Wk ${w.week} · ${thEsc(thRange(w.from, w.to))}${w.status === 'behind' ? ' · <b>Missed</b>' : ''}${why(w) ? ` · ${why(w)}` : ''}</small></span>
      <span class="th-plan-st">${right(w)}</span>
    </li>`).join('')}</ol></details>`;
}

// Change plan: a position a week, from the side's choices (Drinks 1/3 and
// Drinks 2 are separate positions; Strengthen weakest is the flex week, picked at the
// Week 5 touchpoint). Behind on a position? Add it again ("Extend it a week").
function thEditHtml(p){
  const plan = thData.plan || {};
  const choices = [...((plan.choices || {})[thEdit.side] || []), plan.weakest || 'Strengthen weakest'];
  const picks = (cur, i) => `<div class="uo-choices" role="group" aria-label="Week ${i + 1}">${choices.map(c => `<button type="button" class="uo-choice${c === cur ? ' is-on' : ''}" aria-pressed="${c === cur}" data-th-ed-week="${i}" data-th-ed-pos="${thEsc(c)}">${thEsc(c)}</button>`).join('')}</div>`;
  const shift = (iso, n) => { const d = new Date(iso + 'T12:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dates = i => (p.plan[0] ? thRange(shift(p.plan[0].from, 7 * i), shift(p.plan[0].from, 7 * i + 5)) : '');
  return `<div class="th-side th-editor"><div class="th-side-k">Change ${thEsc(p.name.split(' ')[0])}’s plan</div>
    <div class="th-ed-side" role="group" aria-label="Side">${['foh', 'boh'].map(sd => `<button type="button" data-th-ed-side="${sd}" class="${thEdit.side === sd ? 'is-on' : ''}">${TH_SIDE_LABEL[sd]}</button>`).join('')}</div>
    <ol class="th-ed-weeks">${thEdit.weeks.map((w, i) => `<li>
      <span class="th-plan-wk">Wk ${i + 1}<small>${thEsc(dates(i))}</small></span>
      <button type="button" class="th-ed-pos" data-th-ed-open="${i}" aria-expanded="${thEdit.at === i}" aria-label="Week ${i + 1}: ${thEsc(w)}. Change it">${thEsc(w)}<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <button type="button" class="th-ed-x" data-th-ed-drop="${i}" aria-label="Take out week ${i + 1}" ${thEdit.weeks.length < 2 ? 'disabled' : ''}>${TH_X}</button>
      ${thEdit.at === i ? picks(w, i) : ''}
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
  const notes = [];
  if(p.noHireDate) notes.push('No hire date in Our Team, so Day 1 is their first shift on the schedule');
  if(p.unseen) notes.push('Not found on the schedule under this name. Check that their name in Our Team matches HotSchedules');
  if(p.beforeHire) notes.push(`Day 1 is their first shift on the schedule, ${thPlural(p.beforeHire, 'day')} before the hire date in Our Team`);
  if(p.afterHire) notes.push(`Day 1 is their first shift in the restaurant, ${thPlural(p.afterHire, 'day')} after the hire date`);
  if(p.notPlaced) notes.push(`${thHours(p.notPlaced)} on the schedule but not on a spot in Set Ups`);
  if(p.estMinutes) notes.push(`${thHours(p.estMinutes)} estimated from older set ups (the full daypart; their shift times weren’t kept then)`);
  // A name that can't be found on the schedule is a fix, so it stays in sight.
  const warn = p.unseen ? `<p class="th-peas-note">${thEsc(notes.find(n => n.startsWith('Not found')))}.</p>` : '';
  const open = thIsOpen(p);
  const top = `<button type="button" class="th-top" data-th-toggle="${thEsc(p.name)}" aria-expanded="${open}" aria-controls="${thEsc(thId(p.name))}-body">
      <span class="th-init" aria-hidden="true">${thEsc(thInitials(p.name))}</span>
      <span class="th-who">
        <span class="th-name">${thEsc(p.name)}</span>
        <span class="th-dayline"><span>Day ${p.day} of ${p.of} · ${TH_SIDE_LABEL[p.side] || ''}</span></span>
        ${open ? '' : thRowLine(p)}
      </span>
      ${thPill(p)}
      <span class="th-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
    </button>`;
  if(!open) return `<li class="th-person is-shut${p.behind ? ' is-behind' : ''}" id="${thEsc(thId(p.name))}" data-th-name="${thEsc(thFold(p.name))}">${top}</li>`;
  return `<li class="th-person is-open${p.behind ? ' is-behind' : ''}" id="${thEsc(thId(p.name))}" data-th-name="${thEsc(thFold(p.name))}">
    ${top}
    <div id="${thEsc(thId(p.name))}-body">
    ${warn}
    ${thNowHtml(p)}
    ${thStatsHtml(p)}
    <div class="th-body">
      <div class="th-col">${thPeaShiftsHtml(p)}${thPlanHtml(p)}</div>
      <div class="th-col">
        <section class="th-sec"><div class="th-sec-k">Hours at each position</div>${thPositionRows(p)}</section>
        ${notes.length ? `<details class="th-fold"><summary>${thPlural(notes.length, 'note')} on these hours</summary><ul class="th-notes">${notes.map(n => `<li>${thEsc(n)}</li>`).join('')}</ul></details>` : ''}
        ${thDaysHtml(p)}
      </div>
    </div>
    </div>
  </li>`;
}

// The shut row's one line: this week's position and how the PEAs stand.
function thRowLine(p){
  const w = (p.plan || []).find(x => x.status === 'now');
  const bits = [];
  if(w) bits.push(`This week: ${thEsc(w.position)}`);
  if(thHasPeaCheck(p) && p.peaShifts.length) bits.push(`${thPlural(thPeaGot(p), 'PEA')} received`,
    p.peaMissing ? `<em>${p.peaMissing} without a PEA</em>` : 'PEA every shift');
  return bits.length ? `<span class="th-rowline">${bits.join(' · ')}</span>` : '';
}
// One new hire on the page opens by itself; with more, each opens on a tap.
const thIsOpen = p => thOpen.has(p.name) || ((thData && thData.people) || []).length === 1;
const thFold = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Typing narrows the board and the cards in place, never redrawing the box.
// Every word typed, in any order, accents ignored. One left opens.
function thApplyFind(){
  const root = document.getElementById('newhiresRoot');
  if(!root) return;
  const words = thFold(thFind).split(/\s+/).filter(Boolean);
  const hit = el => words.every(w => (el.getAttribute('data-th-name') || '').includes(w));
  const cards = [...root.querySelectorAll('.th-person[data-th-name]')];
  cards.forEach(el => { el.hidden = !hit(el); });
  root.querySelectorAll('tr[data-th-name]').forEach(el => { el.hidden = !hit(el); });
  root.querySelectorAll('.th-board').forEach(b => { b.hidden = words.length > 0 && !b.querySelector('tr[data-th-name]:not([hidden])'); });
  const shown = cards.filter(el => !el.hidden);
  const none = root.querySelector('[data-th-find-none]');
  if(none){ none.hidden = !(words.length && !shown.length); none.textContent = `No new hire named “${thFind.trim()}”.`; }
  if(words.length && shown.length === 1){
    const p = (thData.people || []).find(x => thId(x.name) === shown[0].id);
    if(p && !thOpen.has(p.name)){ thOpen.add(p.name); thRedrawCard(p); }
  }
}
function thRedrawCard(p){
  const el = document.getElementById(thId(p.name));
  if(!el) return thRender();
  el.outerHTML = thPersonHtml(p);
}

function thRender(){
  const root = document.getElementById('newhiresRoot');
  if(!root) return;
  if(thPeaSheet) thShown() ? thPeaSheetDraw() : thPeaSheetClose();   // fresh data, or the person can't see the page now
  if(!thShown()){
    root.innerHTML = '<p class="th-none">For directors and the Admin Team.</p>';
    return;
  }
  const head = `<div class="th-head">
      <div><button type="button" class="tr-crumb" data-launch-go="talent">${TH_BACK}Talent</button><h2 class="th-title">New Hires</h2><p class="th-sub">Their training plan, and hours at each position in their first 60 days</p></div>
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
      <span>${people.length ? (behindAll ? `${thPlural(behindAll, 'new hire')} with a missed week on their training plan · ` : 'Everyone on track with their training plan · ') + `${thHours(total)} at their positions so far` + (noPea ? ` · ${thPlural(noPea, 'shift')} without a PEA` : '') : 'Nobody is in their first 60 days in the restaurant.'}</span>
    </div>`;
  const untracked = (thData.untracked || []).length
    ? `<p class="th-untracked"><b>No hire date to count from:</b> ${thEsc(thData.untracked.join(', '))}. They’re “In training” on the schedule; add a hire date in Our Team and their hours show here.</p>` : '';
  // Hired, not in the restaurant yet (Tim, Dec 17 2026: Day 1 is the first
  // shift, not the hire date): their first shift if the schedule has it.
  const starting = thData.starting || [];
  const startingHtml = starting.length
    ? `<p class="th-untracked"><b>Starting soon:</b> ${starting.map(x => `${thEsc(x.name)} (${x.firstShift ? `first shift ${thEsc(thDate(x.firstShift, true))}` : 'no shift on the schedule yet'})`).join(', ')}. Day 1 is their first shift, so their hours and training plan start then.${starting.some(x => !x.firstShift) ? ' Already working? Check that their name in Profiles matches the schedule.' : ''}</p>` : '';
  // Where the PEAs came from: Levelset itself, else the last sync.
  const peaNote = people.length && thData.peaSource === 'saved' ? '<p class="th-untracked">Levelset didn’t answer, so the PEAs here are from the last Levelset sync. A PEA given since may show as missing.</p>'
    : people.length && !thData.peaSource ? '<p class="th-untracked">The PEAs couldn’t be read, so no shift says whether it had one. Try Refresh in a minute.</p>' : '';
  const finding = document.activeElement && document.activeElement.matches && document.activeElement.matches('[data-th-find]');
  const find = people.length > 1 ? `<div class="th-find"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
      <input type="search" data-th-find value="${thEsc(thFind)}" placeholder="Find a new hire" aria-label="Find a new hire" autocomplete="off" enterkeyhint="search"></div>
      <p class="th-none" data-th-find-none hidden></p>` : '';
  root.innerHTML = head + banner + (thError ? `<p class="th-untracked">${thEsc(thError)}</p>` : '') + peaNote + startingHtml + untracked
    + find
    + (people.length && thData.plan ? thBoardHtml(people, thData.plan) : '')
    + (people.length ? `<ul class="th-people">${people.map(thPersonHtml).join('')}</ul>` : '')
    + `<details class="th-how"><summary>How the hours are counted</summary>
        <p>Where: the spot Set Ups shows them on at the end of each day. When: their shift on the schedule from HotSchedules. A spot gets the part of the shift inside its daypart; opening and closing time counts at the first and last daypart's spot. Two spots in one daypart share it.</p>
        <p>Day 1 is their first shift in the restaurant, not the hire date: someone hired a week before they start counts from that first shift (up to a month after the hire date, or two weeks before it). Until then they’re listed as Starting soon. Someone “In training” on the schedule with no hire date starts from their first shift too.</p>
        <p>It’s scheduled time, breaks included, not clocked time. A swap or a move nobody put on Set Ups isn’t seen, and a day without a set up has no hours.</p>
        <p>The plan: one position a week, each new hire with their own rotation (Change plan on their card; until then the default order). Weeks are the store’s calendar weeks, Week 1 the one their first shift falls in (a hire date with no shifts that week, such as orientation, doesn’t start the plan), and then they move on to the next position. Drinks 1/3 and Drinks 2 are separate weeks; Strengthen weakest is the flex week, picked at the Week 5 touchpoint, and counts any shift until it’s picked. Behind on a position? Add it again to extend it a week. What counts is the shifts they worked on that week’s position: a week that ended with at least one is done, a week that ended with none is missed. Shifts that week on other positions show under it (“+1 Host”) but don’t count toward the week. “1 of 3” is the shifts on the week’s position out of the shifts they were scheduled for that week: the days they worked, the days they came off the roster as a call-in, no-show, sent home or left early (a shift swap or a mistake isn’t counted), and the days still to come on the schedule. A shift on the schedule with no spot on Set Ups counts as scheduled but not toward the position. The PEA under a week is their last one on that position by the end of that week.</p>
        <p>A PEA each shift: a shift is a finished day Set Ups had them on a spot (a day only on the schedule, or one they came off the roster as a call-in, no-show, sent home or left early, isn’t counted unless a PEA was given that day). It has its PEA when Levelset has a rating of them dated that day (store time; one given before 4 AM counts for the close the night before), on any position. The PEAs are read from Levelset when the page loads. Only finished days count, so today’s shift shows tomorrow. Their name is matched to Levelset the way the rest of the hub matches it (a link made in Name Matching, the same name, or one close match), so a PEA is never put on the wrong person.</p>
        <p>Days from before mid-November 2026, when the hub began keeping these, kept only the spots and not the shifts, so they count the whole daypart and are marked “est.”</p>
      </details>`;
  thApplyFind();
  if(finding){ const box = root.querySelector('[data-th-find]'); if(box){ box.focus(); box.setSelectionRange(box.value.length, box.value.length); } }
}


document.addEventListener('toggle', e => {
  const d = e.target;
  if(!d || !d.matches || !d.matches('[data-th-plan]')) return;
  const name = d.getAttribute('data-th-plan');
  if(d.open) thPlanOpen.add(name); else thPlanOpen.delete(name);
}, true);

document.addEventListener('input', e => {
  if(!e.target.matches || !e.target.matches('[data-th-find]')) return;
  thFind = e.target.value;
  thApplyFind();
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
    const row = e.target.closest('[data-th-ed-open]'), pos = e.target.closest('[data-th-ed-pos]');
    if(row){ const i = +row.getAttribute('data-th-ed-open'); thEdit.at = thEdit.at === i ? null : i; return thRender(); }
    if(pos){ thEdit.weeks[+pos.getAttribute('data-th-ed-week')] = pos.getAttribute('data-th-ed-pos'); thEdit.at = null; return thRender(); }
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
  const tog = e.target.closest('[data-th-toggle]');
  if(tog && thData){
    const p = (thData.people || []).find(x => x.name === tog.getAttribute('data-th-toggle'));
    if(p && (thData.people || []).length > 1){
      if(thOpen.has(p.name)) thOpen.delete(p.name); else thOpen.add(p.name);
      thRedrawCard(p);
      const b = document.querySelector(`[data-th-toggle="${CSS.escape(p.name)}"]`);
      if(b) b.focus();
    }
    return;
  }
  const row = e.target.closest('[data-th-open]');
  if(row){
    const p = thData && (thData.people || []).find(x => thId(x.name) === row.getAttribute('data-th-open'));
    if(p && !thIsOpen(p)){ thOpen.add(p.name); thRedrawCard(p); }
    const card = document.getElementById(row.getAttribute('data-th-open'));
    if(card){
      card.scrollIntoView({behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start'});
      card.classList.remove('is-picked'); void card.offsetWidth; card.classList.add('is-picked');
    }
  }
});
