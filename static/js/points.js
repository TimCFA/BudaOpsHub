// ===== ACCOUNTABILITY POINTS (TIM-70, phase 1) =====
// Tim's "Buda Accountability Points" artifact, brought into the hub as a
// view in Directors (behind the PIN): the daily punch report in, attendance
// events out, a leader's call on the ones that need it, and the quarter's
// scoreboard with each team member's ladder step.
//
//   Upload     the Actual vs. Scheduled PDF, read in the browser with pdf.js.
//              Tardies and late breaks count as they come; absences, extended
//              shifts and work with no scheduled shift wait for a leader.
//              An event already recorded (same id) is skipped, so reports
//              can overlap.
//   Review     what happened on each of those, which sets its points.
//   Scoreboard the quarter to date, highest first, with each person's events.
//
// The scoring is the artifact's own (points-engine.js, APS). Leaders on the
// leader list (Manage → Settings → Leaders) aren't scored. Buda only: a West
// Buda report is turned away. The records are disciplinary data: the private
// `points` section, manager sessions only, and only managers see or change
// any of it (Tim; directors and admin only once accounts exist, TIM-20).
//
// Phase 2:
//   Messages   one draft per team member covering everything confirmed since
//              their last message, in English or Spanish (per person,
//              remembered), to copy into Connecteam and mark sent.
//   Tasks      every ladder step of 20+ reached and not closed, assignable to
//              a leader; closing one means writing its memo.
//   Memos      the HR documentation for each step, with the quarter's events
//              attached, downloadable as a printable page.
//
// Phase 3:
//   Add points  an infraction or credit a manager logs by hand.
//   Settings    the rules (graces, break length, extended shift, message
//               signature), the roster (active, not scored, language), a
//               test run that scores into a sandbox and is wiped when it
//               ends, and quarter close: 50% of each active team member's
//               total (at most 20) carries into the next quarter.

const PT_DEFAULTS = {breakMinutes: 30, graceMinutes: 3, clockGraceMinutes: 0, extendedHours: 3,
  signature: 'Chick-fil-A Buda Leadership', leader: 'Casey', quarter: '2026-Q4', quarterStartDate: '2026-10-01'};
const PT_STORE = {name: 'Chick-fil-A Buda', number: '04066'};
const PT_MSG_LIMIT = 1000;      // Connecteam's message length
const PT_MESSAGES_KEPT = 40;    // sent messages kept per team member
const PT_PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs';
const PT_PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
const PT_UPLOADS_KEPT = 60;

// What a leader can call each kind of review item (the artifact's choices).
const PT_REVIEW_CHOICES = {
  absence: [['ncns', 'No-call/no-show (+50)'], ['callout_lt24', 'Call-out under 24 hrs (+25)'], ['callout_lt24_note', 'Under 24 hrs, note promised (+25, drops to +10 with note)'], ['callout_doc', 'Under 24 hrs with documentation (+10)'],
            ['callout_24', 'Call-out 24+ hrs (+10)'], ['timeoff', 'Approved time off (0)'], ['dismiss', 'Not an absence']],
  unscheduled: [['pickup', 'Called in / picked up a shift (−10)'], ['cover', 'Covered for a team member (−10)'], ['dismiss', 'Schedule change, no credit']],
  extended: [['extended', 'Covered the team (−10)'], ['dismiss', 'Didn’t cover the team (0)']]
};

let ptPane = 'board';     // 'board' | 'review' | 'messages' | 'tasks' | 'memos' | 'upload' | 'add' | 'settings'
// Three panes on screen (Tim, Oct 19 2026): Board, Inbox (review, messages
// and tasks stacked, with counts) and More (memos, upload, add points,
// settings). ptPane keeps the finer value so each section's code is as it was.
const PT_GROUPS = {board: ['board'], inbox: ['review', 'messages', 'tasks'], more: ['memos', 'upload', 'add', 'settings']};
function ptGroupOf(pane){ return Object.keys(PT_GROUPS).find(g => PT_GROUPS[g].includes(pane)) || 'board'; }
let ptMoreLast = 'memos';  // the More section last opened
let ptDetail = '';        // the team member open on the scoreboard ('' = the list)
let ptPending = null;     // a read report waiting to be added
let ptSearch = '';
let ptShowZero = false;
let ptTaskFilter = '';    // '' everyone's | '__none' unassigned | a leader's name
let ptMemoSearch = '';
const PT_PAGE = 10;        // Inbox cards drawn at a time (Tim's Inbox read 291, Dec 8 2026)
const ptShown = {review: PT_PAGE, messages: PT_PAGE};
function ptMoreBtn(kind, n){ const left = n - ptShown[kind]; return left > 0 ? `<button type="button" class="tr-btn is-quiet acp-more" data-pt-more="${kind}">Show ${Math.min(PT_PAGE, left)} more <span class="tr-count">${left} left</span></button>` : ''; }
let ptMemoDraft = null;   // the memo open in the form: {id, tm, at, existing, fields}
const ptMsgEdits = {};    // tm → a message being edited before it's sent

function ptSettings(){ return Object.assign({}, PT_DEFAULTS, pointsSettings || {}); }
// The quarter being scored: the sandbox during a test run.
function ptQ(){ const s = ptSettings(); return s.testMode ? 'TEST' : s.quarter; }
// The first date that counts: any date in a test run.
function ptQStart(){ const s = ptSettings(); return s.testMode ? '2000-01-01' : s.quarterStartDate; }
function ptQuarterRecords(){ return (pointsRecords && pointsRecords[ptQ()]) || {}; }
// Who isn't scored: anyone marked "not scored" in Settings, and leaders
// (anyone the hub counts as one, leaderListed) unless marked scored.
function ptExcluded(name){
  const t = pointsTeam[ptKeyFor(name)];
  if(t && typeof t.excluded === 'boolean') return t.excluded;
  return typeof leaderListed === 'function' && !!leaderListed(APS.displayName(name));
}

// The record key for a name. Punch reports spell a name "Last, First"; the
// old tracker's export (points-import.js) spells it the way the hub shows it,
// "First Last". A name is matched to a record or roster entry shown the same
// way, so the next punch report adds to the imported record rather than
// starting a second one (Oct 2026).
const ptShownKey = name => APS.displayName(String(name || '')).toLowerCase().replace(/\s+/g, ' ').trim();
function ptKeyFor(name){
  const k = APS.slug(String(name || ''));
  const recs = ptQuarterRecords(), team = pointsTeam || {};
  if(recs[k] || team[k]) return k;
  const shown = ptShownKey(name);
  if(!shown) return k;
  return Object.keys(recs).find(tm => recs[tm] && ptShownKey(recs[tm].tmName) === shown)
    || Object.keys(team).find(tm => team[tm] && ptShownKey(team[tm].name) === shown) || k;
}

// An event the old tracker already holds (imported) for what a punch report
// shows again: a tardy or late break of the same type that day, or for an
// absence, extended or unscheduled shift (which a leader may have turned into
// a call-out, pick-up and so on there) any other imported event that day.
const PT_PUNCT = ['tardy', 'latebreak'];
function ptImportedTwin(pool, e){
  const i = pool.findIndex(x => x.date === e.date && (PT_PUNCT.includes(e.type) ? x.type === e.type : !PT_PUNCT.includes(x.type)));
  if(i < 0) return false;
  pool.splice(i, 1);
  return true;
}

// ----- Who is still on the team (Tim, Dec 8 2026: people taken off the
// clock-in PIN list, "like McKenzie and Nathan", were still on Points; he
// picked "Hide them, keep records") -----
// On the team: on the PIN list (/api/team/names) or the Directors, not
// logged as left, not turned off as Active in Settings. A punch report
// spells a name "Last, First (Nick)", so each side is read first-name-first
// with and without the nickname and matched the hub's one way (rnSame).
// Until the PIN list is in, nobody is hidden. Someone not on the team
// leaves the Board and the Inbox (their calls, messages and steps stop
// counting) and is listed, folded, under "Left the team" with every record
// kept; "Still on the team" (pointsTeam[tm].onTeam) brings back someone the
// names didn't pair.
function ptForms(n){
  const d = APS.displayName(String(n || '')).trim();
  const nick = (/[(\[]([^)\]]+)[)\]]/.exec(d) || [])[1];
  const base = d.replace(/[(\[][^)\]]*[)\]]/g, ' ').replace(/\s+/g, ' ').trim();
  const out = [base];
  if(nick){ const w = base.split(' '); if(w.length > 1) out.push([nick.trim()].concat(w.slice(1)).join(' ')); }
  return out.filter(Boolean);
}
function ptTeamNames(){
  if(typeof peaTeamNames === 'function') return peaTeamNames();
  return typeof tmPinNames !== 'undefined' && Array.isArray(tmPinNames) && tmPinNames.length ? tmPinNames.map(p => p.name) : null;
}
const ptSameName = (a, b) => {
  const f = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');
  return f(a) === f(b) || (typeof rnSame === 'function' && rnSame(a, b));
};
const ptTeamCache = new Map();
let ptTeamSig = '';
function ptOnTeam(tm, name){
  const t = (pointsTeam || {})[tm] || {};
  if(t.onTeam === true) return true;
  if(t.active === false) return false;
  if(typeof teamHasLeft === 'function' && ptForms(name).some(f => teamHasLeft(f))) return false;
  const team = ptTeamNames();
  if(!team) return true;
  const sig = team.length + '|' + team[0] + '|' + team[team.length - 1];
  if(sig !== ptTeamSig){ ptTeamSig = sig; ptTeamCache.clear(); }
  if(ptTeamCache.has(name)) return ptTeamCache.get(name);
  const mine = ptForms(name);
  const yes = team.some(x => ptForms(x).some(f => mine.some(m => ptSameName(f, m))));
  ptTeamCache.set(name, yes);
  return yes;
}
function ptGone(tm){
  const r = ptQuarterRecords()[tm] || {};
  return !ptOnTeam(tm, r.tmName || ((pointsTeam || {})[tm] || {}).name || tm);
}

// tm → {rec, score} for everyone scored this quarter.
function ptScored(){
  const out = {}, recs = ptQuarterRecords();
  Object.keys(recs).forEach(tm => {
    const r = recs[tm];
    if(!r || ptExcluded(r.tmName)) return;
    const conf = (r.events || []).filter(e => e.status === 'confirmed').map(e => Object.assign({}, e));
    out[tm] = {rec: r, score: APS.scoreTM(conf)};
  });
  return out;
}

function ptReviewItems(){
  const out = [], recs = ptQuarterRecords();
  Object.keys(recs).forEach(tm => {
    const r = recs[tm];
    if(!r || ptExcluded(r.tmName) || ptGone(tm)) return;
    (r.events || []).forEach(e => { if(e.status === 'review') out.push(e); });
  });
  return out.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
}

// ----- Upload -----

// pdf.js text items per page, the shape APS.parseReport reads.
let ptPdfjs = null;
async function ptReadPdf(file){
  if(!ptPdfjs) ptPdfjs = import(PT_PDFJS).then(m => { m.GlobalWorkerOptions.workerSrc = PT_PDFJS_WORKER; return m; });
  const pdfjs = await ptPdfjs;
  const doc = await pdfjs.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false}).promise;
  const pages = [];
  for(let i = 1; i <= doc.numPages; i++){
    const tc = await (await doc.getPage(i)).getTextContent();
    pages.push({items: tc.items.map(it => ({s: it.str, x: it.transform[4], y: it.transform[5]}))});
  }
  return pages;
}

// Buda only (Tim): a report whose location line names West Buda isn't
// scored here. One with no location line is taken as Buda's.
function ptIsOtherStore(parsed){ return /west/i.test(String(parsed && parsed.location || '')); }

// A parsed report against what's recorded: {fresh, dup, byType, skipped, range, runDate, coversTo, employees}.
function ptPrepare(parsed){
  const s = ptSettings(), recs = ptQuarterRecords();
  const have = new Set(), imported = {};
  Object.values(recs).forEach(r => (r.events || []).forEach(e => {
    have.add(e.id);
    if(e.imported) (imported[r.tm] = imported[r.tm] || []).push(e);
  }));
  const all = APS.deriveEvents(parsed, Object.assign({}, s, {quarterStartDate: ptQStart()}));
  all.forEach(e => { const key = ptKeyFor(e.tmName); if(key !== e.tm){ e.id = key + e.id.slice(e.tm.length); e.tm = key; } });
  const skippedNames = new Set();
  const fresh = [];
  let dup = 0;
  all.forEach(e => {
    if(ptExcluded(e.tmName)){ skippedNames.add(APS.displayName(e.tmName)); return; }
    if(have.has(e.id) || (imported[e.tm] && ptImportedTwin(imported[e.tm], e))){ dup++; return; }
    have.add(e.id);
    fresh.push(e);
  });
  const byType = {};
  fresh.forEach(e => { byType[e.type] = (byType[e.type] || 0) + 1; });
  const worked = parsed.shifts.filter(x => x.actIn !== null).map(x => x.date).sort();
  return {fresh, dup, byType, skipped: [...skippedNames].sort(), range: parsed.range, runDate: parsed.runDate,
          coversTo: worked.length ? worked[worked.length - 1] : null, employees: [...new Set(parsed.shifts.map(x => x.emp))]};
}

// Adds a prepared report's new events to the quarter. Returns how many.
function ptCommit(prep, fileName){
  const q = ptQ();
  if(!pointsRecords[q]) pointsRecords[q] = {};
  const recs = pointsRecords[q];
  const at = new Date().toISOString(), by = typeof getInitials === 'function' ? getInitials() : '';
  prep.fresh.forEach(e => {
    if(!recs[e.tm]) recs[e.tm] = {tm: e.tm, tmName: e.tmName, events: []};
    if(recs[e.tm].events.some(x => x.id === e.id)) return;
    recs[e.tm].events.push(Object.assign({}, e, {source: 'report', createdAt: at, by}));
  });
  pointsUploads.unshift({at, by, file: String(fileName || '').slice(0, 120), range: prep.range, runDate: prep.runDate,
                         coversTo: prep.coversTo, added: prep.fresh.length, quarter: q});
  // The Data Uploads checklist row for the punch report.
  if(typeof duRecord === 'function') duRecord('punch', {file: String(fileName || '').slice(0, 120), summary: `${prep.fresh.length} points event${prep.fresh.length === 1 ? '' : 's'}`, periodEnd: prep.coversTo || null});
  if(pointsUploads.length > PT_UPLOADS_KEPT) pointsUploads.length = PT_UPLOADS_KEPT;
  return prep.fresh.length;
}

// ----- Review -----

