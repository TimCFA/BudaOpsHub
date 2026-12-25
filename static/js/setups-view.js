// ===== SET UPS: THE VIEW, FOR EACH ROLE (Tim, Dec 24 2026) =====
// "Beautiful, sharp, easy to read setup view, and then separately a really
// useful and easy to use setup build function"; about 16 spots a daypart, all
// in sight at once; and "some distinction ... between a team lead view and a
// trainer view and a team member view". The first build was "almost too
// simplified. My fear is losing details that currently exist"; of the looks
// after it he picked "C. Soft" (Dec 25 2026; project files, setups-elite/
// round-4/): a spot a row under its zone's own colour, turned down.
//
//   Team Lead     a row a spot: who is on it and everything that stands with
//   and director  them (not in yet, leaving, a break, a trainee, a new hire to
//                 pair, off their plan, a note, how they rate there), then
//                 where they go at the next change. What needs someone is red,
//                 and a tap has the fix: Place, Cover, Trade.
//   Trainer       their own card (their trainee, their spot), then the same
//                 rows. To read only.
//   Team Member   the card (their spot now, what is next, when they go home,
//                 who is with them), then a clean floor: a band a zone, a name
//                 a tile. No scores, nothing red, nothing to change.
//
// A device nobody is signed in on has the Team Member's floor, no card.
// Build (Team Leads and up) opens the day side by side (setups-build.js), where
// it is made; on a computer a leader starts there.
//
// It reads and writes the same posAssignments as the cards. Whoever changes
// something can take it back from the strip that says so (svUndo). Prefix sv.
// Front is English only; the kitchen's side carries Spanish (spanish.js).

