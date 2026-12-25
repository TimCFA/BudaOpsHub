// ===== SET UPS: SHEET VIEW (TIM-45) =====
// The default Set Ups view reads like the Google Sheets set up: position →
// name, with arrival / departure / handoff notes and the Lead Captain — what
// a leader needs on the floor. Scores, tier colors, reasons and the coaching
// tools (Develop, Plan B, Evaluate) live behind the "Coach" switch, which
// shows the full board (setups-board.js). Fill and Refresh stay in reach;
// Print was taken out (Tim: set ups are never printed).

const SU_MODE_KEY = 'cfaBudaSetupsMode';
let suMode = 'sheet';   // 'sheet' | 'coach'
try{ if(localStorage.getItem(SU_MODE_KEY) === 'coach') suMode = 'coach'; }catch(e){}

function suSetMode(mode){
  suMode = mode === 'coach' ? 'coach' : 'sheet';
  try{ localStorage.setItem(SU_MODE_KEY, suMode); }catch(e){}
  suSheet = null;
}

// Refresh: pull the latest set up and roster from the server (storage.js
// refreshSetups) and say whether anything changed, with the time checked.
let suRefresh = {busy: false, at: 0, text: ''};
const SU_ICON_REFRESH = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 0 0-14.3-4.9L4 8"/><path d="M4 3v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16"/><path d="M20 21v-5h-5"/></svg>';

// The status line under the day strip (daypicker-and-positions.js
// renderSetupsStatus): "Mon, Oct 19", when the day's set up last changed
// (or what the last Refresh found and when), Refresh as a round icon
// button, and the Set up / Coach switch (the full site only; launch mode
// hides .su-mode).
// "10:16 PM" when it changed today, else "Oct 18": short enough for a 360px
// phone with Refresh and Set up / Coach on the same line (the full stamp is
// the title).
function suUpdatedStamp(ts){
  if(!ts) return '';
  const d = new Date(ts);
  return toLocalISODate(d) === today ? d.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}) : d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}

function suStatusHtml(dateISO){
  if(svOn()) return svStatusHtml(dateISO);     // the view for each role (setups-view.js)
  if(bdShown()) return bdStatusHtml(dateISO);  // Build (setups-build.js)
  const btn = (mode, label) => `<button type="button" class="su-mode-btn ${suMode === mode ? 'active' : ''}" aria-pressed="${suMode === mode}" data-su-mode="${mode}">${label}${esLine(label)}</button>`;
  const stamp = suUpdatedStamp(lastUpdated[dateISO]);
  const note = suRefresh.busy ? `Checking${esHtml('Checking')}`
    : suRefresh.at ? `${escapeHtml(suRefresh.text)} · ${escapeHtml(formatShortTime(suRefresh.at))}${esSpan(suRefresh.es)}`
    : stamp ? `<span class="su-status-upd-k">Updated </span>${escapeHtml(stamp)}` : '';
  return `<span class="su-status-date">${escapeHtml(suShortDate(dateISO))}</span>
    <span class="su-status-upd" role="status"${stamp ? ` title="Updated ${escapeHtml(formatLastUpdated(lastUpdated[dateISO]))}"` : ''}>${note}</span>
    <button type="button" class="su-status-refresh su-refresh-btn ${suRefresh.busy ? 'is-busy' : ''}" data-su-refresh="1" aria-label="Refresh the set up" title="Refresh" ${suRefresh.busy ? 'disabled' : ''}>${SU_ICON_REFRESH}</button>
    <div class="su-mode" role="group" aria-label="View">${btn('sheet', 'Set up')}${btn('coach', 'Coach')}</div>
    <button type="button" class="sv-build" data-sv-done="1">Done${esLine('Done')}</button>`;
}

// The set up's spots for one day, to count what a refresh changed.
function suDaySpots(date){
  const out = {};
  Object.keys(posAssignments).forEach(k => { if(k.split('||')[1] === date) out[k] = posAssignments[k]; });
  return out;
}

