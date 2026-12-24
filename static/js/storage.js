// ===== FIREBASE (via Flask proxy) =====
const API_BASE = window.location.origin === 'file://' ? 'http://localhost:5000' : window.location.origin;

// The saved data is split into sections (state/<name> on the server). A save
// sends only what changed — "Drinks 1 = Avah", "add this waste entry" — and
// the server applies it to the latest data (see state-patch.js), so two
// people saving at once both keep their changes. Other people's changes
// arrive on their own: when the page comes back into view and every 30
// seconds while it's open. Must match STATE_SECTIONS in app.py
// (tests/test_state.py checks); a key in no section goes to 'misc'.
const STATE_SECTIONS = {
  manager: ['wasteTarget', 'safeTarget', 'products', 'deletedProductIds', 'productFixesVersion',
            'productCategoryOrder', 'lxPillars', 'lxMetrics', 'lxLastUpdated', 'gxData', 'txData',
            'homeData', 'dataUploadLog', 'dataUploadSettings', 'productivityProfiles', 'reportData',
            'launchMode', 'storeEvents', 'directors', 'leaderRoster', 'peaGoals', 'safeOrderSettings',
            'positionLists', 'kitchenPages'],
  pea: ['peaRatings', 'peaNameAliases'],
  rosters: ['fohRoster', 'bohRoster', 'rosterPosted', 'truckShifts', 'adminShifts'],
  setups: ['posAssignments', 'posVacancyFlags', 'setupDayTypes', 'lastUpdated',
           'breakCountdowns', 'completedBreaks', 'zoneOwners', 'posNotes', 'callIns', 'roleBoards', 'trainPairs'],
  history: ['setupHistory', 'numbersHistory', 'wasteMonthlyHistory', 'zoneChecklistHistory', 'leaderTransitionHistory'],
  waste: ['entries', 'wasteDays', 'formDone', 'formDoneDate', 'wasteLogLastClosedOut', 'wasteRemoved'],
  ops: ['foodSafetyDays', 'foodSafetyWalkthroughs', 'fohOEDays', 'fohOEChecked', 'fohOECheckedDate',
        'fohLeaderTransitionChecked', 'fohLeaderTransitionDate', 'zoneChecklistState',
        'numbersData'],
  safe: ['safeCounts'],
  people: ['eoiSubmissions', 'trainerTrainees', 'trainerProgress', 'teamLeadTrainees',
           'teamLeadProgress', 'scoreboardItems', 'leaderNotes', 'leaderFocus', 'teamNotes'],
  prep: ['prepBuffers', 'prepSoldEntries', 'prepWasteEntries', 'prepStockoutEvents', 'prepHistorySeeded'],
  prepTimes: ['prepTimes', 'prepTimers'],
  prepLive: ['prepMade'],
  cem: ['cemEntries'],
  forecast: ['salesHistory', 'forecastSettings', 'forecastLog', 'daypartWeeks', 'laborByDaypart'],
  orders: ['uniformOrders', 'uniformCatalog'],
  // The LX board by quarter (lx-quarters.js; Tim, Oct 23 2026): a section of its own.
  lx: ['lxQuarters'],
  // Change orders placed, and when each arrives (safe-order.js; Tim, Oct 23 2026): private.
  safeOrders: ['safeOrders'],
  points: ['pointsRecords', 'pointsUploads', 'pointsSettings', 'pointsTeam', 'pointsMemos'],
  misc: []
};
const STATE_SECTION_OF = {};
Object.entries(STATE_SECTIONS).forEach(([name, keys]) => keys.forEach(k => { STATE_SECTION_OF[k] = name; }));

// What the server has for each section, as this page last heard: the data
// (stateBase, a separate copy — never the live objects), the same as a string
// (savedSections, for a quick "anything changed?"), and its version tag
// ('?' when unknown, e.g. the server couldn't be reached at load).
// The old trial trackers' saved keys (Trials moved to trials_api.py, Dec 3
// 2026): still loaded and saved as they are, so nothing on the server
// changes; the server carried their trials over to the new page once.
let trainerTrainees = [], trainerProgress = {}, teamLeadTrainees = [], teamLeadProgress = {};
let stateBase = {};
let savedSections = {};
let stateVersions = {};

// Timers (breaks, prep) run on the server's clock, not each tablet's: every
// state reply carries the server's time, and the page keeps how far its own
// clock is off (taken at the middle of the round trip).
let serverClockOffset = 0;
let serverClockKnown = false;   // the server has said what time it is
function serverNow(){ return Date.now() + serverClockOffset; }
function serverClockNote(now, sentAt, gotAt){
  if(typeof now === 'number' && isFinite(now)){ serverClockOffset = Math.round(now - (sentAt + gotAt) / 2); serverClockKnown = true; }
}
// Is this device's date good enough to clear old days by? Everything that
// clears them counts back from the device's own date, so a phone or iPad set
// weeks ahead took this week's rosters and Set Ups off for everyone (Dec 23
// 2026 audit). Over half a day off, or no word from the server yet: it leaves
// them, and the next device with the right date does the clearing.
const CLOCK_TRUST_MS = 12 * 60 * 60 * 1000;
function deviceDateTrusted(){ return serverClockKnown && Math.abs(serverClockOffset) < CLOCK_TRUST_MS; }

// timeoutMs: give up on an answer after this long (a save then retries on
// its own), so one stuck request can't hold every later save behind it.
async function statePost(path, body, headers, timeoutMs){
  const ctl = timeoutMs && typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try{
    const sentAt = Date.now();
    const response = await fetch(`${API_BASE}${path}`, {
      method: 'POST',
      headers: Object.assign({'Content-Type': 'application/json'}, headers || {}),
      body: JSON.stringify(body),
      signal: ctl ? ctl.signal : undefined
    });
    if(!response.ok) throw new Error(`HTTP ${response.status}`);
    const reply = await response.json();
    serverClockNote(reply && reply.now, sentAt, Date.now());
    return reply;
  }catch(err){
    console.error(`${path} failed:`, err);
    return null;
  }finally{
    if(timer) clearTimeout(timer);
  }
}