const SV_COLS = {foh: [['ipos', 'omd'], ['bagging', 'drinks', 'host', 'extra']], boh: [['primary', 'secondary'], ['raw', 'extra']]};      // a phone reads them in this order, outside first
const SV_OPEN_KEY = 'cfaBudaSetupsOpen';     // a computer's last pick: 'build' | 'view'
const SV_ROLE_KEY = 'cfaBudaSetupsRole';     // who this device drew for last, until the sign-in is known (a look only)
const SV_IDLE_MS = 5 * 60000;                // a daypart opened by hand gives way to the clock's after this long
const SV_COVERS = 3;
const SV_I = (d, w) => `<svg width="${w || 18}" height="${w || 18}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const SV_CHEV = SV_I('<path d="M9 6l6 6-6 6"/>'), SV_DOWN = SV_I('<path d="M6 9l6 6 6-6"/>'), SV_TICK = SV_I('<path d="M5 12.5l4.5 4.5L19 7.5"/>', 15);
const SV_SWAP = SV_I('<path d="M4 8h13M14 4.5L17.5 8 14 11.5M20 16H7M10 12.5L6.5 16l3.5 3.5"/>', 14), SV_LEAVE = SV_I('<path d="M10 5H5v14h5M14 8l4 4-4 4M18 12H9"/>', 14), SV_ADD = SV_I('<path d="M12 6v12M6 12h12"/>', 14);
let svBuilding = null;      // Build opened (true) or closed (false) by hand; null: this device's start
let svDaysOpen = false;     // a phone's day strip, opened from the date
let svTouchedAt = 0;        // when a daypart was last picked by hand
let svUndo = null;          // {date, changes: [[map, key, was, now]]}: the last change made here
let svMemo = {};            // worked out once a draw: a daypart read from the saved data, everyone's scores

// ----- who is looking -----
function svRole(){
  if(typeof siIdentity !== 'undefined' && !siIdentity.known && !(typeof launchManager !== 'undefined' && launchManager)){
    try{ return localStorage.getItem(SV_ROLE_KEY) || 'none'; }catch(e){ return 'none'; }
  }
  const role = siLeadOrUp() ? 'lead' : siTrainerOrUp() ? 'trainer' : siIdentity.name ? 'member' : 'none';
  if(!(typeof vaActive === 'function' && vaActive())) try{ localStorage.setItem(SV_ROLE_KEY, role); }catch(e){}
  return role;
}
// The sign-in is known, or just happened, with Set Ups on screen: draw it as theirs.
function svWhoKnown(){ if(document.getElementById('positionsView').classList.contains('active') && typeof stateRerender === 'function') stateRerender(); }
function svMe(){ return (typeof siIdentity !== 'undefined' && siIdentity.name) || (typeof acUser !== 'undefined' && acUser && acUser.name) || ''; }
function svTouch(){ return !!(window.matchMedia && window.matchMedia('(hover:none) and (pointer:coarse)').matches); }
function svBuildOpen(){
  if(svBuilding !== null) return svBuilding;
  if(svTouch()) return false;
  try{ return localStorage.getItem(SV_OPEN_KEY) !== 'view'; }catch(e){ return true; }
}
function svOn(){ return !(svRole() === 'lead' && svBuildOpen()); }
function svSetBuild(on){
  svBuilding = on;
  if(!svTouch()) try{ localStorage.setItem(SV_OPEN_KEY, on ? 'build' : 'view'); }catch(e){}
  suSheet = null;
  renderAllDayparts();
  window.scrollTo({top: 0});
}
// Set Ups opened (not redrawn): a phone or an iPad starts on the view.
function svArrive(){ if(svTouch()) svBuilding = null; svDaysOpen = false; }
// The view leaves the parts already over alone; Build can put them right.
function svMayFix(date, i){ return svRole() === 'lead' && (!svOn() || !svIsOver(currentPosSection, date, i)); }

// ----- one daypart, read once a draw -----
const svLo = n => String(n || '').trim().toLowerCase();
function svNow(){ const n = new Date(); return n.getHours() * 60 + n.getMinutes(); }
function svIsOver(section, date, i){ const dp = suDaypartsFor(section)[i]; return !dp || suDaypartIsOver(section, date, dp); }
function svNowIndex(section){ const dps = suDaypartsFor(section), name = suDefaultDaypart(section, today); return dps.findIndex(d => d.name === name); }
function svStrength(){ return svMemo.strength || (svMemo.strength = peaStrengthByPerson()); }
function svIsLead(section, date, name){ return suLeaderRole(section, date, name, svStrength()) === 'Team Lead'; }

// A spot's short name on the screen. The saved name never changes: the board,
// the picker and every record keep it.
function svLabel(slot){
  const s = String(slot || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  let m;
  if((m = s.match(/^ipos\s*(\d+)/i))) return `iPOS ${m[1]}`;
  if((m = s.match(/^dt\s*bagger\s*(\d+)/i))) return `Bag ${m[1]}`;
  if(/^fc\s*bagger/i.test(s)) return 'FC Bag';
  if((m = s.match(/^drinks?\s*(\d+)/i))) return `Drinks ${m[1]}`;
  return s.replace(/^primari\b/i, 'Primary').replace(/^secondari\b/i, 'Secondary').replace(/([a-z])(\d+)$/i, '$1 $2');
}
// Runner stands with Host at the front.
function svZoneOf(section, slot){ return section === 'foh' && /^runner$/i.test(svLabel(slot)) ? 'host' : suZoneKeyOf(section, slot); }
function svBadge(label){ const n = label.match(/(\d+)$/); return n ? n[1] : /^FC\b/.test(label) ? 'FC' : label.charAt(0).toUpperCase(); }

// Who is on a spot now, and who takes it from them part-way through.
function svHolder(timing, names, running){
  if(names.length < 2) return {who: names[0] || '', then: null};
  const a = suTimingFor(timing, names[0]), b = suTimingFor(timing, names[1]);
  const at = a && a.leaves !== null ? a.leaves : b && b.arrives !== null ? b.arrives : null;
  return running && at !== null && svNow() >= at ? {who: names[1], then: null} : {who: names[0], then: {name: names[1], at}};
}

function svDay(section, date, i){
  const dp = suDaypartsFor(section)[i];
  if(!dp) return null;
  const id = `${section}|${date}|${i}`;
  if(svMemo[id]) return svMemo[id];
  const key = suEvalKey(section, date, dp.name), timing = suDaypartTiming(section, date, i);
  const running = date === today && svNowIndex(section) === i;
  const off = n => typeof rosterIsOff === 'function' && rosterIsOff(date, section, n);
  const rows = ((section === 'foh' ? fohPositions : bohPositions)[dp.name] || []).map((slot, n) => {
    const names = suSplitNames(posAssignments[key + '||' + slot]);
    const away = suOffSchedule(section, date, timing, names) || [];
    const held = names.length > 0 && !names.every(off) && away.length < names.length;
    const h = svHolder(timing, names, running), t = suTimingFor(timing, h.who);
    // Their shift is over and nobody took the spot after them.
    const gone = running && !!t && t.leaves !== null && svNow() >= t.leaves;
    return {slot, rank: n + 1, label: svLabel(slot), zone: svZoneOf(section, slot), names, held, gone, off: names.some(off), away, notes: posNotesFor(key + '||' + slot).length, with: '', ...h};
  });
  // Where each person is: their spot, their trainee's, or leading with no spot of their own.
  const place = {};
  rows.forEach(r => r.names.forEach(n => { if(!place[svLo(n)]) place[svLo(n)] = {name: n, row: r, label: r.label, zone: r.zone}; }));
  const shadow = typeof nhShadowingWho === 'function' ? nhShadowingWho(section, date, i, key) : [];
  shadow.forEach(w => {
    const r = rows.find(x => x.slot === w.trainees[0].slot);
    if(!r) return;
    place[svLo(w.name)] = {name: w.name, row: r, label: r.label, zone: r.zone, trainee: w.trainees[0].name};
    rows.forEach(x => { if(w.trainees.some(t => t.slot === x.slot)) x.with = w.name; });
  });
  const on = availableForDaypart(date, i, suDaypartsFor(section), section).map(p => p.name);
  const leader = section === 'foh' ? posAssignments[key + '||' + SU_LEAD_CAPTAIN] || '' : '';
  if(leader && !place[svLo(leader)]) place[svLo(leader)] = {name: leader, leads: true, label: '', zone: ''};
  const loose = on.filter(n => !place[svLo(n)] && !off(n));
  const floats = loose.filter(n => svIsLead(section, date, n));      // a Team Lead with no spot walks the floor: nothing to fix
  const free = loose.filter(n => !floats.includes(n));
  const sharing = on.filter(n => shadow.some(w => svLo(w.name) === svLo(n))).length;
  const walking = floats.length + (leader && place[svLo(leader)].leads && on.some(n => svLo(n) === svLo(leader)) ? 1 : 0);
  const head = Math.max(0, (timing.people.length ? timing.effective : on.length) - sharing - walking);
  const open = rows.filter(r => r.rank <= head && !r.held);
  return svMemo[id] = {section, date, i, dp, key, timing, running, rows, place, on, leader, free, floats, head, open,
    from: timing.window.startMin, to: timing.window.endMin, any: rows.some(r => r.names.length),
    shown: rows.filter(r => r.names.length || r.rank <= head), left: Math.max(open.length, free.length)};
}
// The day as the person's own name finds it (a sign-in may spell it another way).
function svPlaceOf(d, name){ return d.place[svLo(name)] || Object.values(d.place).find(p => rnSame(p.name, name)) || null; }
function svIsMe(name){ const me = svMe(); return !!name && !!me && (svLo(name) === svLo(me) || rnSame(name, me)); }

// ----- what is next for someone -----
// The end of the shift they are on in this daypart (minutes), or null.
function svShiftEnd(section, date, name, d){
  const e = suRosterFor(section, date).find(p => svLo(p.name) === svLo(name));
  const last = d.i === suDaypartsFor(section).length - 1;
  const b = e ? suShiftBlocks(e).filter(([s, x]) => (last || s < d.to) && x > d.from) : [];
  return b.length ? Math.max(...b.map(x => x[1])) : null;
}
// On the other side of the house once this daypart ends.
function svOtherSide(section, date, name, at){
  const other = section === 'foh' ? 'boh' : 'foh';
  const e = suRosterFor(other, date).find(p => svLo(p.name) === svLo(name));
  return e && suShiftBlocks(e).some(([s, x]) => s <= at + SU_EDGE_MIN && x > at + SU_EDGE_MIN) ? other : '';
}
// {kind: 'to' | 'stays' | 'off' | 'side' | 'leads' | 'none', label, zone, at} or null (nobody is placed yet, nothing to say).
function svNextOf(section, date, i, name){
  const d = svDay(section, date, i), n = svDay(section, date, i + 1), here = d.place[svLo(name)], there = n && n.place[svLo(name)];
  if(there) return there.leads ? {kind: 'leads'} : here && here.label === there.label ? {kind: 'stays'} : {kind: 'to', label: there.label, zone: there.zone};
  if(n && n.on.some(x => svLo(x) === svLo(name))) return n.any ? {kind: 'none'} : null;
  const side = n ? svOtherSide(section, date, name, d.to) : '';
  if(side) return {kind: 'side', side};
  const t = suTimingFor(d.timing, name), end = t && t.leaves !== null ? t.leaves : svShiftEnd(section, date, name, d);
  return end === null ? null : {kind: 'off', at: end};
}
const svSideName = side => side === 'boh' ? 'Kitchen' : 'Front';

// ----- how someone stands on their spot -----
// {kind, icon, en, es, tone, at} or null when there is nothing to say: not
// here, on their way, on a break, handing off, leaving, or a break to come.
// Red is the leaders' alone.
function svStands(d, r, who){
  const {section, date, i} = d, over = svIsOver(section, date, i), t = suTimingFor(d.timing, who), bad = svRole() === 'lead' ? 'is-bad' : '', clock = t ? {in: t.arrives !== null ? suClock(t.arrives) : '', out: t.leaves !== null ? suClock(t.leaves) : ''} : {};
  if(typeof rosterIsOff === 'function' && rosterIsOff(date, section, who)) return {kind: 'off', en: 'Off today', es: esText('Off today'), tone: bad};
  if(r.away.some(a => a.name === who)) return {kind: 'away', en: 'Not scheduled', es: esText('Not on the schedule'), tone: bad};
  if(clock.in && !over && !(date === today && svNow() >= t.arrives)) return {kind: date === today ? 'late' : 'from', icon: SU_ICON_OUT, en: `In at ${clock.in}`, es: esText('in at TIME', clock.in), tone: 'is-warn', at: date === today ? t.arrives : null};
  const end = d.running ? breakCountdowns[breakKeyFor(who, date, section)] : 0;
  if(end > serverNow()) return {kind: 'break', icon: SU_ICON_CUP_SM, en: `Back ${svHm(end)}`, es: esText('on break, back TIME', svHm(end)), tone: ''};
  if(r.then && who === r.who){
    const to = suDisplayName(r.then.name), at = r.then.at !== null ? suClock(r.then.at) : '';
    return {kind: 'hand', icon: SV_SWAP, en: at ? `${to} at ${at}` : `then ${to}`, es: at ? esText('NAME at TIME', to, at) : `${esText('Then').toLowerCase()} ${to}`, tone: ''};
  }
  if(clock.out && d.running && svNow() >= t.leaves) return {kind: 'gone', icon: SV_LEAVE, en: `Left at ${clock.out}`, es: esText('left at TIME', clock.out), tone: bad};
  if(clock.out) return {kind: 'leaves', icon: SV_LEAVE, en: `Leaves ${clock.out}`, es: esText('off at TIME', clock.out), tone: over ? '' : 'is-warn'};
  const b = !over && !completedBreaks[breakKeyFor(who, date, section)] && typeof breakFor === 'function' ? breakFor(section, date, who) : null;
  return b && b.start !== null && b.start >= d.from && b.start < d.to ? {kind: 'cup', icon: SU_ICON_CUP_SM, en: suClock(b.start), es: '', tone: ''} : null;
}
// Where the spot's people go when this part of the day ends: {kind, en, es, tone, zone} or null.
function svGoes(d, r){
  if(!r.held || r.gone) return null;
  const {section, date, i} = d, all = (r.with ? [r.with, r.who] : [r.then ? r.then.name : r.who]).map(n => ({n, x: svNextOf(section, date, i, n)}));
  const {n, x} = all.find(y => y.x && y.x.kind === 'none') || all[0];
  if(!x) return null;
  if(x.kind === 'to') return {kind: 'to', en: x.label, es: esPlace(x.label), tone: '', zone: x.zone};
  if(x.kind === 'stays') return {kind: 'stays', en: 'Stays', es: esText('stays'), tone: 'is-quiet'};
  if(x.kind === 'leads') return {kind: 'leads', en: 'Leads', es: '', tone: ''};
  if(x.kind === 'side') return {kind: 'side', en: svSideName(x.side), es: esText(svSideName(x.side)), tone: 'is-side'};
  if(x.kind === 'off') return {kind: 'off', en: 'Home', es: esText('Goes home'), tone: 'is-quiet'};
  return svIsOver(section, date, i) ? null : {kind: 'none', en: 'No spot', es: esText('No spot yet'), tone: svRole() === 'lead' && !svIsLead(section, date, n) ? 'is-bad' : 'is-quiet'};
}
function svHm(ms){ return breakBackAt(ms).replace(/\s*[AP]M$/i, ''); }

// ----- the floor -----
function svMark(x, more){ return `<span class="sv-mk ${x.tone || ''}${more ? ` ${more}` : ''}"${x.at ? ` data-su-arrives="${x.at}"` : ''}>${x.icon || ''}<span>${x.say ? `<span class="sv-vh">${x.say} </span>` : ''}${escapeHtml(x.en)}${x.es ? esSpan(x.es, true) : ''}</span></span>`; }
function svChip(en, es, tone){ return `<span class="sv-chip${tone ? ` ${tone}` : ''}">${escapeHtml(en)}${es ? esSpan(es) : ''}</span>`; }
function svSpotEl(d, r, cls, inner, tap){
  return tap ? `<button type="button" class="${cls}" data-sv-spot="${escapeHtml(r.slot)}">${inner}</button>` : `<div class="${cls}">${inner}</div>`;
}
// A leader's or a trainer's row: the spot, who is on it with what stands with
// them, where they go next. What doesn't fit on the line is on the sheet, so
// the marks come in the order they matter.
function svRowHtml(d, r, next){
  const {section, date, i} = d, lead = svRole() === 'lead', over = svIsOver(section, date, i), open = !r.names.length, need = d.open.includes(r) && !over;
  const label = `<span class="sv-l">${escapeHtml(r.label)}${esSpan(esPlace(r.label), true)}</span>`, last = x => next && x ? `<span class="sv-x ${x.tone}${x.zone ? ` su-z-${x.zone}` : ''}"><span>${escapeHtml(x.en)}${x.es ? esSpan(x.es, true) : ''}</span></span>` : '';
  if(open){
    // Someone with no spot who could take it, a different one for each open spot.
    const fix = lead && need ? (d.fixes || (d.fixes = svFixes(section, date, i))).find(f => f.slot === r.slot && f.kind === 'put' && !f.spare) : null, n = fix ? suDisplayName(fix.name) : '';
    return svSpotEl(d, r, `sv-r is-open${lead && need ? ' is-bad' : ''}`, `${label}<span class="sv-p"><b>Open${esHtml('Open spot')}</b>${fix ? svMark({en: `Place ${n}`, es: esText('Place NAME', n), tone: 'is-bad'}, 'is-main') : ''}</span>${last(null)}`, true);
  }
  const first = r.with || r.who, own = svStands(d, r, first), theirs = r.with ? svStands(d, r, r.who) : null, st = [own, theirs].find(x => x && x.kind !== 'cup') || null;
  const nh = typeof nhNewHireOn === 'function' ? nhNewHireOn(section, date, r.who) : null, plan = nh && !over && typeof nhPlanOn === 'function' ? nhPlanOn(r.who, date) : null;
  const pair = nh && !r.with && !over && lead && typeof nhPastFirstWeek === 'function' && !nhPastFirstWeek(section, date, r.who, r.slot);
  const leads = d.leader && (svLo(d.leader) === svLo(r.who) || svLo(d.leader) === svLo(r.with)), cup = [own, theirs].find(x => x && x.kind === 'cup');
  const c = lead || svRole() === 'trainer' ? svScore(section, r.slot, first) : null, rated = !r.off && Object.keys(svStrength()).length > 0;
  const dot = rated ? `<i class="su-tier-dot${peaPositionsForSlot(section, r.slot).length ? ` is-${c ? c.tier.key : 'unrated'}` : ' is-na'}"></i>` : '';
  const main = own && own.kind !== 'cup' ? svMark(own, 'is-main') : '';
  const marks = [r.with ? svMark({icon: NH_ICON_PAIR, en: suDisplayName(r.who), say: 'training'}) : '', leads ? svChip('Lead') : '', nh ? svChip(nh.day ? `Day ${nh.day}` : 'New', nh.day ? esText('Day N', nh.day) : esText('New')) : '',
    theirs && theirs.kind !== 'cup' ? svMark(theirs) : '', pair ? svMark({icon: NH_ICON_PAIR, en: 'Pair', es: esText('Pair a trainer')}) : '',
    plan && !nhPlanFits(plan, section, r.slot) ? svChip(`Plan: ${plan.position}`, '', 'is-warn') : '', r.notes ? `<span class="sv-mk sv-note" role="img" aria-label="Has a note">${SU_ICON_NOTE}</span>` : '', cup ? svMark({...cup, say: 'break'}) : ''].filter(Boolean).join('');
  const x = svGoes(d, r), goes = x && x.kind === 'off' && own && own.kind === 'leaves' ? null : x;      // "Leaves 1:30" says it already
  const cls = `sv-r${st ? ` is-${st.kind}` : ''}${svRole() === 'trainer' && (svIsMe(r.who) || svIsMe(r.with)) ? ' is-you' : ''}`;
  return svSpotEl(d, r, cls, `${label}<span class="sv-p">${dot}<b>${escapeHtml(suDisplayName(first))}</b>${main}${marks ? `<span class="sv-mks"><i></i>${marks}</span>` : ''}</span>${last(goes)}`, true);
}
// Everyone else's tile: a name, the spot under it, or that they aren't there just now.
function svTileHtml(d, r){
  const here = r.names.length && (r.held || r.away.length), mine = here && (svIsMe(r.who) || svIsMe(r.with)), first = r.with || r.who;
  const st = here ? svStands(d, r, first) : null, say = st && ['late', 'break', 'gone'].includes(st.kind) ? {...st, tone: st.kind === 'late' ? st.tone : ''} : null;
  const spot = `${escapeHtml(r.label)}${esSpan(esPlace(r.label), true)}`, leads = here && d.leader && [r.who, r.with].some(n => svLo(n) === svLo(d.leader));
  const small = say ? svMark(say) : r.with && here ? svMark({icon: NH_ICON_PAIR, en: `with ${suDisplayName(r.who)}`, es: esText('with NAME', suDisplayName(r.who))}) : `<small>${spot}${leads ? ', leads' : ''}</small>`;
  return svSpotEl(d, r, `sv-t${mine ? ' is-you' : ''}${here ? '' : ' is-open'}${say ? ` is-${say.kind}` : ''}`, `<b>${here ? escapeHtml(suDisplayName(first)) : `Open${esHtml('Open spot')}`}</b>${small}${r.notes ? `<span class="sv-note" role="img" aria-label="Has a note">${SU_ICON_NOTE}</span>` : ''}`, r.notes);
}
// A zone's name, as its spots stand today: Runner alone gives Host's its own.
function svTitle(d, zone){
  const rows = d.shown.filter(r => r.zone === zone), runner = rows.find(r => /^runner$/i.test(r.label));
  if(zone === 'host' && runner) return rows.length > 1 ? 'Host and Runner' : 'Runner';
  return zone === 'extra' && d.section === 'foh' && rows.length === 1 ? rows[0].label : suZoneName(d.section, zone);
}
function svZoneHtml(d, zone, deep, next){
  // Primary 1, Primary 2, then Fries: a spot stands by the others of its name.
  const stem = r => r.label.replace(/\s*\d+$/, ''), all = d.shown.filter(r => r.zone === zone), names = [...new Set(all.map(stem))], rows = names.flatMap(n => all.filter(r => stem(r) === n));
  if(!rows.length) return '';
  const title = svTitle(d, zone), es = d.section === 'boh' ? esPlace(title) || esText(title) : '', h = `${escapeHtml(title)}${esSpan(es, true)}`;
  if(deep) return `<section class="sv-z su-z-${zone}"><h3 class="sv-vh">${h}</h3>${rows.map(r => svRowHtml(d, r, next)).join('')}</section>`;
  const mine = svRole() === 'member' && rows.some(r => svIsMe(r.who) || svIsMe(r.with));
  return `<section class="sv-band su-z-${zone}${mine ? ' is-mine' : ''}"><h3>${h}</h3><div>${rows.map(r => svTileHtml(d, r)).join('')}</div></section>`;
}
function svDeep(){ return ['lead', 'trainer'].includes(svRole()); }
function svFloorHtml(d){
  if(!d.shown.length) return `<p class="sv-none">${d.on.length ? `Nobody is placed yet.${esLine('Nobody is placed yet.')}` : `No schedule for this part of the day yet.${esLine('No schedule for this part of the day yet.')}`}</p>`;
  const deep = svDeep(), n = svDay(d.section, d.date, d.i + 1), next = deep && !!n && n.any && !svIsOver(d.section, d.date, d.i);
  const head = deep ? `<div class="sv-ch" aria-hidden="true"><span>Now${esHtml('Now')}</span>${next ? `<span>At ${suClock(d.to)}</span>` : ''}</div>` : '';
  return `<div class="sv-floor${deep ? '' : ' is-clean'}${next ? ' has-next' : ''}" style="--sv-n:${d.shown.length}"><div class="sv-zs">${SV_COLS[d.section].map(col => `<div class="sv-col">${head}${col.map(z => svZoneHtml(d, z, deep, next)).join('')}</div>`).join('')}</div></div>`;
}
function svLooseHtml(d){
  const role = svRole(), over = svIsOver(d.section, d.date, d.i), all = [...d.free, ...d.floats];
  if(!all.length || over || !d.any || !svDeep()) return '';
  const chip = n => { const end = svShiftEnd(d.section, d.date, n, d), name = `<b>${escapeHtml(suDisplayName(n))}</b>${end !== null ? `<small>to ${suClock(end)}</small>` : ''}`; return role === 'lead' ? `<button type="button" data-sv-who="${escapeHtml(n)}">${name}</button>` : `<span>${name}</span>`; };
  return `<div class="sv-loose"><span>No spot yet${esLine('No spot yet')}</span><div>${all.map(chip).join('')}</div></div>`;
}

// ----- the parts of the day -----
// Their names in the slab, the open one in ink. NOW says which is on the clock
// while another is open; red counts what is still to place.
function svPillsHtml(section, date, cur){
  const role = svRole(), nowI = date === today ? svNowIndex(section) : -1;
  return `<nav class="sv-dps" role="tablist" aria-label="Part of the day">${suDaypartsFor(section).map((dp, i) => {
    const d = role === 'lead' && !svIsOver(section, date, i) ? svDay(section, date, i) : null;
    const mark = d && d.left ? `<span class="sv-cnt" aria-label="${d.left} to place">${d.left}</span>` : '';
    return `<button type="button" role="tab" aria-selected="${i === cur}" class="sv-dp${i === cur ? ' is-on' : ''}${date === today && i < nowI ? ' is-over' : ''}" data-su-daypart="${escapeHtml(dp.name)}"><span>${escapeHtml(suShortDaypart(dp.name))}${esSpan(esDaypart(dp.name), true)}</span>${mark}${i === nowI && i !== cur ? '<i class="dl-now">NOW</i>' : ''}</button>`;
  }).join('')}</nav>`;
}
// The line over the floor: who leads and how long is left, then what changes next.
function svLeft(min){ return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`; }
function svLeftHtml(min){ return `${svLeft(min)} left${esHtml('TIME left', svLeft(min))}`; }
function svOverHtml(d, names){
  const {section, date, i} = d, over = svIsOver(section, date, i), lead = svRole() === 'lead', last = i === suDaypartsFor(section).length - 1;
  const when = d.running && d.to >= svNow() ? `<span class="sv-in is-left" data-su-until="${d.to}">${svLeftHtml(d.to - svNow())}</span>` : `<span>${suClock(d.from)} to ${last ? 'close' : suClock(d.to)}</span>`;
  const gap = section === 'foh' && !d.leader && lead && !over && d.on.length, who = d.leader ? `<span class="sv-by-who"><b>${escapeHtml(suDisplayName(d.leader))}</b> ${over ? 'led' : 'leads'}, </span>` : gap ? '<span class="sv-by-who"><b class="is-bad">Nobody leads</b>, </span>' : '';
  const by = lead && section === 'foh' && date >= today && suCanChooseLead() ? `<button type="button" class="sv-by" data-dl-open="${dlBlockOf(d.dp.name).id}" data-dl-date="${date}">${who}${when}</button>` : `<p class="sv-by">${who}${when}</p>`;
  return `<div class="sv-over${names ? ' has-names' : ''}">${by}${svDeep() ? svBarHtml(d) : ''}</div>`;
}

