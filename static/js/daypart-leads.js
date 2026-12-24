// ===== WHO LEADS EACH PART OF THE DAY (Tim, Dec 24 2026) =====
// "Rules for who leads each day part would be a good one to tackle"; of the
// mock-ups he picked A, "On top of Set Ups" (project files, daypart-leads/).
// The server names a lead for the morning, the afternoon and the night from
// the front's schedule and puts them on Set Ups (daypart_leads.py); this file
// only shows them and sends a change. It never says why someone was picked
// (Tim: "I would say not to explain why someone is being picked").
//
//   Set Ups    three names over the front's dayparts (dlRowHtml); a tap opens
//              the part's sheet: who is on, Swap in, what happened.
//   Needs you  directors: a swap someone else made, and a part of a day to
//              come with nobody (dlNeedsYou, `leads` on /api/home/lines).
//   The week   directors and the manager PIN: the board, turns, and who was
//              assigned against who led (dlOpenWeek, /api/leads/week).
//
// Directors change a lead ahead, Team Leads on the day; the server holds to
// the same. Front of house, so English only. Prefix dl; the sheets borrow
// Talent's pieces (tc, talent-center.css).

const DL_BLOCKS = [{id: 'morning', label: 'Morning', from: 0, to: 2}, {id: 'afternoon', label: 'Afternoon', from: 3, to: 4}, {id: 'night', label: 'Night', from: 5, to: 6}];
const DL_WHY = [['called_in', 'Called in'], ['late', 'Running late'], ['left', 'Left early'], ['elsewhere', 'Needed elsewhere'], ['other', 'Something else']];
const DL_CHEV = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
let dlSheet = null;            // {type: 'block' | 'swap' | 'week', date, block, name, why, note, monday, data, busy, error, cid}
const dlDone = new Set();      // Got it on this device since Home's lines were read
let dlRead = null;

function dlBlock(id){ return DL_BLOCKS.find(b => b.id === id); }
function dlBlockOf(dpName){ const i = fohDayparts.findIndex(d => d.name === dpName); return DL_BLOCKS.find(b => i >= b.from && i <= b.to) || DL_BLOCKS[0]; }
// Who leads one front daypart ('' for nobody).
function dlLeadOf(date, dpName){ return posAssignments[`foh||${date}||${dpName}||Lead Captain`] || ''; }
function dlStart(i){ return parseDaypartTimeToMinutes(fohDayparts[i].time); }
function dlEnd(date, i){ return i + 1 < fohDayparts.length ? dlStart(i + 1) : [5, 6].includes(new Date(date + 'T12:00:00').getDay()) ? 1380 : 1320; }
function dlClock(m){ return `${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, '0')}`; }
function dlUntil(end){ return end >= 1320 ? 'close' : dlClock(end); }
function dlNow(){ const n = new Date(); return n.getHours() * 60 + n.getMinutes(); }
function dlIsOver(date, end){ return date < today || (date === today && end <= dlNow()); }
// A part's leads in turn: [{name, start, end}].
function dlRuns(date, b){
  const out = [];
  for(let i = b.from; i <= b.to; i++){
    const name = dlLeadOf(date, fohDayparts[i].name), last = out[out.length - 1];
    if(last && last.name === name) last.end = dlEnd(date, i);
    else out.push({name, start: dlStart(i), end: dlEnd(date, i)});
  }
  return out;
}
function dlOwner(){ return typeof launchManager !== 'undefined' && !!launchManager && !(typeof siIdentity !== 'undefined' && siIdentity && siIdentity.role === 'admin'); }
function dlMay(date){ return date === today ? suCanChooseLead() : date > today && dlOwner(); }
function dlLooking(){ return typeof vaActive === 'function' && vaActive(); }
function dlWhen(date, b){
  if(date === today) return b.id === 'night' ? 'tonight' : `this ${b.id}`;
  return `${new Date(date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'long'})} ${b.id}`;
}