// ----- Outbox -----
// Changes not yet on the server, kept on the phone as the changes themselves
// (not a whole copy), so a reload can't lose them: the page sends them again
// once it has loaded. Before this, a phone that reloaded while it couldn't
// reach the server dropped what it hadn't sent (Set Ups shift simulator,
// Oct 25 2026). Changes are safe to send twice. After 2 hours only additions
// to lists (a waste entry, a safe count) are kept: a spot filled that long
// ago could undo what leaders have set since. After 12 hours, nothing.
const OUTBOX_KEY = 'cfaBudaOutbox';
const OUTBOX_MAX_AGE = 12 * 3600 * 1000;
const OUTBOX_SETS_AGE = 2 * 3600 * 1000;
// An outbox found at a load that couldn't reach the server: the page then
// starts from its own copy, which already holds those changes, so they're
// carried until the server's copy arrives and laid over it then.
let outboxCarry = null;
function outboxWrite(patches){
  if(outboxCarry){
    patches = Object.assign({}, patches);
    Object.entries(outboxCarry).forEach(([name, ops]) => { patches[name] = ops.concat(patches[name] || []); });
  }
  try{
    if(Object.keys(patches).length) localStorage.setItem(OUTBOX_KEY, JSON.stringify({at: Date.now(), patches}));
    else localStorage.removeItem(OUTBOX_KEY);
  }catch(e){ console.warn('Outbox not kept:', e); }
}
function outboxRead(){
  try{
    const box = JSON.parse(localStorage.getItem(OUTBOX_KEY) || 'null');
    const age = box && box.patches ? Date.now() - box.at : Infinity;
    if(age < OUTBOX_SETS_AGE) return box.patches;
    if(age < OUTBOX_MAX_AGE){
      const adds = {};
      Object.entries(box.patches).forEach(([name, ops]) => {
        const kept = (Array.isArray(ops) ? ops : []).filter(op => op.o === 'arr' && op.add).map(op => ({o: 'arr', p: op.p, add: op.add}));
        if(kept.length) adds[name] = kept;
      });
      return Object.keys(adds).length ? adds : null;
    }
  }catch(e){}
  return null;
}
// Every change this page has that the server hasn't taken, by section.
function outboxPending(){
  const sections = stateSections(stateSnapshot()), out = {};
  Object.keys(sections).forEach(name=>{
    if(!(name in stateBase) || stateSectionSaved(name, sections[name])) return;
    const ops = stateDiff(stateBase[name] || {}, JSON.parse(sections[name]));
    if(ops.length) out[name] = ops;
  });
  return out;
}
// At load: lay the outbox over what the server has, so it goes out again.
function outboxReplay(){
  const box = outboxRead();
  if(!box) return false;
  const current = stateSections(stateSnapshot()), parts = {};
  Object.entries(box).forEach(([name, ops])=>{
    if(!STATE_SECTIONS[name] || !Array.isArray(ops)) return;
    try{ parts[name] = stateApplyOps(JSON.parse(current[name]), ops); }catch(e){ console.warn(`Outbox for ${name} not replayed:`, e); }
  });
  if(!Object.keys(parts).length) return false;
  stateAdoptLocal(parts);
  return true;
}

// Everything the app saves, in one place (saves and the backup file).
function stateSnapshot(){
  return {
    laborByDaypart,   // hours clocked by daypart (kn-actuals.js)
    entries, products, wasteTarget, formDone,
    formDoneDate: formDone ? today : null, foodSafetyDays, wasteDays, breakCountdowns, completedBreaks, posAssignments,
    fohRoster, bohRoster, rosterPosted, lxPillars, lxMetrics, lxLastUpdated, gxData, txData, homeData,
    fohOEDays, fohOEChecked, fohOECheckedDate,
    fohLeaderTransitionChecked, fohLeaderTransitionDate, leaderTransitionHistory,
    eoiSubmissions, zoneChecklistState, zoneChecklistHistory, numbersData, lastUpdated,
    safeCounts, trainerTrainees, trainerProgress, teamLeadTrainees, teamLeadProgress, scoreboardItems, posVacancyFlags, wasteLogLastClosedOut, wasteRemoved, deletedProductIds, productFixesVersion, productCategoryOrder, wasteMonthlyHistory,
    prepBuffers, prepSoldEntries, prepWasteEntries, prepStockoutEvents, prepHistorySeeded, prepMade, cemEntries, foodSafetyWalkthroughs, setupHistory, peaRatings, peaNameAliases, numbersHistory, setupDayTypes, dataUploadLog, dataUploadSettings, productivityProfiles, reportData, launchMode, prepTimes, prepTimers,
    salesHistory, forecastSettings, forecastLog, daypartWeeks, zoneOwners, posNotes, callIns, roleBoards, trainPairs, storeEvents, truckShifts,
    uniformOrders, uniformCatalog, directors, adminShifts, leaderNotes, leaderRoster, peaGoals, leaderFocus, teamNotes, safeOrderSettings,
    positionLists, pointsRecords, kitchenPages, pointsUploads, pointsSettings, pointsTeam, pointsMemos, lxQuarters, safeOrders
  };
}

// {section: JSON string}, keys in a fixed order so an unchanged section
// always serializes the same way.
// A key the server has never had, still empty here ({} or []), isn't a
// change: a new saved setting starts that way on every phone, and a phone
// that may not save it (callIns, Set Ups' section, on a Team Member's) would
// otherwise hold it as unsent forever (Oct 25 2026, #248).
const stateEmpty = v => (Array.isArray(v) && !v.length) || (v && typeof v === 'object' && !Array.isArray(v) && !Object.keys(v).length);
function stateSections(snapshot){
  const out = {};
  Object.entries(STATE_SECTIONS).forEach(([name, keys])=>{
    const part = {};
    const base = stateBase[name];
    keys.forEach(k => {
      if(!(k in snapshot)) return;
      if(base && !stateHas(base, k) && stateEmpty(snapshot[k])) return;
      part[k] = snapshot[k] === undefined ? null : snapshot[k];
    });
    if(name === 'misc') Object.keys(snapshot).forEach(k => { if(!STATE_SECTION_OF[k]) part[k] = snapshot[k] === undefined ? null : snapshot[k]; });
    out[name] = JSON.stringify(part);
  });
  return out;
}

// One section's saved form, keys in the fixed order (for comparing).
function stateSectionString(name, part){
  if(name === 'misc' || !STATE_SECTIONS[name]) return JSON.stringify(part);
  const ordered = {};
  STATE_SECTIONS[name].forEach(k => { if(k in part) ordered[k] = part[k]; });
  return JSON.stringify(ordered);
}

async function saveOnce(){
  // With sign-in required, a change this sign-in can't make goes back first (sign-in.js).
  if(typeof siGateLocal === 'function') siGateLocal();
  const snapshot = stateSnapshot();
  // The phone's own copy (for when the server can't be reached). Browsers
  // cap this at ~5 MB; if it's full, saving to the server still goes ahead.
  // Never on a phone locked out (ACTIVE EMPLOYEES ONLY, state-and-utils.js).
  if(!(typeof hubLockedOut === 'function' && hubLockedOut())){ try{ localStorage.setItem('cfaBudaOps', JSON.stringify(snapshot)); }catch(e){ console.warn('Local copy not saved:', e); } }
  const sections = stateSections(snapshot);
  const patches = {}, sent = {};
  Object.keys(sections).forEach(name=>{
    if(sections[name] === savedSections[name]) return;
    const mine = JSON.parse(sections[name]);
    if(!(name in stateBase)){
      // Never heard what the server has (the load broke): start from here,
      // so this page can't replace the server's copy with its own.
      stateBase[name] = mine; savedSections[name] = sections[name]; stateVersions[name] = '?';
      return;
    }
    const ops = stateDiff(stateBase[name] || {}, mine);
    if(!ops.length){ stateBase[name] = mine; savedSections[name] = sections[name]; return; }
    patches[name] = {ver: stateVersions[name] || '?', ops};
    sent[name] = sections[name];
  });
  if(!Object.keys(patches).length){ setSyncStatus('Synced', 'ok'); outboxWrite({}); return true; }
  outboxWrite(Object.fromEntries(Object.entries(patches).map(([name, patch]) => [name, patch.ops])));
  // Which try this is, so Manage → Health can count the retries (app.py).
  const result = await statePost('/api/state/patch', {patches}, {'X-Save-Attempt': String(saveRetryN + 1)}, 20000);
  if(result){
    Object.keys(sent).forEach(name=>{
      if(result.sections && name in result.sections) return;   // someone else changed it too: merged below
      stateBase[name] = JSON.parse(sent[name]);
      savedSections[name] = sent[name];
      stateVersions[name] = result.versions[name];
    });
    stateAdoptServer(result.sections, result.versions, sent);
    stateNoteBuild(result.build);
    outboxWrite(outboxPending());
  }
  setSyncStatus(result ? 'Synced' : 'Saved on this device, sync failed', result ? 'ok' : 'error');
  // The server saved everything except manager-only fields (products, team,
  // targets, hub content) because there's no manager session. Harmless for
  // team members; if Manage is open, the manager's sign-in has expired and
  // their edits there didn't save, so say so and lock Manage again.
  if(result && result.managerFieldsIgnored && document.getElementById('manageContent').style.display === 'block'){
    document.getElementById('manageContent').style.display = 'none';
    document.getElementById('pinGate').style.display = 'block';
    showToast('Manager sign-in expired. Sign in again and redo your Manage changes.');
  }
  return !!result;
}

