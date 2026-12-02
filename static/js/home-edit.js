// ===== EDIT HOME (Tim, Nov 25 2026) =====
// The sheet behind "Edit Home" at the bottom of the Right Now card: each of
// the person's sections with a switch and a handle to drag it into place
// (Tim, Nov 30 2026: drag and drop instead of arrows; the arrow keys still
// move a row from the handle), and Reset to default. What the sections are, and how the card
// uses the choice, is right-now.js ("Each person's own Home"). A change
// shows on Home at once and is kept on the phone first, marked unsent, then
// sent to /api/me/home (homePrefs/<Pass id> in Firebase, never a saved-state
// section). An unsent change is sent again until the server has it; with
// nothing unsent, the server's copy wins, so it follows the person to any
// phone. Only someone signed in by name as themselves (rnMayEdit).

const HE_EVERY = 10 * 60 * 1000;     // read the server's copy at most this often
const HE_RETRY = [5000, 30000, 120000];
const HE_ICON_GRIP = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.7"/><circle cx="15" cy="6" r="1.7"/><circle cx="9" cy="12" r="1.7"/><circle cx="15" cy="12" r="1.7"/><circle cx="9" cy="18" r="1.7"/><circle cx="15" cy="18" r="1.7"/></svg>';
const HE_ICON_LOCK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/></svg>';
let heSheet = null;                  // {name, layout, order, hidden} while open
let heRead = {who: '', at: 0};
let heTry = 0, heTimer = null;
let heDrag = null;                   // the row being dragged, while a finger is down

function heMe(){
  const v = typeof rnViewer === 'function' ? rnViewer() : null;
  return v && rnMayEdit(v) ? v : null;
}
function heBoh(){ return typeof rnShownSide !== 'undefined' && rnShownSide === 'boh'; }
function heEs(en){ return heBoh() ? esHtml(en) : ''; }
function heRedraw(){
  const home = document.getElementById('homeView');
  if(home && home.classList.contains('active') && typeof renderRightNow === 'function') renderRightNow();
}
function heApi(method, body){
  return fetch('/api/me/home', {method, credentials: 'same-origin', cache: 'no-store',
    headers: body ? {'Content-Type': 'application/json'} : undefined, body: body ? JSON.stringify(body) : undefined})
    .then(r => r.json().catch(() => ({})).then(j => (r.ok ? j : Promise.reject(j))));
}

// From renderRightNow: send what's unsent, else take the server's copy now
// and then.
function heSync(){
  const v = heMe();
  if(!v || typeof fetch !== 'function') return;
  const mine = rnPrefsFor(v.name);
  if(mine && mine.dirty){ heSend(v.name); return; }
  if(heRead.who === v.name && Date.now() - heRead.at < HE_EVERY) return;
  heRead = {who: v.name, at: Date.now()};
  heApi('GET').then(got => {
    const now = heMe();
    if(!now || now.name !== v.name) return;
    const local = rnPrefsFor(v.name);
    if(local && local.dirty) return;
    const was = JSON.stringify(local ? [local.order, local.hidden] : null);
    rnPrefsKeep(v.name, got.at ? {order: got.order || [], hidden: got.hidden || [], at: got.at} : null);
    const is = JSON.stringify(got.at ? [got.order || [], got.hidden || []] : null);
    if(was !== is && !heSheet) heRedraw();
  }).catch(() => { heRead.at = 0; });
}

function heSend(name){
  if(heTimer) return;                       // one at a time; the latest goes
  const mine = rnPrefsFor(name);
  if(!mine || !mine.dirty) return;
  heTimer = setTimeout(() => {
    const now = rnPrefsFor(name);
    if(!now || !now.dirty){ heTimer = null; return; }
    heApi('POST', {order: now.order, hidden: now.hidden}).then(got => {
      heTimer = null; heTry = 0;
      const latest = rnPrefsFor(name);
      // Changed again while this was on its way: send that too.
      if(latest && JSON.stringify([latest.order, latest.hidden]) !== JSON.stringify([now.order, now.hidden])){ heSend(name); return; }
      rnPrefsKeep(name, {order: got.order, hidden: got.hidden, at: got.at});
      heRead = {who: name, at: Date.now()};
    }).catch(() => {
      // Offline or the server is restarting: it stays unsent and goes again.
      heTimer = null;
      const wait = HE_RETRY[Math.min(heTry++, HE_RETRY.length - 1)];
      heTimer = setTimeout(() => { heTimer = null; heSend(name); }, wait);
    });
  }, 600);
}

