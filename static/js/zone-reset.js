// Shared tile grid used by both Zone Reset (zones) and OE Walkthrough
// (categories) — same underlying pattern (a group of checklist items behind
// a tile that opens a modal), unified into one visual component.
function renderChecklistTiles(containerId, tiles, onClickFn, emptyMessage){
  const container = document.getElementById(containerId);
  if(!container) return;

  if(tiles === null){
    container.innerHTML = `<div class="pos-option-empty" style="width:100%;grid-column:1/-1;">${emptyMessage}</div>`;
    return;
  }

  container.innerHTML = tiles.map(t=>{
    const done = t.total > 0 && t.checked === t.total;
    const pct = t.total > 0 ? Math.round((t.checked / t.total) * 100) : 0;
    return `
      <button type="button" class="checklist-tile ${done ? 'done' : ''}" onclick="${onClickFn}(${jsArg(t.key)})">
        <div class="checklist-tile-top">
          <span class="checklist-tile-icon">${escapeHtml(t.icon || '')}</span>
          <span class="checklist-tile-check">✓</span>
        </div>
        <div class="checklist-tile-name">${escapeHtml(t.name)}</div>
        <span class="hub-ring is-sm checklist-tile-ring${done ? ' is-good' : ''}" style="--p:${pct}" role="img" aria-label="${t.checked} of ${t.total}"><b>${t.checked}<small>/${t.total}</small></b></span>
      </button>
    `;
  }).join('');
}

function getZoneItems(zoneName){
  return zoneName === 'Final Check' ? FINAL_CHECK_ITEMS : (ZONE_CHECKLISTS[zoneName] || []);
}

function getZoneDayparts(){
  return zoneResetDayparts.map(dp => dp.name);
}

function getZoneCompletion(dateISO, daypart, zoneName){
  const items = getZoneItems(zoneName);
  const state = (zoneChecklistState[dateISO] && zoneChecklistState[dateISO][daypart] && zoneChecklistState[dateISO][daypart][zoneName]) || {};
  const checked = items.filter(item => state[item]).length;
  return {checked, total: items.length};
}

function getOverallCompletion(dateISO){
  let checked = 0, total = 0;
  getZoneDayparts().forEach(daypart=>{
    ALL_ZONE_NAMES.forEach(zone=>{
      const c = getZoneCompletion(dateISO, daypart, zone);
      checked += c.checked;
      total += c.total;
    });
  });
  return total > 0 ? Math.round((checked / total) * 100) : 0;
}

function recomputeChecklistHistory(dateISO){
  zoneChecklistHistory[dateISO] = {overall: getOverallCompletion(dateISO)};
}

function pruneZoneChecklistData(){
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 60);
  const cutoffISO = toLocalISODate(cutoff);
  let pruned = false;
  Object.keys(zoneChecklistHistory).forEach(key=>{
    if(key < cutoffISO){
      delete zoneChecklistHistory[key];
      pruned = true;
    }
  });
  if(pruneZoneOwnersAndNotes(cutoffISO)) pruned = true;
  return pruned;
}

// The Zone Resets page's place (zone-page.js): the handoff open ('' is the
// day's list) and the zone whose list is on the sheet. Nothing opens by
// itself (Tim, Nov 23 2026); Home's "zone" lines set the handoff (right-now.js).
let currentChecklistZone = '';
let currentZoneDaypart = '';

// Each handoff's sky, by its place in the day (suSkyArt).
const ZR_HANDOFF_SKIES = ['morning', 'midday', 'afternoon', 'dusk', 'night'];

function zrHandoffParts(name){
  const m = name.match(/^(.*?)\s*\(([^)]*)\)$/);
  return m ? {title: m[1].replace(' to ', ' → '), time: m[2]} : {title: name, time: ''};
}

// The handoff under way now, or the next one; after the last, Close.
function zrCurrentHandoff(){
  const now = new Date();
  const mins = now.getHours() * 60 + now.getMinutes();
  const toMins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const dp = zoneResetDayparts.find(d => mins < toMins(d.time) + 60) || zoneResetDayparts[zoneResetDayparts.length - 1];
  return dp.name;
}

// Today's Lead Captain for a handoff, from Set Ups (FOH), or ''.
function zrHandoffLead(handoff){
  const dp = fohDayparts.find(d => d.name.startsWith(handoff.leadFrom + ' ('));
  return dp ? (posAssignments['foh||' + today + '||' + dp.name + '||' + SU_LEAD_CAPTAIN] || '') : '';
}

function getHandoffZoneCompletion(dateISO, daypart){
  let checked = 0, total = 0;
  ALL_ZONE_NAMES.forEach(zone=>{
    const c = getZoneCompletion(dateISO, daypart, zone);
    checked += c.checked;
    total += c.total;
  });
  return {checked, total};
}

// The Zone Resets page itself (the day, a handoff's zones, a zone's list on a
// sheet, the owner sheet, the last six days) is zone-page.js, loaded with the
// rest: Home and Set Ups only need what's above and the owners further down.

products = wasteDefaultProducts();

// FOH dayparts on Analytics Hub's hours (Tim, Oct 2026): Breakfast to 10:30,
// Lunch to 1, Transition 1–2, Mid 2–5, Dinner 5–8, Close 8 to close.
const fohDayparts = [
  {name: 'Early Breakfast (6:00-8:00)', time: '6:00'},
  {name: 'Breakfast (8:00-10:30)', time: '8:00'},
  {name: 'Lunch (10:30-1:00)', time: '10:30'},
  {name: 'Transition (1:00-2:00)', time: '13:00'},
  {name: 'Mid (2:00-5:00)', time: '14:00'},
  {name: 'Dinner (5:00-8:00)', time: '17:00'},
  {name: 'Close (8:00-10:00)', time: '20:00'},
];