// ----- on top of Set Ups -----
// The three names for a day, or '' for a day with no schedule in.
function dlRowHtml(date){
  if(!(fohRoster[date] || []).length) return '';
  const now = dlNow(), tap = suCanChooseLead() && date >= today;
  const cells = DL_BLOCKS.map(b => {
    const rs = dlRuns(date, b), on = date === today && now >= rs[0].start && now < rs[rs.length - 1].end;
    const left = rs.filter(r => !dlIsOver(date, r.end));
    const cur = left[0] || rs.find(r => r.name) || rs[0], next = left[1];
    const running = date === today && now >= cur.start && now < cur.end;
    const gap = !cur.name && !dlIsOver(date, cur.end);
    const time = next ? `${next.name ? suDisplayName(next.name) : 'nobody'} from ${dlClock(next.start)}` : running ? `until ${dlUntil(cur.end)}` : `${dlClock(cur.start)} to ${dlUntil(cur.end)}`;
    const inner = `<span class="dl-lb">${b.label}${on ? ' <i class="dl-now">NOW</i>' : ''}</span><b>${cur.name ? escapeHtml(suDisplayName(cur.name)) : gap ? 'Nobody' : 'Not set'}</b><span class="dl-t${next && !next.name ? ' is-gap' : ''}">${escapeHtml(time)}</span>`;
    const cls = `dl-cell${gap ? ' is-gap' : ''}${!left.length ? ' is-over' : ''}`;
    return tap ? `<button type="button" class="${cls}" data-dl-open="${b.id}" data-dl-date="${date}">${inner}</button>` : `<div class="${cls}">${inner}</div>`;
  }).join('');
  return `<section class="dl-row${dlOwner() ? ' has-week' : ''}" aria-label="Who leads each part of the day">${cells}${dlOwner() ? `<button type="button" class="dl-cell dl-week-btn" data-dl-week="${date}">The week <span aria-hidden="true">›</span></button>` : ''}</section>`;
}