// A leader's call on a review item: `as` is one of PT_REVIEW_CHOICES, or 'dismiss'.
function ptResolve(tm, id, as){
  const r = ptQuarterRecords()[tm];
  const e = r && (r.events || []).find(x => x.id === id);
  if(!e || e.status !== 'review') return false;
  e.resolvedAt = new Date().toISOString();
  e.resolvedBy = typeof getInitials === 'function' ? getInitials() : '';
  if(as === 'dismiss'){ e.status = 'dismissed'; return true; }
  const type = as === 'callout_lt24_note' ? 'callout_lt24' : as;
  if(!APS.TYPES[type]) return false;
  const was = e.type;
  e.status = 'confirmed';
  e.type = type;
  if(as === 'callout_lt24_note') e.notePending = true;
  e.detail = APS.TYPES[type].label + (was === 'absence' ? ` for the ${APS.fmtTime(e.schIn)} shift`
    : was === 'unscheduled' ? `, worked ${APS.fmtTime(e.actIn)}${e.actOut != null ? '–' + APS.fmtTime(e.actOut) : ''}` : '')
    + (e.notePending ? ', doctor’s note promised' : '');
  return true;
}

// ----- Rendering -----
const ptDay = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'numeric', day: 'numeric'}) : '';
const ptQLabel = q => q === 'TEST' ? 'Test run' : `${q.slice(5)} ${q.slice(0, 4)}`;
function ptLevelChip(total){
  const lv = APS.ladderLevel(total);
  const cls = !lv ? 'is-clear' : lv.at >= 50 ? 'is-high' : lv.at >= 20 ? 'is-mid' : 'is-low';
  return `<span class="pt-chip ${cls}">${escapeHtml(!lv ? 'Clear' : lv.at >= 20 ? lv.short : 'Message')}</span>`;
}

function ptHeadSub(){
  const ups = pointsUploads.filter(u => u.quarter === ptQ());
  return `${ptQ() === 'TEST' ? 'TEST RUN' : escapeHtml(ptQLabel(ptQ()))} · ${ups.length ? `last report ${escapeHtml(ptDay(ups[0].runDate))}` : 'no reports yet'}`;
}

function ptActionsHtml(){
  const sc = ptScored(), n = ptReviewItems().length, m = ptMessageCards(sc).length, t = ptTasks(sc).length;
  const g = ptGroupOf(ptPane);
  if(g === 'more') ptMoreLast = ptPane;
  const b = (id, pane, label, k) => `<button type="button" class="uo-pane-btn ${g === id ? 'active' : ''}" data-pt-pane="${pane}">${label}${k ? ` · ${k}` : ''}</button>`;
  const chip = (attr, id, label, k) => `<button type="button" class="ld-chip" ${attr}="${id}" aria-pressed="${ptPane === id ? 'true' : 'false'}">${label}${k ? ` · ${k}` : ''}</button>`;
  const sub = g === 'inbox' ? `<div class="ld-chips pt-sub" aria-label="Inbox">${chip('data-pt-jump', 'review', 'Review', n)}${chip('data-pt-jump', 'messages', 'Messages', m)}${chip('data-pt-jump', 'tasks', 'Tasks', t)}</div>`
    : g === 'more' ? `<div class="ld-chips pt-sub" role="tablist" aria-label="More">${chip('data-pt-pane', 'memos', 'Memos')}${chip('data-pt-pane', 'upload', 'Upload')}${chip('data-pt-pane', 'add', 'Add points')}${chip('data-pt-pane', 'settings', 'Settings')}</div>` : '';
  return `<div class="acp-nav"><div class="uo-panes dir-sub pt-panes" role="tablist" aria-label="Points">${b('board', 'board', 'Board')}${b('inbox', 'review', 'Inbox', n + m + t)}${b('more', ptMoreLast, 'More')}</div>${sub}</div>`;
}

function ptUploadHtml(){
  const ups = pointsUploads.filter(u => u.quarter === ptQ()).slice(0, 8);
  const p = ptPending;
  const preview = p ? `
    <section class="tr-card acp-form acp-preview">
      <h3 class="tr-eyebrow">Ready to add</h3>
      <div class="acp-file"><span class="acp-file-ic" aria-hidden="true">PDF</span><span class="tr-grow"><b>${escapeHtml(p.file)}</b>
        <span class="tr-meta">${p.range ? `Covers ${escapeHtml(ptDay(p.range[0]))}${p.range[1] && p.range[1] !== p.range[0] ? ` – ${escapeHtml(ptDay(p.range[1]))}` : ''}` : 'No date range found'}${p.runDate ? ` · run ${escapeHtml(ptDay(p.runDate))}` : ''}</span></span></div>
      <div class="tr-tiles acp-tiles">
        <div class="tr-tile"><b>${p.fresh.length}</b><span class="tr-tile-l">New event${p.fresh.length === 1 ? '' : 's'}${p.dup ? ` · ${p.dup} already recorded` : ''}</span></div>
        ${Object.keys(p.byType).sort().map(t => { const call = p.fresh.some(e => e.type === t && e.status === 'review');
          return `<div class="tr-tile ${call ? 'is-low' : ''}"><b>${p.byType[t]}</b><span class="tr-tile-l">${escapeHtml(APS.TYPES[t] ? APS.TYPES[t].label : t)}${call ? ' · needs a leader’s call' : ''}</span></div>`; }).join('')}
      </div>
      ${p.skipped.length ? `<p class="acp-intro acp-pad">Not scored (on the leader list): ${escapeHtml(p.skipped.map(n => APS.displayName(n)).join(', '))}</p>` : ''}
      <div class="acp-foot"><button type="button" class="tr-btn" data-pt-commit ${p.fresh.length ? '' : 'disabled'}>${p.fresh.length ? `Add ${p.fresh.length} event${p.fresh.length === 1 ? '' : 's'}` : 'Nothing new to add'}</button>
        <button type="button" class="tr-link" data-pt-cancel>Cancel</button></div>
    </section>` : '';
  return `
    <section class="tr-card acp-form">
      <h3 class="tr-eyebrow">Yesterday’s punch report</h3>
      <p class="acp-intro">The Actual vs. Scheduled PDF. Only dates from ${escapeHtml(ptDay(ptSettings().quarterStartDate))} count, and anything already recorded is skipped, so overlapping reports are fine.</p>
      <label class="acp-drop"><input type="file" accept="application/pdf,.pdf" data-pt-file hidden><span class="acp-drop-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4M7 9l5-5 5 5M5 20h14"/></svg></span><b>Choose the PDF</b><span>From Files, or wherever the report downloaded</span></label>
      <p class="acp-status" data-pt-status role="status"></p>
    </section>
    ${preview}
    ${typeof piCardHtml === 'function' ? piCardHtml() : ''}
    <section class="tr-card"><h3 class="tr-eyebrow">Recent reports${ups.length ? ` <span class="tr-count">${ups.length}</span>` : ''}</h3>
      ${ups.length ? ups.map(u => `<div class="tr-row acp-static"><span class="acp-day"><b>${u.runDate ? new Date(u.runDate + 'T12:00:00').getDate() : '–'}</b><span>${u.runDate ? new Date(u.runDate + 'T12:00:00').toLocaleDateString('en-US', {month: 'short'}).toUpperCase() : ''}</span></span>
        <span class="tr-grow"><b class="tr-name">${escapeHtml(ptDay(u.runDate) || 'Report')} report</b><span class="tr-meta">${u.coversTo ? `Through ${escapeHtml(ptDay(u.coversTo))} · ` : ''}${u.added} added${u.by ? ` · ${escapeHtml(u.by)}` : ''}</span></span></div>`).join('')
        : '<p class="acp-empty">No reports added this quarter yet.</p>'}
    </section>`;
}

// ----- The look (Tim, Dec 8 2026: the tracker felt "low tech"; "major ui
// improvements") -----
// Home's language, the way Trials draws it (its tr- pieces, trials.css): a
// banner with the one thing that matters, white cards, rows that lead with
// initials, each person's place on the ladder as a track, the events as a
// timeline. One meaning a colour: red needs someone (50 and up, a call
// waiting), amber a conversation (20 to 49), navy sums up, green is clear or
// a credit. Only the drawing changed: every rule is the engine's (APS).

const PT_MARKS = [20, 30, 50, 75, 100];
function ptIni(name){
  const p = APS.displayName(String(name || '')).split(/\s+/).filter(Boolean);
  return ((p[0] || '')[0] || '').toUpperCase() + (p.length > 1 ? (p[p.length - 1][0] || '').toUpperCase() : '');
}
// The tone of a total: '' clear, 'is-low' messages, 'is-mid' a conversation or warning, 'is-high' 50 and up.
function ptTone(total){ return total >= 50 ? 'is-high' : total >= 20 ? 'is-mid' : total > 0 ? 'is-low' : 'is-clear'; }
function ptTrackHtml(total){
  const w = Math.max(0, Math.min(100, total));
  return `<span class="acp-track ${ptTone(total)}" aria-hidden="true"><i style="width:${w}%"></i>${PT_MARKS.map(m => `<s style="left:${m}%" class="${total >= m ? 'is-past' : ''}"></s>`).join('')}</span>`;
}
// The step a total has reached, in a word or two ('' at 0).
function ptStepWord(total){ const lv = APS.ladderLevel(total); return !lv ? '' : lv.at >= 20 ? lv.short : 'Message'; }
const ptLabel = e => (APS.TYPES[e.type] ? APS.TYPES[e.type].label : e.type) + (e.punctN ? ` #${e.punctN}` : '');
const ptPts = p => `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)}`;
const ptLow = t => String(t || '').toLowerCase().replace(/\bpip\b/g, 'PIP').replace(/\bhr\b/g, 'HR');
const ptWhenAt = iso => iso ? ptDay(String(iso).slice(0, 10)) : '';

function ptReviewHtml(){
  const items = ptReviewItems();
  if(!items.length) return `<section class="tr-card"><h3 class="tr-eyebrow">Needs a leader’s call</h3><p class="acp-empty">Nothing waiting on a decision.</p></section>`;
  return `<section class="tr-card"><h3 class="tr-eyebrow">Needs a leader’s call <span class="tr-count">${items.length}</span></h3>
    <p class="acp-intro">Nothing here counts until you pick what happened. An extended shift only earns −10 if it was to cover the team.</p>
    ${items.slice(0, ptShown.review).map(e => `
      <div class="acp-call">
        <div class="acp-call-who"><span class="tr-ini">${escapeHtml(ptIni(e.tmName))}</span><span class="tr-grow"><b class="tr-name">${escapeHtml(APS.displayName(e.tmName))}</b><span class="tr-meta">${escapeHtml(ptDay(e.date))} · ${escapeHtml(e.detail || '')}</span></span></div>
        <div class="acp-choices">${(PT_REVIEW_CHOICES[e.type] || []).map(([as, label]) => {
          const m = /^(.*?)\s*\(([^)]*)\)$/.exec(label), what = m ? m[1] : label, inner = m ? m[2].split(/,\s*/) : [''], pts = inner[0], sub = inner.slice(1).join(', ');
          const tone = as === 'dismiss' ? 'is-quiet' : /^[−-]/.test(pts) ? 'is-credit' : pts === '0' ? 'is-quiet' : 'is-pts';
          return `<button type="button" class="acp-choice ${tone}" data-pt-resolve="${escapeHtml(as)}" data-pt-tm="${escapeHtml(e.tm)}" data-pt-id="${escapeHtml(e.id)}" aria-label="${escapeHtml(label)}"><span>${escapeHtml(what)}${sub ? `<small>${escapeHtml(sub.charAt(0).toUpperCase() + sub.slice(1))}</small>` : ''}</span>${pts ? `<b>${escapeHtml(pts)}</b>` : ''}</button>`;
        }).join('')}</div>
      </div>`).join('')}
  </section>${ptMoreBtn('review', items.length)}`;
}

const ptCount = (evs, types) => evs.filter(e => types.includes(e.type)).length;

function ptBoardHtml(){
  const sc = ptScored();
  ptTeamNames();   // asks for the PIN list once; the page draws again when it comes
  if(ptDetail && sc[ptDetail]) return ptDetailHtml(ptDetail, sc[ptDetail]);
  const everyone = Object.keys(sc).map(tm => ({tm, name: APS.displayName(sc[tm].rec.tmName), ...sc[tm]}));
  const all = everyone.filter(r => !ptGone(r.tm)), left = everyone.filter(r => ptGone(r.tm)).sort((a, b) => a.name.localeCompare(b.name));
  const q = ptSearch.trim().toLowerCase();
  const rows = all.filter(r => (ptShowZero || r.score.total > 0 || r.score.events.length) && (!q || r.name.toLowerCase().includes(q)))
    .sort((a, b) => b.score.total - a.score.total || a.name.localeCompare(b.name));
  const tracked = all.length, hot = all.filter(s => s.score.total >= 20).length;
  const calls = ptReviewItems().length, owed = ptTasks(sc).length, msgs = ptMessageCards(sc).length;
  const waiting = calls + owed;
  const parts = [calls && `${calls} call${calls === 1 ? '' : 's'} to make`, owed && `${owed} conversation${owed === 1 ? '' : 's'} owed`, msgs && `${msgs} message${msgs === 1 ? '' : 's'} to send`].filter(Boolean);
  const banner = waiting
    ? `<button type="button" class="tr-banner is-bad acp-banner" data-pt-pane="review"><span class="tr-banner-k">Waiting on a leader</span><span class="tr-banner-big">${waiting} to close out</span><span class="tr-banner-sub">${escapeHtml(parts.join(' · '))}</span></button>`
    : `<div class="tr-banner ${tracked ? 'is-navy' : 'is-ok'} acp-banner"><span class="tr-banner-k">${escapeHtml(ptQLabel(ptQ()))}</span><span class="tr-banner-big">${tracked ? 'All caught up' : 'A clean start'}</span><span class="tr-banner-sub">${msgs ? `${msgs} message${msgs === 1 ? '' : 's'} to send` : tracked ? 'No calls to make and no conversations owed.' : 'Add a punch report under More → Upload to begin.'}</span></div>`;
  const row = r => {
    const s = r.score, miss = ptCount(s.events, ['ncns', 'callout_lt24', 'callout_24', 'callout_doc']), up = ptCount(s.events, ['pickup', 'cover', 'aboveb', 'extended']);
    const facts = [s.punctCount && `${s.punctCount} late`, miss && `${miss} missed`, up && `${up} credit${up === 1 ? '' : 's'}`].filter(Boolean).join(' · ') || 'No events';
    return `<button type="button" class="tr-row acp-row" data-pt-open="${escapeHtml(r.tm)}">
      <span class="tr-ini">${escapeHtml(ptIni(r.name))}</span>
      <span class="tr-grow"><b class="tr-name">${escapeHtml(r.name)}</b>
        <span class="tr-meta">${ptStepWord(s.total) ? `<b class="acp-step ${ptTone(s.total)}">${escapeHtml(ptStepWord(s.total))}</b> · ` : ''}${escapeHtml(facts)}</span>${ptTrackHtml(s.total)}</span>
      <b class="acp-total ${ptTone(s.total)}">${s.total}</b></button>`;
  };
  return `${banner}
    <div class="tr-tiles is-3 acp-tiles">
      <div class="tr-tile"><b>${tracked}</b><span class="tr-tile-l">Team members tracked</span></div>
      <div class="tr-tile ${hot ? 'is-low' : ''}"><b>${hot}</b><span class="tr-tile-l">At 20 or more</span></div>
      <div class="tr-tile"><b>${calls}</b><span class="tr-tile-l">Waiting on a call</span></div>
    </div>
    <section class="tr-card">
      <div class="acp-find"><input type="search" placeholder="Find someone" value="${escapeHtml(ptSearch)}" data-pt-search aria-label="Find someone"></div>
      <h3 class="tr-eyebrow">This quarter <span class="tr-count">highest first</span></h3>
      ${rows.length ? rows.map(row).join('') : `<p class="acp-empty">${tracked ? 'No one matches.' : 'No points recorded yet this quarter.'}</p>`}
      <label class="acp-zero"><input type="checkbox" data-pt-zero ${ptShowZero ? 'checked' : ''}> Show everyone at 0</label>
    </section>
    ${left.length ? `<details class="tr-card acp-left"><summary><span class="tr-eyebrow">Left the team <span class="tr-count">${left.length}</span></span><span class="acp-intro">Not on the clock-in PIN list. Their records are kept; nothing of theirs waits in the Inbox.</span></summary>
      ${left.map(r => `<button type="button" class="tr-row acp-row is-left" data-pt-open="${escapeHtml(r.tm)}"><span class="tr-ini">${escapeHtml(ptIni(r.name))}</span><span class="tr-grow"><b class="tr-name">${escapeHtml(r.name)}</b><span class="tr-meta">${r.score.events.length} event${r.score.events.length === 1 ? '' : 's'} this quarter</span></span><b class="acp-total is-clear">${r.score.total}</b></button>`).join('')}</details>` : ''}
    ${ptLadderHtml(null)}`;
}

