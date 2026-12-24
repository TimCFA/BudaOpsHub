// The Certification Review's pass (Tim, Dec 17 2026: "if the eval ends with
// a score of 2.5 or better, checks yes to all the required items like
// mastery of all positions, completed pathway ... and then select ready to
// proceed then it sends to the admin team a notification of sorts that
// someone passed their certification eval and now needs to have a few items
// changed ie their pay rate for the following pay period"). Prefix `crt`.
//
// The server decides the pass when the review is sent (forms_api.cert_result)
// and keeps the Admin Team's changes on the ticket (CERT_TODO). Here:
//   - the card on the ticket in Forms → Inbox: passed or not, and each change
//     to tick (forms.js ticketExtra); the last tick moves the ticket to Done;
//   - one row on Needs you while one waits (crtNeedsYou), and its count on
//     Admin (bottom-nav.js ADMIN): never Home;
// both read `certs` on /api/home/lines (home-lines.js hlGet), the Admin Team's.
const CRT_LEVEL = {cert_member: 'Certified Team Member', cert_trainer: 'Certified Trainer', cert_lead: 'Certified Team Lead', cert_director: 'Certified Director'};
const crtDone = new Set();
const CRT_CHECK = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>';   // ticked off on this device since Home's lines were read

function crtEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function crtWaiting(){
  const d = typeof hlGet === 'function' ? hlGet() : null;
  const list = d && Array.isArray(d.certs) ? d.certs : [];
  return list.filter(c => !crtDone.has(c.id));
}
window.crtWaiting = crtWaiting;

// Open one review in Forms → Inbox, or the Inbox.
function crtOpen(id){
  if(typeof fmMode !== 'undefined') fmMode = 'inbox';
  if(typeof launchShowTab === 'function') launchShowTab('forms');
  if(id && typeof fmInbox !== 'undefined' && fmInbox && fmInbox.open) fmInbox.open('certification', id);
}

function crtNeedsYou(){
  const w = crtWaiting();
  if(!w.length) return [];
  const names = w.slice(0, 3).map(c => c.name || 'Someone').join(', ') + (w.length > 3 ? ` and ${w.length - 3} more` : '');
  return [{now: false, label: 'Certifications', what: `${w.length === 1 ? (w[0].name || 'Someone') + ' passed' : w.length + ' people passed'} their certification`,
           meta: `${w.length === 1 ? (CRT_LEVEL[w[0].level] || 'Certified') + ' · ' : names + ' · '}pay rate for the next pay period`,
           go: 'forms', open: () => crtOpen(w.length === 1 ? w[0].id : '')}];
}
window.crtNeedsYou = crtNeedsYou;

// The messages the Admin Team sends (Tim, Dec 23 2026: "communicating to the
// team member when their pay rate change will take affect, communicating to
// the team a celebratory message"). The hub sends nothing itself: they are
// written here to copy into wherever the team hears from us. The pay start
// is the date on their pay rate marked Certified (`payStarts`), never the
// rate; the announcement names no score.
function crtDay(iso){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString('en-US', {weekday: 'long', month: 'long', day: 'numeric'}) : '';
}
function crtMessages(values, payStarts){
  const v = values || {};
  const name = String(v.employee || '').trim() || 'our teammate';
  const first = name.split(/\s+/)[0];
  const lvl = CRT_LEVEL[v.level] || 'certified';
  const a = /^[aeiou]/i.test(lvl) ? 'an' : 'a';
  const when = crtDay(payStarts) ? `on ${crtDay(payStarts)}` : 'with the next pay period';
  return {
    tell: `Hi ${first}! Congratulations on becoming ${a} ${lvl}. Your new pay rate starts ${when}. Thank you for all your hard work!`,
    announce: `Please join us in congratulating ${name} on becoming ${a} ${lvl}! ${first} finished their Pathway and is Crushing It on every position. Well done, ${first}!`
  };
}
window.crtMessages = crtMessages;

