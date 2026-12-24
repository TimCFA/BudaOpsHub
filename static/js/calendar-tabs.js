// ===== TALENT AND MEETINGS ON THE CALENDAR (Tim, Dec 24 2026) =====
// "These have been a long sought after resource"; of three mock-ups he picked
// A, "One Calendar, a tab for each" (project files, talent-meeting-calendars/).
// They sit beside Marketing and Directors' Week (week.js has the switch), in
// the Calendar page's own look, and draw its month (calendar-page.js).
//
//   Talent    /calendar#talent, for whoever keeps talent: the month from the
//             store's talent schedule, each session with who it is for.
//   Meetings  /calendar#meetings: the meetings you are part of, what we will
//             cover and who leads. Directors and the Admin Team see every one
//             and add them.
//
// A phone opens on what is on now or next, then the days. A computer has the
// whole month with the day picked beside it. The server decides who gets a
// tab and which meetings (calendar_api.py); this draws what it sends. English
// only.

const CT_KINDS = {
  talent: {newhires: ['New hires', '#4B4FB5'], checkins: ['Check-ins', '#A8326E'], trials: ['Trials', '#8A6116'], trainers: ['Trainers', '#66751C']},
  meetings: {director: ['Directors', '#004F71'], lead: ['Team Leads', '#2F74B5'], trainer: ['Trainers', '#66751C'], team: ['Whole team', '#475569'], people: ['Picked by name', '#7A4A35']},
};
const CT_PREF = {talent: 'talent_', meetings: 'meet_'};      // their ids in the person's own calendar choices
const CT_EVERY = 2 * 60 * 1000;
const CT_REPEAT = [['once', 'Just once'], ['week', 'Every week'], ['weeks2', 'Every 2 weeks'], ['month', 'Every month']];

let ctData = {}, ctAt = {}, ctError = '', ctFor = '', ctHas = [];   // ctData / ctAt by month; ctHas the tabs this person has
let ctCal = '';                                 // the tab on screen
let ctMonth = '', ctDay = '', ctGrid = false, ctLater = false;   // the month, the day picked, a phone's month in place of its days
let ctOpened = {}, ctSheet = null, ctWant = '';

function ctLooking(){ return typeof vaActive === 'function' && vaActive(); }
function ctWho(){ const w = typeof calWho === 'function' ? calWho() : {role: '', name: ''}; return (ctLooking() ? 'as ' : '') + w.role + '|' + w.name; }
function ctTabs(){ return ctHas; }
function ctNow(){ return ctData[ctMonth] || null; }
function ctClean(){ if(ctFor !== ctWho()){ ctFor = ctWho(); ctData = {}; ctAt = {}; ctHas = []; ctOpened = {}; ctError = ''; ctCloseSheet(); } }

// ----- The server's month -----
async function ctLoad(force){
  ctClean();
  if(!ctMonth) ctMonth = evMonthOf(today);
  const ym = ctMonth, who = ctFor;
  if(typeof hubLockedOut === 'function' && hubLockedOut()) return;
  if(!force && Date.now() - (ctAt[ym] || 0) < CT_EVERY) return;
  ctAt[ym] = Date.now();
  try{
    const url = `${API_BASE}/api/calendars?month=${ym}`;
    const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'});
    const body = await res.json().catch(() => ({}));
    if(who !== ctFor) return;
    if(res.status === 401){ ctHas = []; ctWant = ''; dwOpenTab(); return; }      // nobody signed in by name: Marketing alone
    if(!res.ok) throw new Error(body.error || '');
    ctData[ym] = body; ctError = '';
    ctHas = body.tabs || [];
    if(ctWant && ctHas.includes(ctWant)){ const w = ctWant; ctWant = ''; dwOpenTab(w); } else dwOpenTab();
  }catch(e){
    if(who !== ctFor) return;
    ctAt[ym] = 0;
    ctError = 'Couldn’t reach the server.';
    ctRender();
  }
}
function ctSyncPerson(){
  const view = document.getElementById('calendarView');
  if(ctFor !== ctWho() && view && view.classList.contains('active')) ctLoad();
}

