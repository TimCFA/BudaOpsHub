// ===== WASTE TRACKER (Track tab) =====
// Tim's tile tracker, on Ops Hub's shared data. One tile per item with
// today's count at the side being logged (FOH or BOH), your own on your phone
// and everyone's on a shared device (wasteMineOnly): tap adds 1, the −
// corner takes 1 away, press and hold types an exact count. Items and prices
// come from the catalog (waste-catalog.js) as saved in Manage.
//
// Entries stay the shape the rest of the hub reads (scoreboard, Operational
// Intelligence, the monthly close-out): {id, ts, day, prodId, name, qty,
// unit, unitCost, cost (qty × unitCost), who, section}. Quick taps on the
// same tile by the same person within WASTE_MERGE_MS become one entry.

const WASTE_MERGE_MS = 10 * 60 * 1000;
const WASTE_HOLD_MS = 550;
let wasteCat = 'All';
let wasteQuery = '';

const wasteMoney = n => '$' + (Number(n) || 0).toFixed(2);
function wasteEntryDay(e){ return e.day || toLocalISODate(new Date(e.ts)); }
function wasteItemId(e){ return WASTE_LEGACY_MAP[e.prodId] || e.prodId; }

// Whose counts the tiles show (Tim, Dec 23 2026: a new hire saw what others
// had logged, thought the taps were their own and took it all off; "yours only
// shows yours personally, but if it's a shared iPad ... then it shows
// everybody's"). Someone signed in by name on their own phone sees and takes
// off only what they logged; a shared store device, the manager PIN and a
// device nobody signed in on see everyone's. Team Leads and up can switch to
// everyone's to fix a count. The total, the header chip and every report stay
// the whole store's. Reads siIdentity, so View as shows the person's own.
let wasteEveryone = false;     // a leader's switch, this visit only
function wastePerson(){
  if(siIdentity.device || !siIdentity.name || !siIdentity.role || siIdentity.role === 'manager') return '';
  return siIdentity.name;
}
function wasteMineOnly(){ return !!wastePerson() && !(wasteEveryone && siLeadOrUp()); }
const wasteNameKey = n => String(n || '').replace(/\s+/g, ' ').trim().toLowerCase();
function wasteCounts(e){ return !wasteMineOnly() || wasteNameKey(e.who) === wasteNameKey(wastePerson()); }
let wasteSeenPerson = null;
function wasteSyncPerson(){
  const now = [wastePerson(), siLeadOrUp()].join('|');
  if(now === wasteSeenPerson) return;
  wasteSeenPerson = now; wasteEveryone = false;
  document.getElementById('wasteCountModal')?.classList.remove('active');   // a sheet open on someone else's count
  if(document.getElementById('wastelogView').classList.contains('active')){ renderGrid(); renderTape(); }
}

// Today's entries at this side that the tiles count, as {itemId: qty}.
function wasteTodayCounts(section){
  const out = {};
  entries.forEach(e => { if(e.section === section && wasteEntryDay(e) === today && wasteCounts(e)) out[wasteItemId(e)] = (out[wasteItemId(e)] || 0) + (Number(e.qty) || 0); });
  return out;
}
function wasteTodayTotal(section){
  return entries.reduce((t, e) => t + (e.section === section && wasteEntryDay(e) === today ? (Number(e.cost) || 0) : 0), 0);
}