// Is this section's current form what the server has? The strings match, or
// they differ only in key order (the server's copy and the page's list the
// same spots in different orders): then the server's form is updated to
// this one, so the next check is a plain compare. Comparing strings alone
// read every sync as an unsent change, which kept a tablet left overnight
// from reloading for the new day (Oct 25 2026).
function stateSectionSaved(name, str){
  if(str === savedSections[name]) return true;
  if(!(name in stateBase)) return false;
  if(stateDiff(stateBase[name] || {}, JSON.parse(str)).length) return false;
  savedSections[name] = str;
  return true;
}

// Changes this page made that the server hasn't taken yet.
function stateHasUnsent(){
  const sections = stateSections(stateSnapshot());
  return Object.keys(sections).some(name => name in stateBase && !stateSectionSaved(name, sections[name]));
}

// The server's latest copy of some sections: keep this page's changes the
// server hasn't seen yet (made since `sent`, or since the last copy we had)
// on top of it, and put the result on screen.
function stateAdoptServer(serverSections, versions, sent){
  const names = Object.keys(serverSections || {}).filter(n => STATE_SECTIONS[n]);
  if(!names.length) return false;
  const current = stateSections(stateSnapshot());
  const parts = {};
  names.forEach(name=>{
    let latest;
    try{ latest = JSON.parse(serverSections[name]); }catch(e){ return; }
    // A section this page never had (a private one arriving after a manager
    // signs in): the server's copy as it is. What the page holds for it is
    // only defaults, never changes to keep.
    const since = sent && sent[name] ? JSON.parse(sent[name]) : stateBase[name];
    const pending = since ? stateDiff(since, JSON.parse(current[name])) : [];
    parts[name] = pending.length ? stateApplyOps(latest, pending) : latest;
    stateBase[name] = JSON.parse(serverSections[name]);
    savedSections[name] = stateSectionString(name, stateBase[name]);
    stateVersions[name] = versions[name];
  });
  stateAdoptLocal(parts);
  // The server's copy of every section the carried outbox touches is here now.
  if(outboxCarry && Object.keys(outboxCarry).every(n => names.includes(n))){
    const carry = outboxCarry, cur = stateSections(stateSnapshot()), again = {};
    outboxCarry = null;
    Object.entries(carry).forEach(([n, ops]) => { if(STATE_SECTIONS[n]) again[n] = stateApplyOps(JSON.parse(cur[n]), ops); });
    stateAdoptLocal(again);
    setTimeout(saveState, 0);
  }
  return true;
}

// Make these section values the page's own, keeping the objects already on
// screen where nothing changed (so anything holding one stays in step).
function stateAdoptLocal(parts){
  const data = stateSnapshot();
  Object.entries(parts).forEach(([name, part])=>{
    STATE_SECTIONS[name].forEach(k => { data[k] = stateReconcile(data[k], part[k]); });
  });
  applyStateData(data);
  calcStreak();
}

function stateReconcile(cur, next){
  if(stateIsObj(cur) && stateIsObj(next)){
    Object.keys(cur).forEach(k => { if(!stateHas(next, k)) delete cur[k]; });
    Object.keys(next).forEach(k => { cur[k] = stateReconcile(stateHas(cur, k) ? cur[k] : undefined, next[k]); });
    return cur;
  }
  if(Array.isArray(cur) && Array.isArray(next)){
    const pool = new Map();
    cur.forEach(item => { const k = stateCanon(item); if(!pool.has(k)) pool.set(k, []); pool.get(k).push(item); });
    const items = next.map(item => { const same = pool.get(stateCanon(item)); return same && same.length ? same.shift() : item; });
    cur.length = 0;
    items.forEach(item => cur.push(item));
    return cur;
  }
  return next;
}

// One save at a time, so an older save can never land after a newer one.
// Saves asked for meanwhile are folded into one more pass, and every caller's
// promise resolves once its change has gone out.
let saveInFlight = null;
let saveStartedAt = 0, saveFailing = false;   // the "Not saved yet" chip (saveSignalSync)
let saveAgain = false;
// A save that fails (no signal, or the server restarting for an update) is
// tried again on its own: 5 s, 15 s, then every 30 s while there's anything
// unsent. Left unsent, a change stays on this phone only and is laid back
// over every update it hears, so the phones drift apart until a reload.
const SAVE_RETRY_MS = [5000, 15000, 30000];
let saveRetryTimer = null, saveRetryN = 0;
function saveState(){
  // Before the first load: Home and Set Ups are on screen from an early copy
  // of the saved data (early-paint.js) and nothing can be tapped, so the only
  // save that could ask is the page's own upkeep (a break that just ended).
  // It's left for the real load, which finds it again: a save from here would
  // start from a half-filled page and empty the outbox.
  if(typeof hubWarming !== 'undefined' && hubWarming) return Promise.resolve();
  // The forecast refills Know the Numbers when what it reads has changed (forecast.js).
  if(typeof fcAutoCheck === 'function') fcAutoCheck();
  // A change made while a save is out goes in the outbox now, not when that save ends.
  if(saveInFlight){ saveAgain = true; outboxWrite(outboxPending()); return saveInFlight; }
  if(saveRetryTimer){ clearTimeout(saveRetryTimer); saveRetryTimer = null; }
  saveStartedAt = Date.now();
  saveInFlight = (async ()=>{
    let ok = true;
    try{
      do { saveAgain = false; ok = await saveOnce(); } while(saveAgain);
    } catch(e){
      ok = false;
      console.warn('Save failed:', e);
    } finally {
      saveInFlight = null;
    }
    if(typeof saveSignalSync === 'function') saveSignalSync(ok);
    if(ok){ saveRetryN = 0; return; }
    const wait = SAVE_RETRY_MS[Math.min(saveRetryN, SAVE_RETRY_MS.length - 1)];
    saveRetryN++;
    saveRetryTimer = setTimeout(() => { saveRetryTimer = null; if(stateHasUnsent()) saveState(); else { saveRetryN = 0; if(typeof saveSignalSync === 'function') saveSignalSync(true); } }, wait);
  })();
  return saveInFlight;
}

// "Not saved yet" (Tim, Dec 13 2026: people should always know whether a
// change reached the server). A chip in the header while a save has failed
// and is waiting to try again, or one has been out over eight seconds (a
// slow signal); it goes the moment the server takes the change. Nothing is
// worked out on a timer but that one comparison: the failed state comes
// from saveState itself. A tap sends again now and says what's going on.
// When the phone says it's back online, a waiting save goes out at once.
const SAVE_SLOW_MS = 8000;
function saveSignalSync(ok){
  if(ok === true) saveFailing = false;
  else if(ok === false) saveFailing = true;
  const el = document.getElementById('hdrUnsaved');
  if(!el) return;
  const slow = !!saveInFlight && Date.now() - saveStartedAt >= SAVE_SLOW_MS;
  const on = saveFailing || slow;
  if(el.hidden === !on) return;
  el.hidden = !on;
  const es = el.querySelector('.hu-es');
  if(es) es.textContent = on && typeof esSideIsBoh === 'function' && esSideIsBoh('setups') ? esText('Not saved yet') : '';
}
function saveSignalTap(){
  const en = 'Not saved yet. It sends by itself when the signal is back.';
  const es = typeof esSideIsBoh === 'function' && esSideIsBoh('setups') ? esText(en) : '';
  showToast(es ? `${en} / ${es}` : en);
  if(!saveInFlight) saveState();
}
setInterval(() => saveSignalSync(), 2000);
window.addEventListener('online', () => { if(saveFailing && !saveInFlight) saveState(); });
document.getElementById('hdrUnsaved').addEventListener('click', saveSignalTap);