// The ladder as a path: each step, and where this person stands on it.
function ptLadderHtml(s){
  const total = s ? s.score.total : -1, acks = s ? (s.rec.acks || {}) : {};
  const steps = [{at: 5, short: 'Message', label: 'A message with the quarter’s total (5 and 10)'}].concat(APS.LADDER.filter(l => l.at >= 20));
  return `<section class="tr-card"><h3 class="tr-eyebrow">The ladder</h3><ol class="acp-path">${steps.map(l => {
    const reached = s && total >= l.at, closed = s && acks[l.at];
    const state = !s ? '' : closed ? 'is-closed' : reached ? (l.at >= 20 ? 'is-owed' : 'is-done') : '';
    const note = !s ? '' : closed ? `Closed ${escapeHtml(ptWhenAt(closed.at))}${closed.leader ? ` · ${escapeHtml(closed.leader)}` : ''}${total < l.at ? ' · before points came off' : ''}`
      : reached ? (l.at >= 20 ? 'Owed · Inbox' : 'Reached') : '';
    return `<li class="${state}"><span class="acp-path-n">${l.at}</span><span class="tr-grow"><b>${escapeHtml(l.at === 5 ? 'Message' : l.label)}</b>${note ? `<span class="tr-meta">${note}</span>` : ''}</span></li>`;
  }).join('')}</ol></section>`;
}

function ptDetailHtml(tm, s){
  const total = s.score.total, lv = APS.ladderLevel(total), nx = APS.nextStep(total), admin = ptIsAdmin();
  const all = (s.rec.events || []).slice().sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || '').localeCompare(a.createdAt || ''));
  const scoredById = Object.fromEntries(s.score.events.map(e => [e.id, e]));
  const name = APS.displayName(s.rec.tmName);
  const tone = total >= 50 ? 'is-bad' : total >= 20 ? 'is-warn' : total > 0 ? 'is-navy' : 'is-ok';
  const ev = e => {
    const se = scoredById[e.id], removed = e.status === 'removed', review = e.status === 'review', dismissed = e.status === 'dismissed';
    const pts = review ? '<span class="tr-pill is-quiet">Review</span>' : dismissed || removed ? `<span class="acp-ev-pts is-off">${removed && e.removedPts ? ptPts(e.removedPts) : '—'}</span>`
      : `<span class="acp-ev-pts ${se && se.pts < 0 ? 'is-credit' : ''}">${se ? ptPts(se.pts) : ''}<small>${se ? `${se.running} after` : ''}</small></span>`;
    const d = new Date(e.date + 'T12:00:00');
    const meta = [e.detail && e.detail !== ptLabel(e) ? e.detail : '', e.why && !removed ? `“${e.why}”` : '', e.note ? `Note: ${e.note}` : '', e.messagedAt ? `messaged ${ptWhenAt(e.messagedAt)}` : '',
      e.source === 'manual' && e.by ? `logged by ${e.by}` : ''].filter(Boolean).join(' · ');
    const acts = [
      e.notePending ? `<button type="button" class="acp-link" data-pt-note="${escapeHtml(e.id)}" data-pt-tm="${escapeHtml(tm)}">Doctor’s note came in</button>` : '',
      admin && !removed && !review && !dismissed ? `<button type="button" class="acp-link is-bad" data-pt-remove="${escapeHtml(e.id)}" data-pt-tm="${escapeHtml(tm)}">Remove</button>` : '',
      admin && removed ? `<button type="button" class="acp-link" data-pt-restore="${escapeHtml(e.id)}" data-pt-tm="${escapeHtml(tm)}">Put back</button>` : ''].join('');
    return `<li class="acp-ev ${removed ? 'is-removed' : ''} ${se && se.pts < 0 ? 'is-credit' : ''}">
      <span class="acp-day"><b>${d.getDate()}</b><span>${d.toLocaleDateString('en-US', {month: 'short'}).toUpperCase()}</span></span>
      <span class="tr-grow"><b class="acp-ev-what">${escapeHtml(se ? ptLabel(se) : ptLabel(e))}</b>${meta ? `<span class="tr-meta">${escapeHtml(meta)}</span>` : ''}
        ${removed ? `<span class="acp-removed">Removed${e.removedBy ? ` by ${escapeHtml(e.removedBy)}` : ''}${e.removedAt ? `, ${escapeHtml(ptWhenAt(e.removedAt))}` : ''}${e.removedWhy ? `: “${escapeHtml(e.removedWhy)}”` : ''}</span>` : ''}
        ${acts ? `<span class="acp-acts">${acts}</span>` : ''}</span>${pts}</li>`;
  };
  return `<div class="acp-head"><button type="button" class="tr-crumb" data-pt-back>‹ Board</button>
      <div class="tr-who"><span class="tr-ini is-navy is-lg">${escapeHtml(ptIni(name))}</span><div><h3 class="tr-h1 is-name">${escapeHtml(name)}</h3><span class="tr-sub">${escapeHtml(ptQLabel(ptQ()))} · ${s.score.events.length} event${s.score.events.length === 1 ? '' : 's'} counted</span></div></div></div>
    <div class="tr-banner ${tone} acp-banner">
      <span class="tr-banner-k">Quarter to date</span>
      <span class="tr-banner-big acp-big">${total} <small>points</small></span>
      <span class="tr-banner-sub">${lv && lv.at >= 20 ? `Reached ${escapeHtml(ptLow(lv.short))}. ` : ''}${nx ? `Next step at ${nx.at}: ${escapeHtml(ptLow(nx.short))}, ${nx.at - total} away.` : 'At the top of the ladder.'}</span>
      ${ptTrackHtml(total).replace('acp-track', 'acp-track is-on-banner')}
    </div>
    <div class="tr-tiles is-3 acp-tiles">
      <div class="tr-tile"><b>${s.score.punctCount}</b><span class="tr-tile-l">Late in or from break</span></div>
      <div class="tr-tile"><b>${ptCount(s.score.events, ['ncns', 'callout_lt24', 'callout_24', 'callout_doc'])}</b><span class="tr-tile-l">Shifts missed</span></div>
      <div class="tr-tile"><b>${ptCount(s.score.events, ['pickup', 'cover', 'aboveb', 'extended', 'adjust'])}</b><span class="tr-tile-l">Credits</span></div>
    </div>
    ${ptGone(tm) ? `<div class="acp-left-note"><span class="tr-grow"><b>Left the team</b><span class="tr-meta">Not on the clock-in PIN list, so nothing of theirs is in the Inbox. Their record stays.</span></span><button type="button" class="acp-link" data-pt-onteam="${escapeHtml(tm)}" data-pt-to="1">Still on the team</button></div>`
      : (pointsTeam[tm] || {}).onTeam === true ? `<div class="acp-left-note"><span class="tr-grow"><span class="tr-meta">Kept on the board by hand.</span></span><button type="button" class="acp-link" data-pt-onteam="${escapeHtml(tm)}" data-pt-to="">Go by the PIN list</button></div>` : ''}
    ${admin ? `<button type="button" class="tr-btn is-quiet acp-takeoff" data-pt-takeoff="${escapeHtml(tm)}" ${total > 0 ? '' : 'disabled'}>Take points off</button>`
      : `<p class="acp-intro acp-admin-note">${typeof vaActive === 'function' && vaActive() ? 'View as: removing points is off.' : 'Directors and the Admin Team, signed in by name, can remove points.'}</p>`}
    <section class="tr-card"><h3 class="tr-eyebrow">Events <span class="tr-count">newest first</span></h3><ol class="acp-evs">${all.map(ev).join('')}</ol></section>
    ${ptLadderHtml(s)}
    <div class="tr-quiet-actions"><button type="button" class="tr-link" data-pt-history="${escapeHtml(tm)}">Download history</button></div>`;
}

function ptBodyHtml(){
  if(typeof APS === 'undefined') return '<p class="dir-empty">The points engine didn’t load. Reload the page.</p>';
  const banner = ptSettings().testMode ? `<p class="pt-test-banner" role="status"><b>Test run.</b> Nothing here counts. End it in Settings to wipe it and go live.</p>` : '';
  let body;
  if(ptGroupOf(ptPane) === 'inbox') body = `<div id="ptSecReview">${ptReviewHtml()}</div><div id="ptSecMessages">${ptMessagesHtml()}</div><div id="ptSecTasks">${ptTasksHtml()}</div>`;
  else body = ptPane === 'upload' ? ptUploadHtml() : ptPane === 'memos' ? (ptMemoDraft ? ptMemoFormHtml() : ptMemosHtml())
    : ptPane === 'add' ? ptAddHtml() : ptPane === 'settings' ? ptSettingsHtml() : ptBoardHtml();
  return `<div class="acp-page">${banner}${body}</div>`;
}

// ----- Removing points (Tim, Dec 8 2026: "an ability to remove points if
// you have admin permissions") -----
// Who: a director signed in by name, the owner's Google sign-in, or the Admin
// Team; never the shared manager PIN (no name to put on the record) and
// never under View as. The page enforces it; the points section itself is
// still saved by any manager session, as it always was.
function ptIsAdmin(){
  if(typeof vaActive === 'function' && vaActive()) return false;
  if(typeof acOwner !== 'undefined' && acOwner) return true;
  const u = typeof acUser !== 'undefined' ? acUser : null;
  return !!(u && u.name && (u.role === 'director' || u.role === 'admin'));
}
function ptWho(){ const u = typeof acUser !== 'undefined' ? acUser : null; return (u && u.name) || (typeof getInitials === 'function' ? getInitials() : ''); }

// Points taken off by hand: an event of its own, so the record shows what
// came off, who took it off and why. The engine counts it as its points.
APS.TYPES.adjust = APS.TYPES.adjust || {label: 'Points taken off', pts: null};
APS.TYPES.fix = APS.TYPES.fix || {label: 'Taken off your record', pts: null};
if(APS.ES && APS.ES.labels){ APS.ES.labels.adjust = APS.ES.labels.adjust || 'Puntos quitados'; APS.ES.labels.fix = APS.ES.labels.fix || 'Quitado de tu registro'; }

// What a removal or a take-off would do: {before, after, gone: [steps no longer owed], kept: [closed steps above the new total]}.
function ptEffect(tm, change){
  const s = ptScored()[tm];
  if(!s) return null;
  const evs = (s.rec.events || []).filter(e => e.status === 'confirmed').map(e => Object.assign({}, e));
  const after = APS.scoreTM(change.remove ? evs.filter(e => e.id !== change.remove) : evs.concat([{id: '~', date: change.date || today, type: 'adjust', status: 'confirmed', points: -Math.abs(change.n || 0), seq: '~'}])).total;
  const before = s.score.total, acks = s.rec.acks || {};
  const passed = l => l.at >= 20 && before >= l.at && after < l.at;
  return {before, after, gone: APS.LADDER.filter(l => passed(l) && !acks[l.at]), kept: APS.LADDER.filter(l => passed(l) && acks[l.at])};
}

// An event logged in error stops counting: kept, marked removed, with who, when and why.
function ptRemoveEvent(tm, id, why){
  const r = ptQuarterRecords()[tm];
  const e = r && (r.events || []).find(x => x.id === id);
  if(!e || e.status === 'removed' || e.status === 'review') return false;
  why = String(why || '').trim();
  if(!why) return false;
  const sc = ptScored()[tm], se = sc && sc.score.events.find(x => x.id === id);
  const at = new Date().toISOString(), by = ptWho();
  e.statusBefore = e.status;
  e.status = 'removed';
  Object.assign(e, {removedAt: at, removedBy: by, removedWhy: why.slice(0, 300), removedPts: se ? se.pts : 0});
  e.log = (e.log || []).concat([{did: 'removed', at, by, why: e.removedWhy}]);
  delete e.correctedAt;
  delete ptMsgEdits[tm];
  return true;
}

// Put back: it counts again; the removal stays in its log.
function ptRestoreEvent(tm, id){
  const r = ptQuarterRecords()[tm];
  const e = r && (r.events || []).find(x => x.id === id);
  if(!e || e.status !== 'removed') return false;
  const at = new Date().toISOString(), by = ptWho();
  e.status = e.statusBefore === 'dismissed' ? 'dismissed' : 'confirmed';
  e.log = (e.log || []).concat([{did: 'put back', at, by}]);
  ['statusBefore', 'removedAt', 'removedBy', 'removedWhy', 'removedPts', 'correctedAt'].forEach(k => delete e[k]);
  delete ptMsgEdits[tm];
  return true;
}

