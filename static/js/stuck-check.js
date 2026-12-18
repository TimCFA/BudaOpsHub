// ===== STUCK-PAGE CHECK (Tim, Dec 8 2026) =====
// Tim's iPad (the Home screen app) twice stopped taking taps while it still
// scrolled, first on Manage → Levelset, then on Profiles, and only closing
// the app brought it back. It couldn't be made to happen anywhere else, so
// the page now watches for it and tells Manage → Health what it saw:
//  - taps: a tap on a button that never turns into a click, three in a row.
//    The page then shows "Taps aren't getting through" with a Reload that
//    works from the touch itself, not a click, so it still answers.
//  - notouch: the page scrolls but no touch has reached it (iPadOS stopped
//    handing the page its touches).
//  - stall: the page's own code was busy for seconds (it couldn't answer a
//    tap until it was done).
//  - onscreen: last time, the page ended while it was on screen without
//    being put away or reloaded (it froze for good and the app was closed).
//  - error: a script error, with where it happened.
//  - partial: the page didn't load whole. A file of the hub's failed or came
//    back as an error page (a deploy restarting the server mid-load: Dec 8
//    2026, 9:20 AM, the bare page and a frozen Profiles), the styles never
//    applied, or a script the taps need isn't there. The page reloads itself
//    once (not again within 3 minutes), else says so with a Reload.
// No names: the page, the device, what was under the finger. Loaded first,
// on its own, so it works even when a later script breaks.
(function(){
  'use strict';
  const KEY = 'cfaBudaStuck';
  const TAP_WAIT_MS = 900;          // a tap's click comes within this
  const DEAD_TAPS = 3;              // taps in a row with no click
  const STALL_MS = 4000;            // the page's code busy this long
  const MAX_SENT = 6;               // reports from one load at most
  const touchy = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  let sent = 0, lastClick = 0, lastTouch = 0, lastWheel = 0, deadTaps = 0, deadFirstAt = 0;
  let quietScrolls = 0, quietFirstAt = 0, scrollTimer = null, rescueShown = false;
  const errors = [];

  function view(){
    const v = document.querySelector('.view.active');
    const id = v && v.id ? v.id.replace(/View$/, '').replace(/[^a-z]/gi, '').toLowerCase() : '';
    const tab = typeof manageCurrentTab === 'function' && id === 'manage' ? manageCurrentTab() : '';
    return (location.pathname + (location.hash || '')).slice(0, 60) + (id ? ` (${id}${tab ? ' ' + tab : ''})` : '');
  }
  function describe(el){
    if(!el || !el.tagName) return '';
    const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    let s = el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (cls ? '.' + cls : '');
    const st = getComputedStyle(el);
    if(st.position === 'fixed' || st.position === 'absolute') s += ` [${st.position} z${st.zIndex} op${st.opacity}]`;
    return s.slice(0, 120);
  }
  // What is on top where the finger was, the middle of the screen and the bar.
  function onTop(x, y){
    const pts = [['tap', x, y], ['middle', innerWidth / 2, innerHeight / 2], ['bar', innerWidth * 0.1, innerHeight - 30]];
    return pts.filter(p => p[1] != null).map(([k, px, py]) => `${k}: ${describe(document.elementFromPoint(px, py)) || 'nothing'}`).join(' | ').slice(0, 400);
  }
  function device(){
    const ua = navigator.userAgent;
    const os = (ua.match(/OS (\d+)[._](\d+)/) || [])[0] || '';
    const ver = (ua.match(/Version\/([\d.]+)/) || [])[1] || '';
    const kind = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : 'computer';
    const app = navigator.standalone === true || !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    return `${kind}${app ? ' app' : ' browser'}${ver ? ' · Safari ' + ver : os ? ' · ' + os.replace('_', '.') : ''}`.slice(0, 80);
  }
  function report(kind, extra){
    if(sent >= MAX_SENT) return;
    sent++;
    const vv = window.visualViewport;
    const body = Object.assign({
      kind, view: view(), device: device(),
      size: `${innerWidth}x${innerHeight}${vv ? ` vv ${Math.round(vv.width)}x${Math.round(vv.height)}+${Math.round(vv.offsetTop)}` : ''}`,
      build: typeof stateBuild !== 'undefined' && stateBuild ? String(stateBuild).slice(0, 20) : '',
      up: Math.round(performance.now() / 1000),
      role: typeof hhRole === 'function' ? hhRole() : 'none',
      errors: errors.slice(-3),
    }, extra || {});
    try{
      const json = JSON.stringify(body);
      const base = typeof API_BASE !== 'undefined' ? API_BASE : '';
      fetch(`${base}/api/health/stuck`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: json, keepalive: true}).catch(() => {});
    }catch(e){ /* a report is never worth an error */ }
  }

  // ----- Taps that never become clicks -----
  const TAPPABLE = 'button, a[href], [role="button"], [role="switch"], [role="tab"], input, select, textarea, label, summary, [data-bnav], [data-manage-go]';
  let start = null;
  document.addEventListener('touchstart', e => {
    lastTouch = Date.now();
    quietScrolls = 0;
    const t = e.touches[0];
    start = e.touches.length === 1 && t ? {x: t.clientX, y: t.clientY, at: lastTouch} : null;
  }, {capture: true, passive: true});
  // A finger still moving or just lifted counts too: a long drag's momentum
  // scroll used to read as "no touch" once its touchstart was 3 s old.
  document.addEventListener('touchmove', () => { lastTouch = Date.now(); }, {capture: true, passive: true});
  document.addEventListener('touchend', e => {
    lastTouch = Date.now();
    const t = e.changedTouches[0], s = start;
    start = null;
    if(!s || !t || Date.now() - s.at > 600 || Math.hypot(t.clientX - s.x, t.clientY - s.y) > 10) return;   // a scroll or a hold
    const target = e.target && e.target.closest ? e.target.closest(TAPPABLE) : null;
    if(!target || target.disabled) return;
    if(rescueShown && e.target.closest('#stuckRescue')) return;
    const at = Date.now(), x = t.clientX, y = t.clientY;
    setTimeout(() => {
      if(lastClick >= at) return;
      if(!deadTaps) deadFirstAt = at;
      deadTaps++;
      if(deadTaps >= DEAD_TAPS && at - deadFirstAt < 60000){
        report('taps', {n: deadTaps, at: describe(target), top: onTop(x, y)});
        remember({taps: deadTaps});
        rescue();
        deadTaps = 0;
      }
    }, TAP_WAIT_MS);
  }, {capture: true, passive: true});
  document.addEventListener('click', () => { lastClick = Date.now(); deadTaps = 0; }, true);
  document.addEventListener('wheel', () => { lastWheel = Date.now(); }, {capture: true, passive: true});
  document.addEventListener('keydown', () => { lastClick = Date.now(); }, true);

  // ----- Scrolling with no touch behind it -----
  // A finger scroll always starts with a touch. Five scrolls in a row with
  // none (and no mouse wheel) means the touches aren't reaching the page.
  if(touchy) window.addEventListener('scroll', () => {
    if(scrollTimer) return;
    scrollTimer = setTimeout(() => { scrollTimer = null; }, 700);
    const now = Date.now();
    if(now - lastTouch < 3000 || now - lastWheel < 3000) { quietScrolls = 0; return; }
    if(!quietScrolls) quietFirstAt = now;
    quietScrolls++;
    if(quietScrolls === 5 && now - quietFirstAt > 4000){
      report('notouch', {n: quietScrolls, top: onTop(null, null), ago: Math.round((now - lastTouch) / 1000)});
      remember({notouch: 1});
    }
  }, {capture: true, passive: true});

  // ----- The page's code busy for seconds -----
  // Measured on the page's own clock (performance.now), which stops while
  // the phone sleeps or the app sits in the background; the wall clock
  // doesn't. A phone locked on Set Ups and picked up 40 minutes later used
  // to count as "busy for 40 minutes" (Dec 17 2026: nearly every such note;
  // iOS often wakes the page's timer before it says the page is visible
  // again). A gap the page's clock didn't see is a sleep, never a freeze.
  const ASLEEP_SLACK_MS = 1500;     // wall clock ahead of the page's by more: it slept
  const STALL_MAX_MS = 120000;      // longer than this, the phone was put away
  let beat = Date.now(), beatPerf = performance.now(), hiddenAt = 0;
  function rebeat(){ beat = Date.now(); beatPerf = performance.now(); }
  setInterval(() => {
    const now = Date.now(), nowPerf = performance.now();
    const gap = nowPerf - beatPerf, wall = now - beat, since = beat;
    rebeat();
    const slept = wall - gap > ASLEEP_SLACK_MS || hiddenAt > since;   // its clock missed it, or it was put away meanwhile
    if(gap > STALL_MS && gap < STALL_MAX_MS && !slept && document.visibilityState === 'visible'){
      report('stall', {ms: Math.round(gap), clock: 'awake', ago: lastTouch ? Math.round((now - lastTouch) / 1000) : undefined});
    }
    remember();
  }, 1000);
  document.addEventListener('visibilitychange', () => {
    if(document.visibilityState === 'hidden'){ hiddenAt = Date.now(); remember({away: 1}); }
    else { hiddenAt = Date.now(); rebeat(); remember({away: 0}); }
  });
  // Put away and back without a visibility change: back from the browser's
  // page cache, or the page frozen and resumed (Chrome's page lifecycle).
  window.addEventListener('pageshow', e => { if(e.persisted){ hiddenAt = Date.now(); rebeat(); } });
  window.addEventListener('focus', () => { hiddenAt = Date.now(); rebeat(); });
  document.addEventListener('freeze', () => { hiddenAt = Date.now(); });
  document.addEventListener('resume', () => { hiddenAt = Date.now(); rebeat(); });
  window.addEventListener('pagehide', () => remember({away: 1}));

  // ----- Ended on screen last time -----
  // Kept on the device every second: where it was and whether it was put
  // away. A page that last said "on screen" and never "put away" froze (or
  // the app was closed while it showed); the next load says so.
  let mem = {};
  function remember(change){
    try{
      if(change) Object.assign(mem, change);
      mem.beat = Date.now();
      mem.view = view();
      localStorage.setItem(KEY, JSON.stringify(mem));
    }catch(e){ /* private browsing */ }
  }
  try{
    const prev = JSON.parse(localStorage.getItem(KEY) || 'null');
    if(prev && !prev.away && prev.beat && Date.now() - prev.beat < 6 * 3600 * 1000 && (prev.taps || prev.notouch)){
      // Only after a page we already saw in trouble: a phone that runs out
      // of battery or is closed from the switcher isn't news.
      setTimeout(() => report('onscreen', {at: String(prev.view || '').slice(0, 80), ago: Math.round((Date.now() - prev.beat) / 1000), n: prev.taps || 0}), 8000);
    }
  }catch(e){ /* nothing kept */ }
  remember({away: 0, taps: 0, notouch: 0});

  // ----- Script errors -----
  window.addEventListener('error', e => {
    if(!e || !e.message) return;
    const where = e.filename ? `${String(e.filename).split('/').pop()}:${e.lineno}` : '';
    const line = `${e.message}${where ? ' @ ' + where : ''}`.slice(0, 160);
    errors.push(line);
    if(errors.length === 1 || errors.length === 4) report('error', {at: line});
  });
  window.addEventListener('unhandledrejection', e => {
    const r = e && e.reason;
    const msg = r && r.message ? r.message : String(r || '');
    if(/abort|network|fetch|load failed/i.test(msg)) return;   // a dropped connection isn't a bug
    errors.push(('promise: ' + msg).slice(0, 160));
  });

  // ----- A page that didn't load whole -----
  // hubLoadFails is filled by the small script at the top of the page,
  // which also reloads by itself if this file is the one that didn't come.
  const AUTO_KEY = 'cfaBudaAutoReload';
  function missing(){
    const out = (window.hubLoadFails || []).slice(0, 6);
    try{
      if(!getComputedStyle(document.documentElement).getPropertyValue('--cfa-bg').trim()) out.push('styles');
    }catch(e){ /* nothing to read */ }
    ['activateView', 'launchShowTab', 'stateRerender', 'saveState'].forEach(f => { if(typeof window[f] !== 'function') out.push(f + '()'); });
    return out;
  }
  function checkWhole(){
    const gone = missing();
    if(!gone.length) return;
    let last = 0;
    try{ last = +sessionStorage.getItem(AUTO_KEY) || 0; }catch(e){ /* no session store */ }
    const again = Date.now() - last < 180000;
    report('partial', {at: gone.join(', ').slice(0, 200), n: again ? 2 : 1});
    if(!again){
      try{ sessionStorage.setItem(AUTO_KEY, String(Date.now())); }catch(e){ /* reload anyway */ }
      setTimeout(() => location.reload(), 400);   // a moment for the note to go
    } else rescue('Part of the hub didn’t load.', 'Parte del hub no cargó.');
  }
  if(document.readyState === 'complete') setTimeout(checkWhole, 1500);
  else window.addEventListener('load', () => setTimeout(checkWhole, 1500));

  // ----- The way out -----
  // Answers the touch itself, so it works when clicks don't.
  function rescue(en, es){
    if(rescueShown || !document.body) return;
    rescueShown = true;
    const bar = document.createElement('div');
    bar.id = 'stuckRescue';
    bar.className = 'stuck-rescue';
    bar.setAttribute('role', 'alert');
    bar.innerHTML = `<span>${en || 'Taps aren’t getting through.'} <i>${es || 'Los toques no responden.'}</i></span><button type="button">Reload</button>`;
    const go = e => { if(e) e.preventDefault(); try{ location.reload(); }catch(err){ /* nothing more to try */ } };
    const btn = bar.querySelector('button');
    btn.addEventListener('touchend', go, {passive: false});
    btn.addEventListener('pointerup', go);
    btn.addEventListener('click', go);
    document.body.appendChild(bar);
  }
  window.stuckCheck = {report, rescue};
})();
