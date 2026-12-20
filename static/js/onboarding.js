// ===== ONBOARDING A NEW TEAM MEMBER: ONE MARK (Tim, Dec 17 2026) =====
// "address the disunity between profiles, new hires, pin reports ... if we
// add a pin report, there should be some kind of addressing of a variance of
// new people on the pin list, and then some way to assign them in training".
// He picked "Build it as proposed" (project files, onboarding/).
//
// Someone new on the PIN list who was never set up waits as one row on Needs
// you ("2 new team members to set up"), and right after a PIN report is
// saved the report says so under its card. Admin → Onboarding sets each up
// once, on their Profiles record (onboarding.py): the name the schedule has
// for them, their hire date, and In training. Every page then reads that one
// answer (app.py _training_now): New Hires, Set Ups' New tag, Home's new hire
// card and the leaders' "new hires on today" line; Day 1 is their first
// shift, the window 60 days, and "Done training" on their New Hires card
// ends it early.
//
// For those who keep New Hires in full (hcTalentFull: directors, the Admin
// Team, the manager PIN, a Talent Leader), never under View as. Kept in
// memory only. English only (leaders).

const OB_EVERY = 5 * 60 * 1000;
const OB_ROLE = {member: 'Team Member', trainer: 'Trainer', lead: 'Team Lead'};
let obData = null;          // {today, waiting: [...], people: [{name, side}]}
let obAt = 0, obLoading = null;
let obForm = null;          // the page's answers: {rows: [{name, role, joined, matches, sched, hire, training, first}], busy, error}

function obShown(){
  if(typeof vaActive === 'function' && vaActive()) return false;
  return typeof hcTalentFull === 'function' && hcTalentFull();
}
function obEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(String(s == null ? '' : s)) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function obInitials(name){ return String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''); }
function obDay(iso){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
}
function obTime(t){
  const m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
  if(!m) return String(t || '');
  let h = +m[1]; const ap = h >= 12 ? 'p' : 'a';
  h = h % 12 || 12;
  return `${h}${m[2] === '00' ? '' : ':' + m[2]}${ap}`;
}
function obPlural(n, one, many){ return `${n} ${n === 1 ? one : (many || one + 's')}`; }

async function obLoad(force){
  if(!obShown()){ if(obData){ obData = null; obChanged(); } return obData; }
  if(obLoading) return obLoading;
  if(!force && obData && Date.now() - obAt < OB_EVERY) return obData;
  obLoading = (async () => {
    try{
      const r = await fetch('/api/team/onboarding', {credentials: 'same-origin', cache: 'no-store'});
      if(r.ok){ obData = await r.json(); obAt = Date.now(); obChanged(); }
    }catch(e){ /* no signal: Needs you asks again */ }
    obLoading = null;
    return obData;
  })();
  return obLoading;
}
function obChanged(){
  if(typeof nyCache !== 'undefined') nyCache.at = 0;
  if(typeof bnavSync === 'function') bnavSync();
  const v = document.getElementById('needsyouView');
  if(v && v.classList.contains('active') && typeof renderNeedsYou === 'function') renderNeedsYou();
  const o = document.getElementById('onboardingView');
  if(o && o.classList.contains('active') && !(obForm && obForm.busy)) renderOnboarding();
}
function obWaiting(){ return obShown() && obData && Array.isArray(obData.waiting) ? obData.waiting : []; }

// Needs you (needs-you.js nyItems): one row while anyone waits.
function obNeedsYou(){
  const w = obWaiting();
  if(!w.length) return [];
  const names = w.slice(0, 3).map(p => p.name.split(' ')[0]).join(', ') + (w.length > 3 ? ` and ${w.length - 3} more` : '');
  return [{now: false, label: 'New team members', what: `${obPlural(w.length, 'new team member')} to set up`,
           meta: `${names} · hire date and In training, once`, go: 'newhires:setup', open: () => obOpen()}];
}
window.obNeedsYou = obNeedsYou;
window.obWaiting = obWaiting;
window.obShown = obShown;