// ----- the sheets -----
function dlHead(title, sub){ return `<div class="tc-sheet-h"><div><h3 id="dlTitle">${escapeHtml(title)}</h3>${sub ? `<p>${escapeHtml(sub)}</p>` : ''}</div><button type="button" class="tc-x" data-dl-close aria-label="Close">${tcSvg('x')}</button></div>`; }
function dlErr(){ return dlSheet.error ? `<p class="tc-err" role="alert">${escapeHtml(dlSheet.error)}</p>` : ''; }
function dlHm(s){ return String(s || '').replace(/\s*([AP])M/gi, (m, a) => a.toLowerCase()); }      // 5:30 AM is 5:30a
function dlHours(p){ return (p.blocks && p.blocks.length ? p.blocks : [p]).map(x => dlHm(`${x.start} to ${x.end}`)).join(', '); }
// Front's schedule for the part, Team Leads apart from everyone else.
function dlPeople(date, b){
  const strength = peaStrengthByPerson(), seen = new Set(), leads = [], rest = [];
  for(let i = b.from; i <= b.to; i++){
    if(dlIsOver(date, dlEnd(date, i))) continue;
    availableForDaypart(date, i, fohDayparts, 'foh').forEach(p => {
      const k = p.name.trim().toLowerCase();
      if(seen.has(k)) return;
      seen.add(k);
      (suLeaderRole('foh', date, p.name, strength) === 'Team Lead' ? leads : rest).push(p);
    });
  }
  const by = (x, y) => x.name.localeCompare(y.name);
  return {leads: leads.sort(by), rest: rest.sort(by), directors: (typeof dirList === 'function' ? dirList() : []).map(d => d.name).filter(n => n && !seen.has(n.trim().toLowerCase()))};
}
function dlParts(date, b){ return fohDayparts.slice(b.from, b.to + 1).filter((d, i) => !dlIsOver(date, dlEnd(date, b.from + i))); }
function dlSpan(date, b){ const ps = dlParts(date, b), i = fohDayparts.indexOf(ps[0]), s = dlStart(i); return date === today && s <= dlNow() ? `from now to ${dlUntil(dlEnd(date, b.to))}` : `${dlClock(s)} to ${dlUntil(dlEnd(date, b.to))}`; }
function dlBlockHtml(){
  const {date, block} = dlSheet, b = dlBlock(block), may = dlMay(date);
  const parts = fohDayparts.slice(b.from, b.to + 1).map(d => suShortDaypart(d.name));
  const names = parts.length > 2 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts.join(' and ');
  const head = dlHead(date === today ? `${b.label} lead` : `${dlWhen(date, b)} lead`, `${names}, ${dlClock(dlStart(b.from))} to ${dlUntil(dlEnd(date, b.to))}`);
  const week = dlOwner() ? `<button type="button" class="tc-link dl-quiet" data-dl-week="${date}">See the week</button>` : '';
  if(!dlParts(date, b).length) return `${head}<ul class="dl-rows">${dlRuns(date, b).map(r => `<li class="dl-p"><span><b>${r.name ? escapeHtml(r.name) : 'Not set'}</b><small>${dlClock(r.start)} to ${dlUntil(r.end)}</small></span></li>`).join('')}</ul>${week}`;
  const {leads, rest, directors} = dlPeople(date, b);
  const runs = dlRuns(date, b).filter(r => !dlIsOver(date, r.end)), whole = runs.length === 1;
  const row = (name, sub) => {
    const mine = runs.filter(r => r.name.trim().toLowerCase() === name.trim().toLowerCase());
    const tag = mine.length ? `<span class="dl-tag">${whole ? 'Leading' : `${dlClock(mine[0].start)} to ${dlUntil(mine[0].end)}`}</span>` : '';
    return `<li class="dl-p"><span class="tc-av" aria-hidden="true">${escapeHtml(tcIni(name))}</span><span><b>${escapeHtml(name)}</b>${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</span>${tag}${may && !(mine.length && whole) ? `<button type="button" class="dl-do" data-dl-pick="${escapeHtml(name)}" aria-label="${escapeHtml(name)} leads instead">Swap in</button>` : ''}</li>`;
  };
  const shift = p => `On ${dlHours(p)}`;
  // Whoever leads and isn't a Team Lead on this part (a director, someone picked by hand) still shows on top.
  const listed = new Set(leads.map(p => p.name.trim().toLowerCase()));
  const guests = [...new Set(runs.map(r => r.name).filter(n => n && !listed.has(n.trim().toLowerCase())))];
  const fold = (title, rows) => may && rows.length ? `<details class="dl-more"><summary>${title}<span aria-hidden="true">${rows.length}</span></summary><ul class="dl-rows">${rows.join('')}</ul></details>` : '';
  const isGuest = n => guests.some(g => g.trim().toLowerCase() === n.trim().toLowerCase());
  const gap = runs.find(r => !r.name);
  return `${head}
    ${gap ? `<p class="dl-gap">Nobody leads ${dlClock(gap.start)} to ${dlUntil(gap.end)}.</p>` : ''}
    ${leads.length || guests.length ? `<ul class="dl-rows">${guests.map(n => { const p = rest.find(x => x.name === n); return row(n, p ? shift(p) : ''); }).join('')}${leads.map(p => row(p.name, shift(p))).join('')}</ul>` : '<p class="tc-none">No Team Lead is on the schedule for this part of the day.</p>'}
    ${may ? '' : `<p class="dl-note">${date > today ? 'Directors change this ahead of time. Team Leads can swap on the day.' : 'Team Leads and directors change this.'}</p>`}
    ${dlHomeHtml(date, b)}
    ${fold('A director', directors.filter(n => !isGuest(n)).map(n => row(n, '')))}
    ${fold('Someone else on shift', rest.filter(p => !isGuest(p.name)).map(p => row(p.name, shift(p))))}
    ${week}`;
}
// The lead of the daypart being set up also works a spot; one tap puts them on it.
function dlHomeHtml(date, b){
  const {dp, dpIndex} = suCurrentDaypart('foh', date), lead = dlLeadOf(date, dp.name);
  if(!suCanChooseLead() || dpIndex < b.from || dpIndex > b.to || !lead || suLeadWorkingSlot(date, dp) || dlIsOver(date, dlEnd(date, dpIndex))) return '';
  const key = suEvalKey('foh', date, dp.name), home = suPickLeadHome(dp, fohPositions[dp.name] || [], suDaypartTiming('foh', date, dpIndex).effective, s => !posAssignments[key + '||' + s], () => 0, () => 0);
  return home ? `<div class="dl-home"><span>${escapeHtml(suDisplayName(lead))} has no spot for ${escapeHtml(suShortDaypart(dp.name))} yet.</span><button type="button" class="dl-do" data-dl-home="${escapeHtml(home.slot)}" data-dl-dp="${escapeHtml(dp.name)}">Put on ${escapeHtml(home.slot)}</button></div>` : '';
}
function dlSwapHtml(){
  const s = dlSheet, b = dlBlock(s.block), first = suDisplayName(s.name), ahead = s.date > today;
  const was = dlLeadOf(s.date, (dlParts(s.date, b)[0] || fohDayparts[b.from]).name);
  return `${dlHead(`${first} leads ${dlWhen(s.date, b)}?`, `${was ? `In place of ${suDisplayName(was)}, ` : ''}${dlSpan(s.date, b)}`)}
    ${ahead ? '' : `<h4 class="tc-eye">What happened?</h4><div class="gr-pills" role="radiogroup" aria-label="What happened?">${DL_WHY.map(([k, w]) => `<button type="button" class="gr-pill${s.why === k ? ' is-on' : ''}" role="radio" aria-checked="${s.why === k}" data-dl-why="${k}">${w}</button>`).join('')}</div>
      ${s.why === 'other' ? `<input type="text" class="tc-note dl-say" id="dlNote" maxlength="200" aria-label="A few words" placeholder="A few words" value="${escapeHtml(s.note)}">` : ''}
      <p class="dl-note">Directors will see this swap, with your name and the time.</p>`}
    ${dlErr()}<div class="dl-acts"><button type="button" class="dl-btn" data-dl-back>Cancel</button><button type="button" class="dl-btn is-go" data-dl-save${(ahead || s.why) && !s.busy ? '' : ' disabled'}>${s.busy ? 'Saving…' : `Make ${escapeHtml(first)} lead`}</button></div>`;
}