async function suRunRefresh(){
  if(suRefresh.busy) return;
  const date = document.getElementById('daySelect').value;
  const before = suDaySpots(date);
  suRefresh.busy = true;
  renderAllDayparts();
  let result = {ok: false, changed: false};
  try{ result = await refreshSetups(); }finally{ suRefresh.busy = false; }
  if(!result.ok){
    renderAllDayparts();
    showToast('Couldn’t reach the hub. Check the connection and try again.');
    return;
  }
  const after = suDaySpots(date);
  const moved = new Set([...Object.keys(before), ...Object.keys(after)].filter(k => before[k] !== after[k])).size;
  suRefresh.at = Date.now();
  suRefresh.text = moved ? `${moved} spot${moved === 1 ? '' : 's'} updated` : 'Up to date';
  suRefresh.es = moved ? esText('N spots updated', moved) : esText('Up to date');
  if(result.changed) suNameMap = null;
  renderAllDayparts();
  showToast(moved ? `Set up refreshed: ${moved} spot${moved === 1 ? '' : 's'} changed` : result.changed ? 'Set up refreshed' : 'Your set up is up to date');
}

// Not here yet (Tim, Oct 23 2026): today, a spot whose person comes in
// partway through its daypart shows yellow until they arrive, in the daypart
// on the clock and the ones still ahead (Tim: "highlight later dayparts too").
// → their arrival (minutes) while they're still to come, else null.
function suNotHereYet(section, date, dp, timing, names){
  if(date !== today || !timing || !names.length) return null;
  const p = suTimingFor(timing, names[0]);
  if(!p || p.arrives === null) return null;
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes() < p.arrives ? p.arrives : null;
}
// At an arrival time its yellow comes off: a look every half minute while
// Set Ups is showing. Not while a sheet or picker is open or a name is
// being dragged: a redraw would take a half-typed note's focus (the same
// check the sync uses, storage.js stateDialogOpen).
setInterval(() => {
  const view = document.getElementById('positionsView');
  if(!view || !view.classList.contains('active') || suDrag || (typeof stateDialogOpen === 'function' && stateDialogOpen())) return;
  svTick();
  const now = new Date(), mins = now.getHours() * 60 + now.getMinutes();
  if([...document.querySelectorAll('#allDayparts [data-su-arrives]')].some(el => +el.dataset.suArrives <= mins)){ renderAllDayparts(); return; }
  // A new daypart on the clock: today's cards move round so it comes first (setups-board.js).
  const sec = typeof currentPosSection !== 'undefined' ? currentPosSection : 'foh';
  const sel = document.getElementById('daySelect');
  if(sel && sel.value === today && typeof suNowDaypart !== 'undefined' && suNowDaypart[sec] && suDefaultDaypart(sec, today) !== suNowDaypart[sec]) renderAllDayparts();
}, 30000);

// Placed, but not on the schedule this daypart (suOffSchedule; Tim, Dec 7
// 2026): a red tag, with their shift under it when they're on another part
// of the day. In a hand-off, the one who isn't on is named.
function suUnschedTagHtml(x){
  const away = x.unsched;
  if(!away || !away.length) return '';
  if(away.length < x.names.length){
    const n = suDisplayName(away[0].name);
    return `<span class="su-off-tag is-unsched">${escapeHtml(n)} not scheduled${esLine('NAME not scheduled', n)}</span>`;
  }
  const shift = away[0].shift;
  const tag = shift ? `Not scheduled now${esLine('Not scheduled now')}` : `Not on the schedule${esLine('Not on the schedule')}`;
  return `<span class="su-off-tag is-unsched">${tag}</span>${shift ? `<span class="su-row-note is-unsched">Shift ${escapeHtml(shift)}${esLine('Shift TIME', shift)}</span>` : ''}`;
}