// Right after a PIN report is saved (accounts.js): who is new, under its card.
async function obAfterPins(){
  await obLoad(true);
  const old = document.getElementById('obPinCard');
  if(old) old.remove();
  const w = obWaiting();
  const card = document.getElementById('pinListCard');
  if(!w.length || !card) return;
  const el = document.createElement('section');
  el.className = 'ob-pin';
  el.id = 'obPinCard';
  el.innerHTML = `<div class="ob-pin-top"><span class="ob-pin-n">${w.length}</span>
      <div><h3 class="ob-pin-title">${w.length === 1 ? 'New on the PIN list' : 'New on the PIN list'}</h3>
      <p class="ob-pin-sub">Set each one up once: their hire date, the name the schedule has for them, and whether they’re in training. New Hires, Set Ups and Home all read it.</p></div></div>
    <ul class="ob-pin-list">${w.map(p => `<li><span class="ob-init" aria-hidden="true">${obEsc(obInitials(p.name))}</span><span>${obEsc(p.name)}</span><small>${obEsc(OB_ROLE[p.role] || '')}</small></li>`).join('')}</ul>
    <div class="ob-actions"><button type="button" class="ob-btn" data-ob-later>Later</button><button type="button" class="ob-btn is-go" data-ob-open>Set ${w.length === 1 ? 'them' : `all ${w.length}`} up</button></div>`;
  card.after(el);
}
window.obAfterPins = obAfterPins;

// ----- the page: Admin → Onboarding (/admin/onboarding) ------------------------
// Tim, Dec 17 2026: "it'd be nice if Onboarding was a standalone tab filed
// under admin ... theres a lot that will go into properly onboarding
// someone". The home for bringing someone on: who waits to be set up, each
// as a block (a row across on a computer), one save; then the ways in (Add
// a team member, the PIN report, New Hires). More steps land here later.
function obOpen(){
  if(!obShown()) return;
  if(typeof launchShowTab === 'function') launchShowTab('onboarding');
}
window.obOpen = obOpen;

function obRowsFrom(waiting){
  const had = obForm ? obForm.rows : [];
  return waiting.map(p => had.find(r => r.name === p.name) || {
    name: p.name, role: p.role, joined: p.joined, matches: p.matches || [],
    sched: p.match || '', hire: p.hireDate || '', training: !!p.training, first: p.firstShift || null});
}

function obPersonHtml(r, i){
  const chips = r.matches.map(m => `<button type="button" class="ob-chip" aria-pressed="${r.sched === m.name}" data-ob-sched="${i}" data-name="${obEsc(m.name)}">${obEsc(m.name)}<small>${m.side === 'boh' ? 'Kitchen' : 'Front'}</small></button>`).join('')
    + `<button type="button" class="ob-chip" aria-pressed="${!r.sched}" data-ob-sched="${i}" data-name="">Not on it yet</button>`;
  const first = r.sched && r.first && r.first.date
    ? `First shift ${obDay(r.first.date)}${r.first.start ? ', ' + obTime(r.first.start) : ''}: that’s Day 1.`
    : 'Day 1 is their first shift on the schedule, found by itself.';
  return `<li class="ob-person">
    <div class="ob-who"><span class="ob-init" aria-hidden="true">${obEsc(obInitials(r.name))}</span>
      <div><b>${obEsc(r.name)}</b><small>${obEsc(OB_ROLE[r.role] || '')}${r.joined ? ` · on the PIN list since ${obEsc(obDay(r.joined))}` : ''}</small></div></div>
    <div class="ob-field"><span class="ob-k">On the schedule as</span><div class="ob-chips">${chips}</div>
      ${r.matches.length ? '' : '<p class="ob-note">Nobody on the schedule matches yet.</p>'}</div>
    <label class="ob-field ob-date"><span class="ob-k">Hire date</span><input type="date" value="${obEsc(r.hire)}" data-ob-hire="${i}"></label>
    <div class="ob-field ob-train"><span class="ob-k">In training</span>
      <button type="button" class="ob-switch" role="switch" aria-checked="${r.training}" aria-label="${obEsc(r.name)} in training" data-ob-train="${i}"><i></i></button>
      <p class="ob-note">${r.training ? `${obEsc(first)} New Hires, the New tag on Set Ups and their Home card for 60 days.` : 'Off: not on New Hires or tagged New (a rehire or a transfer).'}</p></div>
    <button type="button" class="ob-notnew" data-ob-notnew="${obEsc(r.name)}">Not a new hire</button>
  </li>`;
}