// The full backup comes from the server, read fresh from the database:
// every section, including what other devices saved a moment ago and the
// manager-only ones this page may not have loaded. If the server can't be
// reached it says so and downloads nothing, rather than a partial file that
// looks complete. When it was last downloaded is remembered on this device.
const FULL_BACKUP_KEY = 'cfaBudaLastFullBackup';

function fullBackupStatusText(){
  let at = null;
  try{ at = Number(localStorage.getItem(FULL_BACKUP_KEY)) || null; }catch(e){}
  return at ? `Last full backup on this device: ${new Date(at).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'})}` : 'No full backup downloaded on this device yet.';
}

function renderFullBackupStatus(){
  const el = document.getElementById('fullBackupStatus');
  if(el) el.textContent = fullBackupStatusText();
}

async function exportBackup(){
  const btn = document.getElementById('btnExportBackup');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Preparing backup…';
  try{
    const res = await fetch(`${API_BASE}/api/state/export`, {method: 'POST'});
    if(res.status === 403){ showToast('Sign in to Manage again, then download the backup'); return; }
    if(!res.ok){ showToast('Couldn’t get the backup from the server. Nothing was downloaded; try again.'); return; }
    const blob = await res.blob();
    const name = ((res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/) || [])[1] || `budaopshub-full-backup-${today}.json`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    try{ localStorage.setItem(FULL_BACKUP_KEY, String(Date.now())); }catch(e){}
    renderFullBackupStatus();
    showToast(`Full backup downloaded (${Math.max(1, Math.round(blob.size / 1024)).toLocaleString('en-US')} KB)`);
  }catch(e){
    console.warn('Full backup failed:', e);
    showToast('Couldn’t reach the server. Nothing was downloaded; check the connection and try again.');
  }finally{
    btn.disabled = false;
    btn.textContent = label;
  }
}

document.getElementById('btnExportBackup').addEventListener('click', exportBackup);
renderFullBackupStatus();

// ===== AN OLD COPY OF THE PAGE (Tim, Dec 24 2026) =====
// An iPhone's Safari kept reopening Set Ups from a copy of the page six days
// old, without asking the server for it. The old page asked for its scripts
// by their old stamps, the server answered with today's, and they broke on
// boxes that page doesn't have. The page is sent `no-store` now, so no new
// copies are kept (app.py serve_html); this catches the ones already kept,
// and any a browser keeps anyway. The page carries its own tag
// (<meta name="hub-page">), the first load's answer carries the tag of the
// page as it is now, and a page that isn't it reloads once, before any saved
// data is put on it, so nothing old is ever saved.
//  - It asks for the page first: offline, or an old server answering while a
//    deploy overlaps, it stays as it is rather than reload for nothing.
//  - Once in 3 minutes, shared with stuck-check.js's own reload; after that
//    the page opens and says so, with a Reload.
// Here and not in stuck-check.js: that file hadn't changed since the old
// page, so the phone ran its kept copy of it and would never have seen this.
let hubOldAsked = null;          // the first load only: a page in use is offered the update banner instead
function hubOldCopy(reply){
  if(!hubOldAsked) hubOldAsked = hubOldCheck(reply).catch(() => false);
  return hubOldAsked;
}
async function hubOldCheck(reply){
  const now = reply && reply.page;
  const tagIn = html => (html.match(/<meta name="hub-page" content="([0-9a-f]+)">/) || [])[1] || '';
  const mark = document.querySelector('meta[name="hub-page"]');
  const mine = mark ? mark.content : '';      // a page from before Dec 24 2026 has none
  if(!now || now === mine) return false;
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 6000);
  let fresh = '';
  try{
    const res = await fetch(location.pathname + location.search, {cache: 'reload', signal: stop.signal});
    if(res.ok) fresh = tagIn(await res.text());
  }finally{ clearTimeout(timer); }
  if(!fresh || fresh === mine) return false;
  const KEY = 'cfaBudaAutoReload';
  let again = true;                           // no session store: never reload by itself, it couldn't tell it had
  try{
    again = Date.now() - (+sessionStorage.getItem(KEY) || 0) < 180000;
    if(!again) sessionStorage.setItem(KEY, String(Date.now()));
  }catch(e){ again = true; }
  if(window.stuckCheck) stuckCheck.report('old', {n: again ? 2 : 1});
  if(again){
    if(window.stuckCheck) stuckCheck.rescue('This is an old copy of the hub.', 'Esta es una copia vieja del hub.');
    return false;
  }
  setTimeout(() => location.reload(), 300);   // a moment for the note to go
  return true;
}
if(window.stateEarlyLoad) window.stateEarlyLoad.then(got => { if(got && got.reply) hubOldCopy(got.reply); });

async function loadState(){
  // Every script must have run first: the data goes into variables some of
  // them declare (a quick answer could otherwise arrive before they exist).
  // They're deferred, so that's DOMContentLoaded (state-and-utils.js).
  if(typeof hubScriptsRan !== 'undefined') await hubScriptsRan;
  // From here the page starts for real: the early drawing of Home and Set
  // Ups (early-paint.js) is over, and saves count again.
  hubStarted = true;
  hubWarming = false;
  stateStartSync();
  let data = null;
  // The page's first lines already asked (the head of the HTML), so the data
  // came down while the scripts loaded; a later load (a manager signing in)
  // asks again.
  const early = window.stateEarlyLoad;
  window.stateEarlyLoad = null;
  const got = early ? await early : null;
  let loaded;
  if(got && got.reply){
    loaded = got.reply;
    serverClockNote(loaded.now, got.sentAt, got.gotAt);
  } else loaded = await statePost('/api/state/load', {});
  if(await hubOldCopy(loaded)) return new Promise(() => {});   // reloading: nothing more on this page
  // Locked out (sign-in required, nobody signed in): the phone's own copy
  // from before goes too, so nothing operational stays on it.
  if(loaded && !loaded.error){
    hubLockedByServer = !!loaded.locked;
    if(hubLockedByServer){ try{ localStorage.removeItem('cfaBudaOps'); }catch(e){} }
  }
  if(loaded && loaded.sections && Object.keys(loaded.sections).length){
    data = {};
    Object.entries(loaded.sections).forEach(([name, str])=>{
      try{
        const part = JSON.parse(str);
        Object.assign(data, part);
        stateBase[name] = JSON.parse(str);
        // Remember it as this page serializes it, so an unchanged section
        // isn't re-sent on the first save.
        savedSections[name] = stateSectionString(name, part);
        stateVersions[name] = (loaded.versions || {})[name] || '?';
      }catch(e){ console.warn(`Could not read saved section ${name}:`, e); }
    });
    stateNoteBuild(loaded.build);
  }
  if(!data){
    const saved = localStorage.getItem('cfaBudaOps');
    if(saved) data = JSON.parse(saved);
  }
  if(data) applyStateData(data);
  if(Object.keys(stateVersions).length){
    // Sections the server holds back from this device (private ones, without
    // a manager session): start from the page's empty defaults, so what's
    // added here (a leader's safe count) is sent as an addition the server
    // merges in. The server never lets such a device change or remove them.
    const start = stateSections(stateSnapshot());
    Object.keys(STATE_SECTIONS).forEach(name=>{
      if(name in stateBase) return;
      stateBase[name] = JSON.parse(start[name]);
      savedSections[name] = start[name];
      stateVersions[name] = '?';
    });
  } else {
    // The server couldn't be reached: count what this page starts with as
    // the base, so only changes made here are sent once it's back (merged
    // into whatever the server has, never replacing it).
    outboxCarry = outboxRead();
    const start = stateSections(stateSnapshot());
    Object.keys(start).forEach(name=>{
      stateBase[name] = JSON.parse(start[name]);
      savedSections[name] = start[name];
      stateVersions[name] = '?';
    });
  }
  // Changes a reload cut off before they reached the server go out again.
  if(!outboxCarry && outboxReplay()) saveState();
  if(data && !deviceDateTrusted()) calcStreak();   // no clearing out on a wrong date
  else if(data){
    const migrated = migrateLegacyWeekdayKeys();
    // Log finished set ups and numbers before the two-week prune removes them.
    const archivedSetups = archiveSetupHistory();
    const archivedNumbers = archiveNumbersHistory();
    const prunedDayTypes = pruneSetupDayTypes();
    const prunedPairs = typeof pruneTrainPairs === 'function' && pruneTrainPairs();
    const prunedDates = pruneOldDateData();
    const prunedChecklists = pruneZoneChecklistData();
    const prunedFoodSafety = fsPruneOldWalkthroughs();
    if(migrated || archivedSetups || archivedNumbers || prunedDayTypes || prunedPairs || prunedDates || prunedChecklists || prunedFoodSafety){
      // The page's own upkeep: if this sign-in can't save it, it's put back without asking anyone to sign in.
      if(typeof siQuiet !== 'undefined') siQuiet = true;
      try{ await saveState(); }finally{ if(typeof siQuiet !== 'undefined') siQuiet = false; }
    }
    calcStreak();
  }
}

