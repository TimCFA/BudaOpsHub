// ===== WALKTHROUGHS (OE Walkthrough + Food Safety summary card) =====
// The Leader Transition List lived here until Nov 23 2026 (Tim: off the hub
// for now, it wasn't being used; back when leaders want it). Its items and
// what was saved are kept (zone-reset.js, storage.js).

let currentWalkthroughCat = '';
let currentOEWalkthroughDaypart = '';

// fohOEChecked is keyed [daypart][cat][itemIndex] — same daypart set as Zone
// Reset (getZoneDayparts()), so a leader picks a daypart the same way a TM
// picks one for zone resets.
function getOEWalkthroughCompletion(daypart, cat){
  const group = fohOEChecklistData.find(g => g.cat === cat);
  if(!group) return {checked:0, total:0};
  const state = (fohOEChecked[daypart] && fohOEChecked[daypart][cat]) || {};
  let checked = 0;
  group.items.forEach((item,i)=>{ if(state[i]) checked++; });
  return {checked, total: group.items.length};
}

function getOEWalkthroughOverall(){
  let checked = 0, total = 0;
  getZoneDayparts().forEach(daypart=>{
    fohOEChecklistData.forEach(group=>{
      const c = getOEWalkthroughCompletion(daypart, group.cat);
      checked += c.checked;
      total += c.total;
    });
  });
  return total > 0 ? Math.round((checked/total)*100) : 0;
}

function renderOEDaypartPicker(){
  const dayparts = getZoneDayparts();
  const picker = document.getElementById('oeDaypartPicker');
  picker.innerHTML = dayparts.map(dp=>`<div class="day-pill ${dp === currentOEWalkthroughDaypart ? 'active' : ''}" data-daypart="${dp.replace(/"/g, '&quot;')}">${dp}</div>`).join('');

  picker.querySelectorAll('.day-pill').forEach(pill=>{
    pill.addEventListener('click', ()=>{
      picker.querySelectorAll('.day-pill').forEach(p=>p.classList.remove('active'));
      pill.classList.add('active');
      currentOEWalkthroughDaypart = pill.dataset.daypart;
      renderOEWalkthroughCard();
    });
  });
}

function renderOEWalkthroughCard(){
  if(!currentOEWalkthroughDaypart){
    renderChecklistTiles('oeWalkthroughButtonRow', null, null, "Pick a daypart above to see that walkthrough's categories");
  } else {
    const tiles = fohOEChecklistData.map(group=>{
      const {checked, total} = getOEWalkthroughCompletion(currentOEWalkthroughDaypart, group.cat);
      return {key: group.cat, icon: OE_CATEGORY_ICONS[group.cat], name: group.cat, checked, total};
    });
    renderChecklistTiles('oeWalkthroughButtonRow', tiles, 'openWalkthroughCategory');
  }

  const overall = getOEWalkthroughOverall();
  const pctEl = document.getElementById('oeWalkthroughOverallPct');
  pctEl.textContent = overall + '%';
  pctEl.classList.toggle('high', overall >= 95);

  const oeBtn = document.getElementById('btnMarkFOHOEDone');
  const oeCompletedToday = fohOEDays.includes(today);
  if(oeCompletedToday){
    oeBtn.textContent = 'Completed today';
    oeBtn.disabled = true;
  } else {
    oeBtn.textContent = 'Mark complete';
    oeBtn.disabled = overall < 100;
  }
}

function renderWalkthroughsPage(){
  if(fohOECheckedDate !== today){ fohOEChecked = {}; fohOECheckedDate = today; }

  renderOEDaypartPicker();
  renderOEWalkthroughCard();
}

window.openWalkthroughCategory = function(cat){
  currentWalkthroughCat = cat;
  renderWalkthroughModal();
  document.getElementById('walkthroughTaskModal').classList.add('active');
};