// Takes n points off with a reason. Returns '' or what's wrong.
function ptTakeOff(tm, n, why, date){
  n = Math.round(Number(n));
  why = String(why || '').trim();
  const r = ptQuarterRecords()[tm];
  if(!r) return 'Pick a team member.';
  if(!(n > 0) || n > 200) return 'Pick how many points come off.';
  if(!why) return 'Say why. It stays on their record.';
  date = /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) ? date : today;
  const at = new Date().toISOString(), by = ptWho();
  r.events.push({id: `${tm}_${date}_adjust_${Date.now().toString(36)}`, tm, tmName: r.tmName, date, type: 'adjust', status: 'confirmed', points: -n,
    why: why.slice(0, 300), detail: `${n} point${n === 1 ? '' : 's'} taken off`, source: 'manual', createdAt: at, by});
  delete ptMsgEdits[tm];
  return '';
}

// ----- The sheet: remove an event, take points off -----
let ptSheet = null;   // {kind: 'remove', tm, id, why, err} | {kind: 'takeoff', tm, n, other, why, err}
function ptModal(){
  let el = document.getElementById('pointsModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tr-overlay';
    el.id = 'pointsModal';
    el.innerHTML = '<div class="sheet tr-sheet acp-sheet" role="dialog" aria-modal="true" aria-labelledby="ptSheetTitle"></div>';
    el.addEventListener('click', e => { if(e.target === el) ptCloseSheet(); });
    document.body.appendChild(el);
  }
  return el;
}
function ptCloseSheet(){ ptSheet = null; const el = document.getElementById('pointsModal'); if(el) el.classList.remove('active'); }
function ptOpenSheet(s){ if(!ptIsAdmin()) return; ptSheet = s; ptDrawSheet(); }
function ptDrawSheet(){
  if(!ptSheet) return ptCloseSheet();
  const el = ptModal(), html = ptSheetHtml();
  if(!html) return ptCloseSheet();
  el.firstElementChild.innerHTML = html;
  el.classList.add('active');
}
function ptEffectHtml(f, messaged){
  if(!f) return '';
  const lines = [`Their total goes from <b>${f.before}</b> to <b>${f.after}</b>.`];
  f.gone.forEach(l => lines.push(`The ${l.at} step (${escapeHtml(ptLow(l.short))}) is no longer owed and leaves the Inbox.`));
  f.kept.forEach(l => lines.push(`The ${l.at} step was already closed; its memo stays on file.`));
  if(messaged === true) lines.push('They were already told about this, so their next message says it came off.');
  else if(messaged === false) lines.push('It comes out of the message waiting for them.');
  else lines.push('Their next message says the points came off.');
  return `<div class="tr-what acp-effect">${lines.map(x => `<p>${x}</p>`).join('')}</div>`;
}
function ptSheetHtml(){
  const s = ptSheet, sc = ptScored()[s.tm];
  if(!sc) return '';
  if(s.kind === 'assign'){
    const cur = ((sc.rec.assign || {})[s.at] || {}).leader || '', q = String(s.find || '').trim().toLowerCase();
    const step = APS.LADDER.find(l => l.at === s.at);
    const names = ptLeaders().filter(n => !q || n.toLowerCase().includes(q));
    return `<span class="tr-small">${escapeHtml(APS.displayName(sc.rec.tmName))} · step ${s.at}</span><h2 class="tr-sheet-title" id="ptSheetTitle">Who has the ${escapeHtml(step ? ptLow(step.short) : 'conversation')}?</h2>
      ${ptLeaders().length > 6 ? `<label class="tr-field"><input type="search" placeholder="Find someone" value="${escapeHtml(s.find || '')}" data-pt-sheet="find" aria-label="Find someone"></label>` : ''}
      <div class="acp-pick" data-pt-pick-list>${ptPickRows(names, cur)}</div>
      ${cur ? '<button type="button" class="tr-link is-bad" data-pt-pick-to="">Take the leader off</button>' : ''}<button type="button" class="tr-link" data-pt-sheet-close>Cancel</button>`;
  }
  const name = APS.displayName(sc.rec.tmName);
  const why = `<label class="tr-field"><span class="tr-eyebrow">Why</span><textarea class="tr-note-in" rows="3" maxlength="300" data-pt-sheet="why" placeholder="It stays on their record with your name.">${escapeHtml(s.why || '')}</textarea></label>`;
  const err = s.err ? `<p class="tr-err" role="alert">${escapeHtml(s.err)}</p>` : '';
  const close = `<button type="button" class="tr-link" data-pt-sheet-close>Cancel</button>`;
  if(s.kind === 'remove'){
    const e = (sc.rec.events || []).find(x => x.id === s.id), se = sc.score.events.find(x => x.id === s.id);
    if(!e) return '';
    return `<span class="tr-small">${escapeHtml(name)}</span><h2 class="tr-sheet-title" id="ptSheetTitle">Remove this event?</h2>
      <div class="acp-sheet-ev"><span class="tr-grow"><b>${escapeHtml(se ? ptLabel(se) : ptLabel(e))}</b><span class="tr-meta">${escapeHtml(ptDay(e.date))}${e.detail ? ` · ${escapeHtml(e.detail)}` : ''}</span></span><b class="acp-ev-pts">${se ? ptPts(se.pts) : ''}</b></div>
      ${ptEffectHtml(ptEffect(s.tm, {remove: s.id}), !!e.messagedAt)}
      ${PT_PUNCT.includes(e.type) ? '<p class="tr-quiet">The tardies after it each move down a number, so one of them may count less. The new total allows for that.</p>' : ''}
      ${why}${err}
      <button type="button" class="tr-btn" data-pt-sheet-go ${String(s.why || '').trim() ? '' : 'disabled'}>Remove ${se ? Math.abs(se.pts) : ''} point${se && Math.abs(se.pts) === 1 ? '' : 's'}</button>${close}`;
  }
  const opts = [5, 10, 20], n = s.other ? Number(s.n) || 0 : s.n;
  return `<span class="tr-small">${escapeHtml(name)} · ${sc.score.total} points</span><h2 class="tr-sheet-title" id="ptSheetTitle">Take points off</h2>
    <p class="tr-quiet">For a correction or an exception. Each rule’s own credits (a pick-up, covering a shift) are under More → Add points.</p>
    <div class="tr-grade acp-amounts" role="radiogroup" aria-label="How many points">${opts.map(v => `<button type="button" role="radio" aria-checked="${!s.other && s.n === v}" class="tr-grade-b g3 ${!s.other && s.n === v ? 'is-sel' : ''}" data-pt-amount="${v}"><b>−${v}</b></button>`).join('')}</div>
    <label class="tr-field"><span class="tr-eyebrow">Or another number</span><input type="number" min="1" max="200" inputmode="numeric" value="${s.other ? escapeHtml(s.n) : ''}" data-pt-sheet="other" placeholder="e.g. 15"></label>
    ${n > 0 ? ptEffectHtml(ptEffect(s.tm, {n}), null) : ''}
    ${why}${err}
    <button type="button" class="tr-btn" data-pt-sheet-go ${n > 0 && String(s.why || '').trim() ? '' : 'disabled'}>${n > 0 ? `Take ${n} point${n === 1 ? '' : 's'} off` : 'Take points off'}</button>${close}`;
}
function ptPickRows(names, cur){
  return names.length ? names.map(n => `<button type="button" class="tr-row ${n === cur ? 'is-sel' : ''}" data-pt-pick-to="${escapeHtml(n)}"><span class="tr-ini">${escapeHtml(ptIni(n))}</span><span class="tr-grow"><b class="tr-name">${escapeHtml(n)}</b></span>${n === cur ? '<span class="tr-pill is-quiet">On it</span>' : ''}</button>`).join('')
    : '<p class="tr-quiet">No one matches.</p>';
}
function ptSheetGo(){
  const s = ptSheet;
  if(!s || !ptIsAdmin()) return;
  if(s.kind === 'remove'){
    if(!String(s.why || '').trim()){ s.err = 'Say why. It stays on their record.'; return ptDrawSheet(); }
    if(ptRemoveEvent(s.tm, s.id, s.why)){ saveState(); showToast('Removed. It stays on the record.'); }
  } else {
    const err = ptTakeOff(s.tm, s.n, s.why, today);
    if(err){ s.err = err; return ptDrawSheet(); }
    saveState(); showToast('Points taken off');
  }
  ptCloseSheet();
  renderDirectorsView();
}

// ----- Phase 2: messages -----

function ptLang(tm){ return (pointsTeam[tm] && pointsTeam[tm].lang) === 'es' ? 'es' : 'en'; }
function ptSetLang(tm, lang){
  pointsTeam[tm] = Object.assign({}, pointsTeam[tm] || {}, {lang: lang === 'es' ? 'es' : 'en'});
  delete ptMsgEdits[tm];
}

// One card per team member with confirmed events not yet messaged, highest total first.
function ptMessageCards(sc){
  sc = sc || ptScored();
  const s0 = ptSettings();
  return Object.keys(sc).filter(tm => !ptGone(tm)).sort((a, b) => sc[b].score.total - sc[a].score.total || a.localeCompare(b)).map(tm => {
    const s = sc[tm], lang = ptLang(tm);
    // A removal they were already told about goes out as its own line (ptFixes).
    const fresh = s.score.events.filter(e => !e.messagedAt && e.type !== 'carryover').concat(ptFixes(s.rec, lang));
    if(!fresh.length) return null;
    const text = APS.draftMessage(s.rec.tmName, fresh, s.score.total, today, {signature: s0.signature, leader: s0.leader, lang, breakMinutes: s0.breakMinutes});
    return {tm, name: APS.displayName(s.rec.tmName), total: s.score.total, ids: fresh.map(e => e.id), events: fresh, lang, text};
  }).filter(Boolean);
}

// Removed events the team member had already been told about, as lines for
// their next message ("Taken off your record (Tardy #3) (−5)"), until sent.
function ptFixes(rec, lang){
  return (rec.events || []).filter(e => e.status === 'removed' && e.messagedAt && !e.correctedAt && e.removedPts).map(e => {
    const label = lang === 'es' && APS.ES && APS.ES.labels && APS.ES.labels[e.type] ? APS.ES.labels[e.type] : (APS.TYPES[e.type] ? APS.TYPES[e.type].label : e.type);
    return {id: 'fix:' + e.id, type: 'fix', date: String(e.removedAt || '').slice(0, 10) || today, pts: -Math.abs(e.removedPts), note: label};
  });
}

// The message went out: its events are marked messaged and the text kept.
function ptMarkSent(tm, ids, text){
  const r = ptQuarterRecords()[tm];
  if(!r) return false;
  const at = new Date().toISOString(), by = typeof getInitials === 'function' ? getInitials() : '';
  let n = 0;
  (r.events || []).forEach(e => {
    if(ids.includes(e.id) && !e.messagedAt){ e.messagedAt = at; e.messagedBy = by; n++; }
    if(ids.includes('fix:' + e.id) && e.status === 'removed' && !e.correctedAt){ e.correctedAt = at; n++; }
  });
  if(!n) return false;
  r.messages = (r.messages || []).concat([{at, by, text: String(text || ''), ids}]).slice(-PT_MESSAGES_KEPT);
  delete ptMsgEdits[tm];
  return true;
}

// The promised doctor's note came in: the call-out drops to +10 and a
// thank-you message waits.
function ptNoteReceived(tm, id){
  const r = ptQuarterRecords()[tm];
  const e = r && (r.events || []).find(x => x.id === id);
  if(!e || !e.notePending) return false;
  Object.assign(e, {type: 'callout_doc', notePending: false, noteReceived: true, detail: 'Call-out under 24 hrs, doctor’s note received',
                    messagedAt: null, noteAt: new Date().toISOString(), noteBy: typeof getInitials === 'function' ? getInitials() : ''});
  return true;
}

// ----- Phase 2: leader tasks -----

// Who picks up tasks: the directors and the leader list (Manage → Settings).
function ptLeaders(){
  const names = [];
  const add = n => { n = String(n || '').trim(); if(n && !names.some(x => x.toLowerCase() === n.toLowerCase())) names.push(n); };
  if(typeof dirList === 'function') dirList().forEach(d => add(d.name));
  (Array.isArray(leaderRoster) ? leaderRoster : []).forEach(r => add(r && r.name));
  return names;
}

// Ladder steps (20+) a team member has reached and no leader has closed.
function ptOwed(s){
  const acks = s.rec.acks || {};
  return APS.LADDER.filter(l => l.at >= 20 && s.score.total >= l.at && !acks[l.at]);
}

function ptTasks(sc){
  sc = sc || ptScored();
  const out = [];
  Object.keys(sc).filter(tm => !ptGone(tm)).forEach(tm => {
    const s = sc[tm];
    ptOwed(s).forEach(l => { const a = (s.rec.assign || {})[l.at]; out.push({tm, name: APS.displayName(s.rec.tmName), total: s.score.total, at: l.at, label: l.label, leader: (a && a.leader) || ''}); });
  });
  return out.sort((a, b) => b.at - a.at || b.total - a.total || a.name.localeCompare(b.name));
}

function ptAssign(tm, at, leader){
  const r = ptQuarterRecords()[tm];
  if(!r) return false;
  const a = Object.assign({}, r.assign || {});
  if(leader) a[at] = {leader, at: new Date().toISOString(), by: typeof getInitials === 'function' ? getInitials() : ''};
  else delete a[at];
  r.assign = a;
  return true;
}

// ----- Phase 2: memos -----

const PT_MEMO = {
  20: {title: 'Leader Conversation Record', plan: 'Team member understands the expectation: clocked in at the scheduled minute, in uniform, and 30-minute breaks. Points reset each quarter with 50% carryover.'},
  30: {title: 'Documented Warning', plan: 'This is a formal written warning. Further attendance infractions move to a coaching conversation and formal write-up at 50 points.'},
  50: {title: 'Coaching Conversation and Formal Write-Up', plan: 'Specific, measurable improvement is expected. The next step at 75 points is a Performance Improvement Plan and a one-week suspension.'},
  75: {title: 'Performance Improvement Plan and One-Week Suspension', plan: 'PIP in effect. Suspension is enacted on the next posted schedule. Reaching 100 points results in termination.'},
  100: {title: 'Termination Documentation', plan: 'HR meeting held to document the record and complete separation.'}
};
const PT_ACKS = [['reviewed', 'Reviewed with team member'], ['signed', 'Team member signed'], ['refused', 'Team member declined to sign']];
const ptMemoId = (tm, at, q) => `${tm}__${q || ptQ()}__${at}`;

function ptMemosThisQuarter(){
  return Object.keys(pointsMemos || {}).map(id => Object.assign({id}, pointsMemos[id])).filter(m => m.quarter === ptQ())
    .sort((a, b) => (a.createdAt || '') < (b.createdAt || '') ? 1 : -1);
}

