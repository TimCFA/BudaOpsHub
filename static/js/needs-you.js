// Needs you (Tim, Dec 13 2026, from the outside design review: "5. Yes";
// he picked the mock-up, "Build it as mocked up"): one list of what is
// waiting on the person holding the phone, each row a tap to the exact
// place to fix it. Nothing new on Home (Tim, Dec 12 2026: "there is already
// too much clutter on the homepage"): the way in is a pill at the foot of
// Hub (Dec 19 2026; it was a card atop Hub) and a count on the bar's Hub tab (bottom-nav.js, nyCount / nyHubFoot).
//
// Nothing here is new data. Every row is something a page already knows:
//   - Home's own card for this person (right-now.js rnCardFor): its banner
//     and its lines that need someone (RN_NEEDS), the leaders' zones with
//     nobody on them, the orderers' hospitality order;
//   - the Admin Team's Forms inbox count (home-lines.js hlFormsWaiting) and
//     the Certification Reviews that passed, with changes to make (certification.js);
//   - Admin's counts (Points' To do; bottom-nav.js hubAdminCounts);
//   - the schedule requests waiting for an answer, for those who answer
//     them (schedule-requests.js, the Schedule page's own read).
// A row leaves the list the moment the page it comes from stops saying it.
// "Right now" is what's red; the rest is "Waiting on you". A shared store
// device (nobody signed in) has no list: it isn't anyone's.
const NY_EVERY = 20 * 1000;   // worked out again at most this often (the bar asks on every page change)
let nyCache = {key: '', at: 0, items: []};

function nyEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function nyWho(){
  if(typeof rnViewer !== 'function' || typeof rnCardFor !== 'function') return null;
  if(typeof hubLockedOut === 'function' && hubLockedOut()) return null;
  const v = rnViewer();
  const mgr = typeof launchManager !== 'undefined' && !!launchManager;
  return v && (v.name || mgr) ? v : null;
}
// What a Home line's go opens, in words: the row's small label.
const NY_PLACE = [
  [/^(spot|setups):(foh|boh)/, m => `Set Ups · ${m[2] === 'boh' ? 'Kitchen' : 'Front'}`],
  [/^breaks:(foh|boh)/, m => `Breaks · ${m[1] === 'boh' ? 'Kitchen' : 'Front'}`],
  [/^(my)?zone:/, () => 'Zone resets'],
  [/^huddle/, () => 'Huddle'],
  [/^forms/, () => 'Forms'],
  [/^week/, () => 'Your week'],
  [/^hospitality/, () => 'Hospitality Supplies'],
  [/^foodsafety/, () => 'Food Safety'],
  [/^timers/, () => 'Timers'],
  [/^prepboard/, () => 'Prep Board'],
  [/^waste/, () => 'Waste'],
  [/^trial/, () => 'Trials'],
  [/^tickets?/, () => 'Tasks'],
  [/^headcount/, () => 'Profiles']
];
function nyPlace(go, fallback){
  for(const [re, f] of NY_PLACE){ const m = re.exec(go || ''); if(m) return f(m); }
  return fallback || '';
}
function nyCap(s){ return typeof rnCap === 'function' ? rnCap(s) : s; }
// A Home line as a row: what it is, the words that matter, the rest.
function nyFromLine(r, card, now){
  const p = typeof rnParts === 'function' ? rnParts(r.text || '') : {kicker: '', value: r.text || '', detail: ''};
  const layout = typeof rnLayoutOf === 'function' ? rnLayoutOf(rnViewer()) : '';
  const item = typeof rnItemOf === 'function' ? rnItemOf(r, card) : '';
  const label = p.kicker || nyPlace(r.go, item && typeof rnItemLabel === 'function' ? rnItemLabel(item, layout) : '');
  // A count goes before the words ("2 FOH open spots"); a word or a time left is the row's tag ("Late", "2d").
  const count = /^\d+$/.test(r.n || ''), days = /^(\d+)d$/.exec(r.n || '');
  const tag = count || !r.n || /^\d+\/\d+$/.test(r.n) ? '' : days ? (days[1] === '1' ? 'In 1 day' : `In ${days[1]} days`) : r.n;
  const value = (count ? r.n + ' ' : '') + p.value;
  // A count with what's wrong after it ("16 FOH staffed for Lunch · 2 open spots"): what's wrong leads.
  const lead = /\d/.test(p.detail) && /^\d/.test(value);
  return {now, label, what: nyCap(lead ? p.detail : value), meta: lead ? value : p.detail || r.note || '', es: card.side === 'boh' ? r.es || '' : '', go: r.go, tag};
}
function nyItems(){
  const v = nyWho();
  if(!v) return [];
  const key = [v.role, v.name, typeof vaActive === 'function' && vaActive() ? 'as' : ''].join('|');
  if(nyCache.key === key && Date.now() - nyCache.at < NY_EVERY) return nyCache.items;
  let card;
  try{ card = rnCardFor(v, rnDay()); }catch(e){ return nyCache.key === key ? nyCache.items : []; }
  const out = [], seen = new Set();
  const add = it => { if(!it || !it.what || (it.go && seen.has(it.go))) return; if(it.go) seen.add(it.go); out.push(it); };
  const needs = typeof RN_NEEDS !== 'undefined' ? RN_NEEDS : ['bad', 'flag'];
  const f = card.first;
  // The banner, when it's something to do (red, or amber), not the Scoreboard or a hello.
  if(f && f.go && ['bad', 'flag', 'warn'].includes(f.tone) && !card.sideSwitch){
    // Its place as the label and its whole sentence as the words ("Set Ups · Front", "Nobody is on iPOS 1
    // for Lunch"), where both fit; else the banner's own label and big words.
    const place = nyPlace(f.go), said = String(f.text || '').replace(/\.$/, '');
    const whole = place && said && said.length <= 70;
    add({now: f.tone === 'bad', label: whole ? place : f.k || place, what: nyCap(whole ? said : f.big || said), meta: whole ? '' : f.sub || '', es: card.side === 'boh' ? f.es || '' : '', go: f.go, tag: ''});
  }
  (card.rows || []).forEach(r => {
    if(!r || !r.go) return;
    if(needs.includes(r.tone)){ add(nyFromLine(r, card, true)); return; }
    // A leader's zones with nobody on them (Zone Resets' leaders' view says the same in red).
    const nobody = !card.team && /^(my)?zone:/.test(r.go) ? /(\d+) with nobody/.exec(r.text || '') : null;
    if(nobody && Number(nobody[1])){
      const p = rnParts(r.text);
      add({now: true, label: 'Zone resets', what: `${nobody[1]} ${nobody[1] === '1' ? 'zone' : 'zones'} with nobody`, meta: p.detail.replace(/\s*·\s*\d+ with nobody/, ''), es: '', go: r.go, tag: ''});
      return;
    }
    // The orderers' hospitality order coming due, or asks waiting to be ordered.
    if(r.go === 'hospitality' && /^hospitality (order|asks? waiting)/.test(r.text || '')) add(nyFromLine(r, card, false));
  });
  // A leader's emergency change order, for those who order the change fund (change-fund.js).
  if(typeof chfNeedsYou === 'function') chfNeedsYou().forEach(add);
  // New on the PIN list and not set up yet, for those who keep New Hires (onboarding.js).
  if(typeof obNeedsYou === 'function') obNeedsYou().forEach(add);
  // Someone passed their Certification Review: their pay rate and the rest (certification.js).
  if(typeof crtNeedsYou === 'function') crtNeedsYou().forEach(add);
  // A trial's pre-work, evaluation or decision waiting on them (trial-path.js).
  if(typeof trNeedsYou === 'function') trNeedsYou().forEach(add);
  // A growth goal they coach coming due, or newly theirs (growth.js).
  if(typeof grNeedsYou === 'function') grNeedsYou().forEach(add);
  // Certification at the month's cutoff: a talk, an evaluation, the steps after (cert-watch.js).
  if(typeof cwNeedsYou === 'function') cwNeedsYou().forEach(add);
  // Directors: a Team Lead swapped who leads, or a part of a day has nobody (daypart-leads.js).
  if(typeof dlNeedsYou === 'function') dlNeedsYou().forEach(add);
  // A phone locked out after wrong PINs, and someone who keeps guessing (phone-locks.js).
  if(typeof lkNeedsYou === 'function') lkNeedsYou().forEach(add);
  // The Admin Team's Forms inbox.
  if(v.role === 'admin' && typeof hlFormsWaiting === 'function'){
    const n = hlFormsWaiting();
    if(n) add({now: false, label: 'Forms inbox', what: `${n} ${n === 1 ? 'request' : 'requests'} waiting`, meta: 'Start it, mark it waiting or done', go: 'forms', open: () => { if(typeof fmMode !== 'undefined') fmMode = 'inbox'; launchShowTab('forms'); }});
  }
  // Admin's own counts (Points' To do).
  if(typeof hubAdminCounts === 'function') hubAdminCounts().forEach(a => add({now: false, label: a.label, what: `${a.n} ${a.n === 1 ? 'person has' : 'people have'} a next step`, meta: a.about || '', go: 'admin:' + a.key, open: a.open}));
  // Schedule requests waiting for an answer, for those who answer them.
  if(typeof sdShown === 'function' && sdShown()){
    if(typeof sqTeamSync === 'function') try{ sqTeamSync(); }catch(e){ /* the Schedule page asks again */ }
    const n = typeof sqReq !== 'undefined' && sqReq ? sqReq.count : typeof sqMine !== 'undefined' && sqMine && sqMine.answer ? sqMine.answer : 0;
    if(n) add({now: false, label: 'Schedule · Requests', what: `${n} ${n === 1 ? 'request' : 'requests'} to answer`, meta: 'Shift changes, time off and availability', go: 'sqrequests', open: () => { if(typeof sqOpenRequests === 'function') sqOpenRequests(); }});
  }
  nyCache = {key, at: Date.now(), items: out};
  return out;
}
function nyCount(){ try{ return nyItems().length; }catch(e){ return 0; } }
window.nyCount = nyCount;