function renderWalkthroughModal(){
  const daypart = currentOEWalkthroughDaypart;
  const cat = currentWalkthroughCat;
  const group = fohOEChecklistData.find(g => g.cat === cat);
  if(!group || !daypart) return;
  const {checked, total} = getOEWalkthroughCompletion(daypart, cat);
  document.getElementById('wtModalTitle').textContent = cat;
  document.getElementById('wtModalProgress').textContent = `${checked}/${total} complete • ${daypart}`;
  document.getElementById('wtModalList').innerHTML = group.items.map((item,i)=>{
    const entry = fohOEChecked[daypart] && fohOEChecked[daypart][cat] && fohOEChecked[daypart][cat][i];
    const isChecked = !!entry;
    const stamp = isChecked ? `<span style="font-size:10px;color:var(--text-tertiary);font-style:italic;white-space:nowrap;">${escapeHtml(entry.initials)} · ${formatShortTime(entry.ts)}</span>` : '';
    return `
      <label style="display:flex;align-items:center;gap:10px;padding:10px 4px;border-bottom:1px solid var(--border);cursor:pointer;">
        <input type="checkbox" ${isChecked ? 'checked' : ''} onchange="toggleWalkthroughItem(${jsArg(cat)}, ${i})" style="width:18px;height:18px;flex-shrink:0;">
        <span style="${isChecked ? 'text-decoration:line-through;color:var(--text-tertiary);' : ''}font-size:13px;flex:1;">${escapeHtml(item)}</span>
        ${stamp}
      </label>
    `;
  }).join('');
}

window.toggleWalkthroughItem = async function(cat, i){
  const daypart = currentOEWalkthroughDaypart;
  if(!daypart) return;
  if(!fohOEChecked[daypart]) fohOEChecked[daypart] = {};
  if(!fohOEChecked[daypart][cat]) fohOEChecked[daypart][cat] = {};
  const bucket = fohOEChecked[daypart][cat];
  if(bucket[i]){
    delete bucket[i];
  } else {
    const initials = getInitials();
    if(!initials){ showToast('Sign in first (top right)'); beginEditInitials(); renderWalkthroughModal(); return; }
    bucket[i] = {initials, ts: Date.now()};
  }
  fohOECheckedDate = today;
  await saveState();
  renderWalkthroughModal();
  renderOEWalkthroughCard();
};

document.getElementById('wtModalClose').addEventListener('click', ()=>{
  document.getElementById('walkthroughTaskModal').classList.remove('active');
});
document.getElementById('walkthroughTaskModal').addEventListener('click', (e)=>{
  if(e.target === document.getElementById('walkthroughTaskModal')) document.getElementById('walkthroughTaskModal').classList.remove('active');
});

document.getElementById('btnMarkFOHOEDone').addEventListener('click', async ()=>{
  if(!fohOEDays.includes(today)){
    fohOEDays.push(today);
    calcStreak();
  }
  await saveState();
  renderWalkthroughsPage();
  showToast('OE Walkthrough complete');
});

// ===== DAILY SAFE COUNT =====
const SAFE_COUNT_ENTRY_TYPES = ['Opening Count', 'Transition Count', 'Closing Count', 'Additional Count'];
const scTypeName = t => String(t || '').replace(/ Count$/, ' count');   // saved with a capital C
const SAFE_COUNT_TYPE_ICONS = {'Opening Count': '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v3"/><path d="M12 19v3"/><path d="M4.2 4.2l2.1 2.1"/><path d="M17.7 17.7l2.1 2.1"/><path d="M2 12h3"/><path d="M19 12h3"/><path d="M4.2 19.8l2.1-2.1"/><path d="M17.7 6.3l2.1-2.1"/></svg>', 'Transition Count': '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M3 21v-5h5"/></svg>', 'Closing Count': '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>', 'Additional Count': '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14"/><path d="M5 12h14"/></svg>'};
let currentSafeCountEntryType = '';

function renderSafeCountEntryPicker(){
  const picker = document.getElementById('safeCountEntryPicker');
  picker.classList.toggle('is-picked', !!currentSafeCountEntryType);
  picker.innerHTML = SAFE_COUNT_ENTRY_TYPES.map(type => `<button type="button" class="scf-type${type === currentSafeCountEntryType ? ' is-on' : ''}" data-type="${type}" aria-pressed="${type === currentSafeCountEntryType}"><span class="scf-ic" aria-hidden="true">${SAFE_COUNT_TYPE_ICONS[type] || ''}</span><span>${type.replace(' Count', '')}</span></button>`).join('');
  picker.querySelectorAll('.scf-type').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      currentSafeCountEntryType = btn.dataset.type;
      openSafeCountEntry();
      calcSafeCountTotal();
    });
  });
}