const bohDayparts = [
  {name: 'Early Breakfast (6:00-8:00)', time: '6:00'},
  {name: 'Breakfast (8:00-10:30)', time: '8:00'},
  {name: 'Lunch (10:30-2:00)', time: '10:30'},
  {name: 'Afternoon (2:00-5:00)', time: '14:00'},
  {name: 'Dinner (5:00-8:00)', time: '17:00'},
  {name: 'Close (8:00-10:00)', time: '20:00'},
];

// Daypart names that changed (Oct 2026). Saved data keyed by the old
// names — assignments, coverage flags, day types, position notes, the set-up
// history — moves over when the state loads (storage.js). Keys read
// section||date||daypart||slot, section||date||daypart, or
// section||daypart||slot; the section decides, since BOH keeps an
// 'Afternoon (2:00-5:00)' of its own. BOH's Mid (10:30-2:00) is Lunch.
const SU_DAYPART_RENAMES = {
  foh: {'Breakfast (8:00-11:00)': 'Breakfast (8:00-10:30)', 'Lunch (11:00-2:00)': 'Lunch (10:30-1:00)', 'Afternoon (2:00-5:00)': 'Mid (2:00-5:00)'},
  boh: {'Mid (10:30-2:00)': 'Lunch (10:30-2:00)'}
};
function suRenamedKey(key){
  const parts = String(key).split('||');
  const map = SU_DAYPART_RENAMES[parts[0]];
  if(!map) return key;
  const i = parts.findIndex((p, n) => n > 0 && map[p]);
  if(i === -1) return key;
  parts[i] = map[parts[i]];
  return parts.join('||');
}
function suMigrateDaypartNames(){
  let changed = false;
  const remap = obj => {
    if(!obj || typeof obj !== 'object') return;
    Object.keys(obj).forEach(k => {
      const nk = suRenamedKey(k);
      if(nk === k) return;
      if(obj[nk] === undefined) obj[nk] = obj[k];
      delete obj[k];
      changed = true;
    });
  };
  if(typeof posAssignments !== 'undefined') remap(posAssignments);
  if(typeof posVacancyFlags !== 'undefined') remap(posVacancyFlags);
  if(typeof setupDayTypes !== 'undefined') remap(setupDayTypes);
  if(typeof posNotes !== 'undefined') remap(posNotes);
  if(typeof setupHistory !== 'undefined' && setupHistory && Array.isArray(setupHistory.slots)){
    setupHistory.slots = setupHistory.slots.map(s => { const n = suRenamedKey(s); if(n !== s) changed = true; return n; });
  }
  return changed;
}

// leadFrom: the FOH Set Ups daypart whose Lead Captain owns this reset (the
// leader handing off), shown on the handoff's banner. crewFrom: the daypart
// whose set up does the zone resets, when it isn't the one on the floor at
// the handoff's time (Breakfast to Lunch starts as Lunch does, but the
// breakfast crew resets their zones; Tim).
const zoneResetDayparts = [
  {name: 'Breakfast to Lunch (10:30am - 11:30am)', time: '10:30', leadFrom: 'Breakfast', crewFrom: 'Breakfast'},
  {name: 'Lunch to Mid (1:00pm - 2:00pm)', time: '13:00', leadFrom: 'Lunch'},
  {name: 'Mid to Dinner (4:00pm - 5:00pm)', time: '16:00', leadFrom: 'Mid'},
  {name: 'Dinner to Late Night (7:00pm - 8:00pm)', time: '19:00', leadFrom: 'Dinner'},
  {name: 'Close', time: '21:00', leadFrom: 'Close'},
];

// FOH positions per daypart, in the Google Sheet set up's priority order (top
// = most important). Set Ups lists them in this order and never lets a spot
// be skipped for one lower down.
const fohPositions = {
  'Early Breakfast (6:00-8:00)': ['iPOS 1 LANE 1', 'iPOS 2 LANE 2', 'DT Bagger 1', 'Drinks 1', 'OMD 1', 'Drinks 3 / Runner', 'Host 1'],
  'Breakfast (8:00-10:30)': ['iPOS 1 (Captain)', 'iPOS 2 LANE 2', 'DT Bagger 1', 'Drinks 1', 'OMD 1', 'Host 1', 'FC Bagger', 'Drinks 3', 'DT Bagger 2', 'iPOS 3 LANE 3', 'Runner', 'Host 2', 'Drinks 2', 'iPOS 4 LANE 1'],
  'Lunch (10:30-1:00)': ['iPOS 1 (Captain)', 'iPOS 2 LANE 1', 'iPOS 3 LANE 2', 'iPOS 4 LANE 1', 'iPOS 5 LANE 2', 'DT Bagger 1 (Cockpit Cap)', 'DT Bagger 2', 'Drinks 1', 'Drinks 2/Sample Prep', 'OMD 1', 'OMD 2', 'FC Bagger', 'Drinks 3', 'Host 1 (Captain)', 'Host 2', 'Runner', 'Surfer', 'iPOS 6 LANE 1', 'OMD 3', 'Host 3', 'Host 4', 'iPOS 7 LANE 2', 'Traffic Lane 1', 'iPOS 8 LANE 2', 'DT Bagger 4'],
  'Transition (1:00-2:00)': ['iPOS 1 (Captain)', 'iPOS 2 LANE 2', 'iPOS 3 LANE 1', 'DT Bagger 1 (Cockpit Cap)', 'FC Bagger', 'OMD 1', 'Host 1 (Captain)', 'Drinks 1', 'Drink 3', 'Runner', 'Lemonades', 'Pouches'],
  'Mid (2:00-5:00)': ['iPOS 1 (Captain)', 'iPOS 2 LANE 2', 'iPOS 3 LANE 1', 'DT Bagger 1', 'Drinks 1', 'OMD 1', 'Host 1', 'FC Bagger', 'Drink 3', 'Host 2', 'Runner', 'iPOS 4 LANE 2', 'DT Bagger 2', 'Drinks 2', 'Shift Lead', 'Breaks', 'iPOS 5 LANE 1', 'DT Bagger 3', 'Host 3', 'iPOS 6 LANE 3', 'iPOS 7 LANE 1', 'Traffic Lane 1', 'Desserts'],
  'Dinner (5:00-8:00)': ['iPOS 1 (Captain)', 'iPOS 2 LANE 2', 'iPOS 3 LANE 2', 'iPOS 4 LANE 1', 'iPOS 5 LANE 2', 'DT Bagger 1 (Captain)', 'DT Bagger 2', 'Drinks 1', 'Drinks 2', 'OMD 1', 'OMD 2', 'FC Bagger', 'Drinks 3', 'Host 1', 'Host 2', 'Runner', 'DT Bagger 3', 'Host 3', 'iPOS 6 LANE 3', 'OMD 3', 'iPOS 7 LANE 1', 'Traffic Lane 1', 'iPOS 8 LANE 2', 'DT Bagger 4'],
  'Close (8:00-10:00)': ['iPOS 1 LANE 1', 'iPOS 2 LANE 2', 'DT Bagger 1', 'Drinks 1', 'OMD', 'Host 1', 'FC Bagger', 'Drinks 3', 'Runner', 'Lemonades', 'Floors'],
};