// ----- Which tab (week.js draws the switch and calls back) -----
function ctPage(page){
  const root = document.getElementById('calTabsRoot');
  if(!root) return;
  root.hidden = !page;
  if(page !== ctCal){ ctCal = page; if(page){ ctMonth = evMonthOf(today); ctDay = today; ctGrid = ctLater = false; ctLoad(); } }
  if(page) ctRender();
}
// A tab has its own address, so a link or a reload lands on it.
function ctAddress(page){
  const hash = page === 'talent' || page === 'meetings' ? '#' + page : '';
  if(location.hash !== hash && /^\/calendar\/?$/.test(location.pathname)) history.replaceState(history.state, '', location.pathname + location.search + hash);
}
function ctOpen(page){
  ctWant = page;
  if(typeof launchShowTab === 'function') launchShowTab('calendar');
  if(ctHas.includes(page)){ ctWant = ''; dwOpenTab(page); }
  ctAddress(page);
  window.scrollTo({top: 0});
}
// The Calendar opened (navigation.js, through dwActivate).
function ctActivate(){
  ctClean();
  const h = location.hash.slice(1);
  if((h === 'talent' || h === 'meetings') && dwPage() === 'store') ctWant = h;
  if(ctWant && ctHas.includes(ctWant)){ const w = ctWant; ctWant = ''; dwOpenTab(w); }
  ctLoad();
}

// ----- What is on a day -----
const ctKey = ev => ev.id + '|' + ev.on;
function ctKind(ev){ return CT_KINDS[ctCal][ev.kind] || [EVENT_KINDS.note.label, EVENT_KINDS.note.color]; }
function ctOnKind(k){ return !CT_KINDS[ctCal][k] || calKindOn(CT_PREF[ctCal] + k); }
function ctList(){
  const d = ctNow();
  return ((d && d[ctCal]) || []).filter(ev => ctOnKind(ev.kind)).map(ev => Object.assign({}, ev, {color: ctKind(ev)[1], small: ctShort(ev), tile: ev.title.replace('Engagement', 'Engage\u00adment')}));
}
function ctOn(iso, list){ return (list || ctList()).filter(ev => ev.date <= iso && iso <= ev.end); }

// ----- Words -----
function ctClock(t, bare){ const s = evClock(t); return bare ? s.replace(/ [AP]M$/, '') : s; }
function ctTime(t){ return !t[1] ? ctClock(t[0]) : `${ctClock(t[0], (t[0] < '12:00') === (t[1] < '12:00'))} to ${ctClock(t[1])}`; }
function ctTimes(ev){ return ev.times.map(ctTime).join(' or '); }
function ctShort(ev){ return ev.times.length > 1 ? ev.times.map(t => ctClock(t[0])).join(' or ') : ev.times.length ? ctTime(ev.times[0]) : ''; }
function ctFirsts(names){ const f = names.map(tcFirst); return f.length > 3 ? `${f.slice(0, 2).join(', ')} and ${f.length - 2} more` : f.length > 1 ? `${f.slice(0, -1).join(', ')} and ${f[f.length - 1]}` : f[0] || ''; }
function ctWhom(ev){
  const w = ev.whom;
  if(!w) return '';
  return [...w.groups, ...(w.names.length ? [ctFirsts(w.names)] : [])].join(', ');
}
// The line under a name, when it is closed.
function ctLine(ev){
  const who = ev.who && ev.who.length ? `For ${ctFirsts(ev.who.map(p => p.name))}` : ev.whom ? ctWhom(ev) : '';
  const run = ev.end !== ev.date ? `Through ${calDay_(ev.end, {weekday: 'long'})}` : '';
  return [ctTimes(ev), run, who || (ev.notes || [])[0] || ''].filter(Boolean).join(' · ');
}