// Counted by starts as whoever is signed in by name (Tim, Dec 23 2026: "a
// suggested auto assign for whoever signed in"), free to change. A name
// somebody typed is never replaced; the suggestion follows a new sign-in. The
// shared manager PIN has no name, so there it stays blank.
let scCountedBySuggested = '';
function scSuggestCountedBy(){
  const box = document.getElementById('safeCountBy');
  if(!box || document.activeElement === box) return;
  if(box.value.trim() && box.value !== scCountedBySuggested) return;
  scCountedBySuggested = (typeof acUser !== 'undefined' && acUser && acUser.name) || '';
  box.value = scCountedBySuggested;
}

function openSafeCountEntry(){
  renderSafeCountEntryPicker();
  scSuggestCountedBy();
  const counting = !!currentSafeCountEntryType;
  document.getElementById('safeCountEntryTitle').textContent = counting ? 'Safe Count' : 'Which count?';
  document.getElementById('safeCountShift').value = currentSafeCountEntryType;
  document.getElementById('safeCountFormWrap').hidden = !counting;
  // On a phone the form has the screen to itself while someone counts (safe-count.css).
  document.getElementById('safecountView').classList.toggle('is-counting', counting);
}

// What's typed stays: the count can be picked up again.
document.getElementById('btnSafeCountChangeEntry').addEventListener('click', ()=>{
  currentSafeCountEntryType = '';
  openSafeCountEntry();
});

function scShowNote(on){
  document.getElementById('safeCountNoteWrap').hidden = !on;
  document.getElementById('btnSafeCountNote').hidden = on;
}
document.getElementById('btnSafeCountNote').addEventListener('click', ()=>{
  scShowNote(true);
  document.getElementById('safeCountNotes').focus();
});

function scShowDate(){
  document.getElementById('safeCountDate').textContent = new Date().toLocaleDateString('en-US', {weekday:'short', month:'short', day:'numeric'});
}

function renderSafeCount(){
  scShowDate();
  openSafeCountEntry();
  renderSafeCountLog();
  scLoadToday();
}

// Team devices aren't sent the safe count log (TIM-48), only today's counts
// on request, so a leader can check the opening count. A Team Lead gets the
// last week (Tim, Oct 20 2026: recent submissions, not the ordering).
// null = not asked yet.
let safeCountsToday = null;
let safeCountsDays = 1;      // how many days safeCountsToday covers

function scIsLead(){ return typeof acUser !== 'undefined' && !!acUser && acUser.role === 'lead'; }

// Team Members and Trainers don't see the Safe Count at all (Tim, Oct 20
// 2026), and neither does a device nobody signed in on (Tim, Oct 21 2026:
// leader features stay off the shared iPads until a leader signs in with
// their clock-in PIN).
function scHidden(){
  if(typeof launchManager !== 'undefined' && launchManager) return false;
  if(typeof acUser === 'undefined' || !acUser) return true;
  return ['member', 'trainer'].includes(acUser.role);
}
function scSignedOut(){
  return !(typeof launchManager !== 'undefined' && launchManager) && !(typeof acUser !== 'undefined' && acUser);
}
function scSyncVisibility(){
  if(typeof fmSync === 'function') fmSync();   // Forms: leader forms, Submissions
  if(typeof hcSyncTab === 'function') hcSyncTab();   // Our Team: directors and the Admin Team
  const hide = scHidden();
  scSuggestCountedBy();
  document.body.classList.toggle('sc-hidden', hide);
  document.body.classList.toggle('sc-signed-out', scSignedOut());
  document.body.classList.toggle('pea-off', !(typeof siTrainerOrUp === 'function' && siTrainerOrUp()));   // PEAs' tab: Trainers and up
  if(typeof launchSubnavRender === 'function' && document.getElementById('zoneresetView').classList.contains('active')){
    launchSubnavRender('zonereset');
    if(typeof renderZoneResetCard === 'function') renderZoneResetCard();   // leaders and the team see different pages (zone-page.js)
  }
  if(hide && document.getElementById('safecountView').classList.contains('active') && typeof launchShowTab === 'function') launchShowTab('home');
  // The change order on its way leaves a device with its Team Lead.
  if(typeof safeOrderLead !== 'undefined' && !scIsLead()){ safeOrderLead = null; renderSafeOrderStatus(); }
  if(typeof chfLoad === 'function') chfLoad(true);   // the emergency asks follow the sign-in (change-fund.js)
  // Know the Numbers and the Tools pills follow the sign-in too.
  const tools = ['prepboard', 'knownumbers'].find(v => document.getElementById(v + 'View').classList.contains('active'));
  if(tools === 'knownumbers' && hide && typeof launchShowTab === 'function') launchShowTab('prepboard');
  else if(tools && typeof launchSubnavRender === 'function'){ launchSubnavRender(tools); if(tools === 'knownumbers' && typeof renderKnPage === 'function') renderKnPage(); }
}