function wasteAdd(item, qty, who){
  if(qty <= 0) return;
  const now = Date.now();
  // A tap on the same tile by the same person a moment ago: one entry.
  for(let i = entries.length - 1; i >= 0; i--){
    const e = entries[i];
    if(now - e.ts > WASTE_MERGE_MS) break;
    if(wasteItemId(e) === item.id && e.section === currentSection && e.who === who && e.unitCost === item.cost && wasteEntryDay(e) === today){
      e.qty = wasteRound(e.qty + qty); e.cost = Math.round(e.qty * e.unitCost * 100) / 100;
      return;
    }
  }
  entries.push({id: 'w' + now.toString(36) + Math.random().toString(36).slice(2, 6), ts: now, day: today, prodId: item.id, name: item.name,
    qty, unit: item.unit, unitCost: item.cost, cost: Math.round(qty * item.cost * 100) / 100, who, section: currentSection});
}
// What was taken off is kept through the next day, with who logged it and who
// took it off, so a Team Lead can put it back (it used to be gone for good).
// Fixing your own tap within ten minutes is a correction, not kept. The entry
// itself is described here (`from`, never `who`: the server signs `by` and
// `who` as whoever is saving).
function wasteNoteOff(e, qty, by){
  const now = Date.now(), from = e.who || '';
  if(wasteNameKey(from) === wasteNameKey(by) && now - e.ts <= WASTE_MERGE_MS) return;
  const since = isoAddDays(today, -1);
  wasteRemoved = wasteRemoved.filter(r => r && r.offDay >= since);
  const last = wasteRemoved.find(r => r.eid === e.id && r.by === by && now - r.ts <= WASTE_MERGE_MS);
  if(last){ last.qty = wasteRound(last.qty + qty); return; }
  wasteRemoved.push({id: 'o' + now.toString(36) + Math.random().toString(36).slice(2, 6), ts: now, offDay: today, by, from, qty,
    eid: e.id, ets: e.ts, day: wasteEntryDay(e), section: e.section, prodId: e.prodId, name: e.name, unit: e.unit, unitCost: e.unitCost});
}
function wastePutBack(id){
  const r = wasteRemoved.find(x => x.id === id);
  if(!r) return null;
  const cost = q => Math.round(q * (Number(r.unitCost) || 0) * 100) / 100;
  const e = entries.find(x => x.id === r.eid);
  if(e){ e.qty = wasteRound(e.qty + r.qty); e.cost = cost(e.qty); }
  else {
    const at = entries.findIndex(x => x.ts > r.ets);     // back where it was: the log runs in time order
    entries.splice(at < 0 ? entries.length : at, 0, {id: r.eid, ts: r.ets, day: r.day, prodId: r.prodId, name: r.name,
      qty: r.qty, unit: r.unit, unitCost: r.unitCost, cost: cost(r.qty), who: r.from, section: r.section});
  }
  wasteRemoved = wasteRemoved.filter(x => x !== r);
  return r;
}
function wasteRemove(item, qty, who){
  for(let i = entries.length - 1; i >= 0 && qty > 0; i--){
    const e = entries[i];
    if(wasteItemId(e) !== item.id || e.section !== currentSection || wasteEntryDay(e) !== today || !wasteCounts(e)) continue;
    const take = Math.min(e.qty, qty);
    wasteNoteOff(e, take, who);
    e.qty = wasteRound(e.qty - take); qty = wasteRound(qty - take);
    if(e.qty <= 0) entries.splice(i, 1);
    else e.cost = Math.round(e.qty * (Number(e.unitCost) || 0) * 100) / 100;
  }
}

function wasteRequireInitials(){
  const who = getInitials();
  if(!who){ showToast(currentSection === 'boh' ? `Sign in first (top right) · ${esText('Sign in first (top right)')}` : 'Sign in first (top right)'); beginEditInitials(); }
  return who;
}

// Today counts toward the under-limit streak only while today's total stays
// under the limit, so it's re-checked on every entry and when the limit
// changes (a later entry can push the day over). With no entries today
// (nothing logged yet, or just closed out) it's left as it is.
function syncTodayWasteDay(){
  if(!entries.some(e => wasteEntryDay(e) === today)) return;
  const has = wasteDays.includes(today);
  const under = getTodayTotal() < wasteTarget;
  if(under === has) return;
  wasteDays = under ? [...wasteDays, today] : wasteDays.filter(d => d !== today);
  calcStreak();
}

async function wasteAfterChange(item){
  syncTodayWasteDay();
  wasteRefreshTile(item.id);
  renderTape();
  wasteRenderOff();
  renderWasteMeters();
  renderScoreboardView();
  if(typeof syWasteLine === 'function') syWasteLine();     // systems.js: the deadline line counts it at once
  await saveState();
}