// Puts saved data into the page's variables (at load, and when other
// people's changes arrive). `data` holds every saved key.
function applyStateData(data){
  entries = data.entries || [];
  // Tracks products the user has explicitly deleted, so a default item never
  // silently reappears on the next load just because it's "missing" from
  // their saved list — missing now means "deleted", not "needs restoring".
  deletedProductIds = data.deletedProductIds || [];
  const defaultProducts = wasteDefaultProducts();
  const fixesDone = data.productFixesVersion || 0;
  if(data.products && fixesDone >= 4){
    const savedIds = new Set(data.products.map(p=>p.id));
    const missingDefaults = defaultProducts.filter(p=>!savedIds.has(p.id) && !deletedProductIds.includes(p.id));
    products = [...data.products, ...missingDefaults];
    if(fixesDone < 5){
      // Fix 5: costs from the Menu Details report. An item still at its old
      // catalog cost (or with none) takes the new one; a typed-in cost stays.
      products.forEach(p=>{
        const fix = WASTE_PRICE_FIX_5[p.id];
        if(fix && (!(Number(p.cost) > 0) || Math.abs(Number(p.cost) - fix[0]) < 0.005)) p.cost = fix[1];
      });
    }
    if(fixesDone < 6){
      // Fix 6: each item gets its side (FOH / BOH); items added in Manage
      // that the catalog doesn't know show on both.
      products.forEach(p=>{ if(!WASTE_SIDES.includes(p.side)) p.side = WASTE_CATALOG_IDS.has(p.id) ? wasteDefaultSide(p.id) : 'both'; });
    }
    if(fixesDone < 7){
      // Fix 7: the TIM-18 audit's names, category and unit (WASTE_ITEM_FIX_7).
      products.forEach(p=>{
        Object.entries(WASTE_ITEM_FIX_7[p.id] || {}).forEach(([field, [before, now]])=>{
          if(p[field] === before) p[field] = now;
        });
      });
    }
    if(fixesDone < 8){
      // Fix 8: single nuggets on FOH too, nugget boxes by the box (WASTE_ITEM_FIX_8).
      products.forEach(p=>{
        Object.entries(WASTE_ITEM_FIX_8[p.id] || {}).forEach(([field, [before, now]])=>{
          if(p[field] === before) p[field] = now;
        });
      });
    }
  } else if(data.products){
    // Fix 4: the Waste tracker's catalog replaces the old Log Waste list.
    // A price a manager had typed in for an old item carries to the item it
    // became (WASTE_LEGACY_MAP); every other price is the catalog's.
    products = defaultProducts;
    data.products.forEach(old=>{
      const id = WASTE_LEGACY_MAP[old.id];
      const p = id && products.find(x => x.id === id);
      if(p && Number(old.cost) > 0) p.cost = Number(old.cost);
    });
    deletedProductIds = [];
  } else {
    products = defaultProducts;
  }
  products.forEach(p=>{ p.ceil = Number(p.ceil) || 0; p.cost = Number(p.cost) || 0; if(p.active === undefined) p.active = true; });
  productFixesVersion = PRODUCT_FIXES_VERSION;
  productCategoryOrder = Object.assign({foh: [], boh: []}, data.productCategoryOrder || {});
  wasteTarget = data.wasteTarget || 100;
  safeCounts = data.safeCounts || [];
  foodSafetyDays = data.foodSafetyDays || [];
  foodSafetyWalkthroughs = data.foodSafetyWalkthroughs || {};
  wasteDays = data.wasteDays || [];
  breakCountdowns = data.breakCountdowns || {};
  completedBreaks = data.completedBreaks || {};
  posAssignments = data.posAssignments || {};
  lxPillars = data.lxPillars || defaultPillars;
  lxMetrics = data.lxMetrics || defaultMetrics;
  lxLastUpdated = data.lxLastUpdated || null;
  lxQuarters = (data.lxQuarters && typeof data.lxQuarters === 'object' && !Array.isArray(data.lxQuarters)) ? data.lxQuarters : {};
  gxData = data.gxData || JSON.parse(JSON.stringify(defaultGXData));
  // Backfill any sub-fields added to defaultGXData since this store's gxData
  // was last saved (e.g. a new CEM metric breakdown) — never overwrites a
  // value already there, just adds what's missing, so a newly-added field
  // actually shows up on an already-saved scoreboard instead of silently
  // not existing until the next full re-save.
  if(data.gxData){
    Object.keys(defaultGXData).forEach(section=>{
      const def = defaultGXData[section];
      if(!def || typeof def !== 'object' || Array.isArray(def)) return;
      if(!gxData[section]) gxData[section] = {};
      Object.keys(def).forEach(key=>{
        if(!(key in gxData[section])) gxData[section][key] = JSON.parse(JSON.stringify(def[key]));
      });
    });
  }
  txData = data.txData || JSON.parse(JSON.stringify(defaultTXData));
  homeData = data.homeData || JSON.parse(JSON.stringify(defaultHomeData));
  storeEvents = Array.isArray(data.storeEvents) ? data.storeEvents : null;   // null: October's calendar as typed in (events.js)
  truckShifts = (data.truckShifts && typeof data.truckShifts === 'object' && !Array.isArray(data.truckShifts)) ? data.truckShifts : {};
  if(typeof evRerender === 'function') evRerender();
  if(data.fohRoster) Object.assign(fohRoster, data.fohRoster);
  if(data.bohRoster) Object.assign(bohRoster, data.bohRoster);
  rosterPosted = (data.rosterPosted && typeof data.rosterPosted === 'object' && !Array.isArray(data.rosterPosted)) ? data.rosterPosted : {};
  formDone = data.formDoneDate === today ? !!data.formDone : false;
  fohOEDays = data.fohOEDays || [];
  fohOECheckedDate = data.fohOECheckedDate || null;
  fohOEChecked = (fohOECheckedDate === today) ? (data.fohOEChecked || {}) : {};
  fohLeaderTransitionDate = data.fohLeaderTransitionDate || null;
  fohLeaderTransitionChecked = (fohLeaderTransitionDate === today) ? (data.fohLeaderTransitionChecked || {}) : {};
  eoiSubmissions = data.eoiSubmissions || [];
  zoneChecklistState = data.zoneChecklistState || {};
  zoneChecklistHistory = data.zoneChecklistHistory || {};
  leaderTransitionHistory = (data.leaderTransitionHistory && typeof data.leaderTransitionHistory === 'object') ? data.leaderTransitionHistory : {};
  numbersData = data.numbersData || {};
  if(typeof knNormalizeAll === 'function') knNormalizeAll();   // the four dayparts (know-numbers.js)
  lastUpdated = data.lastUpdated || {};
  trainerTrainees = data.trainerTrainees || [];
  trainerProgress = data.trainerProgress || {};
  teamLeadTrainees = data.teamLeadTrainees || [];
  teamLeadProgress = data.teamLeadProgress || {};
  prepBuffers = Object.assign({}, PB_DEFAULT_BUFFERS, data.prepBuffers || {});
  prepSoldEntries = data.prepSoldEntries || [];
  prepWasteEntries = data.prepWasteEntries || [];
  prepStockoutEvents = data.prepStockoutEvents || [];
  prepHistorySeeded = data.prepHistorySeeded || false;
  prepMade = (data.prepMade && typeof data.prepMade === 'object' && !Array.isArray(data.prepMade)) ? data.prepMade : {};
  prepTimes = Array.isArray(data.prepTimes) ? data.prepTimes : [];
  prepTimers = Array.isArray(data.prepTimers) ? data.prepTimers : [];
  cemEntries = data.cemEntries || [];
  dataUploadLog = (data.dataUploadLog && typeof data.dataUploadLog === 'object' && !Array.isArray(data.dataUploadLog)) ? data.dataUploadLog : {};
  dataUploadSettings = (data.dataUploadSettings && typeof data.dataUploadSettings === 'object') ? data.dataUploadSettings : {};
  productivityProfiles = (data.productivityProfiles && typeof data.productivityProfiles === 'object' && !Array.isArray(data.productivityProfiles)) ? data.productivityProfiles : {};
  reportData = (data.reportData && typeof data.reportData === 'object' && !Array.isArray(data.reportData)) ? data.reportData : {};
  // Launch mode is on unless a manager turned it off. Only "off" is saved
  // (undefined isn't), so pages without a manager never send the setting.
  launchMode = data.launchMode === false ? false : undefined;
  if(typeof launchApply === 'function') launchApply();
  scoreboardItems = data.scoreboardItems || [];
  posVacancyFlags = data.posVacancyFlags || {};
  // Zone resets handed to extra people, and signed position notes (zone-reset.js).
  zoneOwners = (data.zoneOwners && typeof data.zoneOwners === 'object' && !Array.isArray(data.zoneOwners)) ? data.zoneOwners : {};
  posNotes = (data.posNotes && typeof data.posNotes === 'object' && !Array.isArray(data.posNotes)) ? data.posNotes : {};
  // A new hire's trainer, standing and by the day (new-hires.js).
  trainPairs = (data.trainPairs && typeof data.trainPairs === 'object' && !Array.isArray(data.trainPairs)) ? data.trainPairs : {};
  // Who a leader called in, by day (team-schedule.js, Not working).
  callIns = (data.callIns && typeof data.callIns === 'object' && !Array.isArray(data.callIns)) ? data.callIns : {};
  // Each Team Lead role's week and log (roles.js).
  roleBoards = (data.roleBoards && typeof data.roleBoards === 'object' && !Array.isArray(data.roleBoards)) ? data.roleBoards : {};
  setupHistory = normalizeSetupHistory(data.setupHistory);
  peaRatings = normalizePeaRatings(data.peaRatings);
  peaNameAliases = (data.peaNameAliases && typeof data.peaNameAliases === 'object') ? data.peaNameAliases : {};
  numbersHistory = (data.numbersHistory && typeof data.numbersHistory === 'object') ? data.numbersHistory : {};
  // The monthly waste close-out: its date and each closed month's summary.
  // (Saved all along but never read back, so a reload then a save wiped them.)
  wasteLogLastClosedOut = data.wasteLogLastClosedOut || null;
  wasteRemoved = Array.isArray(data.wasteRemoved) ? data.wasteRemoved : [];   // what was taken off (waste-log.js)
  wasteMonthlyHistory = (data.wasteMonthlyHistory && typeof data.wasteMonthlyHistory === 'object' && !Array.isArray(data.wasteMonthlyHistory)) ? data.wasteMonthlyHistory : {};
  setupDayTypes = (data.setupDayTypes && typeof data.setupDayTypes === 'object') ? data.setupDayTypes : {};
  if(typeof suMigrateDaypartNames === 'function') suMigrateDaypartNames();   // renamed dayparts, after everything it moves has loaded (zone-reset.js)
  // Daily sales and labor history and the Forecast page's settings
  // (manager sessions only — a page without one keeps them empty).
  salesHistory = (data.salesHistory && typeof data.salesHistory === 'object' && !Array.isArray(data.salesHistory)) ? data.salesHistory : {};
  forecastSettings = (data.forecastSettings && typeof data.forecastSettings === 'object' && !Array.isArray(data.forecastSettings)) ? data.forecastSettings : {};
  forecastLog = (data.forecastLog && typeof data.forecastLog === 'object' && !Array.isArray(data.forecastLog)) ? data.forecastLog : {};
  daypartWeeks = (data.daypartWeeks && typeof data.daypartWeeks === 'object' && !Array.isArray(data.daypartWeeks)) ? data.daypartWeeks : {};
  // Hours clocked by daypart, from the punch reports (kn-actuals.js).
  laborByDaypart = (data.laborByDaypart && typeof data.laborByDaypart === 'object' && !Array.isArray(data.laborByDaypart)) ? data.laborByDaypart : {};
  // Uniform orders and the order form's items (manager sessions only).
  uniformOrders = Array.isArray(data.uniformOrders) ? data.uniformOrders : [];
  pointsRecords = (data.pointsRecords && typeof data.pointsRecords === 'object' && !Array.isArray(data.pointsRecords)) ? data.pointsRecords : {};
  pointsUploads = Array.isArray(data.pointsUploads) ? data.pointsUploads : [];
  pointsSettings = (data.pointsSettings && typeof data.pointsSettings === 'object' && !Array.isArray(data.pointsSettings)) ? data.pointsSettings : {};
  pointsTeam = (data.pointsTeam && typeof data.pointsTeam === 'object' && !Array.isArray(data.pointsTeam)) ? data.pointsTeam : {};
  pointsMemos = (data.pointsMemos && typeof data.pointsMemos === 'object' && !Array.isArray(data.pointsMemos)) ? data.pointsMemos : {};
  uniformCatalog = Array.isArray(data.uniformCatalog) ? data.uniformCatalog : null;
  if(typeof uoRerender === 'function') uoRerender();
  // The director team, their Administrative shifts and the notes on each leader (directors.js).
  directors = Array.isArray(data.directors) ? data.directors : null;
  adminShifts = (data.adminShifts && typeof data.adminShifts === 'object' && !Array.isArray(data.adminShifts)) ? data.adminShifts : {};
  leaderNotes = (data.leaderNotes && typeof data.leaderNotes === 'object' && !Array.isArray(data.leaderNotes)) ? data.leaderNotes : {};
  // The leaders, their PEC roles, the PEA goals and each quarter's focus (leaders.js).
  leaderRoster = Array.isArray(data.leaderRoster) ? data.leaderRoster : null;
  peaGoals = (data.peaGoals && typeof data.peaGoals === 'object' && !Array.isArray(data.peaGoals)) ? data.peaGoals : null;
  // The change fund's pars and order sizes (safe-order.js).
  safeOrderSettings = (data.safeOrderSettings && typeof data.safeOrderSettings === 'object' && !Array.isArray(data.safeOrderSettings)) ? data.safeOrderSettings : {};
  // Set Ups' positions per daypart, as directors arranged them (positions-editor.js).
  positionLists = (data.positionLists && typeof data.positionLists === 'object' && !Array.isArray(data.positionLists)) ? data.positionLists : {};
  // Who sees the kitchen pages past the rosters' side (sign-in.js siKitchenPagesShown; Team and sign-in).
  kitchenPages = (data.kitchenPages && typeof data.kitchenPages === 'object' && !Array.isArray(data.kitchenPages)) ? data.kitchenPages : {};
  if(typeof posApplyLists === 'function') posApplyLists();
  safeOrders = Array.isArray(data.safeOrders) ? data.safeOrders : [];
  if(typeof renderSafeOrder === 'function') renderSafeOrder();
  leaderFocus = (data.leaderFocus && typeof data.leaderFocus === 'object' && !Array.isArray(data.leaderFocus)) ? data.leaderFocus : {};
  // The directors' notes on each team member (team-pea.js).
  teamNotes = (data.teamNotes && typeof data.teamNotes === 'object' && !Array.isArray(data.teamNotes)) ? data.teamNotes : {};
  if(typeof dirRerender === 'function') dirRerender();
  if(typeof fcAutoCheck === 'function') fcAutoCheck();
}