async function scLoadToday(){
  if(typeof launchManager !== 'undefined' && launchManager) return;
  try{
    const lead = scIsLead();
    const res = await fetch(lead ? `${API_BASE}/api/safe-counts/recent` : `${API_BASE}/api/safe-counts/today?date=${encodeURIComponent(today)}`);
    if(!res.ok) return;
    const data = await res.json();
    safeCountsToday = data.counts || [];
    safeCountsDays = lead ? (data.days || 7) : 1;
    // The change order on its way, for a Team Lead (safe-order.js).
    if(typeof safeOrderLead !== 'undefined'){ safeOrderLead = lead ? data.order || null : null; renderSafeOrderStatus(); }
    renderSafeCountLog();
  }catch(err){ /* offline: show what this device logged */ }
}

// Bills are entered as the dollar amount in each denomination (seventeen
// $20s → 340); the row shows the bill count that makes, or a flag when the
// amount isn't a multiple of the bill. Coin rolls are still counted in rolls.
// Smallest first on the form and in the log (Tim, Oct 21 2026).
const SC_ROLL_ORDER = ['Nickels', 'Dimes', 'Quarters'];

// The cashier tills are always set to $2,400 (Tim, Dec 15 2026), so the
// form shows it and nobody types it.
const SC_TILLS = 2400;

function scBillRow(inp){
  const amount = parseFloat(inp.value) || 0;
  const val = parseFloat(inp.dataset.value);
  const bills = amount / val;
  const whole = Math.abs(bills - Math.round(bills)) < 1e-9;
  return {amount, val, bills: whole ? Math.round(bills) : null, whole};
}

// $1,962.00: a comma, never a minus beside "short".
function scMoney(n){ return '$' + Math.abs(Number(n) || 0).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2}); }

function calcSafeCountTotal(){
  let total = 0;
  total += SC_TILLS;
  document.querySelectorAll('.denom-input').forEach(inp=>{
    const row = scBillRow(inp);
    total += row.amount;
    const subEl = inp.parentElement.querySelector('.denom-sub');
    subEl.classList.toggle('is-warn', row.amount > 0 && !row.whole);
    subEl.textContent = row.amount <= 0 ? '' : row.whole ? `${row.bills} bill${row.bills === 1 ? '' : 's'}` : `not in $${row.val}s`;
  });
  document.querySelectorAll('.coin-input').forEach(inp=>{
    const qty = parseInt(inp.value) || 0;
    const val = parseFloat(inp.dataset.value);
    const sub = qty * val;
    total += sub;
    const subEl = inp.parentElement.querySelector('.denom-sub');
    subEl.textContent = qty > 0 ? '$' + +sub.toFixed(2) : '';
  });
  const coin = parseFloat(document.getElementById('safeCountCoin').value) || 0;
  total += coin;
  document.getElementById('safeCountTotal').textContent = '$' + total.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  const variance = total - safeTarget;
  document.querySelector('.scf-total').classList.toggle('is-match', Math.abs(variance) < 0.01);
  const varEl = document.getElementById('safeCountVarianceDisplay');
  if(Math.abs(variance) < 0.01){
    varEl.textContent = `Matches $${safeTarget.toLocaleString('en-US')}`;
  } else if(variance > 0){
    varEl.textContent = `$${variance.toFixed(2)} over $${safeTarget.toLocaleString('en-US')}`;
  } else {
    varEl.textContent = `$${Math.abs(variance).toFixed(2)} short of $${safeTarget.toLocaleString('en-US')}`;
  }
  return total;
}

