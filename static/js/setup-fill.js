// ===== FILL EMPTY SLOTS (TIM-42, rules v2 TIM-43) =====
// For leaders who want a whole set up drafted. Runs on demand, proposes people
// for the daypart's EMPTY slots only (anything a leader placed stays), and
// applies nothing until the leader taps Apply.
//
// Order of decisions:
//  1. Lead Captain (FOH) if none is set — whoever hasn't led the longest.
//  2. Captain slots, iPOS → Bagging → Host → Drinks → OMD: Team Leads first,
//     Trainers only once every Team Lead is leading (someone on for the whole
//     daypart before a late arrival or early leaver). The Lead Captain wears
//     one hat, so never a zone captain slot.
//  3. The Lead Captain's working spot: Runner if staffing reaches it, else
//     Drinks 3 or FC Bagger — whichever zone needs a leader more (Mid, 2–5:
//     DT Bagger 2).
//  4. Leader spread (FOH): one leader per zone in that same order before any
//     zone gets a second.
//  5. Practice Day: today's development picks into their target positions.
//  6. Every other empty slot in priority order: the best fit for the day
//     type, steered away from the spot and zone the person worked last shift
//     and from a second outside stretch (iPOS, OMD) in a row.
// Someone leaving part-way through is paired with someone arriving around
// then, and the two share one spot ("Josh/Lauren" = Josh, then Lauren).

let setupFillResults = {};   // "section||date||daypart" -> {at, signature, result}

// The daypart as Fill plans it (Nov 30 2026). Before it starts, or on any
// other day, the schedule as it stands. Once today's daypart is under way,
// from now: someone whose shift has already ended is gone, someone due later
// is still an arrival, and a handoff whose leaver has already left is just
// the arrival coming in. The window starts now, so "here the whole daypart"
// means here for the rest of it.
function suFillTiming(section, date, dpIndex){
  const t = suDaypartTiming(section, date, dpIndex);
  if(date !== today) return t;
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const {startMin, endMin} = t.window;
  if(nowMin <= startMin + SU_EDGE_MIN || nowMin >= endMin) return t;
  const lo = n => String(n).trim().toLowerCase();
  const gone = new Set(t.people.filter(p => p.to <= nowMin).map(p => lo(p.name)));
  const people = t.people.filter(p => !gone.has(lo(p.name))).map(p => ({...p,
    from: Math.max(p.from, nowMin),
    arrives: p.arrives !== null && p.arrives > nowMin + SU_EDGE_MIN ? p.arrives : null}));
  const pairs = t.pairs.filter(pr => !gone.has(lo(pr.out)));
  return {...t, people, pairs, gone: [...gone], live: true,
    effective: people.length - pairs.length,
    window: {...t.window, startMin: nowMin}};
}

const SU_FILL_WEIGHTS = {
  game:     {crushing: 3, rise: 2, unrated: 0.6, notyet: 0.1, na: 1},
  practice: {crushing: 2.5, rise: 2.3, unrated: 1.3, notyet: 1.1, na: 1}
};

