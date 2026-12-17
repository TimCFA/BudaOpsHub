// ===== EVENTS: READ A CALENDAR IMAGE =====
// Manage → Events can read the month's marketing calendar from the image the
// store already has (the PNG of the calendar template; Tim, Oct 2026), so the
// events aren't typed in by hand. Nothing is added until a manager checks
// the list it found and taps Add.
//
// The template is the same every month: a Sunday-to-Saturday grid of day
// squares, the month in big coral type above it, each event written in its
// key color (Red = App, Blue = Food Distribution, Purple = Cow in Community,
// Orange = In-Store, Green = Drive Thru, Black = Social; heads-ups like "No
// School" in slate gray), events that run several days as a colored bar
// across the week, Monthly Goals in the first Sunday, and the Pre-Checklist
// and Notes beside the grid. So the reader:
//   1. finds the grid lines (each square is a date),
//   2. reads the month from the title,
//   3. takes out the bars (their color is the kind, their ends the dates),
//   4. reads each square line by line, each line's kind from its ink color,
//   5. reads Monthly Goals, the Pre-Checklist and the Notes (attached to the
//      events they're headed with).
// The words are read on the device with Tesseract.js (open source OCR),
// loaded only when a manager picks an image; nothing is sent anywhere.
// Canva downloads a design of several pages as a zip (the calendar page and
// the events page, one PNG each; Tim's November 2026 calendar, Nov 4 2026),
// so a zip is taken as it comes: the page the grid is found on is the one
// read (upload-bundle.js's zip reader). The events page (one column per
// event: When, Where, What, Materials, the social post, Labor Needs) is read
// too, on its own or in the zip: each column goes onto its event as the
// event's details, a new event on the list or one already on the calendar.
// The events sheet can also come on its own with its dates written out
// (Tim's December 2026 Events, Dec 17 2026): "Thursday, December 10", a run
// ("Monday, December 7 to Saturday, December 19"), "All Month in December",
// two events stacked in a column. A run's details go on every event in it
// named alike (all twelve 12 Days of Christmas, one row on the review), and
// an event the calendar doesn't have yet is offered as a new one.
// Reading isn't perfect, which is why every event can be fixed or left out
// before it's added.

const EVI_TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
const EVI_TESS_OPTS = {
  workerPath: 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/worker.min.js',
  corePath: 'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.1.1',
  langPath: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
};
const EVI_WIDTH = 2000;   // the template's width; other sizes are scaled to it

// The key's inks, as the template prints them.
const EVI_INKS = [
  {kind: 'app', rgb: [220, 0, 48]},
  {kind: 'food', rgb: [60, 176, 200]},
  {kind: 'cow', rgb: [152, 72, 120]},
  {kind: 'instore', rgb: [224, 80, 4]},
  {kind: 'drivethru', rgb: [36, 156, 104]},
  {kind: 'social', rgb: [0, 0, 0]},
  {kind: 'note', rgb: [88, 100, 112]},
];
const EVI_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

// ----- Reading the words (no image needed: tests run these) -----

// The ink a pixel is written in, or null (paper, grid lines, day numbers).
function eviInkOf(r, g, b, tight){
  if(Math.min(r, g, b) > 200) return null;
  let best = null, bestD = tight ? 45 * 45 : 70 * 70;
  EVI_INKS.forEach(ink => {
    const d = (r - ink.rgb[0]) ** 2 + (g - ink.rgb[1]) ** 2 + (b - ink.rgb[2]) ** 2;
    if(d < bestD){ bestD = d; best = ink.kind; }
  });
  // The slate gray of heads-ups leans blue; the brownish grays of the grid
  // and the headings don't.
  if(best === 'note' && b - r < 10) return null;
  return best;
}