// ----- Pieces -----
function ctCards(ev){
  const h = t => `<h4 class="ct-h">${t}</h4>`, card = rows => `<div class="tc-card ct-card">${rows.join('')}</div>`;
  const row = (b, sub) => `<div class="ct-row"><span><b>${tcEsc(b)}</b>${sub ? `<small>${tcEsc(sub)}</small>` : ''}</span></div>`;
  let out = '';
  const people = (ev.who || []).concat((ev.people || []).map(n => ({name: n, sub: ''})));
  if(ev.asks || people.length) out += h('Who it’s for') + (people.length ? card(people.map(p => `<div class="ct-row"><span class="tc-av" aria-hidden="true">${tcEsc(tcIni(p.name))}</span><span><b>${tcEsc(p.name)}</b>${p.sub ? `<small>${tcEsc(p.sub)}</small>` : ''}</span>${p.done ? '<span class="tc-tag is-good">Held</span>' : ''}</div>`)) : '<p class="ct-none">Nobody is due for this one.</p>');
  const notes = ev.notes || [];
  if(notes.length) out += h(ctCal === 'meetings' ? 'What we’ll cover' : 'Good to know') + card(notes.map(n => row(n)));
  const facts = [];
  if(ev.whom){
    facts.push(row(ev.whom.groups.join(', ') || (ev.whom.names.length === 1 ? ev.whom.names[0] : `${ev.whom.names.length} people`), ev.whom.groups.length ? `${ev.whom.n} ${ev.whom.n === 1 ? 'person' : 'people'}${ev.whom.names.length ? `, and ${ev.whom.names.join(', ')}` : ''}` : ev.whom.names.length > 1 ? ev.whom.names.join(', ') : ''));
  }
  if(ev.lead) facts.push(row(`${ev.lead} is leading`));
  if(ev.where) facts.push(row(ev.where));
  if(ev.words) facts.push(row(ev.words, ev.moved ? 'This date was changed' : ''));
  if(facts.length) out += h(ev.whom ? 'Who and where' : 'When it repeats') + card(facts);
  if(ev.edit) out += `<button type="button" class="ct-edit" data-ct-edit="${tcEsc(ctKey(ev))}">Change it</button>`;
  if(ev.trial) out += `<button type="button" class="ct-edit" data-ct-trial="${tcEsc(ev.trial)}">Open the trial</button>`;
  return out;
}
function ctTile(ev, iso, soft){
  const open = !!ctOpened[ctKey(ev) + iso], line = ctLine(ev);
  return `<div class="cal-ti ${soft ? 'is-soft' : ''}" style="--c:${ev.color}"><button type="button" data-ct-tile="${tcEsc(ctKey(ev) + iso)}" aria-expanded="${open}"><span class="cal-ti-w"><b>${tcEsc(ev.title)}</b>${line ? `<span>${tcEsc(line)}</span>` : ''}</span>${CAL_I.more}</button></div>${open ? `<div class="ct-under">${ctCards(ev)}</div>` : ''}`;
}
function ctKeyHtml(){
  const seen = new Set(((ctNow() || {})[ctCal] || []).map(ev => ev.kind)), all = (ctNow() || {may: {}}).may[ctCal];
  const kinds = Object.keys(CT_KINDS[ctCal]).filter(k => seen.has(k) || (all && k !== 'people'));
  if(kinds.length < 2) return '';
  return `<div class="cal-key is-line ct-key" role="group" aria-label="Show on my calendar">${kinds.map(k => { const on = ctOnKind(k), [t, c] = CT_KINDS[ctCal][k];
    return `<button type="button" class="${on ? '' : 'is-off'}" style="--c:${c}" data-ct-kind="${k}" aria-pressed="${on}" aria-label="${t}: ${on ? 'showing' : 'off'}"><i aria-hidden="true"></i>${t}</button>`; }).join('')}</div>`;
}

// ----- A phone's first screen -----
// On now, else later today, else the next one that has a day coming. Marks
// that run all day or all week wait their turn under it.
function ctHero(list){
  const now = calNowMins(), soon = list.filter(ev => ev.end >= today && ev.times.length && (ctCal !== 'meetings' || ev.part || !list.some(x => x.part)));
  for(const ev of soon) if(ev.date === today) for(const t of ev.times){
    const a = evMinutes(t[0]), b = evMinutes(t[1]);
    if(a <= now && b !== null && now < b) return {ev, t, label: 'On now', live: true, foot: `Ends at ${ctClock(t[1])}`};
  }
  for(const ev of soon) if(ev.date === today) for(const t of ev.times) if(evMinutes(t[0]) > now) return {ev, t, label: 'Later today', foot: `Starts in ${calSpan(evMinutes(t[0]) - now)}`};
  const next = soon.find(ev => ev.date > today);
  return next ? {ev: next, t: null, label: ctCal === 'meetings' ? (next.part ? 'Your next meeting' : 'Next meeting') : 'Next up', foot: calAway(next.date) || calDay_(next.date, {month: 'short', day: 'numeric'})} : null;
}
function ctHeroHtml(h){
  if(!h) return '';
  const ev = h.ev, sub = ctCal === 'meetings' ? [ev.where, ev.lead && `with ${ev.lead}`].filter(Boolean).join(', ') || ctWhom(ev) : ev.who && ev.who.length ? `For ${ctFirsts(ev.who.map(p => p.name))}` : (ev.notes || [])[0] || '';
  return `<section class="cal-hero"><div class="cal-ti-b"><span class="cal-hero-k"><span class="${h.live ? 'is-live' : ''}">${h.label}</span><span>${calDay_(ev.date, {weekday: 'long', month: 'short', day: 'numeric'})}</span></span>
      <b>${tcEsc(ev.title)}</b>${sub ? `<span class="cal-hero-d">${tcEsc(sub)}</span>` : ''}
      <span class="cal-hero-f"><span>${tcEsc(h.t ? ctTime(h.t) : ctTimes(ev))}</span><span>${tcEsc(h.foot)}</span></span></div></section>${ctCards(ev)}`;
}
function ctDaysHtml(list){
  const hero = ctHero(list), sun = evAddDays(today, -evWeekday(today)), first = today, last = list.reduce((m, ev) => (ev.date > m ? ev.date : m), evAddDays(sun, 13));
  const groups = [], months = evMonthOf(today);
  for(let iso = first; iso <= last; iso = evAddDays(iso, 1)){
    const wk = Math.floor(Math.round((new Date(iso + 'T12:00:00') - new Date(sun + 'T12:00:00')) / 86400000) / 7);
    // A run is said on its first day (or today), not on every day of it.
    const on = ctOn(iso, list).filter(ev => (ev.date === iso || iso === today) && !(hero && ctKey(ev) === ctKey(hero.ev)));
    const quiet = ctCal === 'talent' && wk === 0 && iso !== today && evWeekday(iso) !== 0;
    if(!on.length && !(quiet && !(hero && hero.ev.date === iso))) continue;
    const title = wk === 0 ? 'This week' : wk === 1 ? 'Next week' : evMonthOf(iso) === months ? 'Later this month' : calDay_(iso, {month: 'long'});
    if(!groups.length || groups[groups.length - 1].title !== title) groups.push({title, rows: []});
    groups[groups.length - 1].rows.push(`<div class="cal-row ${on.length ? '' : 'is-none'}"><div class="cal-row-d"><span>${iso === today ? 'Today' : calDay_(iso, {weekday: 'short'})}</span><b>${+iso.slice(8)}</b></div>
      <div class="cal-row-e">${on.map(ev => ctTile(ev, iso, wk > 0 || ev.kind === 'note' || !!ev.edit && ev.end !== ev.date)).join('') || '<p>Nothing planned</p>'}</div></div>`);
  }
  // Later months wait behind one button once the near days say enough: a phone's list stays short.
  const near = groups.filter(g => /This week|Next week|this month/.test(g.title)), rows = near.reduce((n, g) => n + g.rows.length, 0), later = groups.slice(near.length);
  const fold = !ctLater && rows > 3 && later.length ? `<button type="button" class="ct-later" data-ct-later>Show ${later.map(g => g.title).join(' and ')}</button>` : '';
  const none = ctCal === 'meetings' ? 'No meetings coming up.' : 'Nothing coming up on the talent calendar.';
  return ctHeroHtml(hero) + ((fold ? near : groups).map(g => `<h3 class="cal-sec">${g.title}</h3>${g.rows.join('')}`).join('') + fold || (hero ? '' : `<p class="cal-none">${none}</p>`));
}

