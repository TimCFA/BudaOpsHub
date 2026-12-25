// The bottom tab bar (Tim, Nov 12 2026) and the Hub page (Nov 23 2026). On a
// touch screen five places sit in thumb reach and a computer keeps the tab
// row at the top. Which one shows is CSS's call (theme-cfa.css, "Bottom tab
// bar": hover:none and pointer:coarse).
//
// One bar for everyone (Tim, Dec 8 2026: "I do think we want the bottom bar
// to be the same for all levels"; he picked the five on Dec 9): Home, Set
// Ups, Lists, Waste, Hub, for every level and every store device. Lists opens
// the list last used on this device (the kitchen iPad lands on its Prep
// Board), Zone Resets the first time. Only a phone locked out by Require
// sign-in has its own three (Home, Our Why, Guides): that is the sign-in
// screen, not a level.
//
// One way to everything (Tim, Dec 8 2026: "different levels had different
// ways of accessing certain things ... Scoreboards should all be moved and
// housed only in a scoreboards category"): every other page sits in one of
// seven categories (CATS), named the same in Hub, in the computer's menus and
// on the bar: Lists, Scoreboards, Leaderboards, Talent, Plan, Requests, Culture. A page is
// in exactly one (tests/test_bottom_nav.py), and shows only to those who can
// open it (can(), the rules activateView keeps), so a Team Member sees the
// same places as a director, with fewer rows.
(function(){
  const ICON = {
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    positions: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    zonereset: '<path d="M10 6h11M10 12h11M10 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
    wastelog: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
    tasks: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m8 12 3 3 5-6"/>',
    headcount: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    prepboard: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h3"/>',
    foodsafety: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
    timers: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2M9 2h6"/>',
    huddle: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    hospitality: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8S10 3 7.5 4.5 9 8 12 8zM12 8s2-5 4.5-3.5S15 8 12 8z"/>',
    vendors: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>',
    safecount: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M12 9v1"/>',
    schedule: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    builder: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/>',
    roles: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 16.5a3.5 3.5 0 0 1 7 0M15 10h3M15 13h3"/>',
    admin: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="M9.5 12.5h5M12 10v5"/>',
    points: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/><circle cx="16" cy="6" r="2"/>',
    onboarding: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-3.9 3.1-7 7-7s7 3.1 7 7"/><path d="M19 8v6M16 11h6"/>',
    payscale: '<path d="M12 2v20"/><path d="M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
    changefund: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 10v4M18 10v4"/>',
    directors: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18"/>',
    gx: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
    tx: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/>',
    lx: '<path d="M4 22V4M4 4h13l-2 4 2 4H4"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    badge: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 22l5-3 5 3-1.5-8"/>',
    talent: '<path d="M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 14.4 7.2 16.9l.9-5.4L4.2 7.7l5.4-.8z"/><path d="M8 21h8M12 17v4"/>',
    newhires: '<path d="M12 21v-8"/><path d="M12 13c0-4 3-7 8-7 0 4-3 7-8 7z"/><path d="M12 15c0-3-2.5-5.5-7-5.5 0 3 2.5 5.5 7 5.5z"/>',
    leaderboards: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
    celebrate: '<path d="M4 20h16"/><path d="M5 20v-6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6"/><path d="M5 16c2 1.5 4-1.5 6 0s4 1.5 6 0 2-1.5 2 0"/><path d="M12 12V8"/>',
    ourwhy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    trials: '<path d="M4 21V4M4 4h11l-1.5 3.5L15 11H4"/><path d="M17 14l2 2 3-4"/>',
    pea: '<path d="M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8z"/>',
    guides: '<path d="M4 5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2z"/><path d="M4 20a2 2 0 0 0 2 2h13M9 8h6M9 12h4"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    forms: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
    manage: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    hub: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
    needsyou: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
    moon: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
    // Manage's own sections (manage-and-import.js mgIcons)
    uploads: '<path d="M12 15V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>',
    health: '<path d="M3 12h4l3-8 4 16 3-8h4"/>'
  };
  const svg = (k, s) => `<svg viewBox="0 0 24 24" width="${s || 21}" height="${s || 21}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ICON.chart}</svg>`;
  window.hubIcon = svg;   // Manage's rows wear the same icons (manage-and-import.js)
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));

  // Every page, one name each, everywhere (the top row's menus use the same).
  const PAGES = {
    home: {label: 'Home', es: 'Inicio', about: "Your day at a glance"},
    positions: {label: 'Set Ups', es: 'Configuración', barEs: 'Posiciones', about: "Who's on which position, and breaks"},
    hub: {label: 'Hub', es: 'Todo', about: "Every page in one place"},
    // Needs you (Tim, Dec 13 2026): what's waiting on you, in one list (needs-you.js). Its way in is a pill at Hub's foot.
    needsyou: {label: 'Needs you', es: 'Te necesitan', find: 'to do todo waiting alerts attention open spots requests inbox', about: "What's waiting on you, in one list"},
    zonereset: {label: 'Zone Resets', es: 'Reinicios', bar: 'Lists', barEs: 'Listas', group: 'shift', find: 'lists oe walkthrough zones handoff', about: "Each handoff's zones and their checklists"},
    timers: {label: 'Timers', es: 'Temporizadores', group: 'shift', find: 'oe', about: "Recurring tasks on the clock"},
    huddle: {label: 'Huddle', es: 'Reunión', group: 'shift', find: 'pre-huddle post-huddle oe', about: "Pre- and post-shift huddles for leaders"},
    foodsafety: {label: 'Food Safety', es: 'Seguridad Alimentaria', bar: 'Food Safety', barEs: 'Seguridad', group: 'shift', find: 'walkthrough temps oe', about: "Temps and the food safety walkthrough"},
    safecount: {label: 'Safe Count', es: 'Caja Fuerte', group: 'shift', find: 'cash money', about: "Count the safe, and the change on its way"},
    hospitality: {label: 'Hospitality Supplies', es: 'Hospitalidad', bar: 'Hospitality', barEs: 'Hospitalidad', group: 'shift', find: 'hospitality kits remarkable moments supplies order ordering cow balloons magnets plushies stickers crayons admin', about: "The kits' monthly order and leaders' asks"},
    vendors: {label: 'Approved Vendors', es: 'Proveedores', group: 'admin', find: 'vendor vendors repair maintenance broken fix call contractor service technician plumber hvac ac fryer ice machine walk-in cooler proveedor', about: "Who to call for what's broken, and what it costs"},
    wastelog: {label: 'Waste', es: 'Desperdicio', group: 'shift', find: 'log waste', about: "Log what's thrown out, by item"},
    prepboard: {label: 'Prep Board', es: 'Preparación', bar: 'Prep', barEs: 'Prep', group: 'shift', find: 'kitchen tools', about: "What to prep now, from sales"},
    tasks: {label: 'Tasks', es: 'Tareas', group: 'people', find: 'pass tickets', about: "Hand off work and follow it through"},
    schedule: {label: 'Schedule', es: 'Horario', group: 'people', find: 'shifts who is working my schedule my shift hours time off availability release pick up swap', about: "Who's working, by day"},
    builder: {label: 'Schedule Builder', es: 'Crear horario', group: 'people', find: 'build the schedule make shifts publish rules minors overtime spreadsheet import hotschedules', about: "Build, check and publish the week"},
    calendar: {label: 'Calendar', es: 'Calendario', group: 'people', find: 'events marketing store talent meeting meetings directors week open door', about: "Marketing, your meetings and directors' week"},
    headcount: {label: 'Profiles', es: 'Perfiles', group: 'talent', find: 'our team people profile me my page pto levels uniform credit headcount birthdays hire dates export employee list tenure seniority time with us how long first 90 days anniversary', about: "Everyone on the team, one by one"},
    roles: {label: 'Roles', es: 'Roles', group: 'people', about: "Who does what on each shift"},
    talent: {label: 'Talent', es: 'Talento', group: 'talent', find: 'develop development training people growth', about: "Developing our people"},
    newhires: {label: 'New Hires', es: 'Nuevos', group: 'talent', find: 'trainee training hours positions experience first 60 days development', about: "First 60 days: plan, shifts and PEAs"},
    ourwhy: {label: 'Our Why', es: 'Nuestro porqué', group: 'people', find: 'vision mission values hospitality hustle humility pillars wave theory next role eoi culture lx why', about: "Vision, values and how we win"},
    leaderboards: {label: 'Leaderboards', es: 'Clasificaciones', group: 'people', find: 'leaderboard leaders ranking rank top best zone resets zones finished shift wins shout-outs specialists pros streak trainers peas given timers huddles set ups ready waste logged food safety leader of the week', about: "Who's leading the way: team, trainers, leaders"},
    celebrate: {label: 'Celebrate', es: 'Celebrar', group: 'people', find: 'birthdays anniversaries work anniversary shout-outs shoutouts recognition acknowledgments acknowledgements celebrations culture tx', about: "Birthdays, anniversaries and shout-outs"},
    trials: {label: 'Trials', es: 'Pruebas', group: 'talent', find: 'trainer trial team lead trial playbook certify certification sign off', about: "Trainer and Team Lead trials"},
    guides: {label: 'Training Guides', es: 'Guías', group: 'talent', find: 'pec positional excellence card position how to role winning boost omd primary host ipos runner bagging drinks fries machines prep breading secondary trainer', about: "What good looks like at each position"},
    pea: {label: 'PEAs', es: 'Evaluaciones PEA', group: 'talent', find: 'pea scores levelset positional excellence scoreboard ratings crushing it team raters leaderboard progression', about: "Live scores from Levelset, and trends"},
    // Admin (Tim, Dec 12 2026: "we will probably just want to create an admin
    // page for stuff like this"): the Admin Team's tools in one place, and
    // Points, which moved here from Directors.
    admin: {label: 'Admin', es: 'Administración', group: 'admin', find: 'admin team records orders aaliyah', about: "The Admin Team's tools in one place"},
    // Change Fund (Tim, Dec 14 2026: "move the ordering piece to the admin tab"): the
    // order for the bank, moved here from the Safe Count, and the leaders' emergency asks.
    onboarding: {label: 'Onboarding', es: 'Incorporación', group: 'admin', find: 'onboard new hire new team member set up pin report hire date in training schedule name start', about: "Set up new team members once"},
    payscale: {label: 'Pay Scale', es: 'Escala salarial', group: 'admin', find: 'pay rate wage wages raise hourly certified pay starting salary money', about: "What each level pays, and rates filled from it"},
    changefund: {label: 'Change Fund', es: 'Fondo de Cambio', group: 'admin', find: 'change order bank cash coin bills ones quarters dimes nickels emergency short safe aaliyah', about: "What to order from the bank, and leaders' asks"},
    points: {label: 'Points', es: 'Puntos', group: 'admin', find: 'accountability points aps attendance tardy call out no show write-up memo punch report', about: "Attendance points and the talks they call for"},
    directors: {label: 'Directors', es: 'Directores', group: 'people', find: 'pea', about: "Leaders, their focus and notes"},
    scoreboard: {label: 'Scoreboards', es: 'Tableros', group: 'numbers', find: 'scoreboard waste dashboard 4dx wig wildly important goal lead measures this week quarter business metrics guest osat speed zones zone reset leaders leaderboard', about: "Every scoreboard: waste, zones and more"},
    knownumbers: {label: 'Know the Numbers', es: 'Números', group: 'numbers', find: 'productivity sales tools', about: "Sales and productivity by daypart"},
    forecast: {label: 'Forecast', es: 'Pronóstico', group: 'numbers', find: 'tools', about: "Sales ahead, by day and daypart"},
    cem: {label: 'CEM', es: 'CEM', group: 'numbers', find: 'guest survey osat tools', about: "Guest survey results"},
    gx: {label: 'GX', es: 'Experiencia', group: 'numbers', find: 'guest obsession gx experience wave theory', about: "Wave Theory and guest experience"},
    tx: {label: 'TX', es: 'Talento', group: 'talent', find: 'experience levelset talent training guides eoi next role', about: "Talent experience: next roles and events"},
    lx: {label: 'LX', es: 'Liderazgo', group: 'numbers', find: 'experience leadership playbook', about: "Leadership playbook and pillars"},
    forms: {label: 'Forms', es: 'Formularios', group: 'admin', find: 'uniform orders request time punch missed punch broken repair supplies hr ask feedback ticket', about: "Requests, orders and submissions"},
    manage: {label: 'Manage', es: 'Gestionar', group: 'admin', find: 'settings uploads sign in pin', about: "Uploads, settings and store setup"}
  };
  // PAGES' groups: Manage's sections follow them (manage-and-import.js). The
  // Hub page itself sorts pages by when they're used (HUB_GROUPS, below).
  const GROUPS = [
    {key: 'shift', label: 'Run the shift', es: 'El turno'},
    {key: 'people', label: 'People', es: 'Equipo'},
    // Talent (Tim, Dec 2 2026: "an entire category dedicated to it"): its own
    // page too (/talent), which lists the same pages.
    {key: 'talent', label: 'Talent', es: 'Talento'},
    {key: 'numbers', label: 'Numbers', es: 'Números'},
    {key: 'admin', label: 'Admin', es: 'Administración'}
  ];
  // The Lists pages: Lists in the bar stands for them all (the same as the
  // Lists category and the pill row on each of them, launch-mode.js LAUNCH_LISTS).
  const LISTS = ['zonereset', 'timers', 'huddle', 'foodsafety', 'safecount', 'prepboard'];
  const BADGES = {tasks: 'tasksTabBadge', calendar: 'weekTabBadge'};

  const tabs = document.querySelector('.tabs');
  if(!tabs) return;

  // Who is holding the device.
  function role(){
    if(typeof hubLockedOut === 'function' && hubLockedOut()) return 'locked';
    const r = (typeof acUser !== 'undefined' && acUser && acUser.role) || '';
    const mgr = typeof launchManager !== 'undefined' && !!launchManager;
    if(['director', 'manager', 'admin'].includes(r) || (mgr && !r)) return 'director';
    if(r === 'lead' || mgr) return 'lead';
    if(!r && typeof rnDeviceSide === 'function' && rnDeviceSide() === 'boh') return 'kitchen';
    return 'member';
  }
  const BAR = ['home', 'positions', 'zonereset', 'wastelog'];   // then Hub
  function barFor(who){
    if(who === 'locked') return ['home', 'ourwhy', 'guides'];   // signed out, sign-in required
    return BAR;
  }
  // Lists opens the list last used on this device; a kitchen iPad that has
  // never opened one starts on its Prep Board.
  const LAST_LIST_KEY = 'cfaBudaLastList';
  function lastList(){
    let v = '';
    try{ v = localStorage.getItem(LAST_LIST_KEY) || ''; }catch(e){ /* nothing kept */ }
    if(!LISTS.includes(v) || !can(v)) v = role() === 'kitchen' && can('prepboard') ? 'prepboard' : 'zonereset';
    return v;
  }

  // The Admin page's rows (renderAdmin, below).
  const ADMIN = [
    {key: 'points', group: 'People records', about: 'Attendance points and the conversations they call for',
      count: () => typeof ptTodoList === 'function' && typeof ptCanSee === 'function' && ptCanSee() ? ptTodoList().length : 0},
    // Who is new on the PIN list waits as its own Needs you row (onboarding.js obNeedsYou), so `ny: false`.
    {key: 'onboarding', group: 'People records', about: 'New on the PIN list: hire date, schedule name and In training, once', ny: false,
      count: () => typeof obWaiting === 'function' ? obWaiting().length : 0},
    // Directors only (pay-rate.js payShown).
    {key: 'payscale', group: 'People records', about: 'What each level pays, and everyone’s rate filled from it'},
    // A passed Certification Review waits as its own Needs you row (certification.js crtNeedsYou), so `ny: false`.
    {key: 'certifications', group: 'People records', label: 'Certifications', icon: 'tasks', about: 'Who passed, and their pay rate for the next pay period', ny: false,
      shown: () => can('forms') && typeof fmCanInbox === 'function' && fmCanInbox() && typeof crtWaiting === 'function' && crtWaiting().length > 0,
      count: () => typeof crtWaiting === 'function' ? crtWaiting().length : 0,
      open: () => { const w = typeof crtWaiting === 'function' ? crtWaiting() : []; if(typeof crtOpen === 'function') crtOpen(w.length === 1 ? w[0].id : ''); }},
    {key: 'addmember', group: 'People records', label: 'Add a team member', icon: 'headcount', about: 'Name, PIN, role and hire date in one save',
      shown: () => typeof hcAllowed === 'function' && hcAllowed() && typeof tlAddMember === 'function', open: () => tlAddMember()},
    {key: 'pinreport', group: 'People records', label: 'Clock-in PIN report', icon: 'uploads', about: 'Who can sign in, from the store’s report',
      shown: () => typeof acOwner !== 'undefined' && !!acOwner, open: () => { go('manage'); if(typeof manageShowTab === 'function') manageShowTab('uploads', 'replace'); }},
    {key: 'forms', group: 'Requests and orders', label: 'Forms inbox', about: 'Requests waiting on a step',
      shown: () => can('forms') && typeof fmCanInbox === 'function' && fmCanInbox(), open: () => { if(typeof fmMode !== 'undefined') fmMode = 'inbox'; go('forms'); }},
    // An emergency ask is Needs you's own red row (change-fund.js chfNeedsYou), so not counted there again (`ny: false`).
    {key: 'changefund', group: 'Requests and orders', about: 'What to order from the bank, and the leaders’ emergency asks', ny: false,
      count: () => typeof chfOpenCount === 'function' ? chfOpenCount() : 0},
    {key: 'hospitality', group: 'Requests and orders', label: 'Hospitality order', about: 'Next month’s kits, and what the leaders asked for',
      shown: () => can('hospitality') && typeof hcAllowed === 'function' && hcAllowed(), open: () => go('hospitality')},
    {key: 'vendors', group: 'Requests and orders', about: 'Who to call for what’s broken', shown: () => can('vendors'), open: () => go('vendors')},
    {key: 'celebrate', group: 'Celebrations', label: 'Coming up', about: 'Birthdays and work anniversaries to plan for', shown: () => can('celebrate') && typeof hcAllowed === 'function' && hcAllowed(), open: () => go('celebrate')}
  ];
  const adminShown = a => a.shown ? a.shown() : can(a.key);
  // Admin's counts for Needs you (needs-you.js): Points' To do, today.
  window.hubAdminCounts = () => ADMIN.filter(a => a.count && a.ny !== false && adminShown(a)).map(a => ({key: a.key, label: a.label || PAGES[a.key].label, about: a.about, n: a.count(), open: a.open || (() => go(a.key))})).filter(a => a.n > 0);
  // Who can open a page: the same rules activateView keeps (navigation.js).
  function can(view){
    if(typeof hubViewOpen === 'function' && !hubViewOpen(view)) return false;   // signed out, sign-in required
    if(typeof launchIsOn === 'function' && launchIsOn() && typeof LAUNCH_VIEWS !== 'undefined' && !LAUNCH_VIEWS.includes(view)) return false;
    const lead = () => !(typeof scHidden === 'function' && scHidden());
    switch(view){
      case 'huddle': case 'safecount': return lead();
      case 'timers': return typeof siTimersOpen === 'function' && siTimersOpen();   // Team Leads and up and the store devices (sign-in.js)
      case 'foodsafety': case 'prepboard': return typeof siKitchenPagesShown !== 'function' || siKitchenPagesShown();   // not a front-of-house Team Member's or Trainer's (sign-in.js)
      case 'hospitality': return lead();   // Team Leads and up, like the Safe Count (hospitality.js hsShown)
      case 'vendors': return lead();   // Team Leads and up read it; the Admin Team keeps it (vendors.js avShown)
      case 'tasks': return typeof tasksShown !== 'function' || tasksShown();   // off every tab for now (launch-mode.js)
      case 'pea': return typeof siTrainerOrUp === 'function' && siTrainerOrUp();   // Trainers and up (Tim, Dec 13 2026; pea-board.js pscShown)
      case 'knownumbers': return typeof knPageShown === 'function' ? knPageShown() : false;
      case 'headcount': return typeof pfAllowed === 'function' && pfAllowed();   // Profiles: your own, or the list for Team Leads and up (profiles.js)
      case 'newhires': return typeof hcTalentFull === 'function' && hcTalentFull();   // directors, the Admin Team, a Talent Leader (headcount.js)
      case 'roles': return typeof rlShown === 'function' && rlShown() && !(typeof offForNow === 'function' && offForNow('roles'));   // off the tabs for now (launch-mode.js)
      case 'cem': return !(typeof offForNow === 'function' && offForNow('cem'));   // off the site for now (launch-mode.js)
      case 'celebrate': return typeof celShown === 'function' && celShown();   // everyone signed in (celebrate.js)
      case 'leaderboards': return typeof lbShown === 'function' && lbShown();   // everyone signed in; the server sends each tier its own boards (leaderboards.js)
      case 'trials': return typeof trShown === 'function' && trShown();   // Team Leads and up, and the person in one (trials.js)
      case 'builder': return typeof sdShown === 'function' && sdShown();   // directors, the manager PIN and the Admin Team (schedule-builder.js)
      case 'directors': return typeof launchManager !== 'undefined' && !!launchManager;
      case 'onboarding': return typeof obShown === 'function' && obShown();   // directors, the Admin Team, the manager PIN, a Talent Leader (onboarding.js)
      case 'payscale': return typeof payShown === 'function' && payShown();   // a director signed in or the owner (pay-rate.js)
      case 'changefund': return typeof launchManager !== 'undefined' && !!launchManager;   // those who order it (safe-order.js)
      case 'points': return typeof ptCanSee === 'function' && ptCanSee();   // the Admin Team and the owner; directors to look (points.js)
      case 'admin': return ADMIN.some(adminShown);
      case 'needsyou': return typeof nyWho === 'function' && !!nyWho();   // someone signed in by name, or a manager session (needs-you.js)
      case 'talent': return Object.keys(PAGES).some(v => v !== 'talent' && PAGES[v].group === 'talent' && can(v));
      default: return true;
    }
  }

  function badge(view){
    const b = BADGES[view] && document.getElementById(BADGES[view]);
    return b && !b.hidden && b.textContent.trim() ? b.textContent.trim() : '';
  }
  function currentView(){
    const v = document.querySelector('.view.active');
    return v ? v.id.replace(/View$/, '') : 'home';
  }
  // Every page opens the one way (launch-mode.js): the top row's tab lights up too.
  function go(view){
    if(typeof launchShowTab === 'function') launchShowTab(view);
    window.scrollTo(0, 0);
  }

  const bar = document.createElement('nav');
  bar.className = 'bnav';
  bar.setAttribute('aria-label', 'Main');
  // The open tab's ink tile: kept, so it slides from tab to tab (theme-cfa.css, .bnav-pill).
  bar.innerHTML = '<span class="bnav-pill" aria-hidden="true"></span>';
  const pill = bar.firstChild;
  document.body.appendChild(bar);
  let drawn = '';
  function placePill(){
    const on = bar.querySelector('.bnav-btn.active');
    if(!on || !on.offsetWidth){ pill.classList.remove('is-on'); return; }   // a computer: no bar
    const was = pill.classList.contains('is-on');
    pill.classList.toggle('is-sliding', was);   // the first time it just appears
    pill.style.width = on.offsetWidth + 'px';
    pill.style.transform = `translateX(${on.offsetLeft}px)`;
    pill.classList.add('is-on');
  }
  window.addEventListener('resize', () => { pill.classList.remove('is-on'); placePill(); });
  // Drawn while the keyboard hid the bar, the tile had no width and the open tab stayed white on
  // white once the bar was back (Tim's iPad, Dec 21 2026): placed again as the keyboard goes.
  window.addEventListener('hub:kbclosed', placePill);
  // The kitchen's Spanish under the names, only where the screen is the kitchen's (Tim, Dec 15 2026;
  // the front stays English only): a kitchen iPad, or someone on the kitchen's floor alone today.
  const kitchenSide = window.hubKitchenSide = () => role() === 'kitchen' || (typeof rnOpeningSide === 'function' && rnOpeningSide() === 'boh');

  function barKey(view, items){
    if(items.includes(view)) return view;
    if(LISTS.includes(view) && items.includes('zonereset')) return 'zonereset';
    return 'hub';
  }
  // How many things wait on the person holding the phone (needs-you.js): the Hub tab's count.
  const needCount = () => typeof nyCount === 'function' && role() !== 'locked' ? nyCount() : 0;
  function sync(){
    const items = barFor(role());
    const key = barKey(currentView(), items);
    const html = items.concat('hub').map(v => {
      const p = PAGES[v], n = v === 'hub' ? needCount() : badge(v);
      return `<button type="button" class="bnav-btn${v === key ? ' active' : ''}" data-bnav="${v}"${v === key ? ' aria-current="page"' : ''}><span class="bnav-ic">${svg(v)}${n ? `<span class="bnav-count">${esc(n)}</span>` : ''}${v === 'hub' ? '<span class="bnav-dot" hidden></span>' : ''}</span><span class="bnav-lb">${p.bar || p.label}</span><span class="bnav-es">${p.barEs || p.es}</span></button>`;
    }).join('');
    if(html !== drawn){
      bar.querySelectorAll('.bnav-btn').forEach(b => b.remove());
      bar.insertAdjacentHTML('beforeend', html);
      drawn = html;
    }
    document.documentElement.classList.toggle('bnav-has-es', role() !== 'locked' && kitchenSide());
    placePill();
    document.body.classList.toggle('locked-out', typeof hubLockedOut === 'function' && hubLockedOut());   // the computer's tabs (theme-cfa.css)
    menus();   // the computer's menus
    side();    // the computer's sidebar
    // Something waiting on a page that isn't in the bar.
    const dot = bar.querySelector('.bnav-dot');
    if(dot) dot.hidden = !!needCount() || !Object.keys(BADGES).some(v => !items.includes(v) && can(v) && badge(v));
  }

  // Back on a tab, back where you were on it (Tim, Dec 15 2026): each page's place, this visit only.
  // A tap on the open tab still goes to its top.
  const scrolledTo = {};
  bar.addEventListener('click', e => {
    const b = e.target.closest('.bnav-btn');
    if(!b) return;
    const from = currentView();
    const again = b.classList.contains('active');
    if(!again) scrolledTo[from] = window.scrollY;
    go(b.dataset.bnav === 'zonereset' ? lastList() : b.dataset.bnav);
    const to = currentView(), y = scrolledTo[to];
    if(!again && to !== from && y > 0) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
  });

  // ----- Hub -----
  // Sorted by when a page is used, not by its topic (Tim, Dec 8 2026: "it
  // still feels a little difficult to navigate"; he called the mock-up
  // "Better"): Find a page on top, your go-tos as big icons, then six
  // groups, each one white card of rows, three columns on an iPad so the
  // whole Hub sits on about one screen; Manage, Feedback and Dark mode in a
  // small row at the foot. A page still shows only to those who can open it
  // (can()), and never twice when it's on the bar. A page not named here
  // falls into a group by its PAGES group (HUB_OF), so a new page is never
  // lost; the Talent page itself isn't a row, its pages are.
  const CATS = [
    {key: 'lists', label: 'Lists', es: 'Listas', views: ['zonereset', 'timers', 'huddle', 'foodsafety', 'safecount', 'prepboard']},
    {key: 'scoreboards', label: 'Scoreboards', es: 'Tableros', views: ['scoreboard', 'knownumbers', 'cem']},
    // Leaderboards (Tim, Dec 11 2026: "a stand alone feature since leaderboards should be accessible to
    // all"; he picked its own category over a page under Scoreboards): who is leading the way.
    {key: 'leaderboards', label: 'Leaderboards', es: 'Clasificaciones', views: ['leaderboards']},
    {key: 'talent', label: 'Talent', es: 'Talento', views: ['guides', 'pea', 'headcount', 'newhires', 'trials', 'tx', 'directors']},
    // Plan and Requests were one, "Plan and order", until Tim split them
    // (Dec 9 2026: "Plan could house set ups, schedule, calendar, schedule
    // builder ... Order houses all of the forms, maybe we combine task
    // delegation on this one"; he took "Requests" for its name). A name
    // lives here only: Hub, the computer's menus and Spanish read it.
    {key: 'plan', label: 'Plan', es: 'Planear', views: ['schedule', 'builder', 'calendar', 'forecast', 'roles']},
    {key: 'requests', label: 'Requests', es: 'Solicitudes', views: ['forms', 'vendors', 'hospitality', 'tasks']},
    {key: 'culture', label: 'Culture', es: 'Cultura', views: ['ourwhy', 'celebrate', 'gx', 'lx']},
    // Admin (Tim, Dec 12 2026): the Admin page, and Points, "an exclusively admin tool".
    {key: 'admin', label: 'Admin', es: 'Administración', views: ['admin', 'points', 'onboarding', 'changefund', 'payscale']}
  ];
  const HUB_OF = {shift: 'lists', people: 'plan', talent: 'talent', numbers: 'scoreboards', admin: 'requests'};
  // Not rows: the bar's own pages, Hub, the Talent page (its pages are rows; it is one for whoever keeps talent, hubGroupViews) and Manage (the foot).
  const HUB_FOOT = ['home', 'positions', 'wastelog', 'hub', 'talent', 'manage', 'needsyou'];
  // Inside Scoreboards, each board has a line of its own in the computer's
  // menu (the page's tabs, scoreboard-week.js); This week, Quarter and Guest
  // are the full site's, as the page has them.
  const BOARDS = [
    {key: 'week', label: 'This week', es: 'Esta semana', about: 'The goal and the six lead measures', full: true},
    {key: 'quarter', label: 'Quarter', es: 'Trimestre', about: 'Week by week, and business metrics', full: true},
    {key: 'waste', label: 'Waste', es: 'Desperdicio', about: 'Day, week, month, trends and streaks'},
    {key: 'systems', label: 'Systems', es: 'Sistemas', about: 'Waste logged by its deadlines', lead: true},
    {key: 'gx', label: 'Guest', es: 'Huéspedes', about: 'OSAT, speed of service, DT rank', full: true},
    {key: 'zones', label: 'Zones', es: 'Zonas', about: 'Zone reset leaders, and the weak zones'}
  ];
  // `lead`: Team Leads and up, on either site (Systems; systems.js syShown).
  const boardShown = b => (!b.full || !(typeof launchIsOn === 'function' && launchIsOn())) && (!b.lead || (typeof siLeadOrUp === 'function' && siLeadOrUp()));
  window.hubBoards = () => BOARDS.filter(boardShown).map(b => b.key);   // the Scoreboards page's tabs follow it
  function hubGroupViews(g){
    // Talent's own page is a row, the first, for whoever it is more than a
    // list of these rows (talent-center.js; Dec 23 2026).
    const own = g.key === 'talent' && typeof tcShown === 'function' && tcShown() ? ['talent'] : [];
    const named = own.concat(g.views.filter(v => PAGES[v] && !own.includes(v)));
    const others = Object.keys(PAGES).filter(v => !HUB_FOOT.includes(v) && !CATS.some(x => x.views.includes(v)) && HUB_OF[PAGES[v].group] === g.key);
    return named.concat(others);
  }
  // Your go-tos: the pages this person opens most on this device, the bar's
  // own left out. Until they've opened enough, their role's list fills in.
  // GOTOS_LEARN is Tim's call to make (Dec 8 2026, asked, not yet answered):
  // false keeps each role's fixed list below.
  const GOTOS_LEARN = true;
  const GOTOS = {
    director: ['huddle', 'builder', 'scoreboard', 'newhires', 'pea', 'forms', 'calendar', 'schedule'],
    lead: ['huddle', 'timers', 'foodsafety', 'scoreboard', 'pea', 'newhires', 'schedule', 'safecount'],
    member: ['schedule', 'guides', 'pea', 'foodsafety', 'celebrate', 'leaderboards'],   // the last two fill in where PEAs or Food Safety aren't theirs
    kitchen: ['foodsafety', 'guides', 'schedule', 'pea'],
    locked: []
  };
  const GOTO_N = {director: 8, lead: 8, member: 4, kitchen: 4, locked: 0};
  // Always among the go-tos, for every role that can open it (Tim, Dec 12
  // 2026: Forms "a little more easy to see and more accessible for the team";
  // he picked Hub's go-tos over a card on Home, which has too much already).
  const GOTOS_PINNED = ['forms'];
  const VISITS_KEY = 'cfaBudaVisits';
  const HALF_LIFE = 14 * 864e5;   // a visit counts half as much two weeks on
  function visits(){
    try{ const v = JSON.parse(localStorage.getItem(VISITS_KEY) || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }catch(e){ return {}; }
  }
  const visitScore = (r, now) => Array.isArray(r) && r.length === 2 ? (+r[0] || 0) * Math.pow(0.5, Math.max(0, now - (+r[1] || 0)) / HALF_LIFE) : 0;
  function noteVisit(view){
    if(!PAGES[view] || HUB_FOOT.slice(0, 3).includes(view)) return;
    const all = visits(), now = Date.now();
    all[view] = [Math.round((visitScore(all[view], now) + 1) * 1000) / 1000, now];
    try{ localStorage.setItem(VISITS_KEY, JSON.stringify(all)); }catch(e){ /* this visit only */ }
  }
  function goTos(who, mine, max){
    const n = Math.min(GOTO_N[who] || 0, max || 99), ok = v => PAGES[v] && can(v) && !mine.includes(v) && !['home', 'positions', 'hub'].includes(v);
    let picks = [];
    if(GOTOS_LEARN){
      const all = visits(), now = Date.now();
      picks = Object.keys(all).filter(ok).map(v => [v, visitScore(all[v], now)]).filter(x => x[1] >= 2)   // opened at least twice lately
        .sort((a, b) => b[1] - a[1]).map(x => x[0]);
    }
    (GOTOS[who] || []).forEach(v => { if(!picks.includes(v) && ok(v)) picks.push(v); });
    const out = picks.slice(0, n);
    if(n) GOTOS_PINNED.forEach(v => { if(ok(v) && !out.includes(v)){ if(out.length >= n) out.pop(); out.push(v); } });
    return out;
  }
  // The groups in one fixed order, the same for everyone (Tim, Dec 19 2026:
  // "I find it hard to locate what i need on the hub page"; he picked A of
  // the mock-ups, project files hub-scan/): four columns from 900px, read
  // left to right, never moved to even out their lengths; a phone reads
  // them in the same order, top to bottom. A group nobody gave a column
  // goes in the last one.
  const HUB_COLS = [['lists', 'scoreboards'], ['plan', 'requests', 'leaderboards'], ['talent'], ['culture', 'admin']];
  function hubColumns(groups){
    const cols = HUB_COLS.map(keys => keys.map(k => groups.find(x => x.g.key === k)).filter(Boolean));
    groups.forEach(x => { if(!HUB_COLS.some(c => c.includes(x.g.key))) cols[cols.length - 1].push(x); });
    return cols.filter(c => c.length);
  }
  const hubOrder = k => [].concat(...HUB_COLS).indexOf(k);
  // The page someone was on before Hub or Forms, this visit only: the
  // Feedback form (form-definitions.js, hub_feedback) starts with its name.
  // A page counts once it was in view a moment, so an address that opens a
  // page over Home on load doesn't name Home.
  let feedbackFrom = '', viewSince = Date.now() + 4000;
  window.hubFeedbackPage = () => feedbackFrom && PAGES[feedbackFrom] ? PAGES[feedbackFrom].label : '';
  let query = '';
  // A page is one line: its icon and name (Tim, Dec 19 2026, A of the
  // mock-ups). What it is for (`about`) shows on a search's results, where
  // it helps tell pages apart, and the Spanish only where the screen is the
  // kitchen's (FOH stays English only).
  function row(view, full){
    const p = PAGES[view], n = badge(view), es = kitchenSide();
    return `<button type="button" class="hub-row${full ? ' is-full' : ''}" data-hub-go="${view}"><span class="hub-ic">${svg(view, full ? 18 : 16)}</span><span class="hub-tx"><span class="hub-lb">${esc(p.label)}${es ? `<i class="hub-es">${esc(p.es)}</i>` : ''}${n ? ` <span class="bnav-badge">${esc(n)}</span>` : ''}</span>${full && p.about ? `<span class="hub-about">${esc(p.about)}</span>` : ''}</span><span class="hub-chev" aria-hidden="true">${svg('chev', 16)}</span></button>`;
  }
  function goTile(view){
    const n = badge(view);
    return `<button type="button" class="hub-go" data-hub-go="${view}"><span class="hub-go-ic">${svg(view, 22)}${n ? `<span class="bnav-count">${esc(n)}</span>` : ''}</span><span class="hub-go-lb">${esc(PAGES[view].label)}</span></button>`;
  }
  function hubList(){
    const q = hubFold(query.trim());
    if(q){
      // Every word typed has to be somewhere in the page's words, in any
      // order ("time punch", "my schedule"); capitals and accents don't count.
      const words = q.split(/\s+/);
      const hits = Object.keys(PAGES).filter(v => {
        if(v === 'hub' || !can(v)) return false;
        const hay = hubFold(PAGES[v].label + ' ' + PAGES[v].es + ' ' + (PAGES[v].bar || '') + ' ' + (PAGES[v].about || '') + ' ' + (PAGES[v].find || ''));
        return words.every(w => hay.includes(w));
      });
      return hits.length ? `<div class="hub-card hub-hits">${hits.map(v => row(v, true)).join('')}</div>`
        : `<p class="hub-none">Nothing matches “${esc(query.trim())}”.</p>`;
    }
    let html = '';
    const es = kitchenSide();
    const who = role(), mine = barFor(who).filter(v => v !== 'zonereset');   // Lists on the bar stands for the category; its pages stay rows
    // Manage first among the go-tos for whoever opens it (Tim, Dec 19 2026:
    // "I personally need manage higher on the page"), so it sits right under
    // Find a page; the foot no longer repeats it.
    // Without a manager session it opens a PIN screen: a pill at the foot.
    const manageUp = can('manage') && !mine.includes('manage') && typeof launchManager !== 'undefined' && !!launchManager;
    let gos = goTos(who, mine);
    if(manageUp){ gos = ['manage'].concat(gos.filter(v => v !== 'manage')); if(gos.length > (GOTO_N[who] || 8)){ const drop = gos.map(v => !GOTOS_PINNED.includes(v)).lastIndexOf(true); gos.splice(drop > 0 ? drop : gos.length - 1, 1); } }
    if(gos.length) html += `<section class="hub-grp hub-gos-grp"><h3 class="hub-h">Your go-tos${es ? ' <i>Lo de siempre</i>' : ''}</h3><div class="hub-gos">${gos.map(goTile).join('')}</div></section>`;
    const shown = CATS.map(g => ({g, i: hubOrder(g.key), views: hubGroupViews(g).filter(v => can(v) && !mine.includes(v))})).filter(x => x.views.length);
    if(shown.length) html += `<div class="hub-cols">${hubColumns(shown).map(col => `<div class="hub-col">${col.map(({g, i, views}) =>
      `<section class="hub-grp" data-hub-grp="${g.key}" style="order:${i}"><h3 class="hub-h">${g.label}${es ? ` <i>${g.es}</i>` : ''}</h3><div class="hub-card">${views.map(v => row(v)).join('')}</div></section>`).join('')}</div>`).join('')}</div>`;
    // The foot: Needs you, Feedback (Tim, Dec 7 2026: one of the Forms, a tap
    // away from every page's Hub) and dark mode.
    const dark = document.documentElement.dataset.theme === 'dark';
    let foot = '';
    // Needs you (needs-you.js): a pill here only while something waits.
    if(typeof nyHubFoot === 'function' && who !== 'locked') foot += nyHubFoot();
    if(can('forms')) foot += `<button type="button" class="hub-ft" data-hub-feedback>${svg('chat', 17)}<span>Feedback</span></button>`;
    if(can('manage') && who !== 'locked' && !manageUp) foot += `<button type="button" class="hub-ft" data-hub-go="manage">${svg('manage', 17)}<span>${esc(PAGES.manage.label)}</span></button>`;
    foot += `<button type="button" class="hub-ft" data-hub-theme role="switch" aria-checked="${dark}">${svg('moon', 17)}<span>Dark mode</span><span class="hub-sw" aria-hidden="true"></span></button>`;
    html += `<div class="hub-foot">${foot}</div>`;
    return html;
  }
  const hubFold = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // Search from any screen (Tim, Dec 13 2026: "Yes if it doesn't add much
  // clutter"): one search button in the header, and "/" on a computer, open
  // Hub with its Find box ready to type in. One search, Hub's, never a second.
  function hubOpenSearch(){
    go('hub');
    renderHub();
    const input = document.getElementById('hubSearch');
    if(input){ input.focus(); input.select(); }
  }
  window.hubOpenSearch = hubOpenSearch;
  const hdrSearch = document.getElementById('hdrSearch');
  if(hdrSearch) hdrSearch.addEventListener('click', hubOpenSearch);
  document.addEventListener('keydown', e => {
    if(e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if(document.body.classList.contains('locked-out')) return;
    e.preventDefault();
    hubOpenSearch();
  });
  function renderHub(){
    const root = document.getElementById('hubRoot');
    if(!root) return;
    if(!root.querySelector('.hub-search')){
      root.innerHTML = `<div class="hub-top"><div class="hub-head"><h2 class="hub-title">Hub <span id="hubTitleEs"></span></h2></div>
        <label class="hub-search">${svg('search', 18)}<input type="search" id="hubSearch" placeholder="Find a page" aria-label="Find a page" autocomplete="off" enterkeyhint="go"></label></div>
        <div class="hub-list" id="hubList"></div>`;
      const input = root.querySelector('#hubSearch');
      input.addEventListener('input', () => { query = input.value; document.getElementById('hubList').innerHTML = hubList(); });
      // Enter opens the first match.
      input.addEventListener('keydown', e => {
        if(e.key !== 'Enter') return;
        const first = root.querySelector('#hubList [data-hub-go]');
        if(first){ e.preventDefault(); input.blur(); go(first.dataset.hubGo); }
      });
      root.addEventListener('click', e => {
        if(e.target.closest('[data-hub-theme]')){
          const theme = document.getElementById('hdrTheme');
          if(theme) theme.click();
          document.getElementById('hubList').innerHTML = hubList();
          return;
        }
        if(e.target.closest('[data-hub-feedback]')){ if(typeof fmOpenForm === 'function') fmOpenForm('hub_feedback'); return; }
        const t = e.target.closest('[data-hub-go]');
        if(t) go(t.dataset.hubGo);
      });
    }
    const input = root.querySelector('#hubSearch');
    if(input.value !== query) input.value = query;
    root.querySelector('#hubTitleEs').textContent = kitchenSide() ? PAGES.hub.es : '';
    document.getElementById('hubList').innerHTML = hubList();
  }

  // ----- The computer's menus -----
  // The seven categories as menus in the top row, filled from CATS with what
  // the person can open (one line each, with what it's for), Scoreboards a
  // line a board; a menu with nothing in it hides. Its name is CATS's too,
  // so a category renamed there is renamed on the computer.
  let menusDrawn = '';
  function menus(){
    const groups = [...document.querySelectorAll('.tabs .tab-group[data-cat]')];
    if(!groups.length) return;
    const all = groups.map(g => {
      const cat = CATS.find(c => c.key === g.dataset.cat);
      if(!cat) return '';
      let items = '';
      hubGroupViews(cat).filter(v => can(v)).forEach(v => {
        if(v === 'scoreboard'){
          BOARDS.filter(boardShown).forEach(b => { items += `<button type="button" class="tab-dropdown-item has-about" role="menuitem" aria-controls="scoreboardView" data-view="scoreboard" data-board="${b.key}">${esc(b.label)} <span class="sub-inline">${esc(b.es)}</span><span class="tab-about">${esc(b.about)}</span></button>`; });
          return;
        }
        const p = PAGES[v], n = badge(v);
        items += `<button type="button" class="tab-dropdown-item has-about" role="menuitem" aria-controls="${v}View" data-view="${v}">${esc(p.label)}${n ? ` <span class="bnav-badge">${esc(n)}</span>` : ''} <span class="sub-inline">${esc(p.es)}</span><span class="tab-about">${esc(p.about || '')}</span></button>`;
      });
      return items;
    });
    const key = all.join('|');
    if(key === menusDrawn) return;
    menusDrawn = key;
    groups.forEach((g, i) => {
      g.querySelector('.tab-dropdown').innerHTML = all[i]; g.hidden = !all[i];
      const cat = CATS.find(c => c.key === g.dataset.cat), lb = g.querySelector('.tab-group-label');
      const name = cat && `${esc(cat.label)} <span class="chevron-mini">▾</span><span class="sub"><i>${esc(cat.es)}</i></span>`;
      if(lb && name && lb.innerHTML !== name) lb.innerHTML = name;
    });
  }

  // ----- The computer's sidebar (Tim, Dec 15 2026) -----
  // "It just feels very old and archaic": the row of thirteen tabs and their
  // drop-down menus became a sidebar on the left (he picked A of three
  // mock-ups; project files, computer-nav/). On a computer only (a touch
  // screen keeps the bar; side-nav.css), open the whole time, nothing to
  // hover: Find a page, then the bar's places (Needs you while something
  // waits), the person's go-tos, then the categories, each opening in place.
  // It is drawn from the same PAGES, CATS, BOARDS and can() as Hub and the
  // bar, so the three never disagree. The category holding the page on
  // screen is open; the ones the person opened stay open on this device
  // (SIDE_OPEN_KEY). Under 1100px it folds to icons and a category opens
  // beside it on hover (side-nav.css). The old tab row stays in the page,
  // hidden, for the code that presses its tabs.
  const SIDE_OPEN_KEY = 'cfaBudaSideOpen';
  const CAT_ICON = {lists: 'zonereset', scoreboards: 'chart', leaderboards: 'leaderboards', talent: 'talent', plan: 'calendar', requests: 'forms', culture: 'gx', admin: 'admin'};
  const SIDE_GOTOS = 4;
  let sideOpen = [];
  try{ const v = JSON.parse(localStorage.getItem(SIDE_OPEN_KEY) || '[]'); if(Array.isArray(v)) sideOpen = v.filter(k => typeof k === 'string'); }catch(e){ /* none kept */ }
  const nav = document.createElement('nav');
  nav.className = 'snav';
  nav.id = 'hubSide';
  nav.setAttribute('aria-label', 'Pages');
  document.body.insertBefore(nav, document.body.firstChild);
  let sideDrawn = '';
  const sideBoard = () => typeof sbwPanel === 'function' ? sbwPanel() : '';
  function sideItem(view, now, o){
    o = o || {};
    const p = PAGES[view], n = o.count != null ? o.count : badge(view);
    const on = o.on != null ? o.on : view === now;
    return `<button type="button" class="snav-it${on ? ' is-on' : ''}" data-snav-go="${o.go || view}"${o.board ? ` data-snav-board="${o.board}"` : ''}${on ? ' aria-current="page"' : ''} title="${esc(o.label || p.label)}">${svg(o.icon || view, 18)}<span class="snav-lb">${esc(o.label || p.label)}</span>${n ? sideCount(n, o.tone) : ''}</button>`;
  }
  // A row's count says how it stands by its colour (Tim, Dec 19 2026, "A" of
  // the sidebar ideas): solid red waits on you, washed red is open spots (the
  // same tag as Home's "2 open spots"), quiet is a plain count. The rail
  // shows only the solid red ones.
  const sideCount = (n, tone) => `<span class="snav-ct${tone ? ' is-' + tone : ''}">${esc(n)}</span>`;

  // ----- Right now (Tim, Dec 19 2026, "A") -----
  // For a leader on the floor's side of the house (Team Leads, directors,
  // the manager PIN; never the Admin Team, who are never in the restaurant):
  // the open spots on Set Ups' row, the zone resets of the handoff that's
  // up on Lists' row, and a card at the foot with the daypart, who leads it,
  // who's on each side and the next timer. Read from what Home reads
  // (right-now.js), nothing new is asked of the server; quiet while the
  // store is closed. Home already says all of it, so the card is off there.
  function sideFloor(who){
    if(!['director', 'lead'].includes(who)) return null;
    if(typeof acUser !== 'undefined' && acUser && acUser.role === 'admin') return null;
    if(typeof rnDay !== 'function' || typeof rnDaypartGaps !== 'function' || typeof today === 'undefined') return null;
    try{
      const day = rnDay();
      if(day.closed || day.now < day.opensAt) return null;
      const sides = ['foh', 'boh'].map(side => {
        const i = rnDaypartIndex(side, day.now), g = rnDaypartGaps(side, today, i);
        return {side, dp: g.dp, open: g.open.length, on: typeof g.m.onShift === 'number' ? g.m.onShift : g.m.filled + g.unplaced.length,
                leads: side === 'foh' ? rnLeading(side, today, i) : []};
      });
      const hand = typeof rnHandoff === 'function' ? rnHandoff(today) : null;
      const zones = hand && hand.zones.length ? `${hand.zones.filter(z => z.done).length} of ${hand.zones.length}` : '';
      let timer = '';
      if(typeof rnTimers !== 'undefined' && typeof siTimersOpen === 'function' && siTimersOpen()){
        if(typeof rnTimersLoad === 'function') rnTimersLoad();
        const list = rnTimers.list || [], late = list.filter(t => t.cls === 'late' || t.cls === 'missed');
        const next = list.filter(t => t.cls === 'ok' || t.cls === 'soon').sort((a, b) => a.left - b.left)[0];
        if(late.length) timer = {text: `Timer due now: ${late[0].name}${late.length > 1 ? ` and ${late.length - 1} more` : ''}`, tone: 'bad'};
        else if(next) timer = {text: `Next timer: ${next.name}, ${Math.max(1, Math.round(next.left / 60000))} min`, tone: next.cls === 'soon' ? 'warn' : ''};
      }
      return {sides, open: sides.reduce((a, s) => a + s.open, 0), zones, timer};
    }catch(e){ return null; }   // Home's helpers not ready yet: the plain rows
  }
  function sideNowCard(f){
    const foh = f.sides[0], short = d => String(d && d.name || '').replace(/\s*\(.*\)\s*$/, '');
    const leads = foh.leads.length ? foh.leads.join(' & ') : '';
    const dot = tone => `<span class="snav-dot${tone ? ' is-' + tone : ''}" aria-hidden="true"></span>`;
    return `<button type="button" class="snav-now" data-snav-go="positions" title="Today's Set Ups">
      <span class="snav-now-k">Right now · ${esc(short(foh.dp))}</span>
      <span class="snav-now-big">${leads ? `${esc(leads)} <small>leading</small>` : '<small>No Lead Captain on Set Ups</small>'}</span>
      <span class="snav-now-ln">${dot(f.open ? 'bad' : 'good')}Front ${f.sides[0].on} on · Kitchen ${f.sides[1].on} on${f.open ? ` · ${f.open} open` : ''}</span>
      ${f.timer ? `<span class="snav-now-ln">${dot(f.timer.tone)}${esc(f.timer.text)}</span>` : ''}
    </button>`;
  }
  // Who's signed in, at the foot (Tim, Dec 19 2026, "A"): it stands in for
  // the header's badge on a computer and does what the badge does (their own
  // page, the sign-in sheet, or under View as the sheet to change who).
  function sideMe(){
    const id = typeof siIdentity !== 'undefined' && siIdentity ? siIdentity : {};
    const words = String(id.name || '').trim().split(/\s+/).filter(Boolean);
    const ini = words.length ? (words[0].charAt(0) + (words.length > 1 ? words[words.length - 1].charAt(0) : '')).toUpperCase() : '';
    const roleLb = id.name && typeof acRoleLabel === 'function' ? acRoleLabel(id.role) : '';
    const name = id.name || id.device || '';
    const va = typeof vaAllowed !== 'undefined' && vaAllowed;
    const vaOn = typeof vaActive === 'function' && vaActive();
    const me = name
      ? `<button type="button" class="snav-me-who" data-snav-me title="${id.name ? 'Your page' : 'Who’s signed in on this device'}"><span class="snav-ini" aria-hidden="true">${ini ? esc(ini) : svg('home', 16)}</span><span class="snav-lb"><b>${esc(name)}</b>${roleLb || !id.name ? `<small>${esc(roleLb || 'Store device')}</small>` : ''}</span></button>`
      : `<button type="button" class="snav-me-who" data-snav-me title="Sign in with your clock-in PIN or Google"><span class="snav-ini is-out" aria-hidden="true">${svg('positions', 16)}</span><span class="snav-lb"><b>Sign in</b></span></button>`;
    return `<div class="snav-me">${me}${va ? `<button type="button" class="snav-va" data-snav-va title="${vaOn ? 'Back to your own view' : 'View as: see the hub as each role sees it'}" aria-label="${vaOn ? 'Back to me' : 'View as'}">${svg(vaOn ? 'home' : 'eye', 18)}</button>` : ''}</div>`;
  }
  function sideCat(cat, now, top, topCount){
    let items = '', has = false;
    hubGroupViews(cat).filter(v => can(v)).forEach(v => {
      if(v === 'scoreboard'){
        BOARDS.filter(boardShown).forEach(b => {
          const on = now === 'scoreboard' && sideBoard() === b.key;
          has = has || now === 'scoreboard';
          items += sideItem('scoreboard', now, {board: b.key, label: b.label, icon: 'chart', on, count: ''});
        });
        return;
      }
      has = has || v === now;
      items += sideItem(v, now);
    });
    if(!items) return '';
    const open = has || sideOpen.includes(cat.key);
    // Lists sits with the bar's places: its name opens the list last used, as the bar's tab does.
    const head = top
      ? `<div class="snav-h-top"><button type="button" class="snav-it snav-cat-go${has ? ' is-in' : ''}" data-snav-go="lists" title="${esc(cat.label)}">${svg(CAT_ICON[cat.key], 18)}<span class="snav-lb">${esc(cat.label)}</span>${topCount ? sideCount(topCount, 'quiet') : ''}</button><button type="button" class="snav-tog" data-snav-cat="${cat.key}" aria-expanded="${open}" aria-label="${open ? 'Fold' : 'Open'} ${esc(cat.label)}"><span class="snav-chev">${svg('chev', 16)}</span></button></div>`
      : `<button type="button" class="snav-h" data-snav-cat="${cat.key}" aria-expanded="${open}" title="${esc(cat.label)}">${svg(CAT_ICON[cat.key] || 'chart', 18)}<span class="snav-lb">${esc(cat.label)}</span><span class="snav-chev">${svg('chev', 16)}</span></button>`;
    return `<section class="snav-cat${open ? ' is-open' : ''}${has ? ' has-on' : ''}${top ? ' is-top' : ''}" data-snav-key="${cat.key}">${head}<div class="snav-items"><div class="snav-fly-h">${esc(cat.label)}</div>${items}</div></section>`;
  }
  function side(){
    const who = role(), now = currentView();
    let card = '';
    let html = `<a class="snav-logo" href="/" data-snav-go="home" aria-label="Ops Hub Buda, go to Home"><span class="snav-lb"><b>Ops Hub</b> <span>Buda</span></span><span class="snav-mark" aria-hidden="true">OH</span></a>`;
    if(who === 'locked'){
      html += `<div class="snav-grp">${barFor(who).map(v => sideItem(v, now)).join('')}</div>`;
    } else {
      html += `<button type="button" class="snav-find" data-snav-find title="Find a page (/)">${svg('search', 17)}<span class="snav-lb">Find a page</span><kbd>/</kbd></button>`;
      const n = needCount(), lists = CATS.find(c => c.key === 'lists'), floor = sideFloor(who);
      // Needs you at the foot of the group (Tim, Dec 19 2026: "move needs you to the bottom of its section").
      html += `<div class="snav-grp">${sideItem('home', now)}${sideItem('positions', now, floor && floor.open ? {count: `${floor.open} open`, tone: 'open'} : {})}${sideCat(lists, now, true, floor && floor.zones)}${sideItem('wastelog', now)}${n && can('needsyou') ? sideItem('needsyou', now, {count: n}) : ''}</div>`;
      const gos = goTos(who, BAR.concat('wastelog', 'needsyou'), SIDE_GOTOS);
      if(gos.length) html += `<div class="snav-grp snav-gos"><div class="snav-sec">Your go-tos</div>${gos.map(v => sideItem(v, now, {on: false})).join('')}</div>`;
      const cats = CATS.filter(c => c.key !== 'lists').map(c => sideCat(c, now)).join('');
      if(cats) html += `<div class="snav-grp snav-cats">${cats}</div>`;
      let foot = '';
      if(can('manage')) foot += sideItem('manage', now);
      if(can('forms')) foot += `<button type="button" class="snav-it" data-snav-feedback title="Feedback">${svg('chat', 18)}<span class="snav-lb">Feedback</span></button>`;
      if(foot) html += `<div class="snav-foot">${foot}</div>`;
      card = floor && now !== 'home' ? sideNowCard(floor) : '';
    }
    // The card and who's signed in stay in sight at the foot while the rest scrolls.
    html += `<div class="snav-dock">${card}${sideMe()}</div>`;
    if(html === sideDrawn) return;
    sideDrawn = html;
    nav.innerHTML = html;
    // The page you're on is never hidden behind the card at the foot.
    requestAnimationFrame(() => {
      const at = nav.querySelector('.is-on'), dock = nav.querySelector('.snav-dock');
      if(!at || !dock) return;
      const over = at.getBoundingClientRect().bottom + 8 - dock.getBoundingClientRect().top;
      if(over > 0) nav.scrollTop += over;
    });
  }
  nav.addEventListener('click', e => {
    if(e.target.closest('[data-snav-find]')){ hubOpenSearch(); return; }
    if(e.target.closest('[data-snav-feedback]')){ if(typeof fmOpenForm === 'function') fmOpenForm('hub_feedback'); return; }
    if(e.target.closest('[data-snav-me]')){ const b = document.getElementById('initialsBadge'); if(b) b.click(); return; }
    if(e.target.closest('[data-snav-va]')){ if(typeof vaButtonClick === 'function') vaButtonClick(); return; }
    const t = e.target.closest('[data-snav-cat]');
    if(t){
      const key = t.dataset.snavCat, sec = t.closest('.snav-cat');
      const open = !(sec && sec.classList.contains('is-open'));
      sideOpen = sideOpen.filter(k => k !== key);
      if(open) sideOpen.push(key);
      try{ localStorage.setItem(SIDE_OPEN_KEY, JSON.stringify(sideOpen)); }catch(err){ /* this visit only */ }
      if(sec){ sec.classList.toggle('is-open', open); t.setAttribute('aria-expanded', String(open)); }
      sideDrawn = '';   // drawn again next time from sideOpen
      return;
    }
    const g = e.target.closest('[data-snav-go]');
    if(!g) return;
    if(g.tagName === 'A'){
      if(e.ctrlKey || e.metaKey || e.shiftKey || e.button === 1) return;   // a new tab opens the front page
      e.preventDefault();
    }
    if(g.dataset.snavBoard && typeof sbOpenBoard === 'function'){ sbOpenBoard(g.dataset.snavBoard); side(); return; }
    go(g.dataset.snavGo === 'lists' ? lastList() : g.dataset.snavGo);
  });
  // On the rail a category's pages open beside it: lifted to stay on the screen.
  const fit = e => {
    const sec = e.target.closest && e.target.closest('.snav-cat');
    const box = sec && sec.querySelector('.snav-items');
    if(!box || getComputedStyle(box).position !== 'absolute') return;
    box.style.top = '0px';
    const r = box.getBoundingClientRect();
    box.style.top = Math.min(0, window.innerHeight - 8 - r.bottom) + 'px';
  };
  // The Right now card and the person at the foot keep up: a minute at a
  // time (the next timer's minutes), and whenever the badge is drawn again
  // (a sign-in, a sign-out, View as). Drawn only when something changed.
  setInterval(() => { if(getComputedStyle(nav).display !== 'none') side(); }, 60 * 1000);
  if(typeof renderInitialsBadge === 'function'){
    const badge0 = renderInitialsBadge;
    window.renderInitialsBadge = function(){ const out = badge0.apply(this, arguments); try{ side(); }catch(e){ /* drawn with the next page */ } return out; };
  }
  nav.addEventListener('mouseover', fit);
  nav.addEventListener('focusin', fit);
  // Scoreboards' own tabs change the board without opening a page: the sidebar follows.
  // (sbShowPanel is navigation.js's, which runs before this file.)
  if(typeof sbShowPanel === 'function'){
    const show0 = sbShowPanel;
    sbShowPanel = function(){ const out = show0.apply(this, arguments); side(); return out; };
  }

  // ----- Talent (/talent; Tim, Dec 2 2026) -----
  // "An entire category dedicated to it": every talent tool the person can
  // open, one row each with what it's for. Most are pages (their PAGES group
  // is 'talent', Trials and the Training Guides among them since Dec 3
  // 2026: the guides were a part of TX until they got a page a position,
  // position-guides.js); the rest are parts of other pages, opened right
  // where they are: Look back (Set Ups' roster) and the Me page's badges.
  // Tim picked "Everything listed", Dec 2 2026.
  const named = () => typeof siIdentity !== 'undefined' && !!(siIdentity && siIdentity.name);
  const leadUp = () => !(typeof scHidden === 'function' && scHidden());
  const TALENT = [
    {key: 'newhires', about: 'Hours at each position in their first 60 days'},
    {key: 'pea', about: 'Live PEA scores from Levelset, the team’s progress and the raters’ board'},
    {key: 'guides', about: 'What good looks like at every position: its card and its guide'},
    {key: 'trials', about: 'Trainers and Team Leads on their way to certified'},
    {key: 'attendance', label: 'Attendance', icon: 'schedule', about: 'Call-ins and no-shows over the last 7, 30 or 90 days',
      shown: () => leadUp() && typeof roLogOpen === 'function', open: () => roLogOpen()},
    {key: 'talentcal', label: 'Talent calendar', icon: 'calendar', about: 'Check-ins, onboarding, trials and trainer dates, month by month',
      shown: () => typeof hcTalentFull === 'function' && hcTalentFull() && typeof ctOpen === 'function', open: () => ctOpen('talent')},
    {key: 'badges', label: 'Badges', icon: 'badge', about: 'Your badges, on your profile',
      shown: () => leadUp() && named() && typeof pfOpenMine === 'function', open: () => pfOpenMine('growth-badges')},
    {key: 'headcount', about: 'Everyone on the team, and a deep dive on each'},
    {key: 'tenure', label: 'Tenure', icon: 'schedule', about: 'How long everyone has been with us: first 90 days to 5 years and up',
      shown: () => typeof pfTenureShown === 'function' && pfTenureShown(), open: () => pfShowTenure()},
    {key: 'tx', about: 'Celebrations, next roles and talent events'}
  ];
  const talentShown = t => t.open ? t.shown() : can(t.key);
  function renderTalent(){
    const root = document.getElementById('talentRoot');
    if(!root) return;
    const rows = TALENT.filter(talentShown);
    // Whoever keeps talent gets the command center (talent-center.js; Tim,
    // Dec 23 2026: "Who needs you"), these rows its tools.
    if(typeof tcShown === 'function' && tcShown()){
      tcActivate(rows.map(t => ({key: t.key, label: t.label || PAGES[t.key].label, icon: svg(t.icon || t.key, 18)})));
      return;
    }
    root.classList.remove('tc');
    root.innerHTML = `<div class="hub-head"><h2 class="hub-title">Talent${kitchenSide() ? ' <span>Talento</span>' : ''}</h2></div>
      <p class="talent-sub">Developing our people: where they are and what's next.</p>
      ${rows.length ? `<div class="talent-list">${rows.map(t => `<button type="button" class="talent-row" data-talent="${t.key}"><span class="hub-ic">${svg(t.icon || t.key, 20)}</span><span class="talent-tx"><span class="talent-lb">${esc(t.label || PAGES[t.key].label)}</span><span class="talent-about">${esc(t.about || PAGES[t.key].about)}</span></span><span class="talent-go" aria-hidden="true">${svg('chev', 18)}</span></button>`).join('')}</div>`
        : '<p class="hub-none">Nothing here for this sign-in.</p>'}`;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('#talentRoot [data-talent]');
    if(!b) return;
    const t = TALENT.find(x => x.key === b.dataset.talent);
    if(t && t.open) t.open(); else if(t) go(t.key);
  });

  // ----- Admin (/admin; Tim, Dec 12 2026: "we will probably just want to
  // create an admin page for stuff like this and relocate it there") -----
  // The Admin Team's tools in one place, the way Talent lists its own:
  // Points is a page of its own (moved from Directors); the rest are pages or
  // parts of pages that live elsewhere and open right where they are. Which
  // rows belong here is Tim's to pick (the build's starting list).
  function renderAdmin(){
    const root = document.getElementById('adminRoot');
    if(!root) return;
    const rows = ADMIN.filter(adminShown), groups = [...new Set(rows.map(a => a.group))];
    root.innerHTML = `<div class="hub-head"><h2 class="hub-title">Admin${kitchenSide() ? ' <span>Administración</span>' : ''}</h2></div>
      <p class="talent-sub">Records and orders the Admin Team keeps.</p>
      ${groups.length ? groups.map(g => `<h3 class="hub-h admin-h">${esc(g)}</h3><div class="talent-list">${rows.filter(a => a.group === g).map(a => {
        const n = a.count ? a.count() : 0;
        return `<button type="button" class="talent-row" data-admin="${a.key}"><span class="hub-ic">${svg(a.icon || a.key, 20)}</span><span class="talent-tx"><span class="talent-lb">${esc(a.label || PAGES[a.key].label)}</span><span class="talent-about">${esc(a.about || PAGES[a.key].about)}</span></span>${n ? `<span class="admin-count${a.key === 'changefund' ? ' is-bad' : ''}">${n}</span>` : ''}<span class="talent-go" aria-hidden="true">${svg('chev', 18)}</span></button>`;
      }).join('')}</div>`).join('') : '<p class="hub-none">Nothing here for this sign-in.</p>'}`;
  }
  window.renderAdmin = renderAdmin;
  document.addEventListener('click', e => {
    const b = e.target.closest('#adminRoot [data-admin]');
    if(!b) return;
    const a = ADMIN.find(x => x.key === b.dataset.admin);
    if(a && a.open) a.open(); else if(a) go(a.key);
  });

  // Every way a page opens goes through activateView (navigation.js, which
  // runs before this file): a tap, a link from Home, a sign-in. The bar
  // follows them all, and Hub draws when it opens.
  if(typeof activateView === 'function'){
    const open0 = activateView;
    activateView = function(view){
      const was = currentView();
      const out = open0.apply(this, arguments);
      const now = currentView();
      if(now === 'hub' && was !== 'hub') query = '';
      if(now === 'hub') renderHub();
      if(now === 'talent') renderTalent();
      if(now === 'admin') renderAdmin();
      if(now === 'needsyou' && typeof renderNeedsYou === 'function') renderNeedsYou();
      if(now !== was) noteVisit(now);
      if(LISTS.includes(now)) try{ localStorage.setItem(LAST_LIST_KEY, now); }catch(e){ /* this visit only */ }
      if(now !== was){
        if(!['hub', 'forms'].includes(was) && PAGES[was] && Date.now() - viewSince > 1200) feedbackFrom = was;
        viewSince = Date.now();
      }
      sync();
      return out;
    };
  }
  // Who's holding the device can change without a page opening: a sign-in,
  // the manager PIN, the iPad's Front / Back switch.
  const redraw = () => { const v = currentView(); if(v === 'hub') renderHub(); else if(v === 'talent') renderTalent(); else if(v === 'admin') renderAdmin(); };
  ['siRender', 'rnSetDeviceSide'].forEach(name => {
    const f = window[name];
    if(typeof f !== 'function') return;
    window[name] = function(){ const out = f.apply(this, arguments); sync(); redraw(); return out; };
  });
  if(typeof launchSetManager === 'function'){
    const set0 = launchSetManager;
    launchSetManager = async function(){
      const out = await set0.apply(this, arguments);
      sync();
      redraw();
      return out;
    };
  }
  Object.values(BADGES).forEach(id => {
    const b = document.getElementById(id);
    if(b && typeof MutationObserver === 'function') new MutationObserver(sync).observe(b, {attributes: true, childList: true, characterData: true, subtree: true});
  });
  // A line under each page in the computer's tab menus saying what it is
  // for (Tim, Dec 6 2026: Levelset's menu does this), from the same PAGES.
  document.querySelectorAll('.tab-dropdown-item[data-view]').forEach(item => {
    const p = PAGES[item.dataset.view];
    if(!p || !p.about || item.querySelector('.tab-about')) return;
    const line = document.createElement('span');
    line.className = 'tab-about';
    line.textContent = p.about;
    item.appendChild(line);
    item.classList.add('has-about');
  });
  window.bnavSync = sync;
  window.bnavPages = PAGES;
  window.bnavCan = can;
  sync();
})();