// ---------- today's waste meters ----------
// The team's scoreboard: today's waste, FOH and BOH together, against the
// daily limit — on the Waste tab (big) and in the header (tiny, every page).
// Same zones as the Scoreboard thermometer; the scale runs to 125% of the
// limit, so the limit line sits at 80% of the tube.
function renderWasteMeters(){
  const limit = Number(wasteTarget) || 0;
  const foh = wasteTodayTotal('foh'), boh = wasteTodayTotal('boh'), total = foh + boh;
  const state = wasteThermoState(total, limit);
  const level = Math.min(1, state.ratio / WT_SCALE_MAX);
  const money = n => '$' + n.toFixed(2);
  const short = n => n >= 100 ? '$' + Math.round(n) : money(n);
  const fill = (tube, cls) => {
    if(!tube) return;
    tube.className = `hw-tube ${cls || ''} is-${state.key}`;
    tube.style.setProperty('--lv', level);
  };

  const hdr = document.getElementById('hdrWaste');
  if(hdr){
    hdr.className = 'hdr-waste is-' + state.key;
    document.getElementById('hdrWasteAmt').textContent = short(total);
    document.getElementById('hdrWasteOf').textContent = ` of ${short(limit)}`;
    hdr.title = `${money(total)} wasted today of the ${money(limit)} daily limit. Tap for Waste.`;
    fill(hdr.querySelector('.hw-tube'), '');
  }

  const card = document.getElementById('wasteTodayCard');
  if(!card) return;
  document.getElementById('wasteTodayAmt').textContent = money(total);
  document.getElementById('wasteTodaySub').innerHTML = `wasted today of the <b>${money(limit)}</b> limit <i>· desperdicio de hoy</i>`;
  const pill = document.getElementById('wasteTrackPill');
  pill.innerHTML = escapeHtml(state.pill) + esHtml(state.pill);
  pill.className = 'waste-status-pill is-' + state.key;
  fill(card.querySelector('.hw-tube'), 'is-big');
  document.getElementById('wasteTrackTicks').innerHTML = WT_TICKS.map(f =>
    `<span class="${f === 1 ? 'is-limit' : ''}" style="left:${f / WT_SCALE_MAX * 100}%">${f === 1 ? 'Limit ' : ''}$${Math.round(limit * f)}</span>`).join('');
  document.getElementById('wasteTrackLeft').innerHTML = total > limit
    ? `<b>${money(total - limit)}</b> over the limit${esLine('over the limit', money(total - limit))}`
    : total === limit ? `<b>Right at</b> the limit${esLine('Right at the limit')}`
    : `<b>${money(limit - total)}</b> of room left · lower is better${esLine('of room left', money(limit - total))}`;
  document.getElementById('wasteTrackSides').innerHTML = [['foh', 'FOH', foh], ['boh', 'BOH', boh]]
    .map(([k, l, v]) => `<span class="${k === currentSection ? 'is-on' : ''}">${l} ${money(v)}</span>`).join('');
}

document.getElementById('hdrWaste').addEventListener('click', ()=>{
  if(typeof launchShowTab === 'function') launchShowTab('wastelog');
  window.scrollTo({top: 0, behavior: 'smooth'});
});

// ---------- tiles ----------

function wasteTileHtml(p, n){
  const c = wasteItemColor(p), ink = wasteTextOn(c);
  const over = p.ceil > 0 && n >= p.ceil, weight = wasteByWeight(p);
  n = wasteRound(n);
  return `<div class="wt-tile ${n ? '' : 'is-zero'} ${over ? 'is-over' : ''} ${ink !== '#ffffff' ? 'is-light' : ''} ${p.unit && p.unit !== 'pc' ? 'has-unit' : ''}" data-wt-id="${escapeHtml(p.id)}" style="--c:${c};--t:${ink}" role="button" tabindex="0" aria-label="${escapeHtml(p.name)}: ${n} today">
    <span class="wt-flag">At ceiling${esHtml('At ceiling')}</span>
    ${weight ? '' : `<button type="button" class="wt-minus" data-wt-minus="${escapeHtml(p.id)}" aria-label="Remove one ${escapeHtml(p.name)}">−</button>`}
    <div class="wt-n">${n}</div><div class="wt-u">${escapeHtml(p.unit)}</div>
    <div class="wt-nm">${escapeHtml(p.name)}</div>
    ${p.es ? `<div class="wt-es">${escapeHtml(p.es)}</div>` : ''}
    <div class="wt-p">${wasteMoney(n * (Number(p.cost) || 0))}</div>
  </div>`;
}

