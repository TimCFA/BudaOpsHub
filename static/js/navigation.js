// A page's Find box starts empty each time the page is opened again (Tim,
// Dec 19 2026: letters typed on Profiles were still there after he went
// away and came back). Only an open, never a redraw of the page on screen
// (saved data coming in), and never a step inside the page (a profile and
// back to the list keeps what was typed).
function hubFreshSearch(view){
  if(view === 'headcount'){                                                         // Profiles, and My PEAs' Find a teammate
    if(typeof pfQuery !== 'undefined') pfQuery = '';
    if(typeof phMateQuery !== 'undefined') phMateQuery = '';
  }
  if(view === 'schedule' && typeof tsSearch !== 'undefined') tsSearch = '';         // Schedule
  if(view === 'newhires' && typeof thFind !== 'undefined') thFind = '';             // New Hires
  if(view === 'guides' && typeof pgQuery !== 'undefined') pgQuery = '';             // Training Guides
  if(view === 'wastelog' && typeof wasteQuery !== 'undefined') wasteQuery = '';     // Waste
  if(view === 'scoreboard' && typeof wdQuery !== 'undefined') wdQuery = '';         // Scoreboards → Waste summary
  if(view === 'pea'){                                                               // PEAs
    if(typeof pscQuery !== 'undefined') pscQuery = '';
    if(typeof tpSearch !== 'undefined') tpSearch = '';
  }
  if(view === 'points'){                                                            // Points
    if(typeof ptSearch !== 'undefined') ptSearch = '';
    if(typeof ptMemoSearch !== 'undefined') ptMemoSearch = '';
  }
  if(view === 'manage'){                                                            // Team and sign-in, Waste items, Levelset
    if(typeof tlSearch !== 'undefined') tlSearch = '';
    if(typeof peaPersonFilter !== 'undefined') peaPersonFilter = '';
    if(typeof wiQuery !== 'undefined') wiQuery = '';
  }
}

