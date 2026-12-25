// ===== NEW HIRES ON SET UPS (Tim, Dec 1 2026) =====
// "A way to identify new hires more clearly on the set ups." Someone placed
// on a spot who is new wears a "New" tag on their row, with their day number
// when the hub knows their hire date ("New · Day 6"). New is the same rule
// as the new hire's card on Home (right-now.js rnNewHire): the "In training"
// tag HotSchedules puts on that day's shift (weekly-roster-import.js), or
// someone in training on the server's one answer (app.py _training_now).
//
// One mark since Dec 17 2026 (Tim: "address the disunity between profiles,
// new hires, pin reports"; onboarding.js): Day 1 is their first shift, the
// window is 60 days as on New Hires and Home (it was 30 from the hire date),
// a short first name finds them ("Sam" for "Samuel"), and someone marked not
// in training or done (`off`) wears no tag even when the roster says In
// training. A Team Lead's or manager's phone asks /api/setups/newhires for
// only the names and day numbers, kept in memory here and never saved, the
// way pea-ratings.js keeps peaLead. Anyone else sees "New" from the roster tag.
const NH_DAYS = 60;
let nhRecent = null;   // {asOf, people: [{name, day}], recent: (the same), off: [names], plan, firstWeeks} or null

async function nhLoad(){
  const id = typeof siIdentity !== 'undefined' ? siIdentity : {};
  const manager = typeof launchManager !== 'undefined' && launchManager;
  const lead = manager || (!!id.name && (id.role === 'lead' || id.role === 'trainer'));   // a Trainer: names and days, no plan
  if(!lead){ if(nhRecent){ nhRecent = null; nhChanged(); } return; }
  try{
    const r = await fetch('/api/setups/newhires', {credentials: 'same-origin', cache: 'no-store'});
    if(!r.ok) return;
    const d = await r.json();
    const list = a => Array.isArray(a) ? a.filter(p => p && p.name && p.day > 0) : [];
    nhRecent = {asOf: String(d.today || today), people: list(d.people), recent: list(d.recent),
                off: Array.isArray(d.off) ? d.off.filter(n => typeof n === 'string') : [],
                plan: Array.isArray(d.plan) ? d.plan.filter(p => p && p.name && Array.isArray(p.weeks)) : [],
                firstWeeks: Array.isArray(d.firstWeeks) ? d.firstWeeks.filter(p => p && p.name && Array.isArray(p.weeks)) : []};
    nhChanged();
  }catch(e){ /* no signal: the roster's tag still shows */ }
}
function nhChanged(){
  if(typeof stateRerender === 'function') stateRerender();
}

const nhSame = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
// The same person, exactly or the hub's one loose way ("Sam Ortiz" / "Samuel Ortiz").
const nhIs = (a, b) => nhSame(a, b) || nhSameLoose(a, b);
// Marked not in training or done training (Profiles, onboarding.js).
function nhOff(name){ return !!(nhRecent && (nhRecent.off || []).some(n => nhSame(n, name))); }
function nhInList(list, name){
  return (list || []).find(x => nhSame(x.name, name)) || (list || []).find(x => nhSameLoose(x.name, name));
}

// {day} (day may be null) when `name` is a new hire on `date`, else null.
function nhNewHireOn(section, date, name){
  if(!name || nhOff(name)) return null;
  let day = null;
  if(nhRecent){
    const p = nhInList(nhRecent.people, name);
    if(p){
      const d = p.day + suDaysBetween(nhRecent.asOf, date);
      if(d >= 1 && d <= NH_DAYS) day = d;
    }
  }
  const roster = (section === 'boh' ? bohRoster : fohRoster)[date] || [];
  const tagged = roster.some(p => p && p.training && nhSame(p.name, name));
  return tagged || day ? {day} : null;
}

// The tag on a spot's row and in the picker: "New · Day 6", or "New".
function nhTagHtml(nh){
  if(!nh) return '';
  const label = nh.day ? `New · Day ${nh.day}` : 'New';
  const es = nh.day ? esText('New · Day N', nh.day) : esText('New');
  return `<span class="su-row-new" title="${escapeHtml(nh.day ? `Day ${nh.day} of their first ${NH_DAYS}` : 'In training')}">${escapeHtml(label)}${esSpan(es, false)}</span>`;
}

