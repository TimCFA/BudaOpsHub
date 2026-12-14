// ===== WEEKLY ROSTER IMPORT (CSV) =====
// HotSchedules exports the full week as a structured CSV — one row per shift
// block, per-day Shift/Schedule/Job columns. Plain, deterministic parsing: no
// AI call, no risk of a misread name or time. This is the only roster import.
//
// - FOH/BOH comes from Schedule ("Front of House"/"Back of House"), or for
//   Leadership shifts from the Job ("FOH - Team Leader"). Team Leader shifts
//   mark the person as a leader for that day (Lead Captain, leader coverage).
// - Training shifts are on the floor (Tim, Oct 15 2026): the person goes on
//   the FOH or BOH roster tagged "In training", like Team Leader, and can be
//   put in positions. The side comes from the Job ("FOH - …", "Back of
//   House", "Kitchen"…), else from their other shifts in the file, else from
//   the side they were on lately; with none of those (a brand-new hire whose
//   Job just says "In Training") the preview asks FOH or BOH per person and
//   puts them on that side. A Trainer's shift there goes on the floor
//   without the tag.
// - Off-floor shifts (Other: Administrative/Truck/Maintenance, and
//   Leadership · Administrative) are left out of the floor roster; the
//   preview counts them. Truck shifts are kept apart, as who's on truck
//   that day (truck.js).
// - A split shift keeps its separate blocks, so a 5:30–8:00 + 10:00–3:30 day
//   doesn't count someone on the floor during their 8–10 admin time.
// - Sunday is skipped (closed). The week comes from the file name
//   (Weekly_Roster_09202026_09262026.csv) when it has one.
// - Phone numbers are never read. Manually added roster entries
//   (source: 'manual') are always preserved.

let weeklyImportOffset = 0;
let weeklyImportParsed = null; // {Mon: {foh:[], boh:[]}, Tue: {...}, ...}
let weeklyImportUnrecognized = [];
let weeklyImportActiveDay = 'Mon';
let weeklyImportFileStart = null;   // Sunday ISO from the file name, if any
let weeklyImportOffFloor = {};
let weeklyImportTruck = {};   // {Mon: [{name, start, end}], ...}
let weeklyImportShiftList = null;   // {notes, newNames} when the file was a row a shift (wriParseShiftList)
let weeklyImportAdmin = {};   // {Mon: [{name, start, end}], ...}: Administrative shifts (directors' time)