function activateView(view){
  if(typeof launchIsOn === 'function' && launchIsOn() && LAUNCH_FULL_ONLY_VIEWS.includes(view)) view = 'home';
  // Directors is managers-only (Tim, Oct 2026); the Calendar is for
  // everyone (Oct 18). Uniform orders moved into Forms (Oct 23): a link to
  // the old tab opens them there.
  if(view === 'uniforms'){
    view = 'forms';
    if(typeof fmMode !== 'undefined' && typeof fmUniformsShown === 'function' && fmUniformsShown()){ fmFrom = 'fill'; fmMode = 'uniforms'; }
  }
  // CEM Insights is off the site for now (launch-mode.js CEM_SHOWN).
  if(view === 'cem' && typeof CEM_SHOWN !== 'undefined' && !CEM_SHOWN) view = 'home';
  if(view === 'directors' && typeof launchManager !== 'undefined' && !launchManager) view = 'home';
  // Points: the Admin Team and the owner, directors to look (points.js ptCanSee); Admin: whoever can open one of its rows.
  if(view === 'points' && !(typeof ptCanSee === 'function' && ptCanSee())) view = 'home';
  if(view === 'admin' && typeof window.bnavCan === 'function' && !window.bnavCan('admin')) view = 'home';
  // Change Fund (Admin; Tim, Dec 14 2026): those who order it, a manager session (safe-order.js).
  if(view === 'changefund' && !(typeof launchManager !== 'undefined' && launchManager)) view = 'home';
  // Pay Scale: a director signed in or the owner (pay-rate.js payShown), never under View as.
  if(view === 'payscale' && !(typeof payShown === 'function' && payShown())) view = 'home';
  // Roles: Team Leads and up (roles.js).
  if(view === 'roles' && typeof rlShown === 'function' && !rlShown()) view = 'home';
  // Know the Numbers: Team Leads and up (kn-page.js).
  if(view === 'knownumbers' && typeof knPageShown === 'function' && !knPageShown()) view = 'prepboard';
  // Profiles (Our Team until Dec 3 2026): everyone signed in by name sees their
  // own, Team Leads and up the list (profiles.js pfAllowed).
  if(view === 'headcount' && !(typeof pfAllowed === 'function' && pfAllowed())) view = 'home';
  // Talent: whoever can open one of its pages (bottom-nav.js can()).
  if(view === 'talent' && typeof window.bnavCan === 'function' && !window.bnavCan('talent')) view = 'home';
  // New Hires: the same people, since it counts from Our Team's hire dates (trainee-hours.js).
  if(view === 'onboarding' && !(typeof obShown === 'function' && obShown())) view = 'home';
  if(view === 'newhires' && !(typeof hcTalentFull === 'function' && hcTalentFull())) view = 'home';
  // Trials: Team Leads and up, and the person in one (trials.js trShown).
  if(view === 'trials' && !(typeof trShown === 'function' && trShown())) view = 'home';
  // Celebrate: everyone signed in, never a signed-out device (celebrate.js).
  if(view === 'celebrate' && !(typeof celShown === 'function' && celShown())) view = 'home';
  // Leaderboards: everyone signed in, never a signed-out device (leaderboards.js).
  if(view === 'leaderboards' && !(typeof lbShown === 'function' && lbShown())) view = 'home';
  // Schedule Builder: directors, the manager PIN and the Admin Team (schedule-builder.js sdShown).
  if(view === 'builder' && !(typeof sdShown === 'function' && sdShown())) view = 'schedule';
  // Timers: Team Leads and up and the shared store devices (sign-in.js siTimersOpen).
  if(view === 'timers' && !(typeof siTimersOpen === 'function' && siTimersOpen())) view = 'zonereset';
  // Food Safety and the Prep Board: not a front-of-house Team Member's or Trainer's (sign-in.js siKitchenPagesShown).
  if(['foodsafety', 'prepboard'].includes(view) && typeof siKitchenPagesShown === 'function' && !siKitchenPagesShown()) view = 'zonereset';
  // Huddle: Team Leads and up, like the Safe Count (huddle.js).
  if(view === 'huddle' && typeof scHidden === 'function' && scHidden()) view = 'zonereset';
  // PEAs: Trainers and up (Tim, Dec 13 2026; pea-board.js pscShown).
  if(view === 'pea' && !(typeof siTrainerOrUp === 'function' && siTrainerOrUp())) view = 'home';
  // Hospitality Supplies: Team Leads and up, like the Safe Count (hospitality.js hsShown).
  if(view === 'hospitality' && !(typeof hsShown === 'function' && hsShown())) view = 'home';
  // Approved Vendors: Team Leads and up (vendors.js avShown).
  if(view === 'vendors' && !(typeof avShown === 'function' && avShown())) view = 'home';
  // Safe Count: not for Team Members or Trainers (fohoe-and-safecount.js).
  if(view === 'safecount' && typeof scHidden === 'function' && scHidden()) view = 'home';
  // Signed out with sign-in required: Home, Our Why, Training Guides and the
  // way to sign in only (state-and-utils.js hubViewOpen).
  if(typeof hubViewOpen === 'function' && !hubViewOpen(view)) view = 'home';
  // An open (a tap) or a redraw of the page already showing (saved data
  // came in): only an open is counted and timed in Manage → Health.
  const was = document.querySelector('.view.active');
  const opened = !was || was.id !== view + 'View';
  const t0 = performance.now();
  if(opened) hubFreshSearch(view);
  document.querySelectorAll('.view').forEach(x=>x.classList.remove('active'));
  document.getElementById(view+'View').classList.add('active');
  if(view === 'positions'){ if(opened) svArrive(); renderPositionsTab(); }   // setups-view.js: a phone opens on the view
  if(view === 'schedule') renderTeamSchedule();
  if(view === 'wastelog'){ renderGrid(); renderTape(); if(typeof syLoadToday === 'function'){ syWasteLine(); syLoadToday(opened); } }
  if(view === 'zonereset'){ if(opened && typeof zrArrive === 'function') zrArrive(); renderZoneResetView(); renderWalkthroughsPage(); }   // zone-page.js: the cards rise in when the tab opens
  if(view === 'safecount') renderSafeCount();
  if(view === 'foodsafety'){ renderFoodSafety(); rpRenderFoodSafetyFindings(); }
  if(view === 'prepboard') renderPrepBoard();
  if(view === 'scoreboard'){
    // A board this device's site doesn't have (This week, Quarter and Guest
    // are the full site's; bottom-nav.js BOARDS) gives way to Waste, and an
    // address's #board opens that board (/scoreboards#zones).
    {
      if(typeof sySyncTab === 'function') sySyncTab();     // systems.js: Systems is Team Leads and up
      const ok = typeof window.hubBoards === 'function' ? window.hubBoards() : ['week', 'quarter', 'waste', 'gx', 'zones'];
      const want = opened && /^\/scoreboards?\/?$/.test(location.pathname) && location.hash.slice(1);
      const on = document.querySelector('#scoreboardView .sb-panel.active');
      const cur = on ? on.id.replace(/^sbPanel/, '').toLowerCase() : '';
      // Some boards wait for the sign-in to be known: sbwActivate opens it then.
      if(want && typeof sbwWant === 'function') sbwWant(want);
      if(want && ok.includes(want)) sbShowPanel(want);
      else if(!ok.includes(cur)) sbShowPanel(ok.includes('waste') ? 'waste' : ok[0]);
    }
    renderScoreboardView(); renderOperationalIntelligence(); renderCustomScoreboards();
    renderGXScoreboard(); renderTXScoreboard(); renderLXScoreboard();
    if(typeof sbRenderZones === 'function' && document.getElementById('sbPanelZones').classList.contains('active')) sbRenderZones();   // the saved Set Ups and ticks came in
    if(typeof sbwActivate === 'function') sbwActivate(opened);   // scoreboard-week.js: This week and Quarter
  }
  if(view === 'tx') renderTXScoreboard();
  if(view === 'lx') renderLXScoreboard();
  if(view === 'home'){ if(opened && typeof rnArrive === 'function') rnArrive(); renderHomeScoreboard(); }   // right-now.js: the card rises in when Home opens
  if(view === 'forecast') renderForecastView();
  if(view === 'cem' && typeof renderCemTrends === 'function') renderCemTrends();
  if(view === 'knownumbers' && typeof renderKnPage === 'function') renderKnPage();
  if(view === 'calendar' && typeof renderCalendarView === 'function') renderCalendarView();
  if(view === 'calendar' && typeof dwActivate === 'function') dwActivate();   // week.js: Directors' Week
  if(view === 'tasks' && typeof psActivate === 'function') psActivate();   // pass.js
  if(view === 'timers' && typeof tmActivate === 'function') tmActivate();   // timers.js
  if(view === 'huddle' && typeof hdActivate === 'function') hdActivate();   // huddle.js
  if(view === 'pea' && typeof pscActivate === 'function') pscActivate();   // pea-board.js
  if(view === 'newhires' && typeof thActivate === 'function') thActivate();
  if(view === 'onboarding' && typeof renderOnboarding === 'function') renderOnboarding();   // onboarding.js   // trainee-hours.js
  if(view === 'payscale' && typeof renderPayScale === 'function') renderPayScale();   // pay-scale.js
  if(view === 'trials' && typeof trActivate === 'function') trActivate();   // trials.js
  if(view === 'guides' && typeof pgActivate === 'function') pgActivate(opened);   // position-guides.js: a redraw keeps the steps open and the search
  if(view === 'celebrate' && typeof celActivate === 'function') celActivate();   // celebrate.js
  if(view === 'leaderboards' && typeof lbActivate === 'function') lbActivate();   // leaderboards.js
  if(view === 'hospitality' && typeof hsActivate === 'function') hsActivate();   // hospitality.js
  if(view === 'vendors' && typeof avActivate === 'function') avActivate();   // vendors.js
  if(view === 'ourwhy' && typeof owActivate === 'function') owActivate();   // our-why.js
  if(view === 'builder' && typeof sdActivate === 'function') sdActivate();   // schedule-builder.js
  if(typeof tmFullSync === 'function') tmFullSync();                        // full screen is the Timers page's only
  if(view === 'directors' && typeof renderDirectorsView === 'function') renderDirectorsView();
  if(view === 'points' && typeof ptActivate === 'function') ptActivate();   // points.js
  if(view === 'headcount'){   // Profiles (profiles.js); Our Team's data for directors and the Admin Team (team-extras.js: levels, PTO, uniform credit)
    if(typeof pfActivate === 'function') pfActivate(); else renderHeadcountView();
    if(hcAllowed()){ hcLoad(true); if(typeof apLoad === 'function') apLoad(); }
  }
  if(view === 'forms' && typeof renderForms === 'function') renderForms();
  if(view === 'roles' && typeof renderRoles === 'function') renderRoles();
  if(view === 'manage' && typeof refreshManage === 'function'){
    if(typeof manageStale !== 'undefined' && manageStale) renderManage(); else refreshManage();
    if(opened && typeof manageArrive === 'function') manageArrive();   // the list on a phone, or the section the address names
    if(typeof acMountGoogle === 'function') acMountGoogle();   // Google's sign-in button, once Manage shows
  }
  if(typeof launchSubnavRender === 'function') launchSubnavRender(view);
  if(opened && typeof hhNoteView === 'function') hhNoteView(view, t0);
}

