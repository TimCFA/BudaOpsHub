// ===== PROFILES (Tim, Dec 3 2026) =====
// "the Our Team page ... should just turn into a Profiles page and include
// deep dives on every single team member. I'm hoping we can just consolidate
// a bunch of different things into this one page." He saw the mock-up
// (made-up names) and said it "looks pretty good"; Team Leads see Overview
// and Growth ("yes team leads can see that").
//
// One page, /talent/profiles (the old Our Team view, `headcount`), drawn in
// #headcountRoot so Our Team's own forms (the profile form, the PIN, level,
// PTO, uniform credit, departures, the spreadsheet import, the export) keep
// working as they are (headcount.js, team-extras.js).
//
//   People   the list: find someone, filters, one tag a row (leaving, a
//            permit expired, in a trial, new, a birthday...). Directors and
//            the Admin Team also get a red banner for what needs someone.
//   Team     directors and the Admin Team: what Our Team was (headcount,
//            departures, uniform credit to approve, PTO, missing PINs) and
//            the spreadsheets (import birthdays and hire dates, export).
//   A profile, in three tabs:
//     Overview  tiles (PEA, trial or next level, attendance, badges), the
//               next-level steps, this week, and on your own: your stuff
//               (tasks, permit, PTO, uniforms) and your career goals
//     Growth    PEA by position, the trial, a new hire's first 60 days,
//               badges, and a leader's roles and focus
//     Record    directors and the Admin Team: attendance and points, the
//               profile form (permit, hire date, birthday, notes, PIN), level,
//               PTO and uniform credit, leadership notes
//
// Who sees what (the server sends only that: team_extras.py /api/profiles):
//   Team Members and Trainers  their own profile, no list, no Record
//   Team Leads                 the list of Team Members and Trainers, and
//                              their Overview and Growth: no birthday,
//                              permit, PTO, points, notes or goals
//   Directors, the Admin Team, the manager PIN   everyone, everything
// The name at the top opens a short menu now (me-page.js; Tim: "It should
// be very minimal information listed when you click on your name"); "My
// profile" in it opens your own here. A kitchen team member's own profile
// carries Spanish (the glossary), as the Me page did.

let pfList = null, pfListAt = 0, pfListLoading = false, pfListErr = '';
let pfView = 'people';      // people | tenure (tenure.js) | team (directors and the Admin Team)
let pfFilter = 'all';
let pfQuery = '';
let pfOpen = '';            // the profile open ('' = the list)
let pfTab = 'overview';
let pfData = null, pfDataFor = '', pfErr = '';
let pfBadges = null, pfRo = null, pfTickets = null, pfTrial = null;
let pfTrials = null, pfTrialsAt = 0;
let pfBusy = false, pfGoalsEdit = false;
const PF_FRESH_MS = 60 * 1000;
const PF_NEW_DAYS = 60;
const PF_WIDE = window.matchMedia ? window.matchMedia('(min-width: 960px)') : {matches: false};
const PF_LEAD_LEVELS = ['lead', 'cert_lead', 'director', 'cert_director', 'executive', 'cert_executive', 'operator'];

const pfH = s => typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s);
const PF_ICON = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  back: '<path d="M15 6l-6 6 6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  cert: '<path d="M4 4h16v11H4z"/><path d="M8 8h8M8 11h4"/>',
  pto: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  shirt: '<path d="M8 3.5L3 6.5l2 4.5 3-1.2V21h8V9.8l3 1.2 2-4.5-5-3c-.6 1.5-2.1 2.4-4 2.4S8.6 5 8 3.5z"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  leave: '<path d="M10 20H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h5"/><path d="M15 16l4-4-4-4M19 12H9"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'
};
const pfSvg = (k, s) => `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PF_ICON[k]}</svg>`;

// ----- who -----
function pfMyName(){ return typeof siIdentity !== 'undefined' && siIdentity && siIdentity.name ? siIdentity.name : ''; }
function pfFull(){ return typeof hcAllowed === 'function' && hcAllowed(); }               // directors, the Admin Team, the manager PIN
function pfLeadUp(){ return pfFull() || (typeof siLeadOrUp === 'function' && siLeadOrUp()); }
function pfMayList(){ return pfLeadUp(); }
// A Talent Leader (sign-in.js siAreaLead; Tim, Dec 11 2026): everyone but
// directors and the Admin Team, with a Team Lead's Overview and Growth, and
// New Hires beside them. Records stay with directors and the Admin Team.
function pfTalent(){ return !pfFull() && typeof siAreaLead === 'function' && siAreaLead('talent'); }
function pfAllowed(){ return pfLeadUp() || !!pfMyName(); }                                 // everyone signed in by name: their own
const pfKey = n => typeof hcKey === 'function' ? hcKey(n) : String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
const pfSame = (a, b) => pfKey(a) === pfKey(b) || (typeof rnSame === 'function' && rnSame(a, b));
const pfIsMine = name => !!pfMyName() && pfSame(name, pfMyName());

// ----- loading -----
async function pfGet(url){
  const res = await fetch(`${API_BASE}${url}`, {credentials: 'same-origin', cache: 'no-store'});
  const d = await res.json().catch(() => ({}));
  if(!res.ok){ const e = new Error(d.error || 'Couldn’t reach the server. Try again.'); e.status = res.status; throw e; }
  return d;
}
async function pfLoadList(force){
  if(!pfMayList() || pfListLoading) return;
  if(!force && pfList && Date.now() - pfListAt < PF_FRESH_MS) return;
  pfListLoading = true;
  try { pfList = await pfGet('/api/profiles'); pfListAt = Date.now(); pfListErr = ''; }
  catch(e){ pfListErr = e.message; }
  finally { pfListLoading = false; }
  pfRenderIfShown();
}
async function pfLoadTrials(force){
  if(!(pfLeadUp() || (typeof vaActive === 'function' && vaActive())) || (!force && pfTrials && Date.now() - pfTrialsAt < PF_FRESH_MS)) return;
  pfTrialsAt = Date.now();
  try { const d = await pfGet('/api/trials'); pfTrials = Array.isArray(d.trials) ? d.trials : []; }
  catch(e){ pfTrials = pfTrials || []; }
  pfRenderIfShown();
}
// One profile: the server's page for them, then their badges, attendance,
// trial and (on your own) the tasks waiting on you.
// View as (view-as.js): the /api/me/ answers would be Tim's own, so the
// person being viewed is read by name, as a director may.
async function pfLoadPerson(name){
  const mine = pfIsMine(name) && !(typeof vaActive === 'function' && vaActive());
  pfData = null; pfDataFor = name; pfErr = ''; pfBadges = null; pfRo = null; pfTickets = null; pfTrial = null; pfGoalsEdit = false;
  pfRender();
  try{
    const d = await pfGet(mine ? '/api/me/page' : `/api/profiles/person?name=${encodeURIComponent(name)}`);
    if(pfDataFor !== name) return;
    if(mine && !d.name) throw new Error('Sign in as yourself (your clock-in PIN) to see your profile.');
    pfData = d;
  }catch(e){
    if(pfDataFor === name) pfErr = e.message;
  }
  pfRender();
  if(!pfData) return;
  const who = pfData.name;
  if(typeof grCardLoad === 'function') grCardLoad(who);      // their growth goal (growth.js)
  pfGet(mine ? '/api/me/badges' : `/api/team/badges?name=${encodeURIComponent(who)}`)
    .then(b => { if(pfDataFor === name){ pfBadges = b && Array.isArray(b.badges) ? b : false; pfRender(); }
      if(mine && b && Array.isArray(b.badges)){ try{ localStorage.setItem(typeof MP_BADGES_SEEN !== 'undefined' ? MP_BADGES_SEEN : 'hubBadgesSeen', String(Date.now())); }catch(e){ /* private mode */ } } })
    .catch(() => { if(pfDataFor === name){ pfBadges = false; pfRender(); } });
  if(pfLeadUp() && typeof roFetchRange === 'function' && typeof isoAddDays === 'function'){
    roFetchRange(isoAddDays(today, -89), today, `&name=${encodeURIComponent(who)}`).then(r => {
      if(pfDataFor !== name) return;
      pfRo = r && Array.isArray(r.records) ? r : false;
      pfRender();
    });
  }
  if(pfLeadUp() || (typeof vaActive === 'function' && vaActive())) pfLoadTrials(false).then(() => { if(pfDataFor === name){ pfTrial = pfTrialOf(who); pfRender(); } });
  else if(mine) pfGet('/api/trials/mine').then(t => { if(pfDataFor === name){ pfTrial = t && t.trial ? t.trial : null; pfRender(); } }).catch(() => {});
  if(mine && pfTasksShown()) pfGet('/api/pass/count').then(j => { if(pfDataFor === name){ pfTickets = j.count || 0; pfRender(); } }).catch(() => {});
}
function pfTrialOf(name){ return (pfTrials || []).find(t => pfSame(t.name, name)) || null; }