const bohPositions = {
  'Early Breakfast (6:00-8:00)': ['Breader', 'Primary/Machines', 'Secondary', 'Prep', 'Filters'],
  'Breakfast (8:00-10:30)': ['Breader', 'Primary/Machines', 'Secondary', 'Prep', 'Biscuit/Eggs', 'Prep 2', 'Breaks'],
  'Lunch (10:30-2:00)': ['Breader1', 'Breader 2', 'Machines', 'Primary 1', 'Fries', 'Secondari 1', 'Primary 2', 'Secondari 2', 'Prep', 'Primari 3'],
  'Afternoon (2:00-5:00)': ['Breader 1', 'Machines', 'Primary 1', 'Fries', 'Secondary 1', 'Breader 2', 'Prep'],
  'Dinner (5:00-8:00)': ['Breader 1', 'Breader 2', 'Machines', 'Primary 1', 'Fries', 'Secondary 1', 'Primary 2', 'Secondary 2', 'Prep'],
  'Close (8:00-10:00)': ['Breader 1', 'Breader 2', 'Machines', 'Primary 1', 'Fries', 'Secondary 1', 'Primary 2', 'Secondary 2', 'Prep', 'Floors', 'Prep/dishes'],
};

// ----- Zone reset owners -----
// A zone's reset belongs to the positions that work that zone, so filling
// the set up assigns the resets (the old "Drinks Zone" / "Bagging Zone"
// spots are gone). The positions are the FOH daypart on the floor during
// the handoff (Lunch → Mid at 1:00 is the Transition set up), or the crew
// handing off where a handoff names one (Breakfast → Lunch is Breakfast's
// set up). A zone whose
// positions are all open has no owner until someone is handed it; a leader
// can hand any zone to extra people too (zoneOwners, per day and handoff).
const ZONE_OWNER_RULES = {
  'Dining Room': /^host/i,
  'Restrooms': /^host/i,
  'Front Counter': /^fc bagger/i,
  'Bagging Station': /^dt bagger/i,
  'Drinks Zone': /^(drinks? [12]\b|lemonade)/i,
  'Outside': /^omd\b/i,
  'Soda Room / Tea Station': /^drinks? 3\b/i,
  'The Spot': /^runner/i,
  'Final Check': null   // the Lead Captain
};
let zoneOwners = {};   // date -> handoff name -> zone -> [names handed the zone]
let callIns = {};      // "YYYY-MM-DD" -> {name key: {name, status: called|yes|no, by, at}} (team-schedule.js)
let posNotes = {};     // "section||date||daypart||slot" -> [{text, by, ts}], newest last

// The FOH daypart whose set up does a handoff's resets: the one it names
// (crewFrom), else the one on the floor when it starts (the last one
// starting at or before the handoff's time).
function zrHandoffDaypart(handoff){
  if(handoff.crewFrom) return fohDayparts.find(dp => dp.name.split(' (')[0] === handoff.crewFrom) || null;
  const toMins = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
  const at = toMins(handoff.time);
  let pick = null;
  fohDayparts.forEach(dp => { if(toMins(dp.time) <= at) pick = dp; });
  return pick;
}

// The handoff that happens during a FOH daypart, or null.
function zrHandoffForDaypart(dpName){
  return zoneResetDayparts.find(h => { const dp = zrHandoffDaypart(h); return dp && dp.name === dpName; }) || null;
}

// Who owns a zone's reset on a day: the people in its positions, plus
// anyone it was handed to. {all, fromPos, added, dp}.
function zrZoneOwners(date, handoffName, zone){
  const handoff = zoneResetDayparts.find(h => h.name === handoffName);
  const dp = handoff ? zrHandoffDaypart(handoff) : null;
  const rule = ZONE_OWNER_RULES[zone];
  const prefix = 'foh||' + date + '||' + (dp ? dp.name : '') + '||';
  const fromPos = [];
  if(dp && rule === null){
    suSplitNames(posAssignments[prefix + SU_LEAD_CAPTAIN]).forEach(n => fromPos.push(n));
  } else if(dp && rule){
    (fohPositions[dp.name] || []).forEach(slot => {
      if(rule.test(slot)) suSplitNames(posAssignments[prefix + slot]).forEach(n => fromPos.push(n));
    });
  }
  const handed = ((zoneOwners[date] || {})[handoffName] || {})[zone] || [];
  const seen = new Set();
  const uniq = list => list.filter(n => { const k = n.trim().toLowerCase(); if(!k || seen.has(k)) return false; seen.add(k); return true; });
  const all = uniq([...fromPos, ...handed]);
  const posSet = new Set(fromPos.map(n => n.trim().toLowerCase()));
  return {all, fromPos: all.filter(n => posSet.has(n.trim().toLowerCase())), added: all.filter(n => !posSet.has(n.trim().toLowerCase())), dp};
}