function heKeep(){
  const s = heSheet;
  const layout = RN_LAYOUTS[s.layout];
  // The default order is kept as none, so the card stays exactly as it
  // draws for everyone; back to the default is kept too, so every phone follows.
  const same = JSON.stringify(s.order) === JSON.stringify(layout);
  rnPrefsKeep(s.name, {order: same ? [] : s.order, hidden: s.hidden, at: Date.now(), dirty: true});
  heSend(s.name);
  heRedraw();
  heDraw();
}

function heOpen(){
  const v = heMe();
  if(!v) return;
  const layout = rnLayoutOf(v), mine = rnPrefsFor(v.name);
  heSheet = {name: v.name, layout, order: rnOrderOf(mine && mine.order, RN_LAYOUTS[layout]), hidden: (mine && mine.hidden || []).slice()};
  let el = document.getElementById('homeEditModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay he-overlay';
    el.id = 'homeEditModal';
    el.innerHTML = '<div class="sheet he-sheet" role="dialog" aria-modal="true" aria-labelledby="heTitle"></div>';
    el.addEventListener('click', heClick);
    el.addEventListener('pointerdown', heDragStart);
    el.addEventListener('pointermove', heDragMove);
    el.addEventListener('pointerup', heDragEnd);
    el.addEventListener('pointercancel', heDragEnd);
    el.addEventListener('keydown', e => {
      const g = e.target.closest && e.target.closest('[data-he-grip]');
      if(!g || !heSheet || heDrag || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      const i = +g.dataset.heGrip;
      heMove(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
    });
    document.body.appendChild(el);
  }
  heDraw();
  el.classList.add('active');
  const first = el.querySelector('[data-he-done]');
  if(first) first.focus({preventScroll: true}); // the sheet opens at its top, not scrolled to Done
}
function heClose(){
  const el = document.getElementById('homeEditModal');
  if(el) el.classList.remove('active');
  heSheet = null;
  const back = document.querySelector('[data-rn-edit]');
  if(back) back.focus();
}

function heDraw(){
  const el = document.getElementById('homeEditModal');
  if(!el || !heSheet) return;
  const s = heSheet, boh = heBoh(), ids = s.order;
  const label = id => rnItemLabel(id, s.layout);
  const grip = (name, i) => `<button type="button" class="he-grip" data-he-grip="${i}" aria-label="Move ${escapeHtml(name)}: drag, or use the up and down arrow keys" aria-describedby="heTitle">${HE_ICON_GRIP}</button>`;
  const row = (id, i) => {
    if(id === 'more') return `<li class="he-fold">${grip(label('more'), i)}<span class="he-fold-tx"><span>${escapeHtml(label('more'))}${heEs('More about today')}</span><small>Below this line, folded away${heEs('Below this line, folded away')}</small></span></li>`;
    const on = !s.hidden.includes(id), name = label(id);
    return `<li class="he-row${on ? '' : ' is-off'}">
      ${grip(name, i)}
      <span class="he-name">${escapeHtml(name)}${heEs(name)}</span>
      <button type="button" class="he-switch" role="switch" aria-checked="${on}" aria-label="Show ${escapeHtml(name)}" data-he-show="${escapeHtml(id)}"><i></i></button>
    </li>`;
  };
  const changed = JSON.stringify(ids) !== JSON.stringify(RN_LAYOUTS[s.layout]) || s.hidden.length;
  el.querySelector('.sheet').innerHTML = `
    <h2 class="he-title" id="heTitle">Edit Home${boh ? esLine('Edit Home') : ''}</h2>
    <p class="he-sub">Pick what shows on your Home. Drag a row by its handle to change the order. Anything that needs you shows anyway.${heEs('Pick what shows on your Home. Drag a row by its handle to change the order. Anything that needs you shows anyway.')}</p>
    <div class="he-fixed">${HE_ICON_LOCK}<span>Always first: the greeting, the quote and the banner${heEs('Always first: the greeting, the quote and the banner')}</span></div>
    <ul class="he-list">${ids.map(row).join('')}</ul>
    <button type="button" class="btn btn-primary he-done" data-he-done>Done${heEs('Done')}</button>
    <button type="button" class="he-reset" data-he-reset ${changed ? '' : 'disabled'}>Reset to default${heEs('Reset to default')}</button>`;
}

function heClick(e){
  const el = document.getElementById('homeEditModal');
  if(e.target === el || e.target.closest('[data-he-done]')){ heClose(); return; }
  if(!heSheet) return;
  const s = heSheet;
  const show = e.target.closest('[data-he-show]');
  if(show){
    const id = show.dataset.heShow;
    s.hidden = s.hidden.includes(id) ? s.hidden.filter(x => x !== id) : [...s.hidden, id];
    heKeep();
    const again = document.querySelector(`[data-he-show="${id}"]`);
    if(again) again.focus();
  }
  else if(e.target.closest('[data-he-reset]')){
    s.order = RN_LAYOUTS[s.layout].slice();
    s.hidden = [];
    heKeep();
  }
}
// ----- Drag a row by its handle -----
// The finger's row follows it; the rows it passes slide out of its way; a
// release puts it there. Near the top or bottom of the sheet the list
// scrolls. The handle takes the touch (touch-action:none), so the rest of
// the sheet still scrolls with a finger.
function heMove(from, to){
  const o = heSheet.order;
  if(to < 0 || to >= o.length || to === from) return false;
  o.splice(to, 0, o.splice(from, 1)[0]);
  heKeep();
  const g = document.querySelector(`[data-he-grip="${to}"]`);
  if(g) g.focus();
  return true;
}
function heDragStart(e){
  const grip = e.target.closest('[data-he-grip]');
  if(!grip || !heSheet || heDrag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const li = grip.closest('li'), list = li.parentElement, items = [...list.children];
  const scroller = list.closest('.he-sheet');
  heDrag = {id: e.pointerId, grip, li, list, items, from: items.indexOf(li), to: items.indexOf(li),
    rects: items.map(x => x.getBoundingClientRect()), y0: e.clientY, y: e.clientY, scroller, scroll0: scroller.scrollTop, raf: 0};
  try{ grip.setPointerCapture(e.pointerId); }catch(err){ /* an old browser: the sheet still gets the moves */ }
  li.classList.add('is-dragging');
  list.classList.add('is-sorting');
  if(navigator.vibrate) navigator.vibrate(8);
  e.preventDefault();
}
function heDragPaint(){
  const d = heDrag;
  if(!d) return;
  d.raf = 0;
  const sr = d.scroller.getBoundingClientRect();
  const edge = 56;
  if(d.y < sr.top + edge) d.scroller.scrollTop -= Math.ceil((sr.top + edge - d.y) / 6);
  else if(d.y > sr.bottom - edge) d.scroller.scrollTop += Math.ceil((d.y - sr.bottom + edge) / 6);
  if(d.y < sr.top + edge || d.y > sr.bottom - edge) d.raf = requestAnimationFrame(heDragPaint);
  const dy = d.y - d.y0 + d.scroller.scrollTop - d.scroll0;
  const r = d.rects[d.from], mid = r.top + r.height / 2 + dy;
  let to = d.from;
  d.rects.forEach((x, i) => {
    const c = x.top + x.height / 2;
    if(i < d.from && mid < c) to = Math.min(to, i);
    if(i > d.from && mid > c) to = Math.max(to, i);
  });
  d.to = to;
  d.li.style.transform = `translateY(${dy}px)`;
  d.items.forEach((x, i) => {
    if(i === d.from) return;
    const shift = d.from < to && i > d.from && i <= to ? -r.height : d.from > to && i >= to && i < d.from ? r.height : 0;
    x.style.transform = shift ? `translateY(${shift}px)` : '';
  });
}
function heDragMove(e){
  const d = heDrag;
  if(!d || e.pointerId !== d.id) return;
  d.y = e.clientY;
  e.preventDefault();
  if(!d.raf) d.raf = requestAnimationFrame(heDragPaint);
}
function heDragEnd(e){
  const d = heDrag;
  if(!d || e.pointerId !== d.id) return;
  heDrag = null;
  if(d.raf) cancelAnimationFrame(d.raf);
  if(e.type === 'pointercancel' || !heMove(d.from, d.to)) heDraw();
}

document.addEventListener('keydown', e => { if(e.key === 'Escape' && heSheet) heClose(); });