function parseCsv(text){
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for(let i = 0; i < text.length; i++){
    const c = text[i];
    if(inQuotes){
      if(c === '"'){
        if(text[i+1] === '"'){ field += '"'; i++; }
        else { inQuotes = false; }
      } else {
        field += c;
      }
    } else {
      if(c === '"') inQuotes = true;
      else if(c === ',') { row.push(field); field = ''; }
      else if(c === '\r') { /* skip, handled by \n below */ }
      else if(c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else field += c;
    }
  }
  if(field.length > 0 || row.length > 0){ row.push(field); rows.push(row); }
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

function convertHsTime(str){
  const m = String(str).trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  if(!m) return null;
  return `${m[1]}:${m[2]}${m[3].toLowerCase()[0]}`;
}

function parseHsShiftRange(str){
  if(!str || str === '-') return null;
  const parts = str.split(' - ');
  if(parts.length !== 2) return null;
  const start = convertHsTime(parts[0]);
  const end = convertHsTime(parts[1]);
  if(!start || !end) return null;
  return {start, end};
}

const HS_DAY_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; // Sunday intentionally excluded
const HS_DAY_TO_WEEKDAY = {Mon:'Monday', Tue:'Tuesday', Wed:'Wednesday', Thu:'Thursday', Fri:'Friday', Sat:'Saturday'};

function parseWeeklyRosterCsv(text){
  const rows = parseCsv(text);
  if(rows.length < 2) throw new Error('CSV appears to be empty');
  const header = rows[0].map(h => h.replace(/^\uFEFF/, '').trim());
  const nameIdx = header.findIndex(h => h.toLowerCase() === 'employee');
  // A row a shift (Date, Name, Start Time, End Time): see wriParseShiftList.
  if(nameIdx === -1 && wriIsShiftList(header)) return wriParseShiftList(rows, header);
  if(nameIdx === -1) throw new Error('Could not find an "Employee" column in this file');

  const dayCols = {};
  HS_DAY_ORDER.forEach(day=>{
    dayCols[day] = {
      shift: header.indexOf(`${day} Shift`),
      schedule: header.indexOf(`${day} Schedule`),
      job: header.indexOf(`${day} Job`)
    };
  });

  const result = {};
  HS_DAY_ORDER.forEach(day => { result[day] = {foh: [], boh: []}; });
  const unrecognized = [];
  const offFloor = {};
  const truck = {};
  const admin = {};   // Administrative shifts by day (directors.js)
  HS_DAY_ORDER.forEach(day => { truck[day] = []; admin[day] = []; });
  const pendingTraining = [];   // Training shifts whose side the Job doesn't give
  const addShift = (day, section, name, range, leader, training) => wriAddShift(result, day, section, name, range, leader, training);

  for(let r = 1; r < rows.length; r++){
    const row = rows[r];
    const name = (row[nameIdx] || '').trim();
    if(!name) continue;

    HS_DAY_ORDER.forEach(day=>{
      const cols = dayCols[day];
      if(cols.shift === -1) return;
      const shiftStr = (row[cols.shift] || '').trim();
      const range = parseHsShiftRange(shiftStr);
      if(!range) return;

      const schedule = (row[cols.schedule] || '').trim();
      const job = (row[cols.job] || '').trim();

      let section = null, leader = false, training = false;
      if(schedule === 'Front of House') section = 'foh';
      else if(schedule === 'Back of House') section = 'boh';
      else if(schedule === 'Leadership' && /FOH/i.test(job)){ section = 'foh'; leader = /leader/i.test(job); }
      else if(schedule === 'Leadership' && /BOH/i.test(job)){ section = 'boh'; leader = /leader/i.test(job); }
      else if(schedule === 'Training'){
        training = !/\btrainer\b/i.test(job);
        section = wriTrainingSide(job);
        if(!section){ pendingTraining.push({name, day, range, training, schedule, job, shift: shiftStr}); return; }
      }
      else if(schedule === 'Other' || schedule === 'Leadership'){
        const kind = job || schedule;
        offFloor[kind] = (offFloor[kind] || 0) + 1;
        if(/truck/i.test(job) && !truck[day].some(t => t.name.toLowerCase() === name.toLowerCase())) truck[day].push({name, start: range.start, end: range.end});
        // Administrative shifts are the directors' time in the store (directors.js).
        if(/administrative/i.test(job)) admin[day].push({name, start: range.start, end: range.end});
        return;
      }

      if(!section){
        unrecognized.push({name, day, schedule, job, shift: shiftStr});
        return;
      }

      addShift(day, section, name, range, leader, training);
    });
  }
  // Training shifts whose Job didn't say FOH or BOH: the side of the
  // person's other shifts this week, else the side they were on lately.
  pendingTraining.forEach(t => {
    const section = wriSideFromWeek(result, t.name) || wriSideFromRoster(t.name);
    if(section) addShift(t.day, section, t.name, t.range, false, t.training);
    // needsSide: the preview offers FOH / BOH buttons for this person.
    else unrecognized.push({name: t.name, day: t.day, schedule: `${t.schedule}${t.job ? ` · ${t.job}` : ''}, FOH or BOH?`, job: t.job, shift: t.shift, needsSide: true, range: t.range, training: t.training});
  });
  HS_DAY_ORDER.forEach(day => ['foh', 'boh'].forEach(sec => result[day][sec].forEach(wriMergeBlocks)));

  return {result, unrecognized, offFloor, truck, admin};
}

function wriAddShift(result, day, section, name, range, leader, training){
  const bucket = result[day][section];
  let person = bucket.find(p => p.name.toLowerCase() === name.toLowerCase());
  if(!person){
    person = {name, start: range.start, end: range.end, blocks: []};
    bucket.push(person);
  }
  // Blocks already merged down to one stretch: start again from that stretch.
  if(!person.blocks) person.blocks = [{start: person.start, end: person.end}];
  person.blocks.push({start: range.start, end: range.end});
  if(leader) person.leader = true;
  if(training) person.training = true;
  if(parseShiftTimeToMinutes(range.start) < parseShiftTimeToMinutes(person.start)) person.start = range.start;
  if(parseShiftTimeToMinutes(range.end) > parseShiftTimeToMinutes(person.end)) person.end = range.end;
  return person;
}

// Back-to-back or overlapping blocks are one stretch on the floor; keep
// blocks only when there's a real gap (a split shift).
function wriMergeBlocks(p){
  const mins = t => parseShiftTimeToMinutes(t);
  const merged = [];
  (p.blocks || []).sort((a, b) => mins(a.start) - mins(b.start)).forEach(b=>{
    const last = merged[merged.length - 1];
    if(last && mins(b.start) <= mins(last.end)){ if(mins(b.end) > mins(last.end)) last.end = b.end; }
    else merged.push({...b});
  });
  if(merged.length < 2) delete p.blocks;
  else p.blocks = merged;
}

// The leader picked FOH or BOH for a trainee the file couldn't place: put
// all of that person's waiting Training shifts on that side. Returns what's
// still unrecognized.
function wriPlaceTrainee(result, unrecognized, name, section){
  const n = String(name).toLowerCase();
  const rest = [];
  unrecognized.forEach(u => {
    if(!u.needsSide || u.name.toLowerCase() !== n){ rest.push(u); return; }
    wriMergeBlocks(wriAddShift(result, u.day, section, u.name, u.range, false, u.training));
  });
  return rest;
}

// FOH or BOH from a Training shift's Job, or null when it doesn't say.
function wriTrainingSide(job){
  const j = String(job || '');
  const foh = /\bFOH\b|front|counter|drive|register|dining|beverage|bagg|expo/i.test(j);
  const boh = /\bBOH\b|back of house|kitchen|breading|prep|grill|fryer|boards|machines|dish/i.test(j);
  return foh === boh ? null : foh ? 'foh' : 'boh';
}
// The side a person works most this week in the file, or null.
function wriSideFromWeek(result, name){
  const n = name.toLowerCase(), count = {foh: 0, boh: 0};
  HS_DAY_ORDER.forEach(day => ['foh', 'boh'].forEach(sec => { if(result[day][sec].some(p => p.name.toLowerCase() === n)) count[sec]++; }));
  return count.foh === count.boh ? null : count.foh > count.boh ? 'foh' : 'boh';
}
// The side a person was on most over the last few weeks of saved rosters, or null.
function wriSideFromRoster(name){
  if(typeof fohRoster !== 'object' || typeof bohRoster !== 'object') return null;
  const n = name.toLowerCase(), count = {foh: 0, boh: 0};
  const from = typeof fcAddDaysSafe === 'function' && typeof today === 'string' ? fcAddDaysSafe(today, -42) : '';
  [['foh', fohRoster], ['boh', bohRoster]].forEach(([sec, roster]) => Object.entries(roster || {}).forEach(([iso, list]) => {
    if(iso >= from && Array.isArray(list) && list.some(p => p && String(p.name || '').toLowerCase() === n)) count[sec]++;
  }));
  return count.foh === count.boh ? null : count.foh > count.boh ? 'foh' : 'boh';
}

// ----- A row a shift (Tim, Dec 13 2026: the Dec 14-19 roster came as one row
// per person per day, "Date, Day, Name, HotSchedules Name, Last Name, First
// Name, Preferred Name, Start Time, End Time, Hours, Notes") -----
// That layout has no Schedule or Job, so it doesn't say Front or Kitchen,
// Team Leader, In training or Truck. Each person takes those from their own
// latest days on the rosters the hub already holds (six weeks); someone the
// rosters don't know is asked Front or Kitchen on the review, like a trainee
// the HotSchedules file doesn't place. Nothing is guessed from the name.
// Truck and admin time can't be told apart from floor time, so the review
// says so, with the file's own notes.
const WRI_LIST_COL = {
  date: ['date'], start: ['start time', 'start', 'in'], end: ['end time', 'end', 'out'],
  hsName: ['hotschedules name'], name: ['name', 'employee name', 'team member'],
  last: ['last name'], first: ['first name'], preferred: ['preferred name'], notes: ['notes', 'note']
};
function wriListCols(header){
  const low = header.map(h => String(h).trim().toLowerCase()), cols = {};
  Object.entries(WRI_LIST_COL).forEach(([k, names]) => { cols[k] = low.findIndex(h => names.includes(h)); });
  return cols;
}
function wriIsShiftList(header){
  const c = wriListCols(header);
  return c.date !== -1 && c.start !== -1 && c.end !== -1 && (c.name !== -1 || c.hsName !== -1 || c.last !== -1);
}
// "2026-12-14", "12/14/2026" or "12/14/26" → a local Date, or null.
function wriListDate(str){
  const s = String(str || '').trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if(m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if(m) return new Date(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1] - 1, +m[2]);
  return null;
}
const wriWords = s => String(s || '').toLowerCase().replace(/\([^)]*\)/g, ' ').normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z]+/).filter(Boolean);
// Everyone on the rosters in the last six weeks, newest day first:
// {name, side, leader, training} from the latest day they were on.
function wriRecentPeople(){
  const out = new Map();
  if(typeof fohRoster !== 'object' || typeof bohRoster !== 'object') return out;
  const from = typeof fcAddDaysSafe === 'function' && typeof today === 'string' ? fcAddDaysSafe(today, -42) : '';
  const days = [];
  [['foh', fohRoster], ['boh', bohRoster]].forEach(([side, roster]) => Object.entries(roster || {}).forEach(([iso, list]) => {
    if(iso >= from && Array.isArray(list)) list.forEach(p => { if(p && p.name) days.push({iso, side, p}); });
  }));
  days.sort((a, b) => b.iso.localeCompare(a.iso));
  days.forEach(({side, p}) => {
    const key = String(p.name).trim().toLowerCase();
    if(!out.has(key)) out.set(key, {name: String(p.name).trim(), side: wriSideFromRoster(p.name) || side, leader: !!p.leader, training: !!p.training});
  });
  return out;
}
// The roster name for a row: the one known name with their last name and
// their first (or preferred) name, whole words; else their first and last name.
function wriListName(row, cols, known){
  const cell = k => cols[k] === -1 ? '' : String(row[cols[k]] || '').trim();
  let last = cell('last'), first = cell('first');
  const hs = cell('hsName');
  if((!last || !first) && hs.includes(',')){ [last, first] = hs.split(',').map(x => x.trim()); }
  // Not known: their first and last name as HotSchedules has them ("Hernandez,
  // Alexander" → "Alexander Hernandez"), never the preferred name ("Alex").
  const plain = first && last ? `${first.replace(/\([^)]*\)/g, '').trim().split(/\s+/)[0]} ${last}` : (cell('name') || hs);
  if(last && first){
    const lastW = wriWords(last), firsts = new Set([wriWords(first)[0], ...wriWords(cell('preferred')).slice(0, 1)].filter(Boolean));
    const hits = [...known.values()].filter(k => {
      const w = wriWords(k.name);
      return lastW.every(x => w.includes(x)) && w.some(x => firsts.has(x));
    });
    if(hits.length === 1) return hits[0].name;
  }
  return plain;
}
function wriParseShiftList(rows, header){
  const cols = wriListCols(header), known = wriRecentPeople();
  const result = {}, truck = {}, admin = {};
  HS_DAY_ORDER.forEach(day => { result[day] = {foh: [], boh: []}; truck[day] = []; admin[day] = []; });
  const unrecognized = [], notes = [], dates = [];
  const newNames = new Set();
  for(let r = 1; r < rows.length; r++){
    const row = rows[r];
    const d = wriListDate(row[cols.date]);
    const start = convertHsTime(row[cols.start]), end = convertHsTime(row[cols.end]);
    const name = wriListName(row, cols, known);
    if(!name) continue;
    const day = d ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()] : null;
    if(!d || !start || !end){
      unrecognized.push({name, day: day || String(row[cols.date] || '').trim(), schedule: 'a date or time the hub couldn’t read', job: '', shift: `${row[cols.start] || ''} - ${row[cols.end] || ''}`});
      continue;
    }
    if(day === 'Sun') continue;   // closed
    dates.push(d);
    const range = {start, end};
    const note = cols.notes === -1 ? '' : String(row[cols.notes] || '').trim();
    if(note) notes.push({name, day, note});
    const who = known.get(name.toLowerCase());
    if(who && who.side) wriAddShift(result, day, who.side, name, range, who.leader, who.training);
    else {
      newNames.add(name);
      unrecognized.push({name, day, schedule: 'not on a roster lately, FOH or BOH?', job: '', shift: `${start} - ${end}`, needsSide: true, range, training: false});
    }
  }
  HS_DAY_ORDER.forEach(day => ['foh', 'boh'].forEach(sec => result[day][sec].forEach(wriMergeBlocks)));
  // The week: the Sunday before the file's first day.
  let weekStart = null;
  if(dates.length){
    const first = new Date(Math.min(...dates.map(x => x.getTime())));
    weekStart = toLocalISODate(new Date(first.getFullYear(), first.getMonth(), first.getDate() - first.getDay()));
  }
  return {result, unrecognized, offFloor: {}, truck, admin, weekStart, shiftList: {notes, newNames: [...newNames]}};
}

