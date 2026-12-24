// ===== THE TEAM'S REQUESTS (Tim, Dec 3 2026; phase 2 of the scheduler) =====
// Releasing and picking up shifts, time off and availability, in the hub in
// place of HotSchedules, from the mock-ups Tim picked ("Build it as mocked
// up"). Two sides, both drawn from what schedule_requests.py sends (the rules
// live there only):
//
//   The team's, on the Schedule page (team-schedule.js): someone signed in by
//   name gets a way to release each shift of their own in a published week
//   (it stays theirs until someone is approved), the open shifts they could
//   work with what their week would come to, their time off and their
//   availability. Nothing shows until a director switches requests on; until
//   then only those who build the schedule see it, to try it. The Schedule
//   page is the whole team's, so every phrase carries its Spanish from the
//   glossary (spanish.js, "The team's requests").
//
//   The approvers', a screen of the Schedule Builder (/schedule/build#requests):
//   what waits for an answer, oldest first, each with what the rules would
//   say; what was answered this week; the switch; and the downloads the
//   store's weekly build reads. English only, as the builder is. Approving a
//   pick-up hands that one day to Set Ups the way a publish does
//   (wriApplyDay, then a save); the server never writes the rosters.

const SQ_SIDE = {foh: 'Front', boh: 'Kitchen', truck: 'Truck', office: 'Office'};
const SQ_DAYS = [['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'], ['fri', 'Friday'], ['sat', 'Saturday']];
const SQ_OPEN = 5 * 60, SQ_CLOSE = 26 * 60;      // "from the open" and "to the close" (schedule_api.py AVAIL_OPEN, LATEST_END)
const SQ_CLOSE_FROM = 23 * 60 + 30;              // an end this late is the close (AVAIL_CLOSE)
const SQ_FRESH_MS = 2 * 60 * 1000;               // how long the Schedule page keeps what it was sent

let sqMine = null;           // /api/schedule/mine, for whoever is signed in by name
let sqMineAt = 0, sqMineFor = '', sqMineBusy = false;
let sqSheet = null;          // the sheet up: {type, ...}
let sqBusy = '';
let sqReq = null, sqReqErr = '', sqReqLoading = false;   // the approvers' screen

function sqEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function sqClock(min){ const h = Math.floor(min / 60) % 24, m = min % 60; return `${(h + 11) % 12 + 1}:${String(m).padStart(2, '0')}${h < 12 ? 'a' : 'p'}`; }
const sqSpan = s => `${sqClock(s.start)}–${sqClock(s.end)}`;
const sqDate = iso => new Date(String(iso) + 'T12:00:00');
const sqHrs = min => Number(Math.round(min / 6) / 10).toLocaleString('en-US', {maximumFractionDigits: 1});
const sqFirst = name => String(name || '').trim().split(/\s+/)[0] || '';
function sqDay(iso, lang){ return sqDate(iso).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', {weekday: 'short', month: 'short', day: 'numeric'}); }
function sqShortDate(iso, lang){ return sqDate(iso).toLocaleDateString(lang === 'es' ? 'es-US' : 'en-US', {month: 'short', day: 'numeric'}); }
// "Dec 23 – 26", "Dec 30 – Jan 2", or the one day.
function sqRange(a, b, lang){
  if(!b || a === b) return sqShortDate(a, lang);
  const x = sqDate(a), y = sqDate(b);
  return x.getMonth() === y.getMonth() ? `${sqShortDate(a, lang)} – ${lang === 'es' ? sqShortDate(b, lang) : y.getDate()}` : `${sqShortDate(a, lang)} – ${sqShortDate(b, lang)}`;
}
function sqIcon(k, s){
  const p = {chev: '<path d="M9 6l6 6-6 6"/>', back: '<path d="M15 6l-6 6 6 6"/>', check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    down: '<path d="M12 4v11M7 11l5 5 5-5"/><path d="M5 20h14"/>', inbox: '<path d="M4 13l2.5-8h11L20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/><path d="M4 13h5a3 3 0 0 0 6 0h5"/>'}[k];
  return `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}
async function sqApi(path, body){
  const res = await fetch(`${API_BASE}/api/schedule/${path}`, body
    ? {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}
    : {credentials: 'same-origin', cache: 'no-store'});
  const data = await res.json().catch(() => ({}));
  if(!res.ok){
    const err = new Error(data.error || (res.status >= 500 ? 'Couldn’t reach the server. Nothing was changed; try again.' : `HTTP ${res.status}`));
    err.status = res.status;
    throw err;
  }
  return data;
}
function sqToast(msg){ if(typeof showToast === 'function') showToast(msg); }
// On the team's side a line the hub says carries its Spanish, where the glossary has it (keyed by its own English).
function sqBoth(en){ const es = typeof esText === 'function' ? esText(en) : ''; return es ? `${en} / ${es}` : en; }

// ----- someone's availability in words: "Weekdays after 3:30p, Saturdays any time" -----
function sqAvailDay(d, lang){
  const es = lang === 'es';
  if(!d || d.kind === 'any') return es ? esText('any time') : 'any time';
  if(d.kind === 'none') return es ? esText('not available') : 'not available';
  if(d.from <= SQ_OPEN) return es ? esText('until T', sqClock(d.to)) : `until ${sqClock(d.to)}`;
  if(d.to >= SQ_CLOSE_FROM) return es ? esText('after T', sqClock(d.from)) : `after ${sqClock(d.from)}`;
  return `${sqClock(d.from)}–${sqClock(d.to)}`;
}
function sqAvailText(days, lang){
  const es = lang === 'es', sig = d => !d || d.kind !== 'part' ? (d && d.kind) || 'any' : `${d.from}-${d.to}`;
  if(!days) return '';
  const groups = [];
  SQ_DAYS.forEach(([k, name], i) => {
    const s = sig(days[k]);
    const g = groups.find(x => x.sig === s);
    if(g) g.at.push(i); else groups.push({sig: s, at: [i], day: days[k]});
  });
  if(groups.length === 1 && groups[0].sig === 'any') return es ? esText('Any day, any time') : 'Any day, any time';
  const who = g => {
    if(g.at.length === 6) return es ? esText('Every day') : 'Every day';
    if(g.at.join() === '0,1,2,3,4') return es ? esText('Weekdays') : 'Weekdays';
    if(g.at.length === 1){ const n = SQ_DAYS[g.at[0]][1]; return es ? `Los ${esWeekday(n, true)}` : `${n}s`; }
    return g.at.map(i => es ? esWeekday(SQ_DAYS[i][1].slice(0, 3)) : SQ_DAYS[i][1].slice(0, 3)).join(', ');
  };
  return groups.map(g => `${who(g)} ${sqAvailDay(g.day, lang)}`).join(', ');
}

// ===== the team's side, on the Schedule page =====

// Whoever is signed in by their own name (not the shared PINs, not while Tim looks at the hub as someone else).
function sqNamed(){
  if(typeof vaActive === 'function' && vaActive()) return '';
  const v = typeof rnViewer === 'function' ? rnViewer() : {name: ''};
  return v.name || '';
}
function sqOnSchedule(){ const v = document.getElementById('scheduleView'); return !!(v && v.classList.contains('active')); }
function sqRedrawTeam(){
  const a = document.activeElement;
  if(!sqOnSchedule() || (a && a.id === 'tsSearch') || typeof renderTeamSchedule !== 'function') return;
  renderTeamSchedule();
}
// Called each time the Schedule page draws: asks the server at most every two minutes.
function sqTeamSync(force){
  const name = sqNamed();
  if(!name){ sqMine = null; sqMineFor = ''; return; }
  if(sqMineFor !== name) sqMine = null;
  if(sqMineBusy || (!force && sqMineFor === name && Date.now() - sqMineAt < SQ_FRESH_MS)) return;
  sqMineBusy = true;
  sqMineFor = name;
  sqApi('mine').then(d => { sqMine = d; }, err => { if(err.status === 401 || err.status === 403) sqMine = null; })
    .then(() => { sqMineBusy = false; sqMineAt = Date.now(); sqRedrawTeam(); });
}
function sqTake(d){ sqMine = d; sqMineAt = Date.now(); }

// A day of the signed-in person's own week: what its row says and where a tap goes.
function sqDayExtra(iso){
  if(!sqMine || !sqMine.on) return null;
  const mine = sqMine.shifts.filter(s => s.date === iso);
  if(!mine.some(s => s.may || s.release)) return null;
  const rel = mine.find(s => s.release);
  const note = !rel ? '' : rel.release.state === 'asked'
    ? `<small class="sq-rel-note">${sqEsc(rel.release.by)} asked to pick it up. Waiting on a director.${esLine('NAME asked to pick it up. Waiting on a director.', rel.release.by)}</small>`
    : `<small class="sq-rel-note">Released · waiting for someone to pick it up. Still yours until then.${esLine('Released · waiting for someone to pick it up. Still yours until then.')}</small>`;
  const act = `<button type="button" class="sq-day-btn" data-sq-day="${sqEsc(iso)}" aria-label="${rel ? 'Released shift' : 'Release this shift'}, ${sqEsc(sqDay(iso))}">${rel
    ? `<span class="sq-pill is-quiet">Released</span>` : sqIcon('chev', 18)}</button>`;
  return {cls: rel ? ' has-act is-released' : ' has-act', note, act};
}

function sqPill(state){
  return state === 'approved' ? `<span class="sq-pill is-good">Approved${esHtml('Approved')}</span>`
    : state === 'declined' ? `<span class="sq-pill is-bad">Declined${esHtml('Declined')}</span>`
    : state === 'void' ? `<span class="sq-pill is-quiet">No longer open${esHtml('No longer open')}</span>`
    : `<span class="sq-pill is-quiet">Waiting${esHtml('Waiting')}</span>`;
}
function sqSidePill(side){ return `<span class="sq-pill is-quiet">${SQ_SIDE[side]}${esHtml(SQ_SIDE[side])}</span>`; }

function sqOpenCard(){
  const m = sqMine;
  const open = m.open.map(o => `<div class="sq-row">
      <div class="sq-row-h"><b>${sqEsc(sqDay(o.date))} · ${sqSpan(o)}</b>${sqSidePill(o.side)}</div>
      <p>Released by ${sqEsc(o.by)}. You would be at ${sqHrs(o.after)} h that week.${esLine('Released by NAME. You would be at N h that week.', o.by, sqHrs(o.after))}</p>
      <button type="button" class="sq-btn" data-sq-pickup="${sqEsc(o.id)}"${sqBusy === o.id ? ' disabled' : ''}>Pick up${esHtml('Pick up')}</button>
    </div>`).join('');
  const asked = m.pickups.map(p => `<div class="sq-row">
      <div class="sq-row-h"><b>${sqEsc(sqDay(p.date))} · ${sqSpan(p)}</b>${sqPill(p.state)}</div>
      <p>${p.state === 'waiting' ? `You asked for ${sqEsc(sqFirst(p.name))}’s shift. Waiting on a director.${esLine('You asked for NAME’s shift. Waiting on a director.', sqFirst(p.name))}`
        : p.state === 'approved' ? `It is yours now. It is on your schedule.${esLine('It is yours now. It is on your schedule.')}`
        : p.state === 'declined' ? `A director said no${p.why ? `: ${sqEsc(p.why)}` : '.'}${esLine('A director said no.')}`
        : `${sqEsc(sqFirst(p.name))} kept the shift, or the schedule changed.${esLine('NAME kept the shift, or the schedule changed.', sqFirst(p.name))}`}</p>
      ${p.state === 'waiting' ? `<button type="button" class="sq-link" data-sq-withdraw="${sqEsc(p.id)}">Take it back${esHtml('Take it back')}</button>` : ''}
    </div>`).join('');
  return `<section class="ts-card sq-card">
    <h3 class="sq-eyebrow"><span>Open shifts you can pick up${esLine('Open shifts you can pick up')}</span><span class="sq-count">${m.open.length}</span></h3>
    ${asked}${open || (asked ? '' : `<p class="sq-empty">No open shifts right now.${esLine('No open shifts right now.')}</p>`)}
  </section>`;
}

function sqOffLine(t){
  return `<button type="button" class="sq-line" data-sq-off="${sqEsc(t.id)}">
      <span><b>${sqEsc(sqRange(t.from, t.to))}${esSpan(sqRange(t.from, t.to, 'es'))}</b><small>Time off · asked ${sqEsc(sqShortDate(t.asked || t.from))}${esLine('Time off · asked DATE', sqShortDate(t.asked || t.from, 'es'))}</small></span>
      ${sqPill(t.state)}</button>`;
}
function sqOffCard(){
  const m = sqMine, a = m.avail || {};
  const now = a.now ? sqAvailText(a.now) : '';
  return `<section class="ts-card sq-card">
    <h3 class="sq-eyebrow"><span>Time off and availability${esLine('Time off and availability')}</span></h3>
    ${m.timeoff.map(sqOffLine).join('')}
    <button type="button" class="sq-line" data-sq-avail>
      <span><b>My availability${esHtml('My availability')}</b><small>${now ? `${sqEsc(now)}${esSpan(sqAvailText(a.now, 'es'), true)}` : `Not on file yet. Tap to add it.${esLine('Not on file yet. Tap to add it.')}`}</small>
        ${a.waiting ? `<small class="sq-wait">Asked for: ${sqEsc(sqAvailText(a.waiting.days))}${esLine('Asked for: TEXT', sqAvailText(a.waiting.days, 'es'))}</small>` : ''}</span>
      ${a.waiting ? sqPill('waiting') : sqIcon('chev', 18)}</button>
    <button type="button" class="sq-add" data-sq-timeoff>${sqIcon('plus', 16)} <span>Ask for time off${esHtml('Ask for time off')}</span></button>
  </section>`;
}
// The cards under the signed-in person's own week.
function sqTeamHtml(){
  if(!sqMine || !sqMine.on) return '';
  return `${sqMine.trying ? `<p class="sq-trying">Requests are off for the team. Only the people who build the schedule see this, to try it.</p>` : ''}${sqOpenCard()}${sqOffCard()}`;
}
// For those who answer requests: the way in from the Schedule page, under the Schedule Builder's.
function sqScheduleRow(){
  if(typeof sdShown !== 'function' || !sdShown()) return '';
  const n = sqReq ? sqReq.count : sqMine && sqMine.answer ? sqMine.answer : 0;
  return `<button type="button" class="sd-way sq-way" data-sq-requests><span class="sd-way-i">${sqIcon('inbox', 18)}</span><span><b>Requests${n ? ` <span class="sq-pill is-bad">${n}</span>` : ''}</b><small>${n
    ? `${n === 1 ? 'One is' : `${n} are`} waiting for an answer` : 'Shift changes, time off and availability to answer'}</small></span>${sqIcon('chev', 18)}</button>`;
}

// ----- the sheets -----
function sqModal(){
  let el = document.getElementById('sqModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay sd-overlay sq-overlay';
    el.id = 'sqModal';
    el.innerHTML = '<div class="sheet sd-sheet sq-sheet" role="dialog" aria-modal="true" aria-labelledby="sqSheetTitle"></div>';
    el.addEventListener('click', e => { if(e.target === el) sqClose(); });
    document.body.appendChild(el);
  }
  return el;
}
function sqClose(){ sqSheet = null; const el = document.getElementById('sqModal'); if(el) el.classList.remove('active'); }
function sqOpen(sheet){ sqSheet = Object.assign({error: ''}, sheet); sqDraw(); }
function sqDraw(){
  const el = sqModal();
  if(!sqSheet){ el.classList.remove('active'); return; }
  const html = {day: sqDaySheet, timeoff: sqTimeoffSheet, off: sqOffSheet, avail: sqAvailSheet, decline: sqDeclineSheet, switch: sqSwitchSheet}[sqSheet.type]();
  if(!html){ sqClose(); return; }
  el.querySelector('.sheet').innerHTML = html + (sqSheet.error ? `<p class="sd-note is-bad" role="alert">${sqEsc(sqSheet.error)}</p>` : '');
  el.classList.add('active');
}
const sqCloseBtn = () => `<button type="button" class="sd-btn is-ghost is-wide" data-sq-close>Close${esHtml('Close')}</button>`;

function sqDaySheet(){
  const mine = sqMine ? sqMine.shifts.filter(s => s.date === sqSheet.date) : [];
  if(!mine.length) return '';
  const one = s => {
    const r = s.release;
    const text = r ? (r.state === 'asked'
        ? `${sqEsc(r.by)} asked to pick it up. Waiting on a director.${esLine('NAME asked to pick it up. Waiting on a director.', r.by)}`
        : `Released · waiting for someone to pick it up. Still yours until then.${esLine('Released · waiting for someone to pick it up. Still yours until then.')}`)
      : s.may ? `Anyone who can work it can ask to pick it up. It stays yours until a director approves someone.${esLine('Anyone who can work it can ask to pick it up. It stays yours until a director approves someone.')}`
      : `This one can’t be released here. For today’s shift, call or text a leader.${esLine('This one can’t be released here. For today’s shift, call or text a leader.')}`;
    const btn = r ? `<button type="button" class="sd-btn is-quiet is-wide" data-sq-keep="${sqEsc(r.id)}"${sqBusy ? ' disabled' : ''}>Keep this shift${esHtml('Keep this shift')}</button>`
      : s.may ? `<button type="button" class="sq-btn is-wide" data-sq-release="${sqEsc(s.id)}" data-sq-week="${sqEsc(s.week)}"${sqBusy ? ' disabled' : ''}>Release this shift${esHtml('Release this shift')}</button>` : '';
    return `<div class="sq-sheet-shift"><p class="sq-sheet-when"><b>${sqSpan(s)}</b> <em>${SQ_SIDE[s.side]}${esHtml(SQ_SIDE[s.side])}</em></p><p class="sd-sheet-sub">${text}</p>${btn}</div>`;
  };
  return `<h2 class="sd-sheet-title" id="sqSheetTitle">${sqEsc(sqDay(sqSheet.date))}${esSpan(sqDay(sqSheet.date, 'es'), true)}</h2>${mine.map(one).join('')}${sqCloseBtn()}`;
}

function sqTomorrow(){
  const d = sqDate((sqMine && sqMine.today) || (typeof today !== 'undefined' ? today : new Date().toISOString().slice(0, 10)));
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
// A date the way Points asks for one (points.css .acp-date): the day in words over the device's picker.
function sqDateBox(key, label, value, min){
  return `<label class="acp-date${value ? '' : ' is-empty'}"><span class="acp-date-l">${label}${esHtml(label)}</span>
      <b class="acp-date-v" data-sq-date-v>${sqDateWords(value)}</b><input type="date" data-sq-f="${key}" min="${min}" value="${sqEsc(value || '')}"></label>`;
}
function sqDateWords(v){ return v ? `${sqEsc(sqDay(v))}${esSpan(sqDay(v, 'es'))}` : `Pick a day${esHtml('Pick a day')}`; }
function sqDateShow(input){
  const box = input && input.closest('.acp-date');
  if(!box) return;
  box.classList.toggle('is-empty', !input.value);
  box.querySelector('[data-sq-date-v]').innerHTML = sqDateWords(input.value);
}
function sqTimeoffSheet(){
  const s = sqSheet, min = sqTomorrow();
  return `<h2 class="sd-sheet-title" id="sqSheetTitle">Ask for time off${esLine('Ask for time off')}</h2>
    <p class="sd-sheet-sub">Whole days, from tomorrow on. A director answers.${esLine('Whole days, from tomorrow on. A director answers.')}</p>
    <div class="sd-times">
      ${sqDateBox('from', 'First day', s.from, min)}
      ${sqDateBox('to', 'Last day', s.to, s.from || min)}
    </div>
    <label class="sd-field sd-field-wide"><span>A note for the director${esHtml('A note for the director')}</span>
      <textarea class="sd-input sq-note" data-sq-f="note" maxlength="200" rows="2" placeholder="Optional">${sqEsc(s.note || '')}</textarea></label>
    <p class="sd-read">No medical details, please.${esHtml('No medical details, please.')}</p>
    <button type="button" class="sq-btn is-wide" data-sq-do-timeoff${s.from && !sqBusy ? '' : ' disabled'}>Ask for time off${esHtml('Ask for time off')}</button>${sqCloseBtn()}`;
}
function sqOffSheet(){
  const t = sqMine ? sqMine.timeoff.find(x => x.id === sqSheet.id) : null;
  if(!t) return '';
  const said = t.state === 'approved' ? `Approved. You are off these days.${esLine('Approved. You are off these days.')}`
    : t.state === 'declined' ? `A director said no${t.why ? `: ${sqEsc(t.why)}` : '.'}${esLine('A director said no.')}`
    : `Waiting on a director.${esLine('Waiting on a director.')}`;
  return `<h2 class="sd-sheet-title" id="sqSheetTitle">${sqEsc(sqRange(t.from, t.to))}${esSpan(sqRange(t.from, t.to, 'es'), true)}</h2>
    <p class="sd-sheet-sub">${said}</p>${t.note ? `<p class="sd-note is-quiet">${sqEsc(t.note)}</p>` : ''}
    ${t.state === 'declined' ? '' : `<button type="button" class="sd-btn is-quiet is-wide" data-sq-withdraw="${sqEsc(t.id)}"${sqBusy ? ' disabled' : ''}>${t.state === 'approved'
      ? `Give these days back${esHtml('Give these days back')}` : `Take it back${esHtml('Take it back')}`}</button>`}${sqCloseBtn()}`;
}

// From 6:00a to 9:00p and until 9:00a to 11:00p, by the half hour, with the open and the close at the ends.
function sqTimeOptions(kind, value){
  const out = kind === 'from' ? [[SQ_OPEN, 'Open']] : [];
  for(let t = kind === 'from' ? 360 : 540; t <= (kind === 'from' ? 1260 : 1380); t += 30) out.push([t, sqClock(t)]);
  if(kind === 'to') out.push([SQ_CLOSE, 'Close']);
  return out.map(([v, label]) => `<option value="${v}"${v === value ? ' selected' : ''}>${label}</option>`).join('');
}
function sqAvailSheet(){
  const s = sqSheet;
  const row = ([k, name]) => {
    const d = s.days[k] || {kind: 'any'};
    const seg = [['any', 'Any time'], ['part', 'Hours'], ['none', 'Not available']].map(([v, label]) =>
      `<button type="button" class="sd-seg-b${d.kind === v ? ' is-on' : ''}" aria-pressed="${d.kind === v}" data-sq-kind="${k}|${v}">${label}${esSpan(esText(label), true)}</button>`).join('');
    return `<div class="sq-av"><b>${name}${esSpan(esWeekday(name))}</b><div class="sd-seg is-full" role="group" aria-label="${name}">${seg}</div>
      ${d.kind === 'part' ? `<div class="sq-av-t"><label>From${esHtml('From')}<select class="sd-pick" data-sq-av="${k}|from">${sqTimeOptions('from', d.from)}</select></label>
        <label>Until${esHtml('Until')}<select class="sd-pick" data-sq-av="${k}|to">${sqTimeOptions('to', d.to >= SQ_CLOSE_FROM ? SQ_CLOSE : d.to)}</select></label></div>` : ''}</div>`;
  };
  return `<h2 class="sd-sheet-title" id="sqSheetTitle">My availability${esLine('My availability')}</h2>
    <p class="sd-sheet-sub">When you can work, each day of the week. A director looks at a change before it counts.${esLine('When you can work, each day of the week. A director looks at a change before it counts.')}</p>
    ${SQ_DAYS.map(row).join('')}
    <button type="button" class="sq-btn is-wide" data-sq-do-avail${sqBusy ? ' disabled' : ''}>Send it for approval${esHtml('Send it for approval')}</button>
    ${s.waiting ? `<button type="button" class="sd-btn is-quiet is-wide" data-sq-withdraw="${sqEsc(s.waiting)}">Take back what I asked for${esHtml('Take back what I asked for')}</button>` : ''}${sqCloseBtn()}`;
}

function sqErrText(err){ return sqBoth((err && err.message) || 'Couldn’t reach the server. Nothing was changed; try again.'); }
async function sqDo(body, busy, done){
  sqBusy = busy || 'x';
  if(sqSheet) sqDraw(); else sqRedrawTeam();
  try{
    sqTake(await sqApi('mine', body));
    sqClose();
    if(done) sqToast(sqBoth(done));
  }catch(err){
    if(sqSheet){ sqSheet.error = sqErrText(err); } else sqToast(sqErrText(err));
    if(err.status === 409) sqTeamSync(true);
  }
  sqBusy = '';
  if(sqSheet) sqDraw();
  sqRedrawTeam();
}

// ===== the approvers' side: a screen of the Schedule Builder =====

async function sqLoadRequests(fresh){
  if(sqReqLoading) return;
  sqReqLoading = true;
  try{ sqReq = await sqApi(`requests${fresh ? '?fresh=1' : ''}`); sqReqErr = ''; }
  catch(err){ sqReqErr = err.message || 'Couldn’t load the requests.'; }
  sqReqLoading = false;
  if(typeof sdScreen !== 'undefined' && sdScreen === 'requests' && typeof sdRender === 'function') sdRender();
}
function sqAgo(ms){
  const min = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if(min < 60) return min < 5 ? 'a few minutes' : `${min} minutes`;
  const h = Math.round(min / 60);
  if(h < 36) return `${h} ${h === 1 ? 'hour' : 'hours'}`;
  const d = Math.round(h / 24);
  return `${d} days`;
}
function sqStamp(ms){
  const d = new Date(ms);
  return `${d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'})}, ${d.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}).replace(' AM', 'a').replace(' PM', 'p')}`;
}
const sqDow = iso => sqDate(iso).toLocaleDateString('en-US', {weekday: 'short'});
function sqAnswerBtns(id){
  return `<div class="sq-ans"><button type="button" class="sq-btn" data-sq-approve="${sqEsc(id)}"${sqBusy ? ' disabled' : ''}>${sqBusy === id ? 'Approving…' : 'Approve'}</button>
    <button type="button" class="sq-btn is-out" data-sq-decline="${sqEsc(id)}"${sqBusy ? ' disabled' : ''}>Decline</button></div>`;
}
function sqShiftRow(r){
  if(r.stale) return `<div class="sq-row"><div class="sq-row-h"><b>${sqEsc(r.picker)} asked for ${sqEsc(sqDow(r.date))} ${sqSpan(r)}</b><span class="sq-pill is-warn">Schedule changed</span></div>
      <p>${sqEsc(sqFirst(r.releaser))}’s shift changed after it was released, so it can’t be handed over as it was.</p>
      <div class="sq-ans"><button type="button" class="sq-btn is-out" data-sq-clear="${sqEsc(r.id)}"${sqBusy ? ' disabled' : ''}>Clear it</button></div></div>`;
  const flags = r.flags || [], worst = flags.some(f => f.level === 'fix') ? 'bad' : 'warn';
  const pill = flags.length ? `<span class="sq-pill is-${worst}">${sqEsc(flags[0].tag)}${flags.length > 1 ? ` +${flags.length - 1}` : ''}</span>` : '<span class="sq-pill is-good">No rules broken</span>';
  const hours = `${sqEsc(sqFirst(r.picker))} goes from ${sqHrs(r.pickerFrom)} h to ${sqHrs(r.pickerTo)} h. ${sqEsc(sqFirst(r.releaser))} drops to ${sqHrs(r.releaserTo)} h.`;
  return `<div class="sq-row"><div class="sq-row-h"><b>${sqEsc(r.picker)} picks up ${sqEsc(sqDow(r.date))} ${sqSpan(r)}</b>${pill}</div>
    <p>${SQ_SIDE[r.side]}, ${sqEsc(sqShortDate(r.date))}. Released by ${sqEsc(r.releaser)}. ${hours}</p>
    ${flags.map(f => `<p class="sq-flag is-${f.level === 'fix' ? 'bad' : 'warn'}"><b>${sqEsc(f.title)}</b> ${sqEsc(f.text)}</p>`).join('')}
    ${sqAnswerBtns(r.id)}</div>`;
}
function sqTimeoffRow(t){
  const on = t.shifts || [];
  const side = t.side ? ` on the ${SQ_SIDE[t.side]} side` : '';
  return `<div class="sq-row"><div class="sq-row-h"><b>${sqEsc(t.name)} · ${sqEsc(sqRange(t.from, t.to))}</b><span class="sq-pill is-quiet">${t.days} ${t.days === 1 ? 'day' : 'days'}</span></div>
    <p>${t.note ? `“${sqEsc(t.note)}” ` : ''}Asked ${sqEsc(sqShortDate(t.asked || t.from))}.${t.others ? ` ${t.others === 1 ? 'One other' : `${t.others} others`}${side} ${t.others === 1 ? 'is' : 'are'} already off in those days.` : ''}</p>
    ${on.length ? `<p class="sq-flag is-bad"><b>On the schedule</b> ${on.map(s => `${sqEsc(sqDow(s.date))} ${sqSpan(s)}`).join(', ')}. Approving doesn’t take ${on.length === 1 ? 'it' : 'them'} off: the builder will flag ${on.length === 1 ? 'it' : 'them'}.</p>` : ''}
    ${t.short !== null && t.short !== undefined ? `<p class="sq-flag is-warn"><b>Short notice</b> Asked ${t.short} ${t.short === 1 ? 'day' : 'days'} ahead. The rule is ${t.notice}.</p>` : ''}
    ${sqAnswerBtns(t.id)}</div>`;
}
function sqAvailRow(a){
  return `<div class="sq-row"><div class="sq-row-h"><b>${sqEsc(a.name)}</b><span class="sq-pill is-quiet">${a.was ? 'Change' : 'New'}</span></div>
    <p>${sqEsc(sqAvailText(a.days))}.</p>${a.was ? `<p class="sq-was">Was: ${sqEsc(sqAvailText(a.was))}.</p>` : ''}
    ${sqAnswerBtns(a.id)}</div>`;
}
function sqAnsweredRow(a){
  const what = a.kind === 'pickup' ? (a.state === 'approved' ? `${sqEsc(a.name)} took ${sqEsc(a.releaser)}’s ${sqEsc(sqDow(a.date))} ${sqSpan(a)}`
      : `${sqEsc(a.name)} asked for ${sqEsc(a.releaser)}’s ${sqEsc(sqDow(a.date))} ${sqSpan(a)}`)
    : a.kind === 'timeoff' ? `${sqEsc(a.name)} · time off ${sqEsc(sqRange(a.from, a.to))}` : `${sqEsc(a.name)} · availability`;
  return `<div class="sq-done"><b>${what}</b><span>${a.state === 'approved' ? 'Approved' : 'Declined'} by ${sqEsc(a.by)} · ${sqEsc(sqStamp(a.at))}${a.why ? ` · “${sqEsc(a.why)}”` : ''}</span></div>`;
}
function sqCard(title, rows, count){
  return rows.length ? `<section class="sd-card"><h2 class="sd-eyebrow">${title}<span class="sd-count">${count === undefined ? rows.length : count}</span></h2>${rows.join('')}</section>` : '';
}
function sqRequestsScreen(){
  const head = `<div class="sd-top"><div class="sd-top-l"><button type="button" class="sd-crumb" data-sd-back>${sqIcon('back', 16)} Schedule Builder</button>
    <h1 class="sd-h1">Requests</h1><p class="sd-sub">Shift changes, time off and availability the team asked for. Any director, the Admin Team or the manager PIN can answer.</p></div></div>`;
  const r = sqReq;
  if(!r) return `${head}<section class="sd-card"><p class="sd-empty">${sqReqErr ? sqEsc(sqReqErr) : 'Loading the requests…'}</p>${sqReqErr ? '<p class="sd-pad sd-center"><button type="button" class="sd-btn is-quiet" data-sq-reload>Try again</button></p>' : ''}</section>`;
  const banner = r.count
    ? `<div class="sd-banner is-bad"><span class="sd-banner-k">Waiting on a director</span><span class="sd-banner-big">${r.count} ${r.count === 1 ? 'request' : 'requests'}</span><span class="sd-banner-sub">The oldest has waited ${sqAgo(r.oldest)}.</span></div>`
    : r.on ? `<div class="sd-banner is-ok"><span class="sd-banner-k">All answered</span><span class="sd-banner-big">Nothing waiting</span><span class="sd-banner-sub">New requests show here as the team asks.</span></div>`
    : `<div class="sd-banner is-navy"><span class="sd-banner-k">Not switched on yet</span><span class="sd-banner-big">Off for the team</span><span class="sd-banner-sub">The team sees nothing new until you switch it on below.</span></div>`;
  const may = r.may && r.may.switch;
  const sw = `<section class="sd-card"><div class="sd-rule"><div class="sd-rule-b"><b>Requests for the team</b> <span class="sd-pill is-${r.on ? 'good' : 'quiet'}">${r.on ? 'On' : 'Off'}</span>
      <p>${r.on ? `Everyone signed in with their own PIN sees Release, Pick up, Time off and Availability on their Schedule page.${r.switched && r.switched.by ? ` Switched on by ${sqEsc(r.switched.by)}.` : ''}`
        : 'Off: the team sees nothing new. Until you switch it on, only the people who build the schedule see it on their own Schedule page, to try it.'}</p></div>
      <button type="button" class="sd-tog-b" role="switch" aria-checked="${r.on}" aria-label="Requests for the team" data-sq-switch${may ? '' : ' disabled'}><i class="sd-tog${r.on ? ' is-on' : ''}"></i></button></div></section>`;
  const week = (typeof sdWeek !== 'undefined' && sdWeek) || r.week;
  const files = `<section class="sd-card"><h2 class="sd-eyebrow">For the weekly build</h2>
    <p class="sd-pad sd-quiet">What is on file in the hub, as files the weekly schedule build can read: ${r.onFile.avail} ${r.onFile.avail === 1 ? 'person’s' : 'people’s'} availability and ${r.onFile.timeoff} approved time off.</p>
    <p class="sd-pad sq-files"><a class="sd-btn is-quiet" href="${API_BASE}/api/schedule/requests/export?kind=availability&amp;week=${sqEsc(week)}" download>${sqIcon('down', 16)} Availability, week of ${sqEsc(sqShortDate(week))}</a>
      <a class="sd-btn is-quiet" href="${API_BASE}/api/schedule/requests/export?kind=timeoff" download>${sqIcon('down', 16)} Time off</a></p></section>`;
  return `${head}${sqReqErr ? `<p class="sd-err" role="alert">${sqEsc(sqReqErr)}</p>` : ''}<div class="sq-reqs">${banner}
    ${sqCard('Shift changes', r.shifts.map(sqShiftRow))}${sqCard('Time off', r.timeoff.map(sqTimeoffRow))}${sqCard('Availability', r.avail.map(sqAvailRow))}
    ${sqCard('Released, nobody yet', r.released.map(x => `<div class="sq-done"><b>${sqEsc(x.name)} · ${sqEsc(sqDow(x.date))} ${sqSpan(x)}</b><span>${SQ_SIDE[x.side]}, ${sqEsc(sqShortDate(x.date))} · released ${sqEsc(sqStamp(x.at))}. Still ${sqEsc(sqFirst(x.name))}’s until someone is approved.</span></div>`))}
    ${sqCard('Answered this week', r.answered.map(sqAnsweredRow), r.answeredCount)}${sw}${files}</div>`;
}
function sqDeclineSheet(){
  const s = sqSheet;
  return `<h2 class="sd-sheet-title" id="sqSheetTitle">Decline this one?</h2><p class="sd-sheet-sub">${sqEsc(s.what)}</p>
    <label class="sd-field sd-field-wide"><span>Tell them why</span><textarea class="sd-input sq-note" data-sq-f="why" maxlength="200" rows="2" placeholder="Optional. They see it on their Schedule page.">${sqEsc(s.why || '')}</textarea></label>
    <div class="sd-foot"><button type="button" class="sd-btn is-quiet" data-sq-close>Not now</button><button type="button" class="sd-btn is-red" data-sq-do-decline${sqBusy ? ' disabled' : ''}>Decline</button></div>`;
}
function sqSwitchSheet(){
  const on = sqSheet.on;
  return `<h2 class="sd-sheet-title" id="sqSheetTitle">${on ? 'Switch requests on for the team?' : 'Switch requests off?'}</h2>
    <p class="sd-sheet-sub">${on ? 'Everyone signed in with their own clock-in PIN will see Release, Pick up, Time off and Availability on their Schedule page. Requests come here for an answer.'
      : 'The team’s side goes away from the Schedule page. Everything already asked and answered is kept, and you can still answer what is waiting.'}</p>
    <div class="sd-foot"><button type="button" class="sd-btn is-quiet" data-sq-close>Not now</button><button type="button" class="sd-btn is-ink" data-sq-do-switch${sqBusy ? ' disabled' : ''}>${on ? 'Switch on' : 'Switch off'}</button></div>`;
}

// An approved pick-up: that one day goes to Set Ups the way a published week does (schedule-builder.js sdSendToSetUps).
async function sqApplyToSetUps(apply){
  const now = (sqReq && sqReq.today) || (typeof today !== 'undefined' ? today : '');
  if(!apply || apply.date < now || typeof wriApplyDay !== 'function' || !apply.days[apply.date]) return false;
  if(typeof roLoadRange === 'function') await roLoadRange(apply.date, apply.date, 4000);
  wriApplyDay(apply.date, apply.days[apply.date]);
  if(typeof rosterPrunePosted === 'function') rosterPrunePosted();
  await saveState();
  [typeof renderRoster === 'function' && renderRoster, typeof renderAllDayparts === 'function' && renderAllDayparts]
    .forEach(fn => { try{ if(fn) fn(); }catch(e){ /* Set Ups draws itself when it opens */ } });
  return true;
}
async function sqAnswer(id, ok, why){
  sqBusy = id;
  if(sqSheet) sqDraw();
  sdRender();
  try{
    const d = await sqApi('requests', {op: 'decide', id, ok, why: why || ''});
    const apply = d.apply;
    delete d.apply;
    sqReq = d;
    sqReqErr = '';
    sqClose();
    let sent = false;
    if(apply){
      try{ sent = await sqApplyToSetUps(apply); }
      catch(e){ sqReqErr = 'Approved. Set Ups didn’t take the change yet: on the Schedule Builder, use “Send the schedule to Set Ups”.'; }
      if(typeof sdData !== 'undefined' && sdData && sdData.week === apply.week && typeof sdLoad === 'function') sdLoad(true);
    }
    sqToast(!ok ? 'Declined' : sent ? `Approved · Set Ups has ${sqDate(apply.date).toLocaleDateString('en-US', {weekday: 'long'})}` : 'Approved');
  }catch(err){
    if(sqSheet) sqSheet.error = err.message; else sqReqErr = err.message;
    if(err.status === 409 || err.status === 404) sqLoadRequests(true);
  }
  sqBusy = '';
  if(sqSheet) sqDraw();
  sdRender();
}
async function sqDoSwitch(){
  sqBusy = 'switch';
  sqDraw();
  try{
    sqReq = await sqApi('requests', {op: 'switch', on: sqSheet.on});
    sqClose();
    sqToast(sqReq.on ? 'Requests are on for the team' : 'Requests are off');
    sqMineAt = 0;                  // the Schedule page asks again
  }catch(err){
    if(sqSheet) sqSheet.error = err.message;
  }
  sqBusy = '';
  if(sqSheet) sqDraw();
  sdRender();
}
function sqOpenRequests(){
  if(typeof launchShowTab === 'function') launchShowTab('builder');
  if(typeof sdGo === 'function') sdGo('requests');
  sqLoadRequests();
  window.scrollTo(0, 0);
}

document.addEventListener('click', e => {
  const q = sel => e.target.closest(sel);
  let b;
  if(q('[data-sq-requests]')){ sqOpenRequests(); return; }
  const inTeam = q('#scheduleView'), inSheet = q('#sqModal'), inReq = q('#builderRoot');
  if(!inTeam && !inSheet && !inReq) return;
  if(q('[data-sq-close]')){ sqClose(); return; }
  // The team's side.
  if((b = q('[data-sq-day]'))){ sqOpen({type: 'day', date: b.dataset.sqDay}); return; }
  if((b = q('[data-sq-release]')) && !b.disabled){ sqDo({op: 'release', week: b.dataset.sqWeek, shift: b.dataset.sqRelease}, 'release', 'Released. It is yours until someone is approved.'); return; }
  if((b = q('[data-sq-keep]')) && !b.disabled){ sqDo({op: 'keep', id: b.dataset.sqKeep}, 'keep', 'It is yours again.'); return; }
  if((b = q('[data-sq-pickup]')) && !b.disabled){ sqDo({op: 'pickup', id: b.dataset.sqPickup}, b.dataset.sqPickup, 'Asked. A director will answer.'); return; }
  if((b = q('[data-sq-withdraw]')) && !b.disabled){ sqDo({op: 'withdraw', id: b.dataset.sqWithdraw}, 'withdraw', 'Taken back.'); return; }
  if(q('[data-sq-timeoff]')){ sqOpen({type: 'timeoff', from: '', to: '', note: ''}); return; }
  if((b = q('[data-sq-off]'))){ sqOpen({type: 'off', id: b.dataset.sqOff}); return; }
  if(q('[data-sq-avail]') && sqMine){
    const a = sqMine.avail || {}, from = (a.waiting && a.waiting.days) || a.now;
    const days = {};
    SQ_DAYS.forEach(([k]) => { days[k] = Object.assign({kind: 'any'}, from ? from[k] : null); });
    sqOpen({type: 'avail', days, waiting: a.waiting ? a.waiting.id : ''});
    return;
  }
  if((b = q('[data-sq-kind]')) && sqSheet){
    const [k, v] = b.dataset.sqKind.split('|');
    sqSheet.days[k] = v === 'part' ? Object.assign({from: 960, to: SQ_CLOSE}, sqSheet.days[k], {kind: 'part'}) : {kind: v};
    sqDraw();
    return;
  }
  if((b = q('[data-sq-do-timeoff]')) && !b.disabled){ sqDo({op: 'timeoff', from: sqSheet.from, to: sqSheet.to || sqSheet.from, note: sqSheet.note}, 'timeoff', 'Asked. A director will answer.'); return; }
  if((b = q('[data-sq-do-avail]')) && !b.disabled){ sqDo({op: 'avail', days: sqSheet.days}, 'avail', 'Sent. A director will look at it.'); return; }
  // The approvers' side.
  if(q('[data-sq-reload]')){ sqLoadRequests(true); return; }
  if((b = q('[data-sq-approve]')) && !b.disabled){ sqAnswer(b.dataset.sqApprove, true); return; }
  if((b = q('[data-sq-clear]')) && !b.disabled){ sqAnswer(b.dataset.sqClear, false, 'The schedule changed'); return; }
  if((b = q('[data-sq-decline]')) && !b.disabled){
    const title = b.closest('.sq-row').querySelector('.sq-row-h b');
    sqOpen({type: 'decline', id: b.dataset.sqDecline, what: title ? title.textContent : '', why: ''});
    return;
  }
  if((b = q('[data-sq-do-decline]')) && !b.disabled){ sqAnswer(sqSheet.id, false, sqSheet.why); return; }
  if((b = q('[data-sq-switch]')) && !b.disabled && sqReq){ sqOpen({type: 'switch', on: !sqReq.on}); return; }
  if((b = q('[data-sq-do-switch]')) && !b.disabled){ sqDoSwitch(); }
});
document.addEventListener('input', e => {
  const el = e.target;
  if(!sqSheet || !el.dataset || !el.closest || !el.closest('#sqModal')) return;
  if(el.dataset.sqF){
    sqSheet[el.dataset.sqF] = el.value;
    if(el.dataset.sqF === 'from'){
      // The last day follows the first until someone sets it; the button wakes once there is a day.
      const to = document.querySelector('#sqModal [data-sq-f="to"]');
      if(to){ to.min = el.value || to.min; if(!sqSheet.to || sqSheet.to < el.value){ sqSheet.to = el.value; to.value = el.value; } }
      const go = document.querySelector('#sqModal [data-sq-do-timeoff]');
      if(go) go.disabled = !el.value;
      sqDateShow(to);
    }
    if(el.type === 'date') sqDateShow(el);
  }
});
document.addEventListener('change', e => {
  const el = e.target;
  if(!sqSheet || !el.dataset || !el.dataset.sqAv || !el.closest('#sqModal')) return;
  const [k, f] = el.dataset.sqAv.split('|');
  sqSheet.days[k][f] = +el.value;
  const d = sqSheet.days[k];
  if(d.to - d.from < 60){ if(f === 'from') d.to = Math.min(SQ_CLOSE, d.from + 60); else d.from = Math.max(SQ_OPEN, d.to - 60); sqDraw(); }
});
document.addEventListener('keydown', e => { if(e.key === 'Escape' && sqSheet) sqClose(); });
// The Schedule page may have been drawn before this script ran: give it its cards.
(function(){ if(sqOnSchedule() && sqNamed()) sqRedrawTeam(); })();