// ----- the week (directors, the manager PIN) -----
function dlDay(iso){ const d = new Date(iso + 'T12:00:00'); return `${d.toLocaleDateString('en-US', {weekday: 'short'})} ${d.getDate()}`; }
function dlShort(iso){ return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric'}); }
function dlAdd(iso, n){ const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function dlNames(runs){ return runs.map(r => r.name ? suDisplayName(r.name) : 'Nobody').join(', then '); }
function dlWeekCell(day, b){
  const past = day.past, t = `data-dl-open="${b.id}" data-dl-date="${day.date}"`;
  if(!b.runs.length) return `<div class="dl-c is-none"><span>${past ? 'Not kept' : 'No schedule yet'}</span></div>`;
  const gap = b.runs.find(r => !r.name), named = b.runs.filter(r => r.name);
  if(!named.length) return past ? '<div class="dl-c is-none"><span>Nobody set</span></div>'
    : `<button type="button" class="dl-c is-gap" ${t}><b>Nobody</b><small>No Team Lead is on</small><em>Pick a lead</em></button>`;
  const sub = b.runs.length === 1 ? dlHm(b.hours.replace(' - ', ' to ')) : b.runs.slice(1).map(r => `${r.name ? suDisplayName(r.name) : 'nobody'} from ${r.from}`).join(', ');
  const inner = `<b>${escapeHtml(suDisplayName(named[0].name))}</b><small>${escapeHtml(sub)}</small>${b.assigned && !b.same ? '<i>Swapped</i>' : ''}`;
  return past ? `<div class="dl-c">${inner}</div>` : `<button type="button" class="dl-c${gap ? ' is-gap is-part' : ''}" ${t}>${inner}</button>`;
}
function dlWeekHtml(){
  const s = dlSheet, d = s.data, at = d ? d.monday : s.monday;
  const nav = `<div class="dl-nav"><button type="button" class="tc-x" data-dl-step="-7" aria-label="The week before">${DL_CHEV}</button><b>${dlShort(at)} to ${dlShort(dlAdd(at, 5))}</b><button type="button" class="tc-x is-next" data-dl-step="7" aria-label="The week after">${DL_CHEV}</button></div>`;
  const head = `${dlHead('Who leads')}${nav}`;
  if(!d) return `${head}${s.error ? `${dlErr()}<button type="button" class="tc-save" data-dl-step="0">Try again</button>` : '<p class="tc-none">One moment…</p>'}`;
  const grid = `<div class="dl-grid"><span></span>${d.days.map(x => `<b class="dl-gh${x.date === d.today ? ' is-today' : ''}">${dlDay(x.date)}</b>`).join('')}
    ${DL_BLOCKS.map((b, i) => `<div class="dl-gb"><b>${b.label}</b><small>${dlClock(dlStart(b.from))} to ${b.to === 6 ? 'close' : dlClock(dlStart(b.to + 1))}</small></div>${d.days.map(x => dlWeekCell(x, x.blocks[i])).join('')}`).join('')}</div>`;
  const turns = d.turns.length ? `<section class="dl-card"><h4 class="tc-eye">Turns in the last 4 weeks</h4>${d.turns.map(p => { const w = Math.round(100 * p.led / p.could); return `<div class="dl-turn"><span>${escapeHtml(suDisplayName(p.name))}</span><span class="hub-meter${w < 30 ? ' is-low' : ''}" style="--p:${w}" role="img" aria-label="${p.led} of ${p.could}"><i style="width:${w}%"></i><b>${p.led} of ${p.could}</b></span></div>`; }).join('')}<p class="dl-note">Led, out of the times they could have.</p></section>` : '';
  // Assigned against actual, for the parts of this week that have started.
  const due = d.days.flatMap(x => x.blocks.map(b => ({...b, date: x.date}))).filter(b => b.due && b.assigned && b.runs.length);
  const off = due.filter(b => !b.same).reverse(), same = due.length - off.length;
  const time = ms => new Date(ms).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago'}).replace(/\s?([AP])M/, (m, a) => a.toLowerCase());
  const record = !due.length ? '' : `<h3 class="dl-h">Assigned and actual</h3><div class="dl-two"><section class="dl-card">
      ${off.length ? `<table class="dl-tb"><thead><tr><th>Day</th><th>Part</th><th>Assigned</th><th>Actually led</th><th>Changed by</th><th>Why</th></tr></thead><tbody>${off.map(b => { const c = b.change || {}; return `<tr><td><b>${dlDay(b.date)}</b></td><td>${b.label}</td><td data-k="Assigned">${escapeHtml(dlNames(b.assigned))}</td><td data-k="Actually led"><b>${escapeHtml(dlNames(b.runs))}</b></td><td data-k="Changed by">${c.by ? `${escapeHtml(suDisplayName(c.by))}, ${time(c.at)}` : c.at ? time(c.at) : ''}</td><td data-k="Why">${escapeHtml([c.why, c.note].filter(Boolean).join(': '))}</td></tr>`; }).join('')}</tbody></table>` : ''}
      <p class="dl-note">${off.length ? (same ? `The other ${same} ${same === 1 ? 'was' : 'were'} led as assigned.` : '') : 'Every part of the day was led as assigned.'}</p></section>
    <section class="dl-card"><p class="dl-big"><b>${same} of ${due.length}</b> led as assigned</p><table class="dl-tb is-ppl"><thead><tr><th><span class="dl-sr">Name</span></th><th>Assigned</th><th>Led</th></tr></thead><tbody>${d.people.map(p => `<tr><td><b>${escapeHtml(suDisplayName(p.name))}</b></td><td>${p.assigned}</td><td>${p.led}</td></tr>`).join('')}</tbody></table></section></div>`;
  return `${head}<div class="dl-two">${grid}${turns}</div>${record}`;
}
async function dlLoadWeek(){
  const s = dlSheet;
  try{
    const res = await fetch(`${API_BASE}/api/leads/week?from=${s.monday}`, {credentials: 'same-origin', cache: 'no-store'});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || '');
    s.data = body; s.error = '';
  }catch(e){ s.error = (e && !/fetch|network|load failed/i.test(e.message) && e.message) || 'Couldn’t reach the server.'; }
  if(dlSheet === s) dlDraw();
}
function dlOpenWeek(date){
  const d = new Date(date + 'T12:00:00');
  dlSheet = {type: 'week', monday: dlAdd(date, -((d.getDay() + 6) % 7)), data: null, error: ''};
  dlDraw(); dlLoadWeek();
}

// ----- the overlay -----
function dlModal(){
  let el = document.getElementById('dlModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tc-overlay has-close';
    el.id = 'dlModal';
    el.innerHTML = '<div class="sheet tc-sheet" role="dialog" aria-modal="true" aria-labelledby="dlTitle"></div>';
    document.body.appendChild(el);
    el.addEventListener('input', e => { if(e.target.id === 'dlNote' && dlSheet) dlSheet.note = e.target.value; });
  }
  return el;
}
function dlDraw(){
  const el = dlSheet ? dlModal() : document.getElementById('dlModal');
  if(!el) return;
  if(!dlSheet){ el.classList.remove('active'); return; }
  const sheet = el.querySelector('.sheet'), top = sheet.dataset.type === dlSheet.type ? sheet.scrollTop : 0;
  sheet.dataset.type = dlSheet.type;
  sheet.classList.toggle('dl-wide', dlSheet.type === 'week');
  sheet.innerHTML = {block: dlBlockHtml, swap: dlSwapHtml, week: dlWeekHtml}[dlSheet.type]();
  el.classList.add('active');
  sheet.scrollTop = top;
}
function dlOpen(date, block, back){ dlSheet = {type: 'block', date, block, back: back || '', error: ''}; dlDraw(); }
function dlClose(){ dlSheet = null; dlDraw(); }

async function dlSend(path, data){
  let res, body = {};
  try{
    res = await fetch(`${API_BASE}/api/leads/${path}`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)});
    body = await res.json().catch(() => ({}));
  }catch(e){ return 'No signal. Nothing changed yet: try again.'; }
  return res.ok ? '' : body.error || 'Not saved. Try again.';
}
async function dlSave(){
  const s = dlSheet, b = dlBlock(s.block);
  if(s.busy) return;
  if(dlLooking()){ showToast('View as: a look only. Nothing changes.'); return; }
  s.busy = true; s.error = '';
  // One id a try, so a second one after a lost signal never counts twice.
  s.cid = s.cid || 'dl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  dlDraw();
  const parts = dlParts(s.date, b).map(d => d.name);
  const err = await dlSend('swap', {date: s.date, block: s.block, name: s.name, why: s.why, note: s.why === 'other' ? s.note.trim() : '', cid: s.cid});
  s.busy = false;
  if(err){ s.error = err; if(dlSheet === s) dlDraw(); else showToast(err); return; }
  if(dlSheet === s){ if(s.back === 'week') dlOpenWeek(s.date); else dlClose(); }
  showToast(`${suDisplayName(s.name)} leads ${dlWhen(s.date, b)}`);
  if(typeof hlState !== 'undefined') hlState.at = 0;
  // The server put them on Set Ups: hear it now, not at the next half-minute check.
  for(let i = 0; i < 3; i++){
    await syncState();
    if(parts.every(dp => dlLeadOf(s.date, dp).trim().toLowerCase() === s.name.trim().toLowerCase())) break;
    await new Promise(r => setTimeout(r, 1200));
  }
}

