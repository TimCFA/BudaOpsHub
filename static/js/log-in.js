// ===== THE LOG IN PAGE (Tim, Dec 19 2026: "Can we create log in page?"; of
// three mock-ups he picked A, "Own page, number pad"; project files,
// `login-page/`) =====
// Someone with no sign-in on this device lands on a page of its own, not a
// sheet over Home: the store's mark, "Welcome to Ops Hub", and the clock-in
// PIN on a number pad, like a phone's lock screen (no keyboard over half the
// screen, one hand). A team PIN is six digits, so the sixth goes in by
// itself; the manager and director PINs can be any length, so Keyboard
// (the pad's left key) swaps to the box with its own Sign in. A computer
// opens on the box beside the day's quote on navy, with Google beside it
// (directors and the Admin Team sign in there).
//
// Who sees it: a device with nobody signed in by name, no manager session
// and not a shared store device (those keep their page: device-home.js).
// With Require sign-in on it is the first thing on every load, and closing
// it is no way round anything (the server sends such a phone nothing but
// the open pages), so it has no Not now; Our Why and Training Guides are at
// its foot. With it off it comes once a day, as the sheet did, with Not now.
// Never under View as. The badge's "Sign in" and a change that needs a
// sign-in open it too; someone already signed in (a Team Lead's PIN for a
// change, Who's signed in, Sign out) keeps the sheet (sign-in.js).
// Signing in is the sheet's own call (`/api/manager/login`, acSignedIn), so
// nothing new is asked of the server. English, the kitchen's Spanish under
// the few words on it (whoever holds a signed-out phone may be the
// kitchen's).

const LG_PIN_LEN = 6;         // a team PIN (app.py TEAM_PIN_RE): goes in by itself
const LG_MAX = 12;            // the most the pad takes for a longer PIN
const LG_WAIT_MS = 20000;     // no answer by then: say so, never "Checking…" for good
const LG_NO_ANSWER = 'Couldn’t reach the hub. Wait a moment, then try again.';
let lgPin = '';
let lgBusy = false;
let lgReason = '';
// Too many wrong PINs: {at, until, code} (sign_in_guard.py; Dec 24 2026), kept
// through a reload so the code stays in sight while someone finds a director.
const LG_LOCK_KEY = 'cfaBudaLoginLock';
let lgLock = (() => { try{ const l = JSON.parse(sessionStorage.getItem(LG_LOCK_KEY)); return l && l.code && l.until * 1000 > Date.now() ? l : null; }catch(e){ return null; } })();
function lgSetLock(l){
  lgLock = l;
  try{ if(l) sessionStorage.setItem(LG_LOCK_KEY, JSON.stringify(l)); else sessionStorage.removeItem(LG_LOCK_KEY); }catch(e){ /* private mode */ }
}
let lgBox = false;            // the box in place of the pad (Keyboard, or a computer)
let lgGoogle = false;         // "Director? Sign in with Google" tapped on a phone
let lgShake = 0;

// A touch screen gets the pad; a computer the box (the same test as the bar).
function lgTouch(){
  return typeof window !== 'undefined' && !!window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches;
}
function lgSignedOut(){
  if(typeof siIdentity === 'undefined') return false;
  if(siIdentity.name || siIdentity.device) return false;
  if(typeof launchManager !== 'undefined' && launchManager) return false;
  return true;
}
// Closing it changes nothing a locked-out phone can see: no Not now then.
function lgMayClose(){ return !(typeof hubLockedOut === 'function' && hubLockedOut()); }
function lgShown(){ const p = document.getElementById('lgPage'); return !!(p && p.classList.contains('active')); }