// ----- The day picked, beside the month -----
function ctDayHtml(list){
  const on = ctOn(ctDay, list).sort((a, b) => (a.kind === 'note') - (b.kind === 'note') || (a.date !== a.end) - (b.date !== b.end)), away = calAway(ctDay);
  return `<section class="cal-dayp" id="ctDayPanel"><div class="cal-dayp-head"><h3>${calDay_(ctDay, {weekday: 'long', month: 'long', day: 'numeric'})}</h3>${away ? `<span>${away}</span>` : ''}</div>
    ${on.map((ev, i) => `<article class="cal-ti is-open ${i ? '' : 'is-first'}" style="--c:${ev.color}">${i ? '' : `<span class="cal-big" aria-hidden="true">${+ctDay.slice(8)}</span>`}<div class="cal-ti-b"><span class="cal-ti-w"><b>${tcEsc(ev.title)}</b><span>${tcEsc([ctTimes(ev), ev.end !== ev.date ? `Through ${calDay_(ev.end, {weekday: 'long', month: 'short', day: 'numeric'})}` : ''].filter(Boolean).join(' · ') || 'All day')}</span></span></div></article><div class="ct-under">${ctCards(ev)}</div>`).join('') || `<p class="cal-none">${ctCal === 'meetings' ? 'No meetings this day.' : 'Nothing planned this day.'}</p>`}</section>`;
}