// Opens the memo form for a step: a new one from a task, or one on file.
function ptOpenMemo(tm, at, existingId){
  const s = ptScored()[tm];
  const m = existingId ? pointsMemos[existingId] : null;
  if(!s && !m) return false;
  const t = PT_MEMO[at] || {title: 'Memo', plan: ''};
  const a = s && (s.rec.assign || {})[at];
  ptMemoDraft = {id: existingId || ptMemoId(tm, at), tm, at, existing: !!m,
    fields: {date: (m && m.date) || today, leader: m ? m.leader : (a && a.leader) || '', followUp: (m && m.followUp) || '',
             susStart: (m && m.susStart) || '', susEnd: (m && m.susEnd) || '', notes: (m && m.notes) || '', plan: m ? m.plan : t.plan, ack: (m && m.ack) || ''},
    error: ''};
  ptPane = 'memos';
  return true;
}

// Saves the open memo; a new one closes its task. Returns '' or what's missing.
function ptSaveMemo(){
  const d = ptMemoDraft;
  if(!d) return 'No memo open';
  const f = d.fields;
  if(!f.leader) return 'Pick the leader who held the conversation.';
  if(!String(f.notes || '').trim()) return 'Add a few lines about what was discussed.';
  const sc = ptScored()[d.tm], old = pointsMemos[d.id];
  const rec = sc ? sc.rec : ptQuarterRecords()[d.tm];
  const t = PT_MEMO[d.at] || {title: 'Memo'};
  const events = sc ? sc.score.events.map(e => ({date: e.date, label: (APS.TYPES[e.type] ? APS.TYPES[e.type].label : e.type) + (e.punctN ? ` #${e.punctN}` : ''), detail: e.detail || '', pts: e.pts, running: e.running})) : (old ? old.events : []);
  const now = new Date().toISOString(), by = typeof getInitials === 'function' ? getInitials() : '';
  const memo = {tm: d.tm, tmName: rec ? rec.tmName : (old && old.tmName) || d.tm, quarter: old ? old.quarter : ptQ(), at: d.at, title: t.title,
    total: old ? old.total : (sc ? sc.score.total : 0), date: f.date, leader: f.leader, followUp: f.followUp, notes: String(f.notes).trim(),
    plan: String(f.plan || '').trim(), ack: f.ack, events: old ? old.events : events, createdAt: (old && old.createdAt) || now, updatedAt: now, by};
  if(d.at === 75){ memo.susStart = f.susStart; memo.susEnd = f.susEnd; }
  pointsMemos[d.id] = memo;
  if(!old && rec){
    const acks = Object.assign({}, rec.acks || {});
    acks[d.at] = {at: now, by, memo: d.id, leader: f.leader};
    rec.acks = acks;
  }
  ptMemoDraft = null;
  return '';
}

// ----- Phase 2: printable files for HR -----