function obWaysHtml(){
  const ways = [];
  if(typeof hcAllowed === 'function' && hcAllowed() && typeof tlAddMember === 'function')
    ways.push(['addmember', 'Add a team member', 'Someone just hired: name, PIN, role and hire date in one save']);
  if(typeof acOwner !== 'undefined' && acOwner)
    ways.push(['pinreport', 'Clock-in PIN report', 'Upload the store’s report: anyone new shows up above']);
  ways.push(['newhires', 'New Hires', 'Their first 60 days: plan, shifts and PEAs']);
  return `<h3 class="ob-eyebrow">Bring someone on</h3><div class="ob-ways">${ways.map(([k, t, a]) =>
    `<button type="button" class="ob-way" data-ob-way="${k}"><span><b>${obEsc(t)}</b><small>${obEsc(a)}</small></span><span class="ob-chev" aria-hidden="true">›</span></button>`).join('')}</div>`;
}

function renderOnboarding(){
  const root = document.getElementById('onboardingRoot');
  if(!root) return;
  if(!obShown()){ root.innerHTML = '<p class="ob-note">For directors, the Admin Team and Talent Leaders.</p>'; return; }
  if(!obData){ root.innerHTML = '<p class="ob-note">Loading…</p>'; obLoad(true).then(() => { if(obData) renderOnboarding(); }); return; }
  const rows = obRowsFrom(obWaiting());
  obForm = {rows, busy: obForm ? obForm.busy : false, error: obForm ? obForm.error : ''};
  const n = rows.length;
  const head = `<div class="ob-page-head"><button type="button" class="ob-back" data-launch-go="admin">‹ Admin</button>
      <h2 class="ob-page-title">Onboarding</h2>
      <p class="ob-sub">Bringing someone onto the team. Each person is set up once, and every page reads it.</p></div>`;
  const waiting = n ? `<h3 class="ob-eyebrow">Waiting to be set up · ${n}</h3>
      <p class="ob-sub">New on the PIN list: the name the schedule has for them, their hire date, and whether they’re in training.</p>
      <ul class="ob-people">${rows.map(obPersonHtml).join('')}</ul>
      ${obForm.error ? `<p class="ob-error" role="alert">${obEsc(obForm.error)}</p>` : ''}
      <div class="ob-actions"><button type="button" class="ob-btn is-go" data-ob-save ${obForm.busy ? 'disabled' : ''}>${obForm.busy ? 'Saving…' : n === 1 ? 'Save' : `Save all ${n}`}</button></div>`
    : `<div class="ob-done"><b>Everyone new is set up</b><span>Someone new on the next PIN report shows up here.</span></div>`;
  root.innerHTML = head + waiting + obWaysHtml();
}
window.renderOnboarding = renderOnboarding;

async function obSave(){
  if(!obForm || obForm.busy) return;
  const missing = obForm.rows.find(r => !/^\d{4}-\d{2}-\d{2}$/.test(r.hire));
  if(missing){ obForm.error = `${missing.name}: their hire date, please.`; return renderOnboarding(); }
  obForm.busy = true; obForm.error = ''; renderOnboarding();
  try{
    const r = await fetch('/api/team/onboarding', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({people: obForm.rows.map(x => ({name: x.name, scheduleName: x.sched, hireDate: x.hire, training: x.training}))})});
    const d = await r.json().catch(() => ({}));
    if(!r.ok) throw new Error(d.error || 'Not saved, try again.');
    const n = obForm.rows.length;
    obData = d; obAt = Date.now(); obForm = null;
    obChanged(); renderOnboarding();
    const pin = document.getElementById('obPinCard');
    if(pin) pin.remove();
    if(typeof showToast === 'function') showToast(`${obPlural(n, 'person', 'people')} set up`);
    if(typeof nhLoad === 'function') nhLoad();
    if(typeof thLoad === 'function' && typeof thData !== 'undefined' && thData) thLoad(true);
  }catch(e){
    if(obForm){ obForm.busy = false; obForm.error = e.message; renderOnboarding(); }
  }
}