// ===== THE TRAINING PLAN ON SET UPS (Tim, Dec 3 2026: "directors can plan
// all new hires positions") =====
// Each new hire's rotation is set on the New Hires page (trainee-hours.js,
// one position a calendar week). A lead placing them sees that week's
// position here: "Plan: OMD" beside their name in the picker (green when the
// spot being filled is it), and on their row when they sit somewhere else.
// On their planned position the row says nothing more. Nothing is placed or
// moved by itself, and Fill is as it was. The flex week ("Strengthen
// weakest") fits any spot. The list comes with nhRecent, in memory only.
const NH_WEAKEST = 'Strengthen weakest';
// {position, week, side} for `name` in the calendar week `date` falls in, else null.
function nhPlanOn(name, date){
  const p = nhRecent && (nhRecent.plan || []).find(x => nhIs(x.name, name));
  if(!p) return null;
  const w = p.weeks.find(w => { const d = suDaysBetween(String(w.from), date); return d >= 0 && d <= 6; });
  return w && w.position ? {position: String(w.position), week: w.week, side: p.side} : null;
}
// Our Team's name against the schedule's ("Alex Hart" / "Alexander Hart"), as trainee_hours._same.
function nhSameLoose(a, b){
  const x = nhLo(a).split(/\s+/).filter(Boolean), y = nhLo(b).split(/\s+/).filter(Boolean);
  if(x.length < 2 || y.length < 2) return false;
  const [s, l] = [x[0], y[0]].sort((m, n) => m.length - n.length);
  if(!(s === l || (s.length >= 3 && l.startsWith(s)))) return false;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return long.slice(1).includes(short[short.length - 1]);
}
// Does `slot` on `section` count toward the plan's position?
function nhPlanFits(plan, section, slot){
  if(!plan) return true;
  if(plan.position === NH_WEAKEST) return true;
  if(plan.side !== section) return false;
  return typeof peaPositionsForSlot === 'function' && peaPositionsForSlot(section, slot).includes(plan.position);
}
// where: 'row' (a filled spot: only when they're off their plan) or 'pick' (the picker: always).
function nhPlanTagHtml(section, date, name, slot, where){
  const plan = name ? nhPlanOn(name, date) : null;
  if(!plan) return '';
  const fits = nhPlanFits(plan, section, slot);
  if(where === 'row' && fits) return '';
  const cls = where === 'row' ? ' is-off' : fits ? ' is-fit' : '';
  const title = `Training plan, week ${plan.week}: ${plan.position}`;
  return `<span class="su-row-plan${cls}" title="${escapeHtml(title)}">Plan: ${escapeHtml(plan.position)}${esSpan(esText('Plan'), false)}</span>`;
}

// ===== A TRAINER ONLY IN A POSITION'S FIRST WEEK (Tim, Dec 18 2026: "once
// an in training team member moves past their first week of training in a
// position they no longer need to be assigned a trainer for that position") =====
// The server sends, for each new hire, when each position they have worked
// ends its first week (trainee_hours.first_weeks: the calendar week of their
// first shift on it, or its week on their plan when that ends later). On a
// spot whose positions are all past it, the row no longer asks "Pair a
// trainer" and the sheet folds the trainers away; a trainer a leader picks
// anyway still pairs as before. A position they haven't worked, a spot that
// isn't a position (a zone), or no word from the server: a trainer is asked for.
function nhPastFirstWeek(section, date, name, slot){
  const p = nhRecent && (nhRecent.firstWeeks || []).find(x => nhIs(x.name, name));
  if(!p || !slot || typeof peaPositionsForSlot !== 'function') return null;
  const want = peaPositionsForSlot(section, slot);
  if(!want.length) return null;
  const ends = want.map(pos => p.weeks.find(w => w && w.side === section && w.position === pos));
  if(ends.some(w => !w || !(String(date) > String(w.until)))) return null;
  return want.join(' and ');
}

