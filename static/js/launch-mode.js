// ===== LAUNCH MODE =====
// While the team is getting started, the site shows only Home and the
// essentials: Set Ups, Schedule, Waste, Lists, the store's Calendar and
// Forms. The Lists tab opens Zone Reset & Walkthroughs in one tap; Timers,
// Food Safety Walkthrough, Daily Safe Count and the Prep Board are pills at
// the top of each list page (the Prep Board moved in from its own tab; Tim,
// Oct 28 2026). On the full site the Prep Board stays under Tools. The rest of Tools (Know the Numbers, the Forecast, CEM
// Insights) is on the full site only (Tim, Oct 27 2026). Everything else is still there:
// a device signed in with the manager PIN (Manage tab) sees every tab again,
// and a manager can turn launch mode off for everyone in Manage.
//
// The <body> starts with class "launch-mode" so the full menu never flashes
// on a team member's phone; it comes off once a manager session is found.
// Tabs marked .full-only hide in launch mode, .launch-only ones show only in it.
//
// Private data (PEA ratings, people data) only reaches manager sessions
// (app.py PRIVATE_SECTIONS), so signing in fetches it right away, and
// locking reloads the page to clear it from the device.

const LAUNCH_VIEWS = ['home', 'hub', 'positions', 'schedule', 'wastelog', 'scoreboard', 'zonereset', 'huddle', 'timers', 'foodsafety', 'safecount', 'prepboard', 'calendar', 'tasks', 'forms', 'manage', 'headcount', 'talent', 'newhires', 'trials', 'guides', 'pea', 'celebrate', 'ourwhy', 'hospitality', 'leaderboards', 'vendors', 'admin', 'points', 'onboarding', 'changefund', 'payscale', 'needsyou', 'roles'];
// Tasks (the Pass, pass.js) is off every tab for now (Tim, Dec 4 2026: "No
// one is using it right now so its just taking up precious realestate ... It
// will definitely be a future feature so we can still keep it in the hub,
// just not on any tabs"). Off: no tab, no bar button, no Hub row, no Home
// lines, no Edit Home choice, no Profiles line, no ticket badge, and no
// calls to /api/pass for any of them. The page, its code, its address
// (/tasks) and every ticket are kept as they are. true brings it all back;
// pass_api.SHOWN must say the same (tests/test_tasks_hidden.py).
const TASKS_SHOWN = false;
function tasksShown(){ return TASKS_SHOWN; }
// The same for Roles, and the Tools tab on a computer (Tim, Dec 4 2026:
// "lets hide roles as well. that will also be a future feature we come back
// to but doesn't need its own tab. Same with tools"). Roles: no tab, no Hub
// row; the page and /roles stay for Team Leads and up. The Tools tab is gone
// for good since Dec 8 2026 (one row for everyone, bottom-nav.js CATS): the
// Prep Board is under Lists, Know the Numbers under Scoreboards, the
// Forecast under Plan.
const ROLES_SHOWN = false;
// CEM Insights is off the site for now ("we can add it back on in the
// future but we don't need that functionality at all right now"): no pill,
// no Hub row, no link from Guest Obsession, and its address opens Home. The
// page's code, the CEM uploads in Manage and every saved month are kept.
// true brings it back.
const CEM_SHOWN = false;
function offForNow(view){
  return (view === 'tasks' && !TASKS_SHOWN) || (view === 'roles' && !ROLES_SHOWN) || (view === 'cem' && !CEM_SHOWN);
}
document.body.classList.toggle('cem-off', !CEM_SHOWN);
// Off the simplified site (Tim, Oct 27 2026): a link to one opens Home.
const LAUNCH_FULL_ONLY_VIEWS = ['knownumbers', 'forecast', 'cem'];
// The Leader Transition List had a pill here (it shared Zone Resets' view)
// until Nov 23 2026: off the hub for now, it wasn't being used (Tim).
const LAUNCH_LISTS = [
  {view: 'zonereset', label: 'Zone Resets', sub: 'Reinicios'},
  // Timers (timers.js; Tim, Oct 28 2026): the counter tablet's task timers.
  {view: 'timers', label: 'Timers', sub: 'Temporizadores'},
  // Huddle (huddle.js; Tim, Nov 18 2026): the pre- and post-huddle, Team Leads and up.
  {view: 'huddle', label: 'Huddle', sub: 'Reunión', leaders: true},
  {view: 'foodsafety', label: 'Food Safety', sub: 'Seguridad'},
  {view: 'safecount', label: 'Safe Count', sub: 'Caja Fuerte'},
  // The Prep Board: a list for everyone since Dec 9 2026 (it was the full
  // site's Tools). Hospitality Supplies moved to Requests then
  // (bottom-nav.js CATS): it's the month's order, not a list for the shift.
  {view: 'prepboard', label: 'Prep Board', sub: 'Preparación'},
];
// One pill row, the same for everyone (Tim, Dec 8 2026: "different levels had
// different ways of accessing certain things"). It was the simplified site's
// only, with a Waste row (Log Waste / Scoreboard) and a Tools row (Prep Board,
// Know the Numbers, the Forecast) for the full site; the Waste scoreboard
// lives in Scoreboards now and Know the Numbers and the Forecast in their
// categories (bottom-nav.js CATS), so Lists is the one row left.
const LAUNCH_SUBNAVS = [LAUNCH_LISTS];
let launchManager = false;

