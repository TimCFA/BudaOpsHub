// ===== SIGN IN TO CHANGE ANYTHING (TIM-90; Tim, Oct 25 2026) =====
// Who's signed in is who the hub writes on what they do (no more typed
// initials), and once a director turns on "Require sign-in" (Manage →
// Settings), a device nobody signed in on can look but not change. The
// server holds to the same rules (app.py, _may_change); this page asks for a
// PIN first instead of letting a change bounce:
//  - the badge top right: who's signed in, or "Sign in"; tapping it opens
//    the sign-in sheet over the page they're on
//  - a change their sign-in can't make is put back and the sheet says why
//  - Manage → Settings: the switch, the shared store devices, and making
//    the device in hand one ("Kitchen iPad": waste, zone resets and the Prep
//    Board without a PIN, signed as the device)
// A personal phone stays signed in until someone signs out.

// What each sign-in may change with sign-in required: the same lists as
// app.py (MEMBER_SECTIONS, DEVICE_KEYS; tests/test_sign_in_required.py checks).
const SI_MEMBER_SECTIONS = ['waste', 'ops', 'prep', 'prepLive', 'prepTimes', 'history', 'misc'];
const SI_DEVICE_EXTRA_KEYS = ['zoneChecklistState', 'zoneChecklistHistory', 'prepMade', 'prepTimes', 'prepTimers'];
let siReason = '';
let siBusy = false;
let siGoogle = false;     // "Director? Sign in with Google" was tapped: its button shows
let siDevices = null;     // Manage: the shared devices, once loaded
// A store device's own page (Tim, Dec 14 2026; device-home.js sends it back
// there after two idle minutes). The same views as app.py DEVICE_PAGES.
const SI_DEVICE_PAGES = [['home', 'Home'], ['positions', 'Set Ups'], ['wastelog', 'Waste'], ['timers', 'Timers'], ['prepboard', 'Prep Board'], ['zonereset', 'Zone Resets'], ['foodsafety', 'Food Safety']];
let siDevOpen = '';       // the device whose page is being picked
let siNewPage = '';       // the page picked for the device being made
function siDevPageLabel(page){ const p = SI_DEVICE_PAGES.find(x => x[0] === page); return p ? p[1] : ''; }
function siDevPagesHtml(attr, id, now){
  return `<span class="si-dev-pages" role="group" aria-label="Its page">${SI_DEVICE_PAGES.concat([['', 'No page']]).map(([v, label]) =>
    `<button type="button" class="si-dev-page${v === (now || '') ? ' is-on' : ''}" ${attr}="${v}"${id ? ` data-id="${escapeHtml(id)}"` : ''} aria-pressed="${v === (now || '')}">${label}</button>`).join('')}</span>`;
}

