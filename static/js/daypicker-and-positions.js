// Set Ups' day strip is renderSetupsDayPicker below. (The generic
// renderDayPicker that once drew the other tabs' pickers had no callers
// left and went in Oct 2026.)
// Set Ups' day line is the status row now (renderSetupsStatus), which
// renderAllDayparts redraws itself; the Safe Count and roster import pages
// still call this for it after a change.
function updateSelectedDayInfo(selectId, infoContainerId, skipDate){
  if(infoContainerId === 'daySelectedInfo'){ renderSetupsStatus(); return; }
  const dateISO = document.getElementById(selectId).value;
  const el = document.getElementById(infoContainerId);
  if(!dateISO){ el.innerHTML = ''; return; }
  const stamp = lastUpdated[dateISO] ? formatLastUpdated(lastUpdated[dateISO]) : '';
  const dateHtml = skipDate ? '' : `<span class="day-info-date">${formatVerboseDate(dateISO)}</span>`;
  el.innerHTML = `${dateHtml}${stamp ? `<span class="day-info-updated">Updated ${stamp}</span>` : ''}`;
}

// ===== SET UPS WEEK NAVIGATION =====
let setupsWeekOffset = 0;

function getSetupsWeekStartDate(offsetWeeks){
  const now = new Date();
  const dow = now.getDay();
  const diffToMonday = (dow === 0) ? 1 : (1 - dow);
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + diffToMonday + offsetWeeks * 7);
}

function getSetupsWeekDays(offsetWeeks){
  const monday = getSetupsWeekStartDate(offsetWeeks);
  return WEEKDAY_NAMES.map((name, i)=>{
    const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const iso = toLocalISODate(d);
    const shortDate = d.toLocaleDateString('en-US', {month: 'numeric', day: 'numeric'});
    return {weekday: name, date: iso, label: name.slice(0, 3) + ' ' + shortDate, dayNum: d.getDate()};
  });
}

