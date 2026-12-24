// ===== ZONE RESETS: THE PAGE (Tim, Nov 23 2026) =====
// "A lot of information and nothing stands out": the page was one long
// accordion, handoffs that opened into nine zone rows that opened into their
// lists, and it opened itself on the handoff happening now. Now it's three
// steps, each one screen, in Home's language (the banner, the tiles, a small
// label over the words that matter; right-now.js, "The look"):
//   1. The day: the five handoffs, always in the day's order, so each one is
//      always in the same place. Each wears its time of day (its sky and its
//      start time) and says where it stands: done, now, next, not finished.
//      Nothing opens by itself; the one that's up is the bigger card.
//   2. A handoff (a tap): its zones as tiles, who owns each, how far along.
//   3. A zone (a tap): its list on a sheet, with big rows to tick.
// Kept from before: a zone's last tick closes it and says what's left (Tim,
// Oct 18 2026); a zone nobody owns is red and asks for someone; Home's "zone"
// lines open their handoff here (right-now.js rnGo). Changed at Tim's ask:
// the page no longer opens on the current handoff, and the handoffs no longer
// move with the clock (Oct 18 2026: the current one first).
//
// Two views of the same three steps (Tim, Nov 23 2026: "reduce as much noise
// for team members as possible"). Leaders (Team Leads and up, zrLeaderView)
// get the whole picture: the day's share done, the Lead Captain, what needs
// someone in red (no Lead Captain, zones with nobody, a handoff not
// finished), Hand off, who ticked what. Everyone else
// (Team Members, Trainers, a device nobody signed in on) gets only what they
// act on: the handoffs and where each stands, their own zone first and
// marked, the zones, the list. No red but "now", no counts of what's wrong,
// no Hand off. The last six days and their star are for everyone (Tim: the
// team should see them).
//
// The helpers it reads (who owns a zone, how complete, the current handoff)
// stay in zone-reset.js, which Home and Set Ups load first; this file comes
// with the rest.

const ZR_ICON_BACK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const ZR_ICON_GO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const ZR_ICON_CHECK = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const ZR_ICON_X = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const ZR_ICON_HIST = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 20V11M12 20V4M19 20v-6"/></svg>';
const ZR_ICON_STAR = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5-4.8-4.6 6.6-.9z"/></svg>';
const ZR_STAR = 95;                 // a day at 95% or more earns its star

let zrPageDay = typeof today !== 'undefined' ? today : '';   // a new day starts back on the list
let zrSheetReturn = null;                                     // the tile that opened the sheet: focus goes back to it
let zrFromBoard = false;                                      // a zone's sheet opened from the day's board (a tablet or a computer)
let zrEnter = true;                                           // the cards rise in when the page opens or changes step, never on a redraw
function zrArrive(){ zrEnter = true; }                        // navigation.js: the Lists tab was opened