// ===== HOME: THE NEW HIRES ON TODAY (Tim, Dec 2 2026: "a home page bubble
// for any new hires that are working that day", out to the first 60 days:
// "they should be finished with their actual training by the 60-day mark") =====
// One line on a Team Lead's and a director's Right Now card (right-now.js
// rnLeadCard): everyone on today's schedule on the sides the card covers who
// is in their first 60 days by Our Team's hire date (`recent`, with the day
// number), or wears HotSchedules' "In training" tag today. In shift order.
// A tap opens the New Hires page for those who can (hours at each position),
// Set Ups for today otherwise. Nothing when nobody new is on.
const NH_HOME_DAYS = 60;
function nhOnToday(sides){
  const out = [];
  (sides || []).forEach(side => ((side === 'boh' ? bohRoster : fohRoster)[today] || []).forEach(p => {
    if(!p || !p.name || out.some(x => nhSame(x.name, p.name))) return;
    if(typeof teamHasLeft === 'function' && teamHasLeft(p.name, today)) return;
    if(nhOff(p.name)) return;
    let day = null;
    const r = nhRecent && nhInList(nhRecent.recent, p.name);
    if(r){
      const d = r.day + suDaysBetween(nhRecent.asOf, today);
      if(d >= 1 && d <= NH_HOME_DAYS) day = d;
    }
    if(!day && !p.training) return;
    const at = typeof parseShiftTimeToMinutes === 'function' ? parseShiftTimeToMinutes((p.blocks && p.blocks.length ? p.blocks[0] : p).start) : null;
    out.push({name: p.name, day, side, at: at === null || isNaN(at) ? 1440 : at});
  }));
  return out.sort((a, b) => a.at - b.at || a.name.localeCompare(b.name));
}
function nhHomeRow(sides, boh){
  if(typeof rnRow !== 'function') return null;
  const on = nhOnToday(sides);
  if(!on.length) return null;
  const who = on.slice(0, 3).map(p => `${suDisplayName(p.name)}${p.day ? ` (Day\u00a0${p.day})` : ''}`).join(', ') + (on.length > 3 ? ` +${on.length - 3}` : '');
  return rnRow(String(on.length), `new hire${on.length === 1 ? '' : 's'} on today: ${who}`, boh && typeof esText === 'function' ? esText('New hires on today') : '', `newhires:${on[0].side}`, '');
}

// ===== A NEW HIRE AND THEIR TRAINER (Tim, Dec 1 2026: "a way to pair them
// up clearly and easily with a trainer"; "both" a standing trainer and the
// day's pick) =====
// trainPairs, saved with Set Ups:
//   "std||<trainee>"              -> the trainer for their first 30 days
//   "<side>||<date>||<trainee>"   -> that day's trainer ('' = none that day)
//   "<side>||<date>||<trainee>||<daypart>" -> '' : the pairing ended in that
//      daypart only (nhEndPairing); the server reads the day's key alone
// The day's pick wins; otherwise the standing trainer, when they're on shift
// in that daypart. Names are kept as typed; keys are lower case. Day picks
// go after two weeks (pruneTrainPairs), like the rest of Set Ups' days.
let trainPairs = {};
// The standing trainer is off for now (Tim, Dec 17 2026: "we probably
// don't need that functionality at all for the moment"; leaders pair by
// the day). Off, no "Keep for 30 days", no std|| key is read, and any left
// over is cleared by pruneTrainPairs. `true` brings it all back as it was;
// trainee_hours.STANDING_TRAINER says the same on the server.
const NH_STANDING_SHOWN = false;
const nhLo = n => String(n || '').trim().toLowerCase();
const nhDayKey = (section, date, trainee) => [section, date, nhLo(trainee)].join('||');
const nhDaypartKey = (section, date, trainee, dpName) => nhDayKey(section, date, trainee) + '||' + dpName;

function pruneTrainPairs(){
  const cutoff = typeof setupHistoryDateCutoff === 'function' ? setupHistoryDateCutoff(14) : '';
  let pruned = false;
  Object.keys(trainPairs).forEach(k=>{
    const date = k.split('||')[1];
    if(k.startsWith('std||') ? !NH_STANDING_SHOWN : (cutoff && date < cutoff)){ delete trainPairs[k]; pruned = true; }
  });
  return pruned;
}