// The day for the status line: "Mon, Oct 19".
function suShortDate(iso){
  return new Date(iso + 'T00:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
}

function pickDefaultSetupsDay(days, previousValue){
  if(days.some(d => d.date === previousValue)) return previousValue;
  if(setupsWeekOffset !== 0) return days.length ? days[0].date : '';
  if(days.some(d => d.date === today)) return today;
  return days.length ? days[0].date : '';
}

function formatWeekRangeLabel(days){
  const fmt = iso => {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString('en-US', {month: 'numeric', day: 'numeric'});
  };
  return fmt(days[0].date) + '-' + fmt(days[days.length - 1].date);
}

// The arrows move a week; their titles say which week is on screen.
function updateSetupsPrevBtn(days){
  const range = formatWeekRangeLabel(days);
  const prev = document.getElementById('setupsPrevWeekBtn'), next = document.getElementById('setupsNextWeekBtn');
  if(prev) prev.title = `Previous week (showing ${range})`;
  if(next) next.title = `Next week (showing ${range})`;
}

function renderSetupsDayPicker(onSelect){
  const days = getSetupsWeekDays(setupsWeekOffset);
  const picker = document.getElementById('dayPicker');
  const select = document.getElementById('daySelect');
  const targetValue = pickDefaultSetupsDay(days, select.value);
  
  updateSetupsPrevBtn(days);
  
  // Two-line tiles: the weekday over the day of the month; today outlined,
  // the chosen day filled.
  picker.innerHTML = days.map(d=>`<button type="button" class="day-pill ${d.date === targetValue ? 'active' : ''} ${d.date === today ? 'is-today' : ''}" data-date="${d.date}" aria-pressed="${d.date === targetValue}" aria-label="${escapeHtml(d.weekday)} ${d.dayNum}"><small>${d.label.slice(0, 3)}</small><b>${d.dayNum}</b></button>`).join('');
  select.innerHTML = '<option value="">Choose a day</option>' + days.map(d=>`<option value="${d.date}">${d.weekday}</option>`).join('');
  select.value = targetValue;

  picker.querySelectorAll('.day-pill').forEach(pill=>{
    pill.addEventListener('click', ()=>{
      picker.querySelectorAll('.day-pill').forEach(p=>{ p.classList.remove('active'); p.setAttribute('aria-pressed', 'false'); });
      pill.classList.add('active');
      pill.setAttribute('aria-pressed', 'true');
      select.value = pill.dataset.date;
      onSelect();
    });
  });
  const active = picker.querySelector('.day-pill.active');
  if(active && active.scrollIntoView) active.scrollIntoView({block: 'nearest', inline: 'nearest'});
}

// The status line under the strip: the day, when its set up last changed
// (or what the last Refresh found), Refresh, and the Set up / Coach switch.
function renderSetupsStatus(){
  const el = document.getElementById('daySelectedInfo');
  if(!el) return;
  const dateISO = document.getElementById('daySelect').value;
  el.innerHTML = dateISO && typeof suStatusHtml === 'function' ? suStatusHtml(dateISO) : '';
}

function setSetupsWeekOffset(offset){
  setupsWeekOffset = offset;
  renderSetupsDayPicker(()=>{ renderAllDayparts(); });
  renderAllDayparts();
}

document.getElementById('setupsPrevWeekBtn').addEventListener('click', ()=>{
  setSetupsWeekOffset(setupsWeekOffset - 1);
});
document.getElementById('setupsNextWeekBtn').addEventListener('click', ()=>{
  setSetupsWeekOffset(setupsWeekOffset + 1);
});

function parseShiftTimeToMinutes(str){
  if(!str) return null;
  const m = String(str).trim().toLowerCase().match(/^(\d{1,2}):(\d{2})\s*([ap])/);
  if(!m) return null;
  let hour = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if(m[3] === 'a'){
    if(hour === 12) hour = 0;
  } else {
    if(hour !== 12) hour += 12;
  }
  return hour * 60 + min;
}

function parseDaypartTimeToMinutes(str){
  const parts = String(str).split(':').map(Number);
  return parts[0] * 60 + (parts[1] || 0);
}

function daypartTimeWindow(dayparts, index){
  const startMin = parseDaypartTimeToMinutes(dayparts[index].time);
  const endMin = (index + 1 < dayparts.length)
    ? parseDaypartTimeToMinutes(dayparts[index + 1].time)
    : startMin + 120;
  return {startMin, endMin};
}

// "5:30a - 1:30p", or each block of a split shift.
function rosterTimeText(p){
  return (p.blocks && p.blocks.length > 1 ? p.blocks : [p]).map(b => `${b.start} - ${b.end}`).join(', ');
}

// Does this roster entry work any part of [startMin, endMin)? A split shift
// counts only its on-floor blocks. A shift ending at or after midnight
// ("4:00p - 12:00a") runs past the end of the day, not backwards.
function rosterOverlaps(p, startMin, endMin){
  return (p.blocks && p.blocks.length ? p.blocks : [p]).some(b=>{
    const s = parseShiftTimeToMinutes(b.start);
    let e = parseShiftTimeToMinutes(b.end);
    if(s === null || e === null) return true;
    if(e <= s) e += 1440;
    return s < endMin && e > startMin;
  });
}

// People on the roster whose shift overlaps this daypart — the people
// available to be assigned a position.
// Who's on the schedule in a daypart, on a side: the side asked about, not
// the one the Set Ups page shows (Home's Right Now asks about both; Tim,
// Oct 20 2026: it counted FOH people against BOH positions).
function availableForDaypart(dayName, dpIndex, dayparts, side){
  const roster = (side || currentPosSection) === 'foh' ? fohRoster : bohRoster;
  const dayRoster = roster[dayName] || [];
  const {startMin, endMin} = daypartTimeWindow(dayparts, dpIndex);
  return dayRoster.filter(p => rosterOverlaps(p, startMin, endMin) && !rosterBrief(p, startMin, endMin));
}

// In a daypart for under an hour (leaving Mid at 2:30, arriving at 4:30):
// not someone to place there (Tim, Dec 4 2026: "if they work less than an
// hour than we don't need to include them"). In a daypart of an hour or
// less (Transition), under half of it. They still show under "also on
// today's roster" in the picker, so a leader can place them.
const ROSTER_BRIEF_MIN = 60;
function rosterBrief(p, startMin, endMin){
  const mins = (p.blocks && p.blocks.length ? p.blocks : [p]).reduce((sum, b)=>{
    const s = parseShiftTimeToMinutes(b.start);
    let e = parseShiftTimeToMinutes(b.end);
    if(s === null || e === null) return sum + (endMin - startMin);
    if(e <= s) e += 1440;
    return sum + Math.max(0, Math.min(e, endMin) - Math.max(s, startMin));
  }, 0);
  return mins < Math.min(ROSTER_BRIEF_MIN, (endMin - startMin) / 2);
}

// Everyone holding a position in this daypart, including both names of a
// split ("John/Bill") handoff, lowercased for matching against the roster.
function assignedNamesForDaypart(dayName, dpName){
  const prefix = currentPosSection + '||' + dayName + '||' + dpName + '||';
  const names = new Set();
  Object.keys(posAssignments).forEach(k=>{
    if(k.startsWith(prefix) && posAssignments[k]){
      posAssignments[k].split('/').map(n => n.trim().toLowerCase()).filter(Boolean).forEach(n => names.add(n));
    }
  });
  return names;
}

function renderPositionsTab(){
  renderSetupsDayPicker(()=>{ renderAllDayparts(); });
  renderAllDayparts();
}

function renderAllDayparts(){
  const dayName = document.getElementById('daySelect').value;
  renderSetupsStatus();
  if(!dayName){
    document.getElementById('daypartContainer').style.display = 'none';
    document.getElementById('rosterContainer').style.display = 'none';
    return;
  }

  document.getElementById('daypartContainer').style.display = 'block';
  document.getElementById('rosterContainer').style.display = 'block';
  // The view for each role (setups-view.js), or the day's cards in Build
  // (setups-board.js); the row of dayparts and an open sheet keep their place.
  const was = svBefore();
  document.getElementById('allDayparts').innerHTML = renderSetupsBoard(dayName);
  svAfter(was);
  renderRoster();
  // The daypart that opened by itself (the one on the clock) comes into
  // view under the strip, once, when it sits below the fold.
  if(typeof suAutoOpened !== 'undefined' && suAutoOpened){
    const name = suAutoOpened; suAutoOpened = '';
    const card = [...document.querySelectorAll('#allDayparts [data-su-card]')].find(c => c.dataset.suCard === name);
    if(card && card.getBoundingClientRect().top > window.innerHeight - 220) card.scrollIntoView({block: 'start'});
  }
}

let currentPosKey = '';
let currentPosName = '';

// The picker: one bottom sheet for a spot. Names come best fit first for
// the spot's position (PEA tier dot and average beside each), with the
// people still free above anyone already working elsewhere. Picking an
// open spot moves straight on to the next open one, so a daypart fills in
// one pass; "Change person" on a filled spot just picks and closes.
let suPickNext = [];        // open spots after this one, in priority order
let suPickPrev = null;      // the spot before this one in priority order (filled or not), for stepping back
let suPickWasOpen = false;  // the spot was empty when the picker opened
let suPickShowOthers = false; // the "also on today's roster" list is open
let suPickMoveFrom = null;  // {name, key}: picking someone placed elsewhere in this daypart moves them
window.openPosModal = function(key, pos, daypart, note){
  // Sign-in required: Team Leads fill Set Ups (sign-in.js).
  if(typeof siMayChange === 'function' && !siMayChange('posAssignments')){ siOpen(siWhy(['posAssignments'])); return; }
  currentPosKey = key;
  currentPosName = pos;
  const slotRank = (setupsSlotsFor(daypart).indexOf(pos) + 1) || null;
  document.getElementById('posModalTitle').textContent = `${suShortDaypart(daypart)}${slotRank ? ` · #${slotRank}` : ''}`;
  document.getElementById('posModalPos').innerHTML = escapeHtml(pos) + esSpan(esPlace(pos), true);
  const search = document.getElementById('posModalSearch');
  search.value = '';
  const noteEl = document.getElementById('posModalNote');
  noteEl.textContent = note || '';
  noteEl.hidden = !note;
  suPickWasOpen = !posAssignments[key];
  suPickShowOthers = false;
  suPickMoveFrom = null;
  
  const dayName = document.getElementById('daySelect').value;
  const roster = currentPosSection === 'foh' ? fohRoster : bohRoster;
  const dayRoster = roster[dayName] || [];
  
  const dayparts = currentPosSection === 'foh' ? fohDayparts : bohDayparts;
  const dpIndex = dayparts.findIndex(d => d.name === daypart);
  
  let eligible = dayRoster;
  if(dpIndex !== -1){
    const {startMin, endMin} = daypartTimeWindow(dayparts, dpIndex);
    eligible = dayRoster.filter(p => rosterOverlaps(p, startMin, endMin) && !rosterBrief(p, startMin, endMin));
  }
  
  // Exclusive assignment: exclude anyone already placed in a DIFFERENT position
  // within this same daypart. (The "Find Coverage" split flow deliberately does
  // NOT apply this filter — see openVacancyModal below.)
  // Only the LAST name in a split assignment counts as "still working" this
  // position — the first name has handed off and becomes eligible for a
  // different position again (e.g. John hands Drinks 1 to Bill at 11:30,
  // John is now free to be assigned to OMD 1). Unless the hand-off was
  // their shift ending: they've gone home, so they stay off the list
  // (suHeldBy; Tim, Dec 4 2026).
  const daypartPrefix = currentPosSection + '||' + dayName + '||' + daypart + '||';
  const heldTiming = dpIndex !== -1 ? suDaypartTiming(currentPosSection, dayName, dpIndex) : null;
  const takenElsewhere = new Set();
  Object.keys(posAssignments).forEach(k=>{
    // The Lead Captain also works a spot, so that key doesn't count.
    if(k !== key && k.startsWith(daypartPrefix) && posAssignments[k] && !k.endsWith('||' + SU_LEAD_CAPTAIN)){
      const names = posAssignments[k].split('/').map(n => n.trim()).filter(Boolean);
      suHeldBy(heldTiming, names).forEach(n => takenElsewhere.add(n));
    }
  });
  eligible = eligible.filter(p => !takenElsewhere.has(p.name));
  // A trainer with their new hire is on the new hire's spot (new-hires.js),
  // so they aren't free for another one (Tim, Dec 17 2026: Leland, paired
  // with Samuel, was still offered for other spots). They show under "Also
  // on today's roster" as training, and picking them there asks first.
  const training = dpIndex !== -1 && typeof nhShadowingWho === 'function' ? nhShadowingWho(currentPosSection, dayName, dpIndex, daypartPrefix.slice(0, -2)) : [];
  const trainingOf = p => training.find(w => nhSame(w.name, p.name));
  eligible = eligible.filter(p => !trainingOf(p));

  // Everyone else working today, and why they aren't in the list above: in
  // another spot this daypart (picking them moves them), hours outside this
  // daypart, or on the other side's roster. Shown under the list (and by a
  // search), so a leader can always place someone on the roster (Tim, Oct
  // 2026: a swapped-in Team Leader couldn't be found).
  const placedKeyOf = {};
  Object.keys(posAssignments).forEach(k=>{
    if(k !== key && k.startsWith(daypartPrefix) && posAssignments[k] && !k.endsWith('||' + SU_LEAD_CAPTAIN)){
      const names = posAssignments[k].split('/').map(n => n.trim());
      placedKeyOf[names[names.length - 1].toLowerCase()] = k;
    }
  });
  const listed = new Set(eligible.map(p => p.name.toLowerCase()));
  const others = [];
  const otherSide = currentPosSection === 'foh' ? 'boh' : 'foh';
  [[dayRoster, null], [(otherSide === 'foh' ? fohRoster : bohRoster)[dayName] || [], otherSide]].forEach(([list, side]) => list.forEach(p=>{
    const lo = p.name.toLowerCase();
    if(listed.has(lo)) return;
    listed.add(lo);
    const at = placedKeyOf[lo];
    const time = rosterTimeText(p);
    const tw = !side && trainingOf(p);
    if(tw){
      const who = tw.trainees.map(t => t.name.split(/\s+/)[0]).join(', ');
      const spot = tw.trainees[0].slot;
      others.push({name: p.name, why: `training ${who} · ${spot}`, es: `${esText('training NAME', who)} · ${esPlace(spot) || spot}`, training: tw});
      return;
    }
    others.push(at
      ? {name: p.name, why: `at ${at.split('||')[3]} now`, es: esText('at SPOT now', esPlace(at.split('||')[3]) || at.split('||')[3]), from: at}
      : side
        ? {name: p.name, why: `on the ${side.toUpperCase()} roster · ${time}`, es: `${esText('on the SIDE roster', side.toUpperCase())} · ${time}`}
        : {name: p.name, why: `works ${time}`, es: `${esText('works')} ${time}`});
  }));
  window.currentPosModalOthers = others;
  
  const currentlyAssigned = posAssignments[key];
  if(currentlyAssigned && !eligible.some(p=>p.name === currentlyAssigned)){
    eligible = [{name: currentlyAssigned, offShift: true}, ...eligible];
  }

  // When each person is actually here during this daypart: "arrives at
  // 11:30" for a shift that starts after it does, "leaves at 1:30" for one
  // that ends before it's over.
  const timing = dpIndex !== -1 ? suDaypartTiming(currentPosSection, dayName, dpIndex) : null;
  const whenParts = name => {
    const t = timing ? suTimingFor(timing, name) : null;
    if(!t) return [];
    const parts = [];
    if(t.arrives !== null) parts.push({kind: 'arrives', text: `arrives at ${suClock(t.arrives)}`, es: `${esText('arrives at')} ${suClock(t.arrives)}`});
    if(t.leaves !== null) parts.push({kind: 'leaves', text: `leaves at ${suClock(t.leaves)}`, es: `${esText('leaves at')} ${suClock(t.leaves)}`});
    else if(t.out !== null && t.out !== undefined) parts.push({kind: 'out', text: `leaves at ${suClock(t.out)}`, es: `${esText('leaves at')} ${suClock(t.out)}`});
    return parts;
  };
  // Fit for this spot: the PEA tier on the spot's position(s), best first;
  // unrated after rated; an off-shift current holder stays on top.
  const positions = peaPositionsForSlot(currentPosSection, pos);
  const strength = peaStrengthByPerson();
  const peaNames = Object.keys(strength);
  const order = {crushing: 0, rise: 1, notyet: 2, unrated: 3, na: 4};
  eligible = eligible.map(p => {
    const peaName = peaNames.length ? peaMatchName(p.name, peaNames) : null;
    const person = peaName ? strength[peaName] : null;
    const cell = person ? positions.map(x => person.positions[x]).filter(Boolean).sort((a, b) => b.avg - a.avg)[0] || null : null;
    const tier = !positions.length ? 'na' : cell ? cell.tier.key : 'unrated';
    return {...p, tier, avg: cell ? cell.avg : null, tierLabel: cell ? cell.tier.label : (positions.length ? 'Not rated here' : ''), current: p.name === currentlyAssigned, when: p.offShift ? [] : whenParts(p.name)};
  }).sort((a, b) => (b.offShift ? 1 : 0) - (a.offShift ? 1 : 0) || order[a.tier] - order[b.tier] || (b.avg || 0) - (a.avg || 0) || a.name.localeCompare(b.name));

  // The open spots after this one, for "next".
  const dpObj = dayparts[dpIndex];
  let m = null;
  try{ m = dpObj ? suDaypartModel(currentPosSection, dayName, dpObj, dpIndex) : null; }catch(e){ m = null; }
  const openSlots = m ? m.tiles.filter(t => t.needed && t.slot !== pos).map(t => t.slot) : [];
  const after = openSlots.filter(s => setupsSlotsFor(daypart).indexOf(s) > setupsSlotsFor(daypart).indexOf(pos));
  suPickNext = after.length ? after : openSlots;
  const left = document.getElementById('posModalLeft');
  const nextBtn = document.getElementById('posModalNext');
  const stillOpen = openSlots.length + (suPickWasOpen ? 1 : 0);
  left.innerHTML = stillOpen ? `${stillOpen} left${esLine('N left', stillOpen)}` : `All filled${esLine('All filled')}`;
  left.title = stillOpen ? `${stillOpen} spot${stillOpen === 1 ? '' : 's'} left in ${suShortDaypart(daypart)}` : `Every spot in ${suShortDaypart(daypart)} is filled`;
  nextBtn.hidden = !suPickNext.length;
  nextBtn.dataset.daypart = daypart;
  // Step back to the spot before this one (filled or not), e.g. to split
  // the spot just filled.
  const slots = setupsSlotsFor(daypart);
  const here = slots.indexOf(pos);
  suPickPrev = here > 0 ? slots[here - 1] : null;
  const prevBtn = document.getElementById('posModalPrev');
  prevBtn.hidden = !suPickPrev;
  prevBtn.title = suPickPrev ? `Back to ${suPickPrev}` : '';

  window.currentPosModalEligible = eligible;
  renderPosOptionList(eligible);
  const modal = document.getElementById('posModal');
  modal.classList.add('active');
  modal.querySelector('.pos-option-list').scrollTop = 0;
  if(window.matchMedia && window.matchMedia('(pointer: fine)').matches) search.focus();
};

function renderPosOptionList(eligible, filterText){
  const container = document.getElementById('posModalOptions');
  const q = (filterText || '').trim().toLowerCase();
  const filtered = q ? eligible.filter(p => p.name.toLowerCase().includes(q)) : eligible;
  const others = (window.currentPosModalOthers || []).filter(p => !q || p.name.toLowerCase().includes(q));
  const hasPea = peaShown().rows.length > 0;
  let html = '';
  if(!filtered.length && !others.length){
    const empty = q ? 'No one by that name on today’s roster' : 'Nobody on the roster is free for this daypart';
    html += `<div class="pos-option-empty">${empty}${esLine(empty)}</div>`;
    if(q) html += `<div class="pos-option-empty pos-option-hint">Add them with Add a team member, under the roster.${esLine('Add them with Add a team member, under the roster.')}</div>`;
  } else if(!filtered.length){
    const empty = q ? 'No one by that name free for this daypart' : 'Nobody on the roster is free for this daypart';
    html += `<div class="pos-option-empty">${empty}${esLine(empty)}</div>`;
  } else {
    html += filtered.map(p => {
      const dot = hasPea && p.tier !== 'na' ? `<span class="su-tier-dot is-${p.tier}" aria-hidden="true"></span>` : '';
      const fit = p.offShift ? 'off shift now' : hasPea && p.tierLabel ? `${p.tierLabel}${p.avg != null ? ` · ${p.avg.toFixed(2)}` : ''}` : '';
      const sub = [fit, p.current ? 'here now' : ''].filter(Boolean).join(' · ');
      const subEs = [p.offShift ? esText('off shift now') : '', p.current ? esText('here now') : ''].filter(Boolean).join(' · ');
      const when = (p.when || []).map(w => `<span class="pos-option-when is-${w.kind}">${w.kind === 'out' ? SU_ICON_OUT : ''}${escapeHtml(w.text)}${esSpan(w.es)}</span>`).join('');
      return `<button type="button" class="pos-option ${p.current ? 'is-current' : ''} ${when ? 'has-when' : ''}" data-pos-pick="${escapeHtml(p.name)}">
          <span class="pos-option-who">${dot}<span class="pos-option-name">${escapeHtml(p.name)}</span>${typeof nhNewHireOn === 'function' ? nhTagHtml(nhNewHireOn(currentPosSection, document.getElementById('daySelect').value, p.name)) : ''}${typeof nhPlanTagHtml === 'function' ? nhPlanTagHtml(currentPosSection, document.getElementById('daySelect').value, p.name, currentPosName, 'pick') : ''}${when ? `<span class="pos-option-whens">${when}</span>` : ''}</span>
          ${sub ? `<span class="pos-option-tag">${escapeHtml(sub)}${esSpan(subEs)}</span>` : ''}
        </button>`;
    }).join('');
  }
  // The rest of today's roster: open on a search, else behind a button.
  if(others.length){
    if(q || suPickShowOthers){
      html += `<div class="pos-option-group">Also on today’s roster${esLine('Also on today’s roster')}</div>`;
      html += others.map(p => `<button type="button" class="pos-option is-other" ${p.training ? `data-pos-train="${escapeHtml(p.name)}"` : `data-pos-pick="${escapeHtml(p.name)}"`}${p.from ? ` data-pos-from="${escapeHtml(p.from)}"` : ''}>
          <span class="pos-option-who"><span class="pos-option-name">${escapeHtml(p.name)}</span></span>
          <span class="pos-option-tag">${escapeHtml(p.why)}${esSpan(p.es)}</span>
        </button>`).join('');
    } else {
      html += `<button type="button" class="pos-option more-option" data-pos-more="1">Show ${others.length} more from today’s roster${esLine('Show N more from today’s roster', others.length)}</button>`;
    }
  }
  if(posAssignments[currentPosKey]){
    html += `<button type="button" class="pos-option split-option" data-pos-split="1">Hand off / split this spot →${esLine('Hand off / split this spot →')}</button>`;
    html += `<button type="button" class="pos-option unassign-option" data-pos-pick="">Clear this spot${esLine('Clear this spot')}</button>`;
  }
  container.innerHTML = html;
}

// One tap = done. No confirm step, no "selected" state to track — picking a
// name (or Unassign) commits immediately and closes the modal. The board
// updates first; the save to the server runs behind it (it takes a second or
// two, and the header's sync status reports how it went).
// The set up fills in priority order (FOH and BOH lists are in the Google
// Sheet's priority order). Placing someone lower on the list while a spot
// above is open asks first, in the picker: "Put them in the open spot"
// (the suggested choice) or "Keep them here". Skipping is discouraged, not
// blocked (Tim); a skipped spot stays red on the card until it's filled.
function suFirstOpenAbove(posKey){
  const [section, date, dpName, slot] = posKey.split('||');
  const slots = ((section === 'foh' ? fohPositions : bohPositions)[dpName]) || [];
  const at = slots.indexOf(slot);
  if(at <= 0) return null;
  return slots.slice(0, at).find(s => !posAssignments[[section, date, dpName, s].join('||')]) || null;
}

// The choice shown in place of the name list when a spot above is open.
function suSkipChoiceHtml(name, above){
  const [, , dpName, slot] = currentPosKey.split('||');
  const slots = setupsSlotsFor(dpName);
  const rank = s => slots.indexOf(s) + 1;
  const first = escapeHtml(name.split(/\s+/)[0]);
  return `<div class="su-skip">
      <p class="su-skip-msg"><b>${escapeHtml(above)} (#${rank(above)})</b> is still open above ${escapeHtml(slot)} (#${rank(slot)}). Spots fill in priority order.${esLine('Skip choice', slot, above)}</p>
      <button type="button" class="su-skip-btn is-primary" data-pos-moveup="${escapeHtml(name)}">Put ${first} in ${escapeHtml(above)}${esLine('Put NAME in SPOT', name.split(/\s+/)[0], above)}</button>
      <button type="button" class="su-skip-btn" data-pos-keep="${escapeHtml(name)}">Keep ${first} in ${escapeHtml(slot)}${esLine('Keep NAME in SPOT', name.split(/\s+/)[0], slot)}</button>
      <button type="button" class="su-skip-back" data-pos-back="1">← Back to names${esLine('← Back to names')}</button>
    </div>`;
}

// A trainer with their new hire, picked for another spot: they stay with
// the new hire unless the leader takes them off training for the day
// (Tim, Dec 17 2026). Asked in place of the name list, as the skip is.
function suTrainingChoiceHtml(p){
  const first = escapeHtml(p.name.split(/\s+/)[0]);
  const who = p.training.trainees.map(t => t.name.split(/\s+/)[0]).join(', ');
  const spot = p.training.trainees[0].slot;
  const [, , , slot] = currentPosKey.split('||');
  return `<div class="su-skip">
      <p class="su-skip-msg"><b>${first}</b> is training ${escapeHtml(who)} on ${escapeHtml(spot)} today.${esLine('NAME is training NEWHIRE on SPOT today', p.name.split(/\s+/)[0], who, spot)}</p>
      <button type="button" class="su-skip-btn is-primary" data-pos-back="1">Keep ${first} with ${escapeHtml(who)}${esLine('Keep NAME with NEWHIRE', p.name.split(/\s+/)[0], who)}</button>
      <button type="button" class="su-skip-btn" data-pos-untrain="${escapeHtml(p.name)}">Stop training today, put ${first} in ${escapeHtml(slot)}${esLine('Stop training today, put NAME in SPOT', p.name.split(/\s+/)[0], slot)}</button>
    </div>`;
}
function suTrainingOther(name){
  return (window.currentPosModalOthers || []).find(p => p.training && p.name === name) || null;
}

// how: undefined = ask if a spot above is open; 'up' = move to that spot;
// 'keep' = place here anyway (the skip stays visible as an open red spot).
window.commitPosAssignment = function(name, how){
  const above = name && !posAssignments[currentPosKey] ? suFirstOpenAbove(currentPosKey) : null;
  if(above && !how){
    document.getElementById('posModalOptions').innerHTML = suSkipChoiceHtml(name, above);
    return;
  }
  if(above && how === 'up'){
    const parts = currentPosKey.split('||');
    parts[3] = above;
    currentPosKey = parts.join('||');
  }
  const was = suSplitNames(posAssignments[currentPosKey]);
  if(name){
    // Someone placed elsewhere in this daypart moves here: their old spot
    // keeps whoever handed off to them, else it opens up.
    if(suPickMoveFrom && suPickMoveFrom.name === name && suPickMoveFrom.key !== currentPosKey && posAssignments[suPickMoveFrom.key]){
      const rest = posAssignments[suPickMoveFrom.key].split('/').map(n => n.trim()).filter(n => n && n.toLowerCase() !== name.toLowerCase());
      if(rest.length) posAssignments[suPickMoveFrom.key] = rest.join('/');
      else delete posAssignments[suPickMoveFrom.key];
    }
    suPickMoveFrom = null;
    posAssignments[currentPosKey] = name;
    delete posVacancyFlags[currentPosKey];
  } else {
    delete posAssignments[currentPosKey];
    delete posVacancyFlags[currentPosKey];
  }
  const [, keyDate, keyDp, keySlot] = currentPosKey.split('||');
  // Whoever came off with no other spot here is off their pairing too.
  const unpaired = nhEndedText(nhEndPairing(currentPosSection, keyDate, keyDp, was, name), was);
  touchLastUpdated(keyDate);
  const modal = document.getElementById('posModal');
  const next = name && suPickWasOpen ? suPickNext.find(s => !posAssignments[[currentPosSection, keyDate, keyDp, s].join('||')]) : null;
  if(next){
    // Filling a daypart: straight on to the next open spot.
    openPosModal([currentPosSection, keyDate, keyDp, next].join('||'), next, keyDp, `${name.split(/\s+/)[0]} → ${keySlot}`);
  } else {
    modal.classList.remove('active');
    showToast(name ? `${name.split(/\s+/)[0]} → ${keySlot}` : `${keySlot} cleared${unpaired}`);
  }
  renderAllDayparts();
  saveState();
};

document.getElementById('posModalOptions').addEventListener('click', e => {
  const split = e.target.closest('[data-pos-split]');
  if(split){
    // A filled spot: on to the hand-off / coverage sheet for it.
    const [, , dpName, slot] = currentPosKey.split('||');
    document.getElementById('posModal').classList.remove('active');
    openVacancyModal(currentPosKey, slot, dpName);
    return;
  }
  const up = e.target.closest('[data-pos-moveup]');
  if(up){ commitPosAssignment(up.dataset.posMoveup, 'up'); return; }
  const keep = e.target.closest('[data-pos-keep]');
  if(keep){ commitPosAssignment(keep.dataset.posKeep, 'keep'); return; }
  if(e.target.closest('[data-pos-back]')){
    suPickMoveFrom = null;
    renderPosOptionList(window.currentPosModalEligible || [], document.getElementById('posModalSearch').value);
    return;
  }
  if(e.target.closest('[data-pos-more]')){
    suPickShowOthers = true;
    renderPosOptionList(window.currentPosModalEligible || [], document.getElementById('posModalSearch').value);
    return;
  }
  const train = e.target.closest('[data-pos-train]');
  if(train){
    const p = suTrainingOther(train.dataset.posTrain);
    if(p) document.getElementById('posModalOptions').innerHTML = suTrainingChoiceHtml(p);
    return;
  }
  const untrain = e.target.closest('[data-pos-untrain]');
  if(untrain){
    const p = suTrainingOther(untrain.dataset.posUntrain);
    if(!p) return;
    if(typeof siMayChange === 'function' && !siMayChange('trainPairs')){ siOpen(siWhy(['trainPairs'])); return; }
    const date = currentPosKey.split('||')[1];
    p.training.trainees.forEach(t => nhPair(currentPosSection, date, t.name, ''));
    suPickMoveFrom = null;
    commitPosAssignment(p.name);
    return;
  }
  const opt = e.target.closest('[data-pos-pick]');
  if(opt){
    suPickMoveFrom = opt.dataset.posFrom ? {name: opt.dataset.posPick, key: opt.dataset.posFrom} : null;
    commitPosAssignment(opt.dataset.posPick);
  }
});
document.getElementById('posModalPrev').addEventListener('click', () => {
  if(!suPickPrev) return;
  const [section, date, dpName] = currentPosKey.split('||');
  openPosModal([section, date, dpName, suPickPrev].join('||'), suPickPrev, dpName);
});
document.getElementById('posModalNext').addEventListener('click', () => {
  const [section, date, dpName] = currentPosKey.split('||');
  const next = suPickNext.find(s => !posAssignments[[section, date, dpName, s].join('||')]);
  if(next) openPosModal([section, date, dpName, next].join('||'), next, dpName);
  else document.getElementById('posModal').classList.remove('active');
});

document.getElementById('posModalSearch').addEventListener('input', (e)=>{
  renderPosOptionList(window.currentPosModalEligible || [], e.target.value);
});

// One tap picks a name, search box open or not (Tim, Oct 28 2026: on the
// iPad it took two). Pressing a name used to take the focus from the search
// box; the iPad then dropped its keyboard bar, the screen grew, the sheet
// moved under the pointer and the press was lost. A press on a name (or any
// button in the sheet) leaves the focus where it is; the tap still lands.
['posModal', 'vacancyModal'].forEach(id => {
  const m = document.getElementById(id);
  if(m) m.addEventListener('mousedown', e => { if(e.target.closest('button') && document.activeElement && document.activeElement.matches('input[type="search"]')) e.preventDefault(); });
});

document.getElementById('posModal').addEventListener('click',(e)=>{
  if(e.target===document.getElementById('posModal')) document.getElementById('posModal').classList.remove('active');
});

document.getElementById('btnCancelPos').addEventListener('click',()=>document.getElementById('posModal').classList.remove('active'));

// ===== FIND COVERAGE (split assignment) =====

// Distinct from the standard assign flow above: this list is NOT restricted to
// people who aren't already assigned elsewhere this daypart — someone covering
// a gap may well already be working another position. Picking a name appends
// it to the current assignment as "ExistingName/NewName" rather than replacing it.
let currentVacancyKey = '';
let currentVacancyPos = '';
let currentVacancyDaypart = '';
let pendingVacancySelection = '';

window.openVacancyModal = function(key, pos, daypart){
  currentVacancyKey = key;
  currentVacancyPos = pos;
  currentVacancyDaypart = daypart;
  pendingVacancySelection = '';

  document.getElementById('vacancyModalTitle').textContent = daypart;
  document.getElementById('vacancyModalPos').textContent = pos;
  document.getElementById('vacancyModalCurrent').innerHTML = `Currently assigned:${esHtml('Currently assigned:')} ${escapeHtml(posAssignments[key] || '—')}`;
  document.getElementById('vacancyModalSearch').value = '';

  const isFlagged = !!posVacancyFlags[key];
  document.getElementById('btnResolveNoSplit').style.display = isFlagged ? 'block' : 'none';
  const flagLabel = isFlagged ? 'Keep it marked, still looking' : 'Mark it, find someone later';
  document.getElementById('btnFlagOnly').innerHTML = `${flagLabel}${esLine(flagLabel)}`;

  const dayName = document.getElementById('daySelect').value;
  const roster = currentPosSection === 'foh' ? fohRoster : bohRoster;
  const dayRoster = roster[dayName] || [];

  const dayparts = currentPosSection === 'foh' ? fohDayparts : bohDayparts;
  const dpIndex = dayparts.findIndex(d => d.name === daypart);

  let eligible = dayRoster;
  if(dpIndex !== -1){
    const {startMin, endMin} = daypartTimeWindow(dayparts, dpIndex);
    eligible = dayRoster.filter(p => rosterOverlaps(p, startMin, endMin));
  }

  // No exclusivity filter here on purpose — someone already working another
  // position is a perfectly valid person to split coverage with.
  const currentNames = (posAssignments[key] || '').split('/').map(n => n.trim().toLowerCase()).filter(Boolean);
  eligible = eligible.filter(p => !currentNames.includes(p.name.toLowerCase()));

  window.currentVacancyEligible = eligible;
  renderVacancyOptionList(eligible);

  document.getElementById('vacancyModal').classList.add('active');
};

function renderVacancyOptionList(eligible, filterText){
  const container = document.getElementById('vacancyModalOptions');
  const filtered = filterText
    ? eligible.filter(p => p.name.toLowerCase().includes(filterText.toLowerCase()))
    : eligible;

  if(filtered.length === 0){
    container.innerHTML = filterText
      ? '<div class="pos-option-empty">No matches</div>'
      : '<div class="pos-option-empty">No one else is on the roster for this daypart</div>';
    return;
  }

  container.innerHTML = filtered.map(p=>{
    const isSelected = pendingVacancySelection === p.name;
    return `
      <button type="button" class="pos-option ${isSelected ? 'selected' : ''}" data-vacancy-pick="${escapeHtml(p.name)}" aria-pressed="${isSelected}">
        <span>${escapeHtml(p.name)}</span>
        <span class="pos-option-check">✓</span>
      </button>
    `;
  }).join('');
}

document.getElementById('vacancyModalOptions').addEventListener('click', e=>{
  const opt = e.target.closest('[data-vacancy-pick]');
  if(!opt) return;
  pendingVacancySelection = opt.dataset.vacancyPick;
  renderVacancyOptionList(window.currentVacancyEligible || [], document.getElementById('vacancyModalSearch').value);
});

document.getElementById('vacancyModalSearch').addEventListener('input', (e)=>{
  renderVacancyOptionList(window.currentVacancyEligible || [], e.target.value);
});

document.getElementById('vacancyModal').addEventListener('click', (e)=>{
  if(e.target === document.getElementById('vacancyModal')) document.getElementById('vacancyModal').classList.remove('active');
});

document.getElementById('btnCancelVacancy').addEventListener('click', ()=>{
  document.getElementById('vacancyModal').classList.remove('active');
});

document.getElementById('btnConfirmVacancy').addEventListener('click', async ()=>{
  if(!pendingVacancySelection){
    showToast('Select a team member first');
    return;
  }
  const current = posAssignments[currentVacancyKey] || '';
  posAssignments[currentVacancyKey] = current ? current + '/' + pendingVacancySelection : pendingVacancySelection;
  delete posVacancyFlags[currentVacancyKey];
  const keyDate = currentVacancyKey.split('||')[1];
  touchLastUpdated(keyDate);
  document.getElementById('vacancyModal').classList.remove('active');
  renderAllDayparts();
  showToast('Coverage added');
  saveState();
});

document.getElementById('btnFlagOnly').addEventListener('click', async ()=>{
  const initials = getInitials();
  if(!initials){ showToast('Sign in first (top right)'); beginEditInitials(); return; }
  posVacancyFlags[currentVacancyKey] = {flaggedBy: initials, flaggedAt: Date.now()};
  document.getElementById('vacancyModal').classList.remove('active');
  renderAllDayparts();
  showToast('Flagged: needs coverage');
  saveState();
});

document.getElementById('btnResolveNoSplit').addEventListener('click', async ()=>{
  delete posVacancyFlags[currentVacancyKey];
  document.getElementById('vacancyModal').classList.remove('active');
  renderAllDayparts();
  showToast('Marked as resolved');
  saveState();
});

// The roster for the day: who's in, their shift, and each person's break
// timer (Start break → a 30-minute countdown → Break done). The planned
// break time (break-planner.js) shows only on the full site; the simplified
// site gets the timer alone until the plan is ready for the team.
const SU_ICON_CUP = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><path d="M6 2v2M10 2v2M14 2v2"/></svg>';
const SU_ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';
const SU_ICON_X = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

// A break is kept under the side, the day it was taken and the person
// ("foh||2026-10-05||Maya Torres"), like posAssignments. The roster shows any
// day of the week, so it looks up the day it's showing; and FOH and BOH each
// have their own, so two people with one name don't share a break (TIM-57).
function breakKeyFor(name, day, side){ return (side || currentPosSection) + '||' + (day || today) + '||' + name; }
// Before TIM-57 the key was the name and the day ("Maya Torres2026-10-05").
// Such a break moves to the side that shows it first. Returns true if it moved.
function breakAdoptLegacy(name, day){
  const old = name + day, key = breakKeyFor(name, day);
  let moved = false;
  if(old in breakCountdowns){ if(!(key in breakCountdowns)) breakCountdowns[key] = breakCountdowns[old]; delete breakCountdowns[old]; moved = true; }
  if(old in completedBreaks){ if(!(key in completedBreaks)) completedBreaks[key] = completedBreaks[old]; delete completedBreaks[old]; moved = true; }
  return moved;
}
function breakClockText(secs){ return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`; }
// On this tablet's clock, so it matches the time it shows.
function breakBackAt(endMs){ return new Date(endMs - serverClockOffset).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}); }

// The roster card shows everyone, or just who still has a break to take
// (Tim): people on 6+ hours on the floor (BREAK_MIN_SHIFT, break-planner.js)
// whose break isn't done. Someone on break now stays in, timer and all.
// The choice is remembered on the device.
const ROSTER_VIEW_KEY = 'cfaBudaRosterView';
let rosterView = 'all';   // 'all' | 'breaks'
try{ if(localStorage.getItem(ROSTER_VIEW_KEY) === 'breaks') rosterView = 'breaks'; }catch(e){}

function rosterOwesBreak(person){
  const onFloor = suShiftBlocks(person).reduce((n, [s, e]) => n + (e - s), 0);
  return onFloor >= BREAK_MIN_SHIFT;
}

function rosterViewHtml(all, left){
  const btn = (view, label, n) => `<button type="button" class="su-roster-filter-btn ${rosterView === view ? 'active' : ''}" aria-pressed="${rosterView === view}" data-roster-view="${view}">${label} · ${n}${esLine(label)}</button>`;
  // In a bar that stays at the top of the roster list while it scrolls.
  return `<div class="su-roster-bar"><div class="su-roster-filter" role="group" aria-label="Show">${btn('all', 'All', all)}${btn('breaks', 'Breaks left', left)}</div></div>`;
}

function renderRoster(){
  const dayName = document.getElementById('daySelect').value;
  breakPlanReset();
  const panel = document.getElementById('rosterPanel');
  if(!dayName){
    panel.innerHTML = '<div class="su-roster-empty">Select a day to view roster</div>';
    return;
  }

  const roster = currentPosSection === 'foh' ? (fohRoster[dayName] || []) : (bohRoster[dayName] || []);
  let expiredSomething = false;
  const simplified = typeof launchIsOn === 'function' && launchIsOn();

  const sortedRoster = [...roster].sort((a, b)=>{
    const aStart = parseShiftTimeToMinutes(a.start);
    const bStart = parseShiftTimeToMinutes(b.start);
    if(aStart === null && bStart === null) return 0;
    if(aStart === null) return 1;
    if(bStart === null) return -1;
    return aStart - bStart;
  });

  // Who still has a break to take (on break now counts): for the filter.
  // Breaks run on the day itself: only today's roster has the buttons; a
  // past day shows the breaks that were taken, a later day nothing yet.
  const isToday = dayName === today;
  sortedRoster.forEach(person => { if(breakAdoptLegacy(person.name, dayName)) expiredSomething = true; });
  const breakLeft = person => {
    const key = breakKeyFor(person.name, dayName);
    const running = breakCountdowns[key] && breakCountdowns[key] > serverNow();
    return rosterOwesBreak(person) && (running || !completedBreaks[key]);
  };
  const leftCount = sortedRoster.filter(breakLeft).length;
  const shown = rosterView === 'breaks' ? sortedRoster.filter(breakLeft) : sortedRoster;

  const html = shown.map(person=>{
    const key = breakKeyFor(person.name, dayName);
    let remaining = 0;
    if(breakCountdowns[key]){
      remaining = Math.round((breakCountdowns[key] - serverNow()) / 1000);
      if(remaining <= 0){
        delete breakCountdowns[key];
        completedBreaks[key] = true;
        expiredSomething = true;
        remaining = 0;
      }
    }
    const onBreak = remaining > 0;
    const isCompleted = !!completedBreaks[key] && !onBreak;
    const name = escapeHtml(person.name);
    const tags = [
      person.leader || leaderListed(person.name) ? `<span class="roster-leader-badge">Team Lead${esHtml('Team Lead')}</span>` : '',
      person.training ? `<span class="roster-leader-badge is-training">In training${esHtml('In training')}</span>` : '',
      person.source === 'manual' ? `<span class="su-roster-tag" title="Added by hand">Added${person.addedBy ? ` · ${escapeHtml(person.addedBy)}` : ''}</span>` : ''
    ].join('');
    const plan = !simplified && !isCompleted && !onBreak ? breakFor(currentPosSection, dayName, person.name) : null;
    const planNote = plan && plan.start !== null ? ` <span class="roster-break-plan">· break ${suClock(plan.start)}–${suClock(plan.end)}</span>` : '';
    const control = !isToday ? (isCompleted ? `
          <span class="su-break-complete is-past">${SU_ICON_CHECK}<span>Break done${esLine('Break done')}</span></span>` : '')
      : onBreak ? `
          <div class="su-break-live" role="timer" aria-live="off">
            ${breakRingHtml(breakCountdowns[key])}
            <span class="su-break-k">On break${esLine('On break')}</span>
            <b class="su-break-clock" data-break-timer="${name}">${breakClockText(remaining)}</b>
            <span class="su-break-back">back at ${escapeHtml(breakBackAt(breakCountdowns[key]))}${esSpan(`${esText('back at')} ${breakBackAt(breakCountdowns[key])}`, true)}</span>
            <button type="button" class="su-break-done" data-break-done="${name}">Done${esLine('Done')}</button>
          </div>`
      : isCompleted ? `
          <button type="button" class="su-break-complete" data-break-undo="${name}" title="Tap to undo">${SU_ICON_CHECK}<span>Break done${esLine('Break done')}</span><em>undo${esHtml('undo')}</em></button>`
      : `
          <button type="button" class="su-break-start" data-break-start="${name}">${SU_ICON_CUP}<span>Start break${esLine('Start break')}</span></button>`;
    return `
      <div class="su-roster-row ${onBreak ? 'is-break' : ''} ${isCompleted ? 'is-done' : ''}" data-break-row="${name}">
        <div class="su-roster-main">
          <div class="su-roster-name">${name}${tags}</div>
          <div class="su-roster-time">${escapeHtml(rosterTimeText(person).replace(/ - /g, '–'))}${planNote}</div>
        </div>
        <button type="button" class="su-roster-remove" data-roster-remove="${name}" aria-label="Remove ${name} from today's roster" title="Remove from today's roster">${SU_ICON_X}</button>
        <div class="su-roster-break">${control}</div>
      </div>`;
  }).join('');

  // Who came off this day's roster and why, for Team Leads and up (roster-off.js).
  const off = rosterView !== 'breaks' && typeof roOffHtml === 'function' ? roOffHtml(dayName, currentPosSection) : '';
  if(roster.length === 0){
    panel.innerHTML = '<div class="su-roster-empty">No roster for ' + escapeHtml(formatVerboseDate(dayName)) + ' yet. Import the weekly HotSchedules CSV in Manage to populate.' + esLine('No roster yet') + '</div>' + off;
  } else {
    const empty = !shown.length
      ? `<div class="su-roster-empty">${leftCount === 0 && sortedRoster.some(rosterOwesBreak) ? `Every break is done.${esLine('Every break is done.')}` : `No one today works 6 hours or more, so no breaks are owed.${esLine('No breaks owed')}`}</div>`
      : '';
    // Who has the Truck shift, apart from the people on the floor (truck.js).
    // All only: truck is off the floor, so it has no place in Breaks Left (Tim).
    const truck = rosterView !== 'breaks' && typeof truckRosterHtml === 'function' ? truckRosterHtml(dayName) : '';
    panel.innerHTML = rosterViewHtml(sortedRoster.length, leftCount) + truck + (html || empty) + off;
    breakTickStart();
  }

  if(expiredSomething) saveState();
}

// One tick a second for every running break timer on the page.
let breakTicker = null;
function breakTickStart(){
  if(breakTicker) return;
  breakTicker = setInterval(breakTick, 1000);
}
async function breakTick(){
  const clocks = [...document.querySelectorAll('[data-break-timer]')];
  if(!clocks.length){ clearInterval(breakTicker); breakTicker = null; return; }
  let expired = false;
  clocks.forEach(el=>{
    const key = breakKeyFor(el.dataset.breakTimer);
    if(!breakCountdowns[key]){ expired = true; return; }
    const remaining = Math.round((breakCountdowns[key] - serverNow()) / 1000);
    if(remaining <= 0){
      delete breakCountdowns[key];
      completedBreaks[key] = true;
      expired = true;
      return;
    }
    el.textContent = breakClockText(remaining);
    const ring = el.parentElement.querySelector('.su-break-ring');
    if(ring) ring.style.setProperty('--p', breakPct(breakCountdowns[key]));
  });
  if(expired) await breakSave('Break time is up');
}

let breakTapped = {name: '', at: 0};
document.getElementById('rosterPanel').addEventListener('click', e=>{
  const view = e.target.closest('[data-roster-view]');
  if(view){
    rosterView = view.dataset.rosterView === 'breaks' ? 'breaks' : 'all';
    try{ localStorage.setItem(ROSTER_VIEW_KEY, rosterView); }catch(err){}
    renderRoster();
    return;
  }
  // The next button now lands under the finger at once, so the second tap of
  // a quick double doesn't press it (Start, then Done).
  const tapped = e.target.closest('[data-break-start],[data-break-done],[data-break-undo]');
  if(tapped){
    const name = tapped.dataset.breakStart || tapped.dataset.breakDone || tapped.dataset.breakUndo;
    if(name === breakTapped.name && Date.now() - breakTapped.at < 600) return;
    breakTapped = {name, at: Date.now()};
  }
  const start = e.target.closest('[data-break-start]');
  if(start) return toggleBreak(start.dataset.breakStart);
  const done = e.target.closest('[data-break-done]');
  if(done) return completeBreakNow(done.dataset.breakDone);
  const undo = e.target.closest('[data-break-undo]');
  if(undo) return undoBreakComplete(undo.dataset.breakUndo);
  const remove = e.target.closest('[data-roster-remove]');
  if(remove){
    // Why they're coming off, on a sheet (roster-off.js; Tim, Nov 24 2026).
    if(typeof siMayChange === 'function' && !siMayChange('fohRoster')){ siOpen(siWhy(['fohRoster'])); return; }
    if(typeof roOpen === 'function') return roOpen(remove.dataset.rosterRemove);
    return removeFromRoster(remove.dataset.rosterRemove);
  }
  if(typeof roRosterClick === 'function') roRosterClick(e);
});

// Takes someone off the day's roster and out of its spots. `why` (from the
// Off the roster sheet, roster-off.js) means the leader already said why, so
// no confirm and no toast here: the sheet says what happened.
window.removeFromRoster = async function(name, why){
  const dayName = document.getElementById('daySelect').value;
  if(!dayName) return;
  if(!why && !(await hubConfirm({title: `Take ${name} off the roster?`, body: `Off ${formatVerboseDate(dayName)} and out of their spots.`, ok: 'Take off', danger: true}))) return;
  
  const roster = currentPosSection === 'foh' ? fohRoster : bohRoster;
  if(roster[dayName]){
    roster[dayName] = roster[dayName].filter(p => p.name !== name);
  }
  const breakKey = breakKeyFor(name, dayName);   // that day's break, not today's
  delete breakCountdowns[breakKey];
  delete completedBreaks[breakKey];
  delete breakCountdowns[name + dayName];   // and one saved before TIM-57
  delete completedBreaks[name + dayName];
  Object.keys(posAssignments).forEach(k=>{
    if(k.startsWith(currentPosSection + '||' + dayName + '||')){
      const names = posAssignments[k].split('/').map(n => n.trim());
      if(names.includes(name)){
        const remaining = names.filter(n => n !== name);
        if(remaining.length > 0){
          posAssignments[k] = remaining.join('/');
        } else {
          delete posAssignments[k];
          delete posVacancyFlags[k];
        }
      }
    }
  });
  nhEndPairingsFor(currentPosSection, dayName, name);   // put back on, they start unpaired
  touchLastUpdated(dayName);
  
  await saveState();
  renderRoster();
  renderAllDayparts();
  if(!why) showToast(`${name} removed from roster`);
};

document.getElementById('btnAddTeamMember').addEventListener('click', ()=>{
  if(typeof siMayChange === 'function' && !siMayChange('fohRoster')){ siOpen(siWhy(['fohRoster'])); return; }
  const dayName = document.getElementById('daySelect').value;
  if(!dayName){
    showToast('Select a day first');
    return;
  }
  const boh = currentPosSection === 'boh';
  const day = lang => new Date(dayName + 'T00:00:00').toLocaleDateString(lang, {weekday: 'short', month: 'short', day: 'numeric'});
  document.getElementById('addTMContext').innerHTML = `${day('en-US')} · ${boh ? `Kitchen${esSpan(esText('SIDE on DAY', day('es-US')))}` : 'Front'}`;
  document.getElementById('addTMName').value = '';
  document.getElementById('addTMStart').value = '';
  document.getElementById('addTMEnd').value = '';
  if(typeof shiftFormHint === 'function') shiftFormHint();
  tmPickReset();
  tmPickLoad();
  document.getElementById('addTMModal').classList.add('active');
});

// ----- Who to add: picked from the team, not typed (Tim, Oct 25 2026) -----
// A name typed by hand ("Ana", "ana r") matched nobody, so it turned up on
// Our Team as someone with no PIN and on no one's Right Now card. The name
// box now lists the team as you type: the clock-in PIN list (any signed-in
// device; app.py /api/team/names) and everyone on the imported schedules
// (every device has those). Pick one. Someone on neither (a new hire whose
// PIN and schedule haven't come through yet) takes a second tap, "Not on
// the list? Add anyway", and is marked as added by hand off the list.
let tmPinNames = null;          // [{name, role}] from the PIN list, once fetched
let tmPickAllowNew = false;     // "Add anyway" tapped for the name typed
const TM_PICK_MAX = 8;
const tmFold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, ' ');

// The PIN list's names, once (the Schedule tab's "Not working" uses them too).
let tmPinNamesAsk = null;
function teamNamesLoad(){
  if(tmPinNames) return Promise.resolve(tmPinNames);
  if(!tmPinNamesAsk) tmPinNamesAsk = fetch(`${API_BASE}/api/team/names`)
    .then(res => res.ok ? res.json() : null)
    .then(d => { if(d && Array.isArray(d.departed)) teamLeftSet(d.departed); if(d && Array.isArray(d.names) && d.names.length) tmPinNames = d.names; return tmPinNames; })
    .catch(() => null)                                      // offline: the schedule's names still list
    .finally(() => { tmPinNamesAsk = null; });
  return tmPinNamesAsk;
}
async function tmPickLoad(){
  await teamNamesLoad();
  tmPickDraw();
}

// Everyone to pick from: the PIN list, then anyone else on an imported
// schedule (hand-added names aren't a source; that's the point).
function tmPickPeople(){
  const out = new Map();
  (tmPinNames || []).forEach(p => out.set(tmFold(p.name), {name: p.name, why: 'PIN list'}));
  [fohRoster, bohRoster, truckShifts, adminShifts].forEach(src => Object.values(src || {}).forEach(list => (Array.isArray(list) ? list : []).forEach(p => {
    if(!p || !p.name || p.source === 'manual') return;
    const k = tmFold(p.name);
    if(!out.has(k) && ![...out.values()].some(x => typeof rnSame === 'function' && rnSame(x.name, p.name))) out.set(k, {name: p.name, why: 'schedule'});
  })));
  return [...out.values()].filter(p => !(typeof teamHasLeft === 'function' && teamHasLeft(p.name))).sort((a, b) => a.name.localeCompare(b.name));   // not who has left
}

// Matches for what's typed: any word starting with it, best first.
function tmPickMatches(typed){
  const q = tmFold(typed);
  if(!q) return [];
  const starts = [], inside = [];
  tmPickPeople().forEach(p => {
    const n = tmFold(p.name);
    if(n.startsWith(q)) starts.push(p);
    else if(n.split(' ').some(w => w.startsWith(q)) || n.includes(q)) inside.push(p);
  });
  return [...starts, ...inside].slice(0, TM_PICK_MAX);
}
function tmPickExact(typed){
  const q = tmFold(typed);
  return q ? tmPickPeople().find(p => tmFold(p.name) === q) || null : null;
}

function tmPickReset(){
  tmPickAllowNew = false;
  tmPickDraw();
}
function tmPickDraw(){
  const input = document.getElementById('addTMName'), box = document.getElementById('addTMPicks'), note = document.getElementById('addTMPickNote');
  if(!input || !box) return;
  const typed = input.value;
  const exact = tmPickExact(typed);
  const list = exact ? [] : tmPickMatches(typed);
  box.innerHTML = list.map((p, i) => `<button type="button" class="tm-pick" role="option" data-tm-pick="${escapeHtml(p.name)}" id="tmPick${i}">${escapeHtml(p.name)}</button>`).join('');
  input.setAttribute('aria-expanded', list.length ? 'true' : 'false');
  const people = tmPickPeople().length;
  if(note){
    note.innerHTML = !typed.trim() || exact || !people ? ''
      : tmPickAllowNew ? `Adding <b>${escapeHtml(typed.trim())}</b>, who isn’t on the PIN list or the schedule.`
      : `${list.length ? 'Pick them from the list.' : 'Nobody on the team by that name.'} <button type="button" class="ld-link" data-tm-pick-new>Not on the list? Add anyway</button>${esLine('Pick them from the list')}`;
  }
}

document.getElementById('addTMName').addEventListener('input', () => { tmPickAllowNew = false; tmPickDraw(); });
document.getElementById('addTMName').addEventListener('keydown', e => {
  if(e.key !== 'Enter') return;
  const first = document.querySelector('#addTMPicks [data-tm-pick]');
  if(first){ e.preventDefault(); first.click(); }
});
document.getElementById('addTMModal').addEventListener('click', e => {
  const pick = e.target.closest('[data-tm-pick]');
  if(pick){
    document.getElementById('addTMName').value = pick.dataset.tmPick;
    tmPickAllowNew = false;
    tmPickDraw();
    document.getElementById('addTMStart').focus();
    return;
  }
  if(e.target.closest('[data-tm-pick-new]')){ tmPickAllowNew = true; tmPickDraw(); }
});

['btnCancelAddTM', 'btnCloseAddTM'].forEach(id => document.getElementById(id).addEventListener('click', ()=>{
  document.getElementById('addTMModal').classList.remove('active');
}));

document.getElementById('addTMModal').addEventListener('click', (e)=>{
  if(e.target === document.getElementById('addTMModal')) document.getElementById('addTMModal').classList.remove('active');
});

document.getElementById('btnConfirmAddTM').addEventListener('click', async ()=>{
  const dayName = document.getElementById('daySelect').value;
  let name = document.getElementById('addTMName').value.trim();
  // Times typed any reasonable way (shift-time.js): "530", "5:30 am",
  // "1:30", "17:30", or the whole shift in the start box.
  const times = shiftTimesRead(document.getElementById('addTMStart').value, document.getElementById('addTMEnd').value);
  if(!name || times.start === null || times.end === null){
    showToast(times.error || 'Fill in name, start, and end time');
    return;
  }
  if(times.error){
    showToast(times.error);
    return;
  }
  // Someone from the team, by the name the team list has (see tmPick*).
  const known = tmPickExact(name);
  if(!known && tmPickPeople().length && !tmPickAllowNew){
    tmPickDraw();
    showToast('Pick them from the list, or tap “Not on the list? Add anyway”');
    return;
  }
  if(known) name = known.name;
  const {start, end} = times;
  document.getElementById('addTMStart').value = start;
  document.getElementById('addTMEnd').value = end;

  const initials = getInitials();
  if(!initials){
    showToast('Sign in first (top right)');
    beginEditInitials();
    return;
  }
  
  const roster = currentPosSection === 'foh' ? fohRoster : bohRoster;
  if(!roster[dayName]) roster[dayName] = [];
  
  const entry = {name, start, end, source: 'manual', addedBy: initials, addedAt: Date.now()};
  if(!known) entry.offList = true;     // not on the PIN list or a schedule (Our Team leaves it out)
  const existingIndex = roster[dayName].findIndex(p => p.name.toLowerCase() === name.toLowerCase());
  if(existingIndex !== -1){
    roster[dayName][existingIndex] = entry;
  } else {
    roster[dayName].push(entry);
  }
  
  touchLastUpdated(dayName);
  await saveState();
  renderRoster();
  renderAllDayparts();
  document.getElementById('addTMModal').classList.remove('active');
  showToast(`${name} added to ${formatVerboseDate(dayName)}'s roster`);
});

