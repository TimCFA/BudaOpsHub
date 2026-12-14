// ===== ONE WAY TO CONFIRM (Tim, Dec 13 2026) =====
// From the outside design review he said yes to ("B. One way to confirm"):
// every "Are you sure?" in the hub asks on the hub's own sheet, never the
// browser's grey confirm() box, which looks different on an iPhone, an iPad
// and a computer, can't carry the kitchen's Spanish and only says OK.
//
//   if(!(await hubConfirm({title: 'Delete this note?', ok: 'Delete', danger: true}))) return;
//
// title    the question, short ("Delete this note?")
// body     what happens, in a sentence ("It can't be undone.")
// ok       the button's own verb ("Delete", "Remove", "Replace"), never "OK"
// cancel   the way out ("Keep it"; "Cancel" when not given)
// danger   true for something that can't be undone: the button is red, and
//          Cancel has the focus, so Enter never deletes by accident
// es       {title, body, ok, cancel}: the kitchen's Spanish, given only on
//          its side; a plain Cancel brings its own
//
// Resolves true for the button, false for Cancel, a tap outside, Escape, or
// another sheet asking over it. The call site waits on it (an async handler),
// so nothing changes until the person answers. Look: "One way to confirm" in
// theme-cfa.css (prefix `cf`). Tests: tests/test_confirm_sheet.py, which also
// fails if a confirm() comes back.

let cfOpen = null;   // {el, resolve, back}

function cfEsc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
}

function cfDone(answer){
  const o = cfOpen;
  if(!o) return;
  cfOpen = null;
  o.el.remove();
  document.removeEventListener('keydown', cfKey, true);
  try{ if(o.back && o.back.focus && document.contains(o.back)) o.back.focus({preventScroll: true}); }catch(e){}
  o.resolve(!!answer);
}

function cfKey(e){
  if(!cfOpen) return;
  if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); cfDone(false); return; }
  if(e.key === 'Tab'){
    // Keep the focus on the sheet's two buttons.
    const btns = [...cfOpen.el.querySelectorAll('button')];
    const i = btns.indexOf(document.activeElement);
    e.preventDefault();
    btns[(i + (e.shiftKey ? btns.length - 1 : 1)) % btns.length].focus();
  }
}

function hubConfirm(opts){
  if(typeof opts === 'string') opts = {title: opts};
  opts = opts || {};
  if(cfOpen) cfDone(false);
  const es = opts.es || null;
  const esLineOf = t => t ? `<span class="cf-es" lang="es">${cfEsc(t)}</span>` : '';
  const cancelEs = !es ? '' : es.cancel != null ? es.cancel : (!opts.cancel && typeof esText === 'function' ? esText('Cancel') : '');
  const el = document.createElement('div');
  el.className = 'cf-scrim';
  el.innerHTML = `<div class="cf-sheet${opts.danger ? ' is-danger' : ''}" role="alertdialog" aria-modal="true" aria-labelledby="cfTitle"${opts.body ? ' aria-describedby="cfBody"' : ''}>
    <h2 class="cf-title" id="cfTitle">${cfEsc(opts.title || 'Are you sure?')}${esLineOf(es && es.title)}</h2>
    ${opts.body ? `<p class="cf-body" id="cfBody">${cfEsc(opts.body)}${esLineOf(es && es.body)}</p>` : ''}
    <div class="cf-btns">
      <button type="button" class="cf-btn cf-cancel" data-cf="0">${cfEsc(opts.cancel || 'Cancel')}${esLineOf(cancelEs)}</button>
      <button type="button" class="cf-btn cf-ok" data-cf="1">${cfEsc(opts.ok || 'Yes')}${esLineOf(es && es.ok)}</button>
    </div>
  </div>`;
  return new Promise(resolve => {
    cfOpen = {el, resolve, back: document.activeElement};
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-cf]');
      if(b) cfDone(b.dataset.cf === '1');
      else if(e.target === el) cfDone(false);
    });
    document.addEventListener('keydown', cfKey, true);
    document.body.appendChild(el);
    const first = el.querySelector(opts.danger ? '.cf-cancel' : '.cf-ok');
    try{ first.focus({preventScroll: true}); }catch(e){}
  });
}
window.hubConfirm = hubConfirm;