// "Weekly_Roster_09202026_09262026.csv" → the Sunday it starts on, as ISO.
function weeklyRosterStartFromFileName(fileName){
  const m = String(fileName || '').match(/(\d{2})(\d{2})(\d{4})_(\d{2})(\d{2})(\d{4})/);
  if(!m) return null;
  const d = new Date(+m[3], +m[1] - 1, +m[2]);
  return isNaN(d) ? null : toLocalISODate(d);
}

// The Monday–Saturday dates the import applies to: from the file name when it
// has one, else the This Week / Next Week toggle.
function weeklyImportDays(){
  if(weeklyImportFileStart){
    const sunday = new Date(weeklyImportFileStart + 'T00:00:00');
    return WEEKDAY_NAMES.map((name, i)=>{
      const d = new Date(sunday.getFullYear(), sunday.getMonth(), sunday.getDate() + 1 + i);
      return {weekday: name, date: toLocalISODate(d), label: name.slice(0, 3) + ' ' + d.toLocaleDateString('en-US', {month: 'numeric', day: 'numeric'})};
    });
  }
  return getWeekDays(weeklyImportOffset);
}

// Manual entries always win — anything with source:'manual' is preserved untouched.
// Everything else for that day (previously imported, or legacy untagged data) is
// replaced wholesale by whatever the new file says.
function mergeImportedDayRoster(existingList, importedList){
  const manual = (existingList || []).filter(p => p.source === 'manual');
  const manualNames = new Set(manual.map(p => p.name.toLowerCase()));
  const importedFiltered = importedList
    .filter(p => !manualNames.has(p.name.toLowerCase()))
    .map(p => ({...p, source: 'import'}));
  return [...manual, ...importedFiltered];
}