function zrHandZone(date, handoffName, zone, name){
  if(!zoneOwners[date]) zoneOwners[date] = {};
  if(!zoneOwners[date][handoffName]) zoneOwners[date][handoffName] = {};
  const list = zoneOwners[date][handoffName][zone] || [];
  if(!list.some(n => n.toLowerCase() === name.toLowerCase())) list.push(name);
  zoneOwners[date][handoffName][zone] = list;
}

function zrUnhandZone(date, handoffName, zone){
  const h = zoneOwners[date] && zoneOwners[date][handoffName];
  if(!h) return;
  delete h[zone];
  if(!Object.keys(h).length) delete zoneOwners[date][handoffName];
  if(!Object.keys(zoneOwners[date]).length) delete zoneOwners[date];
}

// Zones of a handoff nobody owns yet.
function zrUnownedZones(date, handoffName){
  return ALL_ZONE_NAMES.filter(z => !zrZoneOwners(date, handoffName, z).all.length);
}

// Whether the set up on the floor for a handoff has anyone placed yet. Until
// it does, the Zone Reset page doesn't call every zone unowned.
function zrSetupExists(date, handoffName){
  const handoff = zoneResetDayparts.find(h => h.name === handoffName);
  const dp = handoff ? zrHandoffDaypart(handoff) : null;
  if(!dp) return false;
  const prefix = 'foh||' + date + '||' + dp.name + '||';
  return Object.keys(posAssignments).some(k => k.startsWith(prefix) && posAssignments[k]);
}

// Position notes: anything the next person needs to know about a spot,
// always signed with the writer's initials and the time (there's no
// unsigned note). Keyed like posAssignments.
function posNotesFor(key){ return posNotes[key] || []; }

function addPosNote(key, text, by){
  const t = String(text || '').trim(), b = String(by || '').trim();
  if(!t || !b) return false;
  (posNotes[key] = posNotes[key] || []).push({text: t.slice(0, 500), by: b, ts: Date.now()});
  return true;
}

function removePosNote(key, index){
  const list = posNotes[key];
  if(!list || !list[index]) return;
  list.splice(index, 1);
  if(!list.length) delete posNotes[key];
}

// Owners and notes older than the checklist history (60 days) go.
function pruneZoneOwnersAndNotes(cutoffISO){
  let pruned = false;
  Object.keys(zoneOwners).forEach(d => { if(d < cutoffISO){ delete zoneOwners[d]; pruned = true; } });
  Object.keys(posNotes).forEach(k => { const d = k.split('||')[1] || ''; if(d < cutoffISO){ delete posNotes[k]; pruned = true; } });
  return pruned;
}
// ----- end zone reset owners -----

const OE_CATEGORY_ICONS = {
  'Guest Experience': '🙂',
  'Team & Positioning': '🧭',
  'Safety & Compliance': '🛡️'
};

const fohOEChecklistData = [
  {cat: 'Guest Experience', items: [
    'Dining room tables & floors clean',
    'Restrooms clean and stocked',
    'Drive-thru timing on pace with target',
    'Order accuracy spot-checked at handoff',
    'Digital/curbside orders staged correctly'
  ]},
  {cat: 'Team & Positioning', items: [
    'Team properly positioned per set-up chart',
    'Breaks on schedule, coverage confirmed',
    'Uniform and grooming standards met'
  ]},
  {cat: 'Safety & Compliance', items: [
    'Handwashing observed at proper intervals',
    'Walkways and exits clear',
    'Equipment in working order'
  ]}
];

// The Leader Transition List is off the hub for now (Tim, Nov 23 2026: it
// wasn't being used; back when leaders want it). Its items and what was
// saved stay, so it can come back with its history: the three values below
// are still loaded and saved as they are (storage.js, app.py STATE_SECTIONS).
const fohLeaderTransitionItems = [
  'Review labor vs. guest count for next daypart',
  'Update communication board',
  'Confirm break coverage plan',
  'Walk drive-thru and confirm timer target',
  'Check dining room + restrooms',
  'Hand off open action items to incoming leader',
  'Confirm cash drawers / safe counts',
  'Review upcoming reservations / large orders'
];

let fohOEDays = [];
let fohOEStreak = 0;
let fohOEChecked = {};
let fohOECheckedDate = null;
let fohLeaderTransitionChecked = {};
// Each day's count per handoff while the list was on the hub:
// {date: {handoff: [checked, total]}}.
let leaderTransitionHistory = {};
let fohLeaderTransitionDate = null;

const growthTrack = [
  {role: 'Team Member', color: '#E31C23', desc: "Lives out our mission of being the most caring brand by winning the hearts of our guests everyday."},
  {role: 'Trainer', color: '#1B3A57', desc: "Develops New Hires. Foundation of leading self. Proven in 5 Key Areas — FOH/BOH. Models the 3-step D.I.R. method. Committed to developing self & others."},
  {role: 'Team Lead', color: '#2E9BC7', desc: "Develops Team Members. Foundation of leading operations. Executes systems, policies, and procedures. Organizes shifts. Supports Directors in departments."},
  {role: 'Director', color: '#8C8C8C', desc: "Develops Supervisors. Foundation of leading a department. Has an ownership mindset. Supports the Executive team in driving culture through vision, values & execution."},
  {role: 'Executive', color: '#6E2C5A', desc: "Develops leaders. Foundation of leading the organization through vision, results & culture. Maximizes profits. Protects the Chick-fil-A brand. Models ownership mindset."}
];

