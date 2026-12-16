// ===== HOSPITALITY SUPPLIES (Tim, Dec 5-6 2026) =====
// "A way to order hospitality supplies specifically", from the Admin Team's
// ordering document; Tim approved the mock-up on Dec 6 ("Yes build it
// please"). Its own page under Lists (/lists/hospitality). The server
// (hospitality_api.py) keeps the list, the orders and the asks, and sends
// each person what they may see.
//
//   The orderers (a director, the manager PIN, the Admin Team): This month,
//   the order for next month's kits, due on the order day (the 15th to
//   start): every monthly item and every waiting ask as a line with its
//   quantity, price and total and a Buy button to the exact page; a tick as
//   each is bought (kept on this device until the order is placed), a tap to
//   change how many or the price, or skip it this month; the total against
//   the budget; Mark the order placed. Then what arrived, line by line.
//   Past orders; The list (items, prices, links, budget, kits, order day).
//   Team Leads and up: Ask, the "as needed" items as tiles (or something
//   else), how many, a note, a day it's needed by; where their asks stand.
//   Whoever is a Team Lead or up marks what arrived.
//   Home: the orderers get one line from a few days before the order is due
//   (red once it's late), or while asks wait; whoever asked gets one when
//   it was ordered or arrived (hsHomeRow, right-now.js).
//
// The look is the Trials page's (Home's language, trials.css's tr- pieces);
// hospitality.css adds a line of the order and the tiles. English only:
// leaders and the Admin Team (the Home line carries the kitchen's Spanish).

const HS_FRESH_MS = 60 * 1000;
const HS_HOME_EVERY_MS = 10 * 60 * 1000;
const HS_DRAFT_KEY = 'cfaBudaHospDraft';
let hsData = null, hsAt = 0, hsLoading = false, hsError = '', hsDenied = false, hsHomeAsked = 0;
let hsTab = 'order';      // the orderers': order / ask / past / list
let hsSheet = null;       // the sheet up: {type, ...}
let hsBusy = false;

function hsEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function hsMoney(n){
  const v = Math.round((Number(n) || 0) * 100) / 100;
  return '$' + (v % 1 ? v.toFixed(2) : String(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function hsDay(iso){ const d = new Date(String(iso) + 'T12:00:00'); return isNaN(d) ? null : d; }
function hsShort(iso){ const d = hsDay(iso); return d ? d.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}) : ''; }
function hsWhen(ms){
  if(!ms) return '';
  const d = new Date(ms), t = hsData && hsData.today;
  const iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  if(iso === t) return 'today';
  return d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}
function hsCap(s){ s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); }
function hsFirst(name){ return String(name || '').trim().split(/\s+/)[0] || ''; }
const hsPlural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
function hsMonthName(ym){ const d = hsDay(ym + '-01'); return d ? d.toLocaleDateString('en-US', {month: 'long'}) : ''; }

const HS_ICON = {
  check: '<path d="M5 12l5 5L20 7"/>',
  go: '<path d="M7 17 17 7M8 7h9v9"/>',
  box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/>',
  balloon: '<path d="M12 3a6 6 0 0 0-6 6c0 4 3 7 6 7s6-3 6-7a6 6 0 0 0-6-6z"/><path d="M12 16v5"/>',
  hat: '<path d="M4 17c2-5 14-5 16 0"/><path d="M7 11 5 6M17 11l2-5"/><path d="M3 17h18"/>',
  crayon: '<path d="M9 21V8l3-5 3 5v13z"/><path d="M9 12h6"/>',
  filler: '<path d="M3 9c3-2 6 2 9 0s6-2 9 0M3 14c3-2 6 2 9 0s6-2 9 0M3 19c3-2 6 2 9 0s6-2 9 0"/>',
  sticker: '<path d="M14 3H6a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3h7l8-8V6a3 3 0 0 0-3-3z"/><path d="M13 21v-5a3 3 0 0 1 3-3h5"/>',
  gift: '<rect x="3" y="8" width="18" height="13" rx="2"/><path d="M12 8v13M3 12h18M12 8S10 3 7.5 4.5 9 8 12 8zM12 8s2-5 4.5-3.5S15 8 12 8z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>'
};
function hsSvg(k, s){ return `<svg viewBox="0 0 24 24" width="${s || 16}" height="${s || 16}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${HS_ICON[k] || HS_ICON.box}</svg>`; }
function hsIconOf(it){
  const n = String((it && (it.name || it.id)) || '').toLowerCase();
  if(/balloon/.test(n)) return 'balloon';
  if(/hat|headband/.test(n)) return 'hat';
  if(/crayon/.test(n)) return 'crayon';
  if(/filler|crinkle/.test(n)) return 'filler';
  if(/sticker/.test(n)) return 'sticker';
  if(/big ticket|gift/.test(n)) return 'gift';
  return 'box';
}

// Who can open the page: Team Leads and up, and the manager PIN (Safe
// Count's rule); the server says who orders.
function hsShown(){ return !(typeof scHidden === 'function' && scHidden()); }
function hsOnPage(){ const v = document.getElementById('hospitalityView'); return !!(v && v.classList.contains('active')); }

async function hsLoad(force){
  if(hsLoading || (!force && hsData && Date.now() - hsAt < HS_FRESH_MS)) return;
  hsLoading = true;
  try{
    const res = await fetch(`${API_BASE}/api/hospitality`, {credentials: 'same-origin', cache: 'no-store'});
    if(res.status === 401 || res.status === 403){ hsDenied = true; hsData = null; }
    else if(!res.ok) throw new Error('status ' + res.status);
    else { hsData = await res.json(); hsAt = Date.now(); hsDenied = false; hsError = ''; }
  }catch(e){
    hsError = 'Couldn’t reach the server. Open the page again in a moment.';
  }finally{
    hsLoading = false;
  }
  if(hsOnPage()) hsRender();
  const home = document.getElementById('homeView');
  if(home && home.classList.contains('active') && typeof renderRightNow === 'function') renderRightNow();
}

function hsActivate(){
  if(hsData && !hsData.orderer) hsTab = 'ask';
  hsRender();
  hsLoad(false);
}