document.getElementById('safeCountForm').addEventListener('input', calcSafeCountTotal);

document.getElementById('safeCountForm').addEventListener('submit', async (e)=>{
  e.preventDefault();
  const total = calcSafeCountTotal();
  // bills: the dollar amount in each denomination; denoms: the bill counts
  // that makes (the older shape), where the amount is a whole number of bills.
  const denoms = {}, bills = {};
  document.querySelectorAll('.denom-input').forEach(inp=>{
    const row = scBillRow(inp);
    if(row.amount <= 0) return;
    bills[inp.dataset.value] = row.amount;
    if(row.whole) denoms[inp.dataset.value] = row.bills;
  });
  const coinRollLabels = {10:'Quarters', 5:'Dimes', 2:'Nickels'};
  const coinRolls = {};
  document.querySelectorAll('.coin-input').forEach(inp=>{
    const qty = parseInt(inp.value) || 0;
    if(qty > 0) coinRolls[coinRollLabels[inp.dataset.value]] = qty;
  });
  const entry = {
    id: 'safe' + Date.now(),
    timestamp: Date.now(),
    date: today,
    shift: document.getElementById('safeCountShift').value,
    countedBy: document.getElementById('safeCountBy').value,
    witness: document.getElementById('safeCountWitness').value,
    tills: SC_TILLS,
    denoms,
    bills,
    coinRolls,
    coin: parseFloat(document.getElementById('safeCountCoin').value) || 0,
    total,
    target: safeTarget,
    variance: total - safeTarget,
    notes: document.getElementById('safeCountNotes').value
  };
  safeCounts.push(entry);
  await saveState();
  renderSafeCountLog();
  scLoadToday();
  document.getElementById('safeCountForm').reset();
  scShowDate();
  scShowNote(false);
  calcSafeCountTotal();
  currentSafeCountEntryType = '';
  openSafeCountEntry();
  showToast('Safe Count submitted');
});

