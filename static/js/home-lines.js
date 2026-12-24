// Home's lines that the phone can't work out by itself (Tim, Dec 6 2026: "I'd
// like to be really intentional with the home page"; the list he ticked,
// home_lines.py has the server's side). One read, /api/home/lines, at most
// every HL_EVERY while Home is up, for whoever is signed in; right-now.js
// asks each builder below for its rows and simply has none until the answer
// is in, or offline. Loaded with the late scripts: Home is drawn first.
//
//   everyone by name   what's being celebrated about them today, and their
//                      shout-outs of the last three days
//   a new hire         today's position, a tap to its Training Guide, and
//                      this week's position on their plan
//   a Trainer          who they're training today, the PEA for each (never
//                      "owed": Tim found that "judicial and negative"), and
//                      their own PEAs given this month
//   a Team Lead        their huddle: when the pre-huddle opens, then to close it
//   a director         the day's huddles set and closed, the Scoreboard
//   the Admin Team     forms waiting in the inbox (their banner), celebrations coming up
//
// View as (Tim only) shows none of them: the server would answer for him.
// Tests: tests/test_home_lines.py.
const HL_EVERY = 10 * 60 * 1000;
let hlState = {who: '', at: 0, plan: false, data: null};
let hlPlanWanted = false, hlScoreAsked = 0;