function siSignedIn(){ return !!(siIdentity.name || (typeof launchManager !== 'undefined' && launchManager)); }
// Set Ups' positions and its roster: Team Leads, directors and the admin
// team only, switch on or off (app.py LEAD_ONLY_KEYS). Until the server has
// said who's signed in here, the page doesn't guess; the server decides.
const SI_ANY_SIGN_IN_KEYS = ['breakCountdowns', 'completedBreaks'];
function siLeadKey(key){
  const section = STATE_SECTION_OF[key];
  return section === 'rosters' || (section === 'setups' && !SI_ANY_SIGN_IN_KEYS.includes(key));
}
// The store's PEAs (/pea: Levelset's board and Insights): Trainers and up
// (Tim, Dec 13 2026, from View as a Team Member: "I want to restrict this
// information for trainer and above"). A Team Member keeps their own scores
// (Home's Your PEA, their profile). app.py _trainer_or_up says the same.
function siTrainerOrUp(){
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  return !!siIdentity.name && ['trainer', 'lead', 'admin', 'director', 'manager'].includes(siIdentity.role);
}
function siLeadOrUp(){
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  return !!siIdentity.name && ['lead', 'admin', 'director', 'manager'].includes(siIdentity.role);
}
// Timers: Team Leads and up and the shared store devices (Manage → Team and
// sign-in → Shared store devices: the counter iPad), never a Team Member's or
// Trainer's own phone (Tim, Dec 14 2026: "restrict team members access to
// timers ... iPads that are designated for specific use need access to it,
// as well as team leads and up"). Someone signed in on a store device keeps
// it. app.py _timers_open says the same.
function siTimersOpen(){
  return siLeadOrUp() || !!siIdentity.device;
}
// Kitchen pages (Tim, Dec 17 2026: Food Safety and the Prep Board are "not
// relevant" to some team members and "unnecessary clutter", but stay on the
// kitchen team's pages; he picked "the hub decides by side, with
// exceptions"): Team Leads and up, the shared store devices and a device
// nobody signed in on (the kitchen iPad) always have them; a Team Member or
// Trainer has them unless the rosters say they work the front (Profiles'
// pfSideOf: most of their shifts there). Someone the rosters don't know yet
// keeps them. A person's own switch on Manage → Team and sign-in
// (`kitchenPages`: 'always' or 'never', a manager-only key) goes over the
// rosters. A look only, not a lock: nothing on these pages is private. It
// reads siIdentity, so View as shows the person's own.
const SI_KITCHEN_VIEWS = ['foodsafety', 'prepboard'];
function siKitchenPick(name){
  const picks = (typeof kitchenPages !== 'undefined' && kitchenPages && typeof kitchenPages === 'object') ? kitchenPages : {};
  if(!name) return '';
  const key = Object.keys(picks).find(k => siSamePerson(k, name));
  const v = key ? picks[key] : '';
  return v === 'always' || v === 'never' ? v : '';
}
function siKitchenSide(name){
  return typeof pfSideOf === 'function' ? pfSideOf(name) : '';
}
function siKitchenPagesShown(){
  if(siLeadOrUp() || siIdentity.device || !siIdentity.name) return true;
  const pick = siKitchenPick(siIdentity.name);
  if(pick) return pick === 'always';
  return siKitchenSide(siIdentity.name) !== 'foh';
}
// ===== Role areas (Tim, Dec 11 2026) =====
// A Team Lead's focus on the leader list (leaderRoster, Manage → Team and
// sign-in; only directors, the Admin Team and the manager PIN change it)
// opens that role's area in full: "Dominique Miller and Jacob Cantu to have
// special and full access to the talent page ... something similar for each
// role but let's start with talent". A new role's area is one line here and
// in app.py ROLE_AREAS (tests/test_role_areas.py checks the two match). It
// reads siIdentity, so View as shows a Talent Leader's Talent as theirs.
const ROLE_AREAS = {'Talent Leader': 'talent'};
const ROLE_AREA_LABELS = {talent: 'Talent'};
function siSamePerson(a, b){
  const k = n => String(n || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  if(!k(a) || !k(b)) return false;
  return k(a) === k(b) || (typeof rnSame === 'function' && rnSame(a, b));
}
function siAreas(){
  if(!siIdentity || !siIdentity.name || siIdentity.role !== 'lead') return [];
  const roster = typeof leaderRoster !== 'undefined' && Array.isArray(leaderRoster) ? leaderRoster : [];
  const out = new Set();
  roster.forEach(d => {
    if(d && siSamePerson(d.name, siIdentity.name)) (Array.isArray(d.roles) ? d.roles : []).forEach(r => { if(ROLE_AREAS[r]) out.add(ROLE_AREAS[r]); });
  });
  return [...out];
}
function siAreaLead(area){ return siAreas().includes(area); }
function siMayChange(key){
  if(typeof vaActive === 'function' && vaActive()) return false;   // View as is a look only (view-as.js)
  if(siIdentity.known && siLeadKey(key) && !siLeadOrUp()) return false;
  if(!siIdentity.required) return true;
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  const role = siIdentity.name ? siIdentity.role : '';
  if(role === 'lead' || role === 'admin' || role === 'director' || role === 'manager') return true;
  const section = STATE_SECTION_OF[key] || 'misc';
  if((role === 'member' || role === 'trainer') && SI_MEMBER_SECTIONS.includes(section)) return true;
  return !!siIdentity.device && ((STATE_SECTIONS.waste || []).includes(key) || SI_DEVICE_EXTRA_KEYS.includes(key));
}
// Why a change was put back, in a line.
function siWhy(keys){
  if(typeof vaActive === 'function' && vaActive()) return 'You’re viewing as someone else, so changes aren’t saved. Tap Back to me to make changes.';
  const sections = new Set(keys.map(k => STATE_SECTION_OF[k] || 'misc'));
  if(sections.has('setups') || sections.has('rosters')) return 'Team Leads change Set Ups. Sign in with your clock-in PIN.';
  if(!siSignedIn() && !siIdentity.device) return 'Sign in with your clock-in PIN to make changes.';
  if(sections.has('safe')) return 'Team Leads do the Safe Count. Sign in with your clock-in PIN.';
  return 'That needs your own sign-in. Sign in with your clock-in PIN.';
}

function siRender(){
  if(typeof renderInitialsBadge === 'function') renderInitialsBadge();
  if(typeof rlSyncTab === 'function') rlSyncTab();     // Roles: Team Leads and up
  if(typeof psSync === 'function') psSync();           // Tasks: start over as whoever signed in
  if(typeof wasteSyncPerson === 'function') wasteSyncPerson();   // Waste: the counts are the signed-in person's
  if(typeof calSyncPerson === 'function') calSyncPerson();       // Calendar: the kinds of event they show
  if(typeof ctSyncPerson === 'function') ctSyncPerson();         // Calendar: whose Talent and Meetings tabs
  const sheet = document.getElementById('siSheet');
  if(sheet && sheet.classList.contains('active')) siDraw();
  siRenderSettings();
}

// ----- The sheet -----
// Asked at load on a phone nobody's signed in on (accounts.js), once a day
// here, so a shared iPad left signed out isn't asked every reload.
const SI_ASKED_KEY = 'cfaBudaSignInAsked';
function siAskToday(){
  try{
    if(localStorage.getItem(SI_ASKED_KEY) === today) return false;
    localStorage.setItem(SI_ASKED_KEY, today);
  }catch(e){ /* private window: ask */ }
  return true;
}

function siOpen(reason){
  // View as is a look only (view-as.js): never the sign-in sheet. It sat over
  // the page being looked at whenever a save was put back, and its Sign out
  // signed the viewer out for real (Dec 13 2026, "a freeze of the app"). A
  // line says why instead.
  if(typeof vaActive === 'function' && vaActive()){
    if(reason && typeof showToast === 'function') showToast(reason);
    return;
  }
  // Nobody signed in here: the log in page, not the sheet (Tim, Dec 19
  // 2026; log-in.js). Someone signed in (a Team Lead's PIN for a change,
  // Who's signed in) keeps the sheet.
  if(!siIdentity.name && !siIdentity.device && typeof lgOpen === 'function' && lgOpen(reason)) return;
  // Opened by a change (waste, a zone check) with nobody signed in: say why.
  siReason = reason || (typeof hubLockedOut === 'function' && hubLockedOut() ? 'Sign in with your clock-in PIN to see Set Ups, the schedule and the rest of the hub.'
    : siIdentity.required && !siSignedIn() && !siIdentity.device ? 'Sign in with your clock-in PIN to make changes.' : '');
  const sheet = document.getElementById('siSheet');
  if(!sheet) return;
  sheet.classList.add('active');
  siDraw();                      // after it shows, so Google's button can draw
  // The cursor in the PIN box on a computer. Not on a phone (Tim, Oct 27
  // 2026: "it won't let me click sign in"): there it can bring the keyboard
  // up and move the sheet under the finger, so a tap meant for Google's
  // button lands somewhere else.
  const pin = document.getElementById('siPin');
  if(pin && !(window.matchMedia && matchMedia('(pointer: coarse)').matches)) setTimeout(() => pin.focus(), 50);
}
function siClose(){
  const sheet = document.getElementById('siSheet');
  if(sheet) sheet.classList.remove('active');
  siReason = '';
  siGoogle = false;
}
function siDraw(){
  const body = document.getElementById('siBody');
  if(!body) return;
  const roleLabel = typeof acRoleLabel === 'function' ? acRoleLabel(siIdentity.role) : '';
  const device = siIdentity.device ? `<p class="si-device">This is the <b>${escapeHtml(siIdentity.device)}</b>, a shared store device: it logs waste, zone resets and the Prep Board as itself.</p>` : '';
  const signedIn = siIdentity.name
    ? `<p class="si-who">Signed in as <b>${escapeHtml(siIdentity.name)}</b>${roleLabel ? ` · ${escapeHtml(roleLabel)}` : ''}</p>
       ${siIdentity.device ? '<p class="si-hint">After 10 minutes without a tap, this goes back to being the shared device.</p>' : ''}
       <button type="button" class="btn btn-primary si-me" data-si-me>Open my page</button>
       <button type="button" class="btn btn-ghost si-out" data-si-out>Sign out</button>`
    : '';
  // Signed in but this needs someone else (a Team Lead): their PIN right here.
  const handOver = siIdentity.name && siReason;
  // Nobody in yet: the sheet is for signing in, and says so (Dec 8 2026).
  const title = document.getElementById('siTitle');
  if(title) title.textContent = siIdentity.name && !handOver ? 'Who’s signed in' : 'Sign in';
  body.innerHTML = `
    ${siReason ? `<p class="si-reason" role="alert">${escapeHtml(siReason)}</p>` : ''}
    ${device}
    ${signedIn && !handOver ? signedIn : `${handOver ? signedIn : ''}<form class="si-form" data-si-form>
      <label for="siPin">${handOver ? 'A Team Lead’s clock-in PIN' : 'Clock-in PIN'}</label>
      <input id="siPin" type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" autocomplete="off">
      <button type="submit" class="btn btn-primary" ${siBusy ? 'disabled' : ''}>Sign in</button>
      <p class="si-hint">Your 6-digit clock-in PIN.</p>
    </form>${!handOver && typeof acGoogleClientId !== 'undefined' && acGoogleClientId ? (siGoogle ? `
    <div class="ac-or"><span>or</span></div><div id="siGoogleBtn" class="ac-google"></div><p class="si-hint">Directors: your store Google account.</p>` : `
    <button type="button" class="ld-link si-google-go" data-si-google>Director? Sign in with Google</button>`) : ''}`}`;
  // The PIN comes first (Tim, Nov 11 2026): Google's button, and its script,
  // only once a director asks for it.
  if(siGoogle && typeof acMountGoogle === 'function') acMountGoogle();
}

async function siSignIn(pin){
  siBusy = true; siDraw();
  try{
    const res = await fetch(`${API_BASE}/api/manager/login`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({pin})});
    const data = await res.json().catch(() => ({}));
    if(!res.ok){ siReason = data.error || 'That PIN didn’t work.'; return; }
    await acSignedIn(Object.assign({via: 'pin'}, data), true);
    siClose();
  }catch(err){
    siReason = 'Couldn’t reach the hub. Check the connection and try again.';
  }finally{
    siBusy = false;
    if(document.getElementById('siSheet').classList.contains('active')) siDraw();
  }
}