// A break's tap shows at once and saves behind it (Tim, Dec 24 2026: "they
// both lag quite a bit"; it waited for the server's answer before drawing). A
// save that fails keeps the change and tries again (saveState). If the answer
// brought someone else's change, the page is drawn again with it.
// A tap's motion (Tim, Dec 25 2026: "some kind of motion effect on break
// running since it's now basically instantaneous"; of the mock-ups, Grow and
// Ring together). The new draw is already there and works at once: the button
// opens into the timer as its ring sweeps full, Done closes the timer into the
// green pill as the check draws itself, and the people below slide to their
// new place. Only for the tap itself, never on a redraw.
const breakPct = until => Math.round(Math.max(0, Math.min(1, (until - serverNow()) / (BREAK_LEN * 60000))) * 100);
function breakRingHtml(until){
  return `<span class="hub-ring is-on-navy su-break-ring" style="--p:${breakPct(until)}" aria-hidden="true"></span>`;
}
function breakRows(){
  const rows = new Map();
  document.querySelectorAll('#rosterPanel [data-break-row]').forEach(row => {
    const control = row.querySelector('.su-roster-break > *');
    rows.set(row.dataset.breakRow,
      {row, control, top: row.getBoundingClientRect().top, box: control && control.getBoundingClientRect()});
  });
  return rows;
}
// Where the rows stand before the draw; null when nothing should move.
function breakMotionFrom(name){
  if(!name || !Element.prototype.animate || !matchMedia('(prefers-reduced-motion:no-preference)').matches) return null;
  return {name, rows: breakRows()};
}
function breakMotionPlay(from){
  if(!from) return;
  const ease = 'cubic-bezier(.2,.8,.2,1)';
  const play = (el, frames, duration, more) => el && el.animate(frames, {duration, easing: ease, fill: 'backwards', ...more});
  const was = from.rows.get(from.name), rows = breakRows(), now = rows.get(from.name);
  if(!was) return;
  rows.forEach((r, name) => {
    const old = from.rows.get(name);
    if(!old || old.top <= was.top || Math.abs(old.top - r.top) < 1) return;
    if(Math.min(old.top, r.top) > innerHeight) return;      // out of sight
    play(r.row, [{transform: `translateY(${old.top - r.top}px)`}, {transform: 'none'}], 240);
  });
  if(!now || !now.control || !was.box || !now.box.width) return;
  const el = now.control, wide = was.box.width / now.box.width, tall = was.box.height / now.box.height;
  if(el.classList.contains('su-break-live')){
    play(el, [{transform: `scale(${wide},${tall})`}, {transform: 'none'}], 240, {pseudoElement: '::before'});
    [...el.children].forEach(part => play(part, [{opacity: 0}, {opacity: 1}], 140, {delay: 90}));
    play(el.querySelector('.su-break-ring'), [{'--p': 0}, {'--p': Number(el.querySelector('.su-break-ring').style.getPropertyValue('--p'))}], 500, {delay: 90});
  } else if(el.classList.contains('su-break-complete')){
    play(el, [{opacity: 0.3, transformOrigin: '0 0', transform: `scale(${Math.min(1.5, wide)},${Math.min(1.5, tall)})`}, {opacity: 1, transformOrigin: '0 0', transform: 'none'}], 240);
    const tick = el.querySelector('svg path');
    if(tick){
      const len = tick.getTotalLength();      // the path runs right to left: a minus draws it the way a hand would
      play(tick, [{strokeDasharray: `${len} ${len}`, strokeDashoffset: -len}, {strokeDasharray: `${len} ${len}`, strokeDashoffset: 0}], 260, {delay: 120});
    }
  } else {
    play(el, [{opacity: 0}, {opacity: 1}], 140);
  }
}