function nhOnShift(section, date, dpIndex){
  if(dpIndex == null || dpIndex < 0) return [];
  return availableForDaypart(date, dpIndex, suDaypartsFor(section), section).map(p => p.name);
}

// {name, standing} for the trainee's trainer in this daypart, or null.
function nhTrainerFor(section, date, dpIndex, trainee){
  const dp = suDaypartsFor(section)[dpIndex];
  if(dp && trainPairs[nhDaypartKey(section, date, trainee, dp.name)] === '') return null;   // ended in this daypart
  const day = trainPairs[nhDayKey(section, date, trainee)];
  if(typeof day === 'string') return day ? {name: day, standing: nhSame(day, nhStandingTrainer(trainee))} : null;
  const std = nhStandingTrainer(trainee);
  if(!std) return null;
  const here = nhOnShift(section, date, dpIndex).find(n => nhSame(n, std));
  return here ? {name: here, standing: true} : null;
}
function nhStandingTrainer(trainee){ return NH_STANDING_SHOWN ? trainPairs['std||' + nhLo(trainee)] || '' : ''; }

// Who `trainer` is training in this daypart (on shift, and a new hire that day).
function nhTraineesOf(section, date, dpIndex, trainer){
  if(!Object.keys(trainPairs).length) return [];
  return nhOnShift(section, date, dpIndex).filter(n => !nhSame(n, trainer) && nhNewHireOn(section, date, n)
    && (nhTrainerFor(section, date, dpIndex, n) || {}).name && nhSame(nhTrainerFor(section, date, dpIndex, n).name, trainer));
}

// Trainers who are with a new hire placed in this daypart and hold no spot
// of their own (Tim, Dec 1 2026: "the set up still doesn't count the trainer
// as if they're assigned a position"): they are on their trainee's spot, so
// they count as placed, the two share one spot, and Fill leaves them there.
// `key` is the daypart's key in posAssignments.
function nhShadowing(section, date, dpIndex, key){
  return nhShadowingWho(section, date, dpIndex, key).map(w => w.name);
}
// The same trainers with whom they are training and on which spot:
// [{name, trainees: [{name, slot}]}]. The picker keeps them out of other
// spots (Tim, Dec 17 2026: "when we assign somebody a trainee, it allows
// them to work a different position").
function nhShadowingWho(section, date, dpIndex, key){
  if(!Object.keys(trainPairs).length) return [];
  const placed = [];   // [{name, slot}]
  Object.keys(posAssignments).forEach(k => { if(k.startsWith(key + '||')) suSplitNames(posAssignments[k]).forEach(n => placed.push({name: n, slot: k.split('||')[3]})); });
  const out = [];
  placed.forEach(p => {
    if(!nhNewHireOn(section, date, p.name)) return;
    const tr = nhTrainerFor(section, date, dpIndex, p.name);
    if(!tr || placed.some(x => nhSame(x.name, tr.name))) return;
    let w = out.find(x => nhSame(x.name, tr.name));
    if(!w){ w = {name: tr.name, trainees: []}; out.push(w); }
    w.trainees.push({name: p.name, slot: p.slot});
  });
  return out;
}

// The day's pick: `name` ('' for none). Picking the standing trainer goes
// back to following them. A pairing made in `dpName` counts there again if
// it had ended there; with no daypart, everywhere.
function nhPair(section, date, trainee, name, dpName){
  const k = nhDayKey(section, date, trainee);
  if(name && dpName) delete trainPairs[nhDaypartKey(section, date, trainee, dpName)];
  else nhClearEnded(k);
  if(name && nhSame(name, nhStandingTrainer(trainee))) delete trainPairs[k];
  else trainPairs[k] = name || '';
}
function nhClearEnded(dayKey){
  Object.keys(trainPairs).forEach(k => { if(k.startsWith(dayKey + '||')) delete trainPairs[k]; });
}
// The day's pairing taken off whole, as if never made.
function nhDropPair(section, date, trainee){
  const k = nhDayKey(section, date, trainee);
  nhClearEnded(k);
  if(nhStandingTrainer(trainee)) trainPairs[k] = ''; else delete trainPairs[k];
}
// The day's pairings on one side: [{trainee, trainer}].
function nhDayPairs(section, date){
  return Object.keys(trainPairs).map(k => ({p: k.split('||'), trainer: trainPairs[k]}))
    .filter(x => x.p.length === 3 && x.p[0] === section && x.p[1] === date && x.trainer)
    .map(x => ({trainee: x.p[2], trainer: x.trainer}));
}