function wasteVisibleItems(){
  const q = wasteQuery.trim().toLowerCase();
  return products.filter(p => p.active !== false && wasteItemShows(p, currentSection) && (wasteCat === 'All' || p.cat === wasteCat)
    && (!q || p.name.toLowerCase().includes(q) || (p.es || '').toLowerCase().includes(q) || p.cat.toLowerCase().includes(q)))
    .sort((a, b) => ((a.ord || 1000) - (b.ord || 1000)) || a.name.localeCompare(b.name, undefined, {numeric: true, sensitivity: 'base'}));
}

// Says whose counts these are, over the tiles; a leader's has the switch.
function wasteRenderScope(){
  const box = document.getElementById('wasteScope');
  if(!box) return;
  const mine = wasteMineOnly(), both = t => escapeHtml(t) + esLine(t);
  box.hidden = false;
  box.innerHTML = `<div class="wt-scope-tx"><b>${both(mine ? 'Your waste today' : 'Everyone’s waste today')}</b><small>${both(mine
      ? 'Only what you logged. The total above is the whole store’s.' : 'The whole store’s counts, added up.')}</small></div>`
    + (wastePerson() && siLeadOrUp() ? `<div class="wt-scope-pick" role="group" aria-label="Whose waste">${[['', 'Yours'], ['all', 'Everyone’s']].map(([v, t]) =>
      `<button type="button" class="${!!v === !mine ? 'is-on' : ''}" aria-pressed="${!!v === !mine}" data-wt-whose="${v}">${both(t)}</button>`).join('')}</div>` : '');
}

// Team Leads and up: what was taken off this side today and yesterday.
function wasteRenderOff(){
  const box = document.getElementById('wasteOff');
  if(!box) return;
  const since = isoAddDays(today, -1);
  const list = siLeadOrUp() ? wasteRemoved.filter(r => r && r.section === currentSection && r.offDay >= since && r.day >= since).sort((a, b) => b.ts - a.ts) : [];
  box.hidden = !list.length;
  box.innerHTML = !list.length ? '' : `<h3>Taken off${esLine('Taken off')}</h3><ul>${list.map(r => {
    const when = (r.offDay === today ? '' : 'yesterday ') + formatShortTime(r.ts);
    return `<li><span class="wt-off-tx"><b>${escapeHtml(r.name)} · ${escapeHtml(wasteRound(r.qty))} ${escapeHtml(r.unit || '')}</b>
      <small>Logged by ${escapeHtml(r.from || 'someone')}${r.day === r.offDay ? '' : ' the day before'}${esLine('Logged by', r.from || '—')}</small>
      <small>Taken off by ${escapeHtml(r.by || 'someone')}, ${escapeHtml(when)}${esLine('Taken off by', r.by || '—', formatShortTime(r.ts))}</small></span>
      <button type="button" class="wt-off-back" data-wt-back="${escapeHtml(r.id)}">Put back${esLine('Put back')}</button></li>`;
  }).join('')}</ul>`;
}

// The whole Track tab (also called when the saved items change).
function renderGrid(){
  const grid = document.getElementById('grid');
  if(!grid) return;
  // Chips only for categories this side actually has: no empty pills.
  const cats = wasteCategories(products.filter(p => p.active !== false && wasteItemShows(p, currentSection)));
  if(wasteCat !== 'All' && !cats.includes(wasteCat)) wasteCat = 'All';
  const chips = document.getElementById('wasteChips');
  if(chips) chips.innerHTML = ['All', ...cats].map(c => `<button type="button" class="wt-chip ${wasteCat === c ? 'is-on' : ''}" data-wt-cat="${escapeHtml(c)}">${escapeHtml(c)}${esHtml(c)}</button>`).join('');
  const search = document.getElementById('wasteSearch');
  if(search && search.value !== wasteQuery) search.value = wasteQuery;
  renderWasteMeters();
  wasteRenderScope();
  wasteRenderOff();

  const counts = wasteTodayCounts(currentSection);
  const items = wasteVisibleItems();
  if(!items.length){ grid.innerHTML = `<div class="empty-state"><b>No items match</b>${esLine('No items match')}</div>`; return; }
  if(wasteCat === 'All'){
    grid.innerHTML = cats.map(c => {
      const list = items.filter(p => p.cat === c);
      return list.length ? `<div class="wt-cat-h">${escapeHtml(c)}${esHtml(c)}</div><div class="wt-grid">${list.map(p => wasteTileHtml(p, counts[p.id] || 0)).join('')}</div>` : '';
    }).join('');
  } else {
    grid.innerHTML = `<div class="wt-grid">${items.map(p => wasteTileHtml(p, counts[p.id] || 0)).join('')}</div>`;
  }
}