function sbShowPanel(key){
  document.querySelectorAll('.sb-subtab-btn').forEach(b => b.classList.toggle('active', b.dataset.sbSubtab === key));
  document.querySelectorAll('.sb-panel').forEach(p => p.classList.remove('active'));
  const panel = document.getElementById('sbPanel' + key.charAt(0).toUpperCase() + key.slice(1));
  panel.classList.add('active');
  if(typeof hubPillInView === 'function') hubPillInView(document.querySelector('.sb-subtabs'));   // a phone's row can be cut
  // The Levelset scoreboard (TX) loads when its panel opens, not with every page.
  panel.querySelectorAll('iframe[data-src]').forEach(f => { if(!f.src) f.src = f.dataset.src; });
  if(key === 'zones' && typeof sbRenderZones === 'function') sbRenderZones();   // zone-page.js: the leaders
  if(key === 'systems' && typeof syActivate === 'function') syActivate();       // systems.js
  // The board is in the address while Scoreboards shows (/scoreboards#waste).
  const sb = document.getElementById('scoreboardView');
  if(sb && sb.classList.contains('active') && window.history && history.replaceState && location.hash !== '#' + key) history.replaceState(history.state, '', location.pathname + location.search + '#' + key);
}

document.querySelector('.sb-subtabs').addEventListener('click', function(e){
  const btn = e.target.closest('[data-sb-subtab]');
  if(!btn) return;
  sbShowPanel(btn.dataset.sbSubtab);
  if(btn.dataset.sbSubtab === 'waste') renderScoreboardView();
  if(typeof sbwHead === 'function') sbwHead();
});