function fillEmptySlots(section, date, dp, dpIndex){
  const posMap = section === 'foh' ? fohPositions : bohPositions;
  const slots = posMap[dp.name] || [];
  const key = suEvalKey(section, date, dp.name);
  const dayType = suDayType(section, date, dp);
  const weights = SU_FILL_WEIGHTS[dayType.type];
  const strength = peaStrengthByPerson();
  const peaNames = Object.keys(strength);
  const timing = suFillTiming(section, date, dpIndex);
  // A trainer on their new hire's spot is placed there: Fill leaves them (new-hires.js).
  const shadowing = typeof nhShadowing === 'function' ? nhShadowing(section, date, dpIndex, key) : [];
  const headcount = Math.max(0, timing.effective - shadowing.length);
  const winLen = Math.max(1, timing.window.endMin - timing.window.startMin);
  const lo = n => String(n).trim().toLowerCase();
  const rankOf = s => slots.indexOf(s) + 1;
  const leadKey = key + '||' + SU_LEAD_CAPTAIN;

  // A spot held only by people who aren't working it any more (off the
  // roster since it was posted, a swap, or not on today's roster at all; on
  // a live daypart, gone home) counts as open: a call-in's spot gets
  // refilled. The replacement only applies if the spot still holds them.
  const onRoster = new Set(suRosterFor(section, date).map(p => lo(p.name)));
  const offToday = n => !onRoster.has(lo(n)) || (typeof rosterIsOff === 'function' && rosterIsOff(date, section, n)) || (timing.gone || []).includes(lo(n));
  // On today but not in this daypart (a schedule put in again after Set Ups
  // were filled from the wrong one; Tim, Dec 7 2026): open too.
  const offDaypart = n => onRoster.size && !suOnDaypart(timing, n) && !(timing.gone || []).includes(lo(n));
  const heldByOff = {};
  slots.forEach(s=>{
    const names = suSplitNames(posAssignments[key + '||' + s]);
    if(names.length && names.every(n => offToday(n) || offDaypart(n))) heldByOff[s] = posAssignments[key + '||' + s];
  });
  const filled = s => !!posAssignments[key + '||' + s] && !heldByOff[s];

  // Everyone a leader already placed. In a handoff both names are taken.
  const placedNames = new Set();
  slots.forEach(s => { if(filled(s)) suSplitNames(posAssignments[key + '||' + s]).forEach(n => placedNames.add(lo(n))); });
  shadowing.forEach(n => placedNames.add(lo(n)));
  const currentLead = section === 'foh' && posAssignments[leadKey] && !suSplitNames(posAssignments[leadKey]).every(n => offToday(n) || offDaypart(n)) ? posAssignments[leadKey] : '';

  const proposals = [];   // {slot, rank, name, why, split?, expect?}
  const notes = [];

  // Leavers hand their spot to an arrival. A leaver the leader already placed
  // gets the split proposed on their slot; an unplaced one takes the arrival
  // along wherever they go.
  const partnerOf = {};
  timing.pairs.forEach(pr=>{
    if(placedNames.has(lo(pr.in))) return;
    const slot = slots.find(s => { const n = suSplitNames(posAssignments[key + '||' + s]); return n.length === 1 && lo(n[0]) === lo(pr.out); });
    if(slot){
      proposals.push({slot, rank: rankOf(slot), name: `${posAssignments[key + '||' + slot]}/${pr.in}`, split: true, expect: posAssignments[key + '||' + slot], why: `${pr.in} takes over @ ${suClock(pr.at)} when ${pr.out.split(/\s+/)[0]} leaves`});
      placedNames.add(lo(pr.in));
    } else if(!placedNames.has(lo(pr.out))){
      partnerOf[lo(pr.out)] = pr;
    }
  });
  const riding = new Set(Object.values(partnerOf).map(pr => lo(pr.in)));

  // People still free, with what we know about them.
  const records = getSetupRecords(null, null).filter(r => r.section === section && r.date < date);
  const person = p=>{
    const peaName = peaNames.length ? peaMatchName(p.name, peaNames) : null;
    const pea = peaName ? strength[peaName] : null;
    const mine = records.filter(r => lo(r.name) === lo(p.name));
    const lastDay = mine.map(r => r.date).sort().pop();
    const lastSlots = new Set(lastDay ? mine.filter(r => r.date === lastDay).map(r => r.position) : []);
    const lastZones = new Set([...lastSlots].map(s => suZoneKeyOf(section, s)));
    const greens = pea ? Object.values(pea.positions).filter(c => c.tier.key === 'crushing').length : 0;
    const partner = partnerOf[lo(p.name)] || null;
    // Share of the daypart this person (or their handoff) leaves uncovered.
    const miss = partner ? partner.gap / winLen : ((p.arrives !== null ? p.arrives - timing.window.startMin : 0) + (p.leaves !== null ? timing.window.endMin - p.leaves : 0)) / winLen;
    return {name: p.name, peaName, pea, role: suLeaderRole(section, date, p.name, strength), lastSlots, lastZones, greens, t: p, partner, miss};
  };
  let pool = timing.people.filter(p => !placedNames.has(lo(p.name)) && !riding.has(lo(p.name)) && lo(p.name) !== lo(currentLead)).map(person);
  const isTL = who => who.role === 'Team Lead';
  const isTrainer = who => who.role === 'Trainer';
  // Here for the whole daypart, as a leader: a leader handing their spot to
  // a team member part-way through isn't, or the captain spot (or the
  // zone's leader) passes to someone who isn't a leader.
  const steadyLeader = who => who.miss <= 0.1 && (!who.partner || !!suLeaderRole(section, date, who.partner.in, strength));

  // `fixed`: a placement a leader rule made (Lead Captain, captain spots,
  // the Lead Captain's working spot, the leader spread), which "no
  // skipping" never moves.
  const take = (who, slot, why, fixed)=>{
    pool = pool.filter(p => p !== who);
    const handoff = who.partner && slot !== SU_LEAD_CAPTAIN;
    const off = heldByOff[slot];
    proposals.push({slot, rank: slot === SU_LEAD_CAPTAIN ? 0 : rankOf(slot), name: handoff ? `${who.name}/${who.partner.in}` : who.name, who, fixed: !!fixed,
      ...(off ? {expect: off} : {}),
      why: why + (handoff ? ` · → ${who.partner.in} @ ${suClock(who.partner.at)}` : '') + (off ? ` · in for ${off.split('/').map(n => n.split(/\s+/)[0]).join('/')} (off today)` : '')});
  };
  const cellFor = (who, slot) => {
    const positions = peaPositionsForSlot(section, slot);
    if(!positions.length) return {tier: 'na', cell: null};
    const cell = who.pea ? positions.map(p => who.pea.positions[p]).filter(Boolean).sort((a, b) => b.avg - a.avg)[0] || null : null;
    return {tier: cell ? cell.tier.key : 'unrated', cell};
  };
  const fitText = (who, slot)=>{
    const {tier, cell} = cellFor(who, slot);
    if(tier === 'na') return 'not a rated spot';
    return cell ? `${cell.tier.label} ${cell.avg.toFixed(2)}` : 'unrated here';
  };
  const outsideFor = (who, slot) => suIsOutside(section, slot)
    ? suOutsideRun(section, date, who.name, dp.name, who.t.from, who.partner ? who.partner.at : who.t.to) : null;
  const score = (who, slot)=>{
    const {tier, cell} = cellFor(who, slot);
    let s = weights[tier] + (cell ? (cell.avg - 2) * 0.3 : 0);
    // Trend: someone slipping in this position is a shakier pick than their
    // average says; someone rising, a slightly better one.
    if(cell && who.peaName){
      const tr = peaTrend(who.peaName, peaPositionsForSlot(section, slot).find(p => who.pea.positions[p] === cell));
      if(tr && tr.dir === 'down') s -= 0.4;
      else if(tr && tr.dir === 'up') s += 0.15;
    }
    // Rotation: leaders should be somewhere different every day, so a repeat
    // zone costs them far more than it costs a team member.
    if(who.lastSlots.has(slot)) s -= who.role ? 1.2 : 0.6;
    else if(who.lastZones.has(suZoneKeyOf(section, slot))) s -= who.role ? 0.9 : 0.25;
    // Not here for the whole daypart: better in a later-priority spot.
    s -= who.miss * 3;
    // Outside (iPOS, OMD): never past 3.5 hours in a row, and rotate inside
    // after an outside daypart.
    const run = outsideFor(who, slot);
    if(run && run.minutes > SU_OUTSIDE_LIMIT_MIN) s -= 3;
    else if(run && run.touching.length) s -= 1.2;
    return s;
  };
  // Past 3.5 hours outside is off the table unless nobody else can go.
  const tooLongOutside = (who, slot) => { const run = outsideFor(who, slot); return !!run && run.minutes > SU_OUTSIDE_LIMIT_MIN; };
  const best = (candidates, slot, bonus) => {
    const ok = candidates.filter(who => !tooLongOutside(who, slot));
    return (ok.length ? ok : candidates)
    .map(who => ({who, s: score(who, slot) + (bonus ? bonus(who) : 0)}))
    .sort((a, b) => b.s - a.s || a.who.greens - b.who.greens || a.who.name.localeCompare(b.who.name))[0];
  };
  // A captain slot can't sit empty while its leader is on the way in or gone.
  const captainBonus = who => -who.miss * 4;
  const extraNotes = (who, slot)=>{
    const bits = [];
    if(who.lastSlots.has(slot)) bits.push('same spot as last shift');
    const run = outsideFor(who, slot);
    if(run && run.minutes > SU_OUTSIDE_LIMIT_MIN) bits.push(`outside ${(run.minutes / 60).toFixed(1)}h in a row`);
    else if(run && run.touching.length) bits.push(`outside in ${run.touching.map(suShortDaypart).join(', ')} too`);
    if(!who.partner && who.t.arrives !== null) bits.push(`from ${suClock(who.t.arrives)}`);
    if(!who.partner && who.t.leaves !== null) bits.push(`leaves ${suClock(who.t.leaves)}`);
    return bits.length ? ' · ' + bits.join(' · ') : '';
  };

  // Empty slots we'll try to fill: priority order, as many as there are spots.
  const empty = slots.filter(s => !filled(s));
  const inRange = empty.filter(s => headcount === 0 || rankOf(s) <= headcount);
  const extra = empty.filter(s => !inRange.includes(s));
  const open = [...inRange, ...extra];
  const isOpen = s => open.includes(s) && !proposals.some(p => p.slot === s);
  const zonePriority = s => { const i = suLeaderZonePriority(section).indexOf(suZoneKeyOf(section, s)); return i === -1 ? 99 : i; };

  // Who is leading each zone: placed leaders plus leaders proposed so far.
  const leadersIn = z => slots.filter(s => suZoneKeyOf(section, s) === z).reduce((n, s)=>{
    const prop = proposals.find(p => p.slot === s && !p.split);
    const names = prop ? [prop.name.split('/')[0]] : filled(s) ? suSplitNames(posAssignments[key + '||' + s]).slice(0, 1) : [];
    return n + names.filter(nm => suLeaderRole(section, date, nm, strength)).length;
  }, 0);

  // 1. Lead Captain
  let leadWho = null;
  if(section === 'foh'){
    // Fill picks a Lead Captain only for someone allowed to choose one (setup-leaders.js).
    if(!currentLead && !suCanChooseLead()){
      notes.push('A Team Lead chooses the Lead Captain.');
    } else if(!currentLead){
      const options = leadCaptainOptions(date, dp, dpIndex).options.filter(o => pool.some(p => p.name === o.name));
      const whole = options.filter(o => { const who = pool.find(p => p.name === o.name); return who.t.arrives === null && who.t.leaves === null; });
      const top = (whole.length ? whole : options)[0];
      if(top){
        leadWho = pool.find(p => p.name === top.name);
        take(leadWho, SU_LEAD_CAPTAIN, top.ledToday.length ? `already leading ${top.ledToday.join(', ')} today` : top.since === null ? 'hasn’t been Lead Captain yet' : `last led ${top.since} day${top.since === 1 ? '' : 's'} ago`, true);
      } else if(timing.people.some(p => suLeaderRole(section, date, p.name, strength) === 'Team Lead')){
        notes.push('Every Team Lead on shift is already placed — set a Lead Captain from the Lead line.');
      }
    } else if(!suLeadWorkingSlot(date, dp)){
      const p = timing.people.find(x => lo(x.name) === lo(currentLead));
      if(p) leadWho = person(p);
    }
  }

  // 2. Captain slots — Team Leads first, then Trainers. Never the Lead Captain.
  // Only captain spots staffing reaches: one past today's headcount is
  // filled at the end if people are left, so a leader isn't spent on a spot
  // "no skipping" would then pull them out of.
  inRange.filter(s => SU_CAPTAIN_RE.test(s)).sort((a, b) => zonePriority(a) - zonePriority(b) || rankOf(a) - rankOf(b)).forEach(slot=>{
    // Team Leads first, Trainers next — but someone here for the whole
    // daypart before anyone arriving late or leaving early, so the captain
    // spot never sits empty. A part-daypart Team Lead then leads a zone.
    const tiers = [pool.filter(w => isTL(w) && steadyLeader(w)), pool.filter(w => isTrainer(w) && steadyLeader(w)), pool.filter(isTL), pool.filter(isTrainer)];
    const cands = tiers.find(t => t.length) || [];
    const pick = cands.length ? best(cands, slot, captainBonus) : null;
    if(pick) take(pick.who, slot, `${pick.who.role} · ${fitText(pick.who, slot)}${extraNotes(pick.who, slot)}${pick.who.partner && !steadyLeader(pick.who) ? ' · no leader free for the rest of the daypart' : ''}`, true);
    else if(!headcount || rankOf(slot) <= headcount) notes.push(`${slot} needs a Team Lead or Trainer — none free on shift.`);
  });

  // 3. The Lead Captain's working spot.
  if(leadWho){
    const weakness = z => slots.filter(s => suZoneKeyOf(section, s) === z).reduce((n, s)=>{
      const prop = proposals.find(p => p.slot === s && !p.split);
      const nm = prop ? prop.name.split('/')[0] : suSplitNames(posAssignments[key + '||' + s])[0];
      if(!nm) return n;
      const peaName = peaNames.length ? peaMatchName(nm, peaNames) : null;
      const cell = peaName ? peaPositionsForSlot(section, s).map(p => strength[peaName].positions[p]).filter(Boolean).sort((a, b) => b.avg - a.avg)[0] : null;
      return n + (cell && cell.tier.key === 'crushing' ? 0 : 1);
    }, 0);
    const home = suPickLeadHome(dp, slots, headcount, isOpen, leadersIn, weakness);
    if(home){
      pool = pool.filter(p => p !== leadWho);
      proposals.push({slot: home.slot, rank: rankOf(home.slot), name: leadWho.name, who: leadWho, fixed: true, ...(heldByOff[home.slot] ? {expect: heldByOff[home.slot]} : {}), why: `Lead Captain’s working spot · ${home.why}`});
    } else {
      notes.push(`No Runner, Drinks 3 or FC Bagger spot free for ${leadWho.name} to work as Lead Captain.`);
    }
  }

  // 4. Leader spread: a leader in each zone before any zone gets a second —
  //    FOH iPOS → Bagging → Host → Drinks → OMD, BOH Primary → Raw →
  //    Secondary (Prep last: it's not in the spread). Team Leads before Trainers.
  {
    for(let round = 1; round <= 3; round++){
      let placed = 0;
      suLeaderZonePriority(section).forEach(z=>{
        if(leadersIn(z) >= round) return;
        // Leaders here for the whole daypart (or handing off to someone);
        // one leaving early would leave the zone's spot empty.
        const tls = pool.filter(w => isTL(w) && steadyLeader(w)), trainers = pool.filter(w => isTrainer(w) && steadyLeader(w));
        const cands = tls.length ? tls : trainers;
        if(!cands.length) return;
        const zoneSlots = inRange.filter(s => isOpen(s) && suZoneKeyOf(section, s) === z && !SU_CAPTAIN_RE.test(s));
        if(!zoneSlots.length) return;
        // Spreading is optional: skip a zone rather than send a leader past
        // 3.5 hours outside.
        const picks = zoneSlots.map(slot => ({slot, ...best(cands, slot)})).filter(x => !tooLongOutside(x.who, x.slot)).sort((a, b) => b.s - a.s || rankOf(a.slot) - rankOf(b.slot));
        const pick = picks[0];
        if(!pick) return;
        take(pick.who, pick.slot, `leads ${suZoneName(section, z)} · ${pick.who.role} · ${fitText(pick.who, pick.slot)}${extraNotes(pick.who, pick.slot)}`, true);
        placed++;
      });
      if(!placed || !pool.some(p => p.role)) break;
    }
  }

  // 5. Practice Day: development picks into their target positions.
  if(dayType.type === 'practice'){
    const dev = developShift(section, date, dp, dpIndex);
    dev.picks.forEach(pick=>{
      if(!pick.target) return;
      const who = pool.find(p => p.name === pick.name);
      if(!who) return;
      // Only spots within today's headcount, so a development pick never
      // leaves a priority spot empty.
      const slot = inRange.find(s => isOpen(s) && !SU_CAPTAIN_RE.test(s) && peaPositionsForSlot(section, s).includes(pick.target.pos) && !tooLongOutside(who, s));
      if(slot) take(who, slot, `★ develop on ${pick.target.pos}${pick.pair ? ` · pair with ${pick.pair.name}` : ''}`);
    });
  }

  // 6. Everything else, in priority order.
  open.forEach(slot=>{
    if(!isOpen(slot) || !pool.length) return;
    const cands = SU_CAPTAIN_RE.test(slot) ? pool.filter(p => p.role) : pool;
    const pick = cands.length ? best(cands, slot, SU_CAPTAIN_RE.test(slot) ? captainBonus : null) : null;
    if(pick) take(pick.who, slot, `${fitText(pick.who, slot)}${extraNotes(pick.who, slot)}`);
  });

  // No skipping (the set up's rule): a spot can't sit open while one lower
  // on the list is filled. Move the lowest proposed placement up into the
  // highest open spot until none is skipped. A leader's own placements are
  // never moved; if one of those sits below an open spot, say so.
  for(let guard = 0; guard < slots.length; guard++){
    const hole = open.filter(s => isOpen(s)).sort((a, b) => rankOf(a) - rankOf(b))[0];
    if(!hole) break;
    // Only a plain placement moves up: never one a leader rule made, never a
    // team member into a captain spot, never anyone past 3.5 hours outside.
    const mover = proposals.filter(p => !p.split && !p.fixed && p.who && p.slot !== SU_LEAD_CAPTAIN && p.rank > rankOf(hole)
      && (!SU_CAPTAIN_RE.test(hole) || p.who.role) && !tooLongOutside(p.who, hole)).sort((a, b) => b.rank - a.rank)[0];
    if(!mover) break;
    if(heldByOff[mover.slot]){ delete mover.expect; mover.why = mover.why.replace(/ · in for [^·]*\(off today\)/, ''); }
    if(heldByOff[hole]){ mover.expect = heldByOff[hole]; }
    mover.why = `${mover.why.split(' · ')[0]} · moved up from ${mover.slot} so #${rankOf(hole)} isn’t skipped`;
    mover.slot = hole;
    mover.rank = rankOf(hole);
  }
  // The Lead Captain's working spot is one of three (Runner, Drinks 3, FC
  // Bagger), so it can sit past an open spot: say so, rather than "move
  // someone up".
  const leadHome = proposals.find(p => p.why.startsWith('Lead Captain’s working spot'));
  const below = (s, t) => rankOf(t) > rankOf(s) && (filled(t) || proposals.some(p => p.slot === t));
  const holes = open.filter(s => isOpen(s) && slots.some(t => below(s, t) && !(leadHome && t === leadHome.slot)));
  const leadHoles = leadHome ? open.filter(s => isOpen(s) && !holes.includes(s) && below(s, leadHome.slot)) : [];
  if(leadHoles.length) notes.push(`${leadHoles.map(s => `${s} (#${rankOf(s)})`).join(', ')} ${leadHoles.length === 1 ? 'is' : 'are'} open because the Lead Captain works ${leadHome.slot} (#${leadHome.rank}), the nearest of their spots.`);
  if(holes.length) notes.push(`${holes.map(s => `${s} (#${rankOf(s)})`).join(', ')} ${holes.length === 1 ? 'is' : 'are'} open while a spot lower on the list is filled — move someone up.`);

  const stillNeeded = inRange.filter(s => isOpen(s) && !leadHoles.includes(s));
  if(stillNeeded.length) notes.push(`Not enough people for ${stillNeeded.map(s => `${s} (#${rankOf(s)})`).join(', ')}.`);
  const offLeft = Object.keys(heldByOff).filter(s => isOpen(s) && (!headcount || rankOf(s) <= headcount));
  if(offLeft.length) notes.push(`${offLeft.map(s => `${s} (#${rankOf(s)})`).join(', ')} still ${offLeft.length === 1 ? 'shows someone' : 'show people'} who ${offLeft.length === 1 ? 'is' : 'are'} off today, and nobody is free to take ${offLeft.length === 1 ? 'it' : 'them'}.`);
  if(timing.live) notes.push(`Planned from ${suClock(timing.window.startMin)}: ${timing.gone.length ? `${timing.gone.length} already gone home, ` : ''}anyone due later counts as arriving.`);
  if(!timing.people.length) notes.push('No roster for this daypart — import the weekly HotSchedules CSV first.');
  if(!peaNames.length) notes.push('No PEA ratings uploaded, so picks can’t use strengths yet.');

  proposals.sort((a, b) => a.rank - b.rank);
  return {dayType, proposals: proposals.map(({who, fixed, ...p}) => p), notes, leftOver: pool.map(p => p.name)};
}

function suFillSheetHtml(section, date, dp, dpIndex){
  const key = suEvalKey(section, date, dp.name);
  const res = setupFillResults[key];
  if(!res) return '';
  const r = res.result;
  const stale = res.signature !== suDevelopSignature(section, date, dp, dpIndex);
  const rule = (r.dayType.type === 'game'
    ? 'Game Day — strongest fit in each spot.'
    : 'Practice Day — key spots stay strong; today’s development picks go to their target positions.')
    + (section === 'foh' ? ' Team Leads lead first (Lead Captain, then captain spots), then leaders spread iPOS → Bagging → Host → Drinks → OMD.' : '');
  const rows = r.proposals.map(p => `
    <div class="su-pb-row">
      <span class="su-pb-k">${p.slot === SU_LEAD_CAPTAIN ? 'Lead' : '#' + p.rank}</span>
      <span class="su-pb-v"><b>${escapeHtml(p.name.split('/').join(' → '))}</b><span>${escapeHtml(p.slot)} · ${escapeHtml(p.why)}</span></span>
    </div>`).join('');
  const body = `
    <p class="su-sheet-rule">${escapeHtml(rule)} Spots you already filled stay as they are.</p>
    ${stale ? '<div class="su-eval-stale">The roster or set up changed — tap Fill again for a fresh draft.</div>' : ''}
    ${r.proposals.length ? `<div class="su-pb">${rows}</div>` : '<div class="su-note">Nothing to fill — every spot up to today’s headcount is taken, or nobody is free.</div>'}
    ${r.notes.map(n => `<div class="su-eval-note">${escapeHtml(n)}</div>`).join('')}
    ${r.leftOver.length ? `<div class="su-eval-note">Still free after this: ${r.leftOver.map(escapeHtml).join(', ')}.</div>` : ''}
    ${r.proposals.length && !stale ? `<div class="su-person-actions"><button type="button" class="su-btn-line" data-su-close-sheet="1">Cancel</button><button type="button" class="su-btn-dark" data-su-apply-fill="1">Apply ${r.proposals.length} placement${r.proposals.length === 1 ? '' : 's'}</button></div>` : ''}`;
  return suSheetFrame(`Fill empty slots · ${suShortDaypart(dp.name)}`, body);
}

document.getElementById('allDayparts').addEventListener('click', async e=>{
  if(!e.target.closest('[data-su-apply-fill]')) return;
  e.stopPropagation();
  const date = document.getElementById('daySelect').value;
  const {dp, dpIndex} = suCurrentDaypart(currentPosSection, date);
  const key = suEvalKey(currentPosSection, date, dp.name);
  const res = setupFillResults[key];
  if(!res || res.signature !== suDevelopSignature(currentPosSection, date, dp, dpIndex)) return;
  let applied = 0;
  res.result.proposals.forEach(p=>{
    const k = key + '||' + p.slot;
    // A split only applies if the slot still holds who it held; anything
    // else filled meanwhile is left alone.
    // A split, or a spot held by someone off today, only applies if the spot
    // still holds who it held; anything else filled meanwhile is left alone.
    if(p.expect !== undefined ? posAssignments[k] !== p.expect : posAssignments[k]) return;
    posAssignments[k] = p.name;
    delete posVacancyFlags[k];
    applied++;
  });
  if(applied) touchLastUpdated(date);
  delete setupFillResults[key];
  suSheet = null;
  renderAllDayparts();
  saveState();
  showToast(`✓ ${applied} placement${applied === 1 ? '' : 's'} applied${suMode === 'coach' ? ' — tap Evaluate to check' : ''}`);
});