function wasteRefreshTile(id){
  const p = products.find(x => x.id === id);
  const el = document.querySelector(`.wt-tile[data-wt-id="${CSS.escape(id)}"]`);
  const n = wasteTodayCounts(currentSection)[id] || 0;
  if(p && el){
    el.querySelector('.wt-n').textContent = n;
    el.querySelector('.wt-p').textContent = wasteMoney(n * (Number(p.cost) || 0));
    el.classList.toggle('is-zero', !n);
    el.classList.toggle('is-over', p.ceil > 0 && n >= p.ceil);
    el.setAttribute('aria-label', `${p.name}: ${n} today`);
  }
  renderWasteMeters();
}

// ---------- exact count (press and hold) ----------

// What the count sheet holds: a weight to the hundredth, a count whole.
function wasteCountRead(v, item){
  const n = wasteByWeight(item) ? wasteRound(parseFloat(v)) : parseInt(v, 10);
  return Math.max(0, n || 0);
}

function wasteCountModal(id){
  const p = products.find(x => x.id === id);
  if(!p) return;
  let modal = document.getElementById('wasteCountModal');
  if(!modal){
    document.body.insertAdjacentHTML('beforeend', `
      <div class="overlay" id="wasteCountModal">
        <div class="sheet">
          <h2 id="wasteCountTitle"></h2>
          <div class="sub" id="wasteCountSub"></div>
          <div class="stepper">
            <button type="button" data-wt-step="-1" aria-label="One less">−</button>
            <input type="number" id="wasteCountN" min="0" step="1" inputmode="numeric">
            <button type="button" data-wt-step="1" aria-label="One more">+</button>
          </div>
          <div class="wt-quick"><button type="button" data-wt-step="5">+5</button><button type="button" data-wt-step="10">+10</button><button type="button" data-wt-step="20">+20</button></div>
          <div class="cost-preview" id="wasteCountCost"></div>
          <button type="button" id="wasteCountSave" class="btn btn-primary">Save count${esLine('Save count')}</button>
          <button type="button" id="wasteCountCancel" class="btn btn-ghost">Cancel${esLine('Cancel')}</button>
        </div>
      </div>`);
    modal = document.getElementById('wasteCountModal');
    const input = document.getElementById('wasteCountN');
    const preview = () => {
      const item = products.find(x => x.id === modal.dataset.id) || {};
      const n = wasteCountRead(input.value, item);
      document.getElementById('wasteCountCost').innerHTML = `Today${esHtml('Today')}: <b>${wasteMoney(n * (Number(item.cost) || 0))}</b>`;
    };
    modal.addEventListener('click', e => {
      if(e.target === modal || e.target.id === 'wasteCountCancel'){ modal.classList.remove('active'); return; }
      const step = e.target.closest('[data-wt-step]');
      if(step){ const item = products.find(x => x.id === modal.dataset.id); input.value = Math.max(0, wasteRound(wasteCountRead(input.value, item) + parseFloat(step.dataset.wtStep))); preview(); }
    });
    input.addEventListener('input', preview);
    input.addEventListener('keydown', e => { if(e.key === 'Enter') document.getElementById('wasteCountSave').click(); });
    document.getElementById('wasteCountSave').addEventListener('click', async ()=>{
      const item = products.find(x => x.id === modal.dataset.id);
      if(!item) return;
      const who = wasteRequireInitials();
      if(!who) return;
      const want = wasteCountRead(input.value, item);
      const cur = wasteTodayCounts(currentSection)[item.id] || 0;
      if(want > cur) wasteAdd(item, want - cur, who);
      else if(want < cur) wasteRemove(item, cur - want, who);
      modal.classList.remove('active');
      await wasteAfterChange(item);
    });
  }
  modal.dataset.id = id;
  const mine = wasteMineOnly();
  document.getElementById('wasteCountTitle').innerHTML = escapeHtml(p.name) + (p.es ? esSpan(p.es, true) : '');
  document.getElementById('wasteCountSub').innerHTML = `${escapeHtml(`${mine ? 'Your count today' : "Today's count"} at ${currentSection.toUpperCase()} · ${wasteMoney(p.cost)} per ${p.unit}`)}${esLine(mine ? 'Your count today' : "Today's count")}`;
  const input = document.getElementById('wasteCountN');
  // A weight (lb, oz) takes hundredths and steps by the quarter; a count stays whole.
  const weight = wasteByWeight(p);
  input.step = weight ? '0.01' : '1';
  input.inputMode = weight ? 'decimal' : 'numeric';
  const steps = modal.querySelectorAll('.stepper [data-wt-step]');
  steps[0].dataset.wtStep = weight ? '-0.25' : '-1';
  steps[1].dataset.wtStep = weight ? '0.25' : '1';
  modal.querySelector('.wt-quick').innerHTML = (weight ? ['0.5', '1', '5'] : ['5', '10', '20'])
    .map(v => `<button type="button" data-wt-step="${v}">+${v}</button>`).join('');
  input.value = wasteRound(wasteTodayCounts(currentSection)[id] || 0);
  input.dispatchEvent(new Event('input'));
  modal.classList.add('active');
  setTimeout(() => { input.focus(); input.select(); }, 40);
}