const eoiRoles = {
  'Trainer': {
    from: 'Team Member',
    requirements: [
      'Certified Team Member — FOH or BOH (Pathways complete)',
      "Crushing it on all PEA roles in your section",
      'Models the 3-step D.I.R. (Demonstrate, Involve, Review) training method',
      'Shows commitment to developing self and others',
      'Lives out hospitality, hustle, and humility daily'
    ]
  },
  'Team Lead': {
    from: 'Trainer',
    requirements: [
      'Trainer Certified',
      'Completed 30-Day Trainer trial successfully',
      'Comfortable executing systems, policies, and procedures',
      'Able to organize and run a shift with minimal oversight',
      'Demonstrates readiness to develop other Team Members'
    ]
  },
  'Director': {
    from: 'Team Lead',
    requirements: [
      'Team Lead Certified',
      'Completed 1-Quarter Team Lead trial successfully',
      'Demonstrates an ownership mindset over shift outcomes',
      'Ready to develop Supervisors and lead a full department',
      'Aligned with vision, values, and execution standards'
    ]
  },
  'Executive': {
    from: 'Director',
    requirements: [
      'Director Certified',
      'Completed 2-Quarter Director trial successfully',
      'Demonstrates ability to lead through vision, results & culture',
      'Focused on maximizing profits and protecting the brand',
      'Models ownership mindset at an organizational level'
    ]
  }
};

let currentEOIRole = 'Trainer';
let eoiSubmissions = [];

const fohRoster = {
  Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [], Saturday: []
};
const bohRoster = {
  Monday: [], Tuesday: [], Wednesday: [], Thursday: [], Friday: [], Saturday: []
};

let currentPosSection = 'foh';
let breakCountdowns = {};
let completedBreaks = {};
let zoneChecklistState = {};
let zoneChecklistHistory = {};
let numbersData = {};
let lastUpdated = {};
let posAssignments = {};
let posVacancyFlags = {};

const defaultPillars = [
  {
    id: 'pillar1',
    title: 'Develop Exceptional Leaders',
    focus: 'Huddles that make it to the TM, Shift scorecarding, Zone captain rotations / execution',
    goal: '50 Leadership PEAs/QTR, PEA submissions daily',
    initiatives: 'Casey day logging, Director weekly reflection report'
  },
  {
    id: 'pillar2',
    title: 'Build and Retain A High Performing Team',
    focus: 'Leverage CARES Cash, EVP - where are we missing?, Training Guide mastery',
    goal: '15 Daily PEA Submissions, TMs love their job',
    initiatives: 'Dual submissions count as 1 (3H PEA)'
  },
  {
    id: 'pillar3',
    title: 'Deliver Operational Excellence Every Day',
    focus: 'Sub 3-minute SOS, Make speed visible to TMs',
    goal: 'Maintain Top 5% OSAT - Pursuit of 90s Club',
    initiatives: ''
  },
  {
    id: 'pillar4',
    title: 'Steward Resources with Excellence',
    focus: 'Smart Scheduling, Stewardship role, List completion - cleanliness',
    goal: 'Stay visit-ready, 90+ productivity',
    initiatives: ''
  },
  {
    id: 'pillar5',
    title: 'Grow Sales Through Care',
    focus: 'Mobile SOS down to 1:30, Convert scans - TMS, Mobile SBBA events',
    goal: '10% increase Mobile Thru by EOQ, 30% transactions',
    initiatives: 'Share remarkable moments stories'
  },
  {
    id: 'pillar6',
    title: 'Create Meaningful Guest Connections',
    focus: 'OMD hospitality - 5 seconds, Surprise & Delight moments, Daily samples',
    goal: '95% on SmartShop ACE + 2nd Mile',
    initiatives: 'Disney - guest ends interaction'
  }
];

const defaultMetrics = [
  { id: 'metric1', name: 'OSAT · Top 5%', standard: 'Top 5%', value: '', rating: 2 },
  { id: 'metric2', name: 'Food Safety Score', standard: '1', value: '', rating: 2 },
  { id: 'metric3', name: 'Drive-Thru Ranking', standard: 'Top 100', value: '', rating: 2 },
  { id: 'metric4', name: 'Food Cost Gap', standard: '0.50%', value: '', rating: 2 },
  { id: 'metric5', name: 'Productivity', standard: '$90+', value: '', rating: 2 }
];

let lxPillars = [];
let lxMetrics = [];
let lxLastUpdated = null;
let lxQuarters = {};   // the LX board by quarter (lx-quarters.js)