// "6-7 PM", "3pm-6pm", "11-12 PM & 6-7 PM", "6AM-4PM", "10:30AM-4PM",
// "11-8" (no am/pm: store hours, so a start of 5-11 is morning and an end
// of 1-10 evening) → {from, to, text} with 24-hour 'HH:MM', or null.
// OCR's slip on a bold time: "11am" reads as "1Mam" (the second 1 and the
// a run into an M). Applied to the text before it's parsed, and to the text
// an event is made from, so the time is found in it.
const eviFixTimeSlips = s => String(s || '').replace(/\b1?M(?=[ap]m\b)/g, '11');
function eviParseTime(text){
  const re = /(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\s*[-–—]\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\b/i;
  const m = eviFixTimeSlips(text).match(re);
  if(!m) return null;
  let [sh, sm, smer, eh, em, emer] = [+m[1], +(m[2] || 0), (m[3] || '').toLowerCase()[0], +m[4], +(m[5] || 0), (m[6] || '').toLowerCase()[0]];
  if(sh > 12 || eh > 12 || sm > 59 || em > 59 || sh === 0 || eh === 0) return null;
  const to24 = (h, mer) => mer === 'p' ? (h % 12) + 12 : mer === 'a' ? h % 12 : h;
  let end, start;
  if(emer) end = to24(eh, emer);
  else end = eh >= 1 && eh <= 10 ? eh + 12 : eh;              // store hours: an end of 1-10 is evening
  if(smer) start = to24(sh, smer);
  else if(emer){
    start = to24(sh, emer);
    if(start * 60 + sm >= end * 60 + em) start = to24(sh, 'a');   // "11-12 PM": 11 a.m.
  } else start = sh >= 5 && sh <= 11 ? sh : sh + 12;
  if(start * 60 + sm >= end * 60 + em) return null;
  const hhmm = (h, mm) => `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return {from: hhmm(start, sm), to: hhmm(end, em), text: m[0]};
}

// OCR's usual slips on this template's type.
// `partial`: a piece of a longer text (a wrapped line), so an open quote
// may close further on.
function eviCleanText(s, partial){
  const q = (String(s || '').match(/["“”]/g) || []).length;
  if(q % 2 && !partial) s = String(s).replace(/["“”]/g, ' ');
  // "(both stores}": a brace closing a parenthesis is a misread ")".
  const open = (String(s || '').match(/\(/g) || []).length, close = (String(s || '').match(/\)/g) || []).length;
  if(open > close) s = String(s).replace(/\}/g, ')');
  return String(s || '')
    .replace(/[|]{2,}/g, ' ')
    .replace(/[‘’`]/g, '’').replace(/[“”]/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/^[^A-Za-z0-9"\[(]+|[\s'|,;]+$/g, '')
    .trim();
}

// One square's block of same-colored lines → an event (no date yet):
// "Cow Bingo / 6-7 PM" → title Cow Bingo, 18:00–19:00; "12 Days of
// Christmas: / Medium Waffle Fries" → title and detail; black "Thanksgiving
// CLOSED" or store hours read as a heads-up, not a social post.
function eviEventFromText(text, kind){
  let t = eviFixTimeSlips(eviCleanText(text));
  if(!t || !/[a-z]/i.test(t)) return null;
  const ev = {kind};
  const time = eviParseTime(t);
  if(time){
    ev.from = time.from; ev.to = time.to;
    const at = t.indexOf(time.text);
    const rest = t.replace(time.text, '').replace(/\s*[&+]\s*\d{1,2}(:\d{2})?\s*(am|pm|a|p)?\s*[-–—]\s*\d{1,2}(:\d{2})?\s*(am|pm|a|p)?\b/i, extra => { ev.timeNote = (time.text + extra).replace(/\s+/g, ' ').trim(); return ''; });
    // Words after a time in the middle ("West Buda 1 Year Bday! / 5-8 PM
    // event / Free cookie (all day)") are the detail, not the name.
    const before = eviCleanText(rest.slice(0, at)), after = eviCleanText(rest.slice(at));
    if(/[a-z]/i.test(before) && /[a-z]/i.test(after)){ t = before; ev.after = after; }
    else t = eviCleanText(rest);
    if(ev.timeNote) ev.timeNote = `${time.text.trim()}${ev.timeNote.slice(time.text.trim().length)}`;
  }
  const colon = t.indexOf(':');
  if(colon > 2 && colon < t.length - 2){
    ev.title = eviCleanText(t.slice(0, colon));
    ev.detail = eviCleanText(t.slice(colon + 1));
  } else ev.title = t;
  const detail = [ev.detail, ev.after, ev.timeNote].filter(Boolean).join(' · ');
  if(detail) ev.detail = detail; else delete ev.detail;
  delete ev.after; delete ev.timeNote;
  if(kind === 'social' && /\bclosed\b|\beve\b|new year|christmas day|thanksgiving/i.test(ev.title)) ev.kind = 'note';
  if(!ev.title) return null;
  return ev;
}

// The OCR'd lines of the panel beside the grid → {checklist: [...], notes:
// [{heading, items}]}. Lines carry x0 (their left edge): in the Notes box a
// heading sits furthest left, a bullet a little in, its wrapped lines
// further in.
function eviPanelFromLines(lines){
  const clean = lines.map(l => ({x0: l.x0, text: eviCleanText(l.text, true)})).filter(l => l.text);
  const at = re => clean.findIndex(l => re.test(l.text));
  const iCheck = at(/^pre[\s-]*checklist/i), iNotes = at(/^notes\b/i);
  const checklist = [];
  if(iCheck >= 0){
    clean.slice(iCheck + 1, iNotes > iCheck ? iNotes : undefined).forEach(l => {
      const m = l.text.match(/^\s*\d{1,2}\s*[.)]\s*(.+)$/);
      if(m) checklist.push(eviCleanText(m[1]));
      else if(checklist.length) checklist[checklist.length - 1] += ' ' + l.text;
    });
  }
  const notes = [];
  if(iNotes >= 0){
    const body = clean.slice(iNotes + 1);
    const left = Math.min(...body.map(l => l.x0));
    const bullet = /^(?:[^A-Za-z0-9"(\[]{1,2}|[seoc])\s+/;
    body.forEach(l => {
      const off = l.x0 - left;
      const isBullet = bullet.test(l.text) || (off >= 6 && off < 20);
      if(off < 6 && !bullet.test(l.text)){
        // A heading that wrapped ("West Buda 1 Year Birthday / Celebration")
        // goes on the one above when that one has no items yet.
        const n = notes[notes.length - 1];
        if(n && !n.items.length) n.heading += ' ' + l.text.replace(/:$/, '').trim();
        else notes.push({heading: l.text.replace(/:$/, '').trim(), items: []});
        return;
      }
      const n = notes[notes.length - 1];
      if(!n) return;
      const text = l.text.replace(bullet, '').trim();
      if(isBullet || !n.items.length) n.items.push(text);
      else n.items[n.items.length - 1] += ' ' + text;
    });
  }
  return {checklist: checklist.map(t => eviCleanText(t)), notes: notes.filter(n => n.heading && n.items.length).map(n => ({heading: eviCleanText(n.heading), items: n.items.map(t => eviCleanText(t))}))};
}

const eviKey = s => String(s || '').toLowerCase().replace(/^\[[^\]]*\]\s*/, '').replace(/[^a-z0-9]+/g, ' ').trim();

// Attach each Notes heading's items to the events it names ("Fall
// Festival" → "[TBD] Fall Festival", "Community Drive" → "Start Community
// Drive"). Returns the headings that matched nothing.
function eviAttachNotes(events, notes){
  const unmatched = [];
  notes.forEach(n => {
    const h = eviKey(n.heading);
    if(h.length < 4){ unmatched.push(n.heading); return; }
    const hits = events.filter(ev => { const t = eviKey(ev.title); return t && (t.includes(h) || (h.includes(t) && t.length >= 6)); });
    if(!hits.length){ unmatched.push(n.heading); return; }
    hits.forEach(ev => { ev.notes = (ev.notes || []).concat(n.items); });
  });
  return unmatched;
}

// Bars that run on into the next week ("Winter Break - No School" on two
// rows) become one event when the second starts within three days of the
// first's end.
function eviMergeBars(bars){
  const out = [];
  bars.slice().sort((a, b) => a.start - b.start).forEach(b => {
    const prev = out.find(p => p.kind === b.kind && eviKey(p.title) === eviKey(b.title) && b.start - p.end <= 3 && b.start > p.end);
    if(prev) prev.end = Math.max(prev.end, b.end);
    else out.push({...b});
  });
  return out;
}

// The Sunday on or before the 1st: the grid's first square.
function eviGridStart(ym){
  const d = new Date(ym + '-01T00:00:00');
  d.setDate(d.getDate() - d.getDay());
  return d;
}
function eviDateAt(ym, index){
  const d = eviGridStart(ym);
  d.setDate(d.getDate() + index);
  return toLocalISODate(d);
}

// "November 2026" (or a misread like "Novembor 2026") → '2026-11'.
function eviMonthFromText(text){
  const words = String(text || '').toLowerCase().match(/[a-z]{3,}|\d{4}/g) || [];
  for(let i = 0; i < words.length; i++){
    const w = words[i];
    const mi = EVI_MONTHS.findIndex(m => m === w || (w.length >= 5 && m.slice(0, 4) === w.slice(0, 4)));
    if(mi < 0) continue;
    const y = words.slice(i + 1, i + 3).find(x => /^20\d\d$/.test(x));
    if(y) return `${y}-${String(mi + 1).padStart(2, '0')}`;
  }
  return null;
}

// Found items (with grid indexes) → events with dates for month `ym`. One
// written on a grey day of the month either side ("Start Community Drive"
// on Nov 30 of December's page) is kept but marked `outside`, so it starts
// unticked: that month's own calendar may have it already.
function eviDatedEvents(found, ym){
  const first = ym + '-01', last = (() => { const d = new Date(ym + '-01T00:00:00'); d.setMonth(d.getMonth() + 1); d.setDate(0); return toLocalISODate(d); })();
  const out = [];
  found.forEach(f => {
    if(f.kind === 'goal' || f.kind === 'checklist'){ out.push({...f, date: first, end: last}); return; }
    let date = eviDateAt(ym, f.start), end = eviDateAt(ym, f.end == null ? f.start : f.end);
    const ev = {...f};
    delete ev.start;
    if(end < first || date > last) ev.outside = true;
    else { if(date < first) date = first; if(end > last) end = last; }
    ev.date = date;
    if(end !== date) ev.end = end; else delete ev.end;
    out.push(ev);
  });
  return out;
}

// A small misread of a name the calendar already uses ("Community
// Outreact") → that name: the store's own titles first, then the spelling
// found most often on this page. Only names of 8+ letters, at most 2 off.
function eviDistance(a, b){
  if(Math.abs(a.length - b.length) > 2) return 3;
  const prev = Array.from({length: b.length + 1}, (_, j) => j);
  for(let i = 1; i <= a.length; i++){
    let diag = prev[0];
    prev[0] = i;
    for(let j = 1; j <= b.length; j++){
      const keep = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = keep;
    }
  }
  return prev[b.length];
}
function eviSnapTitles(found, known){
  const counts = {};
  found.forEach(f => { counts[f.title] = (counts[f.title] || 0) + 1; });
  const pool = [...new Set(known)].concat(Object.keys(counts).sort((a, b) => counts[b] - counts[a]));
  found.forEach(f => {
    if(f.title.length < 8 || known.includes(f.title)) return;
    const better = pool.find(t => t !== f.title && t.length >= 8 && (known.includes(t) || counts[t] > counts[f.title]) && eviDistance(f.title.toLowerCase(), t.toLowerCase()) <= 2);
    if(better) f.title = better;
  });
  return found;
}

// Already on the calendar: same day and the same name.
function eviIsDuplicate(ev, list){
  return list.some(x => x.date === ev.date && eviKey(x.title) === eviKey(ev.title) && (x.end || x.date) === (ev.end || ev.date));
}

// ----- The events page (no image needed: tests run these) -----
// The template's second page: a column per event, "Friday, 11/6/26" and its
// name at the top, then When / Where / What, Materials (bullets), the social
// post in quotes, Labor Needs and, for a big event, more sections ("Event
// Concept", "Timing & Logistics"). Each becomes one line of the event's
// `details` (events.js), kept apart from the calendar's short Notes.

const EVI_DETAIL_DATE = /\b(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+(\d{1,2})\s*[\/.]\s*(\d{1,2})\s*[\/.]\s*(\d{2,4})\b/i;
const EVI_DETAIL_LABEL = /^(when|where|what|theme|materials|labor needs|truck needs|donation drop-off|date|supplies|time|who|cost)\s*:\s*/i;
const EVI_DETAILS_MAX = 40;

// "Friday, 11/6/26" → '2026-11-06', or null.
function eviDetailDate(text){
  const m = String(text || '').match(EVI_DETAIL_DATE);
  if(!m) return null;
  const mo = +m[1], d = +m[2];
  let y = +m[3];
  if(y < 100) y += 2000;
  if(mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2020 || y > 2100) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// The December 2026 sheet writes its headings out (Tim, Dec 17 2026):
// "Thursday, December 10", a run over two lines ("Monday, December 7 to /
// Saturday, December 19", "Friday, December 11 – / Thursday, December 24")
// or "All Month in December", and it can stack two events in a column. A
// written heading starts its line and is nothing but the date (a sentence
// like "December 11-24! Each featured day…" isn't one); the year comes from
// the event's own When line, else the year that month is nearest.
const EVI_MONTH_WORD = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const EVI_WRITTEN_DATE = new RegExp(`^(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\\.?,?\\s+)?${EVI_MONTH_WORD}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, 'i');
const EVI_ALL_MONTH = new RegExp(`^all\\s+month\\s+(?:in|of)\\s+${EVI_MONTH_WORD}\\b`, 'i');
const eviMonthNo = w => EVI_MONTHS.findIndex(m => m.startsWith(String(w).toLowerCase().slice(0, 3))) + 1;
const eviTrimEnd = s => String(s || '').replace(/^[\s,.:;!|]+|[\s,.:;!|]+$/g, '');

// A heading line (and the line after, for a run) → {mo, d, end: {mo, d} or
// null, month: true for all month, used: lines taken}, or null.
function eviWrittenHeading(text, next){
  const t = eviCleanText(text, true);
  const all = t.match(EVI_ALL_MONTH);
  if(all) return eviTrimEnd(t.slice(all[0].length)) ? null : {mo: eviMonthNo(all[1]), d: 1, end: null, month: true, used: 1};
  const m = t.match(EVI_WRITTEN_DATE);
  if(!m) return null;
  const out = {mo: eviMonthNo(m[1]), d: +m[2], end: null, used: 1};
  let rest = t.slice(m[0].length).replace(/^,?\s*20\d\d\b/, '');
  const to = rest.match(/^\s*(?:to|through|thru|[-–—])\s*/i);
  if(to){
    rest = rest.slice(to[0].length);
    const end = rest.match(EVI_WRITTEN_DATE), day = rest.match(/^(\d{1,2})(?:st|nd|rd|th)?\b/);
    if(end){ out.end = {mo: eviMonthNo(end[1]), d: +end[2]}; rest = rest.slice(end[0].length); }
    else if(day){ out.end = {mo: out.mo, d: +day[1]}; rest = rest.slice(day[0].length); }
    else if(!eviTrimEnd(rest) && next){
      const n = eviCleanText(next, true).match(EVI_WRITTEN_DATE);
      if(n && !eviTrimEnd(eviCleanText(next, true).slice(n[0].length).replace(/^,?\s*20\d\d\b/, ''))){ out.end = {mo: eviMonthNo(n[1]), d: +n[2]}; out.used = 2; }
    }
    rest = rest.replace(/^,?\s*20\d\d\b/, '');
  }
  if(eviTrimEnd(rest)) return null;
  if(out.mo < 1 || out.d < 1 || out.d > 31 || (out.end && (out.end.mo < 1 || out.end.d < 1 || out.end.d > 31))) return null;
  return out;
}
// The year a written heading means: one printed in its own lines (the When
// line's "December 10, 2026"), else the year that month is nearest today.
function eviHeadingYear(h, texts, today){
  const m = (texts || []).join(' ').match(/\b(20\d\d)\b/);
  if(m) return +m[1];
  const now = today || new Date();
  const y = now.getFullYear(), diff = h.mo - (now.getMonth() + 1);
  return diff < -6 ? y + 1 : diff > 6 ? y - 1 : y;
}
// A heading and its year → {date, end} ('YYYY-MM-DD'; end only for a run).
function eviHeadingDates(h, year){
  const iso = (y, mo, d) => `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if(h.month) return {date: iso(year, h.mo, 1), end: iso(year, h.mo, new Date(year, h.mo, 0).getDate())};
  const date = iso(year, h.mo, h.d);
  if(!h.end) return {date};
  const end = iso(h.end.mo < h.mo ? year + 1 : year, h.end.mo, h.end.d);
  return end > date ? {date, end} : {date};
}

// An emoji read as type: "#%", "$%", "¥", "[#]", "#2", "+»". ("&", "-", "|"
// and "+" are words here.)
function eviJunkWord(w){
  if(/^[&|\/+:–—-]$/.test(w)) return false;
  w = String(w).replace(/^["“”]+|["“”]+$/g, '');   // "“#2" opening a post is still the emoji
  return !/[A-Za-z0-9]/.test(w) || /^[\[(]?[#$%*£¥®©™+»«]+\d?[\])]?$/.test(w);
}
// A line, emoji dropped; a comma ending it stays, since the next line runs on.
const eviDetailClean = s => {
  const t = eviCleanText(String(s || '').replace(/[™®©]/g, '').split(/\s+/).filter(w => w && !eviJunkWord(w)).join(' '), true);
  return t && /,\s*$/.test(String(s || '')) && !/,$/.test(t) ? t + ',' : t;
};

// One column's OCR'd lines ({text, x0, y0}) → {date, title, details: [...],
// from, to} (the time from its When line), or null without a date heading.
const eviSortLines = lines => (lines || []).map(l => ({text: String(l.text || '').trim(), x0: +l.x0 || 0, y0: +l.y0 || 0})).filter(l => l.text).sort((a, b) => a.y0 - b.y0);
// Where the written headings start in a column's lines: [{k, h}].
function eviWrittenHeadings(ls){
  const out = [];
  for(let k = 0; k < ls.length; k++){
    if(EVI_DETAIL_LABEL.test(eviDetailClean(ls[k].text))) continue;
    const h = eviWrittenHeading(ls[k].text, ls[k + 1] && ls[k + 1].text);
    if(h){ out.push({k, h}); k += h.used - 1; }
  }
  return out;
}
// A column → its events ([] for none): one a written heading, else the one
// under its numbered date.
function eviDetailsFromLines(lines, today){
  const ls = eviSortLines(lines);
  const heads = eviWrittenHeadings(ls);
  const parts = heads.length > 1 ? heads.map((x, n) => ls.slice(x.k, n + 1 < heads.length ? heads[n + 1].k : ls.length)) : [ls];
  return parts.map(p => eviDetailFromLines(p, today)).filter(Boolean);
}
function eviDetailFromLines(lines, today){
  const ls = eviSortLines(lines);
  const written = eviWrittenHeadings(ls)[0];
  const iDate = written ? written.k : ls.findIndex(l => eviDetailDate(l.text));
  if(iDate < 0) return null;
  let date = written ? null : eviDetailDate(ls[iDate].text), end = null;
  if(written){
    const at = eviHeadingDates(written.h, eviHeadingYear(written.h, ls.map(l => l.text), today));
    date = at.date; end = at.end || null;
  }
  // The name: the line or two under the date, down to the first label.
  let i = iDate + (written ? written.h.used : 1);
  const title = [];
  while(i < ls.length && title.length < 3 && !EVI_DETAIL_LABEL.test(eviDetailClean(ls[i].text))){ title.push(eviDetailClean(ls[i].text)); i++; }
  const body = ls.slice(i);
  const steps = body.slice(1).map((l, k) => l.y0 - body[k].y0).sort((a, b) => a - b);
  const pitch = steps.length ? steps[Math.floor(steps.length / 2)] : 0;
  const breakAt = k => k > 0 && k < body.length && pitch > 0 && body[k].y0 - body[k - 1].y0 > pitch * 1.5;
  const left = body.length ? Math.min(...body.map(l => l.x0)) : 0;
  const items = [];
  let cur = null, inQuote = false, lastBullet = false;
  const start = (label, heading) => { cur = {label, heading: !!heading, parts: []}; items.push(cur); return cur; };
  const add = (t, bullet) => { if(!cur) start(''); if(t) cur.parts.push({t, b: !!bullet}); };
  // An emoji read as a letter or two at the end of a paragraph ("this fall. We").
  const tail = (t, k) => (k === body.length - 1 || breakAt(k + 1)) ? t.replace(/([.!?"])\s+[A-Za-z]{1,2}$/, '$1') : t;
  body.forEach((l, k) => {
    const raw = l.text, off = l.x0 - left;
    // Far in from the column's edge isn't its text: a QR code's caption read
    // as noise ("EL So Scan here…"), a stray mark.
    if(off > 60) return;
    const first = raw.split(/\s+/)[0], rest = raw.slice(first.length).trim();
    const t = tail(eviDetailClean(raw), k), restClean = tail(eviDetailClean(rest), k);
    const label = t.match(EVI_DETAIL_LABEL);
    if(label){
      inQuote = false; lastBullet = false;
      start(label[1].toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()));
      add(t.slice(label[0].length));
      return;
    }
    if(inQuote){ add(t); if(/["”]\s*$/.test(raw)) inQuote = false; return; }
    // A section heading: an emoji, then a few words in title case ("Timing
    // & Logistics"), not a sentence ("📍 Chick-fil-A West Buda only. We…").
    const heading = off < 8 && (eviJunkWord(first) || first === '&') && restClean && restClean.split(' ').length <= 9 && /^[A-Z]/.test(restClean) && !/[.!?]/.test(restClean);
    if(heading){ lastBullet = false; start(restClean.replace(/:$/, ''), true); return; }
    if(/^["“]/.test(raw)){
      lastBullet = false;
      if(cur && cur.heading && !cur.parts.length){ add(t); return; }   // the heading's own first line
      start('Social blurb');
      add(t);
      inQuote = !/["”]\s*$/.test(raw);
      return;
    }
    const glyph = /^(?:eo|[eo*¢«»•·+]|\+»|\*\])$/.test(first) || eviJunkWord(first);
    // An emoji opening a paragraph after a gap ("🎄 Let's get crafty…") isn't a bullet.
    if(glyph && rest && (off >= 6 || (eviJunkWord(first) && !breakAt(k)))){ add(restClean, true); lastBullet = true; return; }
    if(lastBullet && !breakAt(k) && (off >= 20 || /^[a-z]/.test(t))){ cur.parts[cur.parts.length - 1].t += ' ' + t; return; }
    lastBullet = false;
    if(breakAt(k) || !cur || cur.label === 'Social blurb'){ start(''); add(t); return; }
    add(t);
  });
  // Bullets run on with "; " ("Materials: DJ; Photobooth"), or a space after a sentence.
  const text = it => it.parts.reduce((s, p, k) => s + (k ? (p.b && it.parts[k - 1].b && !/[.!?]$/.test(it.parts[k - 1].t) ? '; ' : ' ') : '') + p.t, '').trim();
  const details = items.map(it => {
    let body = text(it);
    if(!body) return '';
    if(it.label === 'Social blurb') body = `"${body.replace(/^"+|"+$/g, '')}"`;
    return it.label ? `${it.label}: ${body}` : body;
  }).filter(s => s && /[a-z]/i.test(s));
  const when = items.find(it => it.label === 'When');
  details.splice(0, details.length, ...eviMergeLines([], details));   // a line the page says twice, once
  const time = when ? eviParseTime(text(when)) : null;
  const out = {date, title: title.join(' '), details};
  if(end) out.end = end;
  if(time){ out.from = time.from; out.to = time.to; }
  return out;
}

// Which events an events-page column belongs to (their indexes in
// `events`): that day's events whose names share most of its words ("West
// Buda 1 Year Birthday" → "West Buda 1 Year Bday!"); failing that the
// closest, or the day's only event that isn't a heads-up.
const EVI_SMALL_WORDS = new Set(['the', 'a', 'an', 'and', 'of', 'for', 'to', 'am', 'pm', 'only', 'event']);
function eviTitleScore(a, b){
  const words = s => new Set(eviKey(s).split(' ').filter(w => w && !EVI_SMALL_WORDS.has(w)));
  const A = words(a), B = words(b);
  if(!A.size || !B.size) return 0;
  let n = 0;
  A.forEach(w => { if(B.has(w)) n++; });
  return n / Math.min(A.size, B.size);
}
// Named alike for a run: two words in common, or every word of a one-word
// name ("End Community Drive" yes; "Community Outreach", "Christmas Eve" no).
function eviSameName(a, b){
  const words = s => new Set(eviKey(s).split(' ').filter(w => w && !EVI_SMALL_WORDS.has(w)));
  const A = words(a), B = words(b);
  let n = 0;
  A.forEach(w => { if(B.has(w)) n++; });
  return n >= Math.min(2, A.size, B.size) && n > 0;
}
function eviDetailMatches(d, events){
  // A run (a drive, 12 Days, all month): every event in it named alike.
  if(d.end){
    const inRun = (events || []).map((ev, i) => ({ev, i})).filter(x => x.ev && x.ev.date && x.ev.kind !== 'goal' && x.ev.kind !== 'checklist'
      && x.ev.date <= d.end && (x.ev.end || x.ev.date) >= d.date && eviSameName(d.title, x.ev.title));
    if(inRun.length) return inRun.map(x => x.i);
  }
  const day = (events || []).map((ev, i) => ({ev, i})).filter(x => x.ev && x.ev.date === d.date && x.ev.kind !== 'goal' && x.ev.kind !== 'checklist')
    .map(x => ({...x, s: eviTitleScore(d.title, x.ev.title)}));
  const good = day.filter(x => x.s >= 0.5);
  if(good.length) return good.map(x => x.i);
  const best = day.filter(x => x.s > 0).sort((a, b) => b.s - a.s)[0];
  if(best) return [best.i];
  const real = day.filter(x => x.ev.kind !== 'note');
  return real.length === 1 ? [real[0].i] : [];
}

// Lines added to the ones an event has, each once.
function eviMergeLines(have, more){
  const out = Array.isArray(have) ? have.slice() : [];
  const keys = new Set(out.map(eviKey));
  (more || []).forEach(t => { const k = eviKey(t); if(k && !keys.has(k)){ keys.add(k); out.push(t); } });
  return out.slice(0, EVI_DETAILS_MAX);
}
// The column's details on the event (and its time, when the event has none).
function eviApplyDetail(ev, d){
  ev.details = eviMergeLines(ev.details, d.details);
  if(!ev.details.length) delete ev.details;
  if(!ev.from && !ev.to && d.from && d.to){ ev.from = d.from; ev.to = d.to; }
  return ev;
}
// What applying it would change: {adds: new lines, time: 'HH:MM–HH:MM' or ''}.
function eviDetailChange(ev, d){
  const had = Array.isArray(ev.details) ? ev.details.length : 0;
  return {adds: eviMergeLines(ev.details, d.details).length - had, time: !ev.from && !ev.to && d.from && d.to ? `${d.from}–${d.to}` : ''};
}

// ----- Reading the image (in the browser) -----

let eviTesseract = null;   // the loaded library's promise
function eviLoadTesseract(){
  if(window.Tesseract) return Promise.resolve(window.Tesseract);
  if(!eviTesseract){
    eviTesseract = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = EVI_TESSERACT;
      s.onload = () => window.Tesseract ? resolve(window.Tesseract) : reject(new Error('The reader didn’t load.'));
      s.onerror = () => { eviTesseract = null; reject(new Error('Couldn’t load the reader — check the connection and try again.')); };
      document.head.appendChild(s);
    });
  }
  return eviTesseract;
}

function eviLoadImage(file){
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file isn’t an image this device can open. Use the PNG or JPG of the calendar.')); };
    img.src = url;
  });
}

// The images a picked file holds: the file itself, or the pages of the zip
// Canva downloads (a page named "Calendar" first, then the rest in order).
async function eviPagesOf(file){
  if(!/\.zip$/i.test(file.name || '') && !/zip/i.test(file.type || '')) return [file];
  if(typeof duLoadJsZip !== 'function') throw new Error('The zip reader isn’t on this page. Unzip the download and pick the calendar’s PNG.');
  const JSZip = await duLoadJsZip();
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const pages = Object.values(zip.files).filter(e => !e.dir && !/(^|\/)(__MACOSX|\.)/.test(e.name) && /\.(png|jpe?g|webp)$/i.test(e.name));
  if(!pages.length) throw new Error('That zip has no PNG or JPG in it. Use Canva’s download of the calendar.');
  pages.sort((a, b) => /calendar/i.test(b.name) - /calendar/i.test(a.name));
  const out = [];
  for(const e of pages.slice(0, 6)){
    const blob = await e.async('blob');
    out.push(new File([blob], e.name.split('/').pop(), {type: /png$/i.test(e.name) ? 'image/png' : /webp$/i.test(e.name) ? 'image/webp' : 'image/jpeg'}));
  }
  return out;
}

// The grid's lines: rows and columns of the template's gray rule. `light`:
// a screenshot of the calendar rather than the template's PNG draws the rule
// lighter (and scaling it up lightens it more), so a second look takes paler
// gray (Tim's November calendar, Oct 19 2026).
function eviFindGrid(data, W, H, light){
  const px = (x, y) => { const i = (y * W + x) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  const isRule = (r, g, b) => Math.abs(r - g) < 16 && Math.abs(g - b) < 16 && r > 85 && r < (light ? 222 : 175);
  const merge = list => list.reduce((acc, v) => { if(acc.length && v - acc[acc.length - 1].last <= 3){ acc[acc.length - 1].last = v; } else acc.push({first: v, last: v}); return acc; }, []).map(g => Math.round((g.first + g.last) / 2));
  const xs = [], ys = [];
  const xMax = Math.round(W * 0.82);
  for(let y = Math.round(H * 0.12); y < H - 10; y++){
    let n = 0, total = 0;
    for(let x = 20; x < xMax; x += 4){ total++; if(isRule(...px(x, y))) n++; }
    if(n > total * 0.7) ys.push(y);
  }
  const rows = merge(ys);
  if(rows.length < 2) return null;
  for(let x = 10; x < W - 10; x++){
    let n = 0, total = 0;
    for(let y = rows[0] + 6; y < rows[rows.length - 1] - 6; y += 4){ total++; if(isRule(...px(x, y))) n++; }
    if(n > total * 0.6) xs.push(x);
  }
  const cols = merge(xs);
  if(cols.length < 8) return null;
  // The seven columns: the run of eight lines with even spacing.
  let best = null;
  for(let i = 0; i + 7 < cols.length; i++){
    const run = cols.slice(i, i + 8), w = (run[7] - run[0]) / 7;
    if(run.every((c, k) => Math.abs(c - (run[0] + w * k)) < w * 0.12)){ best = run; break; }
  }
  if(!best) return null;
  const h = rows.length > 2 ? Math.min(...rows.slice(1).map((r, i) => r - rows[i])) : (best[1] - best[0]) * 0.85;
  // A bottom rule drawn lighter than the rest (Canva's PNG draws the last
  // one paler): look for it a row's height below the last, taking paler
  // gray, and keep going while one is there (the template has seven).
  const isPale = (r, g, b) => Math.abs(r - g) < 16 && Math.abs(g - b) < 16 && r > 85 && r < 222;
  const ruleAt = y => { let n = 0, total = 0; for(let x = best[0] + 4; x < best[7] - 4; x += 4){ total++; if(isPale(...px(x, y))) n++; } return n > total * 0.7; };
  while(rows.length < 7 && rows[rows.length - 1] + h < H - 20){
    const next = Math.round(rows[rows.length - 1] + h);
    let found = null;
    for(let d = 0; d <= 5 && found == null; d++){ if(ruleAt(next + d)) found = next + d; else if(d && ruleAt(next - d)) found = next - d; }
    if(found == null){ if(rows.length >= 6) break; found = next; }
    rows.push(found);
  }
  return {cols: best, rows};
}

// A crop of the page as black type on white, ready to read: `keep(r,g,b)`
// says which pixels are type. Scaled up for small print.
function eviCrop(src, x0, y0, w, h, keep, scale, binary){
  const s = scale || 2;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * s)); c.height = Math.max(1, Math.round(h * s));
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.drawImage(src, x0, y0, w, h, 0, 0, c.width, c.height);
  const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
  // Type goes dark gray by how far it is from the paper (its soft edges
  // stay soft, which reads better than pure black and white); the rest white.
  for(let i = 0; i < d.length; i += 4){
    const lo = Math.min(d[i], d[i + 1], d[i + 2]);
    const on = keep(d[i], d[i + 1], d[i + 2]);
    const v = !on ? 255 : binary ? 0 : Math.max(0, 255 - Math.round((255 - lo) * 1.8));
    d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

const EVI_SCALE = 3;   // squares are read at 3x: the times are small bold type

// Type, as opposed to paper, the grid's rule or a grey day number of the
// months either side (neutral light grays). Beige headings ("Monthly
// Goals") count.
function eviIsType(r, g, b){
  return Math.min(r, g, b) < 235 && !(Math.max(r, g, b) - Math.min(r, g, b) < 10 && r > 140);
}

// Blank the day number in a square's top-left corner: the first run of
// type there (digits sit 1-2 px apart; the next word is further off), no
// wider than two digits.
function eviBlankDayNumber(pg, data, W, x0, y0){
  // The number's color: the darkest pixel where it sits (coral on
  // weekends, slate on weekdays); the first dark pixel met is a soft edge
  // the core isn't near. A word touching it in another color is left alone.
  let tone = null;
  for(let y = y0 + 2; y < y0 + 26; y++) for(let x = x0 + 1; x < x0 + 14; x++){
    const i = (y * W + x) * 4, lo = Math.min(data[i], data[i + 1], data[i + 2]);
    if(lo <= 170 && (!tone || lo < Math.min(...tone))) tone = [data[i], data[i + 1], data[i + 2]];
  }
  if(!tone) return;
  const near = (i, t) => (data[i] - t[0]) ** 2 + (data[i + 1] - t[1]) ** 2 + (data[i + 2] - t[2]) ** 2 < 70 * 70;
  // The number's soft edge: its color faded toward the paper (the same
  // tone, lighter). Left in place, the edge reads as "25>" for "23".
  const fadeOf = (i, t) => {
    const k = Math.max(0, Math.min(1, (255 - Math.min(data[i], data[i + 1], data[i + 2])) / (255 - Math.min(...t))));
    return [0, 1, 2].every(c => Math.abs(data[i + c] - (255 - k * (255 - t[c]))) < 28);
  };
  const inkCol = x => {
    for(let y = y0 + 2; y < y0 + 26; y++){
      const i = (y * W + x) * 4;
      if(Math.min(data[i], data[i + 1], data[i + 2]) > 170) continue;
      if(near(i, tone)) return true;
    }
    return false;
  };
  let start = -1, end = -1, gap = 0;
  for(let x = x0 + 1; x < x0 + 44; x++){
    if(inkCol(x) && (start >= 0 || x < x0 + 14)){ if(start < 0) start = x; end = x; gap = 0; }
    else if(start >= 0 && ++gap > 4) break;
  }
  if(start < 0) return;
  end = Math.min(end, start + 22);   // two digits at most
  const img = pg.getImageData(start - 1, y0 + 1, end - start + 3, 26);
  for(let y = y0 + 1; y < y0 + 27; y++) for(let x = start - 1; x <= end + 1; x++){
    const i = (y * W + x) * 4;
    if(Math.min(data[i], data[i + 1], data[i + 2]) > 245 || !near(i, tone) && !fadeOf(i, tone) && Math.min(data[i], data[i + 1], data[i + 2]) < 200) continue;
    data[i] = data[i + 1] = data[i + 2] = 255;
    const j = ((y - y0 - 1) * img.width + (x - start + 1)) * 4;
    img.data[j] = img.data[j + 1] = img.data[j + 2] = 255;
  }
  pg.putImageData(img, start - 1, y0 + 1);
}

async function eviRead(worker, canvas, psm){
  await worker.setParameters({tessedit_pageseg_mode: String(psm)});
  const {data} = await worker.recognize(canvas, {}, {blocks: true});
  const lines = [];
  (data.blocks || []).forEach(b => (b.paragraphs || []).forEach(p => (p.lines || []).forEach(l => lines.push({text: l.text, conf: l.confidence, ...l.bbox, words: (l.words || []).map(w => ({text: w.text, ...w.bbox}))}))));
  return lines;
}

// Which ink a line of a square is written in: the most common close match
// among its pixels.
function eviLineInk(data, W, box){
  const counts = {};
  for(let y = Math.max(0, box.y0); y < box.y1; y++){
    for(let x = Math.max(0, box.x0); x < box.x1; x++){
      const i = (y * W + x) * 4;
      const k = eviInkOf(data[i], data[i + 1], data[i + 2], true);
      if(k) counts[k] = (counts[k] || 0) + 1;
    }
  }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return best && best[1] >= 8 ? best[0] : null;
}

// A picked image drawn at the template's width.
async function eviPageCanvas(file){
  const img = await eviLoadImage(file);
  const W = EVI_WIDTH, H = Math.round(img.naturalHeight * EVI_WIDTH / img.naturalWidth);
  const page = document.createElement('canvas');
  page.width = W; page.height = H;
  const pg = page.getContext('2d', {willReadFrequently: true});
  pg.fillStyle = '#fff'; pg.fillRect(0, 0, W, H);
  pg.drawImage(img, 0, 0, W, H);
  return {page, pg, data: pg.getImageData(0, 0, W, H).data, W, H};
}

// The events page's columns: runs of type with a clear gap between them.
function eviDetailColumns(data, W, H){
  const ink = new Array(W).fill(0);
  for(let y = 0; y < H; y += 2) for(let x = 0; x < W; x++){ const i = (y * W + x) * 4; if(Math.min(data[i], data[i + 1], data[i + 2]) < 200) ink[x]++; }
  return eviSplitWide(eviInkRuns(ink, 25), ink);
}
// Runs of inked x (gaps under `join` closed), each 150 wide at least.
function eviInkRuns(ink, join){
  const runs = [];
  let s = -1;
  for(let x = 0; x <= ink.length; x++){
    if(x < ink.length && ink[x]){ if(s < 0) s = x; }
    else if(s >= 0){ if(runs.length && s - runs[runs.length - 1][1] < join) runs[runs.length - 1][1] = x; else runs.push([s, x]); s = -1; }
  }
  return runs.filter(([a, b]) => b - a >= 150);
}
// Columns set close together (the December 2026 sheet's first two sit 14 px
// apart) read as one run twice the others' width: it's cut at its widest
// clear gaps, one per column it holds.
function eviSplitWide(runs, ink){
  if(runs.length < 2) return runs;
  const widths = runs.map(([a, b]) => b - a).sort((a, b) => a - b);
  const typical = widths[Math.floor((widths.length - 1) / 2)];
  const out = [];
  runs.forEach(([a, b]) => {
    const k = Math.round((b - a) / typical);
    if(k < 2){ out.push([a, b]); return; }
    const gaps = [];
    let s = -1;
    for(let x = a; x < b; x++){
      if(!ink[x]){ if(s < 0) s = x; }
      else if(s >= 0){ if(x - s >= 6) gaps.push([s, x]); s = -1; }
    }
    const cuts = gaps.sort((p, q) => (q[1] - q[0]) - (p[1] - p[0])).slice(0, k - 1).sort((p, q) => p[0] - q[0]);
    let from = a;
    cuts.forEach(([g0, g1]) => { out.push([from, g0]); from = g1; });
    out.push([from, b]);
  });
  return out.filter(([a, b]) => b - a >= 150);
}

// The events page → [{date, title, details, from, to}], one per column
// headed with a date; [] for a page that isn't one.
async function eviReadDetailPage(worker, c){
  const out = [];
  for(const [a, b] of c.cols){
    const x0 = Math.max(0, a - 8), w = Math.min(c.W, b + 8) - x0;
    const head = await eviRead(worker, eviCrop(c.page, x0, 0, w, Math.min(c.H, Math.max(140, Math.round(c.H * 0.1))), eviIsType, 2), 6);
    if(!head.some((l, k) => eviDetailDate(l.text) || eviWrittenHeading(l.text, head[k + 1] && head[k + 1].text))) continue;
    const lines = (await eviRead(worker, eviCrop(c.page, x0, 0, w, c.H, eviIsType, 2), 4))
      .filter(l => l.conf >= 30).map(l => ({text: l.text, x0: l.x0 / 2, y0: l.y0 / 2}));
    eviDetailsFromLines(lines).forEach(d => { if(d.details.length) out.push(d); });
  }
  return out;
}

// The whole page → {month, found: [{kind, title, detail, from, to, notes,
// start, end (grid indexes)}], unmatchedNotes, details (the events page's)}.
async function eviReadCalendar(file, progress){
  const say = typeof progress === 'function' ? progress : () => {};
  say('Opening the image…');
  const pages = await eviPagesOf(file);
  // The page with the grid is the calendar; any other may be the events page.
  let cal = null;
  const others = [];
  for(const p of pages){
    const c = await eviPageCanvas(p);
    if(!cal){
      const {data, W, H} = c;
      const grid = eviFindGrid(data, W, H) || eviFindGrid(data, W, H, true);
      if(grid){ cal = {...c, grid}; continue; }
    }
    c.cols = eviDetailColumns(c.data, c.W, c.H);
    c.data = null;
    if(c.cols.length) others.push(c);
  }
  const notFound = pages.length > 1
    ? 'Couldn’t find the calendar grid or the events page in that zip. Use Canva’s download of the month’s calendar.'
    : 'Couldn’t find the calendar grid or an events page. Use the month’s calendar page or its events page (the PNGs of the template).';
  if(!cal && !others.length) throw new Error(notFound);

  say('Loading the reader…');
  const T = await eviLoadTesseract();
  const worker = await T.createWorker('eng', 1, EVI_TESS_OPTS);
  try{
    let details = [];
    for(const c of others){
      say('Reading the event details…');
      details = details.concat(await eviReadDetailPage(worker, c));
    }
    if(!cal){
      if(!details.length) throw new Error(notFound);
      return {month: details[0].date.slice(0, 7), found: [], unmatchedNotes: [], details};
    }
    const {page, pg, W, H, grid} = cal;
    let {data} = cal;
    const {cols, rows} = grid;
    const colW = (cols[7] - cols[0]) / 7;

    // 2. The month, from the big title above the grid.
    say('Reading the month…');
    const titleLines = await eviRead(worker, eviCrop(page, 0, Math.max(0, rows[0] - 220), cols[4], 200, (r, g, b) => r > 180 && g > 100 && g < 190 && b > 80 && b < 170 && r - b > 50, 1, true), 6);
    const month = eviMonthFromText(titleLines.map(l => l.text).join(' '));

    // 3. Bars across the week: a run of one ink wider than a square, a
    // band 14-50 px tall.
    say('Reading the bars…');
    const bars = [];
    for(let r = 0; r + 1 < rows.length; r++){
      const bandRuns = [];
      for(let y = rows[r] + 4; y < rows[r + 1] - 2; y++){
        let runInk = null, runStart = 0;
        const flush = x => { if(runInk && x - runStart > colW * 1.2) bandRuns.push({y, ink: runInk, x0: runStart, x1: x}); };
        for(let x = cols[0] + 2; x < cols[7] - 2; x++){
          const i = (y * W + x) * 4;
          const k = eviInkOf(data[i], data[i + 1], data[i + 2], true);
          if(k === runInk) continue;
          // The white type on a bar (and its soft edges) doesn't end it, as
          // long as the bar's color picks up again within 40 px.
          if(runInk){
            let resumes = false;
            for(let j = 1; j < 40 && x + j < cols[7]; j++){ const q = ((y * W) + x + j) * 4; if(eviInkOf(data[q], data[q + 1], data[q + 2], true) === runInk){ resumes = true; x += j - 1; break; } }
            if(resumes) continue;
          }
          flush(x);
          runInk = k; runStart = x;
        }
        flush(cols[7] - 2);
      }
      // Rows of runs → bars.
      bandRuns.forEach(run => {
        const bar = bars.find(b => b.row === r && b.ink === run.ink && run.y - b.y1 <= 2 && Math.abs(run.x0 - b.x0) < 30 && Math.abs(run.x1 - b.x1) < 30);
        if(bar){ bar.y1 = run.y; } else bars.push({row: r, ink: run.ink, x0: run.x0, x1: run.x1, y0: run.y, y1: run.y});
      });
    }
    const realBars = bars.filter(b => b.y1 - b.y0 >= 14 && b.y1 - b.y0 <= 50);
    const barItems = [];
    for(const b of realBars){
      const lines = await eviRead(worker, eviCrop(page, b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0 + 1, (r, g, bb) => Math.min(r, g, bb) > 200, 2, true), 7);
      const text = lines.map(l => l.text).join(' ');
      const col = x => Math.max(0, Math.min(6, Math.floor((x - cols[0]) / colW)));
      const ev = eviEventFromText(text, b.ink);
      if(ev) barItems.push({...ev, start: b.row * 7 + col(b.x0 + 4), end: b.row * 7 + col(b.x1 - 4)});
      // The bar is read: blank it so the square under it reads clean.
      pg.fillStyle = '#fff'; pg.fillRect(b.x0 - 2, b.y0 - 2, b.x1 - b.x0 + 4, b.y1 - b.y0 + 5);
    }
    data = pg.getImageData(0, 0, W, H).data;

    // 4. Each square, line by line (day numbers blanked first, so text
    // running into the next square doesn't pick one up).
    for(let r = 0; r + 1 < rows.length; r++) for(let c = 0; c < 7; c++) eviBlankDayNumber(pg, data, W, cols[c] + 1, rows[r] + 1);
    const found = [];
    let goals = null;
    const squares = (rows.length - 1) * 7;
    for(let r = 0; r + 1 < rows.length; r++){
      for(let c = 0; c < 7; c++){
        say(`Reading the days… ${r * 7 + c + 1} of ${squares}`);
        // The first column's text can run past the grid's left edge.
        // The Sunday column's text can run past the grid's lines on both sides.
        const x0 = c === 0 ? Math.max(0, cols[0] - 30) : cols[c] + 4, y0 = rows[r] + 4, w = (c === 0 ? cols[1] + 24 : cols[c + 1] - 4) - x0, h = rows[r + 1] - rows[r] - 8;
        // Skip a blank square fast.
        let ink = 0;
        for(let y = y0 + 26; y < y0 + h && ink < 30; y += 2) for(let x = x0; x < x0 + w; x += 2){ const i = (y * W + x) * 4; if(eviInkOf(data[i], data[i + 1], data[i + 2])) ink++; }
        if(ink < 30 && !(r === 0 && c === 0)) continue;
        const cell = eviCrop(page, x0, y0, w, h, eviIsType, EVI_SCALE);
        const rawLines = await eviRead(worker, cell, 6);
        // The Sunday crop reaches into Monday: a word that starts past the
        // line between them is Monday's ("Receipt Day B" from "Begin").
        if(c === 0) rawLines.forEach(l => {
          const keep = (l.words || []).filter(wd => x0 + wd.x0 / EVI_SCALE < cols[1] + 2);
          if(keep.length && keep.length < (l.words || []).length){ l.text = keep.map(wd => wd.text).join(' ') + '\n'; l.x1 = Math.max(...keep.map(wd => wd.x1)); }
        });
        // A line read with little confidence gets a second, closer look on
        // its own (small bold times like "3pm-6pm").
        for(const l of rawLines){
          if(l.conf >= 70 || l.x1 - l.x0 < 10) continue;
          const lx = x0 + l.x0 / EVI_SCALE - 3, ly = y0 + l.y0 / EVI_SCALE - 3, lw = (l.x1 - l.x0) / EVI_SCALE + 6, lh = (l.y1 - l.y0) / EVI_SCALE + 6;
          // A time ("Spm-6pm") is read again with only the characters a time has.
          const timeish = /\b(am|pm)\b|\d\s*[-–]\s*\d|[ap]m\s*[-–]/i.test(l.text);
          if(timeish) await worker.setParameters({tessedit_char_whitelist: '0123456789:-–apmAPM &.'});
          const again = (await eviRead(worker, eviCrop(page, lx, ly, lw, lh, eviIsType, 5), 7))[0];
          if(timeish) await worker.setParameters({tessedit_char_whitelist: ''});
          // A time line takes the second read only when it reads as a time
          // and the first didn't (or less surely).
          const better = again && (timeish
            ? eviParseTime(again.text) && (!eviParseTime(l.text) || again.conf > l.conf)
            : again.conf > l.conf);
          if(better){ l.text = again.text; l.conf = again.conf; }
        }
        const lines = rawLines
          .map(l => ({...l, x0: x0 + l.x0 / EVI_SCALE, x1: x0 + l.x1 / EVI_SCALE, y0: y0 + l.y0 / EVI_SCALE, y1: y0 + l.y1 / EVI_SCALE}))
          // Words, a time or a date range; a scrap like "ck" (a neighbor's
          // word running over the line) isn't.
          .filter(l => eviParseTime(l.text) || (l.conf >= 35 && /[a-z]{3,}|\d{1,2}\s*[-–.]\s*\d/i.test(l.text)));
        if(!lines.length) continue;
        // Monthly Goals: the first Sunday's box.
        if(r === 0 && c === 0 && lines.some(l => /monthly\s*goals/i.test(l.text))){
          const items = lines.filter(l => !/monthly\s*goals/i.test(l.text)).map(l => eviCleanText(l.text)).filter(Boolean);
          const joined = [];
          // A line goes on the one above when it starts lower case or the one
          // above left a parenthesis open ("Mobile DT (Bonus Points / All Month]").
          const openParen = t => (t.match(/\(/g) || []).length > (t.match(/[)\]]/g) || []).length;
          items.forEach(t => { if(joined.length && (/^[a-z(]/.test(t) || openParen(joined[joined.length - 1]))) joined[joined.length - 1] += ' ' + t; else joined.push(t); });
          goals = {kind: 'goal', title: 'Monthly Goals', detail: joined.join(' · ')};
          continue;
        }
        // Lines of one ink with no gap between them are one event.
        const blocks = [];
        lines.forEach(l => {
          const k = eviLineInk(data, W, {x0: Math.round(l.x0), y0: Math.round(l.y0), x1: Math.round(l.x1), y1: Math.round(l.y1)});
          if(!k) return;
          const last = blocks[blocks.length - 1];
          const lh = l.y1 - l.y0;
          // A time on its own line ("6AM-8PM") belongs to the name above it.
          const timeOnly = !/[a-z]{2,}/i.test(l.text.replace(/\b(am|pm)\b/gi, ''));
          if(last && last.kind === k && (l.y0 - last.y1 < lh * 0.9 || timeOnly)) { last.text += ' ' + l.text; last.y1 = l.y1; }
          else blocks.push({kind: k, text: l.text, y1: l.y1});
        });
        // A digit of the day number the corner blank missed ("3 Build-Your-Own" on the 23rd).
        const dd = month ? String(+eviDateAt(month, r * 7 + c).slice(8)) : '';
        if(dd.length === 2 && blocks.length) blocks[0].text = blocks[0].text.replace(new RegExp(`^\\s*${dd.slice(-1)}\\s+(?=[A-Z\\[])`), '');
        blocks.forEach(b => {
          const ev = eviEventFromText(b.text, b.kind);
          if(ev) found.push({...ev, start: r * 7 + c});
        });
      }
    }

    // 5. The panel beside the grid: Pre-Checklist and Notes.
    say('Reading the checklist and notes…');
    const panelX = cols[7] + 20;
    const panelLines = (await eviRead(worker, eviCrop(page, panelX, Math.max(0, rows[0] - 120), W - panelX - 4, rows[rows.length - 1] - rows[0] + 120, eviIsType, 2), 4))
      .filter(l => l.conf >= 30).map(l => ({text: l.text, x0: l.x0 / 2}));
    const panel = eviPanelFromLines(panelLines);

    const all = eviMergeBars(barItems).concat(found);
    const unmatchedNotes = eviAttachNotes(all, panel.notes);
    if(goals) all.unshift(goals);
    if(panel.checklist.length) all.unshift({kind: 'checklist', title: 'Pre-Checklist', notes: panel.checklist});
    return {month, found: all, unmatchedNotes, details};
  } finally {
    await worker.terminate();
  }
}

// ----- Manage → Events: pick an image, check what was read, add -----

let eviState = null;   // {status, month, found, list: [{ev, on}], unmatchedNotes, error}

function eviPanelHtml(){
  if(!eviState) return `
    <div class="evi-pick">
      <label class="btn btn-ghost evi-pick-btn">Read a calendar image<input type="file" accept="image/png,image/jpeg,image/webp,.zip,application/zip" data-evi-file hidden></label>
      <span>The month's calendar page and its events page (PNG or JPG), or the zip Canva downloads. You check every event before it's added.</span>
    </div>`;
  if(eviState.status === 'reading') return `<div class="evi-box" role="status" aria-live="polite"><b>Reading the calendar…</b><span>${escapeHtml(eviState.step || '')}</span></div>`;
  if(eviState.status === 'error') return `<div class="evi-box is-error" role="alert"><b>${escapeHtml(eviState.error)}</b><button type="button" class="btn btn-ghost" data-evi-cancel>OK</button></div>`;
  const kinds = Object.entries(EVENT_KINDS);
  const on = eviState.list.filter(x => x.on).length;
  const rows = eviState.list.map((x, i) => {
    const ev = x.ev;
    const month = EVENT_MONTH_KINDS.includes(ev.kind);
    return `
      <li class="evi-row ${x.on ? '' : 'is-off'}">
        <label class="evi-on"><input type="checkbox" data-evi-on="${i}" ${x.on ? 'checked' : ''} aria-label="Add ${escapeHtml(ev.title)}"></label>
        <div class="evi-fields">
          <div class="evi-line">
            <select data-evi-field="kind" data-evi-i="${i}" aria-label="Type">${kinds.map(([k, v]) => `<option value="${k}" ${k === ev.kind ? 'selected' : ''}>${escapeHtml(v.label)}</option>`).join('')}</select>
            <input type="text" data-evi-field="title" data-evi-i="${i}" value="${escapeHtml(ev.title)}" maxlength="120" aria-label="Event">
          </div>
          ${month ? '' : `<div class="evi-line evi-when">
            <input type="date" data-evi-field="date" data-evi-i="${i}" value="${escapeHtml(ev.date)}" aria-label="Date">
            <span>to</span><input type="date" data-evi-field="end" data-evi-i="${i}" value="${escapeHtml(ev.end || '')}" aria-label="Through">
            <input type="time" data-evi-field="from" data-evi-i="${i}" value="${escapeHtml(ev.from || '')}" aria-label="From">
            <span>–</span><input type="time" data-evi-field="to" data-evi-i="${i}" value="${escapeHtml(ev.to || '')}" aria-label="To">
          </div>`}
          <input type="text" class="evi-detail" data-evi-field="detail" data-evi-i="${i}" value="${escapeHtml(ev.detail || '')}" maxlength="240" placeholder="Detail (optional)" aria-label="Detail">
          ${Array.isArray(ev.notes) && ev.notes.length ? `<small class="evi-notes">${ev.notes.length} note${ev.notes.length === 1 ? '' : 's'}: ${escapeHtml(ev.notes.join(' · '))}</small>` : ''}
          ${Array.isArray(ev.details) && ev.details.length ? `<small class="evi-notes">${ev.details.length} detail${ev.details.length === 1 ? '' : 's'} from the events page: ${escapeHtml(ev.details.join(' · '))}</small>` : ''}
          ${x.dup ? '<small class="evi-dup">Already on the calendar</small>' : ''}
          ${x.outside ? '<small class="evi-dup">On a day of the month next to it — tick it if that month’s calendar doesn’t have it</small>' : ''}
        </div>
      </li>`;
  }).join('');
  // The events page's details for events already on the calendar.
  const saved = eviState.saved || [];
  const savedOn = saved.filter(x => x.on).length;
  // A run's events named alike (12 Days of Christmas, twelve days) are one row.
  const groups = [];
  saved.forEach((x, i) => {
    const g = groups.find(g => g.d === x.d && g.title === x.title);
    if(g) g.idx.push(i); else groups.push({d: x.d, title: x.title, idx: [i]});
  });
  const day = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
  const savedRows = groups.map(g => {
    const xs = g.idx.map(i => saved[i]), x = xs[0], on = xs.some(y => y.on);
    const dates = xs.map(y => y.date || y.d.date).sort();
    const when = xs.length > 1 ? `${xs.length} days, ${day(dates[0])} to ${day(dates[dates.length - 1])}` : day(dates[0]);
    const adds = Math.max(...xs.map(y => y.adds));
    return `
      <li class="evi-row ${on ? '' : 'is-off'}">
        <label class="evi-on"><input type="checkbox" data-evi-saved="${g.idx.join(',')}" ${on ? 'checked' : ''} aria-label="Add the details to ${escapeHtml(x.title)}"></label>
        <div class="evi-fields">
          <b>${escapeHtml(x.title)}</b>
          <small class="evi-dup">${escapeHtml(when)} · ${adds ? `adds ${adds} detail${adds === 1 ? '' : 's'}` : 'has these details already'}${x.time ? ` · sets ${escapeHtml(typeof evTimeText === 'function' ? evTimeText({from: x.time.split('–')[0], to: x.time.split('–')[1]}) : x.time)}` : ''}</small>
          <small class="evi-notes">${escapeHtml(x.d.details.join(' · '))}</small>
        </div>
      </li>`;
  }).join('');
  const n = eviState.list.length, nd = (eviState.details || []).length;
  const found = [n ? `${n} item${n === 1 ? '' : 's'}` : '', nd ? `details for ${nd} event${nd === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ') || 'nothing';
  const addLabel = on && savedOn ? `Add ${on} event${on === 1 ? '' : 's'} and ${savedOn} event${savedOn === 1 ? '’s' : 's’'} details`
    : savedOn ? `Add the details to ${savedOn} event${savedOn === 1 ? '' : 's'}` : `Add ${on} event${on === 1 ? '' : 's'}`;
  return `
    <div class="evi-box evi-review">
      <div class="evi-head">
        <b>Found ${found}</b>
        <label class="evi-month">for <input type="month" data-evi-month value="${escapeHtml(eviState.month || '')}"></label>
      </div>
      ${eviState.month || !n ? '' : '<p class="evi-warn">Couldn’t read the month from the title — pick it above.</p>'}
      <p class="evi-help">Check each one against the calendar: fix anything misread, untick what shouldn't go in. Nothing is added until you tap Add.</p>
      ${eviState.unmatchedNotes && eviState.unmatchedNotes.length ? `<p class="evi-help">Notes with no event on the grid (not added): ${escapeHtml(eviState.unmatchedNotes.join(', '))}</p>` : ''}
      ${eviState.unmatchedDetails && eviState.unmatchedDetails.length ? `<p class="evi-help">On the events page with no event that day (not added; add the event first): ${escapeHtml(eviState.unmatchedDetails.join(', '))}</p>` : ''}
      ${n ? `<ul class="evi-list">${rows}</ul>` : ''}
      ${saved.length ? `<p class="evi-help"><b>Details for events already on the calendar</b>, from the events page:</p><ul class="evi-list">${savedRows}</ul>` : ''}
      <div class="ev-form-actions">
        <button type="button" class="btn btn-primary" data-evi-add ${(on && eviState.month) || savedOn ? '' : 'disabled'}>${addLabel}</button>
        <button type="button" class="btn btn-ghost" data-evi-cancel>Cancel</button>
      </div>
    </div>`;
}

function eviRender(){
  const root = document.getElementById('eventsImportRoot');
  if(root) root.innerHTML = eviPanelHtml();
}

// The found items dated for the month on screen, ticked unless already there.
function eviBuildList(){
  const have = eventsList();
  eviSnapTitles(eviState.found, have.map(ev => ev.title));
  eviState.list = eviState.month ? eviDatedEvents(eviState.found, eviState.month).map(ev => {
    const dup = eviIsDuplicate(ev, have);
    const outside = !!ev.outside;
    delete ev.outside;
    return {ev, on: !dup && !outside, dup, outside};
  }) : [];
  // The events page: onto a new event on the list when there's one,
  // otherwise onto the one already on the calendar.
  eviState.saved = [];
  eviState.unmatchedDetails = [];
  (eviState.details || []).forEach(d => {
    const listed = eviState.list.filter(x => x.on).map(x => x.ev);
    const hits = eviDetailMatches(d, listed);
    if(hits.length){ hits.forEach(i => eviApplyDetail(listed[i], d)); return; }
    const onCal = eviDetailMatches(d, have);
    if(onCal.length){
      onCal.forEach(i => { const ch = eviDetailChange(have[i], d); eviState.saved.push({d, id: have[i].id, title: have[i].title, date: have[i].date, on: !!(ch.adds || ch.time), ...ch}); });
      return;
    }
    // The events page read on its own: an event the calendar doesn't have
    // yet (December's Mobile Thru Bonus Points) is offered as a new one.
    if(!(eviState.found || []).length && d.title && /^\d{4}-\d{2}-\d{2}$/.test(d.date || '')){
      const ev = eviApplyDetail({title: d.title, kind: eviGuessKind(d), date: d.date, ...(d.end ? {end: d.end} : {})}, d);
      eviState.list.push({ev, on: true, dup: false, outside: false});
      return;
    }
    eviState.unmatchedDetails.push(d.title || d.date);
  });
}
// The calendar's color for an event only the events page has; the review
// list lets a manager change it.
function eviGuessKind(d){
  const t = [d.title].concat(d.details || []).join(' ').toLowerCase();
  if(/mobile thru|bonus points|\bapp\b/.test(t)) return 'app';
  if(/drive[ -]?thru/.test(t)) return 'drivethru';
  if(/outreach|food distribution/.test(t)) return 'food';
  return 'instore';
}

async function eviStart(file){
  eviState = {status: 'reading', step: ''};
  eviRender();
  try{
    const res = await eviReadCalendar(file, step => {
      eviState.step = step;
      const s = document.querySelector('#eventsImportRoot .evi-box span');
      if(s) s.textContent = step;
    });
    eviState = {status: 'review', month: res.month, found: res.found, unmatchedNotes: res.unmatchedNotes, details: res.details || [], list: []};
    eviBuildList();
  }catch(err){
    console.error('Calendar read failed:', err);
    eviState = {status: 'error', error: err && err.message ? err.message : 'Couldn’t read that image.'};
  }
  eviRender();
}

function eviAdd(){
  const picked = eviState.list.filter(x => x.on).map(x => x.ev);
  const details = (eviState.saved || []).filter(x => x.on);
  if(!picked.length && !details.length) return;
  const bad = picked.find(ev => !String(ev.title || '').trim() || !/^\d{4}-\d{2}-\d{2}$/.test(ev.date || '') || (ev.end && ev.end < ev.date) || (!!ev.from !== !!ev.to) || (ev.from && ev.to <= ev.from));
  if(bad){ showToast(`Check "${bad.title || 'an event'}": it needs a name, a date, an end after its start, and both times or neither.`); return; }
  evEnsureOwnList();
  const stamp = Date.now().toString(36);
  picked.forEach((ev, i) => {
    const clean = {title: ev.title.trim(), kind: ev.kind, date: ev.date};
    if(ev.end && ev.end !== ev.date) clean.end = ev.end;
    if(ev.detail && ev.detail.trim()) clean.detail = ev.detail.trim();
    if(ev.from && ev.to){ clean.from = ev.from; clean.to = ev.to; }
    if(Array.isArray(ev.notes) && ev.notes.length) clean.notes = ev.notes.slice(0, 20);
    if(Array.isArray(ev.details) && ev.details.length) clean.details = ev.details.slice(0, EVI_DETAILS_MAX);
    storeEvents.push({id: `evi-${stamp}-${i}`, ...clean});
  });
  details.forEach(x => { storeEvents = storeEvents.map(ev => ev.id === x.id ? eviApplyDetail({...ev}, x.d) : ev); });
  const month = eviState.month || (details[0] && details[0].d.date.slice(0, 7));
  eviState = null;
  eviRender();
  const said = [picked.length ? `${picked.length} event${picked.length === 1 ? '' : 's'} added` : '', details.length ? `details added to ${details.length} event${details.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
  evAfterChange(said.charAt(0).toUpperCase() + said.slice(1), month + '-01');
}

document.addEventListener('change', e => {
  const t = e.target;
  if(!t || !t.closest || !t.closest('#eventsImportRoot')) return;
  if(t.matches('[data-evi-file]')){ const f = t.files && t.files[0]; if(f) eviStart(f); return; }
  if(t.matches('[data-evi-month]')){ eviState.month = /^\d{4}-\d{2}$/.test(t.value) ? t.value : null; eviBuildList(); eviRender(); return; }
  if(t.matches('[data-evi-on]')){ const x = eviState.list[+t.dataset.eviOn]; if(x) x.on = t.checked; eviRender(); return; }
  if(t.matches('[data-evi-saved]')){ String(t.dataset.eviSaved).split(',').forEach(i => { const x = (eviState.saved || [])[+i]; if(x) x.on = t.checked; }); eviRender(); return; }
  if(t.matches('[data-evi-field]')){
    const x = eviState.list[+t.dataset.eviI];
    if(!x) return;
    const v = t.value.trim();
    if(v) x.ev[t.dataset.eviField] = v; else delete x.ev[t.dataset.eviField];
    if(t.dataset.eviField === 'kind') eviRender();
  }
});

document.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target : null;
  if(!t || !t.closest('#eventsImportRoot')) return;
  if(t.closest('[data-evi-cancel]')){ eviState = null; eviRender(); return; }
  if(t.closest('[data-evi-add]')) eviAdd();
});
