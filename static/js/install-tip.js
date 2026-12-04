// "Add to Home Screen" tip (Tim, Dec 3 2026: he picked "Home screen app" to
// stop Chrome's toolbar fighting the bottom tab bar). In Chrome or Safari on an
// iPhone the browser's own toolbars float over the bottom of the page and tell
// the page nothing, so the bar was covered on a scroll up, dragged by
// pull-to-reload, or left a white strip when the hub guessed. Opened from the
// home screen the hub runs full screen (manifest.json, display standalone):
// no browser bars at all, and the reload button in the header stands in for
// pull-to-reload (storage.js). So, once per phone, a card says how. Got it
// hides it for good on that phone; it never shows in the app itself, on an
// iPad (Safari there keeps its toolbar at the top) or on a computer.
(function(){
  const KEY = 'hubInstallTipSeen';
  function ua(){ return navigator.userAgent || ''; }
  function itWanted(){
    const u = ua();
    if(!/iPhone|iPod/.test(u)) return false;
    if(navigator.standalone === true) return false;
    if(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) return false;
    try{ if(localStorage.getItem(KEY)) return false; }catch(e){ return false; }
    return true;
  }
  const SHARE = '<svg class="itip-share" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M8 7l4-4 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function itShow(){
    if(!itWanted() || document.getElementById('installTip')) return;
    const chrome = /CriOS\//.test(ua());
    const step = chrome
      ? 'Tap Share in the address bar, then Add to Home Screen.'
      : 'Tap Share at the bottom of Safari, then Add to Home Screen.';
    const tip = document.createElement('div');
    tip.id = 'installTip';
    tip.className = 'itip';
    tip.setAttribute('role', 'dialog');
    tip.setAttribute('aria-label', 'Add Ops Hub to your Home Screen');
    tip.innerHTML = `<div class="itip-ic">${SHARE}</div>`
      + `<div class="itip-body"><div class="itip-title">Add Ops Hub to your Home Screen${esLine('Add Ops Hub to your Home Screen')}</div>`
      + `<div class="itip-text">It opens full screen, with nothing covering the tabs.${esLine('It opens full screen, with nothing covering the tabs.')}</div>`
      + `<div class="itip-text">${step}${esLine(step)}</div></div>`
      + `<button type="button" class="itip-ok">Got it${esLine('Got it')}</button>`;
    tip.querySelector('.itip-ok').addEventListener('click', () => {
      try{ localStorage.setItem(KEY, String(Date.now())); }catch(e){}
      tip.remove();
    });
    document.body.appendChild(tip);
  }
  // After the first seconds of a load (Home is drawn first; tests/test_first_load.py).
  function later(){ setTimeout(itShow, 4000); }
  if(document.readyState === 'complete') later();
  else window.addEventListener('load', later);
})();
