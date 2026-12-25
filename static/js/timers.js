// ===== TIMERS (Tim, Oct 28 2026) =====
// The store's recurring task timers (Restrooms, Lot Sweep, Playground...) on
// the Lists tab, like the tablet at the counter, plus who owned each cycle
// and how it went.
//
// The rules live on the server (timers_api.py): a cycle comes due an
// interval after the last reset (or after opening), may sit overdue for its
// grace, and is missed after that; the server writes the miss itself. Every
// cycle is credited to the Lead Captain on Set Ups when it came due, or to
// whoever they handed the timer to (a handoff holds until a new Lead Captain
// takes the floor, or it's taken back). This page shows the clock, sends
// resets, handoffs and counts, and adds up the scoreboard.
//
// Now: the timers and the counters. Scoreboard: Lead Captains ranked, then
// dayparts, team members handed timers, who reset them, each timer.
// Setup (Team Leads and up): the timers, counters and store hours.
// FOH only, so English only (CLAUDE.md, Spanish). Line icons, never emoji.
// People's text only reaches the page through h().
(function(){
  'use strict';
  const API = '/api/timers';
  const NO_ANSWER = 'Timers couldn’t reach the server. Try again in a moment.', API_WAIT_MS = 15000;
  const POLL_MS = 15000, MIN = 60000, DAY = 86400000;
  const LEADS = ['director', 'manager', 'admin', 'lead'];
  const ICONS = {
    restroom: '<circle cx="7" cy="4.5" r="1.6"/><path d="M5 21v-6H4l1-6.5h4L10 15H9v6"/><circle cx="17" cy="4.5" r="1.6"/><path d="M15 21v-6.5h-.5V9.5a1.5 1.5 0 0 1 1.5-1.5h2a1.5 1.5 0 0 1 1.5 1.5v5H19V21"/><path d="M12 3v18"/>',
    broom: '<path d="M14 3l-4 9"/><path d="M6.5 11.5l7 3-2 6.5H4z"/><path d="M8 21l1.5-5M11.5 21l.8-4"/>',
    slide: '<path d="M5 21V5h4v16"/><path d="M5 9h4M5 13h4M5 17h4"/><path d="M9 5c4 0 5 4 7 8s3 8 5 8"/>',
    table: '<path d="M3 9h18"/><path d="M6 9v11M18 9v11"/><path d="M6 14h12"/><path d="M8 5h8"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 14h10l1-14"/><path d="M10 11v6M14 11v6"/>',
    cup: '<path d="M6 8h12l-1.5 13h-9z"/><path d="M5 5h14v3H5z"/><path d="M12 5l2-3"/>',
    spray: '<path d="M8 10h6v11H8z"/><path d="M9 10V7h4v3"/><path d="M9 7l-1-3h6"/><path d="M17 4h1M17 7h3M17 10h1"/>',
    window: '<rect x="4" y="3" width="16" height="18" rx="1"/><path d="M12 3v18M4 12h16"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  };
  const ICON_NAMES = {restroom: 'Restroom', broom: 'Broom', slide: 'Playground', table: 'Table', trash: 'Trash', cup: 'Cup', spray: 'Spray', window: 'Window', clock: 'Clock'};
  // Each timer has its own colour (Tim, Nov 4 2026) so they tell apart at a
  // glance. Set in Setup; a timer saved before colours existed gets one by its
  // id or its place in the list.
  const COLORS = {red: '#DD0031', green: '#2E8B3E', blue: '#1D6FD1', orange: '#E07B00', purple: '#7B3FB4', teal: '#0E8F8F', pink: '#D6307A', gold: '#B8900A', navy: '#004F71', brown: '#8A5A2B'};
  const COLOR_NAMES = Object.keys(COLORS);
  const COLOR_BY_ID = {restroom: 'red', lot: 'green', playground: 'blue', dining: 'purple'};
  // A timer with no colour of its own takes its id's, else the first one nobody
  // else in the list is using, so two timers never share a colour by accident.
  const colorKey = (t, i) => {
    if(COLORS[t.color]) return t.color;
    if(COLOR_BY_ID[t.id]) return COLOR_BY_ID[t.id];
    const list = ((S.draft || S.config || {}).timers) || [];
    const taken = new Set(list.filter(x => x !== t).map(x => COLORS[x.color] ? x.color : COLOR_BY_ID[x.id]).filter(Boolean));
    return COLOR_NAMES.find(k => !taken.has(k)) || COLOR_NAMES[(i || 0) % COLOR_NAMES.length];
  };
  const LS = {
    get: (k, d) => { try { const v = localStorage.getItem('timers.' + k); return v === null ? d : v; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem('timers.' + k, v); } catch (e) {} },
  };

  const S = {
    root: null, layer: null, mounted: false, status: 'loading', error: '',
    config: null, counts: {}, last: {}, pauses: {}, events: [], cursor: '', offset: 0, me: null, lead: '', daypart: '',
    tab: 'now', range: LS.get('range', '7'), stats: null, statsFor: '', poll: null, tick: null,
    sheet: null, ops: [], prevCls: {}, sound: LS.get('sound', '1') === '1', draft: null,
  };

  /* ---------- helpers ---------- */
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const now = () => Date.now() + S.offset;
  const icon = (k, cls) => `<svg class="${cls || 'tm-ic'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k] || ICONS.clock}</svg>`;
  const mins = s => { const [a, b] = String(s).split(':').map(Number); return a * 60 + (b || 0); };
  const dpShort = n => String(n || '').split(' (')[0];
  const first = n => String(n || '').split(/\s+/)[0];
  const isLead = () => !!((S.me && S.me.canLead) || (typeof launchManager !== 'undefined' && launchManager));
  function fmtLeft(ms){
    const neg = ms < 0; ms = Math.abs(ms);
    const hr = Math.floor(ms / 3600000), m = Math.floor(ms % 3600000 / 60000), s = Math.floor(ms % 60000 / 1000);
    return (neg ? '+' : '') + (hr ? `${hr}h ${String(m).padStart(2, '0')}m` : `${m}:${String(s).padStart(2, '0')}`);
  }
  const fmtTime = ts => new Date(ts).toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'});
  const fmtDay = ts => new Date(ts).toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
  function toast(msg){ if(typeof showToast === 'function') showToast(msg); }

  /* ---------- the clock (the same rules as timers_api.py) ---------- */
  // What was tapped shows at once (Tim, Dec 24 2026: "they both lag quite a
  // bit"): each tap is a step in S.ops, laid over the server's last answer
  // here, until an answer asked for after the server took it has come in.
  // A step the server refuses is taken off, and the tile goes back.
  function standing(id){
    let last = S.last[id];
    const pauses = (S.pauses[id] || []).map(p => [...p]);
    const endPause = at => { const cur = pauses[pauses.length - 1]; if(cur && cur[1] > at) cur[1] = at; };
    S.ops.forEach(o => {
      if(o.data.timerId !== id) return;
      if(o.type === 'reset'){ last = Math.max(last || 0, o.at); endPause(o.at); }
      else if(o.type === 'resume') endPause(o.at);
      else if(o.type === 'pause'){
        const cur = pauses[pauses.length - 1];
        if(cur && cur[1] > o.at) cur[1] = o.until; else pauses.push([o.at, o.until]);
      }
    });
    return {last, pauses};
  }
  function hoursOn(d){
    const hr = S.config.hours, py = (d.getDay() + 6) % 7;   // the server counts Monday as 0
    if(hr.closedDays.includes(py)) return null;
    const at = t => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() + mins(t) * MIN; };
    return [at(hr.open), at(hr.lateDays.includes(py) ? hr.closeLate : hr.close)];
  }
  function cycle(t){
    const {last: lastReset, pauses} = standing(t.id), n = now();
    if(!lastReset) return {cls: 'new'};
    const today = hoursOn(new Date(n));
    if(!today || n < today[0] || n >= today[1]) return {cls: 'off'};
    const base = Math.max(lastReset, today[0]);
    if(base >= today[1]) return {cls: 'off'};
    // Time paused before the deadline moves the cycle later by as much.
    let due = base + t.interval * MIN, paused = null;
    const grace = t.grace * MIN;
    for(const [s0, pe] of [...pauses].sort((a, b) => a[0] - b[0])){
      const ps = Math.max(s0, base);
      if(pe <= ps) continue;
      if(ps >= due + grace) break;
      due += pe - ps;
      if(ps <= n && n < pe) paused = [ps, pe];
    }
    if(paused) return {cls: 'paused', due, left: due - paused[1], until: paused[1], rest: paused[1] >= today[1]};
    const left = due - n;
    let cls = 'ok';
    if(left <= 0) cls = -left > t.grace * MIN ? 'missed' : 'late';
    else if(left <= Math.min(5 * MIN, t.interval * MIN * 0.2)) cls = 'soon';
    return {cls, due, left};
  }
  // Who owns a timer right now: today's latest handoff under this Lead Captain, else them.
  function ownerNow(id){
    const date = typeof today !== 'undefined' ? today : new Date().toISOString().slice(0, 10);
    const k = s => String(s || '').trim().toLowerCase();
    let owner = S.lead;
    S.events.forEach(e => {
      const d = e.data || {};
      if(e.type === 'handoff' && d.timerId === id && d.date === date && k(d.lead) === k(S.lead)) owner = d.to || S.lead;
    });
    S.ops.forEach(o => { if(o.type === 'handoff' && o.data.timerId === id) owner = o.data.to || S.lead; });
    return owner;
  }
  // Everyone placed on the FOH set up for the daypart on the floor now.
  function onTheFloor(){
    if(typeof posAssignments === 'undefined' || typeof today === 'undefined') return [];
    const prefix = `foh||${today}||${S.daypart}||`, seen = new Set(), out = [];
    Object.keys(posAssignments).forEach(key => {
      if(!key.startsWith(prefix)) return;
      String(posAssignments[key] || '').split('/').map(n => n.trim()).filter(Boolean).forEach(n => {
        if(!seen.has(n.toLowerCase())){ seen.add(n.toLowerCase()); out.push(n); }
      });
    });
    return out.sort((a, b) => a.localeCompare(b));
  }

  /* ---------- server ---------- */
  async function api(path, opts = {}){
    // A call that never answers gives up, so it can't hold up the taps behind it.
    const stop = typeof AbortController === 'function' ? new AbortController() : null;
    const late = stop && setTimeout(() => stop.abort(), API_WAIT_MS);
    let r;
    try {
      r = await fetch(API + path, {method: opts.method || 'GET', credentials: 'same-origin', cache: 'no-store', signal: stop ? stop.signal : undefined,
        headers: opts.body ? {'Content-Type': 'application/json'} : {}, body: opts.body ? JSON.stringify(opts.body) : undefined});
    } catch (e) { throw new Error(NO_ANSWER); }
    finally { clearTimeout(late); }
    let d = {};
    try { d = await r.json(); } catch (e) {}
    if(!r.ok) throw new Error(d.error || NO_ANSWER);
    return d;
  }
  function take(d){
    S.offset = d.serverTime - Date.now();
    const pending = {};
    Object.keys(countWait).forEach(id => { pending[id] = S.counts[id]; });   // taps not sent yet win
    S.config = d.config; S.counts = Object.assign({}, d.counts || {}, pending); S.last = d.last || {}; S.pauses = d.pauses || {};
    S.me = d.me; S.lead = d.lead || ''; S.daypart = d.daypart || '';
    if(d.full) S.events = d.events;
    else {
      const have = new Set(S.events.map(e => e.id));
      d.events.forEach(e => { if(!have.has(e.id)) S.events.push(e); });
    }
    const cut = now() - 2 * DAY;
    S.events = S.events.filter(e => e.at >= cut);
    S.cursor = d.cursor;
  }
  // Answers can land out of order: one older than what's on screen is dropped.
  let asked = 0, heard = 0;
  async function load(){
    const n = ++asked, known = S.ops.filter(o => o.sent);   // the server had these before this was asked
    try {
      const d = await api('/state' + (S.cursor ? '?since=' + encodeURIComponent(S.cursor) : ''));
      if(n < heard) return;
      heard = n;
      take(d);
      S.ops = S.ops.filter(o => !known.includes(o));
      S.status = 'ready'; S.error = '';
    } catch (e) {
      if(S.status !== 'ready'){ S.status = 'error'; S.error = e.message; }
    }
    if(S.tab === 'now' && !S.sheet) render();
  }
  // One step on screen now, before the server has it.
  function show(type, data, until){
    const op = {type, data, at: now(), until, sent: false};
    S.ops.push(op);
    paintTiles();
    return op;
  }
  function takeBack(op){ S.ops = S.ops.filter(o => o !== op); }
  // Steps go out one at a time, in the order they were tapped, and none is
  // dropped because another is still on its way.
  let line = Promise.resolve();
  function send(type, data, op){
    const sent = line.then(async () => {
      try {
        const d = await api('/events', {method: 'POST', body: {type, data}});
        if(op){ op.sent = true; op.at = d.event.at; if(type === 'pause') op.until = d.event.data.until; }
        const heardIt = load();
        if(!op) await heardIt;                              // nothing on screen for it yet (Setup)
        return d.event;
      } catch (e) {
        if(op){ takeBack(op); paintTiles(); load(); }        // back as it was, then how it really stands
        toast(e.message);
        return null;
      }
    });
    line = sent;
    return sent;
  }

  // Counter taps go out once the tapping stops, so fast taps never get lost.
  const countWait = {};
  function queueCount(id){
    clearTimeout(countWait[id]);
    countWait[id] = setTimeout(() => {
      delete countWait[id];
      api('/events', {method: 'POST', body: {type: 'count', data: {counterId: id, value: S.counts[id] || 0}}}).catch(e => toast(e.message));
    }, 700);
  }

  /* ---------- sound ---------- */
  // The beep is this device's choice. Its switch sits in Manage > Settings
  // under "This device" (Tim, Nov 4 2026: not on the timers page itself).
  const beepToggle = document.getElementById('timersBeepToggle');
  if(beepToggle){
    beepToggle.checked = S.sound;
    beepToggle.addEventListener('change', () => { S.sound = beepToggle.checked; LS.set('sound', S.sound ? '1' : '0'); });
  }
  let audio = null;
  function beep(){
    if(!S.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      [0, 0.25].forEach(off => {
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = 880; o.connect(g); g.connect(audio.destination);
        g.gain.setValueAtTime(0.18, audio.currentTime + off);
        g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + off + 0.2);
        o.start(audio.currentTime + off); o.stop(audio.currentTime + off + 0.22);
      });
    } catch (e) {}
  }

  /* ---------- Now ---------- */
  const STATUS = {ok: 'On track', soon: 'Due soon', late: 'Overdue', missed: 'Missed', off: 'Closed', new: 'Not started', paused: 'Paused'};
  function tileHtml(t, i){
    return `<button type="button" class="tm-tile" data-tm-timer="${h(t.id)}" style="--tm-hue:${COLORS[colorKey(t, i)]}">
      <span class="tm-ring"></span>
      <span class="tm-face"><span class="tm-time"></span><span class="tm-status"></span><span class="tm-rule"></span>
        <span class="tm-name">${h(t.name)}</span><span class="tm-owner"></span></span>
      <span class="tm-badge">${icon(t.icon)}</span>
    </button>`;
  }
  function counterHtml(c){
    return `<div class="tm-counter"><div class="tm-counter-row">
      <button type="button" class="tm-step" data-tm-count="${h(c.id)}" data-d="-1" aria-label="One less ${h(c.name)}">−</button>
      <button type="button" class="tm-count-val" data-tm-set="${h(c.id)}" aria-label="Set ${h(c.name)}">${h(S.counts[c.id] || 0)}</button>
      <button type="button" class="tm-step" data-tm-count="${h(c.id)}" data-d="1" aria-label="One more ${h(c.name)}">+</button>
    </div><div class="tm-counter-name">${h(c.name)}</div></div>`;
  }
  // Full screen (Tim, Oct 28 2026: on the counter iPad the case covers the
  // edges and the hub's header and tabs crowd the timers). On, the page is
  // the timers alone, sized to fit inside a margin the case can't cover,
  // and this device opens straight into it after a reload. The browser's
  // own full screen is asked for too where the iPad allows it.
  const FULL_ICON = {
    on: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    off: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  };
  function fullOn(){ return LS.get('full', '') === '1'; }
  function applyFull(){ document.body.classList.toggle('tm-full', fullOn() && shown()); }
  function setFull(on){
    LS.set('full', on ? '1' : '0');
    const el = document.documentElement, d = document;
    try {
      if(on){ const ask = el.requestFullscreen || el.webkitRequestFullscreen; if(ask && !(d.fullscreenElement || d.webkitFullscreenElement)){ const p = ask.call(el); if(p && p.catch) p.catch(() => {}); } }
      else if(d.fullscreenElement || d.webkitFullscreenElement){ const exit = d.exitFullscreen || d.webkitExitFullscreen; const p = exit && exit.call(d); if(p && p.catch) p.catch(() => {}); }
    } catch (e) {}
    applyFull(); render(); window.scrollTo(0, 0);
  }
  function headHtml(){
    const tabs = [['now', 'Now'], ['stats', 'Scoreboard']].concat(isLead() ? [['setup', 'Setup']] : []);
    const full = fullOn();
    return `<div class="tm-head">
      <div class="tm-lc">
        <span class="tm-lc-k">Lead Captain · ${h(dpShort(S.daypart))}</span>
        <span class="tm-lc-v">${S.lead ? h(S.lead) : 'Not on the set up yet'}</span>
        <span class="tm-lc-sub">Owns every timer unless it's handed off</span>
      </div>
      <div class="tm-seg" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${S.tab === k}" class="${S.tab === k ? 'on' : ''}" data-tm-tab="${k}">${l}</button>`).join('')}</div>
      <button type="button" class="tm-full-btn" data-tm-full aria-pressed="${full}">${full ? FULL_ICON.off : FULL_ICON.on}<span>${full ? 'Exit full screen' : 'Full screen'}</span></button>
    </div>`;
  }
  // Full screen sizes the tiles to the screen (timers.css): how many across
  // (--tm-cols, five at most), how many rows of timers and whether a row of
  // counters sits under them (--tm-rows, --tm-crow), so a row of four timers
  // and the counters fill an iPad on its side (Tim, Nov 4 2026).
  function renderNow(){
    const c = S.config, full = fullOn();
    const cols = Math.max(1, Math.min(5, c.timers.length));
    const timers = c.timers.map((t, i) => tileHtml(t, i)).join(''), counters = c.counters.map(counterHtml).join('');
    // Full screen is one grid, timers then counters, so fitTiles can lay all
    // of them out in whatever rows and columns give the biggest circles.
    return headHtml() + `<div class="tm-now" style="--tm-cols:${cols};--tm-rows:${Math.ceil(c.timers.length / cols)};--tm-crow:${c.counters.length ? 1 : 0}">
      ${full ? `<div class="tm-grid" id="tmGrid" style="--tm-cols:${cols}" data-ids="${h(c.timers.map(t => t.id).join())}">${timers}${counters}</div>` : `
      <div class="tm-grid" id="tmGrid" style="--tm-cols:${cols}" data-ids="${h(c.timers.map(t => t.id).join())}">${timers}</div>
      ${c.counters.length ? `<h3 class="tm-h">Counters</h3><div class="tm-grid tm-grid-c">${counters}</div>` : ''}
      <p class="tm-hint">Tap to pause, tap again to resume. Over time, one tap resets it. Done early? Double tap. Press and hold to say who did it or hand it off.</p>`}</div>`;
  }
  // Full screen (Tim, Nov 4 2026: the iPad's bottom third sat empty): try
  // every number of columns for the timers and counters together and keep the
  // one whose circles come out biggest inside the screen's free area.
  const FIT_GAP = 26, FIT_MIN = 120, FIT_MAX = 520;
  function fitTiles(){
    const now = S.root && S.root.querySelector('.tm-now'), grid = now && now.querySelector('#tmGrid');
    if(!grid || !fullOn() || S.tab !== 'now') return;
    const view = document.getElementById('timersView'), pad = view ? parseFloat(getComputedStyle(view).paddingBottom) || 0 : 0;
    const box = now.getBoundingClientRect(), n = grid.children.length;
    const W = box.width, H = window.innerHeight - box.top - pad;
    if(!n || W < 100 || H < 100) return;
    let best = {size: 0, cols: 1};
    for(let cols = 1; cols <= n; cols++){
      const rows = Math.ceil(n / cols);
      const size = Math.min((W - (cols - 1) * FIT_GAP) / cols, (H - (rows - 1) * FIT_GAP) / rows);
      if(size > best.size + 1) best = {size, cols};
    }
    const size = Math.max(FIT_MIN, Math.min(FIT_MAX, Math.floor(best.size * .97)));       // a little room for the halo
    now.style.setProperty('--tm-size', size + 'px');
    grid.style.gridTemplateColumns = `repeat(${best.cols}, ${size}px)`;
    grid.style.justifyContent = 'center';
    grid.style.gap = FIT_GAP + 'px';
  }
  window.addEventListener('resize', () => { if(shown()) fitTiles(); });
  window.addEventListener('orientationchange', () => setTimeout(() => { if(shown()) fitTiles(); }, 250));
  function paintTiles(){
    const grid = document.getElementById('tmGrid');
    if(!grid || !S.config) return;
    S.config.timers.forEach(t => {
      const el = grid.querySelector(`[data-tm-timer="${CSS.escape(t.id)}"]`);
      if(!el) return;
      const st = cycle(t);
      el.className = 'tm-tile is-' + st.cls + ['is-tapped', 'is-holding'].filter(c => el.classList.contains(c)).map(c => ' ' + c).join('');   // a press or flash isn't cut short
      const time = el.querySelector('.tm-time'), ring = el.querySelector('.tm-ring');
      el.querySelector('.tm-status').textContent = STATUS[st.cls];
      if(st.cls === 'off' || st.cls === 'new'){
        time.textContent = st.cls === 'new' ? 'Tap' : '–';
        time.classList.remove('is-long', 'is-wide');
        ring.style.background = '';
      } else {
        time.textContent = fmtLeft(st.left);
        time.classList.toggle('is-long', Math.abs(st.left) >= 3600000);
        time.classList.toggle('is-wide', time.textContent.length >= 6);      // "+20:05" keeps clear of the badge
        const pct = st.left > 0 ? Math.max(0, Math.min(1, st.left / (t.interval * MIN))) : 1;
        ring.style.background = st.left > 0 ? `conic-gradient(var(--tm-hue) ${pct * 360}deg, var(--tm-track) 0)` : 'var(--tm-hue)';
      }
      if(st.cls === 'paused'){
        ring.style.background = '';
        el.querySelector('.tm-owner').textContent = st.rest ? 'Tap to resume' : `Back at ${fmtTime(st.until)}`;
      } else {
        const o = st.cls === 'off' ? '' : ownerNow(t.id);
        el.querySelector('.tm-owner').textContent = o ? (o === S.lead ? 'LC · ' : '') + first(o) : '';
      }
      const was = S.prevCls[t.id];
      if(st.cls === 'late' && was && !['late', 'missed'].includes(was)) beep();
      S.prevCls[t.id] = st.cls;
    });
  }

  /* ---------- the timer sheet: done, hand off ---------- */
  function openTimer(id){
    const t = S.config.timers.find(x => x.id === id);
    if(!t) return;
    S.sheet = {kind: 'timer', id};
    const st = cycle(t), floor = onTheFloor(), owner = ownerNow(id), signed = S.me && S.me.name;
    const when = st.cls === 'new' ? 'Not started. Done starts its first cycle.'
      : st.cls === 'off' ? 'The store is closed. This only restarts it.'
      : st.cls === 'paused' ? `Paused with ${fmtLeft(st.left)} ${st.left >= 0 ? 'left' : 'over'}. ${st.rest ? 'Off for the rest of today.' : `Back on at ${fmtTime(st.until)}.`}`
      : st.left > 0 ? `Due in ${fmtLeft(st.left)}, on time` : `Overdue by ${fmtLeft(-st.left)}${st.cls === 'missed' ? ', already a miss' : ''}`;
    const handoff = isLead() && st.cls !== 'off' ? `
      <div class="tm-sheet-sec">
        <div class="tm-k">Owner</div>
        <div class="tm-owner-line">${h(owner || 'Nobody yet')}${owner && owner === S.lead ? ' <span class="tm-tag">Lead Captain</span>' : ''}</div>
        ${floor.length ? `<div class="tm-k">Hand it to someone on the floor</div>
          <div class="tm-chips">${floor.filter(n => n !== S.lead).map(n => `<button type="button" class="tm-chip ${n === owner ? 'on' : ''}" data-tm-handoff="${h(n)}">${h(n)}</button>`).join('')}</div>`
          : `<p class="tm-note">Nobody's on the ${h(dpShort(S.daypart))} set up yet.</p>`}
        ${owner && owner !== S.lead ? `<button type="button" class="tm-btn ghost" data-tm-handoff="">Take it back</button>` : ''}
      </div>` : '';
    const who = signed
      ? `<button type="button" class="tm-btn red big" data-tm-done="${h(S.me.name)}">${icon('clock', 'tm-ic-sm')} Done, ${h(first(S.me.name))}</button>`
      : `<div class="tm-k">Who did it?</div>
         ${floor.length ? `<div class="tm-chips">${floor.map(n => `<button type="button" class="tm-chip" data-tm-done="${h(n)}">${h(n)}</button>`).join('')}</div>` : ''}
         <div class="tm-row"><input class="tm-input" id="tmName" maxlength="40" placeholder="Or type your name" autocomplete="off">
         <button type="button" class="tm-btn red" data-tm-done-typed>Done</button></div>`;
    // Pause (Tim, Oct 28 2026): always for a set time, so a timer is never
    // left off and forgotten; a tap on the paused tile brings it back sooner.
    const pause = st.cls === 'paused' ? `
      <div class="tm-sheet-sec"><button type="button" class="tm-btn ghost big" data-tm-resume>${PAUSE_ICON.play} Resume now</button></div>`
      : ['ok', 'soon', 'late'].includes(st.cls) ? `
      <div class="tm-sheet-sec">
        <div class="tm-k">Pause it</div>
        <div class="tm-chips">${PAUSE_FOR.map(([k, l]) => `<button type="button" class="tm-chip" data-tm-pause="${k}">${PAUSE_ICON.pause} ${l}</button>`).join('')}</div>
        <p class="tm-note">The clock stops and nothing counts as missed. It comes back on by itself, or tap it.</p>
      </div>` : '';
    drawSheet(`<div class="tm-sheet-head">${icon(t.icon, 'tm-ic-lg')}<div><h2>${h(t.name)}</h2><p>${h(when)}</p></div></div>
      ${who}${pause}${handoff}
      <button type="button" class="tm-btn ghost" data-tm-close>Cancel</button>`);
  }
  // A counter's number, typed (Dec 24 2026: it was the browser's own box).
  function openCount(id){
    const c = S.config.counters.find(x => x.id === id);
    if(!c) return;
    S.sheet = {kind: 'count', id};
    drawSheet(`<div class="tm-sheet-head"><div><h2>${h(c.name)}</h2><p>How many so far?</p></div></div>
      <input class="tm-input tm-count-in" id="tmCount" type="number" inputmode="numeric" min="0" step="1" value="${h(S.counts[id] || 0)}" aria-label="${h(c.name)} count">
      <button type="button" class="tm-btn red big" data-tm-count-save>Set the count</button>
      <button type="button" class="tm-btn ghost" data-tm-close>Cancel</button>`);
    const el = document.getElementById('tmCount');
    el.focus(); el.select();
  }
  function saveCount(){
    const id = S.sheet && S.sheet.id, el = document.getElementById('tmCount'), v = el ? el.value.trim() : '';
    if(v === '' || isNaN(+v)){ if(el) el.focus(); return; }
    S.counts[id] = Math.max(0, Math.round(+v));
    closeSheet();
    queueCount(id);
  }
  function drawSheet(inner){
    if(!S.layer){ S.layer = document.createElement('div'); S.layer.className = 'tm-layer'; document.body.appendChild(S.layer); }
    S.layer.innerHTML = `<div class="tm-scrim" data-tm-close></div><div class="tm-sheet" role="dialog" aria-modal="true">${inner}</div>`;
    S.layer.hidden = false;
  }
  function closeSheet(){ S.sheet = null; if(S.layer) S.layer.hidden = true; render(); }
  async function resetTimer(id, name, op){
    const data = op ? op.data : {timerId: id, name: name || ''};
    const ev = await send('reset', data, op || show('reset', data));
    if(!ev) return;
    const d = ev.data, thanks = ev.by ? ` Thanks, ${first(ev.by)}!` : '';
    toast(d.status === 'ontime' ? `${d.timerName}: on time.${thanks}`
      : d.status === 'late' ? `${d.timerName}: ${d.lateMin} min late, inside the grace`
      : d.status === 'missed' ? `${d.timerName}: picked up.${thanks} Counted as a miss.` : `${d.timerName} restarted`);
  }
  const PAUSE_FOR = [['15', '15 min'], ['30', '30 min'], ['60', '1 hour'], ['rest', 'Rest of today']];
  const PAUSE_ICON = {
    pause: '<svg class="tm-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 5v14M15 5v14"/></svg>',
    play: '<svg class="tm-ic-sm" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg>',
  };
  function sheetName(){
    if(S.me && S.me.name) return S.me.name;
    const el = document.getElementById('tmName');
    return el ? el.value.trim() : '';
  }
  // Set the moment the tile shows it; the server's own time replaces it.
  function pauseData(id, how){ return Object.assign({timerId: id, name: sheetName()}, how === 'rest' ? {rest: true} : {minutes: Number(how)}); }
  function pauseEnds(how){ const close = hoursOn(new Date(now()))[1]; return how === 'rest' ? close : Math.min(close, now() + Number(how) * MIN); }
  async function pauseTimer(id, how, op){
    const data = op ? op.data : pauseData(id, how);
    const step = op || show('pause', data, pauseEnds(how));
    if(S.sheet) closeSheet();
    const ev = await send('pause', data, step);
    if(ev) toast(`${ev.data.timerName} paused${ev.data.rest ? '. Tap to resume.' : ` until ${fmtTime(ev.data.until)}`}`);
  }
  async function resumeTimer(id, op){
    const data = op ? op.data : {timerId: id, name: sheetName()};
    const step = op || show('resume', data);
    if(S.sheet) closeSheet();
    const ev = await send('resume', data, step);
    if(!ev) return;
    const t = S.config.timers.find(x => x.id === id), st = t ? cycle(t) : null;
    toast(`${ev.data.timerName} is back on${st && st.left > 0 ? `, ${fmtLeft(st.left)} left` : ''}`);
  }
  function done(name){
    const id = S.sheet && S.sheet.id;
    closeSheet();
    resetTimer(id, name);
  }
  // Tim, Oct 28 2026: one tap pauses (and a tap on a paused timer resumes
  // it), a quick double tap resets it when it's done early, and press and
  // hold opens the sheet: who did it, the handoff, a pause for a set time. A
  // tap pause lasts until it's tapped again or the store closes. A timer that
  // hasn't started starts on a tap. One that's over its time, overdue or
  // already a miss, resets on one tap (Tim, Dec 25 2026: "One tap should
  // pause it or reset it if it's over time"), sent at once; a second tap out
  // of habit is let go, or it would pause the cycle that just started.
  // Whoever is signed in is named, otherwise nobody is. The tile answers the
  // first tap at once (Dec 24 2026); only sending it waits to see whether a
  // second tap makes it a reset, which takes the first one's step back.
  const HOLD_MS = 550, DOUBLE_MS = 320, SETTLE_MS = 700;
  let hold = null, tapWait = null, justReset = null;
  function flash(id){
    const el = document.querySelector(`#tmGrid [data-tm-timer="${CSS.escape(id)}"]`);
    if(el){ el.classList.remove('is-tapped'); void el.offsetWidth; el.classList.add('is-tapped'); setTimeout(() => el.classList.remove('is-tapped'), 600); }
  }
  function quickReset(id){ flash(id); resetTimer(id, S.me && S.me.name ? S.me.name : ''); }
  function singleTap(id){
    const t = S.config.timers.find(x => x.id === id);
    const st = t ? cycle(t) : {cls: 'off'};
    if(st.cls === 'paused'){ const op = show('resume', {timerId: id, name: sheetName()}); return {op, go: () => resumeTimer(id, op)}; }
    if(['ok', 'soon'].includes(st.cls)){ const op = show('pause', pauseData(id, 'rest'), pauseEnds('rest')); return {op, go: () => pauseTimer(id, 'rest', op)}; }
    if(st.cls === 'new'){ const op = show('reset', {timerId: id, name: S.me && S.me.name ? S.me.name : ''}); return {op, go: () => resetTimer(id, '', op)}; }
    return {op: null, go: () => toast('The store is closed. Double tap to restart it.')};
  }
  function overTime(id){ const t = S.config.timers.find(x => x.id === id); return !!t && ['late', 'missed'].includes(cycle(t).cls); }
  function tapTimer(id){
    if(tapWait && tapWait.id === id){ clearTimeout(tapWait.timer); if(tapWait.op) takeBack(tapWait.op); tapWait = null; quickReset(id); return; }
    if(tapWait){ clearTimeout(tapWait.timer); const other = tapWait; tapWait = null; other.go(); }
    if(justReset && justReset.id === id && Date.now() - justReset.at < SETTLE_MS) return;
    if(overTime(id)){ justReset = {id, at: Date.now()}; quickReset(id); return; }
    const {op, go} = singleTap(id);
    flash(id);
    tapWait = {id, op, go, timer: setTimeout(() => { tapWait = null; go(); }, DOUBLE_MS)};
  }
  // `hold` lives until the click that follows the press: a press that opened
  // the sheet (fired) or slid off (moved) isn't a tap.
  function holdStart(e){
    const el = e.target.closest('[data-tm-timer]');
    if(!el || (e.button !== undefined && e.button !== 0)) return;
    if(hold) clearTimeout(hold.timer);
    el.classList.add('is-holding');
    const h0 = hold = {el, id: el.dataset.tmTimer, x: e.clientX, y: e.clientY, fired: false, moved: false,
      timer: setTimeout(() => { h0.fired = true; el.classList.remove('is-holding'); openTimer(h0.id); }, HOLD_MS)};
  }
  function holdMove(e){
    if(hold && !hold.fired && !hold.moved && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 12){ hold.moved = true; holdEnd(); }
  }
  function holdEnd(){ if(hold){ clearTimeout(hold.timer); hold.el.classList.remove('is-holding'); } }

  /* ---------- Scoreboard ---------- */
  function cyclesOf(events){
    const map = new Map();
    events.forEach(e => {
      const d = e.data || {};
      if(e.type === 'miss'){
        const k = d.timerId + '|' + d.due;
        if(!map.has(k)) map.set(k, {timer: d.timerName, due: d.due, status: 'missed', lateMin: null, lead: d.lead, owner: d.owner, daypart: d.daypart, by: ''});
      } else if(e.type === 'reset' && d.due && ['ontime', 'late', 'missed'].includes(d.status)){
        map.set(d.timerId + '|' + d.due, {timer: d.timerName, due: d.due, status: d.status, lateMin: d.lateMin, lead: d.lead, owner: d.owner, daypart: d.daypart, by: e.by, at: e.at});
      }
    });
    return [...map.values()];
  }
  // Every pause and how long it really lasted (to its time, a resume or a reset).
  function pausesOf(events){
    const out = [], open = {};
    [...events].sort((a, b) => a.at - b.at).forEach(e => {
      const d = e.data || {}, cur = open[d.timerId];
      if(['pause', 'resume', 'reset'].includes(e.type) && cur && cur.end > e.at){ cur.end = e.at; delete open[d.timerId]; }
      if(e.type === 'pause'){ const p = {timer: d.timerName, at: e.at, end: d.until, by: e.by, rest: !!d.rest}; out.push(p); open[d.timerId] = p; }
    });
    return out.map(p => Object.assign(p, {mins: Math.max(0, Math.round((Math.min(p.end, now()) - p.at) / MIN))}));
  }
  function agg(list){
    const n = list.length, on = list.filter(c => c.status === 'ontime').length, late = list.filter(c => c.status === 'late').length;
    const miss = n - on - late, lates = list.filter(c => c.lateMin > 0);
    return {n, on, late, miss, onPct: n ? on / n * 100 : 0, score: n ? (on * 100 + late * 60) / n : 0,
      avgLate: lates.length ? lates.reduce((a, c) => a + c.lateMin, 0) / lates.length : 0};
  }
  const tone = s => s >= 85 ? 'ok' : s >= 65 ? 'warn' : 'bad';
  function table(list, keyOf, label, ranked, emptyText){
    const groups = {};
    list.forEach(c => { const k = keyOf(c); if(k) (groups[k] = groups[k] || []).push(c); });
    const rows = Object.entries(groups).map(([k, v]) => ({k, ...agg(v)})).sort((a, b) => b.score - a.score || b.n - a.n);
    if(!rows.length) return `<p class="tm-empty">${h(emptyText || 'Nothing in this range yet.')}</p>`;
    return `<div class="tm-table-wrap"><table class="tm-table full"><thead><tr><th>${h(label)}</th><th class="n">Cycles</th><th class="n">On time</th><th class="n">Late</th><th class="n">Missed</th><th class="n">Avg late</th><th>Score</th></tr></thead><tbody>${
      rows.map((r, i) => `<tr><td>${ranked ? `<span class="tm-rank r${i + 1}">${i + 1}</span>` : ''}<b>${h(r.k)}</b></td>
        <td class="n">${r.n}</td><td class="n">${Math.round(r.onPct)}%</td><td class="n">${r.late}</td><td class="n">${r.miss}</td>
        <td class="n">${r.avgLate ? r.avgLate.toFixed(1) + 'm' : '–'}</td>
        <td><span class="tm-bar"><i class="${tone(r.score)}" style="width:${r.score}%"></i></span><b class="tm-score">${Math.round(r.score)}</b></td></tr>`).join('')
    }</tbody></table></div>`;
  }
  function pickupTable(list){
    const groups = {};
    list.filter(c => c.by).forEach(c => (groups[c.by] = groups[c.by] || []).push(c));
    const rows = Object.entries(groups).map(([k, v]) => ({k, n: v.length, on: v.filter(c => c.status === 'ontime').length, saves: v.filter(c => c.status !== 'ontime').length})).sort((a, b) => b.n - a.n);
    if(!rows.length) return '<p class="tm-empty">No resets in this range yet.</p>';
    return `<div class="tm-table-wrap"><table class="tm-table"><thead><tr><th>Name</th><th class="n">Resets</th><th class="n">On time</th><th class="n">Late pickups</th></tr></thead><tbody>${
      rows.map((r, i) => `<tr><td><span class="tm-rank r${i + 1}">${i + 1}</span><b>${h(r.k)}</b></td><td class="n">${r.n}</td><td class="n">${Math.round(r.on / r.n * 100)}%</td><td class="n">${r.saves}</td></tr>`).join('')
    }</tbody></table></div><p class="tm-note">A late pickup is someone stepping up on an overdue timer. The miss still counts against the owner, not them.</p>`;
  }
  async function loadStats(){
    const days = S.range === 'today' ? 1 : Number(S.range);
    if(S.statsFor === S.range && S.stats) return;
    S.stats = null; render();
    try {
      const d = await api('/state?days=' + days);
      let ev = d.events;
      if(S.range === 'today'){ const t0 = new Date(now()); t0.setHours(0, 0, 0, 0); ev = ev.filter(e => (e.data && (e.data.due || 0)) >= t0.getTime()); }
      S.stats = cyclesOf(ev); S.statsFor = S.range;
      const day0 = new Date(now()).setHours(0, 0, 0, 0);
      S.statsPauses = pausesOf(d.events).filter(p => S.range !== 'today' || p.at >= day0);
    } catch (e) { S.stats = []; S.statsPauses = []; toast(e.message); }
    render();
  }
  function renderStats(){
    const top = headHtml() + `<div class="tm-seg tm-range">${[['today', 'Today'], ['7', '7 days'], ['30', '30 days']].map(([k, l]) =>
      `<button type="button" class="${S.range === k ? 'on' : ''}" data-tm-range="${k}">${l}</button>`).join('')}</div>`;
    if(!S.stats) return top + '<p class="tm-empty">Adding it up…</p>';
    const list = S.stats, a = agg(list);
    const handed = list.filter(c => c.owner && c.owner !== c.lead);
    const recent = [...list].sort((x, y) => y.due - x.due).slice(0, 15);
    return top + `
      <div class="tm-kpis">
        <div class="tm-kpi"><span>Score</span><b class="${a.n ? tone(a.score) : ''}">${a.n ? Math.round(a.score) : '–'}</b></div>
        <div class="tm-kpi"><span>On time</span><b>${a.n ? Math.round(a.onPct) + '%' : '–'}</b></div>
        <div class="tm-kpi"><span>Cycles</span><b>${a.n}</b></div>
        <div class="tm-kpi"><span>Late</span><b>${a.late}</b></div>
        <div class="tm-kpi"><span>Missed</span><b class="${a.miss ? 'bad' : ''}">${a.miss}</b></div>
        <div class="tm-kpi"><span>Avg late</span><b>${a.avgLate ? a.avgLate.toFixed(1) + 'm' : '–'}</b></div>
      </div>
      <p class="tm-note">Score: on time 100, late inside the grace 60, missed 0.</p>
      <section class="tm-card"><h3>Lead Captains</h3>${table(list, c => c.lead, 'Lead Captain', true, 'No cycles with a Lead Captain on the set up yet.')}</section>
      <section class="tm-card"><h3>Dayparts</h3>${table(list, c => dpShort(c.daypart), 'Daypart', true)}</section>
      <section class="tm-card"><h3>Handed off</h3><p class="tm-note">Cycles a Lead Captain handed to someone, and how they went.</p>${table(handed, c => c.owner, 'Owner', true, 'No handoffs in this range.')}</section>
      <section class="tm-card"><h3>Who reset them</h3>${pickupTable(list)}</section>
      <section class="tm-card"><h3>Timers</h3>${table(list, c => c.timer, 'Timer', false)}</section>
      <section class="tm-card"><h3>Paused</h3><p class="tm-note">Paused time doesn't count toward a cycle, so here's who paused what and for how long.</p>${(S.statsPauses || []).length ? `<div class="tm-table-wrap"><table class="tm-table"><thead><tr><th>Timer</th><th>When</th><th>For</th><th>By</th></tr></thead><tbody>${
        [...S.statsPauses].sort((x, y) => y.at - x.at).slice(0, 15).map(p => `<tr><td>${h(p.timer)}</td><td>${h(fmtDay(p.at))} ${h(fmtTime(p.at))}</td><td>${p.mins} min${p.rest ? ' (rest of day)' : ''}</td><td>${h(p.by || '–')}</td></tr>`).join('')
      }</tbody></table></div>` : '<p class="tm-empty">No pauses in this range.</p>'}</section>
      <section class="tm-card"><h3>Recent</h3>${recent.length ? `<div class="tm-table-wrap"><table class="tm-table tm-rows"><thead><tr><th>Timer</th><th>Due</th><th>Owner</th><th>Reset by</th><th>Result</th></tr></thead><tbody>${
        recent.map(c => `<tr><td>${h(c.timer)}</td><td>${h(fmtDay(c.due))} ${h(fmtTime(c.due))}</td><td data-l="Owner:">${h(c.owner || '–')}</td><td data-l="Reset by:">${h(c.by || '–')}</td>
          <td><span class="tm-pill ${c.status}">${c.status === 'ontime' ? 'On time' : c.status === 'late' ? `Late ${c.lateMin}m` : c.by ? `Missed, +${c.lateMin}m` : 'Missed'}</span></td></tr>`).join('')
      }</tbody></table></div>` : '<p class="tm-empty">Nothing yet.</p>'}</section>`;
  }

  /* ---------- Setup ---------- */
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  function renderSetup(){
    if(!isLead()) { S.tab = 'now'; return renderNow(); }
    const c = S.draft || (S.draft = JSON.parse(JSON.stringify(S.config)));
    c.timers.forEach((t, i) => { t.color = colorKey(t, i); });
    const iconSel = (v, i) => `<div class="tm-swatches tm-icons" role="radiogroup" aria-label="Icon for ${h(c.timers[i].name)}">${Object.keys(ICONS).map(k => `<button type="button" class="tm-icb${k === v ? ' on' : ''}" data-tm-icon="${k}" data-i="${i}" role="radio" aria-checked="${k === v}" aria-label="${ICON_NAMES[k]}">${icon(k, 'tm-ic-sm')}</button>`).join('')}</div>`;
    const days = key => DAYS.map((d, i) => `<button type="button" class="tm-day${c.hours[key].includes(i) ? ' on' : ''}" data-tm-day="${key}" data-i="${i}" aria-pressed="${c.hours[key].includes(i)}">${d}</button>`).join('');
    return headHtml() + `
      <section class="tm-card"><h3>Timers</h3>
        <div class="tm-set tm-set-head"><span></span><span>Name</span><span>Every (min)</span><span>Grace (min)</span><span></span></div>
        ${c.timers.map((t, i) => `<div class="tm-set">
          <button type="button" class="tm-set-ic" style="color:${COLORS[colorKey(t, i)]}" data-tm-icons="${i}" aria-expanded="${S.iconsFor === i}" aria-label="Change the icon for ${h(t.name)}">${icon(t.icon, 'tm-ic-sm')}</button>
          <input class="tm-input" data-tm-f="name" data-i="${i}" value="${h(t.name)}" maxlength="40">
          <input class="tm-input" type="number" min="5" data-tm-f="interval" data-i="${i}" value="${t.interval}">
          <input class="tm-input" type="number" min="0" data-tm-f="grace" data-i="${i}" value="${t.grace}">
          <button type="button" class="tm-x" data-tm-del="timers" data-i="${i}" aria-label="Remove ${h(t.name)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          ${S.iconsFor === i ? iconSel(t.icon, i) : ''}
          <div class="tm-swatches" role="radiogroup" aria-label="Color for ${h(t.name)}">${COLOR_NAMES.map(k => `<button type="button" class="tm-sw${k === colorKey(t, i) ? ' on' : ''}" style="--sw:${COLORS[k]}" data-tm-color="${k}" data-i="${i}" role="radio" aria-checked="${k === colorKey(t, i)}" aria-label="${k}"></button>`).join('')}</div></div>`).join('')}
        <button type="button" class="tm-btn ghost" data-tm-add="timers">Add a timer</button>
        <p class="tm-note"><b>Color</b> is the timer's ring on the tablet. <b>Every</b> is how often it has to be done. <b>Grace</b> is how long it can sit overdue before it's a miss.</p>
      </section>
      <section class="tm-card"><h3>Counters</h3>
        ${c.counters.map((x, i) => `<div class="tm-set tm-set-c"><input class="tm-input" data-tm-c="name" data-i="${i}" value="${h(x.name)}" maxlength="30">
          <button type="button" class="tm-x" data-tm-del="counters" data-i="${i}" aria-label="Remove ${h(x.name)}"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>`).join('')}
        <button type="button" class="tm-btn ghost" data-tm-add="counters">Add a counter</button>
      </section>
      <section class="tm-card"><h3>Store hours</h3>
        <div class="tm-hours">
          <label>Open <input class="tm-input" type="time" data-tm-h="open" value="${h(c.hours.open)}"></label>
          <label>Close <input class="tm-input" type="time" data-tm-h="close" value="${h(c.hours.close)}"></label>
          <label>Late close <input class="tm-input" type="time" data-tm-h="closeLate" value="${h(c.hours.closeLate)}"></label>
        </div>
        <div class="tm-days"><span class="tm-k">Late close on</span>${days('lateDays')}</div>
        <div class="tm-days"><span class="tm-k">Closed on</span>${days('closedDays')}</div>
        <p class="tm-note">Timers rest outside these hours. Each day every timer starts fresh at opening.</p>
      </section>
      <div class="tm-row"><button type="button" class="tm-btn red" data-tm-save>Save for everyone</button><button type="button" class="tm-btn ghost" data-tm-discard>Discard changes</button></div>`;
  }

  /* ---------- render ---------- */
  function render(){
    if(!S.root) return;
    if(S.status === 'loading'){ S.root.innerHTML = '<p class="tm-empty">Loading the timers…</p>'; return; }
    if(S.status === 'error'){ S.root.innerHTML = `<p class="tm-empty">${h(S.error)} <button type="button" class="tm-btn ghost" data-tm-retry>Try again</button></p>`; return; }
    const html = S.tab === 'stats' ? renderStats() : S.tab === 'setup' ? renderSetup() : renderNow();
    // The same timers as on screen are repainted, not rebuilt: a tile swapped
    // under a finger loses the tap.
    if(S.tab !== 'now' || html !== S.drawn || !S.root.querySelector('#tmGrid')) S.root.innerHTML = html;
    S.drawn = S.tab === 'now' ? html : '';
    if(S.tab === 'now'){ paintTiles(); fitTiles(); }
  }

  /* ---------- events ---------- */
  function onClick(e){
    const el = e.target.closest('button,[data-tm-close]');
    if(!el) return;
    const d = el.dataset;
    if(d.tmFull !== undefined){ setFull(!fullOn()); return; }
    if(d.tmRetry !== undefined){ S.status = 'loading'; render(); load(); }
    else if(d.tmTab){ S.tab = d.tmTab; S.draft = null; render(); if(S.tab === 'stats') loadStats(); }
    else if(d.tmRange){ S.range = d.tmRange; LS.set('range', S.range); loadStats(); }
    else if(d.tmTimer){
      const press = hold; hold = null;
      if(press && press.id === d.tmTimer && (press.fired || press.moved)) return;   // opened the sheet, or slid off: not a tap
      tapTimer(d.tmTimer);
    }
    else if(d.tmCount){
      const id = d.tmCount, v = Math.max(0, (S.counts[id] || 0) + Number(d.d));
      S.counts[id] = v; render(); queueCount(id);
    }
    else if(d.tmSet) openCount(d.tmSet);
    else if(d.tmCountSave !== undefined) saveCount();
    else if(d.tmClose !== undefined) closeSheet();
    else if(d.tmDone !== undefined) done(d.tmDone);
    else if(d.tmDoneTyped !== undefined){
      const n = (document.getElementById('tmName') || {}).value || '';
      if(!n.trim()){ toast('Type your name first'); return; }
      done(n.trim());
    }
    else if(d.tmPause) pauseTimer(S.sheet.id, d.tmPause);
    else if(d.tmResume !== undefined) resumeTimer(S.sheet.id);
    else if(d.tmHandoff !== undefined){
      const id = S.sheet.id, to = d.tmHandoff;
      const data = {timerId: id, to}, op = show('handoff', data);
      openTimer(id);
      send('handoff', data, op).then(ev => {
        if(ev) toast(to ? `${first(to)} owns it now` : 'It’s back with the Lead Captain');
        else if(S.sheet && S.sheet.kind === 'timer' && S.sheet.id === id) openTimer(id);
      });
    }
    else if(d.tmAdd){
      const c = S.draft;
      if(d.tmAdd === 'timers') c.timers.push({id: '', name: 'New timer', icon: 'clock', interval: 60, grace: 10, color: COLOR_NAMES[c.timers.length % COLOR_NAMES.length]});
      else c.counters.push({id: '', name: 'New counter'});
      render();
    }
    else if(d.tmColor){ S.draft.timers[+d.i].color = d.tmColor; render(); }
    else if(d.tmIcons){ S.iconsFor = S.iconsFor === +d.tmIcons ? null : +d.tmIcons; render(); }
    else if(d.tmIcon){ S.draft.timers[+d.i].icon = d.tmIcon; S.iconsFor = null; render(); }
    else if(d.tmDay){
      const list = S.draft.hours[d.tmDay], v = +d.i;
      S.draft.hours[d.tmDay] = list.includes(v) ? list.filter(x => x !== v) : [...list, v].sort();
      render();
    }
    else if(d.tmDel){ S.iconsFor = null; S.draft[d.tmDel].splice(+d.i, 1); render(); }
    else if(d.tmDiscard !== undefined){ S.draft = null; render(); }
    else if(d.tmSave !== undefined){
      const c = S.draft;
      c.timers.forEach(t => { if(!t.id) t.id = t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20) + '-' + Math.random().toString(36).slice(2, 5); });
      c.counters.forEach(t => { if(!t.id) t.id = t.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 20) + '-' + Math.random().toString(36).slice(2, 5); });
      send('config', c).then(ev => { if(ev){ S.draft = null; toast('Timers saved for everyone'); render(); } });
    }
  }
  function onChange(e){
    const el = e.target, d = el.dataset;
    if(!S.draft) return;
    if(d.tmF){ const t = S.draft.timers[+d.i]; t[d.tmF] = ['interval', 'grace'].includes(d.tmF) ? Number(el.value) || 0 : el.value; }
    else if(d.tmC) S.draft.counters[+d.i].name = el.value;
    else if(d.tmH) S.draft.hours[d.tmH] = el.value;
  }

  function mount(){
    S.root = document.getElementById('timersRoot');
    if(!S.root || S.mounted) return;
    S.mounted = true;
    S.root.addEventListener('click', onClick);
    S.root.addEventListener('change', onChange);
    S.root.addEventListener('pointerdown', holdStart);
    S.root.addEventListener('pointermove', holdMove);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => S.root.addEventListener(t, holdEnd));
    S.root.addEventListener('contextmenu', e => {           // a right click, or a long press the browser reports
      const el = e.target.closest('[data-tm-timer]');
      if(!el) return;
      e.preventDefault();
      if(!(hold && hold.fired)){ holdEnd(); hold = {fired: true, moved: false, el, id: el.dataset.tmTimer}; openTimer(el.dataset.tmTimer); }
    });
    document.addEventListener('click', e => { if(S.layer && !S.layer.hidden && S.layer.contains(e.target)) onClick(e); });
    document.addEventListener('keydown', e => {
      if(e.key === 'Escape' && S.sheet) closeSheet();
      if(e.key === 'Enter' && e.target && e.target.id === 'tmName'){ const n = e.target.value.trim(); if(n) done(n); }
      if(e.key === 'Enter' && e.target && e.target.id === 'tmCount') saveCount();
    });
  }
  function shown(){ const v = document.getElementById('timersView'); return !!(v && v.classList.contains('active')); }

  // navigation.js: the view opened.
  window.tmActivate = function(){
    mount();
    applyFull();
    render();
    load();
    clearInterval(S.poll); clearInterval(S.tick);
    S.poll = setInterval(() => { if(!shown()){ clearInterval(S.poll); clearInterval(S.tick); applyFull(); return; } if(!document.hidden) load(); }, POLL_MS);
    S.tick = setInterval(() => { if(shown() && S.tab === 'now' && S.status === 'ready') paintTiles(); }, 1000);
  };
  // navigation.js, on every view change: full screen is the Timers page's only.
  window.tmFullSync = applyFull;
  // A device left in full screen opens on the timers again after a reload.
  if(fullOn()) window.addEventListener('load', () => setTimeout(() => { if(typeof launchShowTab === 'function' && !shown()) launchShowTab('timers'); }, 400));
  // Home's Right Now card (right-now.js): where each timer stands, without opening the page.
  async function peek(){
    take(await api('/state' + (S.cursor ? '?since=' + encodeURIComponent(S.cursor) : '')));
    S.status = 'ready'; S.error = '';
    return S.config.timers.map(t => Object.assign({id: t.id, name: t.name}, cycle(t)));
  }
  window.TimersPage = {S, cycle, cyclesOf, pausesOf, agg, ownerNow, onTheFloor, peek};
})();