function hlRedraw(){
  const home = document.getElementById('homeView');
  if(home && home.classList.contains('active') && typeof renderRightNow === 'function') renderRightNow();
}
function hlWho(){
  if(typeof rnViewer !== 'function') return '';
  const v = rnViewer();
  // View as: that person's own lines (view-as.js vaQuery), kept apart from his.
  return v.role === 'none' ? '' : v.role + '|' + v.name + (typeof vaActive === 'function' && vaActive() ? '|as' : '');
}
// What the server said for the person on this phone now, or null.
function hlGet(){
  const who = hlWho();
  if(!who){ if(hlState.who) hlState = {who: '', at: 0, plan: false, data: null}; return null; }
  const stale = hlState.who !== who || Date.now() - hlState.at >= HL_EVERY || (hlPlanWanted && !hlState.plan);
  if(stale && typeof fetch === 'function'){
    const plan = hlPlanWanted;
    hlState = {who, at: Date.now(), plan, data: hlState.who === who ? hlState.data : null};
    const base = typeof API_BASE === 'string' ? API_BASE : '';
    const url = `${base}/api/home/lines${plan ? '?plan=1' : ''}`;
    fetch(who.endsWith('|as') && typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'})
      .then(r => (r.ok ? r.json() : null)).catch(() => null).then(d => {
        if(hlState.who !== who || !d) return;
        hlState.data = d;
        hlRedraw();
        if(typeof nyRedraw === 'function') nyRedraw();      // a trial or a growth goal waiting on them
      });
  }
  return hlState.who === who ? hlState.data : null;
}
// A new hire's Home asks for their plan week too (right-now.js rnNewHireCard).
function hlWantPlan(){ hlPlanWanted = true; }

const hlFirst = n => String(typeof suDisplayName === 'function' ? suDisplayName(n) : n || '').trim().split(/\s+/)[0] || '';
const hlEs = (boh, key, ...args) => (boh && typeof esText === 'function' ? esText(key, ...args) : '');
function hlClock(ms){ const d = new Date(ms); return rnClock(d.getHours() * 60 + d.getMinutes()); }

// ----- celebrations -----
// Theirs first (a birthday, a work anniversary, a shout-out: `mine`), then
// for those who plan them, how many are coming this week.
function hlCelebrateRows(v, card){
  const d = hlGet(), rows = [];
  if(!d) return rows;
  const boh = card.side === 'boh';
  const c = d.celebrate;
  if(c){
    const first = rnFirst(v.name);
    (c.mine || []).forEach(m => {
      if(m.kind === 'birthday') rows.push(rnWith(rnRow('', `Happy birthday, ${first}!`, hlEs(boh, 'Happy birthday, NAME', first), 'celebrate', 'ok'), {icon: 'gift', mine: true}));
      else if(m.kind === 'anniversary') rows.push(rnWith(rnRow('', `Happy work anniversary: ${m.years} year${m.years === 1 ? '' : 's'} with us today`, hlEs(boh, 'Happy work anniversary, N years', m.years), 'celebrate', 'ok'), {icon: 'gift', mine: true}));
    });
    (c.shouts || []).forEach(s => {
      const text = String(s.text || '').trim(), short = text.length > 90 ? text.slice(0, 88).trim() + '…' : text;
      rows.push(rnWith(rnRow('', `Shout-out from ${hlFirst(s.by) || 'a leader'}: ${s.value}${short ? ` · “${short}”` : ''}`, hlEs(boh, 'Shout-out from NAME', hlFirst(s.by)), 'celebrate', 'ok'), {icon: 'heart', mine: true}));
    });
  }
  const p = d.planner;
  if(p && p.count){
    const kind = k => (k === 'birthday' ? 'birthday' : 'anniversary');
    const when = iso => (iso === today ? 'today' : new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short'}));
    const names = (p.next || []).map(x => `${hlFirst(x.name)}’s ${kind(x.kind)} ${when(x.date)}`).join(', ');
    const row = rnRow(String(p.count), `celebration${p.count === 1 ? '' : 's'} this week: ${names}${p.count > (p.next || []).length ? '…' : ''}`, '', 'celebrate', '');
    // A director's sits under More about today unless one is today.
    if(card.fold && !(p.next || []).some(x => x.date === today)) row.more = true;
    rows.push(row);
  }
  return rows;
}

// ----- a new hire -----
function hlNewHireRows(v, boh, date){
  const rows = [];
  const mine = date === today && typeof pgToday === 'function' ? pgToday() : [];
  if(mine.length){
    const g = mine[0];
    rows.push(rnWith(rnRow('', `Today’s position: ${g.name} · open its Training Guide`, hlEs(boh, 'Today’s position, open its Training Guide'), `guide:${g.key}`), {icon: 'book'}));
  }
  const d = hlGet(), plan = d && d.plan;
  if(plan && plan.position){
    const key = typeof PG_OF_POSITION !== 'undefined' && PG_OF_POSITION[plan.position] ? PG_OF_POSITION[plan.position] : '';
    rows.push(rnWith(rnRow('', `Week ${plan.week}: ${plan.position} · your training plan this week`, hlEs(boh, 'Your training plan this week, week N', plan.week), `plan:${key}`), {icon: 'flag'}));
  }
  return rows;
}

// ----- a Trainer -----
function hlTrainerRows(v, card, day){
  const d = hlGet(), rows = [];
  if(!d) return rows;
  const boh = card.side === 'boh';
  const given = d.given || null;
  if(!day.closed) (d.trainees || []).forEach(t => {
    const on = rnOnRoster(t.name, today);
    if(!on.length) return;
    const name = on[0].entry.name, who = hlFirst(name);
    const spots = rnSpotsFor([name], today);
    const spot = spots.find(s => daypartTimeWindow(suDaypartsFor(s.side), s.dpIndex).endMin > day.now) || spots[0];
    const at = spot ? ` on ${spot.slot}` : '';
    rows.push(rnWith(rnRow('', `Training today: ${who}${at}${t.day ? ` · Day ${t.day}` : ''}`, hlEs(boh, 'Training today'), `training:${spot ? spot.side + '|' + spot.dp.name : on[0].side + '|'}`), {who: name}));
    if(!given) return;
    const done = (given.today || []).some(n => rnSame(n, name));
    rows.push(rnWith(rnRow('', done ? `Today’s PEA: ${who} · given, thank you` : `Today’s PEA: ${who}${at}`, hlEs(boh, done ? 'Today’s PEA, given' : 'Today’s PEA'), 'givepea', done ? 'ok' : ''), {icon: done ? 'check' : 'chart'}));
  });
  // Their PEA completion (Tim, Dec 7 2026: "a blurb about their PEA
  // completion rate"): of the finished shifts they trained a new hire, how
  // many had that new hire's PEA. Never red, never "missed" (his Dec 6 call:
  // not judicial); green when every one is in.
  const rate = d.rate || null;
  if(rate && rate.shifts > 0){
    const pct = Math.round(100 * rate.done / rate.shifts), all = rate.done >= rate.shifts;
    rows.push(rnRow(pct + '%', `Your PEA completion · ${rate.done} of ${rate.shifts} training shifts${all ? ', every one' : ''} · last ${rate.days} days`,
      hlEs(boh, 'Your PEA completion'), 'givepea', all ? 'ok' : ''));
  }
  if(given && given.days){
    const per = given.given / given.days;
    rows.push(rnRow(String(given.given), `PEAs you’ve given this month · ${per >= 10 ? Math.round(per) : per.toFixed(1)} a day`, hlEs(boh, 'PEAs you have given this month'), 'givepea', ''));
  }
  return rows;
}

// ----- a Team Lead's huddle -----
// The dayparts on their side that their shift touches: the one to close (its
// pre-huddle is written and it has started), and the next one to write.
// Their huddles: the dayparts on their side that their shift touches.
function hlMyHuddles(on){
  const d = hlGet();
  if(!d || !Array.isArray(d.huddles)) return null;
  const floor = on.filter(o => RN_FLOOR.includes(o.side));
  if(!floor.length) return null;
  const sides = [...new Set(floor.map(o => o.side))], both = sides.length > 1;
  const base = new Date(today + 'T00:00:00').getTime();
  const spans = floor.flatMap(o => (o.entry.blocks && o.entry.blocks.length ? o.entry.blocks : [o.entry]).map(b => [parseShiftTimeToMinutes(b.start), parseShiftTimeToMinutes(b.end)]))
    .filter(([s, e]) => s !== null && e !== null).map(([s, e]) => [base + s * 60000, base + (e <= s ? e + 1440 : e) * 60000]);
  return {mine: d.huddles.filter(h => sides.includes(h.side) && spans.some(([s, e]) => h.start < e && h.end > s)),
          label: h => h.name + (both ? ` (${h.side === 'boh' ? 'Kitchen' : 'Front'})` : '')};
}
function hlHuddleRows(on, day){
  const my = hlMyHuddles(on);
  if(!my) return [];
  const {mine, label} = my, now = Date.now();
  const rows = [];
  const close = mine.filter(h => h.pre && !h.post && h.start <= now).pop();
  if(close) rows.push(rnWith(rnRow('', `Close your huddle: ${label(close)} · ${now >= close.end ? 'the daypart is over' : 'ends at ' + hlClock(close.end)}`, hlEs(close.side === 'boh', 'Close your huddle'), 'huddle', ''), {icon: 'huddle'}));
  const next = mine.find(h => !h.pre && h.end > now);
  if(next) rows.push(rnWith(rnRow('', `Pre-huddle: ${label(next)} · ${now < next.preOpens ? 'opens at ' + hlClock(next.preOpens) : 'open now'}`, hlEs(next.side === 'boh', 'Pre-huddle'), 'huddle', ''), {icon: 'huddle'}));
  return rows;
}

// ----- a director -----
// The day's huddles (both sides, of the dayparts that have started) and the
// Scoreboard: the lead measures on track this week and the year's sales
// against the goal (scoreboard-week.js holds both).
function hlDirectorRows(day){
  const rows = [], d = hlGet();
  if(d && Array.isArray(d.huddles) && !day.closed){
    const started = d.huddles.filter(h => h.start <= Date.now());
    if(started.length){
      const set = started.filter(h => h.pre).length, closed = started.filter(h => h.post).length;
      rows.push(rnRow(`${set}/${started.length}`, `huddles set today · ${closed} closed`, '', 'huddle', set === started.length ? 'ok' : ''));
    }
  }
  const sb = hlScoreboardRow();
  if(sb) rows.push(sb);
  return rows;
}
function hlScoreboardRow(){
  if(typeof sbwLoad !== 'function' || !hlWho()) return null;
  if((!sbwData || Date.now() - sbwAt >= HL_EVERY) && !sbwLoading && Date.now() - hlScoreAsked >= HL_EVERY){
    hlScoreAsked = Date.now();
    sbwLoad().then(hlRedraw).catch(() => {});
  }
  let ytd = null;
  try{ ytd = sbwYtd(); }catch(e){ /* no figure */ }
  const goal = ytd ? `${sbwMoney(ytd.total)} of ${sbwMoney(SBW_WIG.goal)} ${SBW_WIG.label}` : '';
  const cur = sbwData && Array.isArray(sbwData.weeks) && sbwData.weeks.length ? sbwData.weeks[sbwData.weeks.length - 1] : null;
  const ms = cur ? (sbwData.measures || []).map(k => cur.measures[k]).filter(m => m && m.value != null) : [];
  if(ms.length){
    const on = ms.filter(m => m.tone === 'good').length;
    return rnRow(`${on}/${ms.length}`, `lead measures on track this week${goal ? ' · ' + goal : ''}`, '', 'scoreboard', '');
  }
  return ytd ? rnRow(sbwMoney(ytd.total), `in sales this year · goal ${sbwMoney(SBW_WIG.goal)} ${SBW_WIG.label}`, '', 'scoreboard', '') : null;
}

// ----- the banner (Tim, Dec 8 2026) -----
// "I don't think i like this banner being used for something that is fairly
// insignificant ... i want every tier to match aesthetic, having a similar
// banner that has the most important piece of information to that team
// member present" (one empty Breader spot was a director's banner). Each
// role's order is in right-now.js; these are the parts only this file can
// answer: the huddles, the Scoreboard, who a Trainer trains, a celebration.
const HL_SIDE_NAME = {foh: 'Front', boh: 'Kitchen'};

// A Team Lead's own pre-huddle, once it opens and until it's written.
function hlPreHuddleHead(on){
  const my = hlMyHuddles(on);
  if(!my) return null;
  const now = Date.now();
  const h = my.mine.find(x => !x.pre && x.end > now && now >= x.preOpens);
  if(!h) return null;
  const started = now >= h.start;
  return rnHead({text: `Your pre-huddle for ${my.label(h)} is ${started ? 'not written yet' : 'open'}.`, es: hlEs(h.side === 'boh', 'Pre-huddle'), go: 'huddle', kind: 'huddle'},
    `Your pre-huddle · ${my.label(h)}`, started ? 'Not written yet' : 'Open now', `${h.name} ${started ? 'started' : 'starts'} at ${hlClock(h.start)}`, 'bad');
}

// A director's: a daypart running on these sides with no pre-huddle written,
// in its first hour only (HL_HUDDLE_LATE_MIN). Past that the shift is well
// under way and a pre-huddle no longer helps it (Tim's Home, Dec 11 2026 at
// 9:35 PM still led with Dinner's, started at 5:00); the Huddles line still
// counts it. It is a Team Lead's to write, so a director's own banner pick
// goes over it (`soft`, rnApplyBanner).
const HL_HUDDLE_LATE_MIN = 60;
function hlHuddleMissingHead(sides){
  const d = hlGet();
  if(!d || !Array.isArray(d.huddles)) return null;
  const now = Date.now();
  const late = d.huddles.filter(h => sides.includes(h.side) && h.start <= now && h.end > now && now < h.start + HL_HUDDLE_LATE_MIN * 60000 && !h.pre);
  if(!late.length) return null;
  const h = late[0], where = late.length > 1 ? 'Front and Kitchen' : HL_SIDE_NAME[h.side] || h.side;
  return rnHead({text: `No pre-huddle for ${h.name} (${where}).`, go: 'huddle', kind: 'huddle', soft: true},
    `No pre-huddle · ${h.name}`, where, `${h.name} started at ${hlClock(h.start)}`, 'bad');
}

// The Scoreboard (4DX): the lead measure furthest behind its goal this week,
// with the Wildly Important Goal under it, or green when every one is on track.
const HL_MEASURE_HEAD = {pea: 'PEAs a day', zones: 'Zone Resets', timers: 'Timers on time', huddles: 'Huddles held',
  foodSafety: 'Food Safety days', waste: 'Days under the waste limit'};
function hlMeasureValue(key, m){
  if(key === 'pea') return String(m.value);
  if(key === 'zones' || key === 'timers') return Math.round(m.value * 100) + '%';
  return `${m.n} of ${m.d}`;
}
function hlMeasureGoal(key, goal){
  if(key === 'pea') return `goal ${goal}`;
  if(key === 'zones' || key === 'timers' || goal < 1) return `goal ${Math.round(goal * 100)}%`;
  return 'goal: every one';
}
function hlScoreHead(){
  if(typeof sbwData === 'undefined' || !sbwData || !Array.isArray(sbwData.weeks) || !sbwData.weeks.length) return null;
  const cur = sbwData.weeks.find(w => w.current) || sbwData.weeks[sbwData.weeks.length - 1];
  const goals = sbwData.goals || {};
  const ms = (sbwData.measures || []).map(k => ({k, m: cur.measures && cur.measures[k], goal: Number(goals[k])}))
    .filter(x => x.m && x.m.value != null && x.goal > 0);
  if(!ms.length) return null;
  let ytd = null;
  try{ ytd = typeof sbwYtd === 'function' ? sbwYtd() : null; }catch(e){ /* no figure */ }
  const wig = ytd && typeof sbwMoney === 'function' ? `${sbwMoney(ytd.total)} of ${sbwMoney(SBW_WIG.goal)} ${SBW_WIG.label}` : '';
  const behind = ms.filter(x => x.m.tone !== 'good').sort((a, b) => a.m.value / a.goal - b.m.value / b.goal)[0];
  if(!behind){
    return rnHead({text: `Every lead measure is on track this week${wig ? ` (${wig})` : ''}.`, go: 'scoreboard', kind: 'score'},
      'Winning this week', `${ms.length} of ${ms.length} on track`, [wig, 'Go catch someone doing it right'].filter(Boolean).join(' · '), 'ok');
  }
  const name = HL_MEASURE_HEAD[behind.k] || behind.k, val = hlMeasureValue(behind.k, behind.m), goal = hlMeasureGoal(behind.k, behind.goal);
  // Selling days left in the store's week, today included.
  const left = cur.to && typeof sbwSellingDays === 'function' ? sbwSellingDays(rnAddDays(today, -1), cur.to) : 0;
  const head = rnHead({text: `${name} is the lead measure furthest behind this week: ${val}, ${goal}.`, go: 'scoreboard', kind: 'score'},
    'Scoreboard · furthest behind this week', `${name}: ${val}`,
    [goal, left ? `${left} day${left === 1 ? '' : 's'} left` : '', wig].filter(Boolean).join(' · '), '');
  head.bar = Math.max(0, Math.min(1, behind.m.value / behind.goal));
  return head;
}

// A Trainer: the new hire they're training now, on the spot they're on.
function hlTrainingHead(day, boh){
  const d = hlGet();
  if(!d || day.closed) return null;
  for(const t of d.trainees || []){
    const on = rnOnRoster(t.name, today);
    if(!on.length) continue;
    const name = on[0].entry.name;
    const s = rnSpotsFor([name], today).find(x => x.dpIndex === rnDaypartIndex(x.side, day.now) && parseDaypartTimeToMinutes(x.dp.time) <= day.now);
    if(!s) continue;
    const end = rnClock(daypartTimeWindow(suDaypartsFor(s.side), s.dpIndex).endMin);
    const given = d.given && (d.given.today || []).some(n => rnSame(n, name));
    const who = suDisplayName(name);
    return Object.assign(rnHead({text: `Training ${who} on ${s.slot} until ${end}.`, es: hlEs(boh, 'Training today'), go: `training:${s.side}|${s.dp.name}`, kind: 'training'},
      'Training today', `${who} on ${s.slot}`, [`until ${end}`, t.day ? `Day ${t.day}` : '', given ? 'Today’s PEA given, thank you' : ''].filter(Boolean).join(' · ')),
      {drop: r => r.text.startsWith(`Training today: ${hlFirst(name)}`)});
  }
  return null;
}

// A new hire on their spot: their day, and a tap to that position's guide.
function hlNewHireHead(f, card){
  const mine = typeof pgToday === 'function' ? pgToday() : [];
  const g = mine[0];
  const d = hlGet(), plan = d && d.plan;
  const key = plan && plan.position && typeof PG_OF_POSITION !== 'undefined' ? PG_OF_POSITION[plan.position] : '';
  const week = plan && plan.week && g && key === g.key ? `Week ${plan.week} of your plan` : '';
  const n = card.newHire && card.newHire.day;
  return Object.assign(f, {k: n ? `Day ${n} · learning` : 'Learning today', kind: 'newhire',
    sub: [f.sub, week, g ? 'open its guide' : ''].filter(Boolean).join(' · ')},
    g ? {go: `guide:${g.key}`, drop: r => r.go === `guide:${g.key}`} : {});
}

// Their own birthday or work anniversary, before their shift or on a day off.
function hlCelebrateHead(v, boh){
  const d = hlGet(), mine = d && d.celebrate && d.celebrate.mine || [];
  const first = rnFirst(v.name);
  const b = mine.find(m => m.kind === 'birthday'), a = mine.find(m => m.kind === 'anniversary');
  if(b) return Object.assign(rnHead({text: `Happy birthday, ${first}!`, es: hlEs(boh, 'Happy birthday, NAME', first), go: 'celebrate', kind: 'celebrate'},
    'Today is yours', `Happy birthday, ${first}!`, 'The whole team is celebrating you', 'ok'), {drop: r => r.text === `Happy birthday, ${first}!`});
  if(a && a.years) return Object.assign(rnHead({text: `Happy work anniversary: ${a.years} year${a.years === 1 ? '' : 's'} with us today.`, es: hlEs(boh, 'Happy work anniversary, N years', a.years), go: 'celebrate', kind: 'celebrate'},
    'Happy work anniversary', `${a.years} year${a.years === 1 ? '' : 's'} with us`, `Thank you, ${first}`, 'ok'), {drop: r => r.text.startsWith('Happy work anniversary')});
  return null;
}

// ----- the Admin Team -----
// How many forms wait in the inbox, or null until the server has said: the
// Admin Team's banner (right-now.js rnAdminCard).
function hlFormsWaiting(){
  const d = hlGet();
  return d && d.forms ? Number(d.forms.waiting) || 0 : null;
}

// Home drew before this file came in: draw it again with these lines.
hlRedraw();