// ---------- events ----------

(function(){
  const view = document.getElementById('wastelogView');
  if(!view) return;
  let holdTimer = null, held = false;

  view.addEventListener('click', async e => {
    const chip = e.target.closest('[data-wt-cat]');
    if(chip){ wasteCat = chip.dataset.wtCat; renderGrid(); return; }
    const whose = e.target.closest('[data-wt-whose]');
    if(whose){ wasteEveryone = !!whose.dataset.wtWhose; renderGrid(); renderTape(); return; }
    const back = e.target.closest('[data-wt-back]');
    if(back){
      if(!wasteRequireInitials()) return;
      const r = wastePutBack(back.dataset.wtBack);
      if(!r) return;
      renderGrid();
      showToast('Put back on the count' + (currentSection === 'boh' ? ` · ${esText('Put back on the count')}` : ''));
      await wasteAfterChange({id: WASTE_LEGACY_MAP[r.prodId] || r.prodId});
      return;
    }
    const minus = e.target.closest('[data-wt-minus]');
    if(minus){
      const item = products.find(x => x.id === minus.dataset.wtMinus);
      if(!item) return;
      const who = wasteRequireInitials();
      if(!who) return;
      wasteRemove(item, 1, who);
      await wasteAfterChange(item);
      return;
    }
    const tile = e.target.closest('[data-wt-id]');
    if(!tile) return;
    if(held){ held = false; return; }   // the press-and-hold already opened the count
    const item = products.find(x => x.id === tile.dataset.wtId);
    if(!item) return;
    const who = wasteRequireInitials();
    if(!who) return;
    if(wasteByWeight(item)){ wasteCountModal(item.id); return; }   // a weight is typed, never a tap per piece
    wasteAdd(item, 1, who);
    if(navigator.vibrate) navigator.vibrate(8);
    await wasteAfterChange(item);
  });
  view.addEventListener('keydown', e => {
    const tile = e.target.closest('[data-wt-id]');
    if(tile && (e.key === 'Enter' || e.key === ' ')){ e.preventDefault(); tile.click(); }
  });
  view.addEventListener('pointerdown', e => {
    const tile = e.target.closest('[data-wt-id]');
    if(!tile || e.target.closest('[data-wt-minus]')) return;
    held = false; clearTimeout(holdTimer);
    holdTimer = setTimeout(() => {
      held = true;
      if(navigator.vibrate) navigator.vibrate(15);
      if(wasteRequireInitials()) wasteCountModal(tile.dataset.wtId);
    }, WASTE_HOLD_MS);
  });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => view.addEventListener(ev, () => clearTimeout(holdTimer), true));
  document.addEventListener('scroll', () => clearTimeout(holdTimer), true);
  view.addEventListener('contextmenu', e => { if(e.target.closest('[data-wt-id]')) e.preventDefault(); });
  view.addEventListener('input', e => { if(e.target.id === 'wasteSearch'){ wasteQuery = e.target.value; renderGrid(); } });
})();