// One day's schedule as the rosters will hold it: {foh, boh, truck, admin}
// from {foh, boh, truck, admin} as the schedule gives it. The HotSchedules
// import and the hub's own schedule (schedule-builder.js) both come through
// here, so a hand-added person, someone who has left and someone taken off
// the day are kept the same way whichever the schedule came from.
function wriDayRosters(dateISO, day){
  // Someone logged as left stays off after their last day (the schedule can lag).
  const stay = list => (list || []).filter(p => !(p && p.name && typeof teamHasLeft === 'function' && teamHasLeft(p.name, dateISO)));
  // And someone taken off that day's roster (called in, sent home...) stays off.
  const kept = side => list => stay(list).filter(p => !(p && p.name && typeof roKeptOff === 'function' && roKeptOff(dateISO, side, p.name)));
  const hours = list => stay(list).map(t => ({name: t.name, start: t.start, end: t.end}));
  return {
    foh: mergeImportedDayRoster(fohRoster[dateISO], kept('foh')(day.foh)),
    boh: mergeImportedDayRoster(bohRoster[dateISO], kept('boh')(day.boh)),
    truck: hours(day.truck),     // who has the Truck shift: the schedule's, replacing the day's (truck.js)
    admin: hours(day.admin)      // Administrative shifts: the directors' time, for the Directors page
  };
}
// Puts that day into the rosters Set Ups reads. The caller saves.
function wriApplyDay(dateISO, day){
  // Keep the day's posted schedule before it's replaced (shift changes).
  rosterNotePosted(dateISO, 'foh', fohRoster[dateISO]);
  rosterNotePosted(dateISO, 'boh', bohRoster[dateISO]);
  const now = wriDayRosters(dateISO, day);
  fohRoster[dateISO] = now.foh;
  bohRoster[dateISO] = now.boh;
  if(now.truck.length) truckShifts[dateISO] = now.truck; else delete truckShifts[dateISO];
  if(now.admin.length) adminShifts[dateISO] = now.admin; else delete adminShifts[dateISO];
  touchLastUpdated(dateISO);
}

