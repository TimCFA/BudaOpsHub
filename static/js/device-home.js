// ===== A STORE DEVICE GOES BACK TO ITS PAGE (Tim, Dec 14 2026) =====
// "Store iPads each have a designated purpose and should remain on their
// intended page ad infinitum (timers iPad should always be on timers)."
// "Store devices should return to their intended page after two minutes
// idling. Waste iPad theoretically should go back to the waste logging
// screen, etc."
//
// A shared store device (Manage → Team and sign-in → Shared store devices)
// has a page of its own, picked there (app.py DEVICE_PAGES, sent as
// `devicePage` with who is signed in). The device opens on it, and after two
// minutes with no tap, key or scroll on another page it goes back: any
// sheet left open is closed first. Never while someone is signed in on it
// by name (a lead filling Set Ups on the kitchen iPad): the server takes it
// back to the device after ten minutes, and then this does the rest. A
// phone, a signed-in person and a device with no page are never moved.
// Tests: tests/test_device_home.py.

const DH_IDLE_MS = 2 * 60 * 1000;
const DH_TICK_MS = 5000;
let dhLast = Date.now();
let dhOpened = false;       // the device has been put on its page once this load

function dhPage(){
  if(typeof siIdentity === 'undefined' || !siIdentity.known || !siIdentity.device) return '';
  if(typeof siSignedIn === 'function' && siSignedIn()) return '';
  return siIdentity.devicePage || '';
}
function dhView(){
  const v = document.querySelector('.view.active');
  return v ? v.id.replace(/View$/, '') : '';
}
function dhGo(page){
  // Whatever was left open goes: a question nobody answered, a sheet.
  if(typeof cfDone === 'function') cfDone(false);
  document.querySelectorAll('.overlay.active').forEach(o => o.classList.remove('active'));
  if(typeof launchShowTab === 'function') launchShowTab(page);
  window.scrollTo(0, 0);
}
function dhTick(now){
  const page = dhPage();
  if(!page || document.hidden) return false;
  if(dhView() === page){ dhOpened = true; return false; }
  // On its page from the start, not Home; after that only once it sits idle.
  if(dhOpened && (now || Date.now()) - dhLast < DH_IDLE_MS) return false;
  dhOpened = true;
  dhLast = now || Date.now();   // a page it can't open is tried again in two minutes, not every tick
  dhGo(page);
  return true;
}
['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll'].forEach(t =>
  document.addEventListener(t, () => { dhLast = Date.now(); }, {capture: true, passive: true}));
setInterval(dhTick, DH_TICK_MS);
// Sooner at a load, so the device isn't left on Home for five seconds first.
[600, 1500, 3000].forEach(ms => setTimeout(dhTick, ms));