// The pill row at the top of a list page, with the open one marked.
function launchSubnavRender(view){
  const group = LAUNCH_SUBNAVS.find(g => g.some(l => l.view === view));
  if(!group) return;
  // Safe Count isn't for Team Members or Trainers.
  const hidden = l => (['safecount', 'hospitality'].includes(l.view) && typeof scHidden === 'function' && scHidden())
    || offForNow(l.view)
    || (l.leaders && typeof scHidden === 'function' && scHidden())   // Huddle: Team Leads and up
    || (l.view === 'timers' && !(typeof siTimersOpen === 'function' && siTimersOpen()))   // Team Leads and up and the store devices
    || (['foodsafety', 'prepboard'].includes(l.view) && typeof siKitchenPagesShown === 'function' && !siKitchenPagesShown());   // the kitchen's pages (sign-in.js)
  if(!group.some(l => l.view === view && !hidden(l))) return;
  const root = document.getElementById(view + 'View');
  const nav = root.querySelector('[data-launch-subnav]');
  if(!nav) return;
  nav.setAttribute('aria-label', 'Lists');
  const shown = group.filter(l => !hidden(l));
  // A device nobody signed in on: say where Huddle and Safe Count went, at
  // the bottom of the page, so the list itself comes first (Tim, Oct 28 2026).
  let hint = root.querySelector(':scope > .launch-signin-hint');
  const showHint = group === LAUNCH_LISTS && typeof scSignedOut === 'function' && scSignedOut();
  if(showHint && !hint){
    hint = document.createElement('p');
    hint.className = 'launch-signin-hint';
    hint.innerHTML = `Team Leads: <button type="button" data-launch-signin>sign in with your clock-in PIN</button> for Huddle and Safe Count.${esLine('Leads sign in hint')}`;
    root.appendChild(hint);
  }
  if(hint) hint.hidden = !showHint;
  // One page in the group: no pill row.
  nav.hidden = shown.length < 2;
  nav.innerHTML = shown.map(l => {
    const on = l.view === view;
    return `<button type="button" class="launch-pill ${on ? 'active' : ''}" aria-current="${on ? 'page' : 'false'}" data-launch-go="${l.view}">${l.label}<span>${l.sub}</span></button>`;
  }).join('');
  hubPillInView(nav);
}
// A row of tabs that scrolls sideways shows the open one whole, in the middle
// (Safe Count's was cut in half and Prep Board's off the screen).
function hubPillInView(row){
  const on = row && row.querySelector('.active, .is-on, [aria-pressed="true"], [aria-selected="true"]');
  if(!on || row.scrollWidth <= row.clientWidth) return;
  const r = row.getBoundingClientRect(), a = on.getBoundingClientRect();
  if(a.left < r.left || a.right > r.right) row.scrollLeft += a.left - r.left - (r.width - a.width) / 2;
}
// A page that draws itself again puts new pill rows in, scrolled back to the
// left (Tim, Dec 25 2026, My PEAs: "you have to scroll back every single
// time"). Call this before the redraw and what it returns after: a row with
// the same pills stays where it was, and only a newly picked pill (or a row
// that wasn't there) is brought into view, so a redraw by itself never moves it.
function hubKeepPills(root, sel){
  const pills = row => [...row.children].map(p => p.textContent).join('|');
  const picked = row => { const on = row.querySelector('.active, .is-on, [aria-selected="true"]'); return on ? on.textContent : ''; };
  const was = [...root.querySelectorAll(sel)].map(row => ({pills: pills(row), picked: picked(row), left: row.scrollLeft}));
  return () => root.querySelectorAll(sel).forEach(row => {
    const old = was.find(w => w.pills === pills(row));
    if(old) row.scrollLeft = old.left;
    if(!old || old.picked !== picked(row)) hubPillInView(row);
  });
}
document.addEventListener('click', e=>{
  if(e.target.closest('[data-launch-signin]')){
    launchShowTab('manage');
    window.scrollTo({top: 0});
    const pin = document.getElementById('pinInput');
    if(pin) pin.focus();
    return;
  }
  const go = e.target.closest('[data-launch-go]');
  if(go){ launchShowTab(go.dataset.launchGo); window.scrollTo({top: 0}); }
});

