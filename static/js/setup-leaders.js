// ===== LEADERSHIP ON SET UPS (TIM-40 step 5) =====
// Tim's rules:
// - Lead Captain: FOH only, one per daypart, Team Leads only. Everyone
//   rotates through it on any day type: whoever hasn't been Lead Captain the
//   longest comes first. One hat only — never also a zone captain. They also
//   work a spot: Runner, Drinks 3 or FC Bagger (Afternoon: DT Bagger 2).
// - Zone captain slots ("Captain" in the name): Team Leads first, Trainers
//   once every Team Lead is leading.
// - Coverage: at least a Trainer or Team Lead in iPOS, Bagging and Host. iPOS
//   is walled off, so a leader there covers only iPOS; the Bagging captain
//   also reaches OMD and Drinks. Stretch goal: a leader in Drinks and OMD too.
// - Rotation: leaders in a different spot each day.
// Who is a leader: anyone the Directors → Leaders page lists (the leader list
// in Manage → Team and sign-in, anyone giving PEAs or rated under a lead
// role), a HotSchedules "Team Leader" shift (roster `leader`), or a Levelset
// role of Team Lead; Trainers come from Levelset.

const SU_LEAD_CAPTAIN = 'Lead Captain';
const SU_REQUIRED_LEADER_ZONES = ['ipos', 'bagging', 'host'];
const SU_STRETCH_LEADER_ZONES = ['drinks', 'omd'];
const SU_BAGGING_CAPTAIN_REACH = ['drinks', 'omd'];

function suRosterEntryFor(section, date, name){
  const roster = (section === 'foh' ? fohRoster : bohRoster)[date] || [];
  const k = String(name).trim().toLowerCase();
  return roster.find(p => p.name.trim().toLowerCase() === k) || null;
}

// The leaders the Directors → Leaders page shows (leaders.js, this quarter
// and last): the leader list in Manage → Team and sign-in, anyone who gave
// a PEA or was rated under a lead role, anyone with leader notes. Without
// leaders.js, the Manage list alone. Kept until the data behind it changes.
let suLeaderNamesCache = {sig: null, names: []};
function suLeaderNames(){
  const roster = Array.isArray(leaderRoster) ? leaderRoster : [];
  const rows = typeof peaShown === 'function' ? peaShown().rows.length : 0;
  const notes = typeof leaderNotes === 'object' && leaderNotes ? Object.keys(leaderNotes).length : 0;
  const sig = [today, rows, notes, JSON.stringify(roster)].join('|');
  if(suLeaderNamesCache.sig === sig) return suLeaderNamesCache.names;
  let names = roster.map(r => r && r.name ? String(r.name).trim() : '').filter(Boolean);
  if(typeof ldLeaderNames === 'function' && typeof ldQuarterNow === 'function'){
    try{
      const q = ldQuarterNow(), [y, n] = q.split('-Q').map(Number);
      const prev = n === 1 ? `${y - 1}-Q4` : `${y}-Q${n - 1}`;
      names = [...new Set([...names, ...ldLeaderNames(q), ...ldLeaderNames(prev)])];
    }catch(e){ console.warn('Leader names: Leaders page list skipped', e); }
  }
  suLeaderNamesCache = {sig, names};
  return names;
}

// A leader per suLeaderNames? Those names are as Levelset spells them, so a
// roster name is matched the way PEAs are: a name link first, then the name
// itself or a close form ("Rory" / "Aurora", "Last, First"). Being listed is
// the word on who leads, whatever shift HotSchedules has them on that day.
function leaderListed(name){
  const list = suLeaderNames();
  if(!list.length || !name) return false;
  const k = String(name).trim().toLowerCase().replace(/\s+/g, ' ');
  if(list.some(n => n.toLowerCase().replace(/\s+/g, ' ') === k)) return true;
  return typeof peaMatchName === 'function' && !!peaMatchName(name, list);
}

// 'Team Lead' | 'Trainer' | null for someone working this date.
function suLeaderRole(section, date, name, strength){
  const entry = suRosterEntryFor(section, date, name);
  const names = Object.keys(strength);
  const peaName = names.length ? peaMatchName(name, names) : null;
  const role = peaName ? strength[peaName].role : '';
  if((entry && entry.leader) || role === 'Team Lead' || leaderListed(name)) return 'Team Lead';
  if(role === 'Trainer') return 'Trainer';
  return null;
}

function suZoneKeyOf(section, slot){
  if(slot === SU_LEAD_CAPTAIN) return 'lead';
  const zone = (SU_ZONES[section] || []).find(z => z.re.test(slot));
  return zone ? zone.key : 'extra';
}

