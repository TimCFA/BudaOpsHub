// ===== VIEW AS (Tim, Nov 23 2026) =====
// "I need to know what everyone at every level is seeing." Every director
// signed in by name, the owner's Google sign-in and the Admin Team (app.py
// _view_as_tier; Tim's alone until Dec 8 2026: "Can we give all directors,
// executives, admin and operator the View As option?") get a "View as"
// button by the badge top right. It draws the hub as a Team Member, a
// Trainer, a Team Lead or the Admin Team would see it, for a person picked
// from the schedule (Home is built around that person's day: their spots,
// shift, zone and PEA). Never above your own tier: the server says which is
// yours (vaTop), and that tier is you again (a director's Director, the
// Admin Team's Admin Team). The shared manager PIN has no name: not it.
//
// A look only. Nothing changes on the server: the page sets who it thinks is
// signed in (acUser, siIdentity, launchManager) and draws again, and puts the
// viewer's own back when they're done. While it's on, nothing they change is
// saved (siMayChange says no, so a change is put back), Manage is closed,
// their own tickets stay off the card, and a reload is them again. The server
// answers every read with the viewer's own session; Home's per-person reads
// are asked as that person (vaUrl below), data their session already holds.
//
// A change to what a role sees needs nothing here: every page already asks
// acUser / siIdentity / launchManager, which this sets.

let vaAllowed = false;    // the server says this sign-in may (status, sign-in reply)
let vaTop = 'director';   // the highest tier it may look as, which is itself: 'director' or 'admin'
let vaAs = null;          // {role, name} while viewing as someone
let vaReal = null;        // his own: {acUser, siIdentity, manager}
let vaPick = {role: 'member', name: ''};   // the sheet's choice
let vaFind = '';          // what's typed in the sheet's "Find someone"

const VA_ROLES = [['member', 'Team Member'], ['trainer', 'Trainer'], ['lead', 'Team Lead'], ['admin', 'Admin Team'], ['director', 'Director']];
const VA_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const VA_BACK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>';
const VA_X = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function vaActive(){ return !!vaAs; }
function vaRoleLabel(r){ return (VA_ROLES.find(x => x[0] === r) || [r, r])[1]; }
// The tiers this sign-in may pick: up to and including its own.
function vaRank(r){ return VA_ROLES.findIndex(x => x[0] === r); }
function vaRoles(){ return VA_ROLES.filter(([k]) => vaRank(k) <= vaRank(vaTop)); }

// The server's word on whether this sign-in may (accounts.js calls it).
function vaSetAllowed(on){
  vaAllowed = !!on;
  vaTop = on === 'admin' ? 'admin' : 'director';   // the server sends the tier ('director' / 'admin'), or false
  if(!vaAllowed && vaAs) vaQuit();
  vaDrawButton();
}