const RECENT_ENTRIES_WINDOW_MS = 15 * 60 * 1000;

function renderTape(){
  const tape = document.getElementById('tape');
  const cutoff = Date.now() - RECENT_ENTRIES_WINDOW_MS;
  const filtered = entries.filter(e=>e.section===currentSection && e.ts >= cutoff && wasteCounts(e));
  if(filtered.length===0){
    tape.innerHTML = `<div style="text-align:center;padding:20px;color:var(--text-secondary);font-size:12px;">No entries in the last 15 minutes${esLine('No entries in the last 15 minutes')}</div>`;
    return;
  }
  tape.innerHTML = [...filtered].sort((a,b)=>b.ts-a.ts).map(e=>`
    <div class="tape-row">
      <span class="l">${new Date(e.ts).toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'})} · ${escapeHtml(e.name)}${e.who ? ` <span class="tape-who">· ${escapeHtml(e.who)}</span>` : ''}</span>
      <span class="r">${escapeHtml(e.qty)}${escapeHtml(e.unit)} · $${(Number(e.cost) || 0).toFixed(2)}</span>
    </div>
  `).join('');
}

// Keeps the rolling window current even if nobody touches the page — an
// entry silently drops off the list once it ages past 15 minutes.
setInterval(()=>{
  if(document.getElementById('wastelogView').classList.contains('active')) renderTape();
}, 30000);

// Scoreboard: combined waste totals, target status, and streaks all in one place.
// Not filtered by currentSection (that toggle only affects the Log Waste grid/tape).
// Everything here is scoped to TODAY only — the monthly running total lives
// on in the underlying `entries` array (nothing is deleted), ready for
// whichever future leadership-only scoreboard reads across the full month.
// The manual monthly close-out (Manage tab) is the only thing that clears it.
function renderScoreboardView(){
  // Entries from other devices may have pushed today over the limit.
  syncTodayWasteDay();
  const todayEntries = entries.filter(e => toLocalISODate(new Date(e.ts)) === today);
  const total = todayEntries.reduce((sum,e)=>sum+e.cost,0);
  const fohTotal = todayEntries.filter(e=>e.section==='foh').reduce((sum,e)=>sum+e.cost,0);
  const bohTotal = todayEntries.filter(e=>e.section==='boh').reduce((sum,e)=>sum+e.cost,0);

  document.getElementById('statEntries').textContent = todayEntries.length;
  document.getElementById('statFohSubtotal').textContent = '$' + fohTotal.toFixed(2);
  document.getElementById('statBohSubtotal').textContent = '$' + bohTotal.toFixed(2);

  const byProduct = {};
  todayEntries.forEach(e=>{
    byProduct[e.name] = (byProduct[e.name]||0) + (Number(e.cost) || 0);
  });
  const sorted = Object.entries(byProduct).sort((a,b)=>b[1]-a[1]).slice(0,8);
  // Each bar is the item's share of today's waste (Tim, Oct 19 2026): a full
  // bar used to mean only "the biggest item", which read as an alarm.
  const dayTotal = Object.values(byProduct).reduce((a, b) => a + b, 0);
  const share = cost => dayTotal > 0 ? cost / dayTotal * 100 : 0;
  const shareText = cost => { const p = share(cost); return p > 0 && p < 1 ? '<1%' : Math.round(p) + '%'; };

  document.getElementById('barList').innerHTML = sorted.length ? sorted.map(([name,cost])=>`
    <div class="bar-item">
      <div class="bi-top">
        <span class="bn">${escapeHtml(name)}</span>
        <span class="bv">$${cost.toFixed(2)} <span class="bv-share">· ${shareText(cost)}</span></span>
      </div>
      <div class="bar-track" title="${shareText(cost)} of today's waste">
        <div class="bar-fill" style="width:${share(cost).toFixed(1)}%"></div>
      </div>
    </div>
  `).join('') : '<div style="text-align:center;color:var(--text-secondary);font-size:12px;padding:12px 0;">No waste logged yet today' + esLine('No waste logged yet today') + '</div>';

  document.getElementById('wasteTodayDate').textContent = formatVerboseDate(today);
  renderWasteThermo(total);

  if(typeof renderWastePeriod === 'function') renderWastePeriod();   // waste-period.js
  if(typeof renderWasteDashboard === 'function') renderWasteDashboard();
}