function suZoneName(section, key){
  if(key === 'lead') return 'Lead Captain';
  const zone = (SU_ZONES[section] || []).find(z => z.key === key);
  return zone ? zone.name : 'Extra hands';
}

// ----- Lead Captain -----

// Choosing the Lead Captain is for Team Leads and directors (Tim, Oct 25
// 2026): a device nobody signed in on, a Team Member or a Trainer sees who
// leads but can't change it. The server names each lead from the schedule and
// is the only one to write it (daypart_leads.py); a change goes to it from the
// lead's sheet (daypart-leads.js), never through a Set Ups save.
function suCanChooseLead(){
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  return typeof acUser !== 'undefined' && !!acUser && acUser.role === 'lead';
}

// Coach's game plan: the Lead Captain sits on the card's banner, so the
// plan only speaks up when they also hold a zone captain's spot.
function suLeadCaptainLineHtml(date, dp){
  const current = posAssignments[suEvalKey('foh', date, dp.name) + '||' + SU_LEAD_CAPTAIN];
  const working = current ? suLeadWorkingSlot(date, dp) : null;
  if(!working || !SU_CAPTAIN_RE.test(working)) return '';
  return `<div class="su-plan-line su-plan-lead"><span class="su-plan-tag is-lead">Lead</span><span><b>${escapeHtml(suDisplayName(current))}</b> is Lead Captain and working ${escapeHtml(working)} <em>· also a zone captain, one hat only</em></span>${suCanChooseLead() ? '<button type="button" class="su-plan-link" data-su-lead-open="1">Change</button>' : ''}</div>`;
}

// ----- Evaluate: leadership review -----