// ----- Who to pick: the people in the tier picked (Tim, Dec 7 2026) -----
// "When I select a tier, can the drop down only populate people from the
// selected tier?" Each name's role is the one they sign in as: a director
// on the Directors list, else the clock-in PIN list's (app.py /api/team/names,
// where someone on the leader list is already a Team Lead), else a Team Lead
// if they're on the leader list. Someone on the schedule the PIN list doesn't
// have yet (a new hire) is a Team Member. Until the PIN list has come in, the
// leader list alone sorts them: leaders for Team Lead, the rest for the
// others.
function vaSameName(a, b){
  if(typeof rnSame === 'function') return rnSame(a, b);
  const k = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return k(a) === k(b);
}
function vaPins(){ return typeof tmPinNames !== 'undefined' && Array.isArray(tmPinNames) ? tmPinNames : null; }
function vaIsLeader(name){
  return Array.isArray(typeof leaderRoster !== 'undefined' ? leaderRoster : null)
    && leaderRoster.some(r => r && r.name && vaSameName(r.name, name));
}
function vaIsDirector(name){
  const list = typeof dirList === 'function' ? dirList() : [];
  return (Array.isArray(list) ? list : []).some(d => d && d.name && vaSameName(d.name, name));
}
// 'director' | 'admin' | 'lead' | 'trainer' | 'member'
function vaRoleOf(name){
  if(vaIsDirector(name)) return 'director';
  const pin = (vaPins() || []).find(p => p && p.name && vaSameName(p.name, name));
  const role = pin && pin.role;
  if(role === 'admin' || role === 'lead') return role;
  if(vaIsLeader(name)) return 'lead';
  if(role === 'trainer') return 'trainer';
  return 'member';
}
function vaFits(name, role){
  if(!vaPins()) return role === 'lead' ? vaIsLeader(name) : !vaIsLeader(name) && !vaIsDirector(name);
  return vaRoleOf(name) === role;
}
// {today, later, off}: on today's schedule, on it later this week, and (once
// the PIN list is in) the rest of that tier, who aren't on it.
function vaPeople(role){
  const seen = new Set(), today1 = [], rest = [], off = [];
  const add = (list, out) => (Array.isArray(list) ? list : []).forEach(p => {
    const n = p && String(p.name || '').trim();
    const k = n.toLowerCase();
    if(n && !seen.has(k) && (!role || vaFits(n, role)) && !(typeof teamHasLeft === 'function' && teamHasLeft(n))){ seen.add(k); out.push(n); }
  });
  const rosters = [typeof fohRoster !== 'undefined' ? fohRoster : {}, typeof bohRoster !== 'undefined' ? bohRoster : {}];
  rosters.forEach(r => add(r && r[today], today1));
  rosters.forEach(r => Object.keys(r || {}).filter(d => d >= today).sort().forEach(d => add(r[d], rest)));
  if(role && vaPins()) add(vaPins().filter(p => p && p.name && ![...seen].some(k => vaSameName(k, p.name))), off);
  return {today: today1.sort(), later: rest.sort(), off: off.sort()};
}
// A first pick for the role: someone in that tier, on today's schedule when
// there is one.
function vaNamesFor(role){
  const {today: t, later, off} = vaPeople(role);
  return t.concat(later, off);
}
function vaDefaultName(role){ return vaNamesFor(role)[0] || ''; }

// ----- Start and stop -----
function vaStart(role, name){
  if(!vaAllowed || vaRank(role) < 0 || vaRank(role) > vaRank(vaTop)) return;   // never above your own tier
  if(role === vaTop){ vaStop(); return; }   // your own tier is you
  if(!vaReal) vaReal = {acUser: acUser, siIdentity: Object.assign({}, siIdentity), manager: !!launchManager};
  const real = vaReal.acUser || {};
  // The Admin Team's card isn't about one person's day: it stays his name.
  const who = role === 'admin' ? (real.name || vaReal.siIdentity.name || '') : name;
  if(!who) return;
  vaAs = {role, name: who};
  acUser = {name: who, role, via: 'preview'};
  siIdentity = Object.assign({}, vaReal.siIdentity, {name: who, role, device: ''});
  launchManager = role === 'admin';
  vaRedraw();
}
// From the sheet: the viewer's own changes go out first (Dec 13 2026, Tim:
// View as "keeps causing a freeze of the app"). A change of theirs still
// saving as a view starts was put back by the save that followed (the view
// can't save), and that save opened the sign-in sheet over the page they
// were looking at. So a save that's out or waiting is let finish, a few
// seconds at most, then the view starts as before.
let vaGoing = false;
async function vaGo(role, name){
  if(vaGoing) return;
  vaGoing = true;
  try{
    if(!vaAs && typeof stateHasUnsent === 'function' && typeof saveState === 'function' && stateHasUnsent()){
      await Promise.race([Promise.resolve(saveState()).catch(() => {}), new Promise(r => setTimeout(r, VA_SAVE_WAIT_MS))]);
    }
  }catch(e){ /* the view starts all the same */ }
  vaGoing = false;
  vaStart(role, name);
}
const VA_SAVE_WAIT_MS = 4000;
// Back to himself.
function vaStop(){
  if(!vaReal){ vaAs = null; vaRedraw(); return; }
  acUser = vaReal.acUser;
  siIdentity = vaReal.siIdentity;
  launchManager = vaReal.manager;
  vaReal = null; vaAs = null;
  vaRedraw();
}
// A real sign-in or sign-out is about to change who's here: drop the view
// quietly, so it doesn't put the old sign-in back later.
function vaQuit(){
  if(!vaReal){ vaAs = null; return; }
  acUser = vaReal.acUser; siIdentity = vaReal.siIdentity; launchManager = vaReal.manager;
  vaReal = null; vaAs = null;
  document.body.classList.remove('va-on');
  vaDrawBar();
}