// "Josh → Lauren @ 7:30", "Avah (arrives 11:30)", "Dan (leaves 6:00)".
function suSheetNameHtml(t, brk){
  // A needed spot: its light red row and "+ Choose" (Tim, Oct 19 2026).
  if(!t.names.length) return t.needed ? `<span class="su-row-choose">+ Choose${esHtml('Choose')}</span>` : '<span class="su-row-open">—</span>';
  const who = t.names.length > 1 && t.timeNote ? suDisplayName(t.names[0]) : t.names.map(suDisplayName).join(' → ');
  const lead = t.leaderRole ? `<span class="su-row-role" title="${escapeHtml(t.leaderRole)}">${t.leaderRole === 'Team Lead' ? 'TL' : 'T'}</span>` : '';
  const note = t.timeNote ? `<span class="su-row-note ${t.timeNote.warn ? 'is-warn' : ''} ${t.timeNote.out ? 'is-out' : ''}">${t.timeNote.out ? SU_ICON_OUT : ''}${escapeHtml(t.timeNote.text)}${t.timeNote.es ? esSpan(t.timeNote.es, true) : ''}</span>` : '';
  const flag = t.flagged ? `<span class="su-row-note is-warn">needs coverage${esHtml('needs coverage')}</span>` : '';
  const brkNote = brk ? `<span class="su-row-note is-break" title="Planned 30-minute break">${SU_ICON_CUP_SM}${suClock(brk)}</span>` : '';
  // Coach: the score beside the dot, and a star on today's development pick.
  const score = suMode === 'coach' && t.cell ? `<span class="su-row-score is-${t.cell.tier.key}">${t.cell.avg.toFixed(2)}</span>` : '';
  const star = suMode === 'coach' && t.develop ? `<span class="su-row-dev" title="Develop today">${SU_ICON_STAR}</span>` : '';
  // A new hire with their trainer: the trainer's name leads, the new hire's
  // is the smaller line under it (new-hires.js; Tim, Dec 1 2026).
  if(t.trainer && t.newHire){
    const at = t.trainer.at ? `<span class="su-row-from">on ${escapeHtml(t.trainer.at)}${esSpan(esPlace(t.trainer.at))}</span>` : '';
    return `<span class="su-row-who is-trainer">${escapeHtml(suDisplayName(t.trainer.name))}<span class="su-row-role" title="${escapeHtml(t.trainer.role)}">${t.trainer.role === 'Team Lead' ? 'TL' : 'T'}</span>${at}</span>${nhTraineeLineHtml(t.names[0], t.newHire, t.planTag)}${note}${brkNote}${flag}`;
  }
  return `<span class="su-row-who">${suTierDotHtml(t)}${escapeHtml(who)}${lead}${t.newHire ? nhTagHtml(t.newHire) : ''}${t.planTag || ''}${star}${score}</span>${t.pair || ''}${note}${brkNote}${flag}`;
}

// PEA in the position they're placed in, as a dot before the name: green
// Crushing It, yellow On the Rise, red Not Yet, a hollow ring when they've
// never been rated there. Only where PEA ratings are loaded (a manager
// device); nothing for spots Levelset doesn't rate.
const SU_TIER_LABELS = {crushing: 'Crushing It', rise: 'On the Rise', notyet: 'Not Yet'};
function suTierDotHtml(t){
  if(!peaShown().rows.length || !['crushing', 'rise', 'notyet', 'unrated'].includes(t.tier)) return '';
  const where = (t.positions || []).join(' / ');
  const title = t.tier === 'unrated' ? `Not rated${where ? ` on ${where}` : ''} yet`
    : `${SU_TIER_LABELS[t.tier]}${t.cell ? ` · ${t.cell.avg.toFixed(2)}` : ''}${where ? ` on ${where}` : ''}`;
  return `<span class="su-tier-dot is-${t.tier}" role="img" aria-label="${escapeHtml(title)}" title="${escapeHtml(title)}"></span>`;
}

function suTierKeyHtml(){
  if(!peaShown().rows.length) return '';
  return `<div class="su-tier-key" aria-hidden="true"><span><i class="su-tier-dot is-crushing"></i>Crushing It${esHtml('Crushing It')}</span><span><i class="su-tier-dot is-rise"></i>On the Rise${esHtml('On the Rise')}</span><span><i class="su-tier-dot is-notyet"></i>Not Yet${esHtml('Not Yet')}</span><span><i class="su-tier-dot is-unrated"></i>Not rated${esHtml('Not rated')}</span></div>`;
}