async function hsSend(type, data){
  if(hsBusy) return false;
  hsBusy = true;
  const cid = 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  try{
    const res = await fetch(`${API_BASE}/api/hospitality/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})});
    const out = await res.json().catch(() => ({}));
    if(!res.ok){ hsError = out.error || 'That didn’t save. Try again.'; if(hsSheet) hsSheet.error = hsError; return false; }
    hsError = '';
    return true;
  }catch(e){
    hsError = 'Couldn’t reach the server. Try again in a moment.';
    if(hsSheet) hsSheet.error = hsError;
    return false;
  }finally{
    hsBusy = false;
  }
}

// ----- the order being put together (this device, until it's placed) -----
// {kits, lines: {key: {done, skip, qty, price}}}: a key is i:<item> for a
// monthly item, a:<ask id> for an ask. A draft for another month is dropped.
function hsDraftAll(){ try{ const d = JSON.parse(localStorage.getItem(HS_DRAFT_KEY) || '{}'); return d && typeof d === 'object' ? d : {}; }catch(e){ return {}; } }
function hsDraft(kits){
  const d = hsDraftAll();
  return d.kits === kits && d.lines && typeof d.lines === 'object' ? d : {kits, lines: {}};
}
function hsDraftKeep(d){ try{ localStorage.setItem(HS_DRAFT_KEY, JSON.stringify(d)); }catch(e){ /* this visit only */ } }
function hsDraftKey(){ return hsData.cycle.status === 'placed' ? 'extra:' + hsData.cycle.kits : hsData.cycle.kits; }

// The lines of the order: the monthly items (unless it's already placed:
// then only asks, an extra order) and the waiting asks.
function hsLines(){
  const d = hsDraft(hsDraftKey()), out = [];
  const placed = hsData.cycle.status === 'placed';
  if(!placed) (hsData.items || []).filter(i => i.group === 'monthly').forEach(i => {
    const own = d.lines['i:' + i.id] || {};
    out.push({key: 'i:' + i.id, item: i, name: i.name, unit: i.unit, links: i.links || [], note: i.note || '',
      qty: own.qty != null ? own.qty : i.qty, price: own.price != null ? own.price : i.price, done: !!own.done, skip: !!own.skip});
  });
  (hsData.waiting || []).forEach(a => {
    const it = (hsData.items || []).find(i => i.id === a.item);
    const own = d.lines['a:' + a.id] || {};
    out.push({key: 'a:' + a.id, ask: a, item: it || null, name: a.name, unit: a.unit || (it ? it.unit : ''), links: it ? it.links || [] : [], note: '',
      qty: own.qty != null ? own.qty : a.qty, price: own.price != null ? own.price : (it ? it.price : 0), done: !!own.done, skip: !!own.skip});
  });
  return out;
}
function hsLineTotal(l){ return Math.round((Number(l.qty) || 0) * (Number(l.price) || 0) * 100) / 100; }
function hsSetLine(key, patch){
  const d = hsDraft(hsDraftKey());
  d.lines[key] = Object.assign({}, d.lines[key] || {}, patch);
  hsDraftKeep(d);
}

// ----- pieces -----
function hsHead(sub){
  return `<div class="tr-head"><h1 class="tr-h1">Hospitality Supplies</h1><span class="tr-sub">${hsEsc(sub)}</span></div>`;
}
function hsBuy(l){
  const url = (l.links || [])[0];
  return url ? `<a class="hs-buy" href="${hsEsc(url)}" target="_blank" rel="noopener noreferrer" aria-label="Buy ${hsEsc(l.name)} (opens the store)">Buy ${hsSvg('go', 13)}</a>` : '';
}
function hsAskMeta(a){
  const bits = [`${a.qty}${a.unit ? ` × ${a.unit}` : ''}`, `asked ${hsWhen(a.at)} by ${hsFirst(a.by) || 'a leader'}`];
  if(a.needBy) bits.push(`needed by ${hsShort(a.needBy)}`);
  return bits.join(' · ');
}
function hsLineRow(l){
  const meta = l.ask
    ? hsAskMeta(l.ask) + (l.ask.note ? ` · “${l.ask.note}”` : '')
    : `${l.qty} × ${hsMoney(l.price)}${l.unit && l.unit !== 'each' ? ` (${l.unit})` : ''}`;
  const changed = l.item && !l.ask && (Number(l.qty) !== Number(l.item.qty) || Number(l.price) !== Number(l.item.price));
  return `<div class="hs-line${l.skip ? ' is-skip' : ''}${l.done ? ' is-done' : ''}">
    <button type="button" class="hs-tick${l.done ? ' is-done' : ''}" data-hs-tick="${hsEsc(l.key)}" role="checkbox" aria-checked="${l.done}" aria-label="${hsEsc(l.name)} ordered"${l.skip ? ' disabled' : ''}>${l.done ? hsSvg('check', 15) : ''}</button>
    <button type="button" class="hs-line-tx" data-hs-line="${hsEsc(l.key)}">
      <span class="tr-it">${hsEsc(l.name)}</span>
      <span class="tr-it-meta">${l.skip ? '<span class="tr-pill is-quiet">Skip this month</span> ' : ''}${hsEsc(meta)}${changed ? ' · changed' : ''}</span>
    </button>
    ${l.skip ? '' : hsBuy(l)}
    <span class="hs-amt">${l.skip ? '$0' : hsMoney(hsLineTotal(l))}</span>
  </div>`;
}
function hsCycleBanner(c){
  const kits = hsData.settings.kits, due = hsShort(c.due), month = c.kitsLabel;
  if(c.status === 'late') return `<div class="tr-banner is-bad"><span class="tr-banner-k">Monthly kits · ${hsEsc(month)}</span><span class="tr-banner-big">The order is late</span><span class="tr-banner-sub">It was due ${hsEsc(due)} · ${kits} kits to build by ${hsEsc(month)} 1</span></div>`;
  if(c.status === 'due') return `<div class="tr-banner is-bad"><span class="tr-banner-k">Monthly kits · ${hsEsc(month)}</span><span class="tr-banner-big">Order by ${hsEsc(due)}</span><span class="tr-banner-sub">${kits} kits to build by ${hsEsc(month)} 1 · ${c.daysLeft === 0 ? 'due today' : hsPlural(c.daysLeft, 'day') + ' left'}</span></div>`;
  return `<div class="tr-banner is-navy"><span class="tr-banner-k">Monthly kits · ${hsEsc(month)}</span><span class="tr-banner-big">Order on ${hsEsc(due)}</span><span class="tr-banner-sub">${hsPlural(c.daysLeft, 'day')} away · ${kits} kits to build by ${hsEsc(month)} 1</span></div>`;
}
function hsOrderTitle(o){ return o.kind === 'monthly' && o.kits ? `${hsMonthName(o.kits)} kits` : 'Extra order'; }
function hsOrderCard(o, big){
  const left = o.linesLeft, all = o.lines.length;
  const head = big
    ? (left ? `<div class="tr-banner is-navy"><span class="tr-banner-k">${hsEsc(hsOrderTitle(o))} · placed ${hsEsc(hsWhen(o.at))}</span><span class="tr-banner-big">On its way</span><span class="tr-banner-sub">${hsMoney(o.total)} · ${hsPlural(all, 'line')} · ${hsPlural(all - left, 'line')} in · placed by ${hsEsc(o.by || 'the Admin Team')}</span><span class="hub-ring is-on-navy tr-banner-ring" style="--p:${Math.round((all - left) / all * 100)}" aria-hidden="true"><b>${all - left}<small>/${all}</small></b></span></div>`
      : `<div class="tr-banner is-ok"><span class="tr-banner-k">${hsEsc(hsOrderTitle(o))} · placed ${hsEsc(hsWhen(o.at))}</span><span class="tr-banner-big">Everything arrived</span><span class="tr-banner-sub">${hsMoney(o.total)} · ${hsPlural(all, 'line')}</span></div>`)
    : '';
  const rows = o.lines.map((l, i) => `<div class="hs-line${l.arrived ? ' is-done' : ''}">
      <span class="hs-tick${l.arrived ? ' is-done' : ''}" aria-hidden="true">${l.arrived ? hsSvg('check', 15) : ''}</span>
      <span class="hs-line-tx is-static"><span class="tr-it">${hsEsc(l.name)}</span><span class="tr-it-meta">${l.qty}${l.unit && l.unit !== 'each' ? ` × ${hsEsc(l.unit)}` : ''} · ${hsMoney(l.total)}${l.ask ? ' · asked for' : ''}</span></span>
      ${l.arrived ? `<span class="tr-pill is-good">In ${hsEsc(hsWhen(l.arrived))}</span>` : `<button type="button" class="hs-arrive" data-hs-arrive="${hsEsc(o.id)}" data-hs-i="${i}">Arrived</button>`}
    </div>`).join('');
  const foot = left ? `<div class="tr-pad"><button type="button" class="tr-btn is-quiet" data-hs-arrive-all="${hsEsc(o.id)}">Everything arrived</button>
      ${hsData.orderer && left === all ? `<button type="button" class="tr-link is-bad" data-hs-unplace="${hsEsc(o.id)}">Not placed after all</button>` : ''}</div>` : '';
  return head + `<section class="tr-card"><h3 class="tr-eyebrow">${big ? 'What arrived' : hsEsc(hsOrderTitle(o)) + ` <span class="tr-count">placed ${hsEsc(hsWhen(o.at))} · ${hsMoney(o.total)}</span>`}</h3>${rows}${foot}</section>`;
}

// ----- This month (the orderers) -----
function hsOrderHtml(){
  const c = hsData.cycle, s = hsData.settings;
  let html = '';
  if(c.status === 'placed' && hsData.current) html += hsOrderCard(hsData.current, true);
  (hsData.open || []).forEach(o => { html += hsOrderCard(o, false); });
  const lines = hsLines();
  if(c.status !== 'placed'){
    const live = lines.filter(l => !l.skip), planned = live.reduce((t, l) => t + hsLineTotal(l), 0);
    const left = s.budget - planned, share = s.budget ? Math.min(1, planned / s.budget) : 0;
    html += hsCycleBanner(c) + `
      <section class="tr-card tr-pad hs-budget">
        <div class="hs-budget-top"><div><span class="tr-small">This order</span><b class="hs-big">${hsMoney(planned)}</b></div>
          <div class="hs-budget-r">Budget ${hsMoney(s.budget)}<br><span class="${left < 0 ? 'hs-over' : ''}">${left < 0 ? hsMoney(-left) + ' over' : hsMoney(left) + ' left'}</span></div></div>
        <span class="hub-meter hs-budget-bar${left < 0 ? ' is-bad' : ''}${share < .3 ? ' is-low' : ''}" style="--p:${Math.round(share * 100)}" role="img" aria-label="${Math.round(share * 100)}% of the budget"><i style="width:${Math.round(share * 100)}%"></i><b>${Math.round(share * 100)}% of budget</b></span>
        <p class="tr-quiet">Tick each line as you buy it. Tap a line to change how many or the price, or to skip it this month.</p>
      </section>`;
    const monthly = lines.filter(l => !l.ask), asks = lines.filter(l => l.ask);
    const done = monthly.filter(l => l.done && !l.skip).length, of = monthly.filter(l => !l.skip).length;
    html += `<section class="tr-card"><h3 class="tr-eyebrow">Order every month <span class="tr-count">${done} of ${of} ordered</span></h3>${monthly.map(hsLineRow).join('') || '<p class="tr-quiet tr-pad">No monthly items on the list.</p>'}</section>`;
    html += `<section class="tr-card"><h3 class="tr-eyebrow">Asked for by the restaurant <span class="tr-count">${asks.length ? hsPlural(asks.length, 'ask') : ''}</span></h3>${asks.map(hsLineRow).join('') || '<p class="tr-quiet tr-pad">No asks waiting. Leaders ask on this page, and they show up here.</p>'}</section>`;
    const ticked = lines.filter(l => l.done && !l.skip);
    html += `<button type="button" class="tr-btn" data-hs-place ${ticked.length ? '' : 'disabled'}>Mark the order placed</button>
      ${ticked.length ? '' : '<p class="tr-quiet tr-center">Tick what you ordered first.</p>'}`;
  } else {
    const asks = lines;
    if(asks.length){
      const ticked = asks.filter(l => l.done && !l.skip);
      html += `<section class="tr-card"><h3 class="tr-eyebrow">Asked for since <span class="tr-count">${hsPlural(asks.length, 'ask')}</span></h3>
        <p class="tr-quiet hs-pad-x">${hsEsc(c.kitsLabel)}’s order is in. Order these now, or they wait for next month’s.</p>${asks.map(hsLineRow).join('')}
        <div class="tr-pad"><button type="button" class="tr-btn" data-hs-place ${ticked.length ? '' : 'disabled'}>Mark these ordered</button></div></section>`;
    }
    html += `<p class="tr-quiet tr-center hs-next">The next month’s order opens here on ${hsEsc(c.kitsLabel)} 1.</p>`;
  }
  return html;
}

// ----- Ask (everyone here) -----
function hsKitsCard(){
  const c = hsData.cycle, o = hsData.current;
  let big, sub, tone = 'is-navy';
  if(o && !o.linesLeft){ big = `${c.kitsLabel}’s kits supplies are in`; sub = `Ordered ${hsWhen(o.at)}, everything arrived.`; tone = 'is-ok'; }
  else if(o){ big = `${c.kitsLabel}’s kits supplies are on their way`; sub = `Ordered ${hsWhen(o.at)}. ${hsPlural(o.lines.length - o.linesLeft, 'line')} of ${o.lines.length} in.`; }
  else { big = `${c.kitsLabel}’s kits are ordered by ${hsShort(c.due)}`; sub = `${hsData.settings.kits} kits a month. Ask below for anything else and it goes on the order.`; }
  return `<div class="tr-banner ${tone}"><span class="tr-banner-k">Hospitality kits</span><span class="tr-banner-big">${hsEsc(big)}</span><span class="tr-banner-sub">${hsEsc(sub)}</span></div>`;
}
function hsTilesHtml(){
  const items = (hsData.items || []).filter(i => i.group === 'asneeded');
  const tiles = items.map(i => `<button type="button" class="hs-tile" data-hs-ask="${hsEsc(i.id)}"><span class="hs-tile-ic">${hsSvg(hsIconOf(i), 19)}</span><b>${hsEsc(i.name)}</b><span>${hsEsc(hsCap(i.unit && i.unit !== 'each' ? i.unit : 'each'))}</span></button>`).join('');
  return `<section class="tr-card"><h3 class="tr-eyebrow">What do you need?</h3><div class="hs-tiles">${tiles}
    <button type="button" class="hs-tile is-other" data-hs-ask=""><span class="hs-tile-ic">${hsSvg('plus', 19)}</span><b>Something else</b><span>Say what</span></button></div></section>`;
}
const HS_ASK_STATUS = {waiting: ['Waiting', 'is-quiet'], ordered: ['Ordered', 'is-quiet'], arrived: ['Arrived', 'is-good'], withdrawn: ['Withdrawn', 'is-quiet']};
function hsMineHtml(){
  const mine = hsData.mine || [];
  if(!mine.length) return '';
  const rows = mine.map(a => {
    const [label, cls] = HS_ASK_STATUS[a.status] || ['', 'is-quiet'];
    const when = a.status === 'waiting' ? '' : ' ' + hsWhen(a.changedAt);
    return `<div class="hs-line"><span class="hs-line-tx is-static"><span class="tr-it">${hsEsc(a.name)}</span><span class="tr-it-meta">${a.qty}${a.unit ? ` × ${hsEsc(a.unit)}` : ''} · asked ${hsEsc(hsWhen(a.at))}${a.needBy ? ` · needed by ${hsEsc(hsShort(a.needBy))}` : ''}</span></span>
      <span class="tr-pill ${cls}">${hsEsc(label + when)}</span>${a.status === 'waiting' ? `<button type="button" class="hs-x" data-hs-unask="${hsEsc(a.id)}">Withdraw</button>` : ''}</div>`;
  }).join('');
  return `<section class="tr-card"><h3 class="tr-eyebrow">Your asks</h3>${rows}</section>`;
}
function hsAskHtml(){
  let html = hsKitsCard() + hsTilesHtml() + hsMineHtml();
  // The kits' order is at the restaurant too: anyone here marks what arrived.
  if(!hsData.orderer && hsData.current && hsData.current.linesLeft) html += hsOrderCard(hsData.current, false);
  return html;
}

// ----- Past orders and The list (the orderers) -----
function hsPastHtml(){
  const orders = hsData.orders || [];
  if(!orders.length) return '<section class="tr-card"><p class="tr-quiet tr-pad">No orders placed in the hub yet. Each one shows here once it’s marked placed.</p></section>';
  const recent = hsData.recentAsks || [];
  return `<section class="tr-card"><h3 class="tr-eyebrow">Past orders</h3>${orders.map(o => `<details class="hs-past">
      <summary><span class="tr-grow"><span class="tr-it">${hsEsc(hsOrderTitle(o))}</span><span class="tr-it-meta">Placed ${hsEsc(hsWhen(o.at))} by ${hsEsc(o.by || 'the Admin Team')} · ${o.linesLeft ? `${hsPlural(o.linesLeft, 'line')} still to come` : 'all arrived'}</span></span><b class="hs-amt">${hsMoney(o.total)}</b></summary>
      ${o.lines.map(l => `<div class="hs-past-l"><span>${hsEsc(l.name)}${l.qty > 1 ? ` × ${l.qty}` : ''}</span><span>${hsMoney(l.total)}</span></div>`).join('')}
      ${o.note ? `<p class="tr-quiet hs-pad-x">${hsEsc(o.note)}</p>` : ''}</details>`).join('')}</section>`
    + (recent.length ? `<section class="tr-card"><h3 class="tr-eyebrow">Asks lately</h3>${recent.map(a => {
      const [label, cls] = HS_ASK_STATUS[a.status] || ['', 'is-quiet'];
      return `<div class="hs-line"><span class="hs-line-tx is-static"><span class="tr-it">${hsEsc(a.name)}</span><span class="tr-it-meta">${hsEsc(hsAskMeta(a))}</span></span><span class="tr-pill ${cls}">${hsEsc(label)}</span></div>`;
    }).join('')}</section>` : '');
}
function hsListHtml(){
  const s = hsData.settings, items = hsData.items || [];
  const group = (g, label) => {
    const list = items.map((it, i) => ({it, i})).filter(x => x.it.group === g);
    return `<section class="tr-card"><h3 class="tr-eyebrow">${label} <span class="tr-count">${hsPlural(list.length, 'item')}</span></h3>${list.map(({it, i}) => `
      <button type="button" class="tr-row" data-hs-item="${i}"><span class="hs-tile-ic">${hsSvg(hsIconOf(it), 18)}</span>
        <span class="tr-grow"><span class="tr-it">${hsEsc(it.name)}</span><span class="tr-it-meta">${g === 'monthly' ? `${it.qty} × ` : ''}${it.price ? hsMoney(it.price) : 'no price'}${it.unit && it.unit !== 'each' ? ` · ${hsEsc(it.unit)}` : ''} · ${hsPlural((it.links || []).length, 'link')}</span></span>
        ${g === 'monthly' ? `<b class="hs-amt">${hsMoney(it.qty * it.price)}</b>` : ''}</button>`).join('') || '<p class="tr-quiet tr-pad">Nothing here yet.</p>'}</section>`;
  };
  const monthlyTotal = items.filter(i => i.group === 'monthly').reduce((t, i) => t + i.qty * i.price, 0);
  return `<section class="tr-card"><h3 class="tr-eyebrow">The order <button type="button" class="hs-edit" data-hs-settings>Change</button></h3>
      <div class="tr-tiles"><div class="tr-tile"><b>${hsMoney(s.budget)}</b><span class="tr-tile-l">budget a month</span></div>
        <div class="tr-tile"><b>${s.kits}</b><span class="tr-tile-l">kits a month</span></div>
        <div class="tr-tile"><b>${s.orderDay}<small>${hsOrdinal(s.orderDay)}</small></b><span class="tr-tile-l">order by, each month</span></div>
        <div class="tr-tile"><b>${hsMoney(monthlyTotal)}</b><span class="tr-tile-l">the monthly items as listed</span></div></div></section>`
    + group('monthly', 'Order every month') + group('asneeded', 'As needed')
    + `<button type="button" class="tr-btn is-quiet" data-hs-add>+ Add an item</button>`
    + (hsData.listed ? `<p class="tr-quiet tr-center">Last changed ${hsEsc(hsWhen(hsData.listed.at))} by ${hsEsc(hsData.listed.by || 'a director')}.</p>` : '<p class="tr-quiet tr-center">The Admin Team’s ordering document, as it was sent. Change anything here.</p>');
}
function hsOrdinal(n){ const j = n % 10, k = n % 100; return j === 1 && k !== 11 ? 'st' : j === 2 && k !== 12 ? 'nd' : j === 3 && k !== 13 ? 'rd' : 'th'; }

function hsRender(){
  const root = document.getElementById('hospitalityRoot');
  if(!root) return;
  if(!hsShown() || hsDenied){
    root.innerHTML = hsHead('Hospitality kits and supplies') + '<p class="tr-quiet">Hospitality supplies are for Team Leads and up. Sign in with your clock-in PIN.</p>';
    return;
  }
  if(!hsData){
    root.innerHTML = hsHead('Hospitality kits and supplies') + `<p class="tr-quiet">${hsEsc(hsError || 'Loading…')}</p>`;
    return;
  }
  const err = hsError && !hsSheet ? `<p class="tr-err">${hsEsc(hsError)}</p>` : '';
  if(!hsData.orderer){
    root.innerHTML = hsHead('Ask the Admin Team for hospitality items') + err + hsAskHtml();
    hsDrawSheet();
    return;
  }
  const waiting = (hsData.waiting || []).length;
  const tabs = [['order', 'This month'], ['ask', 'Ask'], ['past', 'Past orders'], ['list', 'The list']];
  if(!tabs.some(t => t[0] === hsTab)) hsTab = 'order';
  const seg = `<div class="tr-seg" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${hsTab === k}" class="tr-seg-b${hsTab === k ? ' is-on' : ''}" data-hs-tab="${k}">${l}${k === 'order' && waiting ? ` <span class="hs-dot">${waiting}</span>` : ''}</button>`).join('')}</div>`;
  const body = hsTab === 'ask' ? hsAskHtml() : hsTab === 'past' ? hsPastHtml() : hsTab === 'list' ? hsListHtml() : hsOrderHtml();
  root.innerHTML = hsHead('The monthly kits, the asks and the list') + seg + err + body;
  hsDrawSheet();
}

// ----- the sheets -----
function hsModal(){
  let el = document.getElementById('hospitalityModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tr-overlay';
    el.id = 'hospitalityModal';
    el.innerHTML = '<div class="sheet tr-sheet" role="dialog" aria-modal="true" aria-labelledby="hsSheetTitle"></div>';
    el.addEventListener('click', e => { if(e.target === el) hsCloseSheet(); });
    el.addEventListener('click', hsSheetClick);
    el.addEventListener('input', e => {
      const s = hsSheet, f = e.target.dataset && e.target.dataset.hsF;
      if(!s || !f) return;
      s[f] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      s.error = '';
      const go = el.querySelector('[data-hs-save]');
      if(go) go.disabled = !hsReady();
      const t = el.querySelector('[data-hs-total]');
      if(t && s.type === 'line') t.textContent = hsMoney((Number(s.qty) || 0) * (Number(s.price) || 0));
    });
    document.body.appendChild(el);
  }
  return el;
}
function hsCloseSheet(){ hsSheet = null; const el = document.getElementById('hospitalityModal'); if(el) el.classList.remove('active'); }
function hsNum(v){ const n = Number(String(v == null ? '' : v).replace(/[$,\s]/g, '')); return String(v == null ? '' : v).trim() !== '' && isFinite(n) ? n : NaN; }
function hsReady(){
  const s = hsSheet;
  if(!s) return false;
  if(s.type === 'ask') return (!!s.item || (s.what || '').trim().length >= 2) && s.qty >= 1;
  if(s.type === 'line') return hsNum(s.qty) >= 1 && Number.isInteger(hsNum(s.qty)) && hsNum(s.price) >= 0;
  if(s.type === 'item') return !!(s.name || '').trim() && hsNum(s.qty) >= 1 && Number.isInteger(hsNum(s.qty)) && hsNum(s.price || 0) >= 0;
  if(s.type === 'settings') return hsNum(s.budget) >= 0 && hsNum(s.kits) >= 0 && hsNum(s.orderDay) >= 1 && hsNum(s.orderDay) <= 28 && Number.isInteger(hsNum(s.orderDay));
  return true;
}
function hsField(label, f, v, attrs){
  return `<label class="tr-field"><span class="tr-eyebrow">${label}</span><input class="tr-note-in" data-hs-f="${f}" value="${hsEsc(v == null ? '' : v)}" ${attrs || ''}></label>`;
}
function hsSheetHtml(){
  const s = hsSheet, err = s.error ? `<p class="tr-err">${hsEsc(s.error)}</p>` : '';
  if(s.type === 'ask'){
    const it = (hsData.items || []).find(i => i.id === s.item);
    return `<span class="tr-small">Ask the Admin Team</span><h2 class="tr-sheet-title" id="hsSheetTitle">${hsEsc(it ? it.name : 'Something else')}</h2>
      ${it && it.note ? `<div class="tr-what">${hsEsc(it.note)}</div>` : ''}
      ${it ? '' : hsField('What do you need?', 'what', s.what, 'maxlength="80" placeholder="e.g. Cow costume batteries"')}
      <div class="tr-eyebrow tr-lbl">How many${it && it.unit && it.unit !== 'each' ? ` <span class="tr-count">${hsEsc(it.unit)}</span>` : ''}</div>
      <div class="hs-step"><button type="button" data-hs-qty="-1" aria-label="One fewer">${hsSvg('minus', 18)}</button><b aria-live="polite">${s.qty}</b><button type="button" data-hs-qty="1" aria-label="One more">${hsSvg('plus', 18)}</button></div>
      <label class="tr-field"><span class="tr-eyebrow">What it’s for (optional)</span><textarea class="tr-note-in" rows="2" maxlength="300" data-hs-f="note" placeholder="e.g. For the Dec 19 Cow Appreciation night">${hsEsc(s.note || '')}</textarea></label>
      ${hsField('Needed by (optional)', 'needBy', s.needBy, `type="date" min="${hsEsc(hsData.today)}"`)}
      ${err}<button type="button" class="tr-btn" data-hs-save ${hsReady() ? '' : 'disabled'}>Send to the Admin Team</button>
      <button type="button" class="tr-link" data-hs-close>Cancel</button>`;
  }
  if(s.type === 'line'){
    const l = hsLines().find(x => x.key === s.key);
    if(!l) return '';
    const links = (l.links || []).map((u, i) => `<a class="hs-link" href="${hsEsc(u)}" target="_blank" rel="noopener noreferrer">${hsSvg('go', 14)} ${l.links.length > 1 ? `Link ${i + 1}: ` : ''}${hsEsc(u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48))}${u.length > 60 ? '…' : ''}</a>`).join('');
    return `<span class="tr-small">${l.ask ? 'Asked for' : 'Order every month'}</span><h2 class="tr-sheet-title" id="hsSheetTitle">${hsEsc(l.name)}</h2>
      ${l.ask ? `<div class="tr-what">${hsEsc(hsAskMeta(l.ask))}${l.ask.note ? `<br>“${hsEsc(l.ask.note)}”` : ''}</div>` : l.note ? `<div class="tr-what">${hsEsc(l.note)}</div>` : ''}
      ${links ? `<div class="hs-links">${links}</div>` : ''}
      <div class="hs-two">${hsField(`How many${l.unit && l.unit !== 'each' ? ` (${hsEsc(l.unit)})` : ''}`, 'qty', s.qty, 'inputmode="numeric"')}${hsField('Price each', 'price', s.price, 'inputmode="decimal"')}</div>
      <p class="tr-quiet">Line total <b data-hs-total>${hsMoney((Number(s.qty) || 0) * (Number(s.price) || 0))}</b>${l.item && !l.ask ? ` · the list says ${l.item.qty} × ${hsMoney(l.item.price)}` : ''}</p>
      <label class="hs-check"><input type="checkbox" data-hs-f="skip" ${s.skip ? 'checked' : ''}> ${l.ask ? 'Not this order (it keeps waiting)' : 'Skip it this month'}</label>
      ${err}<button type="button" class="tr-btn" data-hs-save ${hsReady() ? '' : 'disabled'}>Done</button>
      ${l.item && !l.ask ? '<button type="button" class="tr-link" data-hs-reset>Back to the list’s numbers</button>' : ''}
      ${l.ask ? `<button type="button" class="tr-link is-bad" data-hs-unask="${hsEsc(l.ask.id)}">Withdraw this ask</button>` : ''}`;
  }
  if(s.type === 'place'){
    const lines = hsLines().filter(l => l.done && !l.skip), left = hsLines().filter(l => !l.done && !l.skip);
    const total = lines.reduce((t, l) => t + hsLineTotal(l), 0), extra = hsData.cycle.status === 'placed';
    return `<span class="tr-small">${extra ? 'Asks ordered now' : `${hsEsc(hsData.cycle.kitsLabel)}’s kits`}</span><h2 class="tr-sheet-title" id="hsSheetTitle">${extra ? 'Mark these ordered?' : 'Mark the order placed?'}</h2>
      <div class="hs-sum">${lines.map(l => `<div class="hs-past-l"><span>${hsEsc(l.name)} × ${l.qty}</span><span>${hsMoney(hsLineTotal(l))}</span></div>`).join('')}
        <div class="hs-past-l is-total"><span>Total</span><span>${hsMoney(total)}</span></div></div>
      ${left.length ? `<p class="tr-quiet"><b>${hsPlural(left.length, 'line')} not ticked</b> (${hsEsc(left.map(l => l.name).join(', '))}) ${left.length === 1 ? 'is' : 'are'} left off${left.some(l => l.ask) ? '; the asks keep waiting' : ''}.</p>` : ''}
      <label class="tr-field"><span class="tr-eyebrow">A note (optional)</span><textarea class="tr-note-in" rows="2" maxlength="300" data-hs-f="note" placeholder="e.g. Plushies skipped: two cases on hand">${hsEsc(s.note || '')}</textarea></label>
      ${err}<button type="button" class="tr-btn" data-hs-save>Place order · ${hsMoney(total)}</button>
      <button type="button" class="tr-link" data-hs-close>Not yet</button>`;
  }
  if(s.type === 'item'){
    return `<span class="tr-small">${s.index == null ? 'New item' : 'The list'}</span><h2 class="tr-sheet-title" id="hsSheetTitle">${hsEsc(s.name || 'An item')}</h2>
      ${hsField('Name', 'name', s.name, 'maxlength="80"')}
      <div class="tr-eyebrow tr-lbl">When it’s ordered</div>
      <div class="tr-dec is-2">${[['monthly', 'Every month', 'On each month’s order'], ['asneeded', 'As needed', 'When a leader asks']].map(([k, l, d]) => `<button type="button" class="tr-dec-b${s.group === k ? ' is-sel' : ''}" data-hs-group="${k}" aria-pressed="${s.group === k}"><b>${l}</b><span>${d}</span></button>`).join('')}</div>
      <div class="hs-two">${hsField(s.group === 'monthly' ? 'How many a month' : 'Usual amount', 'qty', s.qty, 'inputmode="numeric"')}${hsField('Price each', 'price', s.price, 'inputmode="decimal"')}</div>
      ${hsField('Sold as', 'unit', s.unit, 'maxlength="40" placeholder="each, case of 125, box of 1000"')}
      <label class="tr-field"><span class="tr-eyebrow">Where to buy it (one link a line)</span><textarea class="tr-note-in" rows="3" data-hs-f="links" placeholder="https://">${hsEsc(s.links || '')}</textarea></label>
      <label class="tr-field"><span class="tr-eyebrow">A note (optional)</span><textarea class="tr-note-in" rows="2" maxlength="300" data-hs-f="note">${hsEsc(s.note || '')}</textarea></label>
      ${err}<button type="button" class="tr-btn" data-hs-save ${hsReady() ? '' : 'disabled'}>Save the list</button>
      ${s.index != null ? '<button type="button" class="tr-link is-bad" data-hs-remove>Take it off the list</button>' : '<button type="button" class="tr-link" data-hs-close>Cancel</button>'}`;
  }
  if(s.type === 'settings'){
    return `<span class="tr-small">The list</span><h2 class="tr-sheet-title" id="hsSheetTitle">The monthly order</h2>
      <div class="hs-two">${hsField('Budget a month ($)', 'budget', s.budget, 'inputmode="decimal"')}${hsField('Kits a month', 'kits', s.kits, 'inputmode="numeric"')}</div>
      <div class="hs-two">${hsField('Order by (day of the month)', 'orderDay', s.orderDay, 'inputmode="numeric"')}${hsField('Remind this many days before', 'remindDays', s.remindDays, 'inputmode="numeric"')}</div>
      <p class="tr-quiet">The order is for next month’s kits. Home reminds the Admin Team from the days before it’s due.</p>
      ${err}<button type="button" class="tr-btn" data-hs-save ${hsReady() ? '' : 'disabled'}>Save</button>
      <button type="button" class="tr-link" data-hs-close>Cancel</button>`;
  }
  if(s.type === 'unplace'){
    return `<h2 class="tr-sheet-title" id="hsSheetTitle">Not placed after all?</h2><p class="tr-quiet">The order comes off, and any asks on it wait again.</p>${err}
      <button type="button" class="tr-btn" data-hs-save>Take the order off</button><button type="button" class="tr-link" data-hs-close>Keep it</button>`;
  }
  if(s.type === 'unask'){
    return `<h2 class="tr-sheet-title" id="hsSheetTitle">Withdraw this ask?</h2><p class="tr-quiet">It comes off the Admin Team’s order.</p>${err}
      <button type="button" class="tr-btn" data-hs-save>Withdraw it</button><button type="button" class="tr-link" data-hs-close>Keep it</button>`;
  }
  return '';
}
function hsDrawSheet(){
  if(!hsSheet){ const el = document.getElementById('hospitalityModal'); if(el) el.classList.remove('active'); return; }
  const el = hsModal();
  el.querySelector('.tr-sheet').innerHTML = hsSheetHtml();
  el.classList.add('active');
}
function hsListOut(items){
  return items.map(i => ({id: i.id, group: i.group, name: i.name, qty: i.qty, unit: i.unit, price: i.price, links: i.links || [], note: i.note || ''}));
}
async function hsSaveList(items, settings){
  const ok = await hsSend('list', {items: hsListOut(items), settings: settings || hsData.settings});
  if(ok){ hsCloseSheet(); if(typeof showToast === 'function') showToast('The list is saved'); await hsLoad(true); }
  else hsDrawSheet();
}
async function hsSheetClick(e){
  const s = hsSheet;
  if(!s) return;
  if(e.target.closest('[data-hs-close]')){ hsCloseSheet(); return; }
  const q = e.target.closest('[data-hs-qty]');
  if(q){ s.qty = Math.max(1, Math.min(99, s.qty + Number(q.dataset.hsQty))); hsDrawSheet(); return; }
  const g = e.target.closest('[data-hs-group]');
  if(g){ s.group = g.dataset.hsGroup; hsDrawSheet(); return; }
  if(e.target.closest('[data-hs-reset]')){
    const d = hsDraft(hsDraftKey()); const own = d.lines[s.key] || {};
    d.lines[s.key] = {done: !!own.done}; hsDraftKeep(d); hsCloseSheet(); hsRender(); return;
  }
  const un = e.target.closest('[data-hs-unask]');
  if(un){ hsSheet = {type: 'unask', id: un.dataset.hsUnask}; hsDrawSheet(); return; }
  if(e.target.closest('[data-hs-remove]')){
    const items = (hsData.items || []).filter((_, i) => i !== s.index);
    if(!items.length){ s.error = 'The list needs at least one item.'; hsDrawSheet(); return; }
    await hsSaveList(items);
    return;
  }
  if(!e.target.closest('[data-hs-save]') || !hsReady()) return;
  if(s.type === 'line'){
    hsSetLine(s.key, {qty: hsNum(s.qty), price: hsNum(s.price), skip: !!s.skip, done: s.skip ? false : (hsDraft(hsDraftKey()).lines[s.key] || {}).done});
    hsCloseSheet(); hsRender(); return;
  }
  if(s.type === 'item'){
    const item = {id: s.id || '', group: s.group, name: s.name.trim(), qty: hsNum(s.qty), unit: (s.unit || '').trim() || 'each', price: hsNum(s.price || 0),
      links: String(s.links || '').split(/\s*\n\s*|\s+(?=https?:)/).map(x => x.trim()).filter(Boolean), note: (s.note || '').trim()};
    const items = (hsData.items || []).slice();
    if(s.index == null) items.push(item); else items[s.index] = item;
    await hsSaveList(items);
    return;
  }
  if(s.type === 'settings'){
    await hsSaveList(hsData.items || [], {budget: hsNum(s.budget), kits: hsNum(s.kits), orderDay: hsNum(s.orderDay), remindDays: hsNum(s.remindDays) || 0});
    return;
  }
  let ok = false, msg = '';
  if(s.type === 'ask'){
    ok = await hsSend('ask', {item: s.item, what: (s.what || '').trim(), qty: s.qty, note: (s.note || '').trim(), needBy: s.needBy || ''});
    msg = 'Sent to the Admin Team';
  } else if(s.type === 'place'){
    const extra = hsData.cycle.status === 'placed', key = hsDraftKey();
    const lines = hsLines().filter(l => l.done && !l.skip).map(l => ({item: l.item ? l.item.id : '', name: l.name, qty: Number(l.qty), unit: l.unit || '', price: Number(l.price), ask: l.ask ? l.ask.id : ''}));
    ok = await hsSend('place', {kind: extra ? 'extra' : 'monthly', kits: hsData.cycle.kits, lines, note: (s.note || '').trim()});
    if(ok){
      // Ticked lines are on the order now; what wasn't ticked stays for next time.
      const d = hsDraft(key);
      lines.forEach(l => { delete d.lines[l.ask ? 'a:' + l.ask : 'i:' + l.item]; });
      hsDraftKeep(d);
    }
    msg = extra ? 'Marked ordered' : 'Order placed';
  } else if(s.type === 'unplace'){ ok = await hsSend('unplace', {of: s.id}); msg = 'Order taken off'; }
  else if(s.type === 'unask'){ ok = await hsSend('unask', {of: s.id}); msg = 'Withdrawn'; }
  if(ok){ hsCloseSheet(); if(typeof showToast === 'function') showToast(msg); await hsLoad(true); }
  else hsDrawSheet();
}

document.addEventListener('click', async e => {
  const root = document.getElementById('hospitalityRoot');
  if(!root || !root.contains(e.target) || !hsData) return;
  const tab = e.target.closest('[data-hs-tab]');
  if(tab){ hsTab = tab.dataset.hsTab; hsRender(); return; }
  const tick = e.target.closest('[data-hs-tick]');
  if(tick){
    const key = tick.dataset.hsTick, cur = (hsDraft(hsDraftKey()).lines[key] || {}).done;
    hsSetLine(key, {done: !cur});
    hsRender();
    return;
  }
  const line = e.target.closest('[data-hs-line]');
  if(line){ const l = hsLines().find(x => x.key === line.dataset.hsLine); if(l){ hsSheet = {type: 'line', key: l.key, qty: l.qty, price: l.price, skip: l.skip}; hsDrawSheet(); } return; }
  if(e.target.closest('[data-hs-place]')){ hsSheet = {type: 'place', note: ''}; hsDrawSheet(); return; }
  const ask = e.target.closest('[data-hs-ask]');
  if(ask){ hsSheet = {type: 'ask', item: ask.dataset.hsAsk, what: '', qty: 1, note: '', needBy: ''}; hsDrawSheet(); return; }
  const un = e.target.closest('[data-hs-unask]');
  if(un){ hsSheet = {type: 'unask', id: un.dataset.hsUnask}; hsDrawSheet(); return; }
  const unp = e.target.closest('[data-hs-unplace]');
  if(unp){ hsSheet = {type: 'unplace', id: unp.dataset.hsUnplace}; hsDrawSheet(); return; }
  const arr = e.target.closest('[data-hs-arrive]'), all = e.target.closest('[data-hs-arrive-all]');
  if(arr || all){
    const ok = await hsSend('arrive', all ? {order: all.dataset.hsArriveAll, lines: 'all'} : {order: arr.dataset.hsArrive, lines: [Number(arr.dataset.hsI)]});
    if(ok && typeof showToast === 'function') showToast(all ? 'Everything arrived' : 'Marked arrived');
    if(ok) await hsLoad(true); else hsRender();
    return;
  }
  const item = e.target.closest('[data-hs-item]');
  if(item){
    const i = Number(item.dataset.hsItem), it = (hsData.items || [])[i];
    if(it){ hsSheet = {type: 'item', index: i, id: it.id, group: it.group, name: it.name, qty: it.qty, unit: it.unit, price: it.price, links: (it.links || []).join('\n'), note: it.note || ''}; hsDrawSheet(); }
    return;
  }
  if(e.target.closest('[data-hs-add]')){ hsSheet = {type: 'item', index: null, id: '', group: 'asneeded', name: '', qty: 1, unit: 'each', price: '', links: '', note: ''}; hsDrawSheet(); return; }
  if(e.target.closest('[data-hs-settings]')){ hsSheet = Object.assign({type: 'settings'}, hsData.settings); hsDrawSheet(); }
});

// ----- Home (right-now.js) -----
// One line, only when there's something to do or to know: for the
// orderers, the order from a few days before it's due (red once late), or
// asks waiting; for whoever asked, an ask ordered or arrived in the last
// three days. Nothing until the page's data is in; Home asks for it once
// every ten minutes, after the page's own scripts (this file loads late).
function hsHomeRow(boh){
  if(!hsShown() || typeof rnRow !== 'function') return null;
  if(!hsData || Date.now() - hsAt > HS_HOME_EVERY_MS){
    if(!hsLoading && Date.now() - hsHomeAsked > HS_HOME_EVERY_MS){ hsHomeAsked = Date.now(); setTimeout(() => hsLoad(false), 0); }
    if(!hsData) return null;
  }
  const es = (k, ...a) => boh && typeof esText === 'function' ? esText(k, ...a) : '';
  const c = hsData.cycle, waiting = (hsData.waiting || []).length;
  // View as (view-as.js): the server answered for Tim, an orderer. The line
  // goes by the role he is looking as, and his own asks aren't theirs.
  const seen = typeof vaActive === 'function' && vaActive();
  const orderer = hsData.orderer && (!seen || (typeof launchManager !== 'undefined' && !!launchManager));
  if(orderer && (c.status === 'due' || c.status === 'late')){
    const n = c.status === 'late' ? 'Late' : c.daysLeft === 0 ? 'Today' : `${c.daysLeft}d`;
    return rnRow(n, `hospitality order for ${c.kitsLabel}’s kits · due ${hsShort(c.due)}${waiting ? ` · ${hsPlural(waiting, 'ask')} waiting` : ''}`,
      es('Hospitality order due'), 'hospitality', c.status === 'late' ? 'bad' : '');
  }
  if(orderer && waiting) return rnRow(String(waiting), `hospitality ${waiting === 1 ? 'ask' : 'asks'} waiting to be ordered`, es('Hospitality asks waiting', waiting), 'hospitality', '');
  const news = seen ? null : (hsData.news || []).slice().sort((a, b) => b.at - a.at)[0];
  if(news){
    const arrived = news.status === 'arrived';
    return rnRow(arrived ? 'Here' : 'Ordered', `your hospitality ask: ${news.name} ${arrived ? 'arrived' : 'was ordered'}`,
      es(arrived ? 'Your hospitality ask arrived' : 'Your hospitality ask was ordered'), 'hospitality', arrived ? 'ok' : '');
  }
  return null;
}