// Every page asks who's here as it draws: draw again.
function vaRedraw(){
  document.body.classList.toggle('va-on', !!vaAs);
  document.body.classList.toggle('is-manager', !!launchManager);
  // Manage: closed for the team's roles, as a team PIN finds it.
  const content = document.getElementById('manageContent'), gate = document.getElementById('pinGate');
  if(content && gate && (vaReal ? vaReal.manager : launchManager)){
    content.style.display = launchManager ? 'block' : 'none';
    gate.style.display = launchManager ? 'none' : '';
  }
  if(typeof launchApply === 'function') launchApply();
  const active = document.querySelector('.view.active');
  const view = active ? active.id.replace(/View$/, '') : '';
  if(!launchManager && view === 'directors' && typeof launchShowTab === 'function') launchShowTab('home');
  if(typeof rnMine !== 'undefined' && typeof RN_MINE_NONE === 'function') rnMine = RN_MINE_NONE();
  if(typeof acRenderGate === 'function') acRenderGate();
  if(typeof siRender === 'function') siRender();
  if(typeof scSyncVisibility === 'function') scSyncVisibility();
  if(typeof peaLeadLoad === 'function') peaLeadLoad();
  if(typeof nhLoad === 'function') nhLoad();
  if(typeof renderRightNow === 'function') renderRightNow();
  if(typeof stateRerender === 'function') stateRerender();
  vaDrawButton();
  vaDrawBar();
}

// ----- The button by the badge -----
// While he's viewing as someone it is "Back to me": one tap from any view
// (Tim, Dec 7 2026: it took Director, then Back to me). The bar's Change
// still opens the sheet to pick another tier or person.
function vaButtonClick(){ if(vaAs) vaStop(); else vaOpen(); }
function vaDrawButton(){
  let btn = document.getElementById('vaBtn');
  const badge = document.getElementById('initialsBadge');
  if(!btn && badge && vaAllowed){
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'vaBtn';
    btn.className = 'va-btn';
    btn.addEventListener('click', vaButtonClick);
    badge.parentNode.insertBefore(btn, badge);
  }
  if(!btn) return;
  btn.hidden = !vaAllowed;
  const back = !!vaAs;
  if(btn.dataset.vaBack !== String(back)){
    btn.dataset.vaBack = String(back);
    btn.innerHTML = back ? `${VA_BACK}<span>Back to me</span>` : `${VA_ICON}<span>View as</span>`;
    btn.title = back ? 'Back to your own view' : 'See the hub as each role sees it';
    btn.setAttribute('aria-label', back ? 'Back to me' : 'View as');   // a phone shows the icon alone
  }
}

// ----- The bar while it's on -----
function vaDrawBar(){
  let bar = document.getElementById('vaBar');
  if(!vaAs){ if(bar) bar.remove(); return; }
  if(!bar){
    bar = document.createElement('div');
    bar.id = 'vaBar';
    bar.className = 'va-bar';
    bar.setAttribute('role', 'status');
    bar.addEventListener('click', e => {
      if(e.target.closest('[data-va-back]')) vaStop();
      else if(e.target.closest('[data-va-change]')) vaOpen();
    });
    document.body.insertBefore(bar, document.body.firstChild);
  }
  const who = vaAs.role === 'admin' ? '' : ` · ${escapeHtml(vaAs.name)}`;
  bar.innerHTML = `<span class="va-bar-txt">${VA_ICON}<span>Viewing as <b>${escapeHtml(vaRoleLabel(vaAs.role))}</b>${who}<small>Look only: changes aren’t saved</small></span></span>
    <span class="va-bar-go"><button type="button" class="va-link" data-va-change>Change</button><button type="button" class="va-back" data-va-back>Back to me</button></span>`;
}

