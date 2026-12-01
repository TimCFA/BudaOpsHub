// ===== HOW CAN I HELP? (Tim, Dec 1 2026) =====
// Tim's leader asked for a list that lets every team leader always answer
// "How can I help? How can I add value?" during a shift.
//
// Its own page (/lists/add-value, Lists → Add Value, Hub → Run the shift),
// for Team Leads and up, and one line on a Team Lead's and a director's Right
// Now card that opens it. Two parts:
//  - Needs a leader now: what the hub already knows is waiting this minute
//    on the leader's side (open spots, people with no spot, a zone nobody
//    owns or a handoff behind, timers due, breaks due, the Food Safety
//    walkthrough, prep behind, waste over the limit, tickets waiting, a new
//    hire on the floor). Read from the same helpers as Home (right-now.js);
//    every line opens the screen that fixes it.
//  - Pick one: a starter list of ways to add value, by the time the leader
//    has (2, 10 or 30 minutes), FOH and kitchen apart (AV_IDEAS). The list is
//    data, so a line can be added or reworded in one place.
// It reads only what the phone already has and saves nothing. FOH is English
// only; the kitchen's side carries Spanish from the glossary's "How can I
// help?" section.

const AV_SIDE_KEY = 'cfaBudaAddValueSide';
const AV_TIMES = [2, 10, 30];