// ===== WASTE THERMOMETER =====
// Today's waste against the daily limit (the Manage "Daily Waste Limit"),
// FOH and BOH together. Waste is bad, so this is a ceiling to stay under, not
// a goal to reach: the tube is tinted green / amber / red with a solid limit
// line, and the red zone above it is "over". The scale runs to 125% of the
// limit; past that the mercury stays pinned at the top and "boils". Green
// until 75% of the limit, amber from there, red once today reaches it.
const WT_SCALE_MAX = 1.25;
const WT_TICKS = [0, 0.25, 0.5, 0.75, 1, 1.25];
let wtShownTotal = null;    // what the thermometer last showed on screen

function wasteThermoState(total, limit){
  const ratio = limit > 0 ? total / limit : 0;
  if(total >= limit) return {key: 'over', pill: total > limit ? '⚠ Over limit' : '⚠ At the limit', ratio};
  if(ratio >= 0.75) return {key: 'close', pill: 'Near the limit', ratio};
  return {key: 'under', pill: '✓ Under limit', ratio};
}

function renderWasteThermo(total){
  const limit = wasteTarget;
  const state = wasteThermoState(total, limit);
  const money = n => '$' + n.toFixed(2);

  document.getElementById('wasteTodayTotal').textContent = money(total);
  document.getElementById('wasteTodayTarget').textContent = money(limit);
  const pill = document.getElementById('wasteStatusPill');
  pill.textContent = state.pill;
  pill.className = 'waste-status-pill is-' + state.key;
  document.getElementById('wasteThermoLeft').innerHTML = total > limit
    ? `<b>${money(total - limit)}</b> over the limit`
    : total === limit ? '<b>Right at</b> the limit'
    : `<b>${money(limit - total)}</b> of room left`;

  const thermo = document.getElementById('wasteThermo');
  document.getElementById('wasteThermoScale').innerHTML = WT_TICKS.map(f =>
    `<span class="wt-tick${f === 1 ? ' is-limit' : ''}" style="--f:${f / WT_SCALE_MAX}">${f === 1 ? 'Limit ' : ''}$${Math.round(limit * f)}</span>`
  ).join('');

  // Only move the mercury while it's on screen, so the rise plays when
  // someone is looking (waste logged elsewhere rises on the next visit).
  if(!thermo.offsetParent) return;
  const gauge = document.getElementById('wasteThermoGauge');
  gauge.offsetHeight;   // settle the old level first so the change animates
  const level = Math.min(1, state.ratio / WT_SCALE_MAX);
  gauge.style.setProperty('--wt-level', level);
  gauge.style.setProperty('--wt-bump', Math.min(level, 0.85));   // keeps the +$ tag inside the card
  gauge.className = 'wt-gauge is-' + state.key + (state.ratio > WT_SCALE_MAX ? ' is-boiling' : '');

  const bump = document.getElementById('wasteThermoBump');
  const added = wtShownTotal === null ? 0 : total - wtShownTotal;
  wtShownTotal = total;
  if(added > 0.004){
    bump.textContent = '+' + money(added);
    bump.classList.remove('is-on');
    bump.offsetWidth;   // restart the float-up
    bump.classList.add('is-on');
  }
}