function clearActiveTabs(){
  document.querySelectorAll('.tab, .tab-group').forEach(x=>x.classList.remove('active'));
  document.querySelectorAll('.tab[role="tab"]').forEach(x=>x.setAttribute('aria-selected', 'false'));
}

function closeAllTabDropdowns(){
  document.querySelectorAll('.tab-group').forEach(g=>{
    g.classList.remove('open');
    const label = g.querySelector('.tab-group-label');
    if(label) label.setAttribute('aria-expanded', 'false');
  });
}

document.querySelector('.tabs').addEventListener('click', (e)=>{
  const dropdownItem = e.target.closest('.tab-dropdown-item');
  if(dropdownItem){
    closeAllTabDropdowns();
    clearActiveTabs();
    dropdownItem.closest('.tab-group').classList.add('active');
    // Scoreboards' menu has a line a board (bottom-nav.js menus()).
    if(dropdownItem.dataset.board && typeof sbOpenBoard === 'function') sbOpenBoard(dropdownItem.dataset.board);
    else activateView(dropdownItem.dataset.view);
    return;
  }

  const groupLabel = e.target.closest('.tab-group-label');
  if(groupLabel){
    const group = groupLabel.closest('.tab-group');
    const wasOpen = group.classList.contains('open');
    closeAllTabDropdowns();
    if(!wasOpen){
      const rect = groupLabel.getBoundingClientRect();
      const menu = group.querySelector('.tab-dropdown');
      menu.style.top = (rect.bottom + 4) + 'px';
      menu.style.left = rect.left + 'px';
      group.classList.add('open');
      groupLabel.setAttribute('aria-expanded', 'true');
      tabDropdownOpenedAt = Date.now();
    }
    return;
  }

  const plainTab = e.target.closest('.tab');
  if(plainTab){
    closeAllTabDropdowns();
    clearActiveTabs();
    plainTab.classList.add('active');
    plainTab.setAttribute('aria-selected', 'true');
    activateView(plainTab.dataset.view);
  }
});

document.addEventListener('click', (e)=>{
  if(!e.target.closest('.tab-group')) closeAllTabDropdowns();
});

// The title top left goes Home (Tim, Nov 23 2026). It presses the Home tab the
// way the bottom bar does, so the active tab, the scroll and everything that
// follows a tab press stay the same. A new-tab click (ctrl, cmd, shift, middle)
// is left alone and opens the front page as any link would.
(function(){
  const home = document.getElementById('hdrHome');
  if(!home) return;
  home.addEventListener('click', (e)=>{
    if(e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return;
    e.preventDefault();
    const tab = document.querySelector('.tabs .tab[data-view="home"]');
    if(tab) tab.click();
    window.scrollTo(0, 0);
    if(typeof window.bnavSync === 'function') window.bnavSync();   // bottom-nav.js: its Home button lights up
  });
})();

// Scrolling closes an open menu, except the nudge the browser can give the
// page as the tapped button takes focus (that would close it as it opens).
let tabDropdownOpenedAt = 0;
window.addEventListener('scroll', ()=>{ if(Date.now() - tabDropdownOpenedAt > 400) closeAllTabDropdowns(); }, true);

// The Waste tracker's FOH/BOH toggle only: Set Ups has its own (#posToggle,
// fohoe-and-safecount.js). Binding every .toggle-btn here used to clear the
// other page's pill and flip this section from the Set Ups toggle (Tim).
document.querySelectorAll('#logToggle .toggle-btn').forEach(t=>{
  t.addEventListener('click',()=>{
    document.querySelectorAll('#logToggle .toggle-btn').forEach(x=>{x.classList.remove('active'); x.setAttribute('aria-pressed', 'false');});
    t.classList.add('active');
    t.setAttribute('aria-pressed', 'true');
    currentSection = t.dataset.section;
    if(typeof esSyncSides === 'function') esSyncSides();
    renderGrid();
    renderTape();
    renderScoreboardView();
  });
});