// Adds to an Evaluate result: Lead Captain checks (FOH), leader coverage
// (both sides) and leader rotation (both sides).
function leaderReview(section, date, dpName, entries){
  const strength = peaStrengthByPerson();
  const risks = [], leadership = [];
  const key = suEvalKey(section, date, dpName);
  const roleOf = name => suLeaderRole(section, date, name, strength);

  if(section === 'foh'){
    const dayparts = fohDayparts;
    const dpIndex = dayparts.findIndex(d => d.name === dpName);
    const lead = posAssignments[key + '||' + SU_LEAD_CAPTAIN];
    const teamLeadsOnShift = dpIndex >= 0 ? availableForDaypart(date, dpIndex, dayparts, section).filter(p => roleOf(p.name) === 'Team Lead') : [];
    if(lead && roleOf(lead) !== 'Team Lead') risks.push({name: lead, text: 'is Lead Captain but isn’t a Team Lead; only Team Leads can be Lead Captain'});
    if(lead){
      const hat = entries.find(e => e.captain && e.name.toLowerCase() === lead.toLowerCase());
      if(hat) risks.push({name: lead, text: `is Lead Captain and also in ${hat.slot}: one hat only; move a Team Lead or Trainer into ${hat.slot}`});
      else if(!entries.some(e => e.name.toLowerCase() === lead.toLowerCase())) leadership.push({name: lead, text: 'is Lead Captain with no working spot: Runner if staffing allows, else Drinks 3 or FC Bagger'});
    }
    if(!lead && teamLeadsOnShift.length) risks.push({name: 'Lead Captain', text: `not set: ${teamLeadsOnShift.length} Team Lead${teamLeadsOnShift.length === 1 ? '' : 's'} on shift`});

    // Coverage: which zones have a Trainer or Team Lead in them.
    const leadersIn = {};
    let baggingCaptain = null;
    entries.forEach(e=>{
      const role = roleOf(e.name);
      if(!role) return;
      const z = suZoneKeyOf('foh', e.slot);
      (leadersIn[z] = leadersIn[z] || []).push(e.name);
      if(z === 'bagging' && SU_CAPTAIN_RE.test(e.slot)) baggingCaptain = e.name;
    });
    SU_REQUIRED_LEADER_ZONES.forEach(z=>{
      if(!leadersIn[z]) risks.push({name: suZoneName('foh', z), text: 'has no Trainer or Team Lead this daypart'});
    });
    // Stacking: a zone with 2+ leaders while a higher-priority zone has none.
    SU_LEADER_ZONE_PRIORITY.forEach(z=>{
      const n = (leadersIn[z] || []).length;
      if(n < 2) return;
      const bare = SU_LEADER_ZONE_PRIORITY.filter(o => o !== z && !leadersIn[o] && !(baggingCaptain && SU_BAGGING_CAPTAIN_REACH.includes(o)));
      if(bare.length) leadership.push({name: suZoneName('foh', z), text: `has ${n} leaders (${leadersIn[z].join(', ')}) while ${bare.map(o => suZoneName('foh', o)).join(', ')} ${bare.length === 1 ? 'has' : 'have'} none, spread them out`});
    });
    // Team Leads first: a Team Lead in a regular spot while a Trainer or
    // team member holds a captain slot.
    const lo = s => s.toLowerCase();
    const tlOff = entries.filter(e => !e.captain && roleOf(e.name) === 'Team Lead' && (!lead || lo(e.name) !== lo(lead)));
    const weakCaptains = entries.filter(e => e.captain && roleOf(e.name) !== 'Team Lead');
    if(tlOff.length && weakCaptains.length){
      leadership.push({name: tlOff.map(e => e.name).join(', '), text: `${tlOff.length === 1 ? 'is a Team Lead' : 'are Team Leads'} in a regular spot while ${weakCaptains.map(e => `${e.name} (${roleOf(e.name) || 'team member'})`).join(', ')} ${weakCaptains.length === 1 ? 'holds' : 'hold'} ${weakCaptains.map(e => e.slot).join(', ')}, Team Leads captain first`});
    }
    SU_STRETCH_LEADER_ZONES.forEach(z=>{
      if(leadersIn[z]) return;
      const reached = baggingCaptain && SU_BAGGING_CAPTAIN_REACH.includes(z);
      leadership.push({name: suZoneName('foh', z), text: reached
        ? `has no leader of its own, reached by the Bagging captain (${baggingCaptain}); add one if you can`
        : 'has no leader; add a Trainer or Team Lead if you can'});
    });
  }

  // BOH coverage: a leader in Primary, then Raw, then Secondary; Prep is the
  // last place for one (it's detached from the rest of the kitchen).
  if(section === 'boh'){
    const order = suLeaderZonePriority('boh');
    const leaders = entries.filter(e => roleOf(e.name)).map(e => ({name: e.name, slot: e.slot, z: suZoneKeyOf('boh', e.slot)}));
    const inZone = z => leaders.filter(l => l.z === z);
    if(leaders.length) order.forEach((z, i)=>{
      if(inZone(z).length) return;
      // Leaders who could move here: in a later zone, doubled up, or on Prep.
      const movable = leaders.filter(l => { const j = order.indexOf(l.z); return j === -1 || j > i || inZone(l.z).length > 1; });
      leadership.push({name: suZoneName('boh', z), text: movable.length
        ? `has no leader while ${movable.map(l => `${l.name} is on ${l.slot}`).join(', ')}; leaders go Primary first, then Raw, then Secondary, Prep last`
        : 'has no leader; add a Trainer or Team Lead if you can'});
    });
  }

  // Rotation: a leader back in the same zone as their last worked day.
  const placed = [...entries.map(e => ({name: e.name, slot: e.slot}))];
  const lead = posAssignments[key + '||' + SU_LEAD_CAPTAIN];
  if(section === 'foh' && lead) placed.push({name: lead, slot: SU_LEAD_CAPTAIN});
  const records = getSetupRecords(null, null).filter(r => r.section === section && r.date < date);
  const seen = new Set();
  placed.forEach(p=>{
    const k = p.name.toLowerCase();
    if(seen.has(k) || !roleOf(p.name)) return;
    seen.add(k);
    const mine = records.filter(r => r.name.toLowerCase() === k);
    const lastDay = mine.map(r => r.date).sort().pop();
    if(!lastDay) return;
    const before = new Set(mine.filter(r => r.date === lastDay).map(r => suZoneKeyOf(section, r.position)));
    const now = suZoneKeyOf(section, p.slot);
    if(before.has(now)){
      const when = suDaysBetween(lastDay, date) === 1 ? 'yesterday' : `on ${peaFormatDate(lastDay)}`;
      leadership.push({name: p.name, text: `was in ${suZoneName(section, now)} ${when} too. Rotate leaders to a different spot each day`});
    }
  });
  return {risks, leadership};
}

// ----- Actions -----

// The Lead on a daypart card's banner opens that part of the day's sheet, and
// that daypart becomes the one worked on.
document.getElementById('allDayparts').addEventListener('click', e=>{
  const open = e.target.closest('[data-su-lead-open]');
  if(!open || typeof dlOpen !== 'function') return;
  e.stopPropagation();
  if(open.dataset.suLeadDp){ suSelectedDaypart.foh = open.dataset.suLeadDp; suOpenCards.foh.add(open.dataset.suLeadDp); }
  const date = document.getElementById('daySelect').value;
  dlOpen(date, dlBlockOf(suCurrentDaypart('foh', date).dp.name).id);
});