function launchIsOn(){ return launchMode !== false && !launchManager; }

function launchShowTab(view){
  closeAllTabDropdowns();
  clearActiveTabs();
  // The Lists tab stands for every list page (data-views).
  const tab = [...document.querySelectorAll(`.tab[data-view="${view}"], .tab[data-views~="${view}"]`)].find(t => t.offsetParent !== null);
  if(tab){ tab.classList.add('active'); tab.setAttribute('aria-selected', 'true'); }
  const item = [...document.querySelectorAll(`.tab-dropdown-item[data-view="${view}"]`)].find(i => i.closest('.tab-group').offsetParent !== null);
  if(!tab && item) item.closest('.tab-group').classList.add('active');
  activateView(view);
}

function launchApply(){
  const on = launchIsOn();
  document.body.classList.toggle('launch-mode', on);
  const toggle = document.getElementById('launchModeToggle');
  if(toggle) toggle.checked = launchMode !== false;
  if(!on) return;
  // Set Ups opens in the plain set-up sheet; Coach (PEA scores, Plan B)
  // waits until the full site is on.
  if(typeof suMode !== 'undefined' && suMode === 'coach'){
    suMode = 'sheet';
    if(document.getElementById('positionsView').classList.contains('active') && typeof renderAllDayparts === 'function') renderAllDayparts();
  }
  // Showing a page the team can't reach (e.g. after locking Manage on the
  // Scoreboard): go to Set Ups.
  const active = document.querySelector('.view.active');
  const view = active ? active.id.replace(/View$/, '') : '';
  if(!LAUNCH_VIEWS.includes(view)) launchShowTab('positions');
  // Locked while on another scoreboard: back to the Waste one.
  else if(view === 'scoreboard' && typeof activateView === 'function') activateView('scoreboard');
}

// A manager session found (on load, or the PIN just entered).
async function launchSetManager(isManager){
  launchManager = isManager;
  // Tabs marked .manager-only (Directors) show only with the
  // PIN, launch mode or not; Set Ups' event chips follow the same session.
  document.body.classList.toggle('is-manager', !!isManager);
  if(!isManager && document.getElementById('directorsView').classList.contains('active')) launchShowTab('home');
  launchApply();
  if(typeof renderAllDayparts === 'function' && document.getElementById('positionsView').classList.contains('active')) renderAllDayparts();
  // Pick up the private sections this page wasn't sent without a session,
  // and the waste log whole (a team device is sent two days of it).
  if(typeof scSyncVisibility === 'function') scSyncVisibility();
  if(isManager && typeof stateForget === 'function') stateForget(['waste']);
  if(isManager && typeof syncState === 'function') await syncState();
  // Meetings on the Calendar come and go with the session (events.js).
  if(typeof evRerender === 'function') evRerender();
  // The forecast fills Know the Numbers on a manager's device (forecast.js).
  if(isManager && typeof fcAutoCheck === 'function') fcAutoCheck();
  // A week sent from HotSchedules was waiting for a manager.
  if(isManager && typeof hsSyncManagerReady === 'function') hsSyncManagerReady();
}

document.getElementById('launchModeToggle').addEventListener('change', async e=>{
  launchMode = e.target.checked ? undefined : false;
  await saveState();
  launchApply();
  showToast(e.target.checked ? 'Launch mode on: the team sees Home, Set Ups, Waste and Lists' : 'Launch mode off: everyone sees every tab');
});

// Before the saved data arrives, make sure team members start on a page
// they can see.
launchApply();