// ----- opening -----
function pfActivate(){
  pfFromAddress();
  if(pfMayList()) pfLoadList(false);
  if(pfLeadUp()) pfLoadTrials(false);
  if(!pfMayList() && pfMyName()) pfOpen = pfMyName();
  if(pfOpen && pfDataFor !== pfOpen) pfLoadPerson(pfOpen);
  else pfRender();
}
// Your own profile, from the name menu and Home's "mine" lines.
function pfOpenMine(tab){
  const me = pfMyName();
  if(!me){ if(typeof siOpen === 'function') siOpen(); return; }
  pfOpenProfile(me, tab || 'overview');
}
// tab: overview | growth | record, or a part of one ("growth-badges").
function pfOpenProfile(name, tab){
  const [t, part] = String(tab || 'overview').split('-');
  pfOpen = name; pfTab = t; pfScroll = part || ''; pfView = 'people';
  if(typeof hcProfile !== 'undefined') hcProfile = null;
  if(typeof hcPinFor !== 'undefined') hcPinFor = null;
  const here = pfOnPage();
  if(!here){
    pfPending = true;
    if(typeof launchShowTab === 'function') launchShowTab('headcount');
    pfPending = false;
  }
  pfAddress(name, 'push');
  if(pfDataFor !== name || !pfData) pfLoadPerson(name); else pfRender();
  if(!(here && PF_WIDE.matches)) window.scrollTo(0, 0);   // on a computer the list stays where it was
}
let pfPending = false;
let pfScroll = '';          // a part of the tab to scroll to once it's drawn
function pfBack(){
  if(location.hash && history.state && history.state.view === 'headcount') history.back();
  else { pfOpen = ''; pfAddress('', 'replace'); pfRender(); }
  window.scrollTo(0, 0);
}

// ----- the address: /talent/profiles#<name> opens one, a step back undoes -----
function pfOnPage(){ const v = document.getElementById('headcountView'); return !!(v && v.classList.contains('active')); }
function pfAddress(name, how){
  if(!window.history || !history.pushState || !pfOnPage()) return;
  if(typeof PL_PATHS !== 'undefined' && location.pathname.replace(/\/+$/, '') !== PL_PATHS.headcount) return;
  const hash = name && pfMayList() ? '#' + encodeURIComponent(name) : '';
  if(location.hash === hash) return;
  history[how === 'push' ? 'pushState' : 'replaceState']({view: 'headcount'}, '', location.pathname + location.search + hash);
}
function pfFromAddress(){
  if(pfPending) return;
  if(typeof PL_PATHS !== 'undefined' && location.pathname.replace(/\/+$/, '') !== PL_PATHS.headcount) return;
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)); } catch(e){ h = ''; }
  if(h === PF_TENURE_HASH){ pfView = 'tenure'; pfOpen = ''; return; }
  if(pfView === 'tenure') pfView = 'people';
  pfOpen = h;
}
// Tenure (tenure.js; Tim, Dec 9 2026): /talent/profiles#tenure, and the
// Tenure row on Talent. Team Leads and up, the list's own rule.
const PF_TENURE_HASH = 'tenure';
function pfTenureShown(){ return pfMayList() && typeof tnHtml === 'function'; }
function pfShowTenure(){
  if(!pfTenureShown()) return;
  pfOpen = ''; pfView = 'tenure';
  const here = pfOnPage();
  if(!here){
    pfPending = true;
    if(typeof launchShowTab === 'function') launchShowTab('headcount');
    pfPending = false;
  }
  pfTenureAddress(here ? 'push' : 'replace');   // from Talent: one step back returns there
  pfLoadList(false);
  pfRender();
  window.scrollTo(0, 0);
}
function pfTenureAddress(how){
  if(!window.history || !history.pushState || !pfOnPage()) return;
  if(typeof PL_PATHS !== 'undefined' && location.pathname.replace(/\/+$/, '') !== PL_PATHS.headcount) return;
  const hash = pfView === 'tenure' ? '#' + PF_TENURE_HASH : '';
  if(location.hash === hash) return;
  history[how === 'push' ? 'pushState' : 'replaceState']({view: 'headcount'}, '', location.pathname + location.search + hash);
}
window.addEventListener('popstate', () => {
  if(!pfOnPage()) return;
  pfFromAddress();
  if(!pfMayList() && pfMyName()) pfOpen = pfMyName();
  if(pfOpen && pfDataFor !== pfOpen) pfLoadPerson(pfOpen); else pfRender();
});

// ----- the list -----
// Which side someone works, from the rosters this phone holds.
let pfSideMap = null, pfSideAt = 0;
function pfSides(){
  if(pfSideMap && Date.now() - pfSideAt < PF_FRESH_MS) return pfSideMap;
  const counts = {};
  [['foh', typeof fohRoster !== 'undefined' ? fohRoster : {}], ['boh', typeof bohRoster !== 'undefined' ? bohRoster : {}]].forEach(([side, src]) => {
    Object.values(src || {}).forEach(day => (Array.isArray(day) ? day : []).forEach(p => {
      if(!p || !p.name) return;
      const k = pfKey(p.name);
      (counts[k] = counts[k] || {name: p.name, foh: 0, boh: 0})[side]++;
    }));
  });
  pfSideMap = counts; pfSideAt = Date.now();
  return counts;
}
function pfSideOf(name){
  const m = pfSides();
  const c = m[pfKey(name)] || Object.values(m).find(x => typeof rnSame === 'function' && rnSame(x.name, name));
  if(!c) return '';
  return c.boh > c.foh ? 'boh' : 'foh';
}
const PF_SIDE = {foh: 'Front', boh: 'Kitchen'};
function pfDayOf(hireDate){
  if(!hireDate || hireDate > today) return null;
  return Math.round((new Date(today + 'T12:00:00') - new Date(hireDate + 'T12:00:00')) / 86400000) + 1;
}
// Their training day, from their first shift, as New Hires, Set Ups and Home
// count it (new-hires.js; their own page brings their own). 0 is new with no
// day known yet; null is not a new hire, or done training.
function pfTrainDay(name, hireDate){
  const own = pfData && pfSame(pfData.name, name) ? pfData.training : null;
  if(own && own.off) return null;
  if(own && own.day > 0) return own.day;
  if(typeof nhRecent !== 'undefined' && nhRecent){
    if(nhOff(name)) return null;
    const p = nhInList(nhRecent.people, name);
    if(p) return p.day;
  }
  const since = pfDayOf(hireDate);
  return since !== null && since <= PF_NEW_DAYS ? 0 : null;
}
function pfWithUs(hireDate){
  const day = pfDayOf(hireDate);
  if(day === null) return '';
  if(day <= PF_NEW_DAYS) return `${day} day${day === 1 ? '' : 's'}`;   // never "Day 12": that is a training day
  return typeof hcYearsMonths === 'function' ? hcYearsMonths(hireDate) : '';
}
function pfIsLeader(p){ return ['lead', 'admin', 'director'].includes(p.role) || PF_LEAD_LEVELS.includes(p.level) || p.director; }