// ----- Needs you (directors) -----
async function dlGotIt(of){
  if(dlLooking()){ showToast('View as: a look only. Nothing changes.'); return; }
  dlDone.add(of);
  if(typeof nyRedraw === 'function') nyRedraw();
  const err = await dlSend('seen', {of});
  if(err){ dlDone.delete(of); showToast(err); if(typeof nyRedraw === 'function') nyRedraw(); }
  else if(typeof hlState !== 'undefined') hlState.at = 0;
}
function dlNeedsYou(){
  const d = typeof hlGet === 'function' ? hlGet() : null, list = d && Array.isArray(d.leads) ? d.leads : [];
  if(d !== dlRead){ dlRead = d; dlDone.clear(); }
  return list.filter(r => dlBlock(r.block) && !dlDone.has(r.of)).map(r => {
    const b = dlBlock(r.block), when = dlWhen(r.date, b), got = {label: 'Got it', run: () => dlGotIt(r.of)};
    const base = {label: 'Set Ups · Front', go: `lead:${r.of}`};
    if(r.kind === 'gap') return {...base, now: r.date === today, what: `Nobody leads ${when}`, meta: `No Team Lead is on ${r.from} to ${b.id === 'night' ? 'close' : r.to}`,
      acts: [{label: 'Pick a lead', run: () => dlOpen(r.date, r.block)}, got]};
    const by = suDisplayName(r.by), was = r.was ? suDisplayName(r.was) : '', at = new Date(r.at).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: 'America/Chicago'}).replace(/\s?[AP]M/, '');
    const why = r.note || r.why;
    return {...base, now: false, what: `${suDisplayName(r.name)} ${r.date < today ? 'led' : 'is leading'} ${when}${was ? `, not ${was}` : ''}`,
      meta: `Swapped by ${by} at ${at}.${why ? ` ${why}.` : ''}`, acts: [{label: 'Open Set Ups', run: () => rnOpenSetups('foh', r.date, '')}, got]};
  });
}
window.dlNeedsYou = dlNeedsYou;