// ===== TAKEN OFF IS TAKEN OFF (Tim, Dec 21 2026: "When im trying to remove
// a team member who is paired with a trainee, each time i add them back on
// it adds them as paired with the trainee still") =====
// The pairing is saved for the day, apart from the spots, so it used to
// outlive both. Now it ends with them: off the roster ends the day's
// pairings they were in; off their spot, with none other in that daypart,
// ends it for that daypart (the rest of the day stands). Moving someone to
// another spot keeps it. `names`: who was on the spot; `incoming`: who took
// it (a trainer who gives their spot to their own new hire stays with them).
// Call it after posAssignments has changed. Returns the pairings that ended.
function nhEndPairing(section, date, dpName, names, incoming){
  const lead = typeof SU_LEAD_CAPTAIN !== 'undefined' ? SU_LEAD_CAPTAIN : null;
  const spots = Object.keys(posAssignments).map(k => ({p: k.split('||'), names: suSplitNames(posAssignments[k])}))
    .filter(x => x.p[0] === section && x.p[1] === date && x.p[3] !== lead);
  const on = (x, name) => x.names.some(n => nhSame(n, name));
  const ended = [];
  (names || []).filter(n => !spots.some(x => x.p[2] === dpName && on(x, n))).forEach(n => {
    nhDayPairs(section, date).forEach(({trainee, trainer}) => {
      if(!nhSame(trainee, n) && !(nhSame(trainer, n) && !nhSame(trainee, incoming))) return;
      const k = nhDaypartKey(section, date, trainee, dpName);
      if(trainPairs[k] === '') return;
      if(spots.some(x => x.p[2] !== dpName && on(x, trainee))) trainPairs[k] = '';
      else nhDropPair(section, date, trainee);
      ended.push({trainee, trainer});
    });
  });
  return ended;
}
// Off the day's roster: every pairing they were in that day, on that side.
function nhEndPairingsFor(section, date, name){
  nhDayPairs(section, date).filter(x => nhSame(x.trainee, name) || nhSame(x.trainer, name))
    .forEach(x => nhDropPair(section, date, x.trainee));
}
// For the toast: " · no longer paired with Devon".
function nhEndedText(ended, names){
  if(!ended || !ended.length) return '';
  const first = n => { const f = String(n).trim().split(/\s+/)[0]; return f.charAt(0).toUpperCase() + f.slice(1); };
  const others = ended.map(x => first((names || []).some(n => nhSame(n, x.trainer)) ? x.trainee : x.trainer));
  return ` · no longer paired with ${others.join(', ')}`;
}
function nhSetStanding(trainee, name){
  const k = 'std||' + nhLo(trainee);
  if(name) trainPairs[k] = name; else delete trainPairs[k];
}

// The line under a name on its spot: "with Ben · iPOS 2" for a new hire,
// "training Maria" for their trainer, "Pair a trainer" for a new hire
// nobody is with yet (only to someone who can change the set up).
const NH_ICON_PAIR = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9" r="2.6"/><path d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><path d="M15 14.2c2.6-.3 4.7 1.2 5.5 4.3"/></svg>';
function nhPairNoteHtml(section, date, dpIndex, key, names){
  const first = names[0];
  if(!first) return '';
  const short = n => typeof suDisplayName === 'function' ? suDisplayName(n) : n;
  const where = n => {
    const slot = Object.keys(posAssignments).find(k => k.startsWith(key + '||') && suSplitNames(posAssignments[k]).some(x => nhSame(x, n)));
    return slot ? slot.split('||')[3] : '';
  };
  if(nhNewHireOn(section, date, first)){
    const tr = nhTrainerFor(section, date, dpIndex, first);
    if(tr) return '';   // the row leads with the trainer (nhTrainerRow)
    if(nhPastFirstWeek(section, date, first, where(first))) return '';   // past their first week here: no trainer asked for
    return typeof siMayChange === 'function' && siMayChange('trainPairs')
      ? `<span class="su-row-note is-pair is-open">${NH_ICON_PAIR}Pair a trainer${esLine('Pair a trainer')}</span>` : '';
  }
  const trainees = nhTraineesOf(section, date, dpIndex, first);
  if(!trainees.length) return '';
  const list = trainees.map(short).join(', ');
  return `<span class="su-row-note is-pair">${NH_ICON_PAIR}training ${escapeHtml(list)}${esLine('training NAME', list)}</span>`;
}