// The card on a Certification Review's ticket.
function crtTicketCard(sub){
  if(!sub || sub.formId !== 'certification' || !sub.cert) return null;
  const c = sub.cert;
  const box = document.createElement('div');
  box.className = 'crt';
  const v = sub.values || {};
  const who = crtEsc(v.employee || 'They');
  const lvl = crtEsc(CRT_LEVEL[v.level] || 'certified');
  const needs = (c.needs || []).map(n => {
    const ok = !(c.missing || []).includes(n.key);
    return `<li class="${ok ? 'is-ok' : 'is-no'}"><span aria-hidden="true">${ok ? CRT_CHECK : ''}</span>${crtEsc(n.label)}${n.key === 'score' && c.score != null ? ` <small>${crtEsc(c.score)}</small>` : ''}</li>`;
  }).join('');
  let todo = c.todo || [];
  const done = k => !!(todo.find(t => t.key === k) || {}).done;
  // The approval waits for the pay rate; the announcement waits for the approval.
  const waitsOn = {level: 'pay', cfa: 'level', keys: 'level', announce: 'level'};
  const msgs = crtMessages(v, c.payStarts);
  const draw = (status, copied) => {
    const all = todo.length && todo.every(t => t.done);
    box.innerHTML = `<div class="of-cat">Certification</div>
      <div class="crt-card ${c.passed ? 'is-pass' : 'is-not'}">
        <div class="crt-head"><b>${c.passed ? `${who} passed` : 'Not a pass yet'}</b>
          <span>${c.passed ? `Ready to be ${lvl}` : 'Nothing for the Admin Team to change'}</span>
          ${c.passed && c.clearedOn ? `<span>Passed ${crtEsc(crtDay(c.clearedOn))} · ${c.payStarts ? `new pay starts ${crtEsc(crtDay(c.payStarts))}` : 'no start date for the new pay yet'}</span>` : ''}</div>
        <ul class="crt-needs">${needs}</ul>
        ${c.passed ? `<div class="crt-k">${all ? 'Every step done' : 'Steps for the Admin Team'}</div>
        <div class="crt-todo">${todo.map(t => {
            const appr = t.key === 'level', wait = !t.done && waitsOn[t.key] && !done(waitsOn[t.key]);
            const label = appr ? `Approved: make ${who} a ${lvl} on the hub` : crtEsc(t.label);
            const sub = t.done && t.by ? crtEsc(t.by)
              : wait ? (t.key === 'level' ? 'After the pay rate' : 'After the approval')
              : appr && !t.done ? 'Their profile shows it, and their next step'
              : t.key === 'tell' && !t.done ? (c.payStarts ? `Starts ${crtEsc(crtDay(c.payStarts))}, from their pay rate` : 'No start date on their pay rate yet') : '';
            const msg = msgs[t.key] && !t.done && !wait ? `<div class="crt-msg"><p>${crtEsc(msgs[t.key])}</p>
              <button type="button" class="crt-copy" data-crt-copy="${t.key}">${copied === t.key ? 'Copied' : 'Copy message'}</button></div>` : '';
            return `<div class="crt-step"><button type="button" class="crt-tick${t.done ? ' is-done' : ''}${appr ? ' is-approve' : ''}" role="checkbox" aria-checked="${!!t.done}" data-crt="${crtEsc(t.key)}"${wait ? ' disabled' : ''}>
            <span class="crt-box" aria-hidden="true">${t.done ? CRT_CHECK : ''}</span>
            <span class="crt-tx">${label}${sub ? `<small>${sub}</small>` : ''}</span></button>${msg}</div>`;
          }).join('')}</div>
        ${all ? `<p class="crt-note">Done. ${who} is a ${lvl}. Congratulations.</p>` : status ? `<p class="crt-note is-bad">${crtEsc(status)}</p>` : ''}` : ''}
      </div>`;
  };
  draw();
  box.addEventListener('click', async e => {
    const cp = e.target.closest('[data-crt-copy]');
    if(cp){
      const k = cp.dataset.crtCopy;
      try{ await navigator.clipboard.writeText(msgs[k] || ''); draw('', k); }
      catch(err){ draw('Couldn’t copy. Press and hold the message to copy it.'); }
      return;
    }
    const b = e.target.closest('[data-crt]');
    if(!b || b.disabled) return;
    const key = b.dataset.crt, was = todo.find(t => t.key === key);
    b.disabled = true;
    try{
      const r = await fetch(`${typeof FM_ENDPOINT !== 'undefined' ? FM_ENDPOINT : '/api/forms'}/submission/certification/${encodeURIComponent(sub.id)}/todo`, {
        method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({item: key, done: !(was && was.done)})});
      const j = await r.json().catch(() => ({}));
      if(!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
      todo = j.todo || todo;
      if(todo.every(t => t.done)) crtDone.add(sub.id); else crtDone.delete(sub.id);
      draw();
    }catch(err){ draw(err && err.message && !/^HTTP/.test(err.message) ? err.message : 'Couldn’t save. Try again.'); }
  });
  return box;
}
window.crtTicketCard = crtTicketCard;

// Stars for the certified (Tim, Dec 18 2026: "one star for certified team
// members, two stars for certified trainers and three stars for certified
// team leads"): beside the name on Profiles, their profile and the Me menu.
// Only those three levels for now; read from the level on Profiles, which
// the Admin Team's approval sets.
const CRT_STARS = {cert_member: 1, cert_trainer: 2, cert_lead: 3};
const CRT_STAR = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3-4.6-4.4 6.3-.9z"/></svg>';
function crtStars(level){
  const n = CRT_STARS[level] || 0;
  if(!n) return '';
  return `<span class="crt-stars" role="img" aria-label="${crtEsc(CRT_LEVEL[level] || 'Certified')}" title="${crtEsc(CRT_LEVEL[level] || 'Certified')}">${CRT_STAR.repeat(n)}</span>`;
}
window.crtStars = crtStars;