document.addEventListener('submit', e => {
  const form = e.target.closest('[data-si-form]');
  if(!form) return;
  e.preventDefault();
  const pin = ((document.getElementById('siPin') || {}).value || '').trim();
  if(siBusy) return;
  // An empty box used to stop the tap without a word (iPhones don't show the
  // browser's "fill this out" note): say what's missing.
  if(!pin){ siReason = 'Type your clock-in PIN first, then tap Sign in.'; siDraw(); return; }
  siSignIn(pin);
});
document.addEventListener('click', e => {
  if(e.target.closest('[data-si-close]') || e.target.id === 'siSheet'){ siClose(); return; }
  if(e.target.closest('[data-si-out]')){ acSignOut(); return; }
  if(e.target.closest('[data-si-me]')){ siClose(); if(typeof mpOpenMine === 'function') mpOpenMine(); return; }
  if(e.target.closest('[data-si-google]')){ siGoogle = true; siDraw(); return; }
  const go = e.target.closest('[data-si-open]');
  if(go){ siOpen(); return; }
});

// ----- A change this sign-in can't make: put it back, and ask -----
// storage.js calls this as a save starts, so what it sends (and what it
// counts as sent) never holds a change the server would drop.
let siQuiet = false;      // the page's own upkeep at load (nobody tapped anything)
function siGateLocal(){
  if(!siIdentity.known) return;
  const current = stateSections(stateSnapshot()), parts = {}, blocked = [];
  Object.keys(current).forEach(name => {
    if(!(name in stateBase) || current[name] === savedSections[name]) return;
    const mine = JSON.parse(current[name]);
    stateDiff(stateBase[name] || {}, mine).forEach(op => {
      const key = op.p[0];
      if(siMayChange(key)) return;
      if(!blocked.includes(key)) blocked.push(key);
      parts[name] = parts[name] || mine;
      if(stateHas(stateBase[name], key)) parts[name][key] = JSON.parse(JSON.stringify(stateBase[name][key]));
      else delete parts[name][key];
    });
  });
  if(!blocked.length) return;
  stateAdoptLocal(parts);
  if(typeof stateRerender === 'function') stateRerender();
  if(!siQuiet) siOpen(siWhy(blocked));
}