// A new hire's spot with a trainer reads trainer first (Tim, Dec 1 2026:
// "the trainer's name is the one more pronounced and the trainees are the
// smaller name below"): {name, at} where `at` is the trainer's own spot
// when it isn't this one. The spot still belongs to the new hire.
function nhTrainerRow(section, date, dpIndex, key, names){
  const first = names[0];
  if(!first || !nhNewHireOn(section, date, first)) return null;
  const tr = nhTrainerFor(section, date, dpIndex, first);
  if(!tr) return null;
  const where = n => {
    const slot = Object.keys(posAssignments).find(k => k.startsWith(key + '||') && suSplitNames(posAssignments[k]).some(x => nhSame(x, n)));
    return slot ? slot.split('||')[3] : '';
  };
  const at = where(tr.name), mine = where(first);
  const strength = typeof peaStrengthByPerson === 'function' ? peaStrengthByPerson() : {};
  const role = typeof suLeaderRole === 'function' ? suLeaderRole(section, date, tr.name, strength) : null;
  return {name: tr.name, at: at && at !== mine ? at : '', role: role || 'Trainer'};
}
// The trainee's line under their trainer's name.
function nhTraineeLineHtml(trainee, nh, planTag){
  const short = typeof suDisplayName === 'function' ? suDisplayName(trainee) : trainee;
  return `<span class="su-row-note is-trainee">${NH_ICON_PAIR}<span>${escapeHtml(short)}</span>${nhTagHtml(nh)}${planTag || ''}</span>`;
}

// On the spot's sheet, for a new hire: tap a trainer, and keep them for the 30 days.
function nhPairSheetHtml(section, date, dpIndex, trainee, slot){
  if(!nhNewHireOn(section, date, trainee)) return '';
  const strength = typeof peaStrengthByPerson === 'function' ? peaStrengthByPerson() : {};
  const others = nhOnShift(section, date, dpIndex).filter(n => !nhSame(n, trainee));
  const role = n => suLeaderRole(section, date, n, strength);
  // Trainers first, then Team Leads (Tim, Dec 1 2026: "allow team leads to
  // be assigned to train somebody as well, not just trainers").
  const trainers = others.filter(n => role(n) === 'Trainer').concat(others.filter(n => role(n) === 'Team Lead'));
  const rest = others.filter(n => !role(n)).sort((a, b) => a.localeCompare(b));
  const tr = nhTrainerFor(section, date, dpIndex, trainee);
  const std = nhStandingTrainer(trainee);
  const first = String(trainee).split(/\s+/)[0];
  const chip = n => `<button type="button" class="nh-pair-chip ${tr && nhSame(tr.name, n) ? 'is-on' : ''}" data-nh-pair="${escapeHtml(n)}" data-nh-trainee="${escapeHtml(trainee)}" aria-pressed="${!!(tr && nhSame(tr.name, n))}">${escapeHtml(n)}${nhSame(n, std) ? `<small>30 days${esSpan(esText('30 days'))}</small>` : role(n) === 'Team Lead' ? '<small>TL</small>' : ''}</button>`;
  const stdLine = !NH_STANDING_SHOWN ? '' : tr
    ? (nhSame(tr.name, std)
      ? `<p class="nh-pair-std is-set">${NH_ICON_PAIR}<span>${escapeHtml(tr.name)} is ${escapeHtml(first)}’s trainer for the first 30 days.${esLine('Trainer for the first 30 days')}</span><button type="button" class="nh-pair-link" data-nh-std="" data-nh-trainee="${escapeHtml(trainee)}">Stop${esLine('Stop')}</button></p>`
      : `<button type="button" class="nh-pair-keep" data-nh-std="${escapeHtml(tr.name)}" data-nh-trainee="${escapeHtml(trainee)}">Keep ${escapeHtml(tr.name.split(/\s+/)[0])} as ${escapeHtml(first)}’s trainer for 30 days${esLine('Keep as trainer for 30 days')}</button>`)
    : std ? `<p class="nh-pair-std">${escapeHtml(std)} is ${escapeHtml(first)}’s trainer, but isn’t on this daypart.${esLine('Their trainer is not on this daypart')}</p>` : '';
  const chips = `${trainers.length ? `<div class="nh-pair-chips">${trainers.map(chip).join('')}</div>` : `<p class="nh-pair-none">No Trainer or Team Lead on this daypart. Pick someone else on shift.${esLine('No Trainer or Team Lead on this daypart')}</p>`}
    ${rest.length ? `<details class="nh-pair-more" ${trainers.length ? '' : 'open'}><summary>Someone else on shift${esLine('Someone else on shift')}</summary><div class="nh-pair-chips">${rest.map(chip).join('')}</div></details>` : ''}`;
  // Past their first week on this spot's position, with nobody paired: the
  // trainers fold away behind one line, still a tap from pairing.
  const past = !tr && nhPastFirstWeek(section, date, trainee, slot);
  return `<div class="nh-pair">
    <span class="sp-eyebrow sp-sec">${escapeHtml(first)}’s trainer${esSpan(esText('Trainer'))}</span>
    ${past ? `<p class="nh-pair-std is-set">${NH_ICON_PAIR}<span>Past their first week on ${escapeHtml(past)}. No trainer needed.${esLine('Past their first week here. No trainer needed.')}</span></p>
    <details class="nh-pair-more"><summary>Pair a trainer anyway${esLine('Pair a trainer anyway')}</summary>${chips}</details>` : chips}
    ${tr ? `<button type="button" class="nh-pair-link nh-pair-clear" data-nh-pair="" data-nh-trainee="${escapeHtml(trainee)}">No trainer today${esLine('No trainer today')}</button>` : ''}
    ${stdLine}</div>`;
}