function lgOpen(reason){
  if(typeof vaActive === 'function' && vaActive()) return false;
  if(!lgSignedOut()) return false;
  const page = document.getElementById('lgPage');
  if(!page) return false;
  lgReason = reason || '';
  lgPin = ''; lgBusy = false; lgGoogle = false;
  lgBox = !lgTouch();
  page.classList.add('active');
  page.setAttribute('aria-hidden', 'false');
  document.documentElement.classList.add('lg-open');
  lgDraw();
  // The cursor in the box on a computer only: on a phone it would bring the
  // keyboard up over the pad.
  if(lgBox){ const pin = document.getElementById('lgPinBox'); if(pin) setTimeout(() => pin.focus(), 50); }
  return true;
}
function lgClose(){
  const page = document.getElementById('lgPage');
  if(page){ page.classList.remove('active'); page.setAttribute('aria-hidden', 'true'); }
  document.documentElement.classList.remove('lg-open');
  lgPin = ''; lgReason = ''; lgGoogle = false;
}

const LG_ICON_BACK = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1z"/><path d="M17 9l-5 6M12 9l5 6"/></svg>';
const LG_ICON_KEYS = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/></svg>';

function lgEs(en, ...args){ return typeof esText === 'function' ? esSpan(esText(en, ...args), true) : ''; }
// Locked out for more than a minute: until when, and the code a director or
// the Admin Team finds this phone by (Manage → Team and sign-in).
function lgLockHtml(){
  return `<div class="lg-lock" role="alert">
      <p class="lg-lock-h">Too many wrong PINs</p>
      <p>Try again ${escapeHtml(lgLock.at)}.${lgEs('Too many wrong PINs. Try again', lgLock.at)}</p>
      <p class="lg-code">${escapeHtml(lgLock.code)}</p>
      <p>To get in sooner, show a director or the Admin Team this code.${lgEs('To get in sooner, show a director or the Admin Team this code.')}</p>
      <button type="button" class="btn btn-primary lg-go" data-lg-retry>Try again</button>
    </div>`;
}

function lgDotsHtml(){
  const n = Math.max(LG_PIN_LEN, lgPin.length);
  let dots = '';
  for(let i = 0; i < n; i++) dots += `<span class="lg-dot${i < lgPin.length ? ' is-on' : ''}"></span>`;
  return `<div class="lg-dots${lgBusy ? ' is-busy' : ''}${lgShake ? ' is-wrong' : ''}" aria-hidden="true">${dots}</div>
    <p class="lg-sr" role="status">${lgBusy ? 'Checking…' : `${lgPin.length} of ${LG_PIN_LEN} digits`}</p>`;
}
function lgPadHtml(){
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(d => `<button type="button" class="lg-key" data-lg-key="${d}">${d}</button>`).join('');
  return `<div class="lg-pad" role="group" aria-label="Number pad">${keys}
      <button type="button" class="lg-key is-quiet" data-lg-keyboard aria-label="Type it on the keyboard instead">${LG_ICON_KEYS}<small>Keyboard</small></button>
      <button type="button" class="lg-key" data-lg-key="0">0</button>
      <button type="button" class="lg-key is-quiet" data-lg-back aria-label="Delete the last digit"${lgPin ? '' : ' disabled'}>${LG_ICON_BACK}</button>
    </div>`;
}
function lgBoxHtml(){
  return `<form class="lg-form" data-lg-form>
      <label for="lgPinBox">Clock-in PIN</label>
      <input id="lgPinBox" type="password" inputmode="numeric" maxlength="${LG_MAX}" autocomplete="off" enterkeyhint="go">
      <button type="submit" class="btn btn-primary lg-go" ${lgBusy ? 'disabled' : ''}>${lgBusy ? 'Checking…' : 'Sign in'}</button>
      ${lgTouch() ? '<button type="button" class="ld-link lg-swap" data-lg-pad>Use the number pad</button>' : ''}
    </form>`;
}
function lgGoogleHtml(){
  if(typeof acGoogleClientId === 'undefined' || !acGoogleClientId) return '';
  // On a computer it's there from the start (directors are most of who
  // signs in there); on a phone once asked, so Google's script loads only then.
  if(lgTouch() && !lgGoogle) return '<button type="button" class="ld-link lg-link" data-lg-google>Director? Sign in with Google</button>';
  return `<div class="ac-or lg-or"><span>or</span></div><div id="lgGoogleBtn" class="ac-google lg-google"></div><p class="lg-hint">Directors and the Admin Team: your Google account.</p>`;
}
function lgQuoteHtml(){
  if(typeof homeQuoteCurrent !== 'function' || typeof homeQuotes === 'undefined' || !homeQuotes.length) return '';
  const q = homeQuoteCurrent();
  return `<figure class="lg-quote"><blockquote>${escapeHtml(q.text)}</blockquote>
      <figcaption>${escapeHtml(q.author)}${q.source ? ` · ${escapeHtml(q.source)}` : ''}</figcaption></figure>`;
}