// The open daypart card's body in the Set up view: the positions, zone by
// zone, and nothing else. Lead Captain and Fill sit on the card's banner
// (setups-board.js suDaypartCardsHtml).
function suSheetViewHtml(section, date, dp, dpIndex, m){
  // A planned break that starts during this daypart, for the row's person.
  const {startMin, endMin} = daypartTimeWindow(suDaypartsFor(section), dpIndex);
  const rowBreak = x=>{
    for(const n of x.names){
      const b = breakFor(section, date, n);
      if(b && b.start !== null && b.start >= startMin && b.start < endMin) return b.start;
    }
    return null;
  };
  // One list in the set up's priority order (the Google Sheet's). Empty spots
  // past the headcount at the bottom fold away; nothing above a filled spot
  // is ever hidden, so a skipped spot always shows.
  const lastFilled = m.tiles.reduce((n, x) => x.names.length ? x.rank : n, 0);
  // Per card: "more spots" on one open card doesn't open them on the others.
  const moreKey = 'all|' + dp.name;
  const showAll = suExpandedZones.has(moreKey);
  const upTo = showAll || !m.headcount ? m.tiles.length : Math.max(m.headcount, lastFilled);
  const shown = m.tiles.slice(0, upTo), hidden = m.tiles.slice(upTo);
  // Each row: the spot (tap to assign or open its sheet) and a pencil for a
  // note. A spot with notes shows a comment marker instead; the notes
  // themselves stay hidden until it's tapped (the note sheet lists them).
  // A name picked in the tray (setups-board.js suTrayHtml): open spots light
  // up as places to put them.
  const pick = typeof suTrayPick !== 'undefined' && suTrayPick && suTrayPick.key === m.key ? suDisplayName(suTrayPick.name) : null;
  // The spot the daypart's lead works says so (daypart-leads.js).
  const lead = section === 'foh' ? String(posAssignments[m.key + '||' + SU_LEAD_CAPTAIN] || '').trim().toLowerCase() : '';
  const rows = shown.map(x => {
    const notes = posNotesFor(m.key + '||' + x.slot);
    const target = pick && !x.names.length;
    return `
          <div class="su-rowwrap ${notes.length ? 'has-notes' : ''} ${x.coming ? 'is-coming' : ''} ${x.unsched && !x.off ? 'is-unsched' : ''}">
          <button type="button" class="su-row su-z-${suZoneKeyOf(section, x.slot)} ${x.needed ? 'is-needed' : ''} ${!x.names.length ? 'is-open' : ''} ${target ? 'is-target' : ''} ${x.coming ? 'is-coming' : ''} ${x.off ? 'is-off' : ''}" data-su-tile="${escapeHtml(x.slot)}" ${x.coming ? `data-su-arrives="${x.coming}"` : ''} aria-label="${escapeHtml(target ? `Put ${pick} in ${x.slot}` : `#${x.rank} ${x.slot}: ${x.names.length ? x.names.join(' then ') : x.needed ? 'needed' : 'open'}${x.coming ? `, not here yet, arrives ${suClock(x.coming)}` : ''}`)}">
            <span class="su-row-slot"><span class="su-row-rank">${x.rank}</span><span class="su-row-slotname">${escapeHtml(x.slot)}${esSpan(esPlace(x.slot), true)}</span></span>
            <span class="su-row-name">${target ? `<span class="su-row-put">Put ${escapeHtml(pick)} here${esLine('Put NAME here', pick)}</span>` : suSheetNameHtml(x, rowBreak(x))}${x.off && !target ? `<span class="su-off-tag">Off today${esLine('Off today')}</span>` : ''}${!x.off && !target ? suUnschedTagHtml(x) : ''}${lead && !target && x.names.some(n => n.trim().toLowerCase() === lead) ? '<span class="dl-chip">Leading</span>' : ''}</span>
          </button>
          <button type="button" class="su-row-notebtn ${notes.length ? 'has' : ''}" data-su-note="${escapeHtml(x.slot)}" aria-label="${escapeHtml(`${notes.length ? `Read ${notes.length} note${notes.length === 1 ? '' : 's'} on` : 'Add a note to'} ${x.slot}`)}" title="${notes.length ? `${notes.length} note${notes.length === 1 ? '' : 's'}` : 'Add a note'}">${notes.length ? SU_ICON_NOTE_MARK + (notes.length > 1 ? `<span class="su-row-notecount">${notes.length}</span>` : '') : SU_ICON_PENCIL}</button>
          </div>`;
  }).join('');
  const zones = `
      <section class="su-sheet-zone su-sheet-list" aria-label="Positions in priority order">
        ${rows}
        ${hidden.length ? `<button type="button" class="su-zone-more" data-su-zone-more="${escapeHtml(moreKey)}">+ ${hidden.length} more spot${hidden.length === 1 ? '' : 's'} if you have extra people${esLine('N more spots', hidden.length)}</button>` : ''}
        ${showAll && m.headcount && upTo > Math.max(m.headcount, lastFilled) ? `<button type="button" class="su-zone-more" data-su-zone-less="${escapeHtml(moreKey)}">Hide open extras${esLine('Hide open extras')}</button>` : ''}
        ${suResetsStripHtml(section, date, dp)}
      </section>`;

  return `<div class="su-sheet-table">${zones}</div>`;
}

// The planned break on a row: a small cup (a line icon, never emoji).
const SU_ICON_STAR = '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>';
const SU_ICON_CUP_SM = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><path d="M6 2v2M10 2v2M14 2v2"/></svg>';
const SU_ICON_PENCIL = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
const SU_ICON_NOTE_MARK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v12H8l-4 4z"/></svg>';
const SU_ICON_GRIP = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';
const SU_ICON_NOTE = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 4h16v12H8l-4 4z"/></svg>';

function suNoteStampHtml(n){
  const mine = n.by === getInitials();
  return `<span class="su-note-stamp ${mine ? 'is-mine' : ''}" title="${escapeHtml(`${n.by}, ${formatShortTime(n.ts)}`)}">${escapeHtml(n.by)} · ${escapeHtml(formatShortTime(n.ts))}</span>`;
}


// The Resets strip on a FOH card whose daypart carries a handoff (Lunch →
// Mid sits on the Transition card): every zone with its owners from the
// positions, a zone nobody owns in red with Pick. Tap a zone to hand it off.
// It's a drop-down, closed to start so it takes little room; the header
// still says how many zones nobody owns. Open or closed is remembered on the
// device.
const SU_RESETS_OPEN_KEY = 'cfaBudaResetsOpen';
let suResetsOpen = false;
try{ suResetsOpen = localStorage.getItem(SU_RESETS_OPEN_KEY) === '1'; }catch(e){}
function suToggleResets(){
  suResetsOpen = !suResetsOpen;
  try{ localStorage.setItem(SU_RESETS_OPEN_KEY, suResetsOpen ? '1' : '0'); }catch(e){}
}
function suResetsStripHtml(section, date, dp){
  if(section !== 'foh') return '';
  const handoff = zrHandoffForDaypart(dp.name);
  if(!handoff) return '';
  const {title} = zrHandoffParts(handoff.name);
  const rows = ALL_ZONE_NAMES.map(zone => {
    const o = zrZoneOwners(date, handoff.name, zone);
    const none = !o.all.length;
    const names = o.all.slice(0, 2).map(suDisplayName).map(escapeHtml).join(', ') + (o.all.length > 2 ? ` +${o.all.length - 2}` : '');
    return `<button type="button" class="su-reset ${none ? 'is-none' : ''}" data-su-reset="${escapeHtml(zone)}">
        <span class="su-reset-icon">${ZONE_ICONS[zone] || ''}</span>
        <span class="su-reset-zone">${escapeHtml(zone)}</span>
        ${none ? '<span class="su-reset-pick">+ Pick</span>' : `<span class="su-reset-who">${names}${o.added.length ? '<i>handed off</i>' : ''}</span>`}
      </button>`;
  }).join('');
  const unowned = zrUnownedZones(date, handoff.name).length;
  const open = suResetsOpen;
  return `
      <section class="su-resets ${open ? 'is-open' : ''}" aria-label="Zone resets">
        <button type="button" class="su-resets-head" data-su-resets-toggle="1" aria-expanded="${open}">
          <h3>Resets</h3><span>${escapeHtml(title)} handoff</span>${unowned ? `<em>${unowned} unowned</em>` : '<em class="is-ok">all owned</em>'}
          <span class="su-resets-chev" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span>
        </button>
        ${open ? `<div class="su-resets-body">${rows}</div>` : ''}
      </section>`;
}

// The note sheet for a spot: the notes so far (yours can be removed), and a
// new one signed with your initials and the time. No initials, no note.
let suNoteDraft = {key: '', text: ''};
function suNoteSheetHtml(section, date, dp, m, slot){
  const t = m.tiles.find(x => x.slot === slot);
  const key = m.key + '||' + slot;
  const notes = posNotesFor(key);
  const ini = getInitials();
  const draft = suNoteDraft.key === key ? suNoteDraft.text : '';
  const list = notes.length ? `<div class="su-notes">${notes.map((n, i) => `<div class="su-notes-item"><div>${escapeHtml(n.text)}<div class="su-notes-meta">${suNoteStampHtml(n)} today${esHtml('today')}</div></div>${n.by === ini ? `<button type="button" class="su-notes-rm" data-su-note-rm="${i}">Remove${esLine('Remove')}</button>` : ''}</div>`).join('')}</div>` : `<p class="su-notes-empty">No notes on this spot yet.${esLine('No notes on this spot yet.')}</p>`;
  const who = t && t.names.length ? t.names.map(suDisplayName).join(' → ') : 'Open';
  const body = `
    <div class="su-notes-who">${escapeHtml(suShortDaypart(dp.name))} · ${escapeHtml(who)}</div>
    ${list}
    <textarea id="suNoteText" class="su-notes-text" rows="3" maxlength="500" placeholder="Something the next person needs to know${section === 'boh' ? ` / ${escapeHtml(esText('Something the next person needs to know'))}` : ''}">${escapeHtml(draft)}</textarea>
    <div class="su-notes-sign">${ini ? `Signed <b>${escapeHtml(ini)}</b> at ${escapeHtml(formatShortTime(Date.now()))}${esHtml('Signed')}` : `Sign in (top right) to sign a note${esLine('Sign in (top right) to sign a note')}`}</div>
    <div class="su-person-actions">
      <button type="button" class="su-btn-line" data-su-close-sheet="1">Cancel${esLine('Cancel')}</button>
      ${ini ? `<button type="button" class="su-btn-dark" data-su-note-save="1">Add note${esLine('Add note')}</button>` : `<button type="button" class="su-btn-dark" data-su-note-initials="1">Sign in${esLine('Sign in')}</button>`}
    </div>`;
  return suSheetFrame(`Note · ${slot}`, body);
}

// A filled row's sheet, in the hub's one language for a sheet (Tim, Dec 1
// 2026: "higher quality and similar ui to other features on the site"): the
// person leads (initials, the name in the display face, the spot as a small
// label over it), then a small-caps label per section, what you can do as
// tiles with an icon each (as Off the roster's reasons are), and scores as
// one row that opens them. No scores here (those are in Coach).
const SP_SVG = d => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SP_ICON = {
  change: SP_SVG('<path d="M4 8h14l-3.5-3.5"/><path d="M20 16H6l3.5 3.5"/>'),
  handoff: SP_SVG('<circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="12" r="2.6"/><path d="M10.5 12h3"/><path d="M12.5 10l2 2-2 2"/>'),
  note: SP_SVG('<path d="M4 4h16v12H8l-4 4z"/><path d="M8.5 9h7"/>'),
  clear: SP_SVG('<circle cx="12" cy="12" r="8.5"/><path d="M9 9l6 6M15 9l-6 6"/>'),
  scores: SP_SVG('<path d="M5 20V11"/><path d="M12 20V5"/><path d="M19 20v-6"/>'),
  chev: SP_SVG('<path d="M9 6l6 6-6 6"/>')
};
function suRowSheetHtml(section, date, dp, m, slot){
  const t = m.tiles.find(x => x.slot === slot);
  if(!t || !t.names.length) return '';
  const strength = peaStrengthByPerson();
  const ini = n => typeof rnInitials === 'function' ? rnInitials(n) : suInitials(n);
  const meta = n => {
    const p = suTimingFor(m.timing, n);
    const when = p ? `${suClock(p.from)}–${suClock(p.to)}` : '';
    const role = suLeaderRole(section, date, n, strength);
    const en = [when && `here ${when}`, role].filter(Boolean).join(' · ') || 'on the roster';
    const es = [when && `${esText('here')} ${when}`, role && esText(role)].filter(Boolean).join(' · ') || esText('on the roster');
    return `${escapeHtml(en)}${esSpan(es)}`;
  };
  const tag = n => { const nh = typeof nhNewHireOn === 'function' ? nhNewHireOn(section, date, n) : null; return (nh ? nhTagHtml(nh) : '') + (typeof nhPlanTagHtml === 'function' ? nhPlanTagHtml(section, date, n, t.slot, 'pick') : ''); };
  const first = t.names[0];
  const head = `<div class="sp-head">
      <span class="ro-initials" aria-hidden="true">${escapeHtml(ini(first))}</span>
      <div class="sp-head-main">
        <span class="sp-eyebrow">${escapeHtml(slot)} · #${t.rank}</span>
        <h2 class="sp-name">${escapeHtml(first)}${tag(first)}</h2>
        <div class="sp-meta">${meta(first)}</div>
      </div>
    </div>`;
  // A handoff: who takes the spot next.
  const then = t.names.slice(1).map(n => `<div class="sp-then">
      <span class="ro-initials is-sm" aria-hidden="true">${escapeHtml(ini(n))}</span>
      <div class="sp-head-main"><span class="sp-eyebrow">Then${esSpan(esText('Then'))}</span><div class="sp-then-name">${escapeHtml(n)}${tag(n)}</div><div class="sp-meta">${meta(n)}</div></div>
    </div>`).join('');
  const dpIndex = suDaypartsFor(section).findIndex(d => d.name === dp.name);
  const pair = typeof nhPairSheetHtml === 'function' ? (nhPairSheetHtml(section, date, dpIndex, t.names[0], slot) || nhTrainerSheetHtml(section, date, dpIndex, t.names[0])) : '';
  const act = (attr, icon, label, hint, tone) => `<button type="button" class="sp-act ${tone ? 'is-' + tone : ''}" ${attr}="${escapeHtml(slot)}">
      <span class="sp-act-icon">${SP_ICON[icon]}</span>
      <span class="sp-act-text"><b>${label}${esSpan(esText(label))}</b><small>${hint}${esSpan(esText(hint))}</small></span></button>`;
  const body = `
    ${then}
    ${pair}
    <span class="sp-eyebrow sp-sec">This spot${esSpan(esText('This spot'))}</span>
    <div class="sp-acts">
      ${act('data-su-change', 'change', 'Change', 'Put someone else here')}
      ${act('data-su-handoff', 'handoff', 'Hand off', 'Split it mid-shift')}
      ${act('data-su-note', 'note', 'Note', 'For the next person')}
      ${act('data-su-unassign', 'clear', 'Clear', 'Empty this spot', 'bad')}
    </div>
    <button type="button" class="sp-link" data-su-scores="${escapeHtml(slot)}"><span class="sp-act-icon">${SP_ICON.scores}</span><span class="sp-link-text">Scores and Plan B${esSpan(esText('Scores and Plan B'))}</span>${SP_ICON.chev}</button>
    <p class="su-drag-tip">${SU_ICON_GRIP}<span>Hold a name and drag it to another spot to move, or onto someone to trade.${esLine('Drag tip')}</span></p>`;
  return suSheetFrame(`${slot} · #${t.rank}`, body, head);
}

// The status line's Set up / Coach switch and Refresh (outside the board).
document.getElementById('daySelectedInfo').addEventListener('click', e=>{
  const mode = e.target.closest('[data-su-mode]');
  if(mode){ suSetMode(mode.dataset.suMode); renderAllDayparts(); return; }
  if(e.target.closest('[data-su-refresh]')) suRunRefresh();
});

document.getElementById('allDayparts').addEventListener('click', e=>{
  // A new hire's trainer, on the spot's sheet (new-hires.js).
  if(typeof nhPairClick === 'function' && nhPairClick(e)) return;
  // Scores and Plan B for one spot open on the spot's sheet, in place: the
  // page stays in Set up (it used to switch the device to Coach for good).
  const scores = e.target.closest('[data-su-scores]');
  if(scores){
    e.stopPropagation();
    suSheet = {kind: 'person', slot: scores.dataset.suScores};
    renderAllDayparts();
    return;
  }
  if(e.target.closest('[data-su-refresh]')){ e.stopPropagation(); suRunRefresh(); return; }
  const clear = e.target.closest('[data-su-unassign]');
  if(clear){
    e.stopPropagation();
    const date = document.getElementById('daySelect').value;
    const {dp} = suCurrentDaypart(currentPosSection, date);
    const k = suEvalKey(currentPosSection, date, dp.name) + '||' + clear.dataset.suUnassign;
    const was = suSplitNames(posAssignments[k]);
    delete posAssignments[k];
    delete posVacancyFlags[k];
    const ended = nhEndPairing(currentPosSection, date, dp.name, was);   // off the spot, off the pairing
    touchLastUpdated(date);
    suSheet = null;
    renderAllDayparts();
    showToast(`Spot cleared${nhEndedText(ended, was)}`);
    saveState();
  }
}, true);