// The other way round (Tim, Dec 1 2026: "click on a trainer's name and
// assign them a trainee"): on a Trainer's or Team Lead's spot, the new hires
// on this daypart as chips; a tap pairs them for the day (a tap on one
// they're already with takes it back), and each one they're with can be kept
// for the 30 days. The same keys as the new hire's own sheet.
function nhTrainerSheetHtml(section, date, dpIndex, person){
  if(!person || nhNewHireOn(section, date, person)) return '';
  const strength = typeof peaStrengthByPerson === 'function' ? peaStrengthByPerson() : {};
  if(!suLeaderRole(section, date, person, strength)) return '';
  const hires = nhOnShift(section, date, dpIndex).filter(n => !nhSame(n, person) && nhNewHireOn(section, date, n));
  if(!hires.length) return '';
  const first = String(person).split(/\s+/)[0];
  const short = n => String(n).split(/\s+/)[0];
  const withOf = n => nhTrainerFor(section, date, dpIndex, n);
  const mine = n => { const t = withOf(n); return !!(t && nhSame(t.name, person)); };
  const chip = n => {
    const on = mine(n), t = withOf(n);
    const sub = on ? (nhSame(nhStandingTrainer(n), person) ? `30 days${esSpan(esText('30 days'))}` : '')
      : t ? `with ${escapeHtml(short(t.name))}${esSpan(esText('with NAME', short(t.name)))}` : '';
    return `<button type="button" class="nh-pair-chip ${on ? 'is-on' : ''}" data-nh-pair="${on ? '' : escapeHtml(person)}" data-nh-trainee="${escapeHtml(n)}" aria-pressed="${on}">${escapeHtml(n)}${sub ? `<small>${sub}</small>` : ''}</button>`;
  };
  const keeps = !NH_STANDING_SHOWN ? '' : hires.filter(mine).map(n => nhSame(nhStandingTrainer(n), person)
    ? `<p class="nh-pair-std is-set">${NH_ICON_PAIR}<span>${escapeHtml(first)} is ${escapeHtml(short(n))}’s trainer for the first 30 days.${esLine('Trainer for the first 30 days')}</span><button type="button" class="nh-pair-link" data-nh-std="" data-nh-trainee="${escapeHtml(n)}">Stop${esLine('Stop')}</button></p>`
    : `<button type="button" class="nh-pair-keep" data-nh-std="${escapeHtml(person)}" data-nh-trainee="${escapeHtml(n)}">Keep ${escapeHtml(first)} as ${escapeHtml(short(n))}’s trainer for 30 days${esLine('Keep as trainer for 30 days')}</button>`).join('');
  return `<div class="nh-pair">
    <span class="sp-eyebrow sp-sec">${escapeHtml(first)} is training${esSpan(esText('Training'))}</span>
    <p class="nh-pair-sub">New hires on this daypart${esLine('New hires on this daypart')}</p>
    <div class="nh-pair-chips">${hires.map(chip).join('')}</div>
    ${keeps}</div>`;
}