const defaultGXData = {
  wig: {
    mtdSales: {value: '$402,555', label: 'MTD Sales $'},
    mtdSalesChange: {value: '3.49%', label: 'MTD Sales Change %'},
    ytdSales: {value: '', label: 'YTD Sales $'},
    ytdSalesChange: {value: '', label: 'YTD Sales Change %'}
  },
  dt: {
    market: {value: '9', label: 'Market'},
    state: {value: '57', label: 'State'},
    chain: {value: '305', label: 'Chain'}
  },
  satisfaction: {
    highlySatisfied: {value: '82%', label: '% Highly Satisfied'},
    top5Satisfied: {value: '86%', label: 'Top 5% Highly Satisfied'},
    notSatisfied: {value: '18%', label: '% Not Satisfied'},
    foodSafety: {value: '5', label: 'Food Safety Score'}
  },
  craveable: {
    overallTaste: {value: '81%', top5: '85%', label: 'Overall Taste'},
    tasteFries: {value: '82%', top5: '85%', label: 'Taste - Fries'},
    tasteCFA: {value: '83%', top5: '85%', label: 'Taste - CFA'},
    tasteSpicy: {value: '81%', top5: '84%', label: 'Taste - Spicy'},
    tasteNuggets: {value: '87%', top5: '89%', label: 'Taste - Nuggets'},
    mostRecentQIV: {value: '97.4%', top5: '98%', label: 'Most Recent QIV'},
    tempFries: {value: '80%', top5: '85%', label: 'Temperature - Fries'},
    tempCFA: {value: '80%', top5: '85%', label: 'Temperature - CFA'},
    tempSpicy: {value: '80%', top5: '85%', label: 'Temperature - Spicy'},
    tempNuggets: {value: '80%', top5: '85%', label: 'Temperature - Nuggets'},
    portionSize: {value: '70%', top5: '80%', label: 'Portion Size'},
    smartShopScore: {value: '91%', top5: '93%', label: 'Smart Shop Score'}
  },
  service: {
    fastService: {value: '80%', top5: '85%', label: 'Fast Service'},
    speedOfService: {value: '2:59', top5: '2:45', label: 'Speed of Service'},
    orderAccuracy: {value: '95%', top5: '97%', label: 'Order Accuracy'},
    smartShopScore: {value: '92%', top5: '94%', label: 'Smart Shop Score'}
  },
  welcoming: {
    cleanliness: {value: '82%', top5: '90%', label: 'Cleanliness'},
    smartShopScore: {value: '98%', top5: '99%', label: 'Smart Shop Score'}
  },
  secondMile: {
    opportunities: [
      'Slow down to confirm orders',
      'Use guest names consistently',
      'Provide clear, confident directions to guests'
    ],
    smartShopScore: {value: '87%', label: 'Smart Shop Score'}
  },
  teamMembers: {
    coachingFocus: [
      'Respond with "My Pleasure" when thanked by guests.',
      'Consistently share a smile during interactions.'
    ],
    attentiveCourteous: {value: '84%', label: 'Attentive + Courteous Employees'},
    smartShopScore: {value: '93%', label: 'Smart Shop Score'}
  },
  lastUpdated: null
};

let gxData = JSON.parse(JSON.stringify(defaultGXData));

const defaultTXData = {
  events: [
    {id: 'evt1', name: 'Trainer Trials Begin', date: '2026-09-05'},
    {id: 'evt2', name: '90 Day Engagement', date: '2026-09-15'},
    {id: 'evt3', name: 'Team Leader Evaluations', date: '2026-09-22'},
    {id: 'evt4', name: 'Certification Exam Window', date: '2026-10-01'}
  ],
  trialTrainers: [
    {id: 'trial1', name: 'Jacob Martinez', startDate: '2026-08-15'},
    {id: 'trial2', name: 'Aurora Silva', startDate: '2026-08-18'}
  ],
  certCompetitive: [
    {id: 'cert1', name: 'Carlos Reyes', level: 'Team Leader', targetDate: '2026-09-30'},
    {id: 'cert2', name: 'Nestor Campos', level: 'Trainer', targetDate: '2026-10-15'}
  ],
  celebrations: [
    {id: 'celeb1', name: 'Ki Rodriguez', date: '08-15', type: 'birthday'},
    {id: 'celeb2', name: 'Traci Danmeyer', date: '08-22', type: 'anniversary'},
    {id: 'celeb3', name: 'Ashley Ramirez', date: '08-28', type: 'birthday'}
  ],
  lastUpdated: null
};

let txData = JSON.parse(JSON.stringify(defaultTXData));