function lgDraw(){
  const body = document.getElementById('lgBody');
  if(!body) return;
  const side = document.getElementById('lgSide');
  if(side) side.innerHTML = `<div class="lg-brand"><img src="/static/icons/icon-192.png" alt="" width="40" height="40"><span>Ops Hub Buda</span></div>${lgQuoteHtml()}`;
  body.innerHTML = `
    <div class="lg-head">
      <img class="lg-mark" src="/static/icons/icon-192.png" alt="" width="64" height="64">
      <h2 id="lgTitle">Welcome to Ops Hub</h2>
      ${lgLock ? '' : `<p class="lg-sub">Type your clock-in PIN${lgEs('Type your clock-in PIN')}</p>`}
    </div>
    ${lgReason ? `<p class="lg-reason" role="alert">${escapeHtml(lgReason)}</p>` : ''}
    ${lgLock ? lgLockHtml() : lgBox ? lgBoxHtml() : `${lgDotsHtml()}${lgPadHtml()}`}
    <div class="lg-foot">
      ${lgGoogleHtml()}
      ${lgLock ? '' : `<p class="lg-help">Not working? Ask a director or the Admin Team.${lgEs('Not working? Ask a director or the Admin Team.')}</p>`}
      <nav class="lg-open" aria-label="Open to everyone"><button type="button" class="ld-link" data-lg-go="ourwhy">Our Why</button><span aria-hidden="true">·</span><button type="button" class="ld-link" data-lg-go="guides">Training Guides</button></nav>
      ${lgMayClose() ? '<button type="button" class="ld-link lg-later" data-lg-close>Not now</button>' : ''}
    </div>`;
  if(document.getElementById('lgGoogleBtn') && typeof acMountGoogle === 'function') acMountGoogle();
}
// Only the dots and the delete key change as digits go in: the pad stays
// put under the finger.
function lgDrawDots(){
  const dots = document.querySelector('#lgBody .lg-dots');
  if(!dots){ lgDraw(); return; }
  const sr = dots.nextElementSibling;
  const box = document.createElement('div');
  box.innerHTML = lgDotsHtml();
  dots.replaceWith(box.firstElementChild);
  if(sr && sr.classList.contains('lg-sr')) sr.replaceWith(box.lastElementChild);
  const back = document.querySelector('#lgBody [data-lg-back]');
  if(back) back.disabled = !lgPin;
}