const breakData = () => JSON.stringify([breakCountdowns, completedBreaks, posAssignments, fohRoster, bohRoster]);
async function breakSave(said, name){      // name: whose button was tapped, for the motion
  const saving = saveState();      // first: a change this sign-in can't make is put back before the draw
  const from = breakMotionFrom(name);
  renderRoster();
  breakMotionPlay(from);
  if(said) showToast(said);
  const drawn = breakData();
  await saving;
  if(breakData() !== drawn) stateRerender();
}

window.toggleBreak = function(name){
  const key = breakKeyFor(name);
  if(breakCountdowns[key]) delete breakCountdowns[key];
  else breakCountdowns[key] = serverNow() + BREAK_LEN * 60 * 1000;
  return breakSave('', name);
};

window.completeBreakNow = function(name){
  const key = breakKeyFor(name);
  delete breakCountdowns[key];
  completedBreaks[key] = true;
  return breakSave('Break marked done', name);
};

window.undoBreakComplete = function(name){
  delete completedBreaks[breakKeyFor(name)];
  return breakSave('Break status reset', name);
};

// KNOW THE NUMBERS
// Manage → Numbers is a month calendar now (know-numbers.js, knRenderManage):
// tap a day for its actuals. The projections come from the Forecast or the
// numbers file only (Tim, Oct 2026).
function renderNumbersTab(){ knRenderManage(); }
function renderNumbersContent(){ knRenderManage(); }

window.updateNumbersField = async function(dayName, dpName, field, value){
  if(!numbersData[dayName]) numbersData[dayName] = {};
  if(!numbersData[dayName][dpName]) numbersData[dayName][dpName] = {};
  numbersData[dayName][dpName][field] = value.trim();
  touchLastUpdated(dayName);
  // Planned vs actual and the day's square, redrawn in place so the next
  // box keeps its focus.
  if(typeof knAfterEdit === 'function') knAfterEdit(dayName, dpName);
  await saveState();
};

function formatAsCurrency(raw){
  if(!raw) return '';
  const cleaned = String(raw).replace(/[^0-9.]/g, '');
  if(cleaned === '' || cleaned === '.') return '';
  const num = parseFloat(cleaned);
  if(isNaN(num)) return '';
  return num.toLocaleString('en-US', {style: 'currency', currency: 'USD'});
}