// Home screen quotes. Every one is checked word for word against a published
// source (Chick-fil-A's own pages and press coverage, S. Truett Cathy's books,
// the leadership team's books, the coaches the team studies in their own
// words: Duke's and Alabama's own transcripts and magazines, Nike's Mamba
// Mentality pages, the books); nothing is paraphrased. Two passages of one
// source may be joined with an ellipsis. Add new ones only with a source.
// Tim, Dec 8 2026 ("Are they the most impactful? Are they the most succinct
// and clear?"; the team studies Coach Saban, Coach K and Kobe Bryant): a line
// anyone on the team can act on today beats one only a leader can, and a
// quote that needs its story to make sense is left out.
// `es` is the kitchen's Spanish, shown under the English on the kitchen's
// side only and marked as a translation (Tim picked it the same day): the
// English is the quote of record.
const TRUETT = 'S. Truett Cathy';
const homeQuotes = [
  {text: "Food is essential to life. Therefore, make it good.", author: TRUETT, source: "On the wall of Chick-fil-A restaurants", es: "La comida es esencial para la vida. Por eso, hazla buena."},
  {text: "We should be about more than just selling chicken; we should be a part of our customers' lives and the communities in which we serve.", author: TRUETT, source: "Chick-fil-A, 2014 (as quoted by QSR Magazine)", es: "Debemos ser más que vender pollo; debemos ser parte de la vida de nuestros clientes y de las comunidades a las que servimos."},
  {text: "How do you know someone needs encouragement? If they're breathing.", author: TRUETT, source: "Chick-fil-A, A Heartfelt Tribute to Our Founder", es: "¿Cómo sabes si alguien necesita ánimo? Si está respirando."},
  {text: "If you're not having fun, you're not doing it right.", author: TRUETT, source: "Chick-fil-A, A Heartfelt Tribute to Our Founder", es: "Si no te estás divirtiendo, no lo estás haciendo bien."},
  {text: "Nearly every moment of every day we have the opportunity to give something to someone else – our time, our love, our resources.", author: TRUETT, source: "Eat Mor Chikin: Inspire More People", es: "Casi en cada momento de cada día tenemos la oportunidad de dar algo a alguien: nuestro tiempo, nuestro amor, nuestros recursos."},
  {text: "I delivered each paper as if I were delivering it to the front door of the governor's mansion.", author: TRUETT, source: "On his first job, delivering newspapers", es: "Entregaba cada periódico como si lo llevara a la puerta de la mansión del gobernador."},
  {text: "I'd like to be remembered as one who kept my priorities in the right order.", author: TRUETT, source: "Chick-fil-A, 2014 (as quoted by NBC News)", es: "Me gustaría que me recordaran como alguien que mantuvo sus prioridades en el orden correcto."},
  {text: "We live in a changing world, but we need to be reminded that the important things have not changed.", author: TRUETT, source: "Chick-fil-A, 2014 (as quoted by NBC News)", es: "Vivimos en un mundo que cambia, pero necesitamos recordar que las cosas importantes no han cambiado."},

  {text: "I don't believe in rules. I believe in standards.", author: "Coach Mike Krzyzewski", source: "Duke Magazine, “Next Play”", es: "No creo en las reglas. Creo en los estándares."},
  {text: "Whatever you have just done is not nearly as important as what you are doing right now.", author: "Coach Mike Krzyzewski", source: "On “Next play” (Duke Magazine)", es: "Lo que acabas de hacer no es ni de cerca tan importante como lo que estás haciendo ahora mismo."},
  {text: "This is our floor. And we should want to take care of it.", author: "Coach Mike Krzyzewski", source: "To his team, on a paper left on the locker room floor (Duke Magazine)", es: "Este es nuestro piso. Y deberíamos querer cuidarlo."},
  {text: "Everyone wants to win. But not everyone wants to prepare to win.", author: "Coach Mike Krzyzewski", source: "Duke Medicine Grand Rounds, October 2025", es: "Todos quieren ganar. Pero no todos quieren prepararse para ganar."},
  {text: "Your team knows things you don't. Listening creates ownership.", author: "Coach Mike Krzyzewski", source: "Duke Medicine Grand Rounds, October 2025", es: "Tu equipo sabe cosas que tú no sabes. Escuchar crea compromiso."},
  {text: "Every choice, every decision, everything that we do every day, we want to be a champion.", author: "Coach Nick Saban", source: "Introductory press conference, University of Alabama, January 2007", es: "Cada elección, cada decisión, todo lo que hacemos cada día, queremos ser campeones."},
  {text: "Positively affect your teammates every day in the choices and decisions that you make.", author: "Coach Nick Saban", source: "Introductory press conference, University of Alabama, January 2007", es: "Influye de forma positiva en tus compañeros cada día con las elecciones y decisiones que tomas."},
  {text: "Not going to talk about what we're going to accomplish; we're going to talk about how we're going to do it.", author: "Coach Nick Saban", source: "Introductory press conference, University of Alabama, January 2007", es: "No vamos a hablar de lo que vamos a lograr; vamos a hablar de cómo lo vamos a hacer."},
  {text: "It's a constant quest to try to be better today than you were yesterday.", author: "Kobe Bryant", source: "On the Mamba Mentality (Nike)", es: "Es una búsqueda constante de ser mejor hoy de lo que fuiste ayer."},
  {text: "Everything negative—pressure, challenges—is all an opportunity for me to rise.", author: "Kobe Bryant", source: "Nike, Mamba Mentality", es: "Todo lo negativo, la presión, los retos, es una oportunidad para superarme."},
  {text: "If the price was a lot of work and a few missed shots, I was OK with that.", author: "Kobe Bryant", source: "The Mamba Mentality", es: "Si el precio era mucho trabajo y algunos tiros fallados, me parecía bien."},
  {text: "The mindset isn't about seeking a result—it's more about the process of getting to that result.", author: "Kobe Bryant", source: "The Mamba Mentality", es: "La mentalidad no se trata de buscar un resultado; se trata más del proceso para llegar a ese resultado."},
  {text: "Be quick, but don't hurry.", author: "Coach John Wooden", source: "Be Quick—But Don't Hurry! (with Andrew Hill)", es: "Sé rápido, pero no te apresures."},

  {text: "Others control our opportunities, we control our readiness.", author: "Mark Miller", source: "The Heart of Leadership", es: "Otros controlan nuestras oportunidades; nosotros controlamos nuestra preparación."},
  {text: "When you expect the best from people, you will often see more in them than they see in themselves.", author: "Mark Miller", source: "The Heart of Leadership", es: "Cuando esperas lo mejor de las personas, a menudo ves en ellas más de lo que ellas ven en sí mismas."},
  {text: "You can lead with or without a title. If you wait until you get a title, you may wait forever.", author: "Mark Miller", source: "The Heart of Leadership", es: "Puedes liderar con o sin un título. Si esperas a tener un título, quizá esperes para siempre."},
  {text: "Getting the right plate to the right person at the right table is service. But genuinely engaging with the person you're serving, so you can make an authentic connection—that's hospitality.", author: "Will Guidara", source: "Unreasonable Hospitality", es: "Llevar el plato correcto a la persona correcta en la mesa correcta es servicio. Pero conectar de verdad con la persona a la que sirves, para lograr una conexión auténtica, eso es hospitalidad."},
  {text: "It is teamwork that remains the ultimate competitive advantage, both because it is so powerful and so rare.", author: "Patrick Lencioni", source: "The Five Dysfunctions of a Team", es: "El trabajo en equipo sigue siendo la mayor ventaja competitiva, porque es tan poderoso y tan poco común."},
  {text: "Do what the customer loves, and the money will follow.", author: "Horst Schulze", source: "Excellence Wins", es: "Haz lo que le encanta al cliente, y el dinero vendrá después."},
  {text: "We are not servants. We are ladies and gentlemen serving ladies and gentlemen.", author: "Horst Schulze", source: "Interview with Chief Executive", es: "No somos sirvientes. Somos damas y caballeros sirviendo a damas y caballeros."},
  {text: "If you want to change the world, start off by making your bed.", author: "Admiral William H. McRaven", source: "Make Your Bed", es: "Si quieres cambiar el mundo, empieza por tender tu cama."},
  {text: "If you can't do the little things right, you will never do the big things right.", author: "Admiral William H. McRaven", source: "University of Texas commencement, 2014", es: "Si no puedes hacer bien las cosas pequeñas, nunca harás bien las grandes."},
  {text: "Good is the enemy of great.", author: "Jim Collins", source: "Good to Great", es: "Lo bueno es enemigo de lo excelente."},
  {text: "If you're not keeping score, you're just practicing.", author: "McChesney, Covey & Huling", source: "The 4 Disciplines of Execution", es: "Si no llevas la cuenta, solo estás practicando."},
  {text: "To achieve a goal you've never achieved before, you must do things you've never done before.", author: "McChesney, Covey & Huling", source: "The 4 Disciplines of Execution", es: "Para lograr una meta que nunca has logrado, tienes que hacer cosas que nunca has hecho."},
  {text: "Fix what bugs you.", author: "Paul Akers", source: "2 Second Lean", es: "Arregla lo que te molesta."},
  {text: "Leadership is not a rank, it is a responsibility. Leadership is not about being in charge, it is about taking care of those in your charge.", author: "Simon Sinek", source: "Leaders Eat Last", es: "El liderazgo no es un rango, es una responsabilidad. No se trata de estar a cargo, sino de cuidar a quienes están a tu cargo."},
  {text: "Leaders are not responsible for the results, leaders are responsible for the people who are responsible for the results.", author: "Simon Sinek", source: "The Infinite Game", es: "Los líderes no son responsables de los resultados; son responsables de las personas que son responsables de los resultados."},
  {text: "There is a difference between a group of people who work together and a group of people who trust each other.", author: "Simon Sinek", source: "The Infinite Game", es: "Hay una diferencia entre un grupo de personas que trabajan juntas y un grupo de personas que confían entre sí."},
  {text: "You do not rise to the level of your goals. You fall to the level of your systems.", author: "James Clear", source: "Atomic Habits", es: "No te elevas al nivel de tus metas. Caes al nivel de tus sistemas."},
  {text: "Every action you take is a vote for the type of person you wish to become.", author: "James Clear", source: "Atomic Habits", es: "Cada acción que tomas es un voto por el tipo de persona que quieres ser."},
  {text: "Leaders who refuse to listen will eventually be surrounded by people who have nothing helpful to say.", author: "Andy Stanley", source: "Andy Stanley Leadership Podcast", es: "Los líderes que se niegan a escuchar terminarán rodeados de personas que no tienen nada útil que decir."},
  {text: "What we want to hear least is generally what we need to hear most.", author: "Andy Stanley", source: "Andy Stanley Leadership Podcast", es: "Lo que menos queremos oír suele ser lo que más necesitamos oír."},
];

