// ===== SCHEDULE BUILDER: READING A SCHEDULE FROM A SPREADSHEET =====
// Casey builds the week as a spreadsheet and used to type every shift into
// HotSchedules (Tim, Dec 3 2026: "the manual inputs required for switching
// over the actual shifts from the claude spreadsheet"). This reads the
// spreadsheet's rows into shifts; schedule-builder.js shows what was read
// before anything is kept. Plain, deterministic reading: no AI call, so a
// name or a time is never guessed at. What can't be read is listed, never
// dropped quietly.
//
// Three layouts, told apart by the header row:
//   a grid       a row a person, a column a day ("Mon", "Tue 12/8"); a cell
//                holds the shift ("6a-2p", "6:00 AM - 2:00 PM"), two shifts
//                ("6-10 / 2-6") or Off. A row that only names a side ("FOH",
//                "Kitchen") heads the rows under it.
//   a row a shift columns for the name, the day or date, and start and end
//                (or one "Shift" column)
//   HotSchedules the Weekly Roster export (Employee, "Mon Shift" ...), so a
//                week already in HotSchedules can be brought over as it is
// A side comes from the cell, a side column, the heading above, or the job;
// when the sheet doesn't say, the builder asks (it knows who works where).
//
// sdiRead(rows, {weekDays}) -> {layout, shifts: [{name, day (0 = Monday),
// start, end (minutes), side or null, leader, training, row}], unread:
// [{row, name, day, text, why}], fileMonday, saysLeaders, error}
// Pure functions (tests/schedule_import_runner.js runs them in node); the
// times are read by shift-time.js, the same as Set Ups' Add Team Member.

const SDI_DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const SDI_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const SDI_OFF = /^(off|x|-+|–|—|\.+|ro|r\/o|pto|n\/a|na|none|req(uest(ed)?)?\.? ?off|vac(ation)?|unavailable|out|closed|0)$/i;
const SDI_NOT_A_NAME = /^(totals?|hours|hrs|notes?|week|labor|sales|forecast|projected|goal|productivity|date|day|open|close|name|employee|team member|shift|coverage|count|headcount)\b/i;
// A time as typed: 6a, 6:00 AM, 0600, 1030a, noon. The a or p only counts
// when no word runs on from it ("6-2 prep" is 6 to 2, and "prep" is a word).
const SDI_AP = '(?:\\s*[ap]\\.?(?:\\s*m\\.?)?(?![a-z]))?';
const SDI_TIME = `(?:\\d{3,4}${SDI_AP}(?![\\d:])|\\d{1,2}(?:[:.]\\d{2})?${SDI_AP}|noon|midnight|close|open)`;
const SDI_RANGE = `(${SDI_TIME})\\s*(?:-|–|—|\\bto\\b|\\buntil\\b|\\bthru\\b)\\s*(${SDI_TIME})`;
// A row that heads the rows under it: a side, the leaders, the team.
const SDI_HEADING = /^(foh|boh|front( of house| counter)?|back( of house)?|kitchen|drive[- ]?thru|truck|office|admin(istrative)?|leadership|team lead(er)?s?|leaders?|shift leads?|training|trainees?|in training|new hires?|team( members?)?|crew|members)( (team|staff|crew|side|members))?:?$/i;
const SDI_LATEST_END = 26 * 60, SDI_MAX_LEN = 16 * 60, SDI_MIN_LEN = 15;

function sdiClean(v){ return String(v == null ? '' : v).replace(/ /g, ' ').replace(/[ \t]+/g, ' ').trim(); }

// "Bennett, Maya" -> "Maya Bennett"; spaces tidied.
function sdiName(v){
  let n = sdiClean(v).replace(/^﻿/, '');
  const m = n.match(/^([^,]+),\s*(.+)$/);
  if(m) n = `${m[2]} ${m[1]}`;
  return n.replace(/\s+/g, ' ').trim();
}

// A name that carries a tag after it, "Leo Park (TL)" or "Kai Mercer - training":
// the name alone, and what the tag says. Brackets that say nothing of the kind
// ("Alexander (Alex)") stay in the name.
function sdiWho(v){
  const text = sdiClean(v);
  const m = text.match(/^(.*?)\s*(?:[(\[]([^)\]]*)[)\]]|\s[-–—]\s*([a-z .]+))\s*$/i);
  if(m && m[1]){
    const words = m[2] || m[3] || '', tags = sdiTags(words), side = sdiSide(words);
    if(tags.leader || tags.training || side || /\btrainers?\b/i.test(words)) return {name: sdiName(m[1]), leader: tags.leader, training: tags.training, side};
  }
  return {name: sdiName(text), leader: false, training: false, side: null};
}