// ===== OTHER PEOPLE'S CHANGES =====
// Asks the server "anything new?" when the page comes back into view and
// every 30 seconds while it's on screen. The answer is tiny unless something
// changed, and then it's only the sections that did.
const STATE_SYNC_EVERY = 30000;
let stateSyncing = false;
let stateLastSync = 0;
let stateRerenderPending = false;
let stateBuild = null;

async function syncState(){
  if(stateSyncing || saveInFlight || !Object.keys(stateVersions).length) return;
  // Anything still unsent goes first (then the check goes ahead either way:
  // a change the server won't take, like a manager setting from a team
  // phone, must never stop this phone hearing everyone else's).
  if(stateHasUnsent()){ try{ await saveState(); }catch(e){} }
  if(stateSyncing || saveInFlight) return;
  stateSyncing = true;
  try{
    const reply = await statePost('/api/state/sync', {versions: stateVersions, deltas: true});
    // A save that started meanwhile brings the news itself.
    if(!reply || saveInFlight) return;
    stateTakeDeltas(reply);
    stateLastSync = Date.now();
    stateNoteBuild(reply.build);
    // Locked out since the page loaded (sign-in required switched on, or this
    // sign-in ended on the server), or let back in: start again from what
    // the server sends now (ACTIVE EMPLOYEES ONLY).
    if(typeof hubLockedByServer !== 'undefined' && !!reply.locked !== hubLockedByServer){ location.reload(); return; }
    if(stateAdoptServer(reply.sections, reply.versions, null)) stateRerender();
    else if(stateRerenderPending) stateRerender();
  } finally {
    stateSyncing = false;
  }
}