document.addEventListener('click', e => {
  const q = sel => e.target.closest(sel);
  let b;
  if(e.target.id === 'dlModal' || q('[data-dl-close]')){ dlClose(); return; }
  if((b = q('[data-dl-open]'))){ dlOpen(b.dataset.dlDate, b.dataset.dlOpen, dlSheet && dlSheet.type === 'week' ? 'week' : ''); return; }
  if((b = q('[data-dl-week]'))){ dlOpenWeek(b.dataset.dlWeek); return; }
  if(!dlSheet) return;
  if((b = q('[data-dl-pick]'))){ dlSheet = {...dlSheet, type: 'swap', name: b.dataset.dlPick, why: '', note: '', cid: '', error: ''}; dlDraw(); return; }
  if((b = q('[data-dl-why]'))){ dlSheet.why = b.dataset.dlWhy; dlDraw(); return; }
  if(q('[data-dl-back]')){ dlOpen(dlSheet.date, dlSheet.block, dlSheet.back); return; }
  if(q('[data-dl-save]')){ dlSave(); return; }
  if((b = q('[data-dl-step]'))){ dlSheet = {...dlSheet, monday: dlAdd(dlSheet.monday, Number(b.dataset.dlStep)), data: null, error: ''}; dlDraw(); dlLoadWeek(); return; }
  if((b = q('[data-dl-home]'))){
    const key = suEvalKey('foh', dlSheet.date, b.dataset.dlDp), lead = dlLeadOf(dlSheet.date, b.dataset.dlDp);
    if(dlLooking() || !lead || posAssignments[key + '||' + b.dataset.dlHome]) return;
    posAssignments[key + '||' + b.dataset.dlHome] = lead;
    dlClose();
    renderAllDayparts();
    showToast(`${suDisplayName(lead)} is on ${b.dataset.dlHome}`);
    saveState();
  }
});