// One quote a day, the same one on every device in the store (Tim, Dec 6
// 2026: "the best quotes and the best way of displaying them"; a new one at
// every load read as noise, and a shared one can be said at a huddle). The
// day picks its place in the list by a stride that shares no factor with
// the list's length, so one author's quotes don't run for a week and every
// quote comes round before any repeats. A tap shows another, until the next
// load. Short enough to read in big type: HOME_QUOTE_MAX (the tests check).
const HOME_QUOTE_MAX = 200;
function homeQuoteStride(n){
  const gcd = (a, b)=> b ? gcd(b, a % b) : a;
  let s = 23;
  while(n > 1 && gcd(s, n) !== 1) s++;
  return s;
}
function homeQuoteOfDay(d){
  const day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  return (day * homeQuoteStride(homeQuotes.length)) % homeQuotes.length;
}
let homeQuoteSkips = 0;
function homeQuoteCurrent(){
  const n = homeQuotes.length;
  return homeQuotes[(homeQuoteOfDay(new Date()) + homeQuoteSkips * homeQuoteStride(n)) % n];
}
function homeQuoteNext(){ homeQuoteSkips = (homeQuoteSkips + 1) % homeQuotes.length; }
// How big the type can be: by how much there is to read.
function homeQuoteSize(text){ const n = String(text || '').length; return n <= 70 ? 'is-short' : n <= 130 ? '' : 'is-long'; }

const defaultHomeData = {
  vision: "***To be the most caring brand in Buda!***\n\nTo give back more, we are focused on growing our influence within our team, business and community through caring!",
  mission: "***WINNING HEARTS EVERY DAY***\n\nWe want to create and foster a culture of connecting every team member's everyday to the shared mission of winning hearts every day.",
  values: "• ***Hospitality*** — Serving with warmth, care, and an others-first mindset. Making everyone feel seen, valued, and welcomed.\n• ***Hustle*** — Working with urgency, energy, and focus. Moving fast without rushing, and striving for excellence.\n• ***Humility*** — Being receptive to feedback with a team-first mindset. Eager to grow while choosing integrity and putting others before self.",
  wins: [
    {id: 'win1', name: 'Casey', role: 'Executive', content: ''},
    {id: 'win2', name: 'Ki', role: 'BOH Director', content: ''},
    {id: 'win3', name: 'Tim', role: 'FOH Director', content: ''}
  ],
  lastUpdated: null
};

let homeData = JSON.parse(JSON.stringify(defaultHomeData));