// The side a word names, or null when it names none (or both).
function sdiSide(text){
  const t = String(text || '').toLowerCase();
  if(!t) return null;
  if(/\btruck\b/.test(t)) return 'truck';
  if(/\b(office|admin|administrative)\b/.test(t)) return 'office';
  const foh = /\bfoh\b|\bfront\b|counter|drive|register|dining|beverage|bagg|expo\b|\bhost\b/.test(t);
  const boh = /\bboh\b|back of house|\bback\b|kitchen|bread|\bprep\b|grill|fryer|boards|machines|\bdish/.test(t);
  return foh === boh ? null : foh ? 'foh' : 'boh';
}
function sdiTags(text){
  const t = String(text || '').toLowerCase();
  return {
    leader: /\bteam lead(er)?s?\b|\bleaders?\b|\blead\b|\btl\b|\bcaptain\b|\bshift lead/.test(t),
    training: /\btrain(ing|ee)s?\b|\bnew hires?\b/.test(t) && !/\btrainers?\b/.test(t)
  };
}

function sdiMonday(iso){
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// A month and day near the open week, as a date ("12/7", with the year when given).
function sdiDateNear(month, day, year, weekDays){
  if(!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return '';
  const base = new Date(weekDays[0] + 'T12:00:00');
  const years = year ? [year < 100 ? 2000 + year : year] : [base.getFullYear() - 1, base.getFullYear(), base.getFullYear() + 1];
  let best = null;
  years.forEach(y => {
    const d = new Date(y, month - 1, day, 12);
    if(d.getMonth() !== month - 1) return;
    if(!best || Math.abs(d - base) < Math.abs(best - base)) best = d;
  });
  return best ? `${best.getFullYear()}-${String(best.getMonth() + 1).padStart(2, '0')}-${String(best.getDate()).padStart(2, '0')}` : '';
}
// What day a header or a cell names: {day: 0-5} in the open week, {day: -2}
// for a Sunday, {day: -1} when it isn't a day; `iso` when it gives a date.
function sdiDay(text, weekDays){
  const t = sdiClean(text).toLowerCase().replace(/^﻿/, '');
  if(!t || t.length > 28) return {day: -1, iso: ''};
  let iso = '';
  let m = t.match(/(\d{4})-(\d{2})-(\d{2})/);
  if(m) iso = `${m[1]}-${m[2]}-${m[3]}`;
  else if((m = t.match(/(?:^|[^\d])(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?(?!\d)/))) iso = sdiDateNear(+m[1], +m[2], m[3] ? +m[3] : 0, weekDays);
  else if((m = t.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? (\d{1,2})(?:,? (\d{4}))?\b/))) iso = sdiDateNear(SDI_MONTHS.indexOf(m[1]) + 1, +m[2], m[3] ? +m[3] : 0, weekDays);
  const w = t.match(/^(mon(?:day)?|tue(?:s|sday)?|wed(?:s|nesday)?|thu(?:r|rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\.?(?=$|[\s,\/\-\d(])/);
  if(w) return {day: w[1].slice(0, 3) === 'sun' ? -2 : SDI_DAYS.indexOf(w[1].slice(0, 3)), iso};
  if(iso && /^[\d\/\-\s,a-z.]+$/.test(t) && !/[a-z]{4,}\s+[a-z]{3,}/.test(t)){
    const dow = (new Date(iso + 'T12:00:00').getDay() + 6) % 7;
    return {day: dow === 6 ? -2 : dow, iso};
  }
  return {day: -1, iso: ''};
}

// A start and an end as typed, to minutes; an end past midnight runs on
// (4p-12a, 6p-12:30a). null when it isn't a shift.
function sdiRange(a, b){
  const fix = t => { const s = sdiClean(t).toLowerCase(); return s === 'midnight' ? '12a' : s; };
  const s = fix(a), e = fix(b);
  if(/^(open|close)$/.test(s) || /^(open|close)$/.test(e)) return null;       // "2p-close" doesn't say when
  const r = shiftTimesRead(s, e);
  if(r.startMin === null || r.endMin === null || r.bad) return null;
  let start = r.startMin, end = r.endMin;
  if(end <= start){
    const ep = shiftTimeParse(e);
    const tries = !ep ? [] : ep.fixed !== undefined ? [ep.fixed] : [ep.am, ep.pm];
    const c = tries.find(x => x + 1440 - start >= 60 && x + 1440 - start <= SDI_MAX_LEN && x + 1440 <= SDI_LATEST_END);
    if(c === undefined) return null;
    end = c + 1440;
  }
  if(end - start < SDI_MIN_LEN || end - start > SDI_MAX_LEN) return null;
  return {start, end};
}

// A cell of the grid: every shift in it, with the words beside each (a side,
// "TL", "training"). {shifts: [{start, end, words}], bad: the text when it
// holds something that isn't a shift or Off}.
function sdiCell(text){
  const t = sdiClean(String(text == null ? '' : text).replace(/[\r\n]+/g, ' / '));
  if(!t || SDI_OFF.test(t)) return {shifts: [], bad: ''};
  const re = new RegExp(SDI_RANGE, 'gi');
  const hits = [];
  let m;
  while((m = re.exec(t))) hits.push({at: m.index, to: m.index + m[0].length, a: m[1], b: m[2]});
  if(!hits.length) return {shifts: [], bad: t};
  const shifts = [];
  let bad = '';
  hits.forEach((hit, i) => {
    const before = i === 0 ? t.slice(0, hit.at) : '';
    const after = t.slice(hit.to, i + 1 < hits.length ? hits[i + 1].at : t.length);
    let r = sdiRange(hit.a, hit.b);
    // A second shift in the cell comes after the first: "10-4 / 5-10" is 5p, not 5a.
    const prev = shifts[shifts.length - 1], typed = shiftTimeParse(sdiClean(hit.a).toLowerCase());
    if(r && prev && r.start < prev.end && typed && typed.fixed === undefined) r = sdiRange(`${hit.a}p`, hit.b) || r;
    if(!r){ bad = t; return; }
    shifts.push({start: r.start, end: r.end, words: sdiClean(`${before} ${after}`.replace(/[\/;,+&|()\[\]]/g, ' '))});
  });
  return {shifts, bad};
}

function sdiHeaderKind(h){
  const t = sdiClean(h).toLowerCase().replace(/^﻿/, '').replace(/[:*]+$/, '').replace(/^hotschedules /, '');
  if(/^(name|employee|employee name|team ?member|team member name|person|who|staff|full name)$/.test(t)) return 'name';
  if(/^(first|first name)$/.test(t)) return 'first';
  if(/^(last|last name)$/.test(t)) return 'last';
  if(/^(day|date|weekday|shift date)$/.test(t)) return 'day';
  if(/^(start|in|from|time in|begin|shift start|start time|clock in)$/.test(t)) return 'start';
  if(/^(end|out|to|until|time out|finish|shift end|end time|clock out)$/.test(t)) return 'end';
  if(/^(shift|shift time|time|times|shift hours)$/.test(t)) return 'shift';
  if(/^(side|area|dept|department|schedule|house|location|foh ?\/ ?boh|section|zone)$/.test(t)) return 'side';
  if(/^(job|job code|role|position|title|level|type|notes?|tag|tags)$/.test(t)) return 'role';
  return '';
}

function sdiResult(layout){ return {layout, shifts: [], unread: [], fileMonday: null, saysLeaders: false, error: ''}; }
function sdiAdd(out, s){
  if(out.shifts.some(x => x.name.toLowerCase() === s.name.toLowerCase() && x.day === s.day && x.start === s.start && x.end === s.end && x.side === s.side)) return;
  if(s.leader) out.saysLeaders = true;
  out.shifts.push(s);
}
function sdiNoteDate(out, iso, weekDays){
  if(iso && !out.fileMonday && !weekDays.includes(iso) && new Date(iso + 'T12:00:00').getDay() !== 0) out.fileMonday = sdiMonday(iso);
}

// The Weekly Roster export from HotSchedules.
function sdiHotSchedules(rows){
  const out = sdiResult('hotschedules');
  const header = rows[0].map(h => h.replace(/^﻿/, ''));
  const col = n => header.findIndex(h => h.toLowerCase() === n.toLowerCase());
  const nameAt = col('Employee');
  SDI_DAYS.forEach((d, day) => {
    const label = d[0].toUpperCase() + d.slice(1);
    const at = {shift: col(`${label} Shift`), schedule: col(`${label} Schedule`), job: col(`${label} Job`)};
    if(at.shift < 0) return;
    rows.slice(1).forEach((row, i) => {
      const name = sdiName(row[nameAt]);
      const text = sdiClean(row[at.shift]);
      if(!name || !text || text === '-') return;
      const cell = sdiCell(text);
      const schedule = at.schedule < 0 ? '' : sdiClean(row[at.schedule]), job = at.job < 0 ? '' : sdiClean(row[at.job]);
      if(cell.bad || !cell.shifts.length){ out.unread.push({row: i + 2, name, day, text, why: 'not a time'}); return; }
      let side = null, leader = false, training = false;
      if(schedule === 'Front of House') side = 'foh';
      else if(schedule === 'Back of House') side = 'boh';
      else if(schedule === 'Leadership' && /FOH|BOH/i.test(job)){ side = /FOH/i.test(job) ? 'foh' : 'boh'; leader = /leader/i.test(job); }
      else if(schedule === 'Training'){ training = !/\btrainer\b/i.test(job); side = sdiSide(job); if(side !== 'foh' && side !== 'boh') side = null; }
      else if(/truck/i.test(job)) side = 'truck';
      else if(/administrative/i.test(job)) side = 'office';
      else { out.unread.push({row: i + 2, name, day, text: `${text} · ${job || schedule}`, why: 'off the floor, left out'}); return; }
      cell.shifts.forEach(s => sdiAdd(out, {name, day, start: s.start, end: s.end, side, leader, training, row: i + 2}));
    });
  });
  return out;
}

function sdiGrid(rows, headerAt, dayCols, weekDays){
  const out = sdiResult('grid');
  const header = rows[headerAt];
  const kinds = header.map(sdiHeaderKind);
  const firstDay = Math.min(...dayCols.map(d => d.col));
  let nameAt = kinds.indexOf('name');
  const firstAt = kinds.indexOf('first'), lastAt = kinds.indexOf('last');
  if(nameAt < 0 && firstAt < 0){
    // No "Name" heading: the column left of the days with the most words in it.
    let best = -1, bestN = 0;
    for(let c = 0; c < firstDay; c++){
      const n = rows.slice(headerAt + 1).filter(r => /[a-z]{2,}/i.test(r[c] || '') && !kinds[c]).length;
      if(n > bestN){ best = c; bestN = n; }
    }
    nameAt = best < 0 ? 0 : best;
  }
  const sideAt = kinds.indexOf('side'), roleAt = kinds.indexOf('role');
  dayCols.forEach(d => sdiNoteDate(out, d.iso, weekDays));
  let section = {side: null, leader: false, training: false}, last = null;
  rows.slice(headerAt + 1).forEach((row, i) => {
    const at = headerAt + 2 + i;                                   // the sheet's own row number
    const whole = nameAt >= 0 ? sdiName(row[nameAt]) : sdiName(`${row[firstAt] || ''} ${lastAt >= 0 ? row[lastAt] || '' : ''}`);
    const alone = row.every((c, at) => at === nameAt || !sdiClean(c));
    const who = alone && SDI_HEADING.test(whole) ? {name: whole} : sdiWho(nameAt >= 0 ? row[nameAt] : whole);
    const raw = who.name;
    const cells = dayCols.map(d => ({day: d.day, text: sdiClean(row[d.col])}));
    const any = cells.some(c => c.text && !SDI_OFF.test(c.text));
    if(raw && !any){
      // A heading over the rows below ("FOH", "Kitchen", "Team Leaders"), or someone with the week off.
      if(alone && SDI_HEADING.test(raw)){
        const side = sdiSide(raw), tags = sdiTags(raw);
        section = {side: side || section.side, leader: tags.leader || /^leadership/i.test(raw), training: tags.training};
      }
      return;
    }
    if(!any) return;
    const mine = raw ? who : last;                                 // no name: a second line for the person above
    const name = mine ? mine.name : '';
    if(!name || SDI_NOT_A_NAME.test(name) || !/[a-z]/i.test(name)) return;
    last = mine;
    const rowWords = `${sideAt >= 0 ? row[sideAt] || '' : ''} ${roleAt >= 0 ? row[roleAt] || '' : ''}`;
    const rowSide = sdiSide(sideAt >= 0 ? row[sideAt] : '') || sdiSide(roleAt >= 0 ? row[roleAt] : ''), rowTags = sdiTags(rowWords);
    cells.forEach(c => {
      if(!c.text || SDI_OFF.test(c.text)) return;
      const cell = sdiCell(c.text);
      if(cell.bad){ out.unread.push({row: at, name, day: c.day, text: c.text, why: 'not a time'}); return; }
      cell.shifts.forEach(s => {
        const tags = sdiTags(s.words);
        sdiAdd(out, {name, day: c.day, start: s.start, end: s.end, side: sdiSide(s.words) || rowSide || mine.side || section.side,
          leader: tags.leader || rowTags.leader || !!mine.leader || section.leader, training: tags.training || rowTags.training || !!mine.training || section.training, row: at});
      });
    });
  });
  return out;
}

function sdiRows(rows, headerAt, weekDays){
  const out = sdiResult('rows');
  const kinds = rows[headerAt].map(sdiHeaderKind);
  const at = k => kinds.indexOf(k);
  rows.slice(headerAt + 1).forEach((row, i) => {
    const n = headerAt + 2 + i;
    const who = sdiWho(at('name') >= 0 ? row[at('name')] : `${row[at('first')] || ''} ${at('last') >= 0 ? row[at('last')] || '' : ''}`), name = who.name;
    if(!name || SDI_NOT_A_NAME.test(name) || !/[a-z]/i.test(name)) return;
    const dayText = sdiClean(row[at('day')]);
    const text = at('shift') >= 0 ? sdiClean(row[at('shift')]) : `${sdiClean(row[at('start')])} - ${sdiClean(row[at('end')])}`;
    if(!text.replace(/[-\s]/g, '') || SDI_OFF.test(text)) return;
    const d = sdiDay(dayText, weekDays);
    sdiNoteDate(out, d.iso, weekDays);
    if(d.day < 0){ out.unread.push({row: n, name, day: -1, text: `${dayText || 'no day'} · ${text}`, why: d.day === -2 ? 'a Sunday (closed)' : 'no day'}); return; }
    const cell = sdiCell(text);
    if(cell.bad || !cell.shifts.length){ out.unread.push({row: n, name, day: d.day, text, why: 'not a time'}); return; }
    const sideText = at('side') >= 0 ? row[at('side')] : '', roleText = at('role') >= 0 ? row[at('role')] : '';
    const tags = sdiTags(`${sideText} ${roleText}`);
    cell.shifts.forEach(s => sdiAdd(out, {name, day: d.day, start: s.start, end: s.end, side: sdiSide(s.words) || sdiSide(sideText) || sdiSide(roleText) || who.side,
      leader: tags.leader || sdiTags(s.words).leader || who.leader, training: tags.training || sdiTags(s.words).training || who.training, row: n}));
  });
  return out;
}

function sdiRead(rows, opts){
  const weekDays = (opts && opts.weekDays) || [];
  rows = (Array.isArray(rows) ? rows : []).map(r => (Array.isArray(r) ? r : []).map(sdiClean));   // every row kept, so a row number is the sheet's
  const none = sdiResult('');
  if(!rows.some(r => r.some(Boolean))){ none.error = 'That file is empty.'; return none; }
  const first = (rows[0] || []).map(h => h.replace(/^﻿/, '').toLowerCase());
  if(first.includes('employee') && first.includes('mon shift')) return sdiHotSchedules(rows);
  for(let i = 0; i < Math.min(rows.length, 30); i++){
    const seen = new Set(), dayCols = [];
    rows[i].forEach((cell, col) => {
      const d = sdiDay(cell, weekDays);
      if(d.day >= 0 && !seen.has(d.day)){ seen.add(d.day); dayCols.push({col, day: d.day, iso: d.iso}); }
    });
    if(dayCols.length >= 3) return sdiGrid(rows, i, dayCols, weekDays);
    const kinds = rows[i].map(sdiHeaderKind);
    const has = k => kinds.includes(k);
    if((has('name') || has('first')) && has('day') && (has('shift') || (has('start') && has('end')))) return sdiRows(rows, i, weekDays);
  }
  none.error = 'The hub couldn’t find the days in that file. It reads a row a person with a column a day (Mon to Sat), or a row a shift with Name, Day, Start and End.';
  return none;
}

// Text pasted from a spreadsheet (tabs between cells) or a CSV file's text.
function sdiRowsFromText(text){
  const t = String(text || '').replace(/^﻿/, '');
  const tabbed = t.split('\n').filter(l => l.includes('\t')).length;
  const sep = tabbed >= Math.max(1, t.split('\n').filter(l => l.trim()).length / 2) ? '\t' : ',';
  const rows = [];
  let row = [], field = '', quoted = false;
  for(let i = 0; i < t.length; i++){
    const c = t[i];
    if(quoted){
      if(c === '"'){ if(t[i + 1] === '"'){ field += '"'; i++; } else quoted = false; }
      else field += c;
    }else if(c === '"' && !field) quoted = true;
    else if(c === sep){ row.push(field); field = ''; }
    else if(c === '\r'){ /* the \n that follows ends the row */ }
    else if(c === '\n'){ row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if(field || row.length){ row.push(field); rows.push(row); }
  return rows;
}

if(typeof module !== 'undefined') module.exports = {sdiRead, sdiCell, sdiRange, sdiDay, sdiSide, sdiTags, sdiName, sdiRowsFromText};