function zrMins(t){ const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); }
// 780 → "1:00"
function zrClock(min){ const h = Math.floor(min / 60) % 24, m = min % 60; return `${h % 12 || 12}:${String(m).padStart(2, '0')}`; }
// 100 → "1 h 40 min"
function zrDur(min){ const m = Math.max(0, Math.round(min)); return m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; }
// Progress the hub's one way (Tim, Dec 14 2026, "By job"): a ring for how
// much of one thing is done, a bold bar to compare rows ("Progress: rings and
// bold bars" in theme-cfa.css).
function zrTone(tone){ return tone === 'ok' ? ' is-good' : tone ? ' is-' + tone : ''; }
function zrRing(part, tone, inner, cls){
  const pct = Math.round(Math.max(0, Math.min(1, part)) * 100);
  return `<span class="hub-ring ${cls || 'is-sm'}${zrTone(tone)}" style="--p:${pct}" aria-hidden="true"><b>${inner || ''}</b></span>`;
}
function zrMeter(part, tone, label){
  const pct = Math.round(Math.max(0, Math.min(1, part)) * 100);
  return `<span class="hub-meter is-sm${zrTone(tone)}${pct < 30 ? ' is-low' : ''}" style="--p:${pct}" aria-hidden="true"><i style="width:${pct}%"></i><b>${label}</b></span>`;
}
// Leaders see the whole picture: Team Leads and up, and a manager session
// (the same people the Safe Count shows to; fohoe-and-safecount.js scHidden).
function zrLeaderView(){
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  return typeof acUser !== 'undefined' && !!acUser && !['member', 'trainer'].includes(acUser.role);
}
// Whether the person signed in is one of a zone's owners (names from the PIN
// list and Set Ups can differ by a middle name: right-now.js rnSame).
function zrIsMine(owners){
  const me = typeof acUser !== 'undefined' && acUser && acUser.name ? acUser.name : '';
  if(!me) return false;
  const same = typeof rnSame === 'function' ? rnSame : (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  return owners.some(n => same(n, me));
}
function zrMyZones(handoffName){
  return ALL_ZONE_NAMES.filter(z => zrIsMine(zrZoneOwners(today, handoffName, z).all));
}
function zrInitials(name){
  const w = String(name || '').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase();
}

// Every handoff of the day, in the day's order, with where it stands at
// `nowMin` minutes past midnight:
//   done    every item of every zone ticked
//   now     inside its hour
//   behind  its hour is over and it isn't done (Close runs to the end of the day)
//   next    the first one still to come, when none is on now
//   later   the ones after that
// `up` marks the one card that's bigger: the one on now, else the next.
function zrDay(date, nowMin){
  const list = zoneResetDayparts.map((dp, i) => {
    const start = zrMins(dp.time), end = i === zoneResetDayparts.length - 1 ? 1440 : start + 60;
    const zones = ALL_ZONE_NAMES.map(z => getZoneCompletion(date, dp.name, z));
    const checked = zones.reduce((s, c) => s + c.checked, 0), total = zones.reduce((s, c) => s + c.total, 0);
    const done = total > 0 && checked === total;
    const state = done ? 'done' : nowMin >= start && nowMin < end ? 'now' : nowMin >= end ? 'behind' : 'later';
    return {dp, i, start, end, checked, total, done, state, zonesDone: zones.filter(c => c.total > 0 && c.checked === c.total).length, zonesTotal: zones.length};
  });
  if(!list.some(h => h.state === 'now')){
    const next = list.find(h => h.state === 'later');
    if(next) next.state = 'next';
  }
  list.forEach(h => { h.up = h.state === 'now' || h.state === 'next'; });
  return list;
}

// The small label over a handoff's name: where it stands.
function zrStateLabel(h, nowMin){
  if(h.state === 'done') return 'Done';
  if(h.state === 'now') return h.end < 1440 ? `Now · until ${zrClock(h.end)}` : 'Now';
  if(h.state === 'next') return `Next · in ${zrDur(h.start - nowMin)}`;
  if(h.state === 'behind') return 'Not finished';
  return '';
}

function zrHandoffFacts(h){
  const lead = zrHandoffLead(h.dp);
  const setUp = zrSetupExists(today, h.dp.name);
  const unowned = !h.done && setUp ? zrUnownedZones(today, h.dp.name).length : 0;
  return {lead, setUp, unowned};
}

// ----- 1. The day -----
function zrDayHtml(nowMin){
  const list = zrDay(today, nowMin);
  const leader = zrLeaderView();
  const overall = getOverallCompletion(today);
  const cards = list.map(h => {
    const {title} = zrHandoffParts(h.dp.name);
    const {lead, unowned} = zrHandoffFacts(h);
    const label = zrStateLabel(h, nowMin);
    const busy = h.up || h.state === 'behind';
    const count = h.checked || busy || h.done ? `${h.zonesDone} of ${h.zonesTotal} zones` : '';
    // The cards still to come stay quiet: a name, a time, a leader if there is one.
    // The team's card says their own zone instead, and never what's wrong.
    const mine = leader || h.done ? [] : zrMyZones(h.dp.name);
    const meta = leader ? escapeHtml([count, lead ? `Lead ${suDisplayName(lead)}` : ''].filter(Boolean).join(' · '))
      : mine.length ? `Your zone${mine.length === 1 ? '' : 's'}: <b>${escapeHtml(mine.join(', '))}</b>` : escapeHtml(count);
    const flags = leader && busy ? [!lead ? 'No Lead Captain yet' : '', unowned ? `${unowned} zone${unowned === 1 ? '' : 's'} with nobody` : ''].filter(Boolean) : [];
    const behind = leader && h.state === 'behind';
    return `<button type="button" class="zr-h su-col-${suDaypartColor(h.dp.leadFrom)} is-${h.state === 'behind' && !leader ? 'past' : h.state}${h.up ? ' is-up' : ''}" data-zr-handoff="${escapeHtml(h.dp.name)}">
        <span class="zr-h-sky">${suSkyArt(ZR_HANDOFF_SKIES[h.i] || 'midday')}<b>${zrClock(h.start)}</b></span>
        <span class="zr-h-main">
          ${label ? `<small class="zr-h-k">${h.state === 'done' ? ZR_ICON_CHECK : ''}${escapeHtml(label)}</small>` : ''}
          <b class="zr-h-name">${escapeHtml(title)}</b>
          ${meta ? `<span class="zr-h-meta${mine.length ? ' zr-h-mine' : ''}">${meta}</span>` : ''}
          ${flags.map(f => `<span class="zr-h-flag">${escapeHtml(f)}</span>`).join('')}
          ${zrPipsHtml(h, leader)}
        </span>
        ${h.checked && !h.done || busy ? zrRing(h.total ? h.checked / h.total : 0, behind ? 'bad' : '', `${h.total ? Math.round(h.checked / h.total * 100) : 0}%`, 'is-sm zr-h-ring') : ''}
        <span class="zr-h-go">${ZR_ICON_GO}</span>
      </button>`;
  }).join('');
  return `<div class="zr-top">
      <h2 class="rn-kicker">Zone resets · today</h2>
      ${leader ? `<span class="zr-pct${overall >= ZR_STAR ? ' is-high' : ''}"><b>${overall}%</b> done</span>` : ''}
    </div>
    <div class="zr-list">${cards}</div>
    <div class="zr-wide">
      ${zrBoardHtml(list, leader)}
      <div class="zr-side">${zrHistoryHtml()}${zrLeadersLinkHtml()}${leader ? zrRecentHtml() : ''}</div>
    </div>`;
}

// ----- A tablet or a computer: the whole day at a glance (Dec 8 2026) -----
// Tim's iPad (landscape) showed the five handoffs, a half-width strip and
// half a screen of nothing. From 860px the room goes to what a leader scans
// for: every zone at every handoff, who has it and how far along (the
// board), beside the last six days and which zones get left the most. A
// phone keeps the page as it was (the board and that card are hidden there).
// Which zones get left is a leader's (Tim, Nov 23 2026: no counts of what's
// wrong for the team); the board is everyone's, red only for leaders.

// One zone at one handoff, as the board and the pips read it.
function zrCell(handoffName, zone, leader, setUp){
  const {checked, total} = getZoneCompletion(today, handoffName, zone);
  const owners = zrZoneOwners(today, handoffName, zone);
  const done = total > 0 && checked === total;
  const mine = !leader && zrIsMine(owners.all);
  const none = leader && setUp && !owners.all.length && !done;
  return {checked, total, done, owners, mine, none, tone: done ? 'ok' : none ? 'bad' : checked ? 'part' : ''};
}
// Nine small marks under a handoff's name: one a zone, green done, half
// filled under way, red where a leader has nobody on it.
function zrPipsHtml(h, leader){
  const setUp = zrSetupExists(today, h.dp.name);
  return `<span class="zr-h-pips" aria-hidden="true">${ALL_ZONE_NAMES.map(z => {
    const c = zrCell(h.dp.name, z, leader, setUp);
    return `<i class="${c.tone ? 'is-' + c.tone : ''}${c.mine ? ' is-mine' : ''}"></i>`;
  }).join('')}</span>`;
}
function zrBoardHtml(list, leader){
  const setUps = list.map(h => zrSetupExists(today, h.dp.name));
  const head = list.map(h => {
    const {title} = zrHandoffParts(h.dp.name);
    return `<span class="zr-b-hd su-col-${suDaypartColor(h.dp.leadFrom)}${h.up ? ' is-up' : ''}"><b>${zrClock(h.start)}</b>${escapeHtml(title)}</span>`;
  }).join('');
  const rows = ALL_ZONE_NAMES.map(zone => {
    const cells = list.map((h, i) => {
      const c = zrCell(h.dp.name, zone, leader, setUps[i]);
      const names = c.owners.all.map(n => suDisplayName(n)).join(', ');
      const who = c.mine ? 'You' : names || (c.done ? 'Done' : c.none ? 'Nobody' : setUps[i] ? '' : '–');
      const n = c.checked && !c.done ? `<small>${c.checked}/${c.total}</small>` : '';
      return `<button type="button" class="zr-b-cell${c.tone ? ' is-' + c.tone : ''}${c.mine ? ' is-mine' : ''}${h.up ? ' is-up' : ''}" data-zr-cell="${escapeHtml(h.dp.name)}" data-zr-zone="${escapeHtml(zone)}" aria-label="${escapeHtml(`${zone}, ${zrHandoffParts(h.dp.name).title}: ${who || 'not set up yet'}, ${c.checked} of ${c.total}`)}">
          ${c.done ? ZR_ICON_CHECK : ''}<span>${escapeHtml(who)}</span>${c.checked && !c.done ? zrRing(c.checked / c.total, '', '', 'zr-b-ring') : ''}${n}
        </button>`;
    }).join('');
    return `<span class="zr-b-zone"><i class="rn-ic">${ZONE_ICONS[zone] || ''}</i>${escapeHtml(zone)}</span>${cells}`;
  }).join('');
  return `<section class="zr-board" aria-label="Every zone at every handoff">
      <div class="zr-b-top"><h3 class="rn-kicker">Who has each zone</h3><small>A tap opens its list</small></div>
      <div class="zr-b-grid"><span class="zr-b-hd zr-b-corner">Zone</span>${head}${rows}</div>
    </section>`;
}
// Which zones get left the most: each zone's items ticked out of its items,
// every handoff of the finished open days the phone still holds (14 days).
function zrRecentHtml(){
  const days = Object.keys(zoneChecklistState || {}).filter(d => d < today && new Date(d + 'T12:00:00').getDay() !== 0).sort().slice(-12);
  if(!days.length) return '';
  const rows = ALL_ZONE_NAMES.map(zone => {
    let n = 0, d = 0;
    days.forEach(day => zoneResetDayparts.forEach(h => {
      const st = ((zoneChecklistState[day] || {})[h.name] || {})[zone] || {};
      const items = getZoneItems(zone);
      n += items.filter(it => st[it]).length; d += items.length;
    }));
    return {zone, pct: d ? Math.round(100 * n / d) : 0};
  }).sort((a, b) => a.pct - b.pct || a.zone.localeCompare(b.zone));
  const best = rows[rows.length - 1];
  const least = rows.filter(r => r.pct === rows[0].pct).map(r => r.zone);
  const list = least.length > 3 ? `${least.length} zones are` : least.length > 1 ? `${least.slice(0, -1).join(', ')} and ${least[least.length - 1]} are` : `${least[0]} is`;
  const say = best.pct === rows[0].pct ? `Every zone was reset ${best.pct}% of the time.` : `${list} left the most. ${best.zone} gets done the most, ${best.pct}% of the time.`;
  return `<section class="zr-recent" aria-label="Zones, the last two weeks">
      <div class="zr-b-top"><h3 class="rn-kicker">Zones · last ${days.length} open days</h3></div>
      <p class="zr-recent-say">${escapeHtml(say)}</p>
      ${rows.map(r => `<div class="zr-recent-row"><span><i class="rn-ic">${ZONE_ICONS[r.zone] || ''}</i>${escapeHtml(r.zone)}</span>${zrMeter(r.pct / 100, r.pct >= ZR_STAR ? 'ok' : '', `${r.pct}%`)}</div>`).join('')}
    </section>`;
}

// ----- Zone reset leaders (Tim, Dec 8 2026: "Leaderboard for zone resets,
// who is the best at completing them") -----
// Who gets their zones done. A person's resets are the zones they owned at
// each handoff (zrZoneOwners: their Set Ups position, or a zone handed to
// them; the Lead Captain owns Final Check), on the open days of the week,
// today's only once its hour is over. Their score is the share of those
// zones' items that got ticked, whoever ticked them (the zone is theirs; a
// shared zone counts for each owner). A share, not a count, so working more
// shifts isn't a head start; three resets at least to be on the board
// (ZR_LB_MIN), so one perfect reset doesn't top it. Ties go to more zones
// finished, then more resets. Everything comes from what the phone already
// holds (ticks and Set Ups keep 14 days), so This week and Last week are
// both there; nothing new is saved.
// Encouraging, never a list of shame (Tim, Dec 8 2026; Nov 23 2026: no
// counts of what's wrong for the team): the team sees the top five and their
// own week, worded as what's next; leaders see everyone on the board.
const ZR_LB_MIN = 3;                // resets in the period to be on the board
const ZR_LB_TEAM = 5;               // how many the team sees
let zrLbPeriod = 'week';            // 'week' | 'last'
function zrMonday(iso){
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return toLocalISODate(d);
}
function zrAddDays(iso, n){ const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return toLocalISODate(d); }
// The period's open days: {from, to, days}. This week runs Monday to today.
function zrLbRange(period, todayIso){
  const mon = zrMonday(todayIso);
  const from = period === 'last' ? zrAddDays(mon, -7) : mon;
  const to = period === 'last' ? zrAddDays(mon, -1) : todayIso;
  const days = [];
  for(let d = from; d <= to; d = zrAddDays(d, 1)) if(new Date(d + 'T12:00:00').getDay() !== 0) days.push(d);
  return {from, to, days};
}
// [{name, resets, finished, n, d, pct}] for everyone who owned a zone, the
// board's order. `nowMin` decides which of today's handoffs are over.
function zrLeaderboard(period, nowMin){
  const {days} = zrLbRange(period, today);
  const by = new Map();
  days.forEach(day => zoneResetDayparts.forEach((h, i) => {
    const end = i === zoneResetDayparts.length - 1 ? 1440 : zrMins(h.time) + 60;
    if(day > today || (day === today && nowMin < end)) return;
    ALL_ZONE_NAMES.forEach(zone => {
      const owners = zrZoneOwners(day, h.name, zone).all;
      if(!owners.length) return;
      const {checked, total} = getZoneCompletion(day, h.name, zone);
      if(!total) return;
      owners.forEach(name => {
        const key = String(name).trim().toLowerCase();
        const row = by.get(key) || {name: String(name).trim(), resets: 0, finished: 0, n: 0, d: 0};
        row.resets++; row.n += Math.min(checked, total); row.d += total;
        if(checked >= total) row.finished++;
        by.set(key, row);
      });
    });
  }));
  return [...by.values()].map(r => ({...r, pct: r.d ? Math.round(100 * r.n / r.d) : 0}))
    .sort((a, b) => (b.n / b.d) - (a.n / a.d) || b.finished - a.finished || b.resets - a.resets || a.name.localeCompare(b.name));
}
function zrLbMe(rows){
  const me = typeof acUser !== 'undefined' && acUser && acUser.name ? acUser.name : '';
  if(!me) return null;
  const same = typeof rnSame === 'function' ? rnSame : (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  return rows.find(r => same(r.name, me)) || null;
}
function zrLbRowHtml(r, rank, mine){
  return `<li class="zr-lb-row${rank === 1 ? ' is-first' : ''}${mine ? ' is-me' : ''}">
      <span class="zr-lb-rank">${rank}</span>
      <i class="rn-ic rn-av zr-lb-av">${escapeHtml(zrInitials(r.name))}</i>
      <span class="zr-lb-name"><b>${escapeHtml(mine ? 'You' : suDisplayName(r.name))}</b><small>${r.finished} of ${r.resets} finished</small></span>
      ${zrMeter(r.pct / 100, r.pct >= ZR_STAR ? 'ok' : '', `${r.pct}%`)}
    </li>`;
}
// The team's own line, always worded as what's next.
function zrLbMeLine(me, onBoard, rank){
  if(!me) return '';
  if(!me.n) return 'Tick your zone\u2019s list at the next handoff to get on the board.';
  if(me.resets < ZR_LB_MIN){
    const left = ZR_LB_MIN - me.resets;
    return `${left} more zone reset${left === 1 ? '' : 's'} puts you on the board.`;
  }
  if(rank && rank <= ZR_LB_TEAM) return rank === 1 ? 'You’re leading the way. Keep it going!' : 'You’re in the top five. Nice work!';
  const fifth = onBoard[ZR_LB_TEAM - 1];
  const gap = fifth ? Math.max(1, fifth.pct - me.pct) : 0;
  return gap ? `${gap}% more of your zones puts you in the top five.` : 'Every item you tick counts.';
}
// The leaders live in Scoreboards › Zones with every other board (Tim, Dec 8
// 2026: "Scoreboards should all be moved and housed only in a scoreboards
// category"); the day keeps one line to them, the same for everyone.
function zrLeadersLinkHtml(){
  return `<button type="button" class="zr-lb-link" data-zr-board><span><b>Zone reset leaders</b><small>Who finishes their zones · in Scoreboards</small></span><span class="zr-h-go">${ZR_ICON_GO}</span></button>`;
}
// Scoreboards › Zones (scoreboard-week.js tabs): the leaders, then for the
// full site the quarter's weakest zones.
function sbRenderZones(){
  const root = document.getElementById('sbZonesRoot');
  if(!root) return;
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const full = !(typeof launchIsOn === 'function' && launchIsOn()) && typeof sbwZonesHtml === 'function';
  root.innerHTML = zrLeadersHtml(nowMin) + (full ? sbwZonesHtml() : '');
}
document.addEventListener('click', e => {
  const lb = e.target.closest('#sbZonesRoot [data-zr-lb]');
  if(lb){ zrLbPeriod = lb.dataset.zrLb === 'last' ? 'last' : 'week'; sbRenderZones(); return; }
  if(e.target.closest('#zoneButtonRow [data-zr-board]') && typeof sbOpenBoard === 'function') sbOpenBoard('zones');
});
function zrLeadersHtml(nowMin){
  const leader = zrLeaderView();
  const rows = zrLeaderboard(zrLbPeriod, nowMin);
  const onBoard = rows.filter(r => r.resets >= ZR_LB_MIN && r.n > 0);   // a 0% is nobody's place on a board
  const me = zrLbMe(rows);
  const rank = me ? onBoard.indexOf(me) + 1 : 0;
  const shown = leader ? onBoard : onBoard.slice(0, ZR_LB_TEAM);
  const tabs = [['week', 'This week'], ['last', 'Last week']].map(([k, label]) =>
    `<button type="button" class="zr-lb-tab${zrLbPeriod === k ? ' is-on' : ''}" data-zr-lb="${k}" aria-pressed="${zrLbPeriod === k}">${label}</button>`).join('');
  const top = onBoard[0];
  const head = top ? `<p class="zr-lb-say"><b>${escapeHtml(me && me === top ? 'You' : suDisplayName(top.name))}</b> ${me && me === top ? 'are' : 'is'} leading the way: ${top.pct}% of ${me && me === top ? 'your' : 'their'} zones done.</p>`
    : `<p class="zr-lb-say">${zrLbPeriod === 'week' ? 'Nobody\u2019s on the board yet this week. Reset your zone to be the first.' : 'Nobody made the board last week.'}</p>`;
  const mine = !leader && me && me.resets >= ZR_LB_MIN && rank > ZR_LB_TEAM ? `<ol class="zr-lb-list zr-lb-mine" start="${rank}">${zrLbRowHtml(me, rank, true)}</ol>` : '';
  const meLine = leader ? '' : zrLbMeLine(me, onBoard, rank);
  const few = leader ? rows.filter(r => r.resets < ZR_LB_MIN && r.n > 0) : [];
  const none = leader ? rows.filter(r => !r.n) : [];
  return `<section class="zr-lb" aria-label="Zone reset leaders">
      <div class="zr-b-top"><h3 class="rn-kicker">Zone reset leaders</h3><span class="zr-lb-tabs">${tabs}</span></div>
      ${head}
      ${shown.length ? `<ol class="zr-lb-list">${shown.map((r, i) => zrLbRowHtml(r, i + 1, me === r)).join('')}</ol>` : ''}
      ${mine}
      ${meLine ? `<p class="zr-lb-me">${escapeHtml(meLine)}</p>` : ''}
      ${few.length ? `<p class="zr-lb-few">Under ${ZR_LB_MIN} resets so far: ${escapeHtml(few.map(r => `${suDisplayName(r.name)} ${r.pct}%`).join(', '))}</p>` : ''}
      ${none.length ? `<details class="zr-lb-few"><summary>Still to start on their zones: ${none.length}</summary>${escapeHtml(none.map(r => suDisplayName(r.name)).join(', '))}</details>` : ''}
      <p class="zr-lb-how">The share of your zones' items done at each handoff you owned. ${ZR_LB_MIN} resets to be on the board.</p>
    </section>`;
}

// The last six open days (Sundays are closed), today last: the day's share
// done, a star at 95% or more.
function zrHistoryDays(){
  const days = [], cursor = new Date(), todayIso = toLocalISODate(cursor);
  while(days.length < 6){
    if(cursor.getDay() !== 0){
      const iso = toLocalISODate(cursor);
      days.push({label: iso === todayIso ? 'Today' : cursor.toLocaleDateString('en-US', {weekday: 'short'}), pct: zoneChecklistHistory[iso] ? zoneChecklistHistory[iso].overall : null, isToday: iso === todayIso});
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return days.reverse();
}
function zrHistoryHtml(){
  return `<section class="rn-pea zr-hist" aria-label="Zone resets, the last 6 days">
      <div class="rn-pea-head"><span>${ZR_ICON_HIST}Last 6 days</span><small>${ZR_STAR}% or more earns a star</small></div>
      <div class="zr-hist-grid">${zrHistoryDays().map(d => `<div class="zr-hist-cell${d.pct !== null && d.pct >= ZR_STAR ? ' is-star' : ''}${d.isToday ? ' is-today' : ''}"${d.isToday ? ' aria-current="date"' : ''}>
          <span>${d.pct !== null && d.pct >= ZR_STAR ? ZR_ICON_STAR : ''}${escapeHtml(d.label)}</span><b>${d.pct !== null ? d.pct + '%' : '–'}</b></div>`).join('')}</div>
    </section>`;
}

// ----- 2. A handoff: its zones -----
function zrHandoffHtml(h, nowMin){
  const {title} = zrHandoffParts(h.dp.name);
  const time = h.end < 1440 ? `${zrClock(h.start)} to ${zrClock(h.end)} ${h.end < 720 ? 'AM' : 'PM'}` : '';
  const {lead, setUp} = zrHandoffFacts(h);
  const leader = zrLeaderView();
  const label = [zrStateLabel(h, nowMin), time].filter(Boolean).join(' · ');
  const tone = h.done ? 'ok' : leader && h.state === 'behind' ? 'bad' : '';
  const zones = ALL_ZONE_NAMES.map(zone => {
    const owners = zrZoneOwners(today, h.dp.name, zone);
    return {zone, owners, mine: !leader && zrIsMine(owners.all)};
  });
  // The team's own zones come first, marked; nobody's zone is a leader's to see.
  const tiles = zones.filter(z => z.mine).concat(zones.filter(z => !z.mine)).map(({zone, owners, mine}) => {
    const {checked, total} = getZoneCompletion(today, h.dp.name, zone);
    const done = total > 0 && checked === total;
    const none = leader && setUp && !owners.all.length && !done;
    const others = mine ? owners.all.filter(n => !zrIsMine([n])) : owners.all;
    const who = mine ? `Your zone${others.length ? ` · with ${others.map(suDisplayName).join(', ')}` : ''}`
      : owners.all.length ? owners.all.map(suDisplayName).join(', ') : none ? 'Nobody yet · tap to pick' : !leader || setUp || done ? '' : `No ${owners.dp ? suShortDaypart(owners.dp.name) : ''} set up yet`;
    return `<button type="button" class="rn-tile zr-zone${done ? ' is-ok' : none ? ' is-bad' : ''}${mine ? ' is-mine' : ''}" data-zone="${escapeHtml(zone)}">
        <span class="zr-zone-top"><i class="rn-ic${done ? ' is-ok' : ''}">${done ? ZR_ICON_CHECK : ZONE_ICONS[zone] || ''}</i>${zrRing(total ? checked / total : 0, done ? 'ok' : none ? 'bad' : '', `${checked}<small>/${total}</small>`, 'is-sm zr-zone-ring')}</span>
        <span class="rn-tile-l">${escapeHtml(zone)}</span>
        ${who ? `<small class="rn-tile-d">${escapeHtml(who)}</small>` : ''}
      </button>`;
  }).join('');
  return `<button type="button" class="zr-back" data-zr-back>${ZR_ICON_BACK}All handoffs</button>
    <div class="rn-hero zr-hero su-col-${suDaypartColor(h.dp.leadFrom)}${tone ? ' is-' + tone : ''}">
      <span class="zr-hero-sky">${suSkyArt(ZR_HANDOFF_SKIES[h.i] || 'midday')}</span>
      <span class="rn-hero-b">
        ${label ? `<small>${escapeHtml(label)}</small>` : ''}
        <span class="rn-hero-big">${escapeHtml(title)}</span>
        <span class="rn-hero-sub">${escapeHtml([`${h.zonesDone} of ${h.zonesTotal} zones reset`, !leader ? '' : lead ? `Lead ${suDisplayName(lead)}` : h.done ? '' : 'No Lead Captain yet'].filter(Boolean).join(' · '))}</span>
      </span>
      ${zrRing(h.total ? h.checked / h.total : 0, '', '', 'is-on-navy rn-hero-ring')}
    </div>
    <div class="rn-tiles zr-zones">${tiles}</div>`;
}

// ----- 3. A zone: its list, on a sheet -----
function zrSheetHtml(handoffName, zone){
  const {title} = zrHandoffParts(handoffName);
  const items = getZoneItems(zone);
  const state = ((zoneChecklistState[today] || {})[handoffName] || {})[zone] || {};
  const {checked, total} = getZoneCompletion(today, handoffName, zone);
  const owners = zrZoneOwners(today, handoffName, zone);
  const leader = zrLeaderView();
  const none = leader && zrSetupExists(today, handoffName) && !owners.all.length;
  const who = none ? '<span class="zr-owner-none">Nobody owns this reset</span>'
    : owners.all.length ? owners.all.map(n => `<span class="zr-owner${owners.added.includes(n) ? ' is-added' : ''}"><i>${escapeHtml(zrInitials(n))}</i>${escapeHtml(suDisplayName(n))}</span>`).join('')
    : leader ? `<span class="zr-owner-wait">No ${owners.dp ? escapeHtml(suShortDaypart(owners.dp.name)) : ''} set up yet</span>` : '';
  // Handing a zone to someone, and who ticked what, are a leader's (the team just ticks).
  const hand = leader ? `<button type="button" class="zr-owner-hand" data-zr-hand>${owners.all.length ? 'Hand off' : 'Pick someone'}</button>` : '';
  return `<div class="su-pick-head">
      <div class="su-pick-titles"><span class="su-pick-kicker">${escapeHtml(title)} · reset</span><h2 id="zrSheetTitle">${escapeHtml(zone)}</h2></div>
      <button type="button" class="su-sheet-close" data-zr-sheet-close aria-label="Close">${ZR_ICON_X}</button>
    </div>
    <div class="zr-sheet-prog">${zrRing(total ? checked / total : 0, total && checked === total ? 'ok' : '')}<b>${checked} of ${total}</b></div>
    ${who || hand ? `<div class="zr-owners${none ? ' is-none' : ''}">${who}${hand}</div>` : ''}
    <div class="zr-items">${items.map((item, i) => {
      const entry = state[item];
      return `<button type="button" class="zr-item${entry ? ' is-on' : ''}" data-zone-item="${i}" role="checkbox" aria-checked="${!!entry}">
          <i class="zr-box">${ZR_ICON_CHECK}</i><span class="zr-item-t">${escapeHtml(item)}</span>${entry && leader ? `<small>${escapeHtml(entry.initials)} · ${escapeHtml(formatShortTime(entry.ts))}</small>` : ''}
        </button>`;
    }).join('')}</div>
    <div class="su-pick-foot"><button type="button" class="zr-done" data-zr-sheet-close>Done</button></div>`;
}

// ----- Drawing -----
function renderZoneResetCard(){
  const root = document.getElementById('zoneButtonRow');
  if(!root) return;
  if(zrPageDay !== today){ zrPageDay = today; currentZoneDaypart = ''; currentChecklistZone = ''; }
  const now = new Date(), nowMin = now.getHours() * 60 + now.getMinutes();
  const h = currentZoneDaypart ? zrDay(today, nowMin).find(x => x.dp.name === currentZoneDaypart) : null;
  if(!h){ currentZoneDaypart = ''; currentChecklistZone = ''; }
  if(h && !ALL_ZONE_NAMES.includes(currentChecklistZone)) currentChecklistZone = '';
  if(zrFromBoard && !currentChecklistZone){ zrFromBoard = false; currentZoneDaypart = ''; }   // the board's sheet closed (its last tick): back to the day
  const board = !!(h && zrFromBoard);
  root.className = `zr-page${h && !board ? ' is-handoff' : ''}${zrLeaderView() ? '' : ' is-team'}${zrEnter ? ' zr-enter' : ''}`;
  zrEnter = false;
  root.innerHTML = h && !board ? zrHandoffHtml(h, nowMin) : zrDayHtml(nowMin);
  const sheet = document.getElementById('zrZoneSheet');
  if(!sheet) return;
  const open = !!(h && currentChecklistZone);
  if(open) document.getElementById('zrSheetBody').innerHTML = zrSheetHtml(h.dp.name, currentChecklistZone);
  sheet.classList.toggle('active', open);
}
function renderZoneResetView(){ renderZoneResetCard(); }

// A team member's own zone opens from Home straight onto its list (Tim, Dec
// 1 2026: one tap from Home instead of three, with nothing added to Home).
// The sheet sits over Home; closing it, or the zone's last tick, goes back
// to Home as it was, and the Zone Resets page keeps the step it was on.
let zrFromHome = null;   // {daypart, go}: what the page showed, and the Home line to focus again
function zrOpenFromHome(handoffName, zone, go){
  if(!ALL_ZONE_NAMES.includes(zone)) return false;
  const was = currentZoneDaypart;
  currentZoneDaypart = handoffName;
  currentChecklistZone = zone;
  zrSheetReturn = null;
  renderZoneResetCard();
  const sheet = document.getElementById('zrZoneSheet');
  if(!sheet || !sheet.classList.contains('active')){   // not one of today's handoffs
    currentZoneDaypart = was; currentChecklistZone = ''; renderZoneResetCard();
    return false;
  }
  zrFromHome = {daypart: was, go};
  const x = document.querySelector('#zrZoneSheet [data-zr-sheet-close]');
  if(x) x.focus();
  return true;
}
function zrBackToHome(){
  const from = zrFromHome;
  zrFromHome = null;
  currentZoneDaypart = from.daypart;
  currentChecklistZone = '';
  renderZoneResetCard();
  if(typeof renderRightNow === 'function') renderRightNow();
  const line = [...document.querySelectorAll('#rightNow [data-rn-go]')].find(el => el.dataset.rnGo === from.go);
  if(line) line.focus();
}

function zrCloseSheet(){
  if(zrFromHome){ zrBackToHome(); return; }
  currentChecklistZone = '';
  if(zrFromBoard){ zrFromBoard = false; currentZoneDaypart = ''; }
  renderZoneResetCard();
  const back = zrSheetReturn && [...document.querySelectorAll('#zoneButtonRow [data-zone]')].find(t => t.dataset.zone === zrSheetReturn);
  zrSheetReturn = null;
  if(back) back.focus();
}

document.getElementById('zoneButtonRow').addEventListener('click', e => {
  const lb = e.target.closest('[data-zr-lb]');
  if(lb){ zrLbPeriod = lb.dataset.zrLb === 'last' ? 'last' : 'week'; renderZoneResetCard(); return; }
  const handoff = e.target.closest('[data-zr-handoff]');
  if(handoff || e.target.closest('[data-zr-back]')){
    currentZoneDaypart = handoff ? handoff.dataset.zrHandoff : '';
    currentChecklistZone = '';
    zrEnter = true;
    renderZoneResetCard();
    const card = document.getElementById('zoneResetCard');
    if(card) card.scrollIntoView({block: 'start'});
    return;
  }
  const cell = e.target.closest('[data-zr-cell]');
  if(cell){   // the board: straight to that zone's list, and back to the day when it closes
    currentZoneDaypart = cell.dataset.zrCell;
    currentChecklistZone = cell.dataset.zrZone;
    zrFromBoard = true;
    zrSheetReturn = null;
    renderZoneResetCard();
    const x = document.querySelector('#zrZoneSheet [data-zr-sheet-close]');
    if(x) x.focus();
    return;
  }
  const tile = e.target.closest('[data-zone]');
  if(!tile || !currentZoneDaypart) return;
  currentChecklistZone = tile.dataset.zone;
  zrSheetReturn = currentChecklistZone;
  renderZoneResetCard();
  const x = document.querySelector('#zrZoneSheet [data-zr-sheet-close]');
  if(x) x.focus();
});

document.getElementById('zrZoneSheet').addEventListener('click', async e => {
  if(e.target === e.currentTarget || e.target.closest('[data-zr-sheet-close]')){ zrCloseSheet(); return; }
  const zoneName = currentChecklistZone, daypart = currentZoneDaypart;
  if(!zoneName || !daypart) return;
  if(e.target.closest('[data-zr-hand]')){ if(zrLeaderView()) zrOpenOwnerModal(today, daypart, zoneName, renderZoneResetCard); return; }
  const row = e.target.closest('[data-zone-item]');
  if(!row) return;
  const itemText = getZoneItems(zoneName)[parseInt(row.dataset.zoneItem, 10)];
  if(itemText === undefined) return;
  if(!zoneChecklistState[today]) zoneChecklistState[today] = {};
  if(!zoneChecklistState[today][daypart]) zoneChecklistState[today][daypart] = {};
  if(!zoneChecklistState[today][daypart][zoneName]) zoneChecklistState[today][daypart][zoneName] = {};
  const bucket = zoneChecklistState[today][daypart][zoneName];
  if(bucket[itemText]){
    delete bucket[itemText];
  } else {
    const initials = getInitials();
    if(!initials){
      showToast('Sign in first (top right)');
      beginEditInitials();
      return;
    }
    bucket[itemText] = {initials, ts: Date.now()};
    zrNoteZoneDone(daypart, zoneName);
  }
  recomputeChecklistHistory(today);
  if(zrFromHome && !currentChecklistZone) zrBackToHome();   // the last tick: back to Home, where the line now reads done
  else renderZoneResetCard();
  await saveState();
});
document.addEventListener('keydown', e => {
  const sheet = document.getElementById('zrZoneSheet');
  if(e.key === 'Escape' && sheet && sheet.classList.contains('active') && !document.getElementById('zrOwnerModal').classList.contains('active')) zrCloseSheet();
});

// The minute moves on ("Next · in 40 min", "Now"): keep the page current
// while it's the one showing. The sheet keeps its place.
setInterval(() => {
  const view = document.getElementById('zoneresetView');
  if(document.visibilityState === 'visible' && view && view.classList.contains('active')) renderZoneResetCard();
}, 60000);

// The last tick of a zone closes it and says what's left of the handoff
// (Tim, Oct 18 2026), so nobody scrolls past a finished list.
function zrNoteZoneDone(daypart, zoneName){
  const {checked, total} = getZoneCompletion(today, daypart, zoneName);
  if(!total || checked < total) return;
  currentChecklistZone = '';
  zrSheetReturn = null;
  const left = ALL_ZONE_NAMES.filter(z => { const c = getZoneCompletion(today, daypart, z); return c.total && c.checked < c.total; });
  const {title} = zrHandoffParts(daypart);
  // The handoff's last zone thanks the team for what guests walk into (Tim,
  // Dec 8 2026: encouraging lines where someone just finished something).
  showToast(left.length ? `${zoneName} reset ✓ · ${left.length} zone${left.length === 1 ? '' : 's'} left` : `${title}: every zone reset ✓ Guests walk into that. Thank you.`);
}

// ----- The owner sheet: hand a zone's reset to someone -----
// Lists everyone on the FOH roster during the handoff's daypart, with the
// spot they're working; a tap hands them the zone (on top of whoever holds
// its positions). "Back to the positions only" drops the hand-offs.
let zrOwnerCtx = null;   // {date, handoff, zone, onChange}

function zrOpenOwnerModal(date, handoffName, zone, onChange){
  zrOwnerCtx = {date, handoff: handoffName, zone, onChange};
  zrRenderOwnerModal();
  document.getElementById('zrOwnerModal').classList.add('active');
}

function zrCloseOwnerModal(){
  zrOwnerCtx = null;
  document.getElementById('zrOwnerModal').classList.remove('active');
}

function zrRenderOwnerModal(){
  if(!zrOwnerCtx) return;
  const {date, handoff, zone} = zrOwnerCtx;
  const o = zrZoneOwners(date, handoff, zone);
  const {title} = zrHandoffParts(handoff);
  document.getElementById('zrOwnerKicker').textContent = `${title} · reset`;
  document.getElementById('zrOwnerZone').textContent = zone;
  const dpIndex = o.dp ? fohDayparts.findIndex(d => d.name === o.dp.name) : -1;
  const prefix = o.dp ? 'foh||' + date + '||' + o.dp.name + '||' : '';
  const spotOf = name => {
    if(!o.dp) return '';
    const lo = name.trim().toLowerCase();
    if(suSplitNames(posAssignments[prefix + SU_LEAD_CAPTAIN]).some(n => n.toLowerCase() === lo)) return 'Lead Captain';
    const slot = (fohPositions[o.dp.name] || []).find(sl => suSplitNames(posAssignments[prefix + sl]).some(n => n.toLowerCase() === lo));
    return slot || 'not placed';
  };
  let people = [];
  if(dpIndex !== -1){
    const {startMin, endMin} = daypartTimeWindow(fohDayparts, dpIndex);
    people = (fohRoster[date] || []).filter(p => rosterOverlaps(p, startMin, endMin)).map(p => p.name);
  }
  const have = new Set(o.all.map(n => n.toLowerCase()));
  people = people.filter(n => !have.has(n.trim().toLowerCase())).sort((a, b) => a.localeCompare(b));
  const note = document.getElementById('zrOwnerNote');
  note.textContent = o.all.length
    ? `Owned by ${o.all.map(suDisplayName).join(', ')}. Pick someone to add; the position keeps it too.`
    : `The position that owns this reset is open${o.dp ? ` in the ${suShortDaypart(o.dp.name)} set up` : ''}. Pick someone on the clock.`;
  note.classList.toggle('is-none', !o.all.length);
  document.getElementById('zrOwnerOptions').innerHTML = people.length
    ? people.map(n => `<button type="button" class="pos-option" data-zr-pick="${escapeHtml(n)}"><span class="pos-option-who"><span class="pos-option-name">${escapeHtml(n)}</span></span><span class="pos-option-tag">${escapeHtml(spotOf(n))}</span></button>`).join('')
    : `<div class="pos-option-empty">${o.dp ? 'Nobody else on the roster is here for this handoff' : 'No roster for this day yet'}</div>`;
  document.getElementById('zrOwnerFoot').innerHTML = o.added.length ? `<button type="button" class="su-btn-line" data-zr-unhand="1">Back to the positions only</button>` : '';
}

document.getElementById('zrOwnerModal').addEventListener('click', async (e)=>{
  if(!zrOwnerCtx) return;
  if(e.target === e.currentTarget || e.target.closest('#zrOwnerClose')){ zrCloseOwnerModal(); return; }
  const pick = e.target.closest('[data-zr-pick]');
  const unhand = e.target.closest('[data-zr-unhand]');
  if(!pick && !unhand) return;
  const {date, handoff, zone, onChange} = zrOwnerCtx;
  if(pick){
    zrHandZone(date, handoff, zone, pick.dataset.zrPick);
    showToast(`${suDisplayName(pick.dataset.zrPick)} has ${zone}`);
  } else {
    zrUnhandZone(date, handoff, zone);
  }
  zrCloseOwnerModal();
  if(onChange) onChange();
  await saveState();
});