// ----- the person's own card -----
// Their day in order: [{side, i, from, to, p}], one entry while they stay put.
function svMyDay(name, date){
  const on = rnOnRoster(name, date).filter(o => o.side === 'foh' || o.side === 'boh'), steps = [], ends = [];
  ['foh', 'boh'].forEach(side => {
    const blocks = on.filter(o => o.side === side).flatMap(o => suShiftBlocks(o.entry));
    blocks.forEach(b => ends.push(b[1]));
    const dps = suDaypartsFor(side);
    dps.forEach((dp, i) => {
      const d = svDay(side, date, i), p = svPlaceOf(d, name), last = i === dps.length - 1;
      const inside = blocks.filter(([s, e]) => (last || s < d.to) && e > d.from);
      if(!p && !inside.length) return;
      const from = inside.length ? Math.max(d.from, Math.min(...inside.map(b => b[0]))) : d.from;
      const end = inside.length ? Math.max(...inside.map(b => b[1])) : d.to, to = last ? end : Math.min(d.to, end);
      if(!p && to - from < 30) return;
      steps.push({side, i, from, to, p});
    });
  });
  steps.sort((a, b) => a.from - b.from);
  const out = [];
  steps.forEach(s => {
    const l = out[out.length - 1];
    if(l && l.side === s.side && Math.abs(l.to - s.from) <= SU_EDGE_MIN && (l.p ? l.p.label : '') === (s.p ? s.p.label : '') && !!l.p === !!s.p) l.to = s.to;
    else out.push({...s});
  });
  return {name: on.length ? on[0].entry.name : name, steps: out, end: ends.length ? Math.max(...ends) : out.length ? out[out.length - 1].to : 0};
}
function svSpotWord(p){ return !p ? `No spot yet${esHtml('No spot yet')}` : p.leads ? 'Leading' : `${escapeHtml(p.label)}${esSpan(esPlace(p.label))}`; }
function svAnd(a){ return a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}` : a[0] || ''; }
function svOwnHtml(date){
  const me = svMe(), role = svRole();
  if(!me || date < today || !(role === 'member' || role === 'trainer')) return '';
  const day = svMyDay(me, date), now = date === today ? svNow() : -1;
  if(!day.steps.length || now >= day.end) return '';
  const k = day.steps.findIndex(s => now < s.to);
  if(k < 0) return '';
  const cur = day.steps[k], on = now >= cur.from, next = day.steps[k + 1], t = suClock(cur.from);
  // The daypart the card speaks of: the one on the clock inside a longer stretch.
  const dps = suDaypartsFor(cur.side), at = on ? svNowIndex(cur.side) : cur.i, d = svDay(cur.side, date, at >= 0 && at < dps.length ? at : cur.i);
  const p = svPlaceOf(d, day.name) || cur.p, trainee = typeof nhTraineesOf === 'function' ? nhTraineesOf(cur.side, date, d.i, day.name)[0] : '';
  const nh = trainee ? nhNewHireOn(cur.side, date, trainee) : null, who = trainee ? suDisplayName(trainee) : '';
  const small = trainee && on ? `You’re with ${escapeHtml(who)}${nh && nh.day ? `, day ${nh.day}` : ''}${esHtml('You’re with NAME', who, nh && nh.day)}`
    : on ? `Until ${suClock(cur.to)} you’re on${esHtml('Until TIME you’re on', suClock(cur.to))}` : k ? `You’re back at ${t}${esHtml('You’re back at TIME', t)}` : `You start at ${t}${esHtml('You start at TIME', t)}`;
  const rest = [];
  if(next && next.from > cur.to + SU_EDGE_MIN) rest.push([cur.to, `Off until ${suClock(next.from)}${esHtml('Off until TIME', suClock(next.from))}`]);
  else if(next) rest.push([next.from, svSpotWord(next.p)]);
  rest.push([day.end, `Go home${esHtml('Go home')}`]);
  const row = p && p.row, title = row ? svTitle(d, row.zone) : '';
  const mates = role === 'member' && row && !trainee ? d.shown.filter(r => r.names.length && r !== row && svTitle(d, r.zone) === title && r.held && (!d.running || svHere(d, r.who))).flatMap(r => r.with ? [r.with, r.who] : [r.who]).map(suDisplayName) : [];
  const tr = role === 'member' && typeof nhTrainerFor === 'function' && nhNewHireOn(cur.side, date, day.name) ? nhTrainerFor(cur.side, date, d.i, day.name) : null;
  const notes = row ? posNotesFor(d.key + '||' + row.slot) : [], note = notes[notes.length - 1];
  const foot = [tr ? `Your trainer:${esHtml('Your trainer')} <b>${escapeHtml(suDisplayName(tr.name))}</b>` : '',
    mates.length ? `With you in ${escapeHtml(title)}:${esHtml('With you in ZONE', esPlace(title) || esText(title))} <b>${escapeHtml(svAnd(mates))}</b>` : '',
    note ? `Note from ${escapeHtml(note.by)}:${esHtml('Note')} <b>${escapeHtml(note.text)}</b>` : ''].filter(Boolean);
  const big = row ? (row.label.match(/\d+$/) || [''])[0] : '';
  return `<section class="sv-own${row ? ` su-z-${row.zone}` : ''}" aria-label="Your spot">${big ? `<i aria-hidden="true">${big}</i>` : ''}<small>${small}</small><strong${on ? '' : ` data-su-arrives="${date === today ? cur.from : 9999}"`}>${svSpotWord(p)}</strong>
      <ol>${rest.map(([m, w]) => `<li><span>${suClock(m)}</span> <b>${w}</b></li>`).join('')}</ol>
    ${foot.map(f => `<p>${f}</p>`).join('')}</section>`;
}

// ----- the change coming up -----
function svIn(min){ return min < 1 ? 'now' : min < 60 ? `in ${min} min` : `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`; }
function svInHtml(d){
  if(!d.running) return '';
  const m = d.to - svNow();
  return m < 0 ? '' : `<span class="sv-in" data-su-until="${d.to}">, ${svIn(m)}</span>`;
}
function svChange(section, date, i){
  const d = svDay(section, date, i), n = svDay(section, date, i + 1);
  if(!n || svIsOver(section, date, i)) return null;
  const move = [], stay = [], home = [], on = [], seen = new Set();
  const here = [...Object.values(d.place).map(p => p.name), ...d.free, ...d.floats];
  here.forEach(name => {
    if(seen.has(svLo(name))) return;
    seen.add(svLo(name));
    const a = d.place[svLo(name)] || null, b = n.place[svLo(name)] || null;
    if(typeof rosterIsOff === 'function' && rosterIsOff(date, section, name)) return;
    if(b){ (a && a.label === b.label && !a.leads === !b.leads ? stay : move).push({name, a, b}); return; }
    if(n.on.some(x => svLo(x) === svLo(name))) return;                    // still here, no spot yet: under To place
    const side = svOtherSide(section, date, name, d.to);
    if(side){ move.push({name, a, side}); return; }
    const t = suTimingFor(d.timing, name), end = t && t.leaves !== null ? t.leaves : null;
    if(t && !(d.running && end !== null && svNow() >= end)) home.push({name, at: end});      // already gone: nothing left to happen
  });
  Object.values(n.place).forEach(b => { if(!seen.has(svLo(b.name)) && !b.leads) on.push({name: b.name, b}); });
  const rank = x => x.b && x.b.row ? x.b.row.rank : 99;
  move.sort((a, b) => rank(a) - rank(b)); on.sort((a, b) => rank(a) - rank(b));
  return {d, n, at: suClock(d.to), move, stay, home, on, left: n.left};
}
function svBarHtml(d){
  const role = svRole(), x = role === 'lead' || role === 'trainer' ? svChange(d.section, d.date, d.i) : null;
  if(!x || !(x.d.any || x.n.any || x.n.on.length)) return '';
  const parts = [x.move.length ? `${x.move.length} move` : '', x.home.length ? `${x.home.length} go${x.home.length === 1 ? 'es' : ''} home` : '', x.on.length ? `${x.on.length} come${x.on.length === 1 ? 's' : ''} on` : ''].filter(Boolean);
  const es = [x.move.length ? esText('N move', x.move.length) : '', x.home.length ? esText('N go home', x.home.length) : '', x.on.length ? esText('N come on', x.on.length) : ''].filter(Boolean).join(', ');
  const said = !x.n.any ? `nobody placed yet${esLine('Nobody is placed yet')}` : parts.length ? `${parts.join(', ')}${esSpan(es, true)}` : `everyone stays put${esLine('Everyone stays put')}`;
  return `<button type="button" class="sv-chg${x.n.any ? '' : ' is-said'}" data-sv-change="1"><b>At ${x.at}<span class="sv-vh"> change</span></b><small>${said}</small>${x.left ? `<em class="sv-left${role === 'lead' ? ' is-bad' : ''}">${x.left} to place${esHtml('N to place', x.left)}</em>` : ''}${SV_CHEV}</button>`;
}

// ----- scores, who could cover, what to fix -----
// Someone's latest score on a spot's position (Levelset), or null.
function svScore(section, slot, name){
  const known = svMemo.scores || (svMemo.scores = {}), id = `${section}|${slot}|${name}`;
  if(id in known) return known[id];
  const s = svStrength(), names = Object.keys(s), who = names.length ? peaMatchName(name, names) : null;
  return known[id] = !who ? null : peaPositionsForSlot(section, slot).map(pos => s[who].positions[pos] && {...s[who].positions[pos], pos}).filter(Boolean).sort((a, b) => b.avg - a.avg)[0] || null;
}
function svScoreHtml(section, slot, name){
  if(!peaPositionsForSlot(section, slot).length || !Object.keys(svStrength()).length) return '';
  const c = svScore(section, slot, name), pos = peaPositionsForSlot(section, slot)[0].replace(/^DT /, '');
  return c ? `<span><i class="su-tier-dot is-${c.tier.key}"></i>${c.avg.toFixed(1)} on ${escapeHtml(c.pos.replace(/^DT /, ''))}</span>` : `<span>Not rated on ${escapeHtml(pos)}${esHtml('Not rated')}</span>`;
}
function svBest(section, date, i, slot, names){
  return names.map(name => ({name, cell: svScore(section, slot, name)})).sort((a, b) => (b.cell ? b.cell.avg : 1.6) - (a.cell ? a.cell.avg : 1.6))[0] || null;
}
function svHere(d, name){
  const t = suTimingFor(d.timing, name);
  if(typeof rosterIsOff === 'function' && rosterIsOff(d.date, d.section, name)) return false;
  if(!d.running) return !!t;
  return !!t && !(t.arrives !== null && svNow() < t.arrives) && !(t.leaves !== null && svNow() >= t.leaves) && !(breakCountdowns[breakKeyFor(name, d.date, d.section)] > serverNow());
}
// Who could take a spot now, best first: nobody with a spot of their own
// first, then people on spots that matter less, by their score there.
function svPaired(d, name){
  const {section, date, i} = d;
  return !!((typeof nhNewHireOn === 'function' && nhNewHireOn(section, date, name) && nhTrainerFor(section, date, i, name)) || (typeof nhTraineesOf === 'function' && nhTraineesOf(section, date, i, name).length));
}
function svCovers(d, r, most){
  const {section} = d, paired = n => svPaired(d, n);
  const same = x => peaPositionsForSlot(section, x.slot).join() === peaPositionsForSlot(section, r.slot).join() && peaPositionsForSlot(section, r.slot).length > 0;
  const pts = n => { const c = svScore(section, r.slot, n); return c ? c.avg : 1.6; };
  const list = [...d.free, ...d.floats].filter(n => svHere(d, n) && !paired(n)).map(name => ({name, row: null, n: pts(name) + 1.2}));
  d.rows.forEach(x => {
    if(x === r || !x.held || x.rank <= r.rank || !svHere(d, x.who) || paired(x.who)) return;
    list.push({name: x.who, row: x, n: pts(x.who) + x.rank * 0.05 + (same(x) ? 0.25 : 0)});
  });
  return list.sort((a, b) => b.n - a.n).slice(0, most || SV_COVERS).map(c => ({...c, same: !!c.row && same(c.row), wait: !!c.row && c.row.rank > Math.max(1, d.head) * 0.75}));
}
// A captain's spot takes a leader, whoever leads the part of the day works one
// of their own spots (setup-rules.js), and nobody goes where they are Not Yet.
function svMayHold(d, slot, name){
  if(d.section === 'foh' && svLo(dlLeadOf(d.date, d.dp.name) || '') === svLo(name) && !SU_LEAD_HOME_SLOTS.some(re => re.test(slot))) return false;
  if(SU_CAPTAIN_RE.test(slot) && !suLeaderRole(d.section, d.date, name, svStrength())) return false;
  const c = svScore(d.section, slot, name);
  return !c || c.tier.key !== 'notyet';
}
// Who could leave their spot for this one.
function svMovers(d, r, used){ return svCovers(d, r, 99).filter(c => c.row && c.row.names.length === 1 && !used.has(c.name) && svMayHold(d, r.slot, c.name)); }
// Someone on a spot past what today's people reach, for one that is needed.
function svSpare(d, r, used){ return svMovers(d, r, used).find(c => c.row.rank > d.head) || null; }
// A leader off a spot that takes anyone, and someone with no spot into it: {name, row, then}.
function svShuffle(d, r, used, free){
  for(const c of svMovers(d, r, used)){
    if(SU_CAPTAIN_RE.test(c.row.slot)) continue;
    const then = svBest(d.section, d.date, d.i, c.row.slot, free.filter(n => svMayHold(d, c.row.slot, n)));
    if(then) return {...c, then: then.name};
  }
  return null;
}
// What is still to place in a daypart, each with its fix. `when` names the
// part of the day in the title (Build lists several at once).
function svFixes(section, date, i, when){
  const d = svDay(section, date, i), used = new Set(), out = [];
  const at = when ? ` at ${suShortDaypart(d.dp.name)}` : '', en = when ? ` en ${esDaypart(d.dp.name)}` : '', place = l => esPlace(l) || l;
  const noSpot = name => ({title: `${suDisplayName(name)} has no spot${at}`, es: esText('NAME has no spot', suDisplayName(name)) + en});
  // Someone who takes over a spot when its person leaves.
  d.timing.pairs.forEach(p => {
    const r = d.rows.find(x => x.names.length === 1 && svLo(x.who) === svLo(p.out));
    const name = d.free.find(n => svLo(n) === svLo(p.in));
    if(!r || !name) return;
    used.add(name);
    out.push({kind: 'hand', slot: r.slot, name, ...noSpot(name), say: `${r.label} is free when ${suDisplayName(r.who)} leaves at ${suClock(p.at)}.`, sayEs: esText('SPOT is free when NAME leaves at TIME', place(r.label), suDisplayName(r.who), suClock(p.at)), btn: 'Hand off', btnEs: esText('Hand off')});
  });
  const free = () => d.free.filter(n => !used.has(n));
  d.open.forEach(r => {
    // Build keeps a captain's spot for a leader while there is one to be had.
    const cap = !!when && SU_CAPTAIN_RE.test(r.slot), who = r.names.length ? suDisplayName(r.who) : '', title = who ? `${who} is on ${r.label}${at} and ${r.off ? 'is off today' : 'isn’t on the schedule'}` : `${r.label} is open${at}`;
    const es = who ? esText(r.off ? 'NAME is on SPOT, off today' : 'NAME is on SPOT, not on the schedule', who, place(r.label) + en) : esText('SPOT is open', place(r.label)) + en;
    let best = svBest(section, date, i, r.slot, cap ? free().filter(n => svMayHold(d, r.slot, n)) : free());
    const chain = cap && !best ? svShuffle(d, r, used, free()) : null;
    if(chain){
      const a = suDisplayName(chain.name), b = suDisplayName(chain.then), l = chain.row.label;
      used.add(chain.name); used.add(chain.then);
      out.push({kind: 'chain', slot: r.slot, name: chain.name, from: chain.row.slot, then: chain.then, title, es, say: `${a} can lead it, and ${b} takes ${l}.`, sayEs: esText('NAME can lead it, NAME takes SPOT', a, b, place(l)), btn: 'Move both', btnEs: esText('Move both')});
      return;
    }
    const spare = best ? null : svSpare(d, r, used), sn = spare ? suDisplayName(spare.name) : '', low = cap && !best && !spare;
    if(low) best = svBest(section, date, i, r.slot, free());
    const n = best ? suDisplayName(best.name) : '', score = best && best.cell ? best.cell.avg.toFixed(1) : '';
    if(best) used.add(best.name);
    if(spare) used.add(spare.name);
    out.push({kind: best || spare ? 'put' : 'pick', slot: r.slot, name: best ? best.name : spare ? spare.name : '', spare: !!spare, title, es,
      say: (low ? 'No leader is free. ' : '') + (best ? `${n} has no spot${score ? ` and is a ${score} there` : ''}.` : spare ? `${sn} is on ${spare.row.label}, which can wait.` : 'Everyone on shift has a spot.'),
      sayEs: (low ? `${esText('No leader is free')}. ` : '') + (best ? esText('NAME has no spot, SCORE there', n, score) : spare ? esText('NAME is on SPOT, which can wait', sn, place(spare.row.label)) : esText('Everyone on shift has a spot.')),
      btn: best ? `Place ${n}` : spare ? `Move ${sn}` : 'Choose', btnEs: best ? esText('Place NAME', n) : spare ? esText('Move NAME', sn) : esText('Choose')});
  });
  const spare = d.rows.filter(r => !r.names.length && !d.open.includes(r));
  free().forEach(name => {
    const r = spare.shift(), end = svShiftEnd(section, date, name, d), t = end !== null ? suClock(end) : '';
    out.push({kind: r ? 'put' : 'who', slot: r ? r.slot : '', name, ...noSpot(name),
      say: `${t ? `Here until ${t}. ` : ''}${r ? `${r.label} isn’t used then.` : 'Every other spot is taken.'}`, sayEs: `${t ? `${esText('Here until TIME', t)}. ` : ''}${r ? esText('SPOT isn’t used then.', place(r.label)) : esText('Every other spot is taken.')}`,
      btn: r ? `Add ${r.label}` : 'Choose', btnEs: r ? esText('Add SPOT', place(r.label)) : esText('Choose')});
  });
  return out;
}

// ----- sheets -----
function svDo(kind, i, slot, name, label, red){
  return `<button type="button" class="sv-btn${red ? ' is-go' : ''}" data-sv-do="${kind}" data-i="${i}" data-slot="${escapeHtml(slot || '')}" data-name="${escapeHtml(name || '')}">${label}</button>`;
}
function svAv(name){ return `<span class="ro-initials is-sm" aria-hidden="true">${escapeHtml(typeof rnInitials === 'function' ? rnInitials(name) : suInitials(name))}</span>`; }
function svHead(title, sub){ return `<div class="sv-h"><h2 class="sp-name">${title}</h2>${sub ? `<p>${sub}</p>` : ''}</div>`; }
function svSec(label, es, tag){ return `<h3 class="sv-sec">${tag || ''}<span>${label}${es ? esSpan(es) : ''}</span></h3>`; }

function svChangeSheet(section, date, i){
  const x = svChange(section, date, i);
  if(!x) return '';
  const fix = svMayFix(date, i + 1), fixes = svFixes(section, date, i + 1), names = a => escapeHtml(svAnd(a.map(y => suDisplayName(y.name) + (y.at ? ` (${suClock(y.at)})` : ''))));
  const spot = p => !p ? 'no spot' : p.leads ? 'Leading' : `${escapeHtml(p.label)}${esSpan(esPlace(p.label), true)}`;
  const dd = (en, es, v) => v ? `<dt>${en}${esSpan(es, true)}</dt><dd>${v}</dd>` : '';
  const body = `${fixes.length ? `${svSec(fix ? 'To place' : 'Still being placed', fix ? esText('To place') : esText('Still being placed'), `<em class="sv-cnt${fix ? '' : ' is-quiet'}">${x.left}</em>`)}
      <ul class="sv-list">${fixes.map(f => `<li class="sv-fix"><p><b>${escapeHtml(f.title)}${esSpan(f.es, true)}</b>${fix ? `<span>${escapeHtml(f.say)}${esSpan(f.sayEs, true)}</span>` : ''}</p>${fix ? svDo(f.kind, i + 1, f.slot, f.name, `${escapeHtml(f.btn)}${esSpan(f.btnEs, true)}`) : ''}</li>`).join('')}</ul>` : ''}
    ${x.move.length ? `${svSec('Who moves', esText('Who moves'))}<ul class="sv-list is-moves">${x.move.map(m => `<li class="sv-mv${svIsMe(m.name) ? ' is-you' : ''}"><b>${escapeHtml(suDisplayName(m.name))}</b><span>${spot(m.a)}</span>${SV_CHEV}<strong class="${m.b && m.b.zone ? `su-z-${m.b.zone}` : ''}">${m.side ? `${svSideName(m.side)}${esHtml(svSideName(m.side))}` : spot(m.b)}</strong></li>`).join('')}</ul>` : ''}
    <dl class="sv-dl">${dd('Coming on', esText('Coming on'), x.on.map(o => `${escapeHtml(suDisplayName(o.name))} to ${escapeHtml(o.b.label)}`).join(', '))}${dd('Going home', esText('Going home'), names(x.home))}${dd('Staying put', esText('Staying put'), names(x.stay))}</dl>`;
  const a = suShortDaypart(x.d.dp.name), b = suShortDaypart(x.n.dp.name);
  return suSheetFrame(`The ${x.at} change`, body, svHead(`The ${x.at} change${esHtml('TIME change', x.at)}`, `${escapeHtml(a)} to ${escapeHtml(b)}${svInHtml(x.d)}`));
}

function svCoverRows(d, r, may){
  const verb = r.held && !r.gone ? 'Cover' : 'Place', list = svCovers(d, r);
  if(!list.length) return `<p class="sv-none is-in">Nobody else on shift can step in right now.${esLine('Nobody else on shift can step in right now.')}</p>`;
  return `<ul class="sv-list">${list.map(c => `<li class="sv-cv">${svAv(c.name)}<p><b>${escapeHtml(suDisplayName(c.name))}</b>${svScoreHtml(d.section, r.slot, c.name)}<span>${c.row ? `On ${escapeHtml(c.row.label)}${c.same ? ', same position' : c.wait ? ', which can wait' : ''}${esHtml(c.same ? 'On SPOT, same position' : c.wait ? 'On SPOT, which can wait' : 'On SPOT', esPlace(c.row.label))}` : `No spot right now${esHtml('No spot right now')}`}</span></p>${may ? svDo('put', d.i, r.slot, c.name, `${verb}${esLine(verb)}`) : ''}</li>`).join('')}</ul>`;
}
function svNotesHtml(d, r, may){
  const notes = posNotesFor(d.key + '||' + r.slot);
  if(!notes.length) return '';
  return `${svSec('Notes', esText('Note'))}<div class="su-notes">${notes.map(n => `<div class="su-notes-item"><div>${escapeHtml(n.text)}<div class="su-notes-meta">${suNoteStampHtml(n)}</div></div></div>`).join('')}</div>`;
}
function svSpotSheet(section, date, i, slot){
  const d = svDay(section, date, i), r = d.rows.find(x => x.slot === slot), role = svRole();
  if(!r) return '';
  const may = svMayFix(date, i), over = svIsOver(section, date, i), time = `${suClock(d.from)} to ${d.i === suDaypartsFor(section).length - 1 ? 'close' : suClock(d.to)}`;
  const label = `${escapeHtml(r.label)}${esSpan(esPlace(r.label))}`;
  if(role !== 'lead' && role !== 'trainer') return r.notes ? suSheetFrame(r.label, svNotesHtml(d, r), svHead(label, r.who ? escapeHtml(suDisplayName(r.who)) : '')) : '';
  const act = (attr, icon, en, hint) => `<button type="button" class="sp-act" ${attr}><span class="sp-act-icon">${SP_ICON[icon]}</span><span class="sp-act-text"><b>${en}${esSpan(esText(en))}</b><small>${hint}${esSpan(esText(hint))}</small></span></button>`;
  const s = escapeHtml(slot);
  if(!r.names.length){
    const body = `${over ? '' : `${svSec('Who can take it', esText('Who can take it'))}${svCoverRows(d, r, may)}`}${svNotesHtml(d, r)}
      ${may ? `<div class="sp-acts sv-acts">${act(`data-sv-pick="${s}"`, 'change', 'Someone else', 'Everyone on shift')}${act(`data-su-note="${s}"`, 'note', 'Note', 'For the next person')}</div>` : ''}`;
    return suSheetFrame(`${r.label} is open`, body, svHead(`${label} is open`, `${escapeHtml(suShortDaypart(d.dp.name))}, ${time}`));
  }
  const who = r.who, first = escapeHtml(suDisplayName(who)), n = svNextOf(section, date, i, who), end = svShiftEnd(section, date, who, d);
  const then = r.then ? ` until ${r.then.at !== null ? suClock(r.then.at) : 'the hand off'}, then ${escapeHtml(suDisplayName(r.then.name))} takes over` : !n ? '' : n.kind === 'to' ? ` until ${suClock(d.to)}, then ${escapeHtml(n.label)}` : n.kind === 'side' ? ` until ${suClock(d.to)}, then ${svSideName(n.side)}` : n.kind === 'none' && !over ? ` until ${suClock(d.to)}, then no spot yet` : '';
  const sub = r.gone ? `${label}. Left at ${suClock(suTimingFor(d.timing, who).leaves)}.${esLine('left at TIME', suClock(suTimingFor(d.timing, who).leaves))}` : r.off ? `${label}. Off today.${esLine('Off today')}` : r.away.some(a => a.name === who) ? `${label}. Not on the schedule.${esLine('isn’t on the schedule')}` : `${label}${then}.${end !== null ? ` Here until ${suClock(end)}.${esLine('Here until TIME', suClock(end))}` : ''}`;
  const nh = typeof nhNewHireOn === 'function' ? nhNewHireOn(section, date, who) : null;
  const tags = `${nh ? nhTagHtml(nh) : ''}${role === 'lead' && typeof nhPlanTagHtml === 'function' ? nhPlanTagHtml(section, date, who, slot, 'pick') : ''}`;
  if(suSheet.trade && may) return svTradeSheet(d, r, first);
  const pair = r.gone ? '' : may && typeof nhPairSheetHtml === 'function' ? (nhPairSheetHtml(section, date, i, who, slot) || nhTrainerSheetHtml(section, date, i, who)) : r.with ? `<p class="sv-with">With ${escapeHtml(r.with)}${esHtml('with NAME', suDisplayName(r.with))}</p>` : '';
  const need = r.held && !r.gone ? `If ${first} has to step away` : 'Who can take it';
  const body = `${over ? '' : `${svSec(need, r.held && !r.gone ? esText('If NAME has to step away', suDisplayName(who)) : esText('Who can take it'))}${svCoverRows(d, r, may)}`}
    ${may ? `<div class="sp-acts sv-acts">${r.gone ? '' : act('data-sv-trade="1"', 'handoff', 'Trade spots', 'Two people swap')}${act(`data-sv-pick="${s}"`, 'change', 'Someone else', 'Everyone on shift')}${svOn() || r.gone ? '' : act(`data-su-handoff="${s}"`, 'handoff', 'Hand off', 'Split it mid-shift')}${act(`data-su-note="${s}"`, 'note', 'Note', 'For the next person')}${svOn() ? '' : act(`data-bd-clear="${s}"`, 'clear', 'Clear', 'Empty this spot')}${r.off || r.gone ? '' : act(`data-sv-off="${escapeHtml(who)}"`, 'clear', 'Off the roster', 'Called in or went home').replace('class="sp-act"', 'class="sp-act is-bad"')}</div>` : ''}
    ${svNotesHtml(d, r)}${pair}`;
  return suSheetFrame(who, body, svHead(`${escapeHtml(who)}${tags}`, sub));
}
function svTradeSheet(d, r, first){
  const list = d.rows.filter(x => x !== r && x.held).map(x => `<li class="sv-cv">${svAv(x.who)}<p><b>${escapeHtml(suDisplayName(x.who))}</b><span>On ${escapeHtml(x.label)}${esHtml('On SPOT', esPlace(x.label))}</span>${svScoreHtml(d.section, r.slot, x.who)}</p>${svDo('trade', d.i, r.slot, x.slot, `Trade${esLine('Trade')}`)}</li>`).join('');
  return suSheetFrame(`Trade ${r.label}`, `<ul class="sv-list">${list}</ul>`, svHead(`Trade with ${first}`, `${escapeHtml(r.label)}${esSpan(esPlace(r.label))}. Two people swap spots.${esLine('Two people swap')}`));
}
// Someone with no spot: where they can go.
function svWhoSheet(section, date, i, name){
  const d = svDay(section, date, i), end = svShiftEnd(section, date, name, d), may = svMayFix(date, i);
  const list = [...d.open, ...d.rows.filter(r => !r.names.length && !d.open.includes(r)).slice(0, 4)];
  const rows = list.map(r => `<li class="sv-cv"><span class="sv-n su-z-${r.zone}">${escapeHtml(svBadge(r.label))}</span><p><b>${escapeHtml(r.label)}${esSpan(esPlace(r.label))}</b>${svScoreHtml(section, r.slot, name)}<span>${d.open.includes(r) ? `Needed${esHtml('Needed')}` : `Extra${esHtml('Extra')}`}</span></p>${may ? svDo('put', i, r.slot, name, `Place${esLine('Place')}`) : ''}</li>`).join('');
  return suSheetFrame(name, `${svSec('Where they can go', esText('Where they can go'))}${rows ? `<ul class="sv-list">${rows}</ul>` : `<p class="sv-none is-in">Every spot is filled.${esLine('Every spot is filled.')}</p>`}${may ? `<div class="sp-acts sv-acts">${`<button type="button" class="sp-act is-bad" data-sv-off="${escapeHtml(name)}"><span class="sp-act-icon">${SP_ICON.clear}</span><span class="sp-act-text"><b>Off the roster${esHtml('Off the roster')}</b><small>Called in or went home${esHtml('Called in or went home')}</small></span></button>`}</div>` : ''}`,
    svHead(escapeHtml(name), `No spot yet.${end !== null ? ` Here until ${suClock(end)}.` : ''}${esLine('No spot yet')}${end !== null ? esLine('Here until TIME', suClock(end)) : ''}`));
}
// setups-board.js suSheetHtml hands these over; dpIndex is the daypart open.
function svSheetHtml(section, date, dpIndex){
  return suSheet.kind === 'svChange' ? svChangeSheet(section, date, dpIndex) : suSheet.kind === 'svWho' ? svWhoSheet(section, date, dpIndex, suSheet.name) : svSpotSheet(section, date, dpIndex, suSheet.slot);
}

// ----- changing something -----
// One change: `fn` edits the saved maps, the strip says it with Undo.
function svEdit(date, text, fn, ms){
  if(typeof siMayChange === 'function' && !siMayChange('posAssignments')){ siOpen(siWhy(['posAssignments'])); return false; }
  const maps = {posAssignments, posVacancyFlags, trainPairs}, was = Object.fromEntries(Object.entries(maps).map(([k, m]) => [k, {...m}]));
  fn();
  const changes = [];
  Object.entries(maps).forEach(([k, m]) => new Set([...Object.keys(was[k]), ...Object.keys(m)]).forEach(key => { if(was[k][key] !== m[key]) changes.push([k, key, was[k][key], m[key]]); }));
  if(!changes.length) return false;
  svUndo = {date, changes};
  touchLastUpdated(date);
  renderAllDayparts();
  svToast(typeof text === 'function' ? text() : text, true, ms);
  saveState();
  return true;
}
// Back to what it was, except anything changed again since (another phone's save too).
function svTakeBack(){
  const u = svUndo;
  svUndo = null;
  if(!u || (typeof siMayChange === 'function' && !siMayChange('posAssignments'))) return;
  const maps = {posAssignments, posVacancyFlags, trainPairs};
  let kept = 0;
  u.changes.forEach(([k, key, was, now]) => {
    if(maps[k][key] !== now){ kept++; return; }
    if(was === undefined) delete maps[k][key]; else maps[k][key] = was;
  });
  touchLastUpdated(u.date);
  renderAllDayparts();
  svToast(kept ? 'Put back, except what changed since' : 'Put back');
  saveState();
}
function svToast(text, undo, ms){
  showToast(text);
  const t = document.querySelector('.toast');
  if(!t || !undo) return;
  t.classList.add('has-undo');
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = 'Undo';
  b.addEventListener('click', svTakeBack);
  t.appendChild(b);
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => t.classList.remove('show'), ms || 8000);
}
// `name` takes `slot`: off any other spot in that daypart, which opens.
function svPut(section, date, i, slot, name){
  const d = svDay(section, date, i), r = d && d.rows.find(x => x.slot === slot);
  if(!r) return;
  // Someone whose shift is over keeps their part of it: a hand-off, as if it had been set.
  const pre = d.key + '||', out = r.gone ? [] : r.held ? [r.who] : r.names, label = r.label;
  const text = r.held && !r.off && !r.gone ? `${suDisplayName(name)} covers ${label} for ${suDisplayName(r.who)}` : `${suDisplayName(name)} is on ${label}`;
  svEdit(date, text, () => {
    d.rows.forEach(x => {
      if(x.slot === slot || !x.names.some(n => svLo(n) === svLo(name))) return;
      const rest = x.names.filter(n => svLo(n) !== svLo(name));
      if(rest.length) posAssignments[pre + x.slot] = rest.join('/'); else delete posAssignments[pre + x.slot];
      delete posVacancyFlags[pre + x.slot];
    });
    posAssignments[pre + slot] = r.gone ? `${r.names[0]}/${name}` : r.held && r.names.length > 1 ? r.names.map(n => svLo(n) === svLo(r.who) ? name : n).join('/') : name;
    delete posVacancyFlags[pre + slot];
    if(out.length && typeof nhEndPairing === 'function') nhEndPairing(section, date, d.dp.name, out, name);
  });
}
function svAct(b){
  const section = currentPosSection, date = document.getElementById('daySelect').value, i = +b.dataset.i, d = svDay(section, date, i), {slot, name} = b.dataset, kind = b.dataset.svDo;
  if(!d) return;
  const stay = suSheet && suSheet.kind === 'svChange';     // the change's list stays open while there is more on it
  if(kind === 'pick'){ suSheet = null; renderAllDayparts(); openPosModal(d.key + '||' + slot, slot, d.dp.name); return; }
  if(kind === 'who'){ suSelectedDaypart[section] = d.dp.name; svTouched(section); suSheet = {kind: 'svWho', name}; renderAllDayparts(); return; }
  const keep = suSheet;
  if(!stay) suSheet = null;
  let ok = true;
  if(kind === 'put') ok = svPut(section, date, i, slot, name) !== false;
  if(kind === 'hand') svEdit(date, `${suDisplayName(name)} takes over ${svLabel(slot)}`, () => { posAssignments[d.key + '||' + slot] = [...suSplitNames(posAssignments[d.key + '||' + slot]), name].join('/'); });
  if(kind === 'trade'){
    const a = d.rows.find(r => r.slot === slot), z = d.rows.find(r => r.slot === name);
    if(a && z) svEdit(date, `${suDisplayName(a.who)} and ${suDisplayName(z.who)} traded`, () => suMoveSpot(d.key + '||' + slot, d.key + '||' + name));
  }
  if(!ok) suSheet = keep;
}

// ----- the page -----
function svTouched(section){ suCardsTouched[section] = true; svTouchedAt = Date.now(); }
// Today follows the clock until someone picks a part of the day, and again
// once the next part starts and nobody has touched it for a few minutes.
function svFollow(section, date){
  if(date !== today){ suNowDaypart[section] = null; return; }
  const name = suDefaultDaypart(section, date);
  if(suNowDaypart[section] && suNowDaypart[section] !== name && Date.now() - svTouchedAt > SV_IDLE_MS) suCardsTouched[section] = false;
  suNowDaypart[section] = name;
  if(!suCardsTouched[section]) suSelectedDaypart[section] = name;
}
function svBoardHtml(section, date){
  svMemo = {};
  suCurrentDaypart(section, date);       // a new day starts fresh
  svFollow(section, date);
  const {dp, dpIndex} = suCurrentDaypart(section, date), d = svDay(section, date, dpIndex), role = svRole();
  const mine = role === 'member' || role === 'trainer', names = !mine && section === 'foh' && typeof dlRowHtml === 'function' ? dlRowHtml(date) : '';      // a phone says the open part's lead over the floor instead (setups-view.css)
  const stamp = suUpdatedStamp(lastUpdated[date]);
  return `<div class="su-board sv is-${section} is-${role}">
      ${mine ? svOwnHtml(date) : names}${svPillsHtml(section, date, dpIndex)}${suEventsLineHtml(section, date, dp, dpIndex)}${svOverHtml(d, !!names)}
      ${svFloorHtml(d)}${svLooseHtml(d)}
      <div class="sv-foot"><span role="status">${suRefresh.busy ? `Checking${esHtml('Checking')}` : stamp ? `Updated ${escapeHtml(stamp)}${esHtml('Updated')}` : ''}</span><button type="button" class="su-status-refresh su-refresh-btn ${suRefresh.busy ? 'is-busy' : ''}" data-su-refresh="1" aria-label="Refresh the set up"${suRefresh.busy ? ' disabled' : ''}>${SU_ICON_REFRESH}</button></div>
      ${suSheet ? suSheetHtml(section, date, dp, dpIndex, null) : ''}
    </div>`;
}
// The line over the view: the day (a phone opens its week from it), the side, Build.
function svStatusHtml(date){
  const side = s => `<button type="button" class="${currentPosSection === s ? 'is-on' : ''}" aria-pressed="${currentPosSection === s}" data-sv-side="${s}">${svSideName(s)}${s === 'boh' ? esLine('Kitchen') : esLine('Front')}</button>`;
  return `<button type="button" class="sv-date" data-sv-days="1" aria-expanded="${svDaysOpen}" aria-controls="suStrip">${escapeHtml(suShortDate(date))}${SV_DOWN}</button><span class="sv-day">${escapeHtml(suShortDate(date))}</span>
    <div class="sv-seg" role="group" aria-label="Side">${side('foh')}${side('boh')}</div>
    ${svRole() === 'lead' ? `<button type="button" class="sv-build" data-sv-build="1">${SU_ICON_PENCIL}<span>Build${esLine('Build')}</span></button>` : ''}`;
}
// Around each draw (daypicker-and-positions.js renderAllDayparts): the row of
// parts and an open sheet stay where they were.
function svBefore(){
  const row = document.querySelector('#allDayparts .sv-dps'), sheet = document.querySelector('#allDayparts .su-sheet'), on = row && row.querySelector('.is-on');
  const view = document.getElementById('positionsView');
  const build = !svOn(), own = !build || bdShown(), grid = document.querySelector('#allDayparts .bd-grid');
  if(view){ view.classList.toggle('is-sv', own); view.classList.toggle('is-bd', build && own); view.classList.toggle('sv-days', own && svDaysOpen); }
  return {grid: grid ? {x: grid.scrollLeft, y: grid.scrollTop, of: grid.dataset.of} : null, x: row ? row.scrollLeft : null, on: on ? on.dataset.suDaypart : '', y: sheet ? sheet.scrollTop : 0, sheet: sheet ? sheet.getAttribute('aria-label') : ''};
}
function svAfter(was){
  const row = document.querySelector('#allDayparts .sv-dps'), sheet = document.querySelector('#allDayparts .su-sheet'), on = row && row.querySelector('.is-on');
  if(row && was.x !== null) row.scrollLeft = was.x;
  else if(on){
    // First drawn: what is next beside it, the parts already over off to the left (again once the fonts are in).
    const lead = () => { row.scrollLeft = on.offsetLeft - row.offsetLeft - 64; };
    lead();
    if(document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(lead);
  }
  if(on && was.x !== null && on.dataset.suDaypart !== was.on && typeof hubPillInView === 'function') hubPillInView(row);
  if(sheet && sheet.getAttribute('aria-label') === was.sheet) sheet.scrollTop = was.y;
  if(bdShown()) bdAfter(was.grid);
}
// "40 min left" counts down without a redraw (setups-sheet.js, every half minute).
function svTick(){ document.querySelectorAll('#allDayparts .sv-in').forEach(el => { const m = +el.dataset.suUntil - svNow(); if(m < 0) return; if(el.classList.contains('is-left')) el.innerHTML = svLeftHtml(m); else el.textContent = `, ${svIn(m)}`; }); }

document.getElementById('positionsView').addEventListener('click', e => {
  const t = e.target, on = a => t.closest(`[data-sv-${a}]`);
  let b;
  if((b = on('do'))){ svAct(b); return; }
  if((b = on('spot'))){ suSheet = {kind: 'svSpot', slot: b.dataset.svSpot}; renderAllDayparts(); return; }
  if((b = on('who'))){ suSheet = {kind: 'svWho', name: b.dataset.svWho}; renderAllDayparts(); return; }
  if(on('change')){ suSheet = {kind: 'svChange'}; renderAllDayparts(); return; }
  if(on('trade')){ suSheet = {...suSheet, trade: true}; renderAllDayparts(); return; }
  if((b = on('pick'))){
    const section = currentPosSection, date = document.getElementById('daySelect').value, {dp} = suCurrentDaypart(section, date), slot = b.dataset.svPick;
    suSheet = null; renderAllDayparts();
    openPosModal(suEvalKey(section, date, dp.name) + '||' + slot, slot, dp.name);
    return;
  }
  if((b = on('off'))){ const name = b.dataset.svOff; suSheet = null; renderAllDayparts(); if(typeof roOpen === 'function') roOpen(name); return; }
  if((b = on('side'))){ const side = document.querySelector(`#posToggle .toggle-btn[data-section="${b.dataset.svSide}"]`); if(side && currentPosSection !== b.dataset.svSide) side.click(); return; }
  if(on('days')){ svDaysOpen = !svDaysOpen; document.getElementById('positionsView').classList.toggle('sv-days', svDaysOpen); on('days').setAttribute('aria-expanded', svDaysOpen); return; }
  if(on('build')){ svSetBuild(true); return; }
  if(on('done')){ svSetBuild(false); return; }
  if(t.closest('[data-su-daypart]')) svTouchedAt = Date.now();
  if(t.closest('#dayPicker .day-pill') && svDaysOpen){ svDaysOpen = false; document.getElementById('positionsView').classList.remove('sv-days'); renderSetupsStatus(); }
});