async function lgSignIn(pin){
  if(lgBusy) return;
  lgBusy = true; lgReason = '';
  if(lgBox) lgDraw(); else lgDrawDots();
  let ok = false;
  const wait = new AbortController();
  const timer = setTimeout(() => wait.abort(), LG_WAIT_MS);
  try{
    const res = await fetch(`${API_BASE}/api/manager/login`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({pin}), signal: wait.signal});
    const data = await res.json().catch(() => ({}));
    if(!res.ok){
      // Only a 401 is a wrong PIN: a server restarting (a deploy) isn't one,
      // and telling someone it is sends them off for a new PIN.
      if(res.status === 429 && data.code) lgSetLock({at: data.at, until: data.until, code: data.code});
      else lgReason = data.paused || res.status === 429 ? (data.error || 'Too many tries. Wait a minute, then try again.')
        : res.status === 401 ? 'That PIN didn’t work. Try again.' : LG_NO_ANSWER;
    }else{
      // Stay on the page their address opened (acSignedIn's `stay`).
      clearTimeout(timer);
      await acSignedIn(Object.assign({via: 'pin'}, data), true);
      ok = true;
    }
  }catch(err){
    lgReason = LG_NO_ANSWER;
  }finally{
    clearTimeout(timer);
    lgBusy = false;
  }
  // A phone that was locked out is loading the hub again as them
  // (acSignedIn): this page stays up until it does, not a flash of locked Home.
  if(ok){ if(!(typeof hubLockedByServer !== 'undefined' && hubLockedByServer)) lgClose(); return; }
  lgPin = '';
  lgShake++;
  lgDraw();
  setTimeout(() => { lgShake = 0; const d = document.querySelector('#lgBody .lg-dots'); if(d) d.classList.remove('is-wrong'); }, 400);
  if(lgBox){ const box = document.getElementById('lgPinBox'); if(box && !lgTouch()) box.focus(); }
}

function lgType(d){
  if(lgBusy || lgLock || lgPin.length >= LG_MAX) return;
  lgPin += d;
  if(lgReason){ lgReason = ''; lgDraw(); } else lgDrawDots();
  if(lgPin.length === LG_PIN_LEN) lgSignIn(lgPin);
}

document.addEventListener('click', e => {
  if(!e.target.closest('#lgPage')) return;
  const key = e.target.closest('[data-lg-key]');
  if(key){ lgType(key.dataset.lgKey); return; }
  if(e.target.closest('[data-lg-back]')){ if(!lgBusy){ lgPin = lgPin.slice(0, -1); lgDrawDots(); } return; }
  if(e.target.closest('[data-lg-keyboard]')){ lgBox = true; lgPin = ''; lgDraw(); const b = document.getElementById('lgPinBox'); if(b) b.focus(); return; }
  if(e.target.closest('[data-lg-pad]')){ lgBox = false; lgDraw(); return; }
  if(e.target.closest('[data-lg-retry]')){ lgSetLock(null); lgDraw(); return; }
  if(e.target.closest('[data-lg-google]')){ lgGoogle = true; lgDraw(); return; }
  if(e.target.closest('[data-lg-close]')){ lgClose(); return; }
  const go = e.target.closest('[data-lg-go]');
  if(go){ lgClose(); if(typeof launchShowTab === 'function') launchShowTab(go.dataset.lgGo); }
});
document.addEventListener('submit', e => {
  if(!e.target.closest('[data-lg-form]')) return;
  e.preventDefault();
  const box = document.getElementById('lgPinBox');
  const pin = ((box || {}).value || '').trim();
  if(lgBusy) return;
  if(!pin){ lgReason = 'Type your clock-in PIN first, then tap Sign in.'; lgDraw(); return; }
  lgSignIn(pin);
});
// A computer's own keys on the pad: digits, delete, and Escape for Not now.
document.addEventListener('keydown', e => {
  if(!lgShown() || e.metaKey || e.ctrlKey || e.altKey) return;
  if(e.key === 'Escape' && lgMayClose()){ lgClose(); return; }
  if(lgBox || lgLock) return;
  if(/^[0-9]$/.test(e.key)){ e.preventDefault(); lgType(e.key); }
  else if(e.key === 'Backspace' && !lgBusy){ e.preventDefault(); lgPin = lgPin.slice(0, -1); lgDrawDots(); }
});

// The sign-in can be known before this file has run (the status check
// starts in the first group of scripts): open it now if it should be open,
// in place of the sheet the fallback showed.
(function lgCatchUp(){
  if(typeof siIdentity === 'undefined' || !siIdentity.known || !lgSignedOut() || lgShown()) return;
  const sheet = document.getElementById('siSheet');
  if(sheet && sheet.classList.contains('active') && typeof siClose === 'function'){ siClose(); lgOpen(); return; }
  if(typeof hubLockedOut === 'function' && hubLockedOut()) lgOpen();
})();