function ctRender(){
  const root = document.getElementById('calTabsRoot');
  if(!root || !ctCal) return;
  if(!ctMonth) ctMonth = evMonthOf(today);
  if(!ctDay) ctDay = today;
  const d = ctNow(), current = ctMonth === evMonthOf(today), list = ctList(), may = d && d.may[ctCal];
  const at = document.activeElement && root.contains(document.activeElement) ? Object.entries(document.activeElement.dataset)[0] : null;
  const weeks = evMonthWeeks(ctMonth), noSun = !weeks.some(w => ctOn(w[0], list).length);
  const add = may && !ctLooking() ? `<button type="button" class="tc-start ct-add" data-ct-add aria-label="${ctCal === 'meetings' ? 'Add a meeting' : 'Add a date'}">${CAL_ICON('<path d="M12 5v14M5 12h14"/>')}<span>${ctCal === 'meetings' ? 'Add a meeting' : 'Add a date'}</span></button>` : '';
  root.innerHTML = `<div class="${ctGrid ? 'is-month' : 'is-list'} ${noSun ? 'is-nosun' : ''}">
    <div class="cal-head"><h2 class="cal-title">${calDay_(ctMonth + '-01', {month: 'long'})} <small>${ctMonth.slice(0, 4)}</small></h2>
      <div class="cal-nav">${current ? '' : '<button type="button" class="cal-today" data-ct-today="1">Today</button>'}
        <button type="button" class="cal-step" data-ct-step="-1" aria-label="Previous month">${CAL_I.prev}</button><button type="button" class="cal-step" data-ct-step="1" aria-label="Next month">${CAL_I.next}</button>${add}
        <button type="button" class="cal-flip" data-ct-flip="1" aria-label="${ctGrid ? 'Show the days' : 'Show the month'}">${ctGrid ? CAL_I.list : CAL_I.month}</button></div></div>
    ${d ? `${ctKeyHtml()}
    ${ctCal === 'talent' && !d.settled ? `<div class="tc-card ct-check"><p><b>Look over the talent schedule</b><span>These days and times come from the draft. Change any that are off, then say it’s right. Trainers don’t see the Trainer Meeting until you do.</span></p><button type="button" class="tc-do" data-ct-settle>It’s right</button></div>` : ''}
    <div class="cal-days">${ctDaysHtml(list)}</div>
    <div class="cal-body"><div class="cal-main"><div class="cal-grid"><div class="cal-wdays" aria-hidden="true">${EV_WEEKDAYS.map(x => `<span>${x}</span>`).join('')}</div>${weeks.map(w => evWeekHtml(w, iso => ctOn(iso, list), ctDay, ctMonth)).join('')}</div></div>
      <div class="cal-pick">${ctDayHtml(list)}</div></div>` : ctError ? `<div class="tc-card tc-wait"><p>${ctError}</p><button type="button" class="tc-do" data-ct-retry>Try again</button></div>` : '<p class="cal-none">One moment…</p>'}</div>`;
  if(at){
    const el = [...root.querySelectorAll('button')].find(x => x.dataset[at[0]] === at[1] && x.offsetParent);
    if(el) el.focus({preventScroll: true});
  }
}