let weeklyImportPendingFile = null;   // file name, for the Data Uploads log

function createWeeklyImportPreviewModal(){
  const html = `
    <div class="overlay" id="weeklyImportPreviewModal">
      <div class="sheet" style="max-width:560px;">
        <h2>Review Weekly Roster</h2>
        <div class="sub" id="weeklyImportWeekLabel"></div>
        <div class="wi-queue" id="weeklyImportQueueNote" hidden></div>
        <div class="day-picker" id="weeklyImportDayTabs" style="margin-bottom:14px;"></div>
        <div id="weeklyImportUnrecognizedWarning" style="display:none;background:#FFF3CD;border:1px solid #FFE69C;border-radius:var(--radius);padding:10px 12px;margin-bottom:14px;font-size:11px;color:#856404;"></div>
        <div id="weeklyImportDayContent" style="max-height:400px;overflow-y:auto;margin-bottom:20px;"></div>
        <button id="btnConfirmWeeklyImport" class="btn btn-primary">Confirm & Save Whole Week</button>
        <button id="btnCancelWeeklyImport" class="btn btn-ghost">Skip this week (don’t apply)</button>
        <button id="btnSkipAllWeeklyImport" class="btn btn-ghost" hidden></button>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', html);

  // Skipped: nothing applied; the next roster from the same upload, if one
  // is waiting, opens (upload-bundle.js).
  const skip = () => {
    document.getElementById('weeklyImportPreviewModal').classList.remove('active');
    weeklyImportFileStart = null;
    weeklyImportShiftList = null;
    if(typeof duRosterDone === 'function') duRosterDone(false);
    if(typeof duRosterNext === 'function') duRosterNext();
  };
  document.getElementById('btnCancelWeeklyImport').addEventListener('click', skip);
  document.getElementById('weeklyImportPreviewModal').addEventListener('click', (e)=>{
    if(e.target === document.getElementById('weeklyImportPreviewModal')) skip();
  });
  document.getElementById('btnSkipAllWeeklyImport').addEventListener('click', ()=>{
    document.getElementById('weeklyImportPreviewModal').classList.remove('active');
    weeklyImportFileStart = null;
    weeklyImportShiftList = null;
    if(typeof duRosterSkipAll === 'function') duRosterSkipAll();
    showToast('Rosters skipped: nothing applied');
  });
  document.getElementById('btnConfirmWeeklyImport').addEventListener('click', confirmWeeklyImport);
}

// How many rosters from the same upload wait after this one, and the button
// that skips them all.
function weeklyImportSyncQueue(){
  const n = typeof duRosterQueue !== 'undefined' ? duRosterQueue.length : 0;
  const note = document.getElementById('weeklyImportQueueNote'), all = document.getElementById('btnSkipAllWeeklyImport');
  if(!note || !all) return;
  note.hidden = !n;
  note.textContent = n ? `From your upload: ${n} more roster${n === 1 ? '' : 's'} after this one.` : '';
  all.hidden = !n;
  all.textContent = `Skip this and the ${n} other roster${n === 1 ? '' : 's'}`;
}

function showWeeklyImportPreview(){
  if(!document.getElementById('weeklyImportPreviewModal')) createWeeklyImportPreviewModal();
  weeklyImportSyncQueue();

  const weekDays = weeklyImportDays();
  const rangeLabel = weekDays.length ? `${weekDays[0].label} – ${weekDays[weekDays.length-1].label}` : '';
  document.getElementById('weeklyImportWeekLabel').textContent = weeklyImportFileStart
    ? `Applying to: ${rangeLabel} (dates from ${/^HotSchedules_Sync_/.test(weeklyImportPendingFile || '') ? 'HotSchedules' : weeklyRosterStartFromFileName(weeklyImportPendingFile) ? 'the file name' : 'the file'})`
    : `Applying to: ${weeklyImportOffset === 0 ? 'This Week' : 'Next Week'} (${rangeLabel}) — the file name has no dates`;
  // No dates in the file name: let the leader pick the week here.
  let weekPick = document.getElementById('weeklyImportWeekPick');
  if(!weekPick){
    weekPick = document.createElement('div');
    weekPick.id = 'weeklyImportWeekPick';
    weekPick.className = 'week-toggle';
    weekPick.style.margin = '8px 0 12px';
    document.getElementById('weeklyImportWeekLabel').after(weekPick);
    weekPick.addEventListener('click', e=>{
      const b = e.target.closest('[data-weekly-offset]');
      if(!b) return;
      weeklyImportOffset = parseInt(b.dataset.weeklyOffset, 10);
      showWeeklyImportPreview();
    });
  }
  weekPick.style.display = weeklyImportFileStart ? 'none' : '';
  weekPick.innerHTML = [0, 1].map(o => `<button type="button" class="wri-week-btn ${weeklyImportOffset === o ? 'active' : ''}" aria-pressed="${weeklyImportOffset === o}" data-weekly-offset="${o}">${o ? 'Next Week' : 'This Week'}</button>`).join('');

  const tabsEl = document.getElementById('weeklyImportDayTabs');
  tabsEl.innerHTML = HS_DAY_ORDER.map(day=>`<div class="day-pill ${day===weeklyImportActiveDay?'active':''}" data-hsday="${day}">${day}</div>`).join('');
  tabsEl.querySelectorAll('.day-pill').forEach(pill=>{
    pill.addEventListener('click', ()=>{
      weeklyImportActiveDay = pill.dataset.hsday;
      showWeeklyImportPreview();
    });
  });

  const warn = document.getElementById('weeklyImportUnrecognizedWarning');
  const offFloorText = Object.entries(weeklyImportOffFloor).map(([k, n]) => `${n} ${k}`).join(', ');
  const parts = [];
  // Trainees with no FOH/BOH anywhere: one row each with a FOH / BOH choice.
  const trainees = [];
  weeklyImportUnrecognized.filter(u => u.needsSide).forEach(u => {
    let t = trainees.find(x => x.name.toLowerCase() === u.name.toLowerCase());
    if(!t) trainees.push(t = {name: u.name, days: []});
    t.days.push(u.day);
  });
  const otherUnrecognized = weeklyImportUnrecognized.filter(u => !u.needsSide);
  if(weeklyImportShiftList){
    // A row a shift: say where Front / Kitchen and the rest came from, and the file's notes.
    const notes = weeklyImportShiftList.notes || [];
    parts.push(`<b>This file has a row a shift, with no Schedule or Job.</b> Front or Kitchen, Team Leader and In training come from each person’s latest days on the rosters. Truck time isn’t in it: a truck shift shows as time on the floor.` +
      (notes.length ? `<div class="wi-notes">Notes in the file: ${notes.slice(0, 6).map(n => escapeHtml(`${n.name} (${n.day}): ${n.note}`)).join('; ')}${notes.length > 6 ? `, +${notes.length - 6} more` : ''}</div>` : ''));
  }
  if(trainees.length){
    const fromList = weeklyImportUnrecognized.some(u => u.needsSide && !u.training);
    parts.push(fromList
      ? `<b>${trainees.length === 1 ? 'Which side is this person on?' : 'Which side are these people on?'}</b> They weren’t on a roster in the last six weeks, so the file doesn’t say FOH or BOH. Pick one and their shifts go on that roster.`
      : `<b>${trainees.length === 1 ? 'Which side is this trainee on?' : 'Which side are these trainees on?'}</b> The schedule says “In Training” without FOH or BOH. Pick one and their shifts go on that roster, tagged In training.`);
    parts[parts.length - 1] +=
      trainees.map(t => `<div class="wi-side-row"><span>${escapeHtml(t.name)} <span class="wi-side-days">${escapeHtml(t.days.join(', '))}</span></span>` +
        `<span class="week-toggle wi-side-pick">${['foh', 'boh'].map(sec => `<button type="button" class="wri-week-btn" data-wi-side="${sec}" data-wi-name="${escapeHtml(t.name)}">${sec.toUpperCase()}</button>`).join('')}</span></div>`).join('');
  }
  if(otherUnrecognized.length > 0){
    parts.push(`⚠️ ${otherUnrecognized.length} shift(s) had an unrecognized Schedule/Job value and were skipped: ` +
      otherUnrecognized.slice(0,5).map(u => escapeHtml(`${u.name} (${u.day}, ${u.schedule})`)).join(', ') +
      (otherUnrecognized.length > 5 ? `, +${otherUnrecognized.length - 5} more` : ''));
  }
  if(offFloorText) parts.push(`Off the floor, not added: ${escapeHtml(offFloorText)} shift${Object.values(weeklyImportOffFloor).reduce((a, b) => a + b, 0) === 1 ? '' : 's'}.`);
  warn.style.display = parts.length ? 'block' : 'none';
  warn.innerHTML = parts.join('<br>');
  warn.querySelectorAll('[data-wi-side]').forEach(b => b.addEventListener('click', ()=>{
    weeklyImportUnrecognized = wriPlaceTrainee(weeklyImportParsed, weeklyImportUnrecognized, b.dataset.wiName, b.dataset.wiSide);
    showWeeklyImportPreview();
  }));

  const day = weeklyImportActiveDay;
  const dayData = weeklyImportParsed[day];
  const wd = weekDays.find(d => d.weekday === HS_DAY_TO_WEEKDAY[day]);
  const existingFoh = wd ? (fohRoster[wd.date] || []).filter(p => p.source === 'manual') : [];
  const existingBoh = wd ? (bohRoster[wd.date] || []).filter(p => p.source === 'manual') : [];

  const renderList = (list) => list.length === 0
    ? '<div style="font-size:11px;color:var(--text-tertiary);padding:4px 0;">None</div>'
    : list.map(p => `<div style="font-size:11px;padding:4px 0;">${escapeHtml(p.name)}${p.leader ? ' <b style="color:#1C1B19;">· Team Leader</b>' : ''}${p.training ? ' <b style="color:#1C1B19;">· In training</b>' : ''} — ${escapeHtml(rosterTimeText(p))}</div>`).join('');

  document.getElementById('weeklyImportDayContent').innerHTML = `
    <div style="font-weight:700;font-size:12px;color:var(--cfa-red);margin-bottom:6px;">FOH (${dayData.foh.length} from file)</div>
    ${renderList(dayData.foh)}
    ${existingFoh.length ? `<div style="margin-top:8px;font-size:10px;color:#1565C0;font-weight:600;">Preserved (manually added, not overwritten):</div>${renderList(existingFoh)}` : ''}
    <div style="font-weight:700;font-size:12px;color:#FF6600;margin:14px 0 6px;">BOH (${dayData.boh.length} from file)</div>
    ${renderList(dayData.boh)}
    ${existingBoh.length ? `<div style="margin-top:8px;font-size:10px;color:#1565C0;font-weight:600;">Preserved (manually added, not overwritten):</div>${renderList(existingBoh)}` : ''}
    <div style="font-weight:700;font-size:12px;color:var(--cfa-navy);margin:14px 0 6px;">Truck</div>
    ${(weeklyImportTruck[day] || []).length ? renderList(weeklyImportTruck[day]) : `<div style="font-size:11px;padding:4px 0;color:${wd && truckIsTruckDay(wd.date) ? 'var(--cfa-dark-red);font-weight:700' : 'var(--text-tertiary)'};">${wd && truckIsTruckDay(wd.date) ? 'No truck shift on the schedule' : 'None'}</div>`}
  `;

  document.getElementById('weeklyImportPreviewModal').classList.add('active');
}

async function confirmWeeklyImport(){
  const weekDays = weeklyImportDays();
  // Who a leader took off a day's roster stays off when the schedule comes
  // in again (roster-off.js): the week's records, if the server answers soon.
  if(typeof roLoadRange === 'function' && weekDays.length) await roLoadRange(weekDays[0].date, weekDays[weekDays.length - 1].date, 4000);
  const changeCount = () => weekDays.filter(d => d.date >= today).reduce((n, d) => n + rosterDayChanges(d.date, 'foh').length + rosterDayChanges(d.date, 'boh').length, 0);
  HS_DAY_ORDER.forEach(hsDay=>{
    const wd = weekDays.find(d => d.weekday === HS_DAY_TO_WEEKDAY[hsDay]);
    if(!wd) return;
    const dayData = weeklyImportParsed[hsDay];
    wriApplyDay(wd.date, {foh: dayData.foh, boh: dayData.boh, truck: weeklyImportTruck[hsDay], admin: weeklyImportAdmin[hsDay]});
  });
  rosterPrunePosted();
  const changesNow = changeCount();
  duRecord('roster', {file: weeklyImportPendingFile, summary: `${weekDays[0].label} – ${weekDays[weekDays.length - 1].label}`});
  if(typeof duRosterDone === 'function') duRosterDone(true, `${weekDays[0].label} – ${weekDays[weekDays.length - 1].label}`);
  await saveState();
  document.getElementById('weeklyImportPreviewModal').classList.remove('active');
  weeklyImportFileStart = null;
  weeklyImportShiftList = null;
  renderRoster();
  renderAllDayparts();
  updateSelectedDayInfo('daySelect', 'daySelectedInfo');
  renderDataUploads();
  showToast(changesNow ? `✓ Roster saved · ${changesNow} shift change${changesNow === 1 ? '' : 's'}` : '✓ Weekly Roster Imported!');
  if(typeof duRosterNext === 'function') duRosterNext();
}