// Already on the team, only new to the PIN list (Tim, Dec 18 2026:
// Katherine Gomez was listed the day a PIN was set for her). Off the list
// for good, not in training, no hire date guessed.
async function obNotNew(name){
  if(!name || (obForm && obForm.busy)) return;
  if(typeof hubConfirm === 'function' && !(await hubConfirm({title: `${name} isn’t a new hire?`, body: 'They come off this list and stay off New Hires and the New tag on Set Ups. Nothing else on their profile changes.', ok: 'Not a new hire'}))) return;
  try{
    const r = await fetch('/api/team/onboarding', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name, notNew: true})});
    const d = await r.json().catch(() => ({}));
    if(!r.ok) throw new Error(d.error || 'Not saved, try again.');
    obData = d; obAt = Date.now();
    if(obForm) obForm.rows = obForm.rows.filter(x => x.name !== name);
    obChanged(); renderOnboarding();
    if(typeof showToast === 'function') showToast(`${name.split(' ')[0]} is off the list`);
  }catch(e){ if(typeof showToast === 'function') showToast(e.message); }
}
window.obNotNew = obNotNew;

// Done training, from their New Hires card (trainee-hours.js).
async function obDone(name){
  if(!name) return;
  if(typeof hubConfirm === 'function' && !(await hubConfirm({title: `${name} done training?`, body: 'They come off New Hires, the New tag on Set Ups and their new hire card on Home from today. Their hours and PEAs are kept.', ok: 'Done training'}))) return;
  try{
    const r = await fetch('/api/team/onboarding', {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name, done: true})});
    const d = await r.json().catch(() => ({}));
    if(!r.ok) throw new Error(d.error || 'Not saved, try again.');
    if(typeof showToast === 'function') showToast(`${name.split(' ')[0]} is done training`);
    if(typeof thLoad === 'function') thLoad(true);
    if(typeof nhLoad === 'function') nhLoad();
  }catch(e){ if(typeof showToast === 'function') showToast(e.message); }
}
window.obDone = obDone;

document.addEventListener('click', e => {
  if(e.target.closest('[data-ob-open]')){ obOpen(); return; }
  if(e.target.closest('[data-ob-later]')){ const c = document.getElementById('obPinCard'); if(c) c.remove(); return; }
  const done = e.target.closest('[data-th-done]');
  if(done){ obDone(done.getAttribute('data-th-done')); return; }
  if(!e.target.closest('#onboardingRoot')) return;
  const way = e.target.closest('[data-ob-way]');
  if(way){
    const k = way.getAttribute('data-ob-way');
    if(k === 'addmember' && typeof tlAddMember === 'function') tlAddMember();
    else if(k === 'pinreport'){ launchShowTab('manage'); if(typeof manageShowTab === 'function') manageShowTab('uploads', 'replace'); }
    else launchShowTab(k);
    return;
  }
  if(!obForm) return;
  if(e.target.closest('[data-ob-save]')) return obSave();
  const nn = e.target.closest('[data-ob-notnew]');
  if(nn) return obNotNew(nn.getAttribute('data-ob-notnew'));
  const s = e.target.closest('[data-ob-sched]');
  if(s){
    const r = obForm.rows[+s.getAttribute('data-ob-sched')];
    if(r){ r.sched = s.getAttribute('data-name') || ''; if(!r.matches.some(m => m.name === r.sched && r.first)) r.first = null; renderOnboarding(); }
    return;
  }
  const t = e.target.closest('[data-ob-train]');
  if(t){ const r = obForm.rows[+t.getAttribute('data-ob-train')]; if(r){ r.training = !r.training; renderOnboarding(); } }
});
document.addEventListener('change', e => {
  const h = e.target.closest && e.target.closest('[data-ob-hire]');
  if(h && obForm){ const r = obForm.rows[+h.getAttribute('data-ob-hire')]; if(r) r.hire = h.value; }
});

// When to ask: once the sign-in is known, when Hub, Needs you, Manage or
// New Hires opens, and every few minutes while the phone is in use.
(function(){
  const pages = ['hub', 'needsyou', 'manage', 'newhires', 'admin', 'profiles', 'onboarding'];
  if(typeof activateView === 'function'){
    const open0 = activateView;
    activateView = function(view){
      const out = open0.apply(this, arguments);
      const v = document.querySelector('.view.active');
      const now = v ? v.id.replace(/View$/, '') : '';
      if(pages.includes(now)) obLoad();
      return out;
    };
  }
  setTimeout(() => obLoad(), 3000);
  setInterval(() => { if(!document.hidden) obLoad(); }, OB_EVERY);
})();