// A sync can answer with the changes to a section in place of the section
// (Dec 17 2026, app.py "SYNC BY CHANGES": Render's bandwidth). They go onto
// the server's copy this page last heard (stateBase), and the result joins
// reply.sections as if it had come whole, so everything after is as before.
// One that doesn't come to the server's checksum, or a section this page
// never heard, is asked for whole straight away.
function stateTakeDeltas(reply){
  const deltas = reply && reply.deltas;
  if(!deltas) return;
  reply.sections = reply.sections || {};
  let again = false;
  Object.entries(deltas).forEach(([name, d])=>{
    let next = null;
    try{
      const base = stateBase[name];
      if(base && d && Array.isArray(d.ops)){
        next = stateApplyOps(base, d.ops);
        if(stateSum(stateCanon(next)) !== d.sum) next = null;
      }
    }catch(e){ next = null; }
    if(next) reply.sections[name] = JSON.stringify(next);
    else { stateVersions[name] = '?'; again = true; }
  });
  if(again) setTimeout(() => syncState(), 1000);
}

// Hear a section whole on the next check, whatever its version. The server
// trims the waste log to two days for a device without a manager session;
// once the PIN is in, the dashboard needs the whole log, and a version that
// hasn't moved would otherwise leave the trimmed copy on the page all day
// ("This month" showing two days of waste, Oct 2026).
function stateForget(names){
  names.forEach(name => { if(name in stateVersions) stateVersions[name] = '?'; });
}

// Set Ups' Refresh: a leader checking their set up is the latest. Asks the
// server for just the set up and roster sections (a tiny reply when nothing
// changed, and served from the server's memory, so no database read), after
// any save of this page's own has gone out. Resolves to {ok, changed}.
const SETUP_REFRESH_SECTIONS = ['setups', 'rosters'];
async function refreshSetups(){
  if(saveInFlight){ try{ await saveInFlight; }catch(e){} }
  // A change of this page's that never got out (sent while the server was
  // restarting): send it now, so Refresh leaves every phone the same.
  if(stateHasUnsent()){ try{ await saveState(); }catch(e){} }
  if(!Object.keys(stateVersions).length) return {ok: false, changed: false};
  const reply = await statePost('/api/state/sync', {versions: stateVersions, only: SETUP_REFRESH_SECTIONS, deltas: true});
  if(!reply) return {ok: false, changed: false};
  stateTakeDeltas(reply);
  stateNoteBuild(reply.build);
  const changed = stateAdoptServer(reply.sections, reply.versions, null);
  return {ok: true, changed};
}

function stateStartSync(){
  if(stateStartSync.started) return;
  stateStartSync.started = true;
  const soon = () => { if(document.visibilityState === 'visible' && Date.now() - stateLastSync > 5000) syncState(); };
  setInterval(() => { if(document.visibilityState === 'visible') syncState(); }, STATE_SYNC_EVERY);
  document.addEventListener('visibilitychange', soon);
  window.addEventListener('focus', soon);
  window.addEventListener('online', soon);
  // Redraw held back while someone was typing or had a window open.
  document.addEventListener('focusout', () => setTimeout(() => { if(stateRerenderPending) stateRerender(); }, 300));
  document.addEventListener('click', () => setTimeout(() => { if(stateRerenderPending) stateRerender(); }, 300));
}

// A dialog that's actually showing. The person picker's sheet is in the
// page all the time (hidden until a spot is tapped), so an attribute alone
// doesn't count — it has to be on screen.
function stateDialogOpen(){
  return [...document.querySelectorAll('.overlay.active, [aria-modal="true"]')].some(el => el.offsetParent !== null || (el.classList.contains('overlay') && el.classList.contains('active')));
}

// Someone typing, or a pop-up open: redrawing now would wipe what they're
// doing, so it waits. A box that merely has focus with nothing typed (the
// initials box after a page load, a field a tablet was left on) doesn't
// hold the page — that's how Set Ups stayed empty until the next tap.
function stateUserBusy(){
  if(stateDialogOpen()) return true;
  const el = document.activeElement;
  if(el && el.matches && el.matches('textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"])')){
    if(el.isContentEditable) return true;
    return el.value !== el.defaultValue;
  }
  return false;
}