// On Hub, a small pill at the foot beside Manage, only while something waits
// (Tim, Dec 19 2026: "let's get rid of the needs you card at the top"). The
// count on the bar's Hub tab and the sidebar's line stay the ways in.
function nyHubFoot(){
  const items = nyItems();
  if(!items.length) return '';
  const bad = items.some(i => i.now);
  return `<button type="button" class="hub-ft ny-ft${bad ? ' is-bad' : ''}" data-ny-open>${nyIcon('alert', 17)}<span>Needs you</span><span class="ny-ft-n">${items.length}</span></button>`;
}
window.nyHubFoot = nyHubFoot;

const NY_ICONS = {
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'
};
function nyIcon(k, s){
  if(typeof hubIcon === 'function' && !NY_ICONS[k]) return hubIcon(k, s);
  return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${NY_ICONS[k] || ''}</svg>`;
}
// Which Hub icon a row wears, by where it goes.
function nyIconFor(go){
  const g = go || '';
  if(/^(spot|setups|lead:)/.test(g)) return 'positions';
  if(/^breaks/.test(g)) return 'schedule';
  if(/^(my)?zone/.test(g)) return 'zonereset';
  if(g === 'sqrequests') return 'builder';
  if(/^trial/.test(g)) return 'trials';
  if(/^(growth|cert:)/.test(g)) return 'talent';
  if(/^signin/.test(g)) return 'alert';
  if(/^admin:/.test(g)) return g.slice(6);
  const k = g.split(':')[0];
  return k === 'week' ? 'calendar' : k === 'tickets' || k === 'ticket' ? 'tasks' : k;
}
function nyRowHtml(it, i){
  const tag = it.tag || (it.now ? 'Now' : 'Waiting');
  // A row with its own buttons (`acts`) is answered right here.
  if(it.acts) return `<div class="ny-row is-acts${it.now ? ' is-now' : ''}"><span class="hub-ic">${nyIcon(nyIconFor(it.go), 18)}</span><span class="ny-tx"><span class="ny-lb">${nyEsc(it.label)}</span><span class="ny-what">${nyEsc(it.what)}</span><span class="ny-meta">${nyEsc(it.meta)}</span><span class="ny-acts">${it.acts.map((a, j) => `<button type="button" data-ny-act="${i}:${j}">${nyEsc(a.label)}</button>`).join('')}</span></span></div>`;
  return `<button type="button" class="ny-row${it.now ? ' is-now' : ''}" data-ny-go="${i}"><span class="hub-ic">${nyIcon(nyIconFor(it.go), 18)}</span><span class="ny-tx"><span class="ny-lb">${nyEsc(it.label)}</span><span class="ny-what">${nyEsc(it.what)}</span>${it.es ? `<span class="ny-es" lang="es">${nyEsc(it.es)}</span>` : ''}<span class="ny-meta"><span class="ny-tag${it.now ? ' is-now' : ''}">${nyEsc(tag)}</span>${nyEsc(it.meta)}</span></span><span class="hub-chev" aria-hidden="true">${nyIcon('chev', 16)}</span></button>`;
}
let nyShown = [];
function renderNeedsYou(){
  const root = document.getElementById('needsyouRoot');
  if(!root) return;
  nyCache.at = 0;   // the page always draws what's true now
  const items = nyShown = nyItems();
  const now = items.filter(i => i.now), later = items.filter(i => !i.now);
  const sub = !nyWho() ? 'Sign in by name to see what is waiting on you.'
    : items.length ? `${items.length} ${items.length === 1 ? 'thing' : 'things'}${now.length ? ' · ' + now.length + ' right now' : ' waiting on you'}` : '';
  const kitchen = typeof hubKitchenSide === 'function' && hubKitchenSide();
  const group = (title, es, list) => list.length ? `<h3 class="hub-h">${title}${kitchen ? ` <i>${es}</i>` : ''}</h3><div class="hub-card ny-card">${list.map(it => nyRowHtml(it, items.indexOf(it))).join('')}</div>` : '';
  root.innerHTML = `<div class="hub-head"><h2 class="hub-title">Needs you${kitchen ? ' <span>Te necesitan</span>' : ''}</h2></div>
    ${sub ? `<p class="talent-sub">${nyEsc(sub)}</p>` : ''}
    ${group('Right now', 'Ahora', now)}${group('Waiting on you', 'Te esperan', later)}
    ${nyWho() && !items.length ? `<div class="ny-clear">${nyIcon('check', 22)}<span><b>Nothing needs you right now.</b> Anything that comes up shows here and on the Hub tab.</span></div>` : ''}
    ${items.length ? '<p class="ny-note">A row leaves the list once it’s done. Each one opens where it gets fixed.</p>' : ''}`;
}
window.renderNeedsYou = renderNeedsYou;

document.addEventListener('click', e => {
  if(e.target.closest('[data-ny-open]')){ launchShowTab('needsyou'); window.scrollTo(0, 0); return; }
  const act = e.target.closest('#needsyouRoot [data-ny-act]');
  if(act){
    const [i, j] = act.dataset.nyAct.split(':').map(Number), a = nyShown[i] && nyShown[i].acts && nyShown[i].acts[j];
    if(a){ nyCache.at = 0; a.run(); }
    return;
  }
  const b = e.target.closest('#needsyouRoot [data-ny-go]');
  if(!b) return;
  const it = nyShown[Number(b.dataset.nyGo)];
  if(!it) return;
  nyCache.at = 0;
  if(it.open) it.open();
  else if(typeof rnGo === 'function') rnGo(it.go);
});
// The count on the Hub tab keeps up with the floor: once a minute, the same
// minute Home redraws on.
function nyRedraw(){
  nyCache.at = 0;
  if(typeof bnavSync === 'function') bnavSync();
  const v = document.getElementById('needsyouView');
  if(v && v.classList.contains('active')) renderNeedsYou();
}
setInterval(nyRedraw, 60 * 1000);