// A trainer just paired comes off a spot of their own in the daypart on
// screen, so they are in one place: on their new hire's spot, which counts
// them as placed (nhShadowing) and keeps them out of the free names in the
// picker. A hand-off keeps the other name. Returns the spot let go, or ''.
function nhTakeOffOwnSpot(section, date, trainee, trainer){
  if(typeof suCurrentDaypart !== 'function' || typeof suEvalKey !== 'function') return '';
  const cur = suCurrentDaypart(section, date);
  if(!cur || !cur.dp) return '';
  const key = suEvalKey(section, date, cur.dp.name) + '||';
  const mine = Object.keys(posAssignments).find(k => k.startsWith(key) && suSplitNames(posAssignments[k]).some(n => nhSame(n, trainee)));
  const lead = typeof SU_LEAD_CAPTAIN !== 'undefined' ? '||' + SU_LEAD_CAPTAIN : null;
  let left = '';
  Object.keys(posAssignments).forEach(k => {
    if(!k.startsWith(key) || k === mine || (lead && k.endsWith(lead))) return;
    const names = suSplitNames(posAssignments[k]);
    if(!names.some(n => nhSame(n, trainer))) return;
    const rest = names.filter(n => !nhSame(n, trainer));
    if(rest.length) posAssignments[k] = rest.join('/'); else delete posAssignments[k];
    left = left || k.split('||')[3];
  });
  return left;
}

// Taps on the sheet's chips (setups-sheet.js listens on the board).
function nhPairClick(e){
  const pick = e.target.closest('[data-nh-pair]'), keep = e.target.closest('[data-nh-std]');
  const el = pick || keep;
  if(!el) return false;
  e.stopPropagation();
  if(typeof siMayChange === 'function' && !siMayChange('trainPairs')){ siOpen(siWhy(['trainPairs'])); return true; }
  const date = document.getElementById('daySelect').value;
  const trainee = el.dataset.nhTrainee;
  if(pick){
    nhPair(currentPosSection, date, trainee, pick.dataset.nhPair, suCurrentDaypart(currentPosSection, date).dp.name);
    // Paired is their position (Tim, Dec 19 2026: the team was confused
    // where a trainer "truly" was when paired on OMD and also on the set up
    // at Bagging; "treat the trainer as assigned a position already if they
    // are paired up"): a spot of their own in this daypart is let go.
    const left = pick.dataset.nhPair ? nhTakeOffOwnSpot(currentPosSection, date, trainee, pick.dataset.nhPair) : '';
    showToast(pick.dataset.nhPair ? `${trainee.split(/\s+/)[0]} is with ${pick.dataset.nhPair.split(/\s+/)[0]}${left ? ` (off ${left})` : ''}` : `${trainee.split(/\s+/)[0]}: no trainer today`);
  } else {
    nhSetStanding(trainee, keep.dataset.nhStd);
    if(keep.dataset.nhStd) nhPair(currentPosSection, date, trainee, keep.dataset.nhStd);
    showToast(keep.dataset.nhStd ? `${keep.dataset.nhStd.split(/\s+/)[0]} is ${trainee.split(/\s+/)[0]}’s trainer for 30 days` : 'Standing trainer removed');
  }
  touchLastUpdated(date);
  renderAllDayparts();
  saveState();
  return true;
}