// ----- Adding and changing -----
function ctBlank(){
  const day = ctDay > today ? ctDay : evWeekday(today) === 6 ? evAddDays(today, 2) : evAddDays(today, 1);
  return {title: '', kind: '', date: day, days: 1, times: [['', '']], repeat: 'once', for: [], people: [], lead: '', where: '', notes: []};
}
function ctFind(k){ return ((ctNow() || {})[ctCal] || []).find(ev => ctKey(ev) === k); }
function ctOpenSheet(ev){
  const f = ev ? JSON.parse(JSON.stringify(ev.edit)) : ctBlank();
  if(!f.times.length) f.times = [['', '']];
  ctSheet = {ev: ev || null, cal: ev ? ev.edit.cal : ctCal, f, scope: ev && ev.edit.repeat !== 'once' ? 'one' : 'all', notes: (f.notes || []).join('\n'), pick: '', find: '', busy: false, error: '', cid: 'ct' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)};
  ctDrawSheet();
}
function ctCloseSheet(){ if(ctSheet){ ctSheet = null; ctDrawSheet(); } }
function ctPill(attr, value, words, on, role){ return `<button type="button" role="${role || 'radio'}" aria-checked="${!!on}" class="gr-pill${on ? ' is-on' : ''}" ${attr}="${tcEsc(value)}">${tcEsc(words)}</button>`; }
// How it repeats in words, for the day picked: the server's own rule.
function ctMonthly(s){
  const d = new Date(s.f.date + 'T12:00:00'), day = d.toLocaleDateString('en-US', {weekday: 'long'}), n = Math.floor((d.getDate() - 1) / 7) + 1;
  if(s.cal === 'talent'){
    const mon = new Date(d); mon.setDate(d.getDate() - (d.getDay() + 6) % 7);
    const w = Math.floor((mon.getDate() - 1) / 7) + 1;
    if(w <= 4) return `The ${day} of Week ${w}, every month. Week 1 starts on the month’s first Monday.`;
  }
  return `The ${n > 4 ? 'last' : ['first', 'second', 'third', 'fourth'][n - 1]} ${day}, every month.`;
}
function ctNamesHtml(s){
  const words = tcFold(s.find).split(/\s+/).filter(Boolean), had = s.pick === 'lead' ? [s.f.lead] : s.f.people;
  const hits = (ctNow().names || []).filter(n => !had.includes(n) && words.every(w => tcFold(n).includes(w))).slice(0, 8);
  return hits.length ? hits.map(n => ctPill('data-ct-name', n, n, false, 'button')).join('') : '<p class="tc-none">Nobody by that name.</p>';
}
function ctPicker(s, which){
  return s.pick !== which ? '' : `<input class="gr-in gr-find" id="ctFind" type="search" placeholder="Find someone" aria-label="Find someone" autocomplete="off" value="${tcEsc(s.find)}"><div class="gr-pills gr-found" id="ctFound">${ctNamesHtml(s)}</div>`;
}
function ctSheetHtml(){
  const s = ctSheet, f = s.f, meet = s.cal === 'meetings', again = s.ev && s.ev.edit.repeat !== 'once', one = again && s.scope === 'one';
  const eye = (t, id) => id ? `<label class="tc-eye ct-eye" for="${id}">${t}</label>` : `<h4 class="tc-eye">${t}</h4>`;
  const x = n => `<button type="button" class="gr-pill is-on ct-named" data-ct-drop="${tcEsc(n)}" aria-label="Take ${tcEsc(n)} off">${tcEsc(n)}${CAL_ICON('<path d="M6 6l12 12M18 6 6 18"/>')}</button>`;
  const times = f.times.map((t, i) => `<div class="ct-time"><input class="gr-in" type="time" data-ct-time="${i}|0" value="${tcEsc(t[0])}" aria-label="Starts"><span>to</span><input class="gr-in" type="time" data-ct-time="${i}|1" value="${tcEsc(t[1])}" aria-label="Ends"></div>`).join('');
  return `<div class="tc-sheet-h"><div><h3 id="ctTitle">${s.ev ? 'Change it' : meet ? 'Add a meeting' : 'Add a date'}</h3>${s.ev ? `<p>${tcEsc(s.ev.title)}, ${calDay_(s.ev.date, {weekday: 'short', month: 'short', day: 'numeric'})}</p>` : ''}</div></div>
    ${again ? `<h4 class="tc-eye">Which ones?</h4><div class="gr-pills" role="radiogroup" aria-label="Which ones?">${ctPill('data-ct-scope', 'one', 'Only this date', one)}${ctPill('data-ct-scope', 'all', 'This one and every one after', !one)}</div>` : ''}
    ${eye('Name', 'ctName')}<input class="gr-in" id="ctName" maxlength="80" value="${tcEsc(f.title)}" placeholder="${meet ? 'Team Lead meeting' : 'Orientation'}">
    ${meet ? `${eye('Who is it for?')}<div class="gr-pills">${['director', 'lead', 'trainer', 'team'].map(k => ctPill('data-ct-for', k, CT_KINDS.meetings[k][0], f.for.includes(k), 'checkbox')).join('')}</div>`
      : `${eye('What kind?')}<div class="gr-pills" role="radiogroup" aria-label="What kind?">${Object.entries(CT_KINDS.talent).map(([k, v]) => ctPill('data-ct-pick', k, v[0], f.kind === k)).join('')}</div>`}
    ${eye(meet ? 'Anyone else' : 'Anyone by name')}<div class="gr-pills">${f.people.map(x).join('')}<button type="button" class="gr-pill" data-ct-who="people" aria-expanded="${s.pick === 'people'}">Add someone</button></div>${ctPicker(s, 'people')}
    ${eye('Day')}<div class="gr-pills"><label class="gr-pill gr-day is-on">${calDay_(f.date, {weekday: 'long', month: 'long', day: 'numeric'})}<input type="date" id="ctDate" value="${tcEsc(f.date)}" aria-label="Day"></label>${meet ? '' : [[1, 'One day'], [6, 'All week']].map(([n, t]) => ctPill('data-ct-days', n, t, (f.days > 1) === (n > 1))).join('')}</div>
    ${eye('Time')}${times}${f.times.length < 3 ? '<button type="button" class="tc-link" data-ct-more>Add another time</button>' : ''}
    ${one ? '' : `${eye('Does it repeat?')}<div class="gr-pills" role="radiogroup" aria-label="Does it repeat?">${CT_REPEAT.map(([k, t]) => ctPill('data-ct-repeat', k, t, f.repeat === k)).join('')}</div>${f.repeat === 'month' ? `<p class="gr-hint">${s.ev && s.ev.words.includes('quarter') ? 'Every quarter, as it is now.' : ctMonthly(s)}</p>` : ''}`}
    ${eye(meet ? 'Who leads it?' : 'Who runs it?')}<div class="gr-pills">${f.lead ? x(f.lead) : ''}<button type="button" class="gr-pill" data-ct-who="lead" aria-expanded="${s.pick === 'lead'}">${f.lead ? 'Someone else' : 'Pick someone'}</button></div>${ctPicker(s, 'lead')}
    ${eye('Where', 'ctWhere')}<input class="gr-in" id="ctWhere" maxlength="60" value="${tcEsc(f.where)}" placeholder="Community room">
    ${eye(meet ? 'What we’ll cover, one a line' : 'Good to know, one a line', 'ctNotes')}<textarea class="tc-note" id="ctNotes" rows="4" maxlength="2000" placeholder="${meet ? 'Zone resets this month&#10;Bring one win from your shift' : ''}">${tcEsc(s.notes)}</textarea>
    <p class="tc-err" role="alert"${s.error ? '' : ' hidden'}>${tcEsc(s.error)}</p>
    <button type="button" class="tc-save" data-ct-save${ctReady(s) ? '' : ' disabled'}>${s.busy ? 'Saving…' : s.ev ? (again ? (one ? 'Save this date' : 'Save this and every one after') : 'Save') : 'Add it'}</button>
    ${s.ev ? `<button type="button" class="ct-off" data-ct-off>${one ? 'Take this date off' : again ? 'Take this and every one after off' : 'Take it off'}</button>` : ''}`;
}
function ctReady(s){ return !s.busy && !!s.f.title.trim() && !!s.f.date && (s.cal === 'meetings' ? s.f.for.length + s.f.people.length > 0 : !!s.f.kind); }
function ctDrawSheet(){
  let el = document.getElementById('calTabsModal');
  if(!ctSheet){ if(el) el.classList.remove('active'); return; }
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tc-overlay';
    el.id = 'calTabsModal';
    el.innerHTML = '<div class="sheet tc-sheet" role="dialog" aria-modal="true" aria-labelledby="ctTitle"></div>';
    document.body.appendChild(el);
    el.addEventListener('click', ctSheetClick);
    el.addEventListener('input', ctSheetInput);
    el.addEventListener('change', e => { if(e.target.id === 'ctDate' && e.target.value && ctSheet){ ctSheet.f.date = e.target.value; ctDrawSheet(); } });
  }
  const sheet = el.querySelector('.sheet'), top = sheet.scrollTop, id = document.activeElement && sheet.contains(document.activeElement) ? document.activeElement.id : '';
  sheet.innerHTML = ctSheetHtml();
  const fresh = !el.classList.contains('active');
  el.classList.add('active');
  sheet.scrollTop = fresh ? 0 : top;
  const box = id && document.getElementById(id);
  if(box && box.type !== 'date') box.focus({preventScroll: true});
}
function ctSheetInput(e){
  const s = ctSheet, t = e.target;
  if(!s) return;
  if(t.id === 'ctFind'){ s.find = t.value; document.getElementById('ctFound').innerHTML = ctNamesHtml(s); return; }
  if(t.id === 'ctName') s.f.title = t.value;
  else if(t.id === 'ctWhere') s.f.where = t.value;
  else if(t.id === 'ctNotes') s.notes = t.value;
  else if(t.dataset.ctTime){ const [i, j] = t.dataset.ctTime.split('|'); s.f.times[+i][+j] = t.value; }
  const save = document.querySelector('#calTabsModal [data-ct-save]');
  if(save) save.disabled = !ctReady(s);
}
async function ctPost(type, data, cid){
  let res, body = {};
  try{
    res = await fetch(`${API_BASE}/api/calendars/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})});
    body = await res.json().catch(() => ({}));
  }catch(e){ return 'No signal. It’s still here: try again.'; }
  return res.ok ? '' : body.error || 'Not saved. Try again.';
}
function ctLook(){ if(ctLooking()) tcToast('View as: a look only. Nothing changes.'); return ctLooking(); }
async function ctSend(type, data, words){
  const s = ctSheet;
  if(!s || s.busy || ctLook()) return;
  s.busy = true; s.error = '';
  ctDrawSheet();
  const err = await ctPost(type, data, s.cid);
  s.busy = false;
  if(err){ s.error = err; if(ctSheet === s) ctDrawSheet(); else tcToast(err); return; }
  if(ctSheet === s) ctCloseSheet();
  tcToast(words);
  ctAt = {};
  if(data.date || data.fields){ const day = data.date && !data.of ? data.date : data.fields && data.fields.date; if(day){ ctDay = day; ctMonth = evMonthOf(day); } }
  ctLoad(true);
}
async function ctSheetClick(e){
  if(e.target.id === 'calTabsModal'){ ctCloseSheet(); return; }
  const s = ctSheet, q = a => { const b = e.target.closest(`[data-ct-${a}]`); return b && (b.dataset['ct' + a[0].toUpperCase() + a.slice(1)] || '1'); };
  if(!s) return;
  const f = s.f;
  let v;
  if(q('close')){ ctCloseSheet(); return; }
  if(q('save')){
    const fields = Object.assign({}, f, {cal: s.cal, times: f.times.filter(t => t[0] || t[1]), notes: s.notes.split('\n')});
    if(!s.ev) ctSend('add', fields, 'Added to the calendar');
    else if(s.scope === 'one') ctSend('one', {of: s.ev.id, date: s.ev.on, fields}, 'That date is changed');
    else ctSend('change', {of: s.ev.id, from: s.ev.on, fields}, 'Changed');
    return;
  }
  if(q('off')){
    if(ctLook()) return;
    const again = s.ev.edit.repeat !== 'once', one = again && s.scope === 'one', day = calDay_(s.ev.date, {weekday: 'long', month: 'long', day: 'numeric'});
    if(!(await hubConfirm({title: one ? 'Take this date off?' : again ? 'Take them all off from here?' : 'Take it off?', body: one ? `Only ${day} comes off. The rest stay.` : again ? `${s.ev.title} comes off from ${day} on. Earlier dates stay.` : `${s.ev.title} comes off the calendar.`, ok: 'Take it off', danger: true}))) return;
    if(one) ctSend('one', {of: s.ev.id, date: s.ev.on, off: true}, 'That date is off');
    else ctSend('end', {of: s.ev.id, from: s.ev.on}, 'Taken off');
    return;
  }
  if((v = q('scope'))){ s.scope = v; if(v === 'one') f.repeat = s.ev.edit.repeat; }
  else if((v = q('for'))) f.for = f.for.includes(v) ? f.for.filter(k => k !== v) : v === 'team' ? ['team'] : f.for.filter(k => k !== 'team').concat(v);
  else if((v = q('pick'))) f.kind = v;
  else if((v = q('days'))) f.days = +v;
  else if((v = q('repeat'))) f.repeat = v;
  else if(q('more')) f.times.push(['', '']);
  else if((v = q('who'))){ s.pick = s.pick === v ? '' : v; s.find = ''; }
  else if((v = q('drop'))){ if(f.people.includes(v)) f.people = f.people.filter(n => n !== v); else f.lead = ''; }
  else if((v = q('name'))){ if(s.pick === 'lead'){ f.lead = v; s.pick = ''; } else f.people.push(v); s.find = ''; }
  else return;
  ctDrawSheet();
}

document.addEventListener('click', async e => {
  const t = e.target && e.target.closest ? e.target : null;
  if(!t || !t.closest('#calTabsRoot')) return;
  const q = a => t.closest(a);
  let b;
  if((b = q('[data-ct-kind]'))){
    if(ctLook()) return;
    const k = CT_PREF[ctCal] + b.dataset.ctKind;
    calSetKind(k, !calKindOn(k));
  }
  else if((b = q('[data-ct-tile]'))) ctOpened[b.dataset.ctTile] = !ctOpened[b.dataset.ctTile];
  else if((b = q('[data-cal-day]'))){ ctDay = b.dataset.calDay; if(evMonthOf(ctDay) !== ctMonth){ ctMonth = evMonthOf(ctDay); ctLoad(); } }
  else if((b = q('[data-ct-step]'))){ const d = new Date(ctMonth + '-01T00:00:00'); d.setMonth(d.getMonth() + +b.dataset.ctStep); ctMonth = toLocalISODate(d).slice(0, 7); ctDay = ctMonth === evMonthOf(today) ? today : ctMonth + '-01'; ctLoad(); }
  else if(q('[data-ct-today]')){ ctMonth = evMonthOf(today); ctDay = today; ctLoad(); }
  else if(q('[data-ct-flip]')){ ctGrid = !ctGrid; if(!ctGrid){ ctMonth = evMonthOf(today); ctDay = today; ctLoad(); } window.scrollTo({top: 0}); }
  else if(q('[data-ct-later]')) ctLater = true;
  else if(q('[data-ct-retry]')){ ctError = ''; ctLoad(true); }
  else if(q('[data-ct-add]')){ ctOpenSheet(null); return; }
  else if((b = q('[data-ct-edit]'))){ if(ctLook()) return; const ev = ctFind(b.dataset.ctEdit); if(ev) ctOpenSheet(ev); return; }
  else if((b = q('[data-ct-trial]'))){ if(typeof launchShowTab === 'function') launchShowTab('trials'); if(typeof trOpenTrial === 'function') trOpenTrial(b.dataset.ctTrial); return; }
  else if(q('[data-ct-settle]')){
    if(ctLook()) return;
    if(!(await hubConfirm({title: 'Is the talent schedule right?', body: 'Trainers start to see the Trainer Meeting on their own calendar. You can still change any date.', ok: 'It’s right'}))) return;
    const err = await ctPost('settled', {}, 'ctsettled');
    tcToast(err || 'The talent schedule is set');
    if(!err) ctLoad(true);
    return;
  }
  else return;
  ctRender();
  if(q('[data-cal-day]')){ const p = document.getElementById('ctDayPanel'); if(p && p.getBoundingClientRect().top > window.innerHeight - 160) p.scrollIntoView({behavior: 'smooth', block: 'center'}); }
});
document.addEventListener('keydown', e => { if(e.key === 'Escape' && ctSheet && !document.querySelector('.cf-scrim')) ctCloseSheet(); });