// The one tag a row wears: what most needs knowing.
function pfTag(p){
  const prof = pfFull() && typeof hcProfileFor === 'function' ? hcProfileFor(p.name) : null;
  const marks = pfFull() && typeof hcMarks === 'function' ? hcMarks(prof || {name: p.name}) : [];
  const mark = cls => marks.find(m => m[1] === cls);
  const leaving = mark('is-leaving');
  if(leaving) return ['bad', leaving[2]];
  if(mark('is-expired')) return ['bad', 'Permit expired'];
  const t = pfTrialOf(p.name);
  if(t){
    const kind = {member: 'Member', trainer: 'Trainer', lead: 'Team Lead'}[t.kind] || 'Trainer';
    return ['quiet', t.begun === false ? `${kind} trial · getting ready` : `${kind} trial · Day ${Math.max(1, Math.min(t.day, t.length))}`];
  }
  const day = pfTrainDay(p.name, p.hireDate);
  if(day !== null) return ['quiet', day ? `New · Day ${day}` : 'New'];
  if(mark('is-soon')) return ['warn', 'Permit due'];
  const bday = mark('is-bday');
  if(bday) return ['warn', bday[2]];
  if(mark('is-anniv')) return ['quiet', 'Anniversary'];
  return null;
}
function pfNeedsSomething(p){
  const tag = pfTag(p);
  return !!tag && (tag[0] === 'bad' || tag[1] === 'Permit due');
}
const PF_FILTERS = [
  ['all', 'Everyone'], ['foh', 'Front'], ['boh', 'Kitchen'], ['leaders', 'Leaders', 'full'],
  ['new', 'New hires'], ['trial', 'In a trial'], ['needs', 'Needs something', 'full']
];
function pfPeople(){
  const list = ((pfList && pfList.people) || []).filter(p => !(typeof teamHasLeft === 'function' && teamHasLeft(p.name)));
  return list.map(p => ({...p, side: pfSideOf(p.name)}));
}
function pfFiltered(people){
  switch(pfFilter){
    case 'foh': case 'boh': return people.filter(p => p.side === pfFilter);
    case 'leaders': return people.filter(pfIsLeader);
    case 'new': return people.filter(p => pfTrainDay(p.name, p.hireDate) !== null);
    case 'trial': return people.filter(p => !!pfTrialOf(p.name));
    case 'needs': return people.filter(pfNeedsSomething);
    default: return people;
  }
}
function pfRowHtml(p, selected){
  const tag = pfTag(p);
  const meta = [p.levelLabel || (typeof HC_ROLE_LABELS !== 'undefined' ? HC_ROLE_LABELS[p.role] : '') || '', PF_SIDE[p.side] || '', pfWithUs(p.hireDate)].filter(Boolean).join(' · ');
  return `<button type="button" class="pf-row${selected ? ' is-sel' : ''}" data-pf-open="${pfH(p.name)}" data-pf-find="${pfH(pfKey(p.name))}">
      <span class="pf-ini">${pfH(typeof rnInitials === 'function' ? rnInitials(p.name) : p.name.slice(0, 2))}</span>
      <span class="pf-grow"><span class="pf-name">${pfH(p.name)}${typeof crtStars === 'function' ? crtStars(p.level) : ''}</span><span class="pf-meta">${pfH(meta)}</span></span>
      ${tag ? `<span class="pf-pill is-${tag[0]}">${pfH(tag[1])}</span>` : ''}
      <span class="pf-chev">${pfSvg('chev')}</span>
    </button>`;
}
// What needs someone, for directors and the Admin Team: on Team.
function pfNeeds(){
  if(!pfFull()) return [];
  const out = [];
  const s = typeof hcSummary === 'function' ? hcSummary() : null;
  const people = pfPeople();
  const expired = people.filter(p => { const t = pfTag(p); return t && t[1] === 'Permit expired'; });
  if(expired.length) out.push(expired.length === 1 ? `${expired[0].name.split(' ')[0]}'s food handler permit expired` : `${expired.length} food handler permits expired`);
  if(s && s.pending.length) out.push(`${s.pending.length} departure${s.pending.length === 1 ? '' : 's'} to explain`);
  const credit = typeof apData !== 'undefined' && apData && apData.pending ? apData.pending.length : 0;
  if(credit) out.push(`${credit} uniform credit request${credit === 1 ? '' : 's'} to approve`);
  return out;
}
function pfListHtml(){
  if(!pfList) return `<p class="pf-note">${pfListErr ? `${pfH(pfListErr)} <button type="button" class="ld-link" data-pf-retry>Try again</button>` : 'Loading…'}</p>`;
  const people = pfPeople();
  const shown = pfFiltered(people);
  const needs = pfNeeds();
  const chips = PF_FILTERS.filter(f => !f[2] || pfFull())
    .filter(f => f[0] !== 'trial' || people.some(p => pfTrialOf(p.name)))
    .map(([k, label]) => `<button type="button" class="pf-chip${pfFilter === k ? ' is-on' : ''}" aria-pressed="${pfFilter === k}" data-pf-filter="${k}">${pfH(label)}${k === 'all' ? ` · ${people.length}` : ''}</button>`).join('');
  return `
    <label class="pf-find">${pfSvg('search')}<input type="search" id="pfFind" placeholder="Find someone" aria-label="Find someone" autocomplete="off" value="${pfH(pfQuery)}"></label>
    <div class="pf-chips" role="group" aria-label="Show">${chips}</div>
    ${needs.length ? `<button type="button" class="pf-banner is-red" data-pf-view="team"><span class="pf-lab">Needs someone</span><span class="pf-big">${needs.length === 1 ? '1 thing' : `${needs.length} things`} on the team</span><span class="pf-det">${pfH(needs.join(' · '))}</span></button>` : ''}
    <section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">A to Z</span><small>${pfList.scope === 'team' ? 'Team Members and Trainers' : pfList.scope === 'talent' ? `${people.length}, directors and the Admin Team aside` : `${people.length} on the team`}</small></div>
      <div class="pf-list">${shown.map(p => pfRowHtml(p, pfSame(p.name, pfOpen))).join('') || '<p class="pf-note pf-pad">Nobody here.</p>'}</div>
    </section>`;
}

// ----- Team: what Our Team was, for directors and the Admin Team -----
function pfTeamHtml(){
  const sheets = `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">Add and bring in</span><small>directors and the Admin Team</small></div>
      <div class="pf-line"><span class="pf-ico">${pfSvg('upload')}</span><span class="pf-grow"><span class="pf-v">Import birthdays and hire dates</span><span class="pf-m">An Excel or CSV file with a name column, and a birthday, hire date or permit column. You check every change before it saves.</span></span><button type="button" class="pf-btn" data-hc-import>Choose file</button></div>
      <div class="pf-line"><span class="pf-ico">${pfSvg('download')}</span><span class="pf-grow"><span class="pf-v">Export team list</span><span class="pf-m">Name, job level, hub role, hire date, time with us (CSV)</span></span><button type="button" class="pf-btn" data-hc-export>Download</button></div>
      <div class="pf-line"><span class="pf-ico">${pfSvg('plus')}</span><span class="pf-grow"><span class="pf-v">Add a team member</span><span class="pf-m">Someone just hired: name, clock-in PIN, role and hire date. No PIN report needed.</span></span><button type="button" class="pf-btn" data-hc-add>Add</button></div>
      <input type="file" id="hcImportFile" accept=".xlsx,.csv" hidden>
    </section>`;
  return `${sheets}${pfMissingHtml()}${typeof hcTeamPageHtml === 'function' ? hcTeamPageHtml() : ''}`;
}
// Who has no hire date or no birthday yet, from what Our Team has.
function pfMissingHtml(){
  if(typeof hcData === 'undefined' || !hcData || !pfList) return '';
  const people = pfPeople();
  const noHire = people.filter(p => !(hcProfileFor(p.name) || {}).hireDate);
  const noBday = people.filter(p => !(hcProfileFor(p.name) || {}).birthday);
  if(!noHire.length && !noBday.length) return '';
  const line = (list, label, why) => list.length ? `<details class="pf-more"><summary><span class="pf-v">${list.length} with no ${label}</span><span class="pf-m">${why}</span></summary>
      <div class="pf-list">${list.map(p => pfRowHtml(p, false)).join('')}</div></details>` : '';
  return `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">Missing dates</span><small>tap someone to fill them in</small></div>
      ${line(noHire, 'hire date', 'New Hires counts from their first shift until one is set')}
      ${line(noBday, 'birthday', 'Needed to know who’s under 18')}
    </section>`;
}