const SC_LOG_FIRST = 3;
let scLogAll = false;
function renderSafeCountLog(){
  const container = document.getElementById('safeCountLogContainer');
  if(!container) return;
  if(typeof renderSafeOrder === 'function') renderSafeOrder();
  if(typeof renderSafeOrderStatus === 'function') renderSafeOrderStatus();   // the change fund card at the top (safe-order.js)
  // Safe counts reach manager sessions only (TIM-48). Other devices see
  // today's counts (fetched) plus any logged here.
  const manager = typeof launchManager !== 'undefined' && launchManager;
  const week = !manager && safeCountsDays > 1;
  const note = manager ? '' : week
    ? ''
    : '<p class="scf-hint">Today\'s counts. The full history is for managers (sign in on Manage).</p>';
  let list = safeCounts;
  if(!manager){
    const seen = new Set();
    const since = week ? (() => { const d = new Date(today + 'T12:00:00'); d.setDate(d.getDate() - (safeCountsDays - 1)); return toLocalISODate(d); })() : today;
    list = [...(safeCountsToday || []), ...safeCounts.filter(e => e.date >= since && e.date <= today)].filter(e=>{
      const k = `${e.timestamp}|${e.countedBy}|${e.total}`;
      if(seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }
  if(list.length === 0){
    container.innerHTML = note + `<div style="text-align:center;color:var(--text-secondary);padding:20px;font-size:12px;">${manager ? 'No safe counts logged yet' : week ? 'No counts logged this week' : 'No counts logged yet today'}</div>`;
    return;
  }
  const sorted = [...list].sort((a,b)=> b.timestamp - a.timestamp);
  // The last three, the rest a tap away: a week is about thirty rows.
  const shown = scLogAll ? sorted : sorted.slice(0, SC_LOG_FIRST);
  const more = sorted.length > SC_LOG_FIRST ? `<button type="button" class="scf-link" id="btnSafeCountLogAll" aria-expanded="${scLogAll}">${scLogAll ? 'Show fewer' : week ? `All ${sorted.length} from the last ${safeCountsDays} days` : `All ${sorted.length} counts`}</button>` : '';
  container.innerHTML = note + shown.map(entry => {
    const variance = Number(entry.variance) || 0;
    const varClass = Math.abs(variance) < 0.01 ? 'balanced' : (variance > 0 ? 'over' : 'short');
    const varText = Math.abs(variance) < 0.01 ? 'Balanced' : `${scMoney(variance)} ${variance > 0 ? 'over' : 'short'}`;
    // One row a count, a tap for what it held (Tim, Dec 14 2026: "simplify the
    // team lead facing one"; the log was a long column of full cards).
    const day = entry.date ? new Date(entry.date + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}) : '';
    const time = entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'}) : '';
    return `
      <details class="safe-log-entry safe-log-row">
        <summary class="safe-log-top">
          <span class="safe-log-when"><span class="safe-log-shift">${escapeHtml(scTypeName(entry.shift))}</span><span class="safe-log-date">${escapeHtml([day, time].filter(Boolean).join(', '))}${entry.countedBy ? ' · ' + escapeHtml(entry.countedBy) : ''}</span></span>
          <span class="safe-log-sum"><span class="safe-log-total">$${(Number(entry.total) || 0).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})}</span><span class="safe-log-variance ${varClass}">${varText}</span></span>
        </summary>
        <div class="safe-log-meta">Counted by ${escapeHtml(entry.countedBy)}${entry.witness ? ' · Witnessed by ' + escapeHtml(entry.witness) : ''}</div>
        ${entry.tills ? `<div class="safe-log-meta"><b>Cashier tills:</b> ${scMoney(entry.tills)}</div>` : ''}
        ${entry.bills && Object.keys(entry.bills).length ? `<div class="safe-log-meta"><b>Bills:</b> ${Object.entries(entry.bills).sort((a, b) => a[0] - b[0]).map(([k,v])=>`$${(Number(v) || 0).toLocaleString('en-US')} in $${escapeHtml(k)}s`).join(', ')}</div>` : ''}
        ${entry.coinRolls && Object.keys(entry.coinRolls).length ? `<div class="safe-log-meta"><b>Coin rolls:</b> ${Object.entries(entry.coinRolls).sort((a, b) => SC_ROLL_ORDER.indexOf(a[0]) - SC_ROLL_ORDER.indexOf(b[0])).map(([k,v])=>`${escapeHtml(v)} ${escapeHtml(k)}`).join(', ')}</div>` : ''}
        ${entry.notes ? `<div class="safe-log-meta"><b>Notes:</b> ${escapeHtml(entry.notes)}</div>` : ''}
      </details>
    `;
  }).join('') + more;
  const all = document.getElementById('btnSafeCountLogAll');
  if(all) all.addEventListener('click', ()=>{ scLogAll = !scLogAll; renderSafeCountLog(); });
}

// POSITIONS & BREAKS
// A switch, not two buttons to aim for (Tim, Oct 26 2026): tapping the side
// already showing flips to the other one.
document.querySelectorAll('#posToggle .toggle-btn').forEach(btn=>{
  btn.addEventListener('click',()=>{
    const t = btn.classList.contains('active') ? document.querySelector(`#posToggle .toggle-btn:not([data-section="${btn.dataset.section}"])`) : btn;
    document.querySelectorAll('#posToggle .toggle-btn').forEach(x=>{x.classList.remove('active'); x.setAttribute('aria-pressed', 'false');});
    t.classList.add('active');
    t.setAttribute('aria-pressed', 'true');
    currentPosSection = t.dataset.section;
    esSyncSides();
    renderAllDayparts();
    updateSelectedDayInfo('daySelect', 'daySelectedInfo');
  });
});