// The starter list (Dec 1 2026, for Tim to react to). side: foh | boh;
// mins: the time it takes; area: guests | team | place; go: where a tap opens
// (right-now.js rnGo; {handoff} is the coming Zone Reset handoff, {next} the
// next open day).
const AV_IDEAS = [
  // ----- Front of house -----
  {side: 'foh', mins: 2, area: 'guests', text: 'Touch a table', why: 'Ask how the meal is, offer a refill or take a tray. Learn one guest’s name.'},
  {side: 'foh', mins: 2, area: 'guests', text: 'Check the drive-thru line', why: 'If cars are stacking up, grab an iPOS and take orders face to face.'},
  {side: 'foh', mins: 2, area: 'team', text: 'Catch someone doing it right', why: 'Tell them exactly what they did and why it matters.'},
  {side: 'foh', mins: 2, area: 'team', text: 'Ask “What’s slowing you down?”', why: 'Ask whoever looks the busiest, then fix that one thing.'},
  {side: 'foh', mins: 2, area: 'place', text: 'Reset the drink and sauce station', why: 'Wipe it down; fill lids, straws, napkins and sauces.'},
  {side: 'foh', mins: 10, area: 'team', text: 'Coach one person at their spot', why: 'One thing they do well and one thing to sharpen, against their position’s PEC.', go: 'setups:foh|{today}|'},
  {side: 'foh', mins: 10, area: 'team', text: 'Check in with a new hire', why: 'How is it going, what have they learned, who are they with next?'},
  {side: 'foh', mins: 10, area: 'team', text: 'Give a PEA', why: 'Rate someone you watched today while it’s fresh.', go: 'pea'},
  {side: 'foh', mins: 10, area: 'place', text: 'Work the next zone reset', why: 'Jump in beside whoever owns the zone.', go: 'zone:{handoff}'},
  {side: 'foh', mins: 10, area: 'place', text: 'Walk the restrooms', why: 'Clean, stocked and smelling fresh. Fix it, don’t just note it.'},
  {side: 'foh', mins: 10, area: 'place', text: 'Walk the lot and the lanes', why: 'Trash, cones, the menu boards and the walkways.'},
  {side: 'foh', mins: 30, area: 'team', text: 'Teach someone a new position', why: 'Pick someone ready to grow and plan it with their trainer.'},
  {side: 'foh', mins: 30, area: 'team', text: 'Sit down with one team member', why: 'Ask about their goals and what would make their shift better. Listen more than you talk.'},
  {side: 'foh', mins: 30, area: 'place', text: 'Fix what bugs you', why: 'Something that slows the team every shift: fix it for good, not for today.'},
  {side: 'foh', mins: 30, area: 'place', text: 'Deep clean what nobody owns', why: 'High chairs, window sills, baseboards, the condiment cabinet.'},
  {side: 'foh', mins: 30, area: 'team', text: 'Fill tomorrow’s Set Ups', why: 'Open spots and call-ins, before they are tomorrow’s problem.', go: 'setups:foh|{next}|'},
  // ----- Kitchen -----
  {side: 'boh', mins: 2, area: 'guests', text: 'Taste the food', why: 'A filet, a nugget, a fry: hot, fresh and seasoned right? Tell the station what you found.'},
  {side: 'boh', mins: 2, area: 'guests', text: 'Check hold times', why: 'Pull anything past its time and tell the station.'},
  {side: 'boh', mins: 2, area: 'team', text: 'Catch someone doing it right', why: 'Tell them exactly what they did and why it matters.'},
  {side: 'boh', mins: 2, area: 'team', text: 'Ask “What’s slowing you down?”', why: 'Ask whoever looks the busiest, then fix that one thing.'},
  {side: 'boh', mins: 2, area: 'place', text: 'Reset a station', why: 'Wipe it down and restock it before it runs out.'},
  {side: 'boh', mins: 10, area: 'place', text: 'Check the Prep Board', why: 'Find what’s behind and jump in.', go: 'prepboard'},
  {side: 'boh', mins: 10, area: 'place', text: 'Do a temp check', why: 'Walk-in, reach-ins and the food on the line. Fix anything out of range.', go: 'foodsafety'},
  {side: 'boh', mins: 10, area: 'place', text: 'Check the thaw', why: 'Is enough pulled for tomorrow, labeled and dated?'},
  {side: 'boh', mins: 10, area: 'team', text: 'Coach one person at their station', why: 'One thing they do well and one thing to sharpen, against their position’s PEC.', go: 'setups:boh|{today}|'},
  {side: 'boh', mins: 10, area: 'team', text: 'Check in with a new hire', why: 'How is it going, what have they learned, who are they with next?'},
  {side: 'boh', mins: 10, area: 'team', text: 'Catch up dish', why: 'Ten minutes on dish so the line never waits on a pan.'},
  {side: 'boh', mins: 30, area: 'team', text: 'Teach someone a new station', why: 'Pick someone ready to grow and plan it with their trainer.'},
  {side: 'boh', mins: 30, area: 'team', text: 'Sit down with one team member', why: 'Ask about their goals and what would make their shift better. Listen more than you talk.'},
  {side: 'boh', mins: 30, area: 'place', text: 'Organize the walk-in', why: 'First in, first out; everything labeled and dated; the floor clear.'},
  {side: 'boh', mins: 30, area: 'place', text: 'Fix what bugs you', why: 'Something that slows the team every shift: fix it for good, not for today.'},
  {side: 'boh', mins: 30, area: 'place', text: 'Deep clean what nobody owns', why: 'Under the equipment, behind the breading tables, the top shelves.'},
];
const AV_AREAS = {guests: 'Guests', team: 'Team', place: 'Food & place'};
const AV_ICONS = {
  guests: '<path d="M4 20c.9-3.6 4-5.5 8-5.5s7.1 1.9 8 5.5"/><circle cx="12" cy="8" r="3.6"/>',
  team: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6"/><path d="M17.5 14.2c1.8.6 3 2.2 3.5 4.8"/>',
  place: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.8V20h12V9.8"/><path d="M10 20v-5h4v5"/>',
};
const avSvg = (d, s) => `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

let avMins = 2;
let avSide = (() => { try{ return localStorage.getItem(AV_SIDE_KEY) || ''; }catch(e){ return ''; } })();

// Team Leads and up, like Huddle and PEA Scores (navigation.js, bottom-nav.js can()).
function avShown(){ return !(typeof scHidden === 'function' && scHidden()); }
function avEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s); }

// The leader's side: the one they chose here, else the one they're on today.
function avSideNow(){
  if(avSide === 'foh' || avSide === 'boh') return avSide;
  const v = typeof rnViewer === 'function' ? rnViewer() : {name: ''};
  const on = v.name && typeof rnOnRoster === 'function' ? rnOnRoster(v.name, today).filter(o => o.side === 'foh' || o.side === 'boh') : [];
  return on.length && on.every(o => o.side === 'boh') ? 'boh' : 'foh';
}

// What needs a leader on a side this minute: rows in Home's shape
// (right-now.js rnRow), the most pressing first. Nothing outside open hours.
function avNeeds(side, day){
  if(typeof rnRow !== 'function' || day.closed) return [];
  const boh = side === 'boh', es = (en, ...a) => boh ? esText(en, ...a) : '';
  const rows = [], dpIndex = rnDaypartIndex(side, day.now);
  const g = rnDaypartGaps(side, today, dpIndex), dpShort = rnShort(g.dp.name);
  if(g.open.length){
    const s = g.open[0].slot;
    rows.push(rnRow(String(g.open.length), `open spot${g.open.length === 1 ? '' : 's'} for ${dpShort}: ${g.open.slice(0, 3).map(t => t.slot).join(', ')}${g.open.length > 3 ? '…' : ''}`, es('Open spots now'), `spot:${side}|${g.dp.name}|${s}`, 'bad'));
  }
  if(g.unplaced.length){
    const when = day.now < day.opensAt ? `scheduled for ${dpShort}` : 'on the clock';
    rows.push(rnRow(String(g.unplaced.length), `${when} with no spot: ${g.unplaced.slice(0, 3).map(suDisplayName).join(', ')}${g.unplaced.length > 3 ? '…' : ''}`, es('Scheduled with no spot'), `setups:${side}|${today}|${g.dp.name}`, 'bad'));
  }
  if(!boh && typeof rnHandoff === 'function'){
    const hand = rnHandoff(today);
    if(hand){
      const left = hand.zones.filter(z => !z.done), nobody = left.filter(z => !z.owners.length);
      if(nobody.length) rows.push(rnRow(String(nobody.length), `zone${nobody.length === 1 ? '' : 's'} with nobody: ${nobody.map(z => z.zone).join(', ')} · ${hand.title} at ${rnClock(hand.at)}`, '', `zone:${hand.name}`, 'bad'));
      else if(left.length && day.now >= hand.at - 30) rows.push(rnRow(`${hand.zones.length - left.length}/${hand.zones.length}`, `zones reset: ${hand.title} · ${left.length} to go by ${rnClock(hand.at)}`, '', `zone:${hand.name}`, 'bad'));
    }
  }
  if(!boh && typeof rnTimerRows === 'function') rnTimerRows().filter(r => r.tone === 'bad').forEach(r => rows.push(r));
  const due = rnBreaksSoon(side, day.now).filter(b => b.start <= day.now + 10);
  if(due.length) rows.push(rnRow(String(due.length), `break${due.length === 1 ? '' : 's'} due: ${due.slice(0, 3).map(b => `${suDisplayName(b.name)} ${rnClock(b.start)}`).join(', ')}`, es('Breaks due soon'), `breaks:${side}`, 'warn'));
  const fs = rnFoodSafety();
  if(day.now >= day.opensAt && !(fs && fs.done === fs.total)){
    rows.push(rnWith(rnRow(fs ? `${fs.done}/${fs.total}` : '0', fs && fs.done ? 'Food Safety walkthrough: under way · finish it today' : 'Food Safety walkthrough: not started today', es('Food Safety walkthrough not done'), 'foodsafety', 'warn'), fs ? {bar: fs.done / fs.total} : {}));
  }
  if(boh && typeof rnPrepLeft === 'function'){
    const p = rnPrepLeft();
    if(p && p.units) rows.push(rnRow(String(p.units), `prep behind: ${p.left.slice(0, 3).map(x => `${x.name} ${x.left}`).join(', ')}`, es('Prep behind'), 'prepboard', 'warn'));
  }
  const w = rnWaste();
  if(w.over) rows.push(rnWith(rnRow(rnMoney(w.total), `waste today: over the ${rnMoney(w.limit)} limit · find out why`, es('Waste over the limit'), 'waste', 'bad'), {bar: 1}));
  const tk = rnLeaderTicketRow(boh);
  if(tk && tk.tone !== 'ok') rows.push(tk);
  // A new hire on the floor now: a chance, not a problem (navy).
  avNewHiresOn(side, day, g.dp).forEach(n => rows.push(rnWith(rnRow('', `new hire on the floor: ${suDisplayName(n.name)}${n.spot ? ` · on ${n.spot}` : ''} · check in with them`, es('New hire on the floor'), `setups:${side}|${today}|${g.dp.name}`, ''), {who: n.name})));
  return rows;
}

// The roster's "In training" people on the clock now, and their spot.
function avNewHiresOn(side, day, dp){
  const list = rnRoster(side, today).filter(p => p.training && rosterOverlaps(p, day.now, day.now + 1));
  return list.slice(0, 3).map(p => {
    const key = Object.keys(posAssignments).find(k => {
      const [s, d, name, slot] = k.split('||');
      return s === side && d === today && name === dp.name && slot !== SU_LEAD_CAPTAIN && suSplitNames(posAssignments[k]).some(x => rnSame(x, p.name));
    });
    return {name: p.name, spot: key ? key.split('||')[3] : ''};
  });
}

// Home: one line on a Team Lead's and a director's card (right-now.js
// rnLeadCard), under the floor's counts: how many things need a leader on
// their side, or the invitation to pick one.
function avHomeRow(side, day){
  if(!avShown() || day.closed || typeof rnRow !== 'function') return null;
  const n = avNeeds(side, day).filter(r => r.tone === 'bad' || r.tone === 'warn').length;
  const boh = side === 'boh';
  const row = rnRow('', n ? `How can I help: ${n} thing${n === 1 ? '' : 's'} need a leader · or pick one for the time you have` : 'How can I help: pick one for the time you have · 2, 10 or 30 minutes',
    boh ? esText(n ? 'N things need a leader' : 'Pick one for the time you have', n) : '', 'addvalue', '');
  row.icon = 'hand';
  return row;
}

// The page opened (navigation.js).
function avActivate(){ avRender(); }

function avGoOf(go){
  if(!go) return '';
  const day = typeof rnDay === 'function' ? rnDay() : {next: today};
  const handoff = typeof zrCurrentHandoff === 'function' ? zrCurrentHandoff() : '';
  if(/\{handoff\}/.test(go) && !handoff) return 'zonereset';
  return go.replace('{today}', today).replace('{next}', day.next).replace('{handoff}', handoff);
}

function avIdeaHtml(it, boh){
  const go = avGoOf(it.go), es = t => boh ? esSpan(esText(t), true) : '';
  const tap = go ? ` data-av-go="${avEsc(go)}" role="button" tabindex="0"` : '';
  return `<li class="av-idea${go ? ' is-go' : ''}"${tap}>
      <i class="av-ic is-${it.area}">${avSvg(AV_ICONS[it.area])}</i>
      <span class="av-t"><small class="av-k">${avEsc(AV_AREAS[it.area])}${boh ? ` · ${avEsc(esText(AV_AREAS[it.area]))}` : ''}</small><b>${avEsc(it.text)}</b>${es(it.text)}<span class="av-why">${avEsc(it.why)}</span>${es(it.why)}</span>
      ${go ? `<span class="av-go">${avSvg('<path d="M9 6l6 6-6 6"/>')}</span>` : ''}
    </li>`;
}

function avRender(){
  const root = document.getElementById('addvalueRoot');
  if(!root) return;
  if(!avShown()){
    root.innerHTML = `<div class="av-head"><h2 class="av-title">How can I help?</h2></div><p class="av-none">Team Leads and up: sign in with your clock-in PIN to see what needs a leader.</p>`;
    return;
  }
  const side = avSideNow(), boh = side === 'boh';
  const L = (en, ...a) => boh && typeof esHtml === 'function' ? esHtml(en, ...a) : '';
  const day = rnDay();
  const needs = avNeeds(side, day);
  const urgent = needs.filter(r => r.tone === 'bad' || r.tone === 'warn').length;
  const es = t => boh && t ? esSpan(t, true) : '';
  const go = g => g ? ` data-rn-go="${avEsc(g)}" role="button" tabindex="0"` : '';
  let banner;
  if(day.closed){
    banner = `<div class="av-banner is-navy"><small>The store is closed${L('The store is closed')}</small><b>Plan ahead</b><span>Tomorrow’s Set Ups and the ideas below are still here.${L('Plan ahead')}</span></div>`;
  } else if(urgent){
    const f = needs.find(r => r.tone === 'bad' || r.tone === 'warn'), p = rnParts(f.text);
    banner = `<div class="av-banner is-red is-go"${go(f.go)}><small>Needs a leader now${L('Needs a leader now')}</small><b>${avEsc(rnCap(p.kicker || p.value))}</b><span>${urgent === 1 ? 'Start here.' : `Start here, then ${urgent - 1} more below.`}</span>${es(f.es)}<i class="av-banner-go">${avSvg('<path d="M9 6l6 6-6 6"/>', 22)}</i></div>`;
  } else {
    banner = `<div class="av-banner is-green"><small>Nothing needs a leader right now${L('Nothing needs a leader right now')}</small><b>Pick one below</b><span>Every one makes the shift better for a guest or a team member.${L('Pick one for the time you have')}</span></div>`;
  }
  const needsHtml = needs.length ? `<section class="av-card"><h3 class="av-h">Start at the top${L('Start at the top')}</h3><div class="rn-list">${needs.map(r => rnLineHtml(r, es, go)).join('')}</div></section>` : '';
  const ideas = AV_IDEAS.filter(it => it.side === side && it.mins === avMins);
  root.innerHTML = `<div class="av-head"><h2 class="av-title">How can I help?${L('How can I help?')}</h2></div>
    <div class="av-seg av-sides" role="tablist" aria-label="Side">${[['foh', 'Front'], ['boh', 'Kitchen']].map(([k, label]) => `<button type="button" role="tab" data-av-side="${k}" aria-selected="${k === side}" class="${k === side ? 'is-on' : ''}">${label}${k === 'boh' ? esHtml('Kitchen') : ''}</button>`).join('')}</div>
    ${banner}
    ${needsHtml}
    <section class="av-card">
      <h3 class="av-h">How much time do you have?${L('How much time do you have?')}</h3>
      <div class="av-seg av-times" role="tablist" aria-label="Time you have">${AV_TIMES.map(m => `<button type="button" role="tab" data-av-mins="${m}" aria-selected="${m === avMins}" class="${m === avMins ? 'is-on' : ''}"><b>${m}</b> min</button>`).join('')}</div>
      <ul class="av-ideas">${ideas.map(it => avIdeaHtml(it, boh)).join('')}</ul>
    </section>`;
}

document.addEventListener('click', e => {
  const root = document.getElementById('addvalueRoot');
  if(!root || !root.contains(e.target)) return;
  const side = e.target.closest('[data-av-side]');
  if(side){
    avSide = side.dataset.avSide;
    try{ localStorage.setItem(AV_SIDE_KEY, avSide); }catch(err){ /* this visit only */ }
    return avRender();
  }
  const mins = e.target.closest('[data-av-mins]');
  if(mins){ avMins = Number(mins.dataset.avMins); return avRender(); }
  const t = e.target.closest('[data-av-go], [data-rn-go]');
  if(t && typeof rnGo === 'function') rnGo(t.dataset.avGo || t.dataset.rnGo);
});
document.addEventListener('keydown', e => {
  const root = document.getElementById('addvalueRoot');
  if(!root || !root.contains(e.target) || (e.key !== 'Enter' && e.key !== ' ')) return;
  const t = e.target.closest('[data-av-go], [data-rn-go]');
  if(t && typeof rnGo === 'function'){ e.preventDefault(); rnGo(t.dataset.avGo || t.dataset.rnGo); }
});

// The minute moves on: keep the page current while it shows.
setInterval(() => {
  const v = document.getElementById('addvalueView');
  if(document.visibilityState === 'visible' && v && v.classList.contains('active')) avRender();
}, 60000);

// This file loads with the late scripts: Home's line can show now.
(() => {
  const home = document.getElementById('homeView');
  if(home && home.classList.contains('active') && typeof renderRightNow === 'function') renderRightNow();
})();