// ----- a profile -----
function pfOwnBoh(){ return pfData && pfIsMine(pfData.name) && pfSideOf(pfData.name) === 'boh'; }
const pfEs = en => pfOwnBoh() && typeof esLine === 'function' ? esLine(en) : '';
function pfTabs(){
  // Named for what is in them (Tim, Dec 18 2026: not "Growth" and "Record").
  const tabs = [['overview', 'Overview'], ['growth', 'PEAs & training']];
  if(pfFull()) tabs.push(['record', 'HR file']);
  return tabs;
}
// No "Today" and no week here (Tim, Dec 18 2026): Profiles is the deep dive
// the support team runs the restaurant on from off site, not today's floor.
// Where someone works today is Set Ups' and the Schedule's.
function pfHeroHtml(d){
  const side = pfSideOf(d.name);
  const roleLabel = typeof acRoleLabel === 'function' ? acRoleLabel(d.role) : '';
  const lv = [d.levelLabel || roleLabel, side === 'boh' ? 'Kitchen' : side === 'foh' ? 'Front of house' : ''].filter(Boolean).join(' · ');
  return `<section class="pf-hero">
      <div class="pf-who"><span class="pf-ini is-big">${pfH(typeof rnInitials === 'function' ? rnInitials(d.name) : '')}</span>
        <div><span class="pf-kicker">${pfIsMine(d.name) ? 'My profile' : 'Profile'}${pfEs(pfIsMine(d.name) ? 'My profile' : 'Profile')}</span><h2 class="pf-h2">${pfH(d.name)}${typeof crtStars === 'function' ? crtStars(d.level) : ''}</h2><p class="pf-lv">${pfH(lv)}</p></div></div>
    </section>`;
}
function pfPeaAvg(d){
  const pos = (d.pea && d.pea.positions) || [];
  if(!pos.length) return null;
  return {avg: pos.reduce((s, p) => s + Number(p.avg || 0), 0) / pos.length, n: pos.length, crushing: pos.filter(p => p.tier === 'crushing').length};
}
function pfRoTotal(){
  if(!pfRo || !Array.isArray(pfRo.people)) return null;
  const p = pfRo.people[0];
  if(!p) return 0;
  return (typeof RO_ATTENDANCE !== 'undefined' ? RO_ATTENDANCE : ['callin', 'noshow', 'leftearly', 'senthome']).reduce((s, k) => s + (p.counts[k] || 0), 0);
}
function pfTile(n, label, go, tone, small, words){
  return `<button type="button" class="pf-tile${tone ? ' is-' + tone : ''}${words ? ' is-words' : ''}" ${go ? `data-pf-tab="${go}"` : 'disabled'}><span class="pf-n">${n}${small ? ` <small>${pfH(small)}</small>` : ''}</span><span class="pf-tl">${label}</span></button>`;
}
// At a glance (Tim, Dec 18 2026): the admin facts the support team runs the
// restaurant on from off site: their position (which says certified or not),
// how long they've been with us, anything expiring soon, and their time and
// attendance points this quarter. PEAs, the trial and the steps to their next
// level live on PEAs & training; badges are a point of pride, not an admin
// fact, so they stay there too.
function pfTilesHtml(d){
  const tiles = [];
  const roleLabel = typeof acRoleLabel === 'function' ? acRoleLabel(d.role) : '';
  const pos = d.levelLabel || roleLabel;
  if(pos) tiles.push(pfTile(pfH(pos), `Position${pfEs('Position')}`, d.next ? 'growth-next' : null, String(d.level || '').startsWith('cert_') ? 'good' : '', '', true));
  const day = pfDayOf(d.hireDate);
  tiles.push(day !== null
    ? pfTile(pfH(pfWithUs(d.hireDate)), pfH(`Hired ${mpDateSafe(d.hireDate)}`) + pfEs('With us'), pfFull() ? 'record' : null, '', '', true)
    : pfTile('–', `No hire date yet${pfEs('No hire date yet')}`, pfFull() ? 'record' : null));
  const permit = pfPermitTile(d);
  if(permit) tiles.push(permit);
  // Attendance points in place of Off the roster (Tim, Dec 18 2026).
  const pts = pfPointsTile(d);
  if(pts) tiles.push(pts);
  return `<section class="pf-card"><div class="pf-hd"><span class="pf-eyebrow">At a glance</span></div><div class="pf-tiles">${tiles.join('')}</div></section>`;
}
// Time and attendance points this quarter, from Admin → Points: your own
// (/api/me/points, my-points.js), or anyone's for directors and the Admin
// Team from the points they already hold (ptScored). Never a Team Lead's view
// of someone else: points stay with directors and the Admin Team.
function pfPointsTile(d){
  const label = pfH('Attendance points · this quarter') + pfEs('Your points');
  let total = null;
  if(pfIsMine(d.name) && typeof mptScored === 'function'){
    if(typeof mptData === 'undefined' || !mptData){
      const asked = typeof mptAsked !== 'undefined' && mptAsked;   // asked and nothing came: no tile
      if(typeof mptLoad === 'function') mptLoad();
      return asked ? '' : pfTile('…', label, null);
    }
    total = mptScored().total;
    return pfTile(String(total), label, null, total ? 'warn' : 'good').replace('class="pf-tile', 'data-pf-go="points" class="pf-tile').replace(' disabled', '');
  }
  if(!pfFull() || typeof ptScored !== 'function' || typeof pointsRecords === 'undefined' || !pointsRecords) return '';
  try { const sc = ptScored()[ptKeyFor(d.name)]; total = sc ? sc.score.total : 0; } catch(e){ return ''; }
  return pfTile(String(total), label, 'record', total ? 'warn' : 'good');
}
// The food handler permit: only where the profile carries it (your own, and
// directors and the Admin Team), red once expired, amber inside 30 days.
function pfPermitTile(d){
  if(!(pfIsMine(d.name) || pfFull())) return '';
  const go = pfFull() ? 'record' : null;
  const label = `Food handler permit${pfEs('Food handler permit')}`;
  if(!d.permitExpires) return pfTile('Not on file', label, go, 'warn', '', true);
  const days = Math.round((new Date(d.permitExpires + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
  if(days < 0) return pfTile('Expired', pfH(`Food handler permit · ${mpDateSafe(d.permitExpires)}`), go, 'bad', '', true);
  if(days <= 30) return pfTile(`${days} day${days === 1 ? '' : 's'}`, pfH(`Food handler permit expires ${mpDateSafe(d.permitExpires)}`), go, 'warn', '', true);
  return pfTile('Current', pfH(`Food handler permit · to ${mpDateSafe(d.permitExpires)}`), go, 'good', '', true);
}
// The PEAs still to get there, by name (Tim, Dec 18 2026: "what are they
// missing to achieve what's next, i.e. what PEAs do they need to get green").
// The bar is the step's own: On the Rise for a Team Member, Crushing It after.
function pfPeaToGo(d, it){
  if(it.done) return '';
  const rise = /On the Rise/.test(it.label || '');
  const left = ((d.pea && d.pea.positions) || []).filter(p => !(p.tier === 'crushing' || (rise && p.tier === 'rise')));
  return left.length ? `<br>Still to get there: ${left.map(p => `${pfH(p.position)} (${pfH(p.tierLabel || p.tier || '')})`).join(', ')}` : '';
}
function pfNextHtml(d){
  const n = d.next;
  if(!n) return '';
  const can = !!d.canEdit && pfFull();
  const mine = pfIsMine(d.name);
  return `<section class="pf-card" id="pfNext">
      <div class="pf-hd"><span class="pf-eyebrow">Next level${pfEs('Next level')}</span><small>${pfH(n.targetLabel)}</small></div>
      <p class="pf-intro">${n.how === 'certify' ? `The steps to <b>${pfH(n.targetLabel)}</b> and certified pay.` : `Certified at this level. Next is <b>${pfH(n.targetLabel)}</b>, a promotion when a spot opens.`}</p>
      ${n.items.map(it => `<div class="pf-step${it.done ? ' is-done' : ''}">
        ${can && !it.auto ? `<label class="pf-tick"><input type="checkbox" data-pf-step="${pfH(it.key)}" ${it.done ? 'checked' : ''} ${pfBusy ? 'disabled' : ''}><i>${pfSvg('check', 14)}</i></label>` : `<span class="pf-tick is-ro">${it.done ? pfSvg('check', 14) : ''}</span>`}
        <span class="pf-grow"><span class="pf-v">${pfH(it.label)}</span>
          <span class="pf-m">${it.auto ? `${pfH(it.note || '')} · from ${mine ? 'your' : 'their'} PEA ratings${pfPeaToGo(d, it)}` : it.key === 'trial' && (it.start || can) ? `${it.start ? `Started ${pfH(mpDateSafe(it.start))}` : 'Not started'}${can ? ` · <input type="date" class="pf-date" data-pf-trial-start value="${pfH(it.start || '')}" aria-label="Trial start">` : ''}` : it.done && it.when ? `${pfH(pfWhen(it.when))}${it.by ? ` · ${pfH(it.by)}` : ''}` : ''}</span></span>
      </div>`).join('')}
      ${n.complete ? `<p class="pf-intro is-ok">Every step done: ${n.how === 'certify' ? 'certified pay starts the next payroll period.' : 'eligible for promotion.'}</p>` : ''}
    </section>`;
}
const mpDateSafe = iso => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}) : '';
const pfWhen = ts => ts ? new Date(ts * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : '';
function pfPermitLine(d){
  if(!d.permitExpires) return `<div class="pf-line"><span class="pf-ico is-warn">${pfSvg('cert')}</span><span class="pf-grow"><span class="pf-k">Food handler permit${pfEs('Food handler permit')}</span><span class="pf-v is-warn">Not on file</span></span></div>`;
  const days = Math.round((new Date(d.permitExpires + 'T12:00:00') - new Date(today + 'T12:00:00')) / 86400000);
  const tone = days < 0 ? 'bad' : days <= 30 ? 'warn' : '';
  return `<div class="pf-line"><span class="pf-ico${tone ? ' is-' + tone : ''}">${pfSvg('cert')}</span><span class="pf-grow"><span class="pf-k">Food handler permit${pfEs('Food handler permit')}</span><span class="pf-v${tone ? ' is-' + tone : ''}">${days < 0 ? `Expired ${pfH(mpDateSafe(d.permitExpires))}` : `Expires ${pfH(mpDateSafe(d.permitExpires))}${days <= 30 ? ` · ${days} day${days === 1 ? '' : 's'}` : ''}`}</span></span></div>`;
}
// Tasks is off every tab for now (TASKS_SHOWN, launch-mode.js), so no line for it.
const pfTasksShown = () => typeof tasksShown !== 'function' || tasksShown();
// Your own: tasks, permit, PTO, uniforms (the Me page's "My stuff").
function pfStuffHtml(d){
  const lines = [];
  if(pfTasksShown()) lines.push(`<button type="button" class="pf-line is-go" data-pf-go="tasks"><span class="pf-ico">${pfSvg('tasks')}</span><span class="pf-grow"><span class="pf-k">Tasks${pfEs('Tasks')}</span><span class="pf-v">${pfTickets === null ? '…' : pfTickets ? `${pfTickets} waiting on you` : 'Nothing waiting on you'}</span></span><span class="pf-chev">${pfSvg('chev')}</span></button>`);
  lines.push(pfPermitLine(d));
  if(d.pto && d.pto.allowance && !d.pto.off){
    const used = d.pto.allowance ? Math.min(100, d.pto.used / d.pto.allowance * 100) : 0;
    lines.push(`<div class="pf-line"><span class="pf-ico">${pfSvg('pto')}</span><span class="pf-grow"><span class="pf-k">PTO ${pfH(d.year)}${pfEs('PTO')}</span><span class="pf-v">${pfH(d.pto.left)} h left of ${pfH(d.pto.allowance)}${d.pto.basis ? ` · as ${pfH(d.pto.basis)}` : ''}</span></span>${pfRing(used.toFixed(0))}</div>`);
  }
  if(d.credit) lines.push(`<button type="button" class="pf-line is-go" data-pf-go="credit"><span class="pf-ico">${pfSvg('shirt')}</span><span class="pf-grow"><span class="pf-k">Uniform credit ${pfH(d.year)}</span><span class="pf-v">$${pfH(d.credit.left)} left${d.credit.pending ? `, $${pfH(d.credit.pending)} waiting` : ''}</span></span><span class="pf-chev">${pfSvg('chev')}</span></button>`);
  if(d.orders && d.orders.length) lines.push(`<div class="pf-line"><span class="pf-ico">${pfSvg('shirt')}</span><span class="pf-grow"><span class="pf-k">Uniform orders${pfEs('Uniform orders')}</span><span class="pf-v">${d.orders.map(o => `${pfH(mpDateSafe(String(o.at || '').slice(0, 10)))}: ${o.items} item${o.items === 1 ? '' : 's'}, ${pfH(o.status)}`).join('<br>')}</span></span></div>`);
  return `<section class="pf-card"><div class="pf-hd"><span class="pf-eyebrow">My stuff${pfEs('My stuff')}</span></div>${lines.join('')}</section>`;
}
function pfGoalsHtml(d){
  if(!d.goals) return '';
  const mine = pfIsMine(d.name), goals = d.goals.text || '';
  if(!mine && !goals) return '';
  const body = mine && pfGoalsEdit
    ? `<form class="pf-goals-form" data-pf-goals-form><textarea id="pfGoals" maxlength="600" rows="4" placeholder="Where do you want to go? What would you like to learn?">${pfH(goals)}</textarea>
        <div class="pf-row"><button type="submit" class="btn btn-primary" ${pfBusy ? 'disabled' : ''}>Save${pfEs('Save')}</button><button type="button" class="ld-link" data-pf-goals-cancel>Cancel${pfEs('Cancel')}</button></div></form>`
    : `<p class="pf-goals">${goals ? pfH(goals).replace(/\n/g, '<br>') : '<i>Nothing yet. Your profile, your words.</i>'}</p>
       <div class="pf-foot">${mine ? `<button type="button" class="ld-link" data-pf-goals-edit>${goals ? 'Edit' : 'Write my goals'}${pfEs(goals ? 'Edit' : 'Write my goals')}</button>` : ''}${goals && d.goals.at ? `<small class="pf-m">Written ${pfH(pfWhen(d.goals.at))}</small>` : ''}</div>`;
  return `<section class="pf-card"><div class="pf-hd"><span class="pf-eyebrow">Career goals${pfEs('Career goals')}</span><small>${mine ? 'in your words' : 'in their words'}</small></div>${body}</section>`;
}
function pfOverviewHtml(d){
  const mine = pfIsMine(d.name);
  return `${pfTilesHtml(d)}${mine ? pfStuffHtml(d) : ''}${pfGoalsHtml(d)}
    ${pfLeadUp() && !pfFull() && !mine ? `<p class="pf-lock">${pfSvg('lock')} Birthday, permit, PTO, points and notes stay with directors and the Admin Team.</p>` : ''}`;
}

const PF_TIER_TONE = {crushing: 'good', rise: 'warn', notyet: 'bad'};
function pfPeaHtml(d){
  const rows = (d.pea && d.pea.positions) || [];
  // A position rated once has no trend: its box stays, so every bar is on one scale.
  const sparks = rows.map(p => typeof phSparkHtml === 'function' ? phSparkHtml(d.name, pfIsMine(d.name), p.position) : '');
  return `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">PEA by position${pfEs('My PEA')}</span><small>Levelset · latest 4 a position</small></div>
      ${rows.length ? rows.map((p, i) => `<div class="pf-pea is-${PF_TIER_TONE[p.tier] || 'quiet'}">
          <span class="pf-pos">${pfH(p.position)}<small>${pfH(p.tierLabel || '')} · ${p.n} rating${p.n === 1 ? '' : 's'}${p.last ? ` · last ${pfH(mpDateSafe(p.last))}` : ''}</small></span>
          <span class="pf-bar"><i style="width:${Math.max(4, Math.min(100, Number(p.avg) / 3 * 100)).toFixed(0)}%"></i><s></s></span>
          ${sparks[i] || (sparks.some(Boolean) ? '<span class="ph-spark" style="width:56px"></span>' : '')}
          <span class="pf-score">${Number(p.avg).toFixed(2)}</span></div>`).join('')
        : `<p class="pf-note pf-pad">No PEA ratings yet.${pfEs('No PEA ratings yet')}</p>`}
      ${pfLeadUp() ? `<div class="pf-foot"><button type="button" class="ld-link" data-pf-go="pea">Open PEAs</button></div>` : ''}
    </section>`;
}
function pfTrialHtml(){
  const t = pfTrial;
  if(!t || t.decided) return '';
  const label = t.label || ({member: 'Team Member trial', lead: 'Team Lead trial'}[t.kind] || 'Trainer trial');
  const pct = t.total ? Math.round(t.done / t.total * 100) : 0;
  const behind = Array.isArray(t.behind) ? t.behind.length : (t.behind || 0);
  return `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">${pfH(label)}${pfEs('Your trial')}</span><small>${t.coach ? `coach: ${pfH(t.coach)}` : ''}</small></div>
      <div class="pf-line"><span class="pf-grow"><span class="pf-v">${t.begun === false ? 'Getting ready for Day 1' : `Day ${Math.max(1, Math.min(t.day, t.length))} of ${t.length}`}${t.total && t.begun !== false ? ` · ${t.done} of ${t.total} signed off` : ''}${behind ? ` · <b class="is-bad">${behind} behind</b>` : ''}</span>
        </span>${t.total && t.begun !== false ? pfRing(pct) : ''}</div>
      <div class="pf-foot"><button type="button" class="ld-link" data-pf-trial="${pfH(t.id || '')}">Open the trial</button></div>
    </section>`;
}
// One thing's progress is a ring beside its line (Tim, Dec 14 2026, "By
// job"; "Progress: rings and bold bars" in theme-cfa.css).
function pfRing(pct){
  const p = Math.round(Math.max(0, Math.min(100, Number(pct) || 0)));
  return `<span class="hub-ring is-sm" style="--p:${p}" aria-hidden="true"><b>${p}%</b></span>`;
}
function pfNewHireHtml(d){
  const day = pfTrainDay(d.name, d.hireDate);
  if(day === null) return '';
  return `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">First 60 days</span></div>
      <div class="pf-line"><span class="pf-grow"><span class="pf-v">${day ? `Day ${day} of ${PF_NEW_DAYS}` : 'Day 1 is their first shift'}</span></span>${pfRing(Math.round(day / PF_NEW_DAYS * 100))}</div>
      ${pfFull() || pfTalent() ? pfNewHirePeaHtml(d) : ''}
      ${pfFull() || pfTalent() ? `<div class="pf-foot"><button type="button" class="ld-link" data-pf-go="newhires">Their plan and hours in New Hires</button></div>` : ''}
    </section>`;
}
// A PEA for every shift (Tim, Dec 3 2026), from what New Hires already reads
// (trainee-hours.js thData, /api/newhires/hours; the same people may open
// both): how many of their shifts have one, and the days that don't.
let pfThAsked = false;   // asked once a page load; New Hires' Refresh asks again
function pfNewHirePeaHtml(d){
  if(typeof thData === 'undefined' || typeof thLoad !== 'function') return '';
  if(!thData){
    if(!thLoading && !pfThAsked){ pfThAsked = true; thLoad(false).then(() => { if(thData) pfRenderIfShown(); }); }
    return '';
  }
  const p = (thData.people || []).find(x => pfSame(x.name, d.name));
  if(!p || !Array.isArray(p.peaShifts) || !p.peaShifts.length) return '';
  const total = p.peaShifts.length, miss = p.peaShifts.filter(x => !x.peas.length);
  const days = miss.slice(0, 6).map(x => `Day ${x.day} (${typeof thDate === 'function' ? thDate(x.date) : x.date})`).join(', ');
  return `<div class="pf-line"><span class="pf-ico${miss.length ? ' is-warn' : ''}">${pfSvg('check')}</span><span class="pf-grow"><span class="pf-k">PEA each shift</span>
      <span class="pf-v">${total - miss.length} of ${total} shifts have one${miss.length ? ` · <b class="is-bad">${miss.length} without</b>` : ''}</span>
      ${miss.length ? `<small class="pf-m">No PEA: ${pfH(days)}${miss.length > 6 ? ` and ${miss.length - 6} more` : ''}</small>` : ''}</span></div>`;
}
function pfBadgesHtml(){
  if(pfBadges === null) return `<section class="pf-card" id="pfBadges"><div class="pf-hd"><span class="pf-eyebrow">Badges${pfEs('Badges')}</span></div><p class="pf-note pf-pad">Loading…</p></section>`;
  if(pfBadges === false) return '';
  const list = pfBadges.badges.slice().sort((a, b) => (b.level > 0) - (a.level > 0));
  const won = list.filter(b => b.level > 0).length;
  return `<section class="pf-card" id="pfBadges">
      <div class="pf-hd"><span class="pf-eyebrow">Badges${pfEs('Badges')}</span><small>${won} earned · ${pfH(pfBadges.quarterLabel || '')}</small></div>
      <ul class="mp-badges pf-badges">${typeof mpBadgeTile === 'function' ? list.map(mpBadgeTile).join('') : ''}</ul>
      ${pfBadges.past && pfBadges.past.length ? `<div class="mp-chips pf-pad">${pfBadges.past.map(p => `<span class="mp-chip mp-past is-${p.level >= 3 ? 'gold' : p.level === 2 ? 'silver' : 'bronze'}">${pfH(p.name)} · ${pfH(p.levelName)} · ${pfH(p.quarterLabel)}</span>`).join('')}</div>` : ''}
    </section>`;
}
function pfLeadingHtml(d){
  const html = typeof mpLeaderHtml === 'function' ? mpLeaderHtml(d) : '';
  return html ? `<section class="pf-card pf-mp">${html}</section>` : '';
}
function pfGrowthHtml(d){
  return `${pfNextHtml(d)}${typeof grCardHtml === 'function' ? grCardHtml(d.name, pfEs) : ''}${pfPeaHtml(d)}${typeof phCardHtml === 'function' ? phCardHtml(d.name, pfIsMine(d.name), pfEs) : ''}${pfTrialHtml()}${pfNewHireHtml(d)}${pfBadgesHtml()}${pfLeadingHtml(d)}`;
}

// HR file: directors and the Admin Team. Our Team's own forms, in place.
function pfRecordHtml(d){
  const ro = pfRoTotal();
  const p0 = pfRo && pfRo.people && pfRo.people[0];
  const roLine = pfRo === null ? 'Loading…' : pfRo === false ? 'Couldn’t load.' : p0 && typeof roCountsLine === 'function' ? (roCountsLine(p0.counts) || 'No call-ins or no-shows') : 'Nothing in 90 days';
  const notes = typeof tpNotesFor === 'function' ? tpNotesFor(d.name).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 6) : [];
  const typeLabel = n => { const t = typeof LD_TYPES !== 'undefined' ? LD_TYPES.find(x => x.id === n.type) : null; return t ? t.label : 'Note'; };
  if(typeof hcProfile !== 'undefined' && (!hcProfile || !pfSame(hcProfile.name || '', d.name)) && typeof hcProfileFor === 'function' && typeof hcData !== 'undefined' && hcData){
    const team = (hcData.team || []).find(x => pfSame(x.name, d.name));
    hcProfile = {name: d.name, role: team ? team.role : '', ...(hcProfileFor(d.name) || {})};
  }
  return `
    ${typeof payCardHtml === 'function' ? payCardHtml(d.name) : ''}
    <section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">Attendance</span><small>last 90 days</small></div>
      <div class="pf-line"><span class="pf-ico${ro ? ' is-warn' : ''}">${pfSvg('leave')}</span><span class="pf-grow"><span class="pf-k">Off the roster</span><span class="pf-v">${pfH(roLine)}</span></span>${pfRo && pfRo.records && pfRo.records.length ? `<button type="button" class="pf-btn" data-ro-person="${pfH(d.name)}">See them</button>` : ''}</div>
    </section>
    <section class="pf-card pf-record">
      <div class="pf-hd"><span class="pf-eyebrow">Employment</span><small>directors and the Admin Team</small></div>
      ${typeof hcData !== 'undefined' && hcData && typeof hcProfileHtml === 'function' ? hcProfileHtml(true) : '<p class="pf-note pf-pad">Loading…</p>'}
      ${typeof hcPinFor !== 'undefined' && hcPinFor && pfSame(hcPinFor, d.name) && typeof hcPinFormHtml === 'function' ? hcPinFormHtml(d.name, hcProfile ? hcProfile.role : '') : ''}
    </section>
    <section class="pf-card pf-record">
      <div class="pf-hd"><span class="pf-eyebrow">Level, points, PTO</span></div>
      ${typeof apProfileHtml === 'function' ? apProfileHtml({name: d.name}) : ''}
    </section>
    ${notes.length || typeof tpOpenProfile === 'function' ? `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">Notes</span><small>leadership only</small></div>
      ${notes.map(n => `<div class="pf-note-row"><span class="pf-m"><span class="pf-pill is-${n.type === 'win' ? 'good' : 'quiet'}">${pfH(typeLabel(n))}</span> ${pfH(n.by || '')}${n.date ? ` · ${pfH(mpDateSafe(n.date))}` : ''}</span><p>${pfH(n.text || '')}</p></div>`).join('') || '<p class="pf-note pf-pad">No notes yet.</p>'}
      ${typeof tpOpenProfile === 'function' && typeof launchManager !== 'undefined' && launchManager ? `<div class="pf-foot"><button type="button" class="ld-link" data-pf-notes="${pfH(d.name)}">Add a note in PEAs → Team</button></div>` : ''}
    </section>` : ''}
    <div class="pf-foot pf-end"><button type="button" class="btn btn-ghost" data-pf-depart="${pfH(d.name)}">Log a departure</button></div>`;
}

function pfProfileHtml(){
  const back = pfMayList() && !PF_WIDE.matches ? `<button type="button" class="pf-crumb" data-pf-back>${pfSvg('back', 16)} Profiles</button>` : '';
  if(!pfData){
    return `${back}<p class="pf-note">${pfErr ? `${pfH(pfErr)}${pfMayList() ? '' : ''} <button type="button" class="ld-link" data-pf-reload>Try again</button>` : `Loading…${pfEs('Loading…')}`}</p>`;
  }
  const d = pfData;
  const tabs = pfTabs();
  if(!tabs.some(t => t[0] === pfTab)) pfTab = 'overview';
  const body = pfTab === 'growth' ? pfGrowthHtml(d) : pfTab === 'record' ? pfRecordHtml(d) : pfOverviewHtml(d);
  return `${back}${pfHeroHtml(d)}
    <div class="pf-seg" role="tablist" aria-label="Profile">${tabs.map(([k, label]) => `<button type="button" role="tab" aria-selected="${pfTab === k}" class="${pfTab === k ? 'is-on' : ''}" data-pf-tab="${k}">${pfH(label)}${pfEs(label)}</button>`).join('')}</div>
    <div class="pf-body is-${pfTab}">${body}</div>`;
}

// ----- the page -----
function pfRenderIfShown(){ if(pfOnPage()) pfRender(); }
function pfRender(){
  const root = document.getElementById('headcountRoot');
  if(!root) return;
  root.classList.add('pf-page');
  root.classList.toggle('is-boh', !!pfOwnBoh());
  const keepPills = typeof hubKeepPills === 'function' ? hubKeepPills(root, '.ph-chips') : () => {};
  if(!pfAllowed()){
    root.innerHTML = '<div class="pf-top"><h2 class="pf-title">Profiles</h2></div><p class="pf-note">Sign in with your clock-in PIN to see your profile.</p>';
    return;
  }
  if(!pfMayList()){
    if(!pfOpen) pfOpen = pfMyName();
    root.innerHTML = `<div class="pf-solo">${pfProfileHtml()}</div>`;
    keepPills();
    pfScrollToPart();
    return;
  }
  if(pfView === 'tenure' && !pfTenureShown()) pfView = 'people';
  const views = [['people', 'People'], pfTenureShown() ? ['tenure', 'Tenure'] : null, pfFull() ? ['team', 'Team'] : null].filter(Boolean);
  const seg = views.length > 1 ? `<div class="pf-seg pf-views" role="group" aria-label="Show">${views.map(([k, label]) => `<button type="button" class="${pfView === k ? 'is-on' : ''}" aria-pressed="${pfView === k}" data-pf-view="${k}">${label}</button>`).join('')}</div>` : '';
  const top = `<div class="pf-top">${typeof bnavCan === 'function' && bnavCan('talent') ? `<button type="button" class="pf-crumb" data-launch-go="talent">${pfSvg('back', 16)} Talent</button>` : ''}<h2 class="pf-title">Profiles</h2><p class="pf-sub">${pfFull() ? 'Everyone at Buda, and everything the hub knows about them' : pfTalent() ? 'The team as Talent Leader: where everyone is and how they’re growing' : 'Your Team Members and Trainers: where they are and how they’re growing'}</p></div>`;
  const teamForm = typeof hcForm !== 'undefined' && hcForm ? (typeof hcFormHtml === 'function' ? hcFormHtml() : '') : '';
  const importing = typeof hcImport !== 'undefined' && hcImport && typeof hcImportHtml === 'function' ? hcImportHtml() : '';
  const newProfile = typeof hcProfile !== 'undefined' && hcProfile && hcProfile.isNew && typeof hcProfileHtml === 'function' ? hcProfileHtml() : '';
  const adding = typeof hcAdd !== 'undefined' && hcAdd && typeof hcAddHtml === 'function' ? hcAddHtml() : '';
  if(pfView === 'team' && pfFull()){
    root.innerHTML = `<div class="pf-wrap">${top}${seg}${adding}${importing}${teamForm}${newProfile}${pfTeamHtml()}</div>`;
    if(teamForm && hcForm && !hcForm.id && typeof hcPickDraw === 'function') hcPickDraw();
    return;
  }
  if(pfView === 'tenure'){
    const body = pfList ? tnHtml(pfPeople(), {full: pfFull()}) : `<p class="pf-note">${pfListErr ? `${pfH(pfListErr)} <button type="button" class="ld-link" data-pf-retry>Try again</button>` : 'Loading…'}</p>`;
    root.innerHTML = `<div class="pf-wrap tn-page">${top}${seg}${body}</div>`;
    return;
  }
  if(PF_WIDE.matches){
    // On a computer the profile scrolls on its own, wherever the list is (Tim,
    // Dec 3 2026: it wouldn't scroll until the list had been scrolled to its
    // end). A redraw of the same person and tab keeps their place.
    const was = root.querySelector('.pf-right');
    const key = `${pfOpen}|${pfTab}`;
    const keep = was && was.dataset.pfKey === key ? was.scrollTop : 0;
    root.innerHTML = `<div class="pf-wrap pf-split"><div class="pf-left">${top}${seg}${pfListHtml()}</div>
      <div class="pf-right" data-pf-key="${pfH(key)}">${pfOpen ? pfProfileHtml() : '<p class="pf-note pf-pick">Pick someone to see their profile.</p>'}</div></div>`;
    if(keep) root.querySelector('.pf-right').scrollTop = keep;
  } else {
    root.innerHTML = `<div class="pf-wrap">${pfOpen ? pfProfileHtml() : `${top}${seg}${pfListHtml()}`}</div>`;
  }
  keepPills();
  pfApplyFind();
  pfScrollToPart();
}
function pfScrollToPart(){
  if(!pfScroll || !pfData) return;
  const el = document.getElementById(pfScroll === 'badges' ? 'pfBadges' : pfScroll === 'next' ? 'pfNext' : '');
  pfScroll = '';
  if(el) setTimeout(() => el.scrollIntoView({block: 'start', behavior: 'smooth'}), 30);
}
function pfApplyFind(){
  const q = pfKey(pfQuery);
  document.querySelectorAll('#headcountRoot .pf-left .pf-list [data-pf-find], #headcountRoot .pf-wrap > .pf-card .pf-list [data-pf-find]').forEach(r => { r.hidden = !!q && !r.dataset.pfFind.includes(q); });
}
if(PF_WIDE.addEventListener) PF_WIDE.addEventListener('change', pfRenderIfShown);

// ----- taps -----
async function pfPost(path, body){
  if(pfBusy) return null;
  pfBusy = true; pfRender();
  try{
    const res = await fetch(`${API_BASE}${path}`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
    const d = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(d.error || 'Couldn’t save. Try again.');
    return d;
  }catch(err){
    if(typeof showToast === 'function') showToast(err.message);
    return null;
  }finally{
    pfBusy = false;
  }
}
function pfGo(where){
  if(where === 'credit'){ if(typeof apOpenCredit === 'function') apOpenCredit(); return; }
  if(where === 'points'){ if(typeof mptOpen === 'function') mptOpen('points'); return; }
  if(typeof launchShowTab === 'function'){ launchShowTab(where); window.scrollTo({top: 0}); }
}
const pfRoot = document.getElementById('headcountRoot');
if(pfRoot){
  pfRoot.addEventListener('click', e => {
    const t = e.target.closest('button, [data-pf-open]');
    if(!t || !pfRoot.classList.contains('pf-page')) return;
    if(t.dataset.pfOpen){ pfOpenProfile(t.dataset.pfOpen, PF_WIDE.matches ? pfTab : 'overview'); return; }
    if(t.hasAttribute('data-pf-back')){ pfBack(); return; }
    if(t.hasAttribute('data-pf-retry')){ pfLoadList(true); return; }
    if(t.hasAttribute('data-pf-reload')){ if(pfOpen) pfLoadPerson(pfOpen); return; }
    if(t.dataset.pfView){
      if(t.dataset.pfView === 'tenure'){ pfShowTenure(); return; }
      const was = pfView;
      pfView = t.dataset.pfView;
      if(was === 'tenure'){ pfOpen = ''; pfTenureAddress('replace'); }
      if(pfView === 'team'){ pfOpen = ''; pfAddress('', 'replace'); if(typeof hcLoad === 'function') hcLoad(); }
      pfRender(); window.scrollTo(0, 0); return;
    }
    if(t.dataset.pfFilter){ pfFilter = t.dataset.pfFilter; pfRender(); return; }
    if(t.dataset.pfTab){
      const [tab, part] = t.dataset.pfTab.split('-');
      pfTab = tab; pfScroll = part || ''; pfRender();
      return;
    }
    if(t.dataset.pfGo){ pfGo(t.dataset.pfGo); return; }
    if(t.dataset.pfTrial !== undefined){
      if(typeof launchShowTab === 'function') launchShowTab('trials');
      if(t.dataset.pfTrial && typeof trOpenTrial === 'function') trOpenTrial(t.dataset.pfTrial);
      return;
    }
    if(t.dataset.pfNotes){
      const name = t.dataset.pfNotes;
      if(typeof pscOpenTeam === 'function') pscOpenTeam('team', name);
      return;
    }
    if(t.dataset.pfDepart){
      const name = t.dataset.pfDepart;
      const team = typeof hcData !== 'undefined' && hcData ? (hcData.team || []).find(x => pfSame(x.name, name)) : null;
      hcForm = {type: '', rehire: 'unsure', name, role: team ? team.role : '', roleKnown: !!team};
      hcProfile = null; pfView = 'team'; pfOpen = ''; pfAddress('', 'replace');
      pfRender(); window.scrollTo(0, 0);
      return;
    }
    if(t.hasAttribute('data-pf-goals-edit')){ pfGoalsEdit = true; pfRender(); const ta = document.getElementById('pfGoals'); if(ta) ta.focus(); return; }
    if(t.hasAttribute('data-pf-goals-cancel')){ pfGoalsEdit = false; pfRender(); return; }
  });
  pfRoot.addEventListener('change', e => {
    const t = e.target;
    if(!pfData || !pfData.canEdit || !pfFull()) return;
    const name = pfData.name;
    const done = d => { if(d && pfDataFor === name){ pfData = {...pfData, ...d}; } pfRender(); };
    if(t.matches('[data-pf-step]')) pfPost('/api/team/steps', {name, step: t.dataset.pfStep, done: t.checked}).then(d => { done(d); if(d && typeof showToast === 'function') showToast(t.checked ? 'Step done' : 'Step undone'); });
    else if(t.matches('[data-pf-trial-start]')) pfPost('/api/team/steps', {name, step: 'trial', start: t.value}).then(d => { done(d); if(d && typeof showToast === 'function') showToast(t.value ? 'Trial start saved' : 'Trial start cleared'); });
  });
  pfRoot.addEventListener('submit', e => {
    if(!e.target.closest('[data-pf-goals-form]')) return;
    e.preventDefault();
    const ta = document.getElementById('pfGoals');
    pfPost('/api/me/goals', {text: ta ? ta.value : ''}).then(d => {
      if(d){ pfData = d; pfGoalsEdit = false; if(typeof showToast === 'function') showToast('Goals saved'); }
      pfRender();
    });
  });
  // Find someone: hide the other rows (no redraw, so typing keeps going).
  pfRoot.addEventListener('input', e => {
    if(e.target.id !== 'pfFind') return;
    pfQuery = e.target.value;
    pfApplyFind();
  });
}