function ptDownload(text, name){
  const blob = new Blob([text], {type: 'text/html'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const ptFile = s => String(s || '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '');
const PT_DOC_CSS = 'body{font:14px/1.45 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1d1d1f;margin:32px;max-width:860px}h1{color:#DD0031;margin:0 0 2px;font-size:24px}h2{font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#DD0031;margin:22px 0 6px}.meta{color:#555}.box{white-space:pre-wrap;border:1px solid #ddd;border-radius:8px;padding:10px 12px;min-height:48px}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #ddd;vertical-align:top;font-size:12px}th{font-size:11px;text-transform:uppercase;color:#666}.n{text-align:right;white-space:nowrap}.sig{display:flex;gap:40px;margin-top:36px}.sig div{flex:1;border-top:1px solid #333;padding-top:6px;font-size:12px;color:#555}.msg{margin:8px 0;padding:8px 10px;background:#f7f7f7;border-radius:8px}pre{white-space:pre-wrap;font:inherit;margin:4px 0 0}@media print{body{margin:12mm}}';

function ptMemoDoc(m){
  const name = APS.displayName(m.tmName), ack = (PT_ACKS.find(a => a[0] === m.ack) || [0, 'Not recorded'])[1];
  const rows = (m.events || []).map(e => `<tr><td>${escapeHtml(ptDay(e.date))} ${escapeHtml(e.date)}</td><td>${escapeHtml(e.label)}</td><td>${escapeHtml(e.detail)}</td><td class="n">${e.pts > 0 ? '+' : ''}${escapeHtml(e.pts)}</td><td class="n">${escapeHtml(e.running)}</td></tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(m.title)} — ${escapeHtml(name)}</title><style>${PT_DOC_CSS}</style></head><body>
<h1>${escapeHtml(m.title)}</h1><div class="meta">${PT_STORE.name} #${PT_STORE.number} · Accountability Points · ${escapeHtml(ptQLabel(m.quarter))}</div>
<h2>Team member</h2><div><b>${escapeHtml(name)}</b> · ${escapeHtml(m.total)} points quarter to date at the time of this memo · ladder step ${escapeHtml(m.at)}</div>
<h2>Conversation</h2><div>Date: ${escapeHtml(m.date || '')} · Leader: ${escapeHtml(m.leader || '')}${m.followUp ? ` · Follow-up: ${escapeHtml(m.followUp)}` : ''}${m.susStart ? ` · Suspension: ${escapeHtml(m.susStart)} to ${escapeHtml(m.susEnd || '')}` : ''}</div>
<h2>What was discussed</h2><div class="box">${escapeHtml(m.notes || '')}</div>
<h2>Expectations and next step</h2><div class="box">${escapeHtml(m.plan || '')}</div>
<h2>Acknowledgment</h2><div>${escapeHtml(ack)}</div>
<div class="sig"><div>Team member signature / date</div><div>Leader signature / date</div></div>
<h2 style="margin-top:36px">Attendance record this quarter</h2><table><thead><tr><th>Date</th><th>Type</th><th>Detail</th><th>Points</th><th>Running</th></tr></thead><tbody>${rows}</tbody></table>
<p style="margin-top:24px;font-size:11px;color:#666">Generated ${escapeHtml(today)} from the Ops Hub's Accountability Points. Points follow the scale effective Oct 1, 2026.</p></body></html>`;
}

function ptHistoryDoc(tm){
  const s = ptScored()[tm];
  if(!s) return '';
  const name = APS.displayName(s.rec.tmName), acks = s.rec.acks || {}, assign = s.rec.assign || {};
  const rows = s.score.events.map(e => `<tr><td>${escapeHtml(ptDay(e.date))} ${escapeHtml(e.date)}</td><td>${escapeHtml((APS.TYPES[e.type] ? APS.TYPES[e.type].label : e.type) + (e.punctN ? ` #${e.punctN}` : ''))}</td><td>${escapeHtml(e.detail || '')}</td><td class="n">${e.pts > 0 ? '+' : ''}${e.pts}</td><td class="n">${e.running}</td><td>${e.messagedAt ? escapeHtml(e.messagedAt.slice(0, 10)) : ''}</td></tr>`).join('');
  const steps = APS.LADDER.filter(l => l.at >= 20 && s.score.total >= l.at).map(l => `<li>${l.at} · ${escapeHtml(l.label)}: ${acks[l.at] ? `completed ${escapeHtml((acks[l.at].at || '').slice(0, 10))}` : 'open'}${assign[l.at] && assign[l.at].leader ? ` · ${escapeHtml(assign[l.at].leader)}` : ''}</li>`).join('');
  const memos = ptMemosThisQuarter().filter(m => m.tm === tm).map(m => `<li>${escapeHtml(m.date || '')} · ${escapeHtml(m.title)} · ${escapeHtml(m.leader || '')}</li>`).join('');
  const msgs = (s.rec.messages || []).map(m => `<div class="msg"><div class="meta">${escapeHtml((m.at || '').slice(0, 16).replace('T', ' '))}</div><pre>${escapeHtml(m.text)}</pre></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(name)} — Accountability Points</title><style>${PT_DOC_CSS}</style></head><body>
<h1>Accountability Points — ${escapeHtml(name)}</h1><div class="meta">${PT_STORE.name} #${PT_STORE.number} · ${escapeHtml(ptQLabel(ptQ()))} · printed ${escapeHtml(today)}</div>
<h2>Quarter to date</h2><div><b style="font-size:28px;color:#DD0031">${s.score.total} points</b> · ${s.score.punctCount} tardy or late from break</div>
${steps ? `<h2>Ladder steps reached</h2><ul>${steps}</ul>` : ''}
<h2>Events</h2><table><thead><tr><th>Date</th><th>Type</th><th>Detail</th><th>Points</th><th>Running</th><th>Messaged</th></tr></thead><tbody>${rows}</tbody></table>
${memos ? `<h2>Memos on file</h2><ul>${memos}</ul>` : ''}${msgs ? `<h2>Messages sent</h2>${msgs}` : ''}
<p style="margin-top:28px;font-size:11px;color:#666">Generated from the Ops Hub's Accountability Points. Points follow the scale effective Oct 1, 2026.</p></body></html>`;
}

// ----- Phase 2: rendering -----

function ptEventRowHtml(tm, e, opts){
  const d = new Date(e.date + 'T12:00:00');
  const rm = opts && opts.remove && e.type !== 'fix' && ptIsAdmin() ? `<span class="acp-acts"><button type="button" class="acp-link is-bad" data-pt-remove="${escapeHtml(e.id)}" data-pt-tm="${escapeHtml(tm)}">Remove</button></span>` : '';
  return `<li class="acp-ev ${e.pts < 0 ? 'is-credit' : ''}"><span class="acp-day"><b>${d.getDate()}</b><span>${d.toLocaleDateString('en-US', {month: 'short'}).toUpperCase()}</span></span>
    <span class="tr-grow"><b class="acp-ev-what">${escapeHtml(ptLabel(e))}${e.type === 'fix' && e.note ? `: ${escapeHtml(e.note)}` : ''}</b>${e.detail && e.detail !== ptLabel(e) ? `<span class="tr-meta">${escapeHtml(e.detail)}</span>` : ''}${rm}</span>
    <span class="acp-ev-pts ${e.pts < 0 ? 'is-credit' : ''}">${ptPts(e.pts)}</span></li>`;
}

function ptMessagesHtml(){
  const cards = ptMessageCards();
  if(!cards.length) return '<section class="tr-card"><h3 class="tr-eyebrow">Messages to send</h3><p class="acp-empty">Everyone is caught up. New messages appear here after a report is added or a call is made.</p></section>';
  return `<section class="tr-card acp-msgs-head"><h3 class="tr-eyebrow">Messages to send <span class="tr-count">${cards.length}</span></h3>
    <p class="acp-intro">One message a team member, covering everything since their last. Edit it if you like, copy it into Connecteam, then mark it sent.</p></section>
    ${cards.slice(0, ptShown.messages).map(c => {
      const text = ptMsgEdits[c.tm] !== undefined ? ptMsgEdits[c.tm] : c.text;
      const lang = (v, label) => `<button type="button" class="acp-lang-b ${c.lang === v ? 'is-on' : ''}" ${c.lang === v ? 'aria-pressed="true"' : `aria-pressed="false" data-pt-lang="${escapeHtml(c.tm)}" data-pt-to="${v}"`}>${label}</button>`;
      return `<section class="tr-card acp-msg">
        <div class="acp-msg-who"><span class="tr-ini">${escapeHtml(ptIni(c.name))}</span><span class="tr-grow"><b class="tr-name">${escapeHtml(c.name)}</b>
          <span class="tr-meta">${ptStepWord(c.total) ? `<b class="acp-step ${ptTone(c.total)}">${escapeHtml(ptStepWord(c.total))}</b> · ` : ''}${c.total} this quarter</span></span>
          <span class="acp-lang" role="group" aria-label="Language">${lang('en', 'EN')}${lang('es', 'ES')}</span></div>
        <ol class="acp-evs acp-msg-evs">${c.events.map(e => ptEventRowHtml(c.tm, e, {remove: true})).join('')}</ol>
        <div class="acp-msg-body"><textarea class="acp-msg-text" rows="8" data-pt-msg="${escapeHtml(c.tm)}" aria-label="Message to ${escapeHtml(c.name)}">${escapeHtml(text)}</textarea>
          <span class="acp-count ${text.length > PT_MSG_LIMIT ? 'is-over' : ''}" data-pt-count="${escapeHtml(c.tm)}">${text.length} / ${PT_MSG_LIMIT}</span>
          <div class="acp-two"><button type="button" class="tr-btn" data-pt-copy="${escapeHtml(c.tm)}">Copy message</button>
            <button type="button" class="tr-btn is-quiet" data-pt-sent="${escapeHtml(c.tm)}" data-pt-ids="${escapeHtml(c.ids.join(','))}">Mark sent</button></div></div>
      </section>`;
    }).join('')}${ptMoreBtn('messages', cards.length)}`;
}

function ptTasksHtml(){
  const leaders = ptLeaders(), items = ptTasks();
  const shown = items.filter(i => !ptTaskFilter || (ptTaskFilter === '__none' ? !i.leader : i.leader === ptTaskFilter));
  const me = typeof acUser !== 'undefined' && acUser && acUser.name && leaders.find(n => n.toLowerCase() === acUser.name.toLowerCase());
  const chip = (v, label) => `<button type="button" class="ld-chip" data-pt-task-chip="${escapeHtml(v)}" aria-pressed="${ptTaskFilter === v ? 'true' : 'false'}">${escapeHtml(label)}</button>`;
  // One block a person, their open steps under them, lowest first.
  const people = [];
  shown.slice().sort((a, b) => b.total - a.total || a.name.localeCompare(b.name) || a.at - b.at).forEach(i => {
    let p = people.find(x => x.tm === i.tm);
    if(!p){ p = {tm: i.tm, name: i.name, total: i.total, steps: []}; people.push(p); }
    p.steps.push(i);
  });
  people.forEach(p => p.steps.sort((a, b) => a.at - b.at));
  return `<section class="tr-card"><h3 class="tr-eyebrow">Conversations and write-ups owed <span class="tr-count">${items.length}</span></h3>
    <p class="acp-intro">Each step someone has reached that no leader has closed. Put a leader on it; writing the memo after the conversation closes it.</p>
    <div class="ld-chips acp-chips" aria-label="Show">${chip('', 'Everyone’s')}${chip('__none', 'Nobody on it')}${me ? chip(me, 'Mine') : ''}${ptTaskFilter && ptTaskFilter !== '__none' && ptTaskFilter !== me ? chip(ptTaskFilter, ptTaskFilter) : ''}</div>
    ${people.length ? people.map(p => `
      <div class="acp-owed">
        <div class="acp-call-who"><span class="tr-ini">${escapeHtml(ptIni(p.name))}</span><span class="tr-grow"><b class="tr-name">${escapeHtml(p.name)}</b><span class="tr-meta"><b class="acp-step ${ptTone(p.total)}">${p.total} points</b> · ${p.steps.length} step${p.steps.length === 1 ? '' : 's'} open</span></span></div>
        ${p.steps.map((i, n) => `<div class="acp-step-row"><span class="acp-path-n ${i.at >= 50 ? 'is-high' : 'is-mid'}">${i.at}</span>
          <span class="tr-grow"><b>${escapeHtml(i.label)}</b><button type="button" class="acp-who-b ${i.leader ? '' : 'is-none'}" data-pt-pick="${escapeHtml(i.tm)}" data-pt-at="${i.at}">${i.leader ? `<span class="acp-mini-ini">${escapeHtml(ptIni(i.leader))}</span>${escapeHtml(i.leader)}` : 'Put a leader on it'}</button></span>
          <button type="button" class="acp-memo-b ${n ? 'is-quiet' : ''}" data-pt-memo="${escapeHtml(i.tm)}" data-pt-at="${i.at}">Write memo</button></div>`).join('')}
      </div>`).join('')
      : `<p class="acp-empty">${items.length ? 'Nothing matches that filter.' : 'Nothing owed right now.'}</p>`}
  </section>`;
}

function ptMemosHtml(){
  const list = ptMemosThisQuarter(), q = ptMemoSearch.toLowerCase();
  const shown = list.filter(m => !q || APS.displayName(m.tmName).toLowerCase().includes(q));
  const owed = ptTasks().length;
  return `<section class="tr-card"><h3 class="tr-eyebrow">Memos this quarter${list.length ? ` <span class="tr-count">${list.length}</span>` : ''}</h3>
    <p class="acp-intro">One memo for every ladder step from 20. Writing one after the conversation closes the step. Download any memo for the HR folder.</p>
    ${list.length > 5 ? `<div class="acp-find acp-find-in"><input type="search" placeholder="Find someone" value="${escapeHtml(ptMemoSearch)}" data-pt-memo-search aria-label="Find a memo by name"></div>` : ''}
    ${shown.length ? shown.map(m => {
      const ack = (PT_ACKS.find(a => a[0] === m.ack) || [0, 'No acknowledgment'])[1];
      return `<div class="acp-memo-row"><button type="button" class="tr-row" data-pt-memo-edit="${escapeHtml(m.id)}">
        <span class="acp-path-n ${m.at >= 50 ? 'is-high' : 'is-mid'}">${escapeHtml(m.at)}</span>
        <span class="tr-grow"><b class="tr-name">${escapeHtml(APS.displayName(m.tmName))}</b><span class="tr-meta">${escapeHtml(m.title)}</span>
          <span class="tr-meta">${escapeHtml(ptDay(m.date))}${m.leader ? ` · ${escapeHtml(m.leader)}` : ''} · ${escapeHtml(ack)}${m.followUp ? ` · follow-up ${escapeHtml(ptDay(m.followUp))}` : ''}</span></span>
        <span class="acp-chev" aria-hidden="true">›</span></button>
        <button type="button" class="acp-link acp-dl" data-pt-memo-dl="${escapeHtml(m.id)}">Download for HR</button></div>`;
    }).join('')
      : `<p class="acp-empty">${list.length ? 'No memos match that name.' : `No memos yet this quarter.${owed ? ` ${owed} conversation${owed === 1 ? ' is' : 's are'} owed in the Inbox.` : ''}`}</p>`}
    ${!list.length && owed ? '<div class="acp-foot"><button type="button" class="tr-btn is-quiet" data-pt-jump="tasks">See what’s owed</button></div>' : ''}
  </section>`;
}

// A date as a tap target (Tim's iPad, Dec 8 2026: the bare date boxes ran
// into each other and an empty one was a blank box). The device's own date
// picker sits over it, see-through; the words under it say the date.
const ptLongDay = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'}) : '';
function ptDateHtml(attr, key, value, label, opts){
  const o = opts || {};
  return `<div class="acp-date ${value ? '' : 'is-empty'}"><span class="acp-date-l">${escapeHtml(label)}</span>
    <b class="acp-date-v" data-pt-date-v>${value ? escapeHtml(ptLongDay(value)) : escapeHtml(o.empty || 'Add a date')}</b>
    <input type="date" value="${escapeHtml(value || '')}" ${attr}="${key}" ${o.min ? `min="${o.min}"` : ''} aria-label="${escapeHtml(label)}" data-pt-empty="${escapeHtml(o.empty || 'Add a date')}">
    ${o.clear && value ? `<button type="button" class="acp-date-x" data-pt-date-clear="${key}" data-pt-date-attr="${attr}" aria-label="Clear ${escapeHtml(label)}">Clear</button>` : ''}</div>`;
}
// Names as rows to tap, never a drop down (Tim, Dec 8 2026).
function ptOptsHtml(attr, key, names, cur){
  return `<div class="acp-opts" role="radiogroup">${names.map(n => `<button type="button" role="radio" aria-checked="${n === cur}" class="acp-opt ${n === cur ? 'is-sel' : ''}" ${attr}="${key}" data-v="${escapeHtml(n)}"><span class="acp-mini-ini">${escapeHtml(ptIni(n))}</span>${escapeHtml(n)}</button>`).join('')}</div>`;
}

function ptMemoFormHtml(){
  const d = ptMemoDraft, f = d.fields, t = PT_MEMO[d.at] || {title: 'Memo'};
  const s = ptScored()[d.tm], m = pointsMemos[d.id];
  const name = APS.displayName((s && s.rec.tmName) || (m && m.tmName) || d.tm);
  const total = m ? m.total : s ? s.score.total : 0;
  const leaders = [...new Set([...ptLeaders(), ...(f.leader ? [f.leader] : [])])];
  const tone = d.at >= 50 ? 'is-bad' : 'is-warn';
  return `<div class="acp-head"><button type="button" class="tr-crumb" data-pt-memo-cancel>‹ Memos</button></div>
  <div class="tr-banner ${tone} acp-banner"><span class="tr-banner-k">Step ${escapeHtml(d.at)} · ${d.existing ? 'Memo on file' : 'New memo'}</span>
    <span class="tr-banner-big acp-memo-title">${escapeHtml(t.title)}</span>
    <span class="tr-banner-sub">${escapeHtml(name)} · ${total} points this quarter · ${PT_STORE.name}</span></div>
  <section class="tr-card acp-form">
    <h3 class="tr-eyebrow">The conversation</h3>
    <div class="acp-dates">${ptDateHtml('data-pt-mf', 'date', f.date, 'Date of the conversation')}${ptDateHtml('data-pt-mf', 'followUp', f.followUp, 'Follow-up', {empty: 'None set', clear: true})}</div>
    ${d.at === 75 ? `<h3 class="tr-eyebrow acp-sub-eyebrow">The suspension</h3><div class="acp-dates">${ptDateHtml('data-pt-mf', 'susStart', f.susStart, 'Suspension start', {empty: 'Pick the first day'})}${ptDateHtml('data-pt-mf', 'susEnd', f.susEnd, 'Suspension end', {empty: 'Pick the last day', min: f.susStart})}</div>` : ''}
    <h3 class="tr-eyebrow acp-sub-eyebrow">Leader${f.leader ? '' : ' <span class="tr-count is-bad">needed</span>'}</h3>
    ${leaders.length ? ptOptsHtml('data-pt-mf-pick', 'leader', leaders, f.leader) : '<p class="acp-empty">No leaders on the list yet (Manage → Settings).</p>'}
  </section>
  <section class="tr-card acp-form">
    <label class="tr-field"><span class="tr-eyebrow">What was discussed</span><textarea class="tr-note-in" rows="5" data-pt-mf="notes" placeholder="What the leader said, what the team member said, anything they raised that is getting in the way.">${escapeHtml(f.notes)}</textarea></label>
    <label class="tr-field"><span class="tr-eyebrow">Expectations and next step</span><textarea class="tr-note-in" rows="3" data-pt-mf="plan">${escapeHtml(f.plan)}</textarea></label>
    <h3 class="tr-eyebrow acp-sub-eyebrow">Team member acknowledgment</h3>
    <div class="acp-choices acp-acks" role="radiogroup">${PT_ACKS.map(([v, label]) => `<button type="button" role="radio" aria-checked="${f.ack === v}" class="acp-choice ${f.ack === v ? 'is-sel' : 'is-quiet'}" data-pt-mf-pick="ack" data-v="${v}"><span>${escapeHtml(label)}</span>${f.ack === v ? '<b aria-hidden="true">✓</b>' : ''}</button>`).join('')}</div>
    <p class="acp-intro acp-pad">Their full event history this quarter goes with the memo.</p>
  </section>
  ${d.error ? `<p class="tr-err acp-err" role="alert">${escapeHtml(d.error)}</p>` : ''}
  <button type="button" class="tr-btn" data-pt-memo-save>${d.existing ? 'Save changes' : 'Save memo and close the step'}</button>
  <div class="tr-quiet-actions">${d.existing ? `<button type="button" class="tr-link" data-pt-memo-dl="${escapeHtml(d.id)}">Download for HR</button>` : ''}<button type="button" class="tr-link" data-pt-memo-cancel>Cancel</button></div>`;
}

// ----- Phase 3: add points -----

const PT_ADD_GROUPS = [
  ['Infractions', ['uniform', 'foodsafety', 'tasks', 'values', 'callout_24', 'callout_doc', 'callout_lt24', 'mgrpin', 'ncns', 'insubord', 'language', 'discount', 'theft', 'harassment', 'violence']],
  ['Credits', ['pickup', 'cover', 'aboveb', 'extended']],
  ['No points', ['timeoff']]
];
let ptAddForm = {name: '', find: '', date: '', type: 'uniform', note: '', out: '', ok: false};
let ptConfirm = '';       // 'test' | 'close' while its confirmation shows

// Everyone the points know, as the punch report spells them ("Last, First").
function ptKnownNames(){
  const names = new Map();
  Object.values(pointsRecords || {}).forEach(q => Object.values(q || {}).forEach(r => { if(r && r.tmName) names.set(APS.slug(r.tmName), r.tmName); }));
  Object.entries(pointsTeam || {}).forEach(([tm, t]) => { if(t && t.name && !names.has(tm)) names.set(tm, t.name); });
  return [...names.values()].filter(n => !(typeof teamHasLeft === 'function' && teamHasLeft(n))).sort((a, b) => APS.displayName(a).localeCompare(APS.displayName(b)));   // not who has left
}

// A typed name as the report would spell it: one already known (either
// way round), "Last, First" as typed, or "First Last…" turned round.
function ptReportName(typed){
  const t = String(typed || '').trim().replace(/\s+/g, ' ');
  if(!t) return '';
  const lo = t.toLowerCase();
  const known = ptKnownNames().find(n => n.toLowerCase() === lo || APS.displayName(n).toLowerCase() === lo);
  if(known) return known;
  if(t.includes(',')) return t;
  const parts = t.split(' ');
  return parts.length > 1 ? `${parts.slice(1).join(' ')}, ${parts[0]}` : t;
}

// Logs an infraction or credit. Returns '' or what's wrong.
function ptAddPoints(typed, date, type, note){
  const name = ptReportName(typed);
  if(!name || !/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return 'Pick a team member and a date.';
  if(!APS.TYPES[type] || APS.TYPES[type].pts === null) return 'Pick what happened.';
  if(ptExcluded(name)) return `${APS.displayName(name)} isn’t scored. Change that in Settings first if this is intended.`;
  const q = ptQ(), tm = ptKeyFor(name);
  if(!pointsRecords[q]) pointsRecords[q] = {};
  if(!pointsRecords[q][tm]) pointsRecords[q][tm] = {tm, tmName: name, events: []};
  const at = new Date().toISOString();
  const e = {id: `${tm}_${date}_${type}_${Date.now().toString(36)}`, tm, tmName: pointsRecords[q][tm].tmName, date, type, status: 'confirmed',
    detail: APS.TYPES[type].label + (['violence', 'harassment', 'theft'].includes(type) ? ' — send home immediately and message HR' : ''),
    note: String(note || '').trim(), source: 'manual', createdAt: at, by: typeof getInitials === 'function' ? getInitials() : ''};
  pointsRecords[q][tm].events.push(e);
  return '';
}

// ----- Phase 3: settings, roster, test run, quarter close -----

function ptSaveRules(f){
  const num = (v, d) => { const n = Number(v); return isFinite(n) && n >= 0 ? n : d; };
  pointsSettings = Object.assign({}, pointsSettings || {}, {
    breakMinutes: num(f.breakMinutes, 30) || 30, graceMinutes: num(f.graceMinutes, 0), clockGraceMinutes: num(f.clockGraceMinutes, 0),
    extendedHours: num(f.extendedHours, 3) || 3, signature: String(f.signature || '').trim() || PT_DEFAULTS.signature,
    leader: String(f.leader || '').trim() || PT_DEFAULTS.leader});
}

// Everyone with points this quarter or a roster entry: [{tm, name, active, excluded, lang}].
function ptRoster(){
  const recs = ptQuarterRecords(), out = new Map();
  Object.values(recs).forEach(r => out.set(r.tm, r.tmName));
  Object.entries(pointsTeam || {}).forEach(([tm, t]) => { if(t && t.name && !out.has(tm)) out.set(tm, t.name); });
  return [...out.entries()].map(([tm, name]) => {
    const t = pointsTeam[tm] || {};
    return {tm, name, active: t.active !== false, excluded: ptExcluded(name), lang: t.lang === 'es' ? 'es' : 'en'};
  }).sort((a, b) => APS.displayName(a.name).localeCompare(APS.displayName(b.name)));
}

function ptSetTeam(tm, patch){
  const name = (ptQuarterRecords()[tm] || {}).tmName || (pointsTeam[tm] || {}).name || tm;
  pointsTeam[tm] = Object.assign({name}, pointsTeam[tm] || {}, patch);
}

function ptStartTest(){ pointsSettings = Object.assign({}, pointsSettings || {}, {testMode: true}); }

// Ends the test run: everything scored in it is wiped. The real quarter is untouched.
function ptEndTest(){
  delete pointsRecords.TEST;
  pointsUploads = pointsUploads.filter(u => u.quarter !== 'TEST');
  Object.keys(pointsMemos || {}).forEach(id => { if(pointsMemos[id].quarter === 'TEST') delete pointsMemos[id]; });
  pointsSettings = Object.assign({}, pointsSettings || {}, {testMode: false});
}

// Who carries points into next quarter: active, scored, with a carryover above 0.
function ptCarryList(){
  const recs = (pointsRecords || {})[ptSettings().quarter] || {}, out = [];
  Object.values(recs).forEach(r => {
    const t = pointsTeam[r.tm] || {};
    if(t.active === false || ptExcluded(r.tmName)) return;
    const total = APS.scoreTM((r.events || []).filter(e => e.status === 'confirmed').map(e => Object.assign({}, e))).total;
    const carry = APS.carryover(total);
    if(carry > 0) out.push({tm: r.tm, tmName: r.tmName, total, carry});
  });
  return out.sort((a, b) => b.total - a.total || a.tmName.localeCompare(b.tmName));
}

// Closes the quarter: carryovers into the next one, which becomes current.
function ptCloseQuarter(){
  const s = ptSettings();
  if(s.testMode) return false;
  const nq = APS.nextQuarter(s.quarter), start = APS.quarterStart(nq), at = new Date().toISOString();
  const next = pointsRecords[nq] = pointsRecords[nq] || {};
  ptCarryList().forEach(c => {
    if(next[c.tm] && (next[c.tm].events || []).some(e => e.type === 'carryover')) return;
    const r = next[c.tm] = next[c.tm] || {tm: c.tm, tmName: c.tmName, events: []};
    r.carryIn = c.carry;
    r.events.unshift({id: `${c.tm}_${start}_carryover`, tm: c.tm, tmName: c.tmName, date: start, type: 'carryover', status: 'confirmed', points: c.carry,
      detail: `50% of ${c.total} from ${ptQLabel(s.quarter)}, capped at 20`, source: 'system', createdAt: at, messagedAt: at});
  });
  pointsSettings = Object.assign({}, pointsSettings || {}, {quarter: nq, quarterStartDate: start, closedAt: at});
  return true;
}

function ptAddNames(){
  const roster = typeof fohRoster === 'object' ? [...new Set(Object.values(fohRoster).concat(Object.values(typeof bohRoster === 'object' ? bohRoster : {}))
    .flatMap(l => Array.isArray(l) ? l.map(p => p.name) : []))] : [];
  return [...new Set([...ptKnownNames().map(APS.displayName), ...roster])].filter(Boolean).sort((a, b) => a.localeCompare(b));
}
// The names under the find box: up to eight that match, the typed name last.
function ptAddWhoRows(){
  const f = ptAddForm, q = String(f.find || '').trim().toLowerCase();
  if(!q) return '<p class="acp-empty acp-hint">Type a few letters of their name.</p>';
  const hits = ptAddNames().filter(n => n.toLowerCase().includes(q)).slice(0, 8);
  const typed = String(f.find).trim(), exact = hits.some(n => n.toLowerCase() === typed.toLowerCase());
  return hits.map(n => `<button type="button" class="tr-row" data-pt-add-who="${escapeHtml(n)}"><span class="tr-ini">${escapeHtml(ptIni(n))}</span><span class="tr-grow"><b class="tr-name">${escapeHtml(n)}</b></span></button>`).join('')
    + (!exact && typed.includes(' ') ? `<button type="button" class="tr-row" data-pt-add-who="${escapeHtml(typed)}"><span class="tr-ini is-new">+</span><span class="tr-grow"><b class="tr-name">${escapeHtml(typed)}</b><span class="tr-meta">Not on a report yet</span></span></button>` : '')
    + (!hits.length && !typed.includes(' ') ? '<p class="acp-empty acp-hint">No one by that name yet. Type their first and last name.</p>' : '');
}

function ptAddHtml(){
  const f = ptAddForm;
  if(!f.date) f.date = today;
  const ty = APS.TYPES[f.type];
  const yest = (() => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - 1); return d.toISOString().slice(0, 10); })();
  return `<section class="tr-card acp-form">
    <h3 class="tr-eyebrow">Who</h3>
    ${f.name ? `<div class="tr-row acp-static is-sel"><span class="tr-ini">${escapeHtml(ptIni(f.name))}</span><span class="tr-grow"><b class="tr-name">${escapeHtml(f.name)}</b></span><button type="button" class="acp-link" data-pt-add-who="">Change</button></div>`
      : `<div class="acp-find acp-find-in"><input type="search" placeholder="Find a team member" value="${escapeHtml(f.find || '')}" data-pt-add-find aria-label="Find a team member" autocomplete="off"></div>
        <div data-pt-add-list>${ptAddWhoRows()}</div>`}
  </section>
  <section class="tr-card acp-form">
    <h3 class="tr-eyebrow">When</h3>
    <div class="acp-when"><div class="acp-seg" role="group" aria-label="Day">
      <button type="button" class="acp-seg-b ${f.date === today ? 'is-on' : ''}" data-pt-add-day="${today}">Today</button>
      <button type="button" class="acp-seg-b ${f.date === yest ? 'is-on' : ''}" data-pt-add-day="${yest}">Yesterday</button></div>
      ${ptDateHtml('data-pt-add', 'date', f.date, 'Or another day')}</div>
  </section>
  <section class="tr-card acp-form">
    <h3 class="tr-eyebrow">What happened</h3>
    <p class="acp-intro">Attendance comes from the daily report; add a call-out here only if the report hasn’t been run yet.</p>
    ${PT_ADD_GROUPS.map(([g, types]) => `<h4 class="acp-group">${escapeHtml(g)}</h4><div class="acp-choices">${types.map(t => {
      const p = APS.TYPES[t].pts, sel = t === f.type;
      return `<button type="button" role="radio" aria-checked="${sel}" class="acp-choice ${sel ? 'is-sel' : ''} ${p < 0 ? 'is-credit' : p === 0 ? 'is-quiet' : ''}" data-pt-add-type="${t}"><span>${escapeHtml(APS.TYPES[t].label)}</span><b>${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)}</b></button>`;
    }).join('')}</div>`).join('')}
    <label class="tr-field"><span class="tr-eyebrow">Note <span class="tr-count">optional · they may see it</span></span><textarea class="tr-note-in" rows="2" data-pt-add="note">${escapeHtml(f.note)}</textarea></label>
  </section>
  ${f.out ? `<p class="${f.ok ? 'acp-ok' : 'tr-err acp-err'}" role="status">${escapeHtml(f.out)}</p>` : ''}
  <button type="button" class="tr-btn" data-pt-add-go ${f.name && ty ? '' : 'disabled'}>${f.name && ty ? `Add ${ty.pts > 0 ? '+' : ty.pts < 0 ? '−' : ''}${Math.abs(ty.pts)} for ${escapeHtml(f.name.split(' ')[0])}` : 'Pick who and what happened'}</button>`;
}

function ptSettingsHtml(){
  const s = ptSettings(), roster = ptRoster(), carry = s.testMode ? [] : ptCarryList(), nq = APS.nextQuarter(s.quarter);
  const num = (key, label, sub, step) => `<label class="acp-set"><span class="tr-grow"><b>${label}</b><span class="tr-meta">${sub}</span></span><input type="number" inputmode="decimal" min="0" step="${step || 1}" value="${escapeHtml(s[key])}" data-pt-rule="${key}" aria-label="${escapeHtml(label)}"></label>`;
  const recsN = Object.keys((pointsRecords || {}).TEST || {}).length, upsN = pointsUploads.filter(u => u.quarter === 'TEST').length;
  const sw = (r, what, on, label) => `<label class="acp-sw"><input type="checkbox" data-pt-team="${what}" data-pt-tm="${escapeHtml(r.tm)}" ${on ? 'checked' : ''} aria-label="${escapeHtml(APS.displayName(r.name))} ${label.toLowerCase()}"><i aria-hidden="true"></i><span>${label}</span></label>`;
  const lang = (r, v, label) => `<button type="button" class="acp-lang-b ${r.lang === v ? 'is-on' : ''}" aria-pressed="${r.lang === v}" ${r.lang === v ? '' : `data-pt-team-lang="${escapeHtml(r.tm)}" data-pt-to="${v}"`}>${label}</button>`;
  return `
    <section class="tr-card acp-form"><h3 class="tr-eyebrow">Rules the system applies</h3>
      ${num('breakMinutes', 'Break length', 'Minutes')}${num('graceMinutes', 'Break grace', 'Minutes, leaders only')}${num('clockGraceMinutes', 'Clock-in grace', 'Minutes, leaders only')}${num('extendedHours', 'Extended shift', 'Hours past scheduled', 0.5)}
      <label class="tr-field acp-pad"><span class="tr-eyebrow">Message signature</span><input type="text" value="${escapeHtml(s.signature)}" data-pt-rule="signature"></label>
      <label class="tr-field acp-pad"><span class="tr-eyebrow">Messages come from</span><input type="text" value="${escapeHtml(s.leader)}" data-pt-rule="leader"></label>
      <p class="acp-intro acp-pad">A clock-in within the clock-in grace counts as on time; later is a tardy. A break up to its length plus the break grace is on time. Team members are never shown either grace. New rules apply to reports added from now on.</p>
      <div class="acp-foot"><button type="button" class="tr-btn is-quiet" data-pt-rules-save>Save rules</button></div>
    </section>
    <section class="tr-card"><h3 class="tr-eyebrow">Team roster${roster.length ? ` <span class="tr-count">${roster.length}</span>` : ''}</h3>
      <p class="acp-intro">Names come from the punch reports. Turn off Active for anyone who left, so they’re left out of carryover. Leaders on the leader list aren’t scored unless you turn Scored back on.</p>
      ${roster.length ? roster.map(r => `<div class="acp-person ${r.active ? '' : 'is-off'}"><span class="tr-ini">${escapeHtml(ptIni(r.name))}</span>
        <b class="tr-name tr-grow">${escapeHtml(APS.displayName(r.name))}</b>
        <span class="acp-person-ctl">${sw(r, 'active', r.active, 'Active')}${sw(r, 'scored', !r.excluded, 'Scored')}
          <span class="acp-lang" role="group" aria-label="Messages in">${lang(r, 'en', 'EN')}${lang(r, 'es', 'ES')}</span></span></div>`).join('')
        : '<p class="acp-empty">The roster fills in from the first punch report.</p>'}
    </section>
    <section class="tr-card acp-form"><h3 class="tr-eyebrow">Test run${s.testMode ? ' <span class="tr-count is-warn">on</span>' : ''}</h3>
      <p class="acp-intro">A test run scores into a sandbox instead of the real quarter, with no date limit, so you can add an older report and walk the whole flow. Ending it deletes everything from the test; roster changes are kept.</p>
      ${ptConfirm === 'test' ? `<div class="acp-confirm"><p>This deletes <b>${recsN} test record${recsN === 1 ? '' : 's'}</b> and ${upsN} test upload${upsN === 1 ? '' : 's'}. The real quarter (${escapeHtml(ptQLabel(s.quarter))}) is untouched.</p>
        <button type="button" class="tr-btn" data-pt-test-end>Yes, clear the test and go live</button><button type="button" class="tr-link" data-pt-confirm-cancel>Cancel</button></div>`
        : `<div class="acp-foot"><button type="button" class="tr-btn is-quiet" data-pt-test>${s.testMode ? 'End test run and clear test data' : 'Start a test run'}</button></div>`}
    </section>
    <section class="tr-card acp-form"><h3 class="tr-eyebrow">Quarter close</h3>
      ${s.testMode ? '<p class="acp-intro">Quarter close is off during a test run.</p>' : `
      <p class="acp-intro">Current quarter: ${escapeHtml(ptQLabel(s.quarter))}. Closing it carries 50% of each active team member’s total (rounded down, at most 20, never below 0) into ${escapeHtml(ptQLabel(nq))} and switches the page to that quarter.</p>
      ${ptConfirm === 'close' ? `<div class="acp-confirm"><p><b>${carry.length} team member${carry.length === 1 ? '' : 's'}</b> will carry points into ${escapeHtml(ptQLabel(nq))}. Everyone else starts at 0.</p>
        ${carry.length ? `<div class="acp-carry">${carry.map(c => `<div class="acp-carry-r"><span class="tr-grow">${escapeHtml(APS.displayName(c.tmName))}</span><span class="tr-meta">${c.total} → <b>${c.carry}</b></span></div>`).join('')}</div>` : ''}
        <button type="button" class="tr-btn" data-pt-close-go>Yes, close the quarter</button><button type="button" class="tr-link" data-pt-confirm-cancel>Cancel</button></div>`
        : '<div class="acp-foot"><button type="button" class="tr-btn is-quiet" data-pt-close>Close the quarter…</button></div>'}`}
    </section>`;
}

// ----- Events -----
function ptStatus(text){ const el = document.querySelector('#directorsRoot [data-pt-status]'); if(el) el.textContent = text; }

document.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target : null;
  if(!t || !t.closest('#directorsRoot')) return;
  const jump = t.closest('[data-pt-jump]');
  if(jump){
    ptPane = jump.dataset.ptJump; renderDirectorsView();
    const sec = document.getElementById && document.getElementById('ptSec' + ptPane.charAt(0).toUpperCase() + ptPane.slice(1));
    if(sec && sec.scrollIntoView) sec.scrollIntoView({block: 'start', behavior: 'smooth'});
    return;
  }
  const pane = t.closest('[data-pt-pane]');
  if(pane){ ptPane = pane.dataset.ptPane; ptDetail = ''; ptMemoDraft = null; ptConfirm = ''; ptAddForm.out = ''; renderDirectorsView(); window.scrollTo(0, 0); return; }
  const open = t.closest('[data-pt-open]');
  if(open){ ptDetail = open.dataset.ptOpen; renderDirectorsView(); window.scrollTo(0, 0); return; }
  if(t.closest('[data-pt-back]')){ ptDetail = ''; renderDirectorsView(); return; }
  if(t.closest('[data-pt-cancel]')){ ptPending = null; renderDirectorsView(); return; }
  if(t.closest('[data-pt-commit]')){
    if(!ptPending) return;
    const n = ptCommit(ptPending, ptPending.file);
    const review = ptPending.fresh.some(x => x.status === 'review');
    ptPending = null;
    saveState();
    showToast(`Added ${n} event${n === 1 ? '' : 's'}`);
    ptPane = review ? 'review' : 'board';
    renderDirectorsView();
    return;
  }
  const lang = t.closest('[data-pt-lang]');
  if(lang){ ptSetLang(lang.dataset.ptLang, lang.dataset.ptTo); saveState(); renderDirectorsView(); return; }
  const copy = t.closest('[data-pt-copy]');
  if(copy){
    const ta = document.querySelector(`#directorsRoot [data-pt-msg="${CSS.escape(copy.dataset.ptCopy)}"]`);
    if(!ta) return;
    const done = ok => showToast(ok ? 'Copied' : 'Select the text and copy it');
    if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(() => done(true), () => { ta.select(); done(false); });
    else { ta.select(); done(false); }
    return;
  }
  const sent = t.closest('[data-pt-sent]');
  if(sent){
    const tm = sent.dataset.ptSent, ta = document.querySelector(`#directorsRoot [data-pt-msg="${CSS.escape(tm)}"]`);
    if(ptMarkSent(tm, sent.dataset.ptIds.split(','), ta ? ta.value : '')){ saveState(); showToast('Marked sent'); }
    renderDirectorsView();
    return;
  }
  const rm = t.closest('[data-pt-remove]');
  if(rm){ ptOpenSheet({kind: 'remove', tm: rm.dataset.ptTm, id: rm.dataset.ptRemove, why: ''}); return; }
  const back = t.closest('[data-pt-restore]');
  if(back){
    if(ptIsAdmin() && ptRestoreEvent(back.dataset.ptTm, back.dataset.ptRestore)){ saveState(); showToast('Put back. It counts again.'); }
    renderDirectorsView();
    return;
  }
  const tchip = t.closest('[data-pt-task-chip]');
  if(tchip){ ptTaskFilter = tchip.dataset.ptTaskChip; renderDirectorsView(); return; }
  const pick = t.closest('[data-pt-pick]');
  if(pick){ ptSheet = {kind: 'assign', tm: pick.dataset.ptPick, at: +pick.dataset.ptAt, find: ''}; ptDrawSheet(); return; }
  const off = t.closest('[data-pt-takeoff]');
  if(off){ ptOpenSheet({kind: 'takeoff', tm: off.dataset.ptTakeoff, n: 0, other: false, why: ''}); return; }
  const note = t.closest('[data-pt-note]');
  if(note){
    if(ptNoteReceived(note.dataset.ptTm, note.dataset.ptNote)){ saveState(); showToast('Dropped to +10. A thank-you message is waiting.'); }
    renderDirectorsView();
    return;
  }
  const hist = t.closest('[data-pt-history]');
  if(hist){
    const doc = ptHistoryDoc(hist.dataset.ptHistory), s = ptScored()[hist.dataset.ptHistory];
    if(doc && s) ptDownload(doc, `${ptFile(APS.displayName(s.rec.tmName))}_Points_${ptQ()}_${today}.html`);
    return;
  }
  const memoNew = t.closest('[data-pt-memo]');
  if(memoNew){ if(ptOpenMemo(memoNew.dataset.ptMemo, +memoNew.dataset.ptAt)){ renderDirectorsView(); window.scrollTo(0, 0); } return; }
  const memoEdit = t.closest('[data-pt-memo-edit]');
  if(memoEdit){ const m = pointsMemos[memoEdit.dataset.ptMemoEdit]; if(m && ptOpenMemo(m.tm, m.at, memoEdit.dataset.ptMemoEdit)){ renderDirectorsView(); window.scrollTo(0, 0); } return; }
  const memoDl = t.closest('[data-pt-memo-dl]');
  if(memoDl){ const m = pointsMemos[memoDl.dataset.ptMemoDl]; if(m) ptDownload(ptMemoDoc(m), `${ptFile(APS.displayName(m.tmName))}_${ptFile(m.title)}_${m.date || today}.html`); return; }
  if(t.closest('[data-pt-memo-cancel]')){ ptMemoDraft = null; renderDirectorsView(); return; }
  if(t.closest('[data-pt-memo-save]')){
    const wasNew = ptMemoDraft && !ptMemoDraft.existing;
    const err = ptSaveMemo();
    if(err){ ptMemoDraft.error = err; renderDirectorsView(); return; }
    saveState();
    showToast(wasNew ? 'Memo saved. Task closed.' : 'Memo saved');
    renderDirectorsView();
    return;
  }
  if(t.closest('[data-pt-add-go]')){
    const f = ptAddForm, err = ptAddPoints(f.name, f.date, f.type, f.note);
    if(err){ f.out = err; f.ok = false; }
    else { saveState(); f.out = `Added ${APS.TYPES[f.type].label} for ${APS.displayName(ptReportName(f.name))}. A message is waiting in Messages.`; f.ok = true; f.note = ''; showToast('Added'); }
    renderDirectorsView();
    return;
  }
  if(t.closest('[data-pt-rules-save]')){
    const f = {};
    document.querySelectorAll('#directorsRoot [data-pt-rule]').forEach(el => { f[el.dataset.ptRule] = el.value; });
    ptSaveRules(f); saveState(); showToast('Rules saved'); renderDirectorsView();
    return;
  }
  if(t.closest('[data-pt-test]')){
    if(ptSettings().testMode){ ptConfirm = 'test'; }
    else { ptStartTest(); saveState(); showToast('Test run started'); ptPane = 'upload'; }
    renderDirectorsView();
    return;
  }
  if(t.closest('[data-pt-test-end]')){ ptEndTest(); ptConfirm = ''; ptDetail = ''; saveState(); showToast('Test cleared. You are live.'); renderDirectorsView(); return; }
  if(t.closest('[data-pt-close]')){ ptConfirm = 'close'; renderDirectorsView(); return; }
  if(t.closest('[data-pt-close-go]')){ if(ptCloseQuarter()){ saveState(); showToast('Quarter closed'); } ptConfirm = ''; renderDirectorsView(); return; }
  if(t.closest('[data-pt-confirm-cancel]')){ ptConfirm = ''; renderDirectorsView(); return; }
  const onTeam = t.closest('[data-pt-onteam]');
  if(onTeam){ const tm = onTeam.dataset.ptOnteam; const cur = Object.assign({}, pointsTeam[tm] || {}); if(onTeam.dataset.ptTo) cur.onTeam = true; else delete cur.onTeam; if(!cur.name) cur.name = (ptQuarterRecords()[tm] || {}).tmName || tm; pointsTeam[tm] = cur; saveState(); showToast(onTeam.dataset.ptTo ? 'Back on the board' : 'Going by the PIN list'); renderDirectorsView(); return; }
  const more = t.closest('[data-pt-more]');
  if(more){ ptShown[more.dataset.ptMore] += PT_PAGE; renderDirectorsView(); return; }
  const mfPick = t.closest('[data-pt-mf-pick]');
  if(mfPick && ptMemoDraft){ ptMemoDraft.fields[mfPick.dataset.ptMfPick] = mfPick.dataset.v; ptMemoDraft.error = ''; renderDirectorsView(); return; }
  const dateX = t.closest('[data-pt-date-clear]');
  if(dateX){
    const key = dateX.dataset.ptDateClear;
    if(dateX.dataset.ptDateAttr === 'data-pt-mf'){ if(ptMemoDraft) ptMemoDraft.fields[key] = ''; }
    else ptAddForm[key] = '';
    renderDirectorsView();
    return;
  }
  // A computer's date box opens its calendar on a click anywhere on it; a touch screen does that by itself.
  if(t.matches('.acp-date input[type=date]') && typeof t.showPicker === 'function' && !(window.matchMedia && matchMedia('(pointer:coarse)').matches)){ try{ t.showPicker(); }catch(err){} return; }
  const who = t.closest('[data-pt-add-who]');
  if(who){ Object.assign(ptAddForm, {name: who.dataset.ptAddWho, find: '', out: ''}); renderDirectorsView(); return; }
  const day = t.closest('[data-pt-add-day]');
  if(day){ Object.assign(ptAddForm, {date: day.dataset.ptAddDay, out: ''}); renderDirectorsView(); return; }
  const ty = t.closest('[data-pt-add-type]');
  if(ty){ Object.assign(ptAddForm, {type: ty.dataset.ptAddType, out: ''}); renderDirectorsView(); return; }
  const tl = t.closest('[data-pt-team-lang]');
  if(tl){ ptSetLang(tl.dataset.ptTeamLang, tl.dataset.ptTo); saveState(); showToast('Saved'); renderDirectorsView(); return; }
  const res = t.closest('[data-pt-resolve]');
  if(res){
    if(ptResolve(res.dataset.ptTm, res.dataset.ptId, res.dataset.ptResolve)){
      saveState();
      showToast(res.dataset.ptResolve === 'dismiss' ? 'Dismissed' : 'Recorded');
    }
    renderDirectorsView();
  }
});

document.addEventListener('keydown', e => {
  const row = e.target && e.target.closest && e.target.closest('#directorsRoot [data-pt-open]');
  if(row && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); ptDetail = row.dataset.ptOpen; renderDirectorsView(); }
});

document.addEventListener('input', e => {
  const t = e.target;
  if(!t || !t.closest || !t.closest('#directorsRoot')) return;
  if(t.matches('[data-pt-msg]')){
    const tm = t.dataset.ptMsg;
    ptMsgEdits[tm] = t.value;
    const c = document.querySelector(`#directorsRoot [data-pt-count="${CSS.escape(tm)}"]`);
    if(c){ c.textContent = `${t.value.length} / ${PT_MSG_LIMIT}`; c.classList.toggle('is-over', t.value.length > PT_MSG_LIMIT); }
    return;
  }
  if(t.matches('[data-pt-mf]') && ptMemoDraft){ if(t.type !== 'radio' || t.checked) ptMemoDraft.fields[t.dataset.ptMf] = t.value; return; }
  if(t.matches('[data-pt-add]')){ ptAddForm[t.dataset.ptAdd] = t.value; return; }
  if(t.matches('[data-pt-add-find]')){
    ptAddForm.find = t.value;   // the list under the box redraws, never the box
    const list = document.querySelector('#directorsRoot [data-pt-add-list]');
    if(list) list.innerHTML = ptAddWhoRows();
    return;
  }
  if(t.matches('[data-pt-memo-search]')){
    ptMemoSearch = t.value;
    const pos = t.selectionStart;
    renderDirectorsView();
    const again = document.querySelector('#directorsRoot [data-pt-memo-search]');
    if(again){ again.focus(); try{ again.setSelectionRange(pos, pos); }catch(err){} }
    return;
  }
  if(t.matches('[data-pt-search]')){
    ptSearch = t.value;
    const pos = t.selectionStart;
    renderDirectorsView();
    const again = document.querySelector('#directorsRoot [data-pt-search]');
    if(again){ again.focus(); try{ again.setSelectionRange(pos, pos); }catch(err){} }
  }
});

document.addEventListener('change', async e => {
  const t = e.target;
  if(!t || !t.closest || !t.closest('#directorsRoot')) return;
  if(t.matches('[data-pt-zero]')){ ptShowZero = t.checked; renderDirectorsView(); return; }
  // A date picked: kept, then drawn again so the words say the new day.
  if(t.matches('.acp-date input[type=date]')){
    if(t.matches('[data-pt-mf]') && ptMemoDraft) ptMemoDraft.fields[t.dataset.ptMf] = t.value;
    else if(t.matches('[data-pt-add]')) ptAddForm[t.dataset.ptAdd] = t.value;
    renderDirectorsView();
    return;
  }
  if(t.matches('[data-pt-add]')){ ptAddForm[t.dataset.ptAdd] = t.value; return; }
  if(t.matches('[data-pt-team]')){
    const tm = t.dataset.ptTm, what = t.dataset.ptTeam;
    if(what === 'lang') ptSetLang(tm, t.value);
    else if(what === 'active') ptSetTeam(tm, {active: t.checked});
    else ptSetTeam(tm, {excluded: !t.checked});
    saveState(); showToast('Saved'); renderDirectorsView();
    return;
  }
  if(t.matches('[data-pt-task-filter]')){ ptTaskFilter = t.value; renderDirectorsView(); return; }
  if(t.matches('[data-pt-assign]')){
    if(ptAssign(t.dataset.ptAssign, +t.dataset.ptAt, t.value)){ saveState(); showToast(t.value ? `Assigned to ${t.value}` : 'Unassigned'); }
    renderDirectorsView();
    return;
  }
  if(t.matches('[data-pt-mf]') && ptMemoDraft){ if(t.type !== 'radio' || t.checked) ptMemoDraft.fields[t.dataset.ptMf] = t.value; return; }
  if(!t.matches('[data-pt-file]') || !t.files || !t.files[0]) return;
  const file = t.files[0];
  ptStatus(`Reading ${file.name}…`);
  try{
    const parsed = APS.parseReport(await ptReadPdf(file));
    if(!parsed.shifts.length){ ptStatus('No shifts found. Is this the Actual vs. Scheduled report?'); return; }
    if(ptIsOtherStore(parsed)){ ptStatus(`This report is for ${parsed.location}. Only Chick-fil-A Buda reports are scored here.`); return; }
    // Its hours go to Know the Numbers' actual productivity either way (kn-actuals.js).
    if(typeof kaRecordLabor === 'function'){ kaRecordLabor(parsed); kaFill(); saveState(); }
    ptPending = Object.assign(ptPrepare(parsed), {file: file.name});
    renderDirectorsView();
  }catch(err){
    console.warn('Punch report:', err);
    ptStatus('Couldn’t read that PDF. Try downloading the report again.');
  }
});

// The sheet lives on the page's body, outside Directors.
document.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target : null;
  if(!t || !t.closest('#pointsModal') || !ptSheet) return;
  if(t.closest('[data-pt-sheet-close]')){ ptCloseSheet(); return; }
  const to = t.closest('[data-pt-pick-to]');
  if(to && ptSheet.kind === 'assign'){
    const who = to.dataset.ptPickTo;
    if(ptAssign(ptSheet.tm, ptSheet.at, who)){ saveState(); showToast(who ? `${who} has it` : 'Nobody on it now'); }
    ptCloseSheet(); renderDirectorsView(); return;
  }
  const amt = t.closest('[data-pt-amount]');
  if(amt){ Object.assign(ptSheet, {n: +amt.dataset.ptAmount, other: false, err: ''}); ptDrawSheet(); return; }
  if(t.closest('[data-pt-sheet-go]')) ptSheetGo();
});
document.addEventListener('input', e => {
  const t = e.target;
  if(!t || !t.closest || !t.closest('#pointsModal') || !ptSheet || !t.matches('[data-pt-sheet]')) return;
  if(t.dataset.ptSheet === 'why'){
    ptSheet.why = t.value;
    const go = document.querySelector('#pointsModal [data-pt-sheet-go]');
    const n = ptSheet.kind === 'takeoff' ? Number(ptSheet.n) || 0 : 1;
    if(go) go.disabled = !(t.value.trim() && n > 0);
    return;
  }
  if(t.dataset.ptSheet === 'find' && ptSheet.kind === 'assign'){
    ptSheet.find = t.value;
    const sc = ptScored()[ptSheet.tm], cur = sc ? ((sc.rec.assign || {})[ptSheet.at] || {}).leader || '' : '', q = t.value.trim().toLowerCase();
    const list = document.querySelector('#pointsModal [data-pt-pick-list]');
    if(list) list.innerHTML = ptPickRows(ptLeaders().filter(n => !q || n.toLowerCase().includes(q)), cur);
    return;
  }
  if(t.dataset.ptSheet === 'other'){
    Object.assign(ptSheet, {n: t.value, other: true, err: ''});
    const pos = t.selectionStart;
    ptDrawSheet();
    const again = document.querySelector('#pointsModal [data-pt-sheet="other"]');
    if(again){ again.focus(); try{ again.setSelectionRange(pos, pos); }catch(err){} }
  }
});
document.addEventListener('keydown', e => { if(e.key === 'Escape' && ptSheet) ptCloseSheet(); });