// ===== NEW DAY =====
// `today` is worked out once when the page loads, and screens all over the
// app file things under it (waste days, checklists, safe counts, breaks,
// history). A tablet left open past midnight would keep using yesterday. So
// once the date changes, the page reloads itself (fresh date, fresh data)
// as soon as that's safe: every change is on the server, nothing is saving,
// nobody is mid-typing and no pop-up is open. Until then it checks again
// every minute and whenever the page comes back into view.
function stateEverythingSaved(){
  if(saveInFlight || stateSyncing) return false;
  const current = stateSections(stateSnapshot());
  return Object.keys(current).every(name => stateSectionSaved(name, current[name]));
}

function stateMidEdit(){
  if(stateDialogOpen()) return true;
  // A box that's focused but untouched (a tablet left sitting on an empty
  // field overnight) doesn't count; one with something typed in it does.
  const el = document.activeElement;
  if(el && el.matches && el.matches('textarea, [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="file"])')){
    if(el.isContentEditable) return true;
    return el.value !== el.defaultValue;
  }
  return false;
}

function stateReloadIfNewDay(){
  if(toLocalISODate(new Date()) === today) return;
  if(navigator.onLine === false) return;   // a reload offline would show an error page
  if(stateMidEdit() || !stateEverythingSaved()) return;
  location.reload();
}

setInterval(stateReloadIfNewDay, 60000);
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') stateReloadIfNewDay(); });
window.addEventListener('focus', stateReloadIfNewDay);
window.addEventListener('online', stateReloadIfNewDay);

// A finger on the glass or a page still scrolling: a redraw now would hitch
// the scroll (Set Ups takes a tenth of a second to draw on an older iPad),
// so saved data that came in waits until the page is still (Dec 14 2026
// motion audit). A touch that never said it ended counts for ten seconds at
// most, so a redraw is never held for long.
let stateScrollAt = 0, stateTouchAt = 0, stateStillTimer = null;
function stateMoving(){
  const now = Date.now();
  return now - stateScrollAt < 400 || (stateTouchAt > 0 && now - stateTouchAt < 10000);
}
function stateWhenStill(){
  clearTimeout(stateStillTimer);
  stateStillTimer = setTimeout(() => {
    if(stateMoving()){ stateWhenStill(); return; }
    if(stateRerenderPending) stateRerender();
  }, 450);
}
if(typeof document !== 'undefined' && document.addEventListener){
  document.addEventListener('scroll', () => { stateScrollAt = Date.now(); if(stateRerenderPending) stateWhenStill(); }, {capture: true, passive: true});
  document.addEventListener('touchstart', () => { stateTouchAt = Date.now(); }, {capture: true, passive: true});
  const lift = () => { stateTouchAt = 0; if(stateRerenderPending) stateWhenStill(); };
  document.addEventListener('touchend', lift, {capture: true, passive: true});
  document.addEventListener('touchcancel', lift, {capture: true, passive: true});
}
function stateRerender(){
  if(stateUserBusy()){ stateRerenderPending = true; return; }
  if(stateMoving()){ stateRerenderPending = true; stateWhenStill(); return; }
  stateRerenderPending = false;
  const view = document.querySelector('.view.active');
  if(view && typeof activateView === 'function') activateView(view.id.replace(/View$/, ''));
  if(typeof renderWasteMeters === 'function') renderWasteMeters();   // the header meter is on every page
}

// A new version of the hub went live: offer a reload (never forced — it
// could interrupt someone mid-task).
function stateNoteBuild(build){
  if(!build) return;
  if(stateBuild === null){ stateBuild = build; return; }
  if(build === stateBuild || document.getElementById('updateBanner')) return;
  const bar = document.createElement('div');
  bar.id = 'updateBanner';
  bar.className = 'update-banner';
  bar.setAttribute('role', 'status');
  bar.innerHTML = '<span>A new version of the hub is ready.</span><button type="button">Reload</button>';
  bar.querySelector('button').addEventListener('click', () => location.reload());
  document.body.appendChild(bar);
}

// Opened from the home screen the hub runs full screen, with no address bar
// and no pull-to-refresh, so a reload button takes the clock's place (the
// phone shows the time). It reloads once every change is on the server.
function stateStandalone(){
  return navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
}
document.documentElement.classList.toggle('is-standalone', stateStandalone());

async function stateReloadNow(){
  if(!stateEverythingSaved()){
    try{ await saveState(); }catch(e){ /* saveState retries on its own */ }
  }
  if(!stateEverythingSaved()){
    showToast('Still saving. Try again in a moment.');
    return;
  }
  location.reload();
}
document.getElementById('hdrReload').addEventListener('click', stateReloadNow);

// Streaks count open days in a row. The store is closed Sundays, so
// Saturday → Monday still counts as "in a row". Today doesn't have to be
// earned yet, but a streak whose last day is before the last open day has
// lapsed and shows 0 rather than an old number.
function isoAddDays(iso, n){
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return toLocalISODate(d);
}
function prevOpenDay(iso){
  const p = isoAddDays(iso, -1);
  return new Date(p + 'T00:00:00').getDay() === 0 ? isoAddDays(p, -1) : p;
}
function openDayStreak(days){
  const set = new Set(days);
  let d = set.has(today) ? today : prevOpenDay(today);
  let c = 0;
  while(set.has(d)){ c++; d = prevOpenDay(d); }
  return c;
}

function calcStreak(){
  foodSafetyStreak = openDayStreak(foodSafetyDays);
  wasteStreak = openDayStreak(wasteDays);
  fohOEStreak = openDayStreak(fohOEDays);
}

// Fixed: this used to sum EVERY entry ever logged, not just today's — meaning
// "Today's Waste Target" was actually showing a lifetime running total, and
// the under-target streak could never increment again once lifetime waste
// passed the target. Now correctly scoped to today's date only.
function getTodayTotal(){
  return entries.filter(e => toLocalISODate(new Date(e.ts)) === today).reduce((sum,e)=>sum+e.cost,0);
}

function updateClock(){
  const el = document.getElementById('clock');
  if(!el || getComputedStyle(el).display === 'none') return;   // the header shows no clock (theme-cfa.css): nothing to tick
  const now = new Date();
  el.textContent = now.toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
setInterval(updateClock, 1000);
updateClock();

const pillarStyles = {
  pillar1: {color: '#6A4C93', tint: '#F1ECFA', icon: '🎯'},
  pillar2: {color: '#1B9AAA', tint: '#E6F6F8', icon: '🤝'},
  pillar3: {color: '#C41E3A', tint: '#FBE9EB', icon: '⚡'},
  pillar4: {color: '#FF6F61', tint: '#FFEEEC', icon: '💰'},
  pillar5: {color: '#F5A623', tint: '#FFF6E6', icon: '📈'},
  pillar6: {color: '#B5838D', tint: '#F9EEF0', icon: '❤️'}
};

// The page's own files kept on the device (Dec 18 2026; static/sw.js, app.py
// `service_worker`): Render bills every byte, and the phones were fetching
// about 120 scripts and styles every time the hub opened. Registered once the
// page has loaded, so it never slows the first draw. `?nosw` on the address
// takes it off this device (and empties what it kept).
function hubFilesKeep(){
  if(!('serviceWorker' in navigator) || !window.isSecureContext) return;
  if(/[?&]nosw\b/.test(location.search)){
    navigator.serviceWorker.getRegistrations().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
    if(window.caches) caches.keys().then(ks => ks.forEach(k => caches.delete(k))).catch(() => {});
    return;
  }
  navigator.serviceWorker.register('/sw.js', {scope: '/'}).catch(() => { /* the network still answers as before */ });
}
if(document.readyState === 'complete') setTimeout(hubFilesKeep, 3000);
else window.addEventListener('load', () => setTimeout(hubFilesKeep, 3000));