// ----- Manage → Team and sign-in (in Settings until Dec 3 2026) -----
function siRenderSettings(){
  const root = document.getElementById('signInRoot');
  if(!root) return;
  const manager = typeof launchManager !== 'undefined' && launchManager;
  const card = document.getElementById('signInCard');
  if(card) card.style.display = manager ? '' : 'none';
  if(!manager) return;
  if(siDevices === null){ siDevices = []; siLoadDevices(); }
  const gaps = typeof hcPinGaps === 'function' && typeof hcData !== 'undefined' && hcData ? hcPinGaps() : null;
  const on = !!siIdentity.required;
  const devIcon = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M11 18h2"/></svg>';
  // The look (Tim, Dec 8 2026): the switch as a switch with what it means
  // now, the store devices as rows, Remove said in words.
  root.innerHTML = `${typeof lkHtml === 'function' ? lkHtml() : ''}
    <label class="si-switch${on ? ' is-on' : ''}">
      <span class="si-switch-text"><span class="si-switch-h">Require sign-in <i class="si-state">${on ? 'On' : 'Off'}</i></span>
        <span class="si-switch-p">${on ? 'Only the team sees the hub. Every change needs a sign-in (a clock-in PIN, Google, or a shared store device), and a phone nobody signed in on sees only the log in page, Our Why and Training Guides: no Set Ups, schedules, sales, Lists or calendar.' : 'Anyone with the link can see Set Ups, the schedule, sales and the calendar, and a phone nobody signed in on can log waste and zone checks. Turn it on once the store devices below are set up. Set Ups is Team Leads and up either way.'}</span></span>
      <input type="checkbox" class="si-toggle" role="switch" data-si-require ${on ? 'checked' : ''} aria-label="Require sign-in">
    </label>
    <p class="si-gap${gaps && gaps.missing.length ? ' is-warn' : ''}">${gaps ? (gaps.missing.length ? `<b>${gaps.missing.length} on the schedule ${gaps.missing.length === 1 ? 'has' : 'have'} no PIN on file</b> (Profiles → Team → PIN on file): they couldn’t get in with this on.` : 'Everyone on the schedule has a PIN on file.') : 'Check Profiles → Team → PIN on file before turning this on.'}</p>
    <h4>Shared store devices</h4>
    <p class="dir-note">A shared device (the kitchen iPad, the counter tablet, a store phone) logs waste, zone resets and the Prep Board without a PIN, signed as the device, and keeps seeing the floor with sign-in required. Give each one its page (the waste iPad on Waste, the timers iPad on Timers) and it goes back there by itself after two minutes without a tap. Make each one a store device before turning sign-in on. Anything else on it needs a personal PIN, which goes back to the device after 10 minutes without a tap.</p>
    ${siDevices.length ? `<ul class="si-devs">${siDevices.map(d => `<li class="si-dev"><i class="si-dev-ic">${devIcon}</i><span class="si-dev-main"><b>${escapeHtml(d.name)}</b><small>Added ${escapeHtml(d.addedAt ? new Date(d.addedAt * 1000).toLocaleDateString('en-US', {month: 'short', day: 'numeric'}) : '')}${d.by ? ` by ${escapeHtml(d.by)}` : ''}</small></span><button type="button" class="si-dev-del si-dev-pick${d.page ? '' : ' is-unset'}" data-si-device-pick="${escapeHtml(d.id)}" aria-expanded="${siDevOpen === d.id}">${d.page ? `Stays on ${siDevPageLabel(d.page)}` : 'Set its page'}</button><button type="button" class="si-dev-del" data-si-device-del="${escapeHtml(d.id)}" aria-label="Remove ${escapeHtml(d.name)}">Remove</button>${siDevOpen === d.id ? `<span class="si-dev-ask"><small>The page this device goes back to after two minutes without a tap.</small>${siDevPagesHtml('data-si-device-page', d.id, d.page)}</span>` : ''}</li>`).join('')}</ul>` : '<p class="dir-empty">None yet.</p>'}
    <form class="si-dev-form" data-si-device-form>
      <span class="si-dev-ic">${devIcon}</span>
      <input type="text" id="siDeviceName" placeholder="This device’s name, e.g. Kitchen iPad" maxlength="40" required autocomplete="off">
      <span class="si-dev-ask"><small>Its page: where it goes back to after two minutes without a tap.</small>${siDevPagesHtml('data-si-new-page', '', siNewPage)}</span>
      <button type="submit" class="btn btn-primary dir-btn">Make this a shared device</button>
    </form>
    <p class="dir-note">This signs you out on this device; it stays signed in as the device until it’s removed here.</p>`;
}
async function siLoadDevices(){
  try{
    const res = await fetch(`${API_BASE}/api/devices`);
    if(res.ok){ siDevices = (await res.json()).devices || []; siRenderSettings(); }
  }catch(err){ /* shown as none; Manage can be reopened */ }
}
document.addEventListener('change', async e => {
  if(!e.target.matches('[data-si-require]')) return;
  const on = e.target.checked;
  // What it does since reads close too (Dec 6 2026), and who it would shut out.
  if(on){
    const gaps = typeof hcPinGaps === 'function' && typeof hcData !== 'undefined' && hcData ? hcPinGaps() : null;
    const out = gaps && gaps.missing.length ? ` Right now that is ${gaps.missing.length} on the schedule.` : '';
    if(!(await hubConfirm({title: 'Require sign-in to see the hub?', body: `A phone nobody is signed in on will see only the log in page, Our Why and Training Guides. Anyone without a PIN on file can’t get in.${out} You can turn it off here at any time.`, ok: 'Turn it on'}))){ e.target.checked = false; return; }
  }
  try{
    const res = await fetch(`${API_BASE}/api/settings/sign-in`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({requireSignIn: on})});
    const data = await res.json();
    if(!res.ok) throw new Error(data.error || 'Couldn’t save.');
    siIdentity.required = !!data.requireSignIn;
    showToast(siIdentity.required ? 'Sign-in is required for every change' : 'Sign-in is no longer required');
  }catch(err){
    e.target.checked = !on;
    showToast(err.message || 'Couldn’t reach the hub.');
  }
  siRender();
});
document.addEventListener('submit', async e => {
  if(!e.target.closest('[data-si-device-form]')) return;
  e.preventDefault();
  const name = (document.getElementById('siDeviceName') || {}).value || '';
  if(!name.trim()) return;
  if(!(await hubConfirm({title: `Make this device “${name.trim()}”?`, body: 'You’re signed out here, and it stays signed in as the device.', ok: 'Make it the device'}))) return;
  try{
    const res = await fetch(`${API_BASE}/api/devices`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: name.trim(), page: siNewPage})});
    const data = await res.json();
    if(!res.ok) throw new Error(data.error || 'Couldn’t save.');
    location.reload();
  }catch(err){ showToast(err.message || 'Couldn’t reach the hub.'); }
});
document.addEventListener('click', async e => {
  // A store device's page: the row's button opens the choices in place.
  const pick = e.target.closest('[data-si-device-pick]');
  if(pick){ siDevOpen = siDevOpen === pick.dataset.siDevicePick ? '' : pick.dataset.siDevicePick; siRenderSettings(); return; }
  const np = e.target.closest('[data-si-new-page]');
  if(np){
    // No redraw: it would clear the name being typed.
    siNewPage = np.dataset.siNewPage;
    np.parentElement.querySelectorAll('.si-dev-page').forEach(b => { const on = b === np; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
    return;
  }
  const pg = e.target.closest('[data-si-device-page]');
  if(pg){
    try{
      const res = await fetch(`${API_BASE}/api/devices`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: pg.dataset.id, page: pg.dataset.siDevicePage})});
      const data = await res.json().catch(() => ({}));
      if(!res.ok) throw new Error(data.error || 'Couldn’t save.');
      siDevices = data.devices || []; siDevOpen = '';
      siRenderSettings();
      showToast(pg.dataset.siDevicePage ? `Stays on ${siDevPageLabel(pg.dataset.siDevicePage)}. It picks this up at its next reload.` : 'No page set');
    }catch(err){ showToast(err.message || 'Couldn’t reach the hub.'); }
    return;
  }
  const del = e.target.closest('[data-si-device-del]');
  if(!del) return;
  const d = (siDevices || []).find(x => x.id === del.dataset.siDeviceDel);
  if(!d || !(await hubConfirm({title: `Remove ${d.name}?`, body: 'It’s signed out within a minute.', ok: 'Remove', danger: true}))) return;
  try{
    const res = await fetch(`${API_BASE}/api/devices`, {method: 'DELETE', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({id: d.id})});
    if(res.ok){ siDevices = (await res.json()).devices || []; siRenderSettings(); }
  }catch(err){ showToast('Couldn’t reach the hub.'); }
});