// ----- The sheet -----
function vaSheet(){
  let sheet = document.getElementById('vaSheet');
  if(sheet) return sheet;
  sheet = document.createElement('div');
  sheet.id = 'vaSheet';
  sheet.className = 'overlay si-sheet va-sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.setAttribute('aria-labelledby', 'vaTitle');
  sheet.innerHTML = `<div class="si-card"><div class="si-head"><h3 id="vaTitle">View as</h3><button type="button" class="dir-x" data-va-close aria-label="Close">${VA_X}</button></div><div id="vaBody"></div></div>`;
  sheet.addEventListener('click', e => {
    if(e.target === sheet || e.target.closest('[data-va-close]')){ vaClose(); return; }
    if(e.target.closest('[data-va-back-sheet]')){ vaClose(); vaStop(); return; }
    const r = e.target.closest('[data-va-role]');
    if(r){
      // Your own tier is you: while viewing as someone, that tap is the way back.
      if(r.dataset.vaRole === vaTop && vaAs){ vaClose(); vaStop(); return; }
      if(vaRank(r.dataset.vaRole) > vaRank(vaTop)) return;
      vaPick.role = r.dataset.vaRole;
      vaFind = '';
      if(!vaNamesFor(vaPick.role).includes(vaPick.name)) vaPick.name = vaDefaultName(vaPick.role);
      vaDrawSheet();
      return;
    }
    // A person is one tap (Tim, Dec 8 2026: the drop down felt "a little low
    // tech and old"): their row starts the view.
    const who = e.target.closest('[data-va-person]');
    if(who){
      vaPick.name = who.dataset.vaPerson;
      vaClose();
      vaGo(vaPick.role, vaPick.name);
      return;
    }
    if(e.target.closest('[data-va-go]')){
      vaClose();
      vaGo(vaPick.role, vaPick.name);
    }
  });
  // Typing redraws the list under the box, never the box.
  sheet.addEventListener('input', e => { if(e.target.id === 'vaFind'){ vaFind = e.target.value; vaDrawPeople(); } });
  document.addEventListener('keydown', e => { if(e.key === 'Escape' && sheet.classList.contains('active')) vaClose(); });
  document.body.appendChild(sheet);
  return sheet;
}
function vaOpen(){
  if(!vaAllowed) return;
  vaPick = vaAs ? {role: vaAs.role, name: vaAs.name} : {role: 'member', name: vaDefaultName('member')};
  vaFind = '';
  vaSheet().classList.add('active');
  vaDrawSheet();
  // Everyone's role is the PIN list's: fetched once, then the list again.
  if(!vaPins() && typeof teamNamesLoad === 'function') teamNamesLoad().then(() => {
    const sheet = document.getElementById('vaSheet');
    if(!vaPins() || !sheet || !sheet.classList.contains('active')) return;
    if(vaPick.role !== 'admin' && vaPick.role !== 'director' && !(vaAs && vaPick.name === vaAs.name) && !vaNamesFor(vaPick.role).includes(vaPick.name)) vaPick.name = vaDefaultName(vaPick.role);
    vaDrawSheet();
  });
}
function vaClose(){
  const sheet = document.getElementById('vaSheet');
  if(sheet) sheet.classList.remove('active');
}
// The people in the tier: a list of rows, each their initials and name,
// under On today / Later this week / Not on the schedule, with "Find
// someone" over it once there are more than a handful. The one they're
// viewing as is marked.
function vaInitials(name){
  const parts = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return parts.length > 1 ? (parts[0][0] + parts[parts.length - 1][0]).toUpperCase() : (parts[0] || '?').slice(0, 2).toUpperCase();
}
function vaMatches(name, q){
  const fold = x => String(x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const want = fold(q).trim();
  return !want || fold(name).split(/\s+/).some(w => w.startsWith(want)) || fold(name).includes(want);
}
function vaPeopleHtml(role){
  const {today: t, later, off} = vaPeople(role);
  const current = vaAs && vaAs.role === role ? vaAs.name : '';
  const row = n => {
    const on = n === current;
    return `<button type="button" class="va-person${on ? ' is-on' : ''}" data-va-person="${escapeHtml(n)}"${on ? ' aria-current="true"' : ''}>
      <i class="va-av" aria-hidden="true">${escapeHtml(vaInitials(n))}</i><span class="va-person-name">${escapeHtml(n)}</span>
      ${on ? '<span class="va-person-tag">Viewing</span>' : '<svg class="va-person-go" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'}</button>`;
  };
  const group = (label, list) => {
    const shown = list.filter(n => vaMatches(n, vaFind));
    return shown.length ? `<div class="va-group"><div class="va-group-h">${label}</div>${shown.map(row).join('')}</div>` : '';
  };
  const html = group('On today', t) + group('Later this week', later) + group('Not on the schedule', off);
  return html || `<p class="si-hint va-none">Nobody matches “${escapeHtml(vaFind)}”.</p>`;
}
function vaDrawPeople(){
  const box = document.getElementById('vaPeople');
  if(box) box.innerHTML = vaPeopleHtml(vaPick.role);
}
function vaDrawSheet(){
  const body = document.getElementById('vaBody');
  if(!body) return;
  const role = vaPick.role;
  const label = vaRoleLabel(role);
  const {today: t, later, off} = vaPeople(role);
  const count = t.length + later.length + off.length;
  const self = role === 'admin' || role === 'director';
  const person = self ? '' : !count
    ? `<p class="si-hint va-none">Nobody on the team list is a ${escapeHtml(label)} yet.</p>`
    : `
    <div class="va-label">Whose day <span class="va-label-tier">${count} ${escapeHtml(label)}${count === 1 ? '' : 's'}</span></div>
    ${count > 6 ? `<div class="va-find"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="vaFind" type="search" placeholder="Find someone" autocomplete="off" aria-label="Find someone" value="${escapeHtml(vaFind)}"></div>` : ''}
    <div id="vaPeople" class="va-people">${vaPeopleHtml(role)}</div>
    <p class="si-hint">Tap a name to see Home as their day: their spots, shift, zone and PEA.</p>`;
  const back = vaAs ? `<button type="button" class="va-sheet-back" data-va-back-sheet>${VA_BACK}<span>Back to me</span></button>` : '';
  // A person's row is the button; the Admin Team (and your own tier) keeps one.
  const go = self ? `<button type="button" class="btn btn-primary va-go" data-va-go ${role === vaTop ? 'disabled' : ''}>${role === vaTop ? 'This is you' : 'View'}</button>` : '';
  body.innerHTML = `${back}
    <div class="va-roles" role="group" aria-label="Role">${vaRoles().filter(([k]) => k !== vaTop || !vaAs).map(([k, l]) => `<button type="button" class="va-role${k === role ? ' is-on' : ''}" data-va-role="${k}" aria-pressed="${k === role}">${escapeHtml(l)}</button>`).join('')}</div>
    ${person}
    ${go}
    <p class="si-hint">For directors and the Admin Team. It’s a look only: nothing you change while viewing as someone is saved, and a reload is you again.</p>`;
  // The one being viewed is in sight when the sheet opens.
  const on = body.querySelector('.va-person.is-on');
  if(on && typeof on.scrollIntoView === 'function') on.scrollIntoView({block: 'nearest'});
}

// ----- The same Home they see (Tim, Dec 7 2026) -----
// "When i do View As i want it to be identical to what they would see."
// Home's lines that only the server knows (celebrations, a trainer's PEAs,
// a new hire's plan, badges, a trial, uniform credit, their own Edit Home
// choices) are asked for as that person: the query to put on such a read,
// '' when it's the viewer. The server answers it only for those who may view
// as, never above their tier (_seen_me), and only on a read. Tickets stay
// the viewer's own, so they stay off the card.
function vaQuery(){
  return vaAs ? 'as=' + encodeURIComponent(vaAs.name) + '&role=' + encodeURIComponent(vaAs.role) : '';
}
function vaUrl(url){
  const q = vaQuery();
  return q ? url + (url.includes('?') ? '&' : '?') + q : url;
}
