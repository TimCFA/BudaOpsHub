// ===== CERTIFICATION AT THE MONTH'S CUTOFF (Tim, Dec 23 2026) =====
// "We probably want to have an automatic flagging system to follow that rule";
// of two mock-ups he picked A, "Inside Talent and Needs you" (project files,
// certification-watch/). The cutoff is the last Thursday of each month. The
// server says where everyone stands (cert_watch.py); there is no page:
//
//   Talent     rows in Needs you and This week, and a Certification card that
//              opens everyone (cwTalentCard).
//   Needs you  a conversation due, an evaluation to book or hold, the steps
//              after certification came off (cwNeedsYou, from `certwatch` on
//              /api/home/lines).
//
// The hub flags and a leader decides: nothing here changes a level or a pay
// rate but a leader's own tap. Leaders' words, so English only. Prefix cw; it
// borrows Talent's (tc) and growth goals' (gr) pieces, which load first.

let cwData = null, cwSheet = null;        // cwSheet {type: 'list' | 'one', name, note, day, ...}
const cwDone = new Set();                 // handled on this device since Home's lines were read
let cwRead = null;                        // the lines cwDone goes with
const CW_STEP = {pay: 'Pay rate changed', tell: 'Told when pay changes', level: 'Level back to Team Member'};
const CW_GROUPS = [['talk', 'Conversations to have'], ['off', 'Came off, steps to do'], ['evaluate', 'Evaluations to hold'], ['yellow', 'Probation, under green'],
  ['green', 'Probation, all green'], ['slip', 'Certified, under green today'], ['track', 'All green today']];

function cwPerson(name){ return ((cwData && cwData.people) || []).find(p => p.name === name) || null; }
function cwList(us){ const w = us.map(u => u.position); return w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}` : w[0] || 'a PEA'; }
function cwShort(iso){ return tcDate(iso).replace(/^\w+, /, ''); }
async function cwLoad(){
  const s = cwSheet, url = `${API_BASE}/api/certwatch`;
  try{
    const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t reach the server.');
    cwData = body;
    if(s) s.error = '';
  }catch(e){ if(s) s.error = e && e.message && !/fetch|network/i.test(e.message) ? e.message : 'Couldn’t reach the server.'; }
  if(s && cwSheet === s){ s.read = true; cwDraw(); }
}
async function cwPost(type, data, cid){
  let res, body = {};
  try{
    res = await fetch(`${API_BASE}/api/certwatch/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})});
    body = await res.json().catch(() => ({}));
  }catch(e){ return 'No signal. It’s still here: try again.'; }
  return res.ok ? '' : body.error || 'Not saved. Try again.';
}

// ----- Needs you -----
function cwNeedsYou(){
  const d = typeof hlGet === 'function' ? hlGet() : null, list = d && Array.isArray(d.certwatch) ? d.certwatch : [];
  if(d !== cwRead){ cwRead = d; cwDone.clear(); }
  const what = {talk: n => `Talk with ${n}`, evaluate: (n, c) => c.booked ? `${n}’s evaluation` : `Book ${n}’s evaluation`, off: n => `${n}’s certification came off`};
  return list.filter(c => what[c.state] && !cwDone.has(c.state + c.name)).map(c => ({
    now: true, label: 'Certification', what: what[c.state](c.name, c), meta: c.meta, go: `cert:${c.state}:${c.name}`, tag: c.tag, open: () => cwOpen(c.name)
  }));
}
window.cwNeedsYou = cwNeedsYou;

// ----- the card on Talent -----
function cwTalentCard(c){
  const row = (tone, label, n) => `<button type="button" class="cw-n" data-cw-list><i class="cw-dot is-${tone}" aria-hidden="true"></i><span>${label}</span><b>${n}</b></button>`;
  return `<div class="tc-h"><h3>Certification</h3><button type="button" class="tc-link" data-cw-list>See all ›</button></div>
    <p class="cw-next">Next cutoff ${tcEsc(tcDate(c.next))}</p>
    <div class="tc-card cw-card">${row('good', 'Probation, all green', c.green)}${row('good', 'Evaluations to hold', c.evaluate)}${row('warn', 'Probation, under green', c.yellow)}${row('warn', 'Conversations to have', c.talk)}</div>`;
}

// ----- the sheets -----
function cwX(){ return `<button type="button" class="tc-x" data-cw-close aria-label="Close">${tcSvg('x')}</button>`; }
function cwHead(name, sub){ return `<div class="tc-sheet-h"><span class="tc-av" aria-hidden="true">${tcEsc(tcIni(name))}</span><div><h3 id="cwTitle">${tcEsc(name)}</h3><p>${tcEsc(sub)}</p></div>${cwX()}</div>`; }
function cwErr(s){ return `<p class="tc-err" role="alert"${s.error ? '' : ' hidden'}>${tcEsc(s.error)}</p>`; }
function cwLineOf(p){
  if(p.state === 'off') return `Since ${tcDate(p.off.date)} · ${Object.values(p.off.steps).filter(Boolean).length} of 3 steps done`;
  if(p.state === 'evaluate') return p.book ? `Booked for ${tcDate(p.book.date)}` : 'Not booked yet';
  if(p.state === 'yellow' || p.state === 'talk' || p.state === 'slip') return p.under.map(u => `${u.position} ${u.score.toFixed(2)}`).join(', ');
  return `${p.now.length} positions green`;
}
function cwListHtml(){
  const d = cwData, rows = k => d.people.filter(p => p.state === k);
  const line = p => `<li class="tc-row"><span class="tc-who"><span class="tc-av" aria-hidden="true">${tcEsc(tcIni(p.name))}</span><span class="tc-tx"><span class="tc-l1"><b>${tcEsc(p.name)}</b></span><span class="tc-meta">${tcEsc(cwLineOf(p))}</span></span></span><button type="button" class="tc-do" data-cw-open="${tcEsc(p.name)}" aria-label="Open ${tcEsc(p.name)}">Open</button></li>`;
  return `<div class="tc-sheet-h"><div><h3 id="cwTitle">Certification</h3><p>Next cutoff ${tcEsc(tcDate(d.next))}</p></div>${cwX()}</div>
    ${CW_GROUPS.filter(g => rows(g[0]).length).map(([k, label]) => `<h4 class="tc-eye">${label}</h4><ul class="tc-rows">${rows(k).map(line).join('')}</ul>`).join('') || '<p class="tc-none">Nobody to follow right now.</p>'}`;
}
function cwCutsHtml(p){
  const tile = m => {
    const words = {green: 'All green', under: m.under.map(u => `${u.position} ${u.score.toFixed(2)}`).join(', '), few: `Green on ${m.rated}, three needed`, none: 'No PEAs yet'}[m.state];
    return `<div class="cw-cut${m.state === 'green' ? ' is-good' : m.state === 'under' ? ' is-warn' : ''}"><b>${tcEsc(cwShort(m.date))}</b>${tcEsc(words)}</div>`;
  };
  return `<div class="cw-cuts">${p.marks.map(tile).join('')}<div class="cw-cut"><b>${tcEsc(cwShort(p.next))}</b>Next cutoff</div></div>`;
}
function cwSay(p){
  const first = tcFirst(p.name), next = tcDate(p.next);
  const need = p.need.length ? ` No new PEA${p.need[0] === 'any' ? '' : ` on ${cwList(p.need.map(position => ({position})))}`} since the last cutoff, so the score stands until there is one.` : '';
  return {
    green: `Probation month. Every PEA still green on ${next} and ${first}’s evaluation is next.${need}`,
    yellow: `Probation month. ${cwList(p.under)} back to green by ${next} and ${first} stays certified.${need}`,
    evaluate: `All green at two cutoffs in a row, so the certification evaluation is due.`,
    talk: `Under green at two cutoffs in a row. Sit down with ${first}, then certification comes off until every PEA is green again.`,
    slip: `Certified. ${cwList(p.under)} is under green today. Still under on ${next}, the month after is probation.`,
    track: `Every PEA is green today. Still green on ${next}, the month after is probation, then the evaluation.`
  }[p.state];
}
function cwPeasHtml(p){
  const tone = {crushing: 'good', rise: 'warn', notyet: 'bad'};
  return `<h4 class="tc-eye">PEAs now</h4><ul class="cw-peas">${p.now.map(g => `<li><i class="cw-dot is-${tone[g.tier] || 'off'}" aria-hidden="true"></i><span>${tcEsc(g.position)}</span><b>${g.score.toFixed(2)}</b></li>`).join('')}</ul>`;
}
// The message to copy: the hub sends nothing itself, and names no rate.
function cwMessage(p){
  const day = typeof crtDay === 'function' ? crtDay(p.off.payOn) : '';
  return `Hi ${tcFirst(p.name)}, thank you for talking with us. Your pay goes back to the Team Member rate ${day ? `on ${day}` : 'with the next pay period'}. Every PEA green at the end of a month starts the way back to certified, and we are here to help you get there.`;
}
function cwOffHtml(p){
  const s = cwSheet, o = p.off, first = tcFirst(p.name);
  const step = k => {
    const done = o.steps[k], wait = k === 'level' && !o.steps.pay;
    const sub = done ? [done.by, done.date ? tcDate(done.date) : ''].filter(Boolean).join(' · ') : k === 'pay' ? (o.payOn ? `Takes effect ${tcDate(o.payOn)}` : 'On their profile, HR file') : k === 'tell' ? 'Message ready to copy' : 'Last, once the pay is set';
    return `<li><button type="button" class="cw-step${done ? ' is-done' : ''}${wait ? ' is-wait' : ''}" role="checkbox" aria-checked="${!!done}" data-cw-step="${k}"${wait || (done && k === 'level') || s.busy ? ' disabled' : ''}><span class="cw-tick" aria-hidden="true">${done ? tcSvg('check', 16) : ''}</span><span><b>${k === 'tell' ? `${tcEsc(first)} told when pay changes` : CW_STEP[k]}</b><small>${tcEsc(sub)}</small></span></button>
      ${k === 'tell' && !done ? `<div class="cw-msg">${tcEsc(cwMessage(p))}<button type="button" class="tc-link" data-cw-copy>${s.copied ? 'Copied' : 'Copy'}</button></div>` : ''}</li>`;
  };
  return `${cwHead(p.name, 'Waiting on the Admin Team')}
    <div class="tc-facts"><div><span>Certification off</span><b>${tcEsc(tcDate(o.date))}</b><span>the day of the talk</span></div><div><span>Pay changes</span><b>${o.payOn ? tcEsc(tcDate(o.payOn)) : 'Not set'}</b><span>${o.payOn ? 'from the HR file' : 'next pay period'}</span></div></div>
    <h4 class="tc-eye">The talk</h4><p class="cw-say">${tcEsc(o.note)}</p><p class="gr-hint">${tcEsc(o.by)} · ${tcEsc(tcDate(o.date))}</p>
    <h4 class="tc-eye">After the talk</h4><ul class="cw-steps">${step('pay')}${step('tell')}${step('level')}</ul>
    ${cwErr(s)}<p class="cw-back">The way back: every PEA green at a cutoff starts the path to certified again.</p>
    ${cwData.may.decide && !o.steps.level ? '<button type="button" class="tc-link cw-quiet" data-cw-undo>Saved by mistake? Take it back</button>' : ''}`;
}
function cwOneHtml(){
  const s = cwSheet, p = cwPerson(s.name);
  if(!p) return `${cwHead(s.name, 'Certification')}<p class="tc-none">Nothing to follow for ${tcEsc(tcFirst(s.name))} right now.</p>`;
  if(p.state === 'off') return cwOffHtml(p);
  const first = tcFirst(p.name), busy = s.busy;
  const save = (attr, words, on) => `<button type="button" class="tc-save" ${attr}${on && !busy ? '' : ' disabled'}>${busy ? 'Saving…' : words}</button>`;
  let foot = '';
  if(p.state === 'talk'){
    foot = cwData.may.decide ? `<h4 class="tc-eye">What you talked about</h4><textarea class="tc-note" id="cwNote" rows="3" maxlength="600" aria-label="What you talked about, or why it stays" placeholder="A line or two. ${tcEsc(first)} doesn’t see it.">${tcEsc(s.note)}</textarea>
      ${cwErr(s)}${save('data-cw-talk="off"', 'We talked, take certification off', s.note.trim())}<button type="button" class="tc-link cw-quiet" data-cw-talk="keep">Keep it, and say why</button>`
      : '<p class="gr-hint">A director holds this conversation.</p>';
  } else if(p.state === 'evaluate'){
    const days = [[1, 'Tomorrow'], [7, '1 week'], [14, '2 weeks']], own = !days.some(d => grAhead(d[0]) === s.day);
    const pick = !p.book || s.move;
    foot = `${pick ? `<h4 class="tc-eye">When is it?</h4><div class="gr-pills" role="radiogroup" aria-label="When is it?">${days.map(([n, w]) => grPill('data-cw-day', grAhead(n), w, s.day === grAhead(n))).join('')}
        <label class="gr-pill gr-day${own && s.day ? ' is-on' : ''}">${own && s.day ? tcEsc(tcDate(s.day)) : 'Pick a day'}<input type="date" id="cwDay" value="${tcEsc(s.day)}" min="${grAhead(0)}" max="${grAhead(59)}" aria-label="Pick a day"></label></div>
        ${cwErr(s)}${save('data-cw-book', 'Book the evaluation', s.day)}`
      : `<h4 class="tc-eye">Booked</h4><p class="cw-say">${tcEsc(tcDate(p.book.date))}, by ${tcEsc(p.book.by)}</p>${cwErr(s)}${save('data-cw-review', 'Fill in the review', true)}`}
      <button type="button" class="tc-link cw-quiet" ${pick ? 'data-cw-review>Holding it now? Fill in the review' : 'data-cw-move>Change the day'}</button>`;
  } else {
    const goal = typeof grOpenGoal === 'function' ? `<button type="button" class="tc-link cw-quiet" data-cw-goal>Set a goal for the month</button>` : '';
    if(p.state === 'green' || p.state === 'yellow') foot = p.told ? `<p class="gr-hint">${tcEsc(p.told.by)} let ${tcEsc(first)} know on ${tcEsc(tcDate(p.told.date))}.</p>${goal}` : `${cwErr(s)}${save('data-cw-told', `I’ve let ${tcEsc(first)} know`, true)}${goal}`;
    else foot = p.state === 'slip' ? goal : '';
  }
  return `${cwHead(p.name, p.certified ? 'Certified Team Member' : 'Team Member')}${cwCutsHtml(p)}
    <h4 class="tc-eye">Where it stands</h4><p class="cw-say">${tcEsc(cwSay(p))}</p>${cwPeasHtml(p)}${foot}`;
}
function cwModal(){
  let el = document.getElementById('certWatchModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tc-overlay';
    el.id = 'certWatchModal';
    el.innerHTML = '<div class="sheet tc-sheet" role="dialog" aria-modal="true" aria-labelledby="cwTitle"></div>';
    document.body.appendChild(el);
    el.addEventListener('click', cwClick);
    el.addEventListener('input', e => {
      if(e.target.id !== 'cwNote' || !cwSheet) return;
      cwSheet.note = e.target.value;
      const b = el.querySelector('[data-cw-talk="off"]');
      if(b) b.disabled = !cwSheet.note.trim();               // never redrawn under the keyboard
    });
    el.addEventListener('change', e => { if(e.target.id === 'cwDay' && e.target.value){ cwSheet.day = e.target.value; cwDraw(); } });
  }
  return el;
}
function cwDraw(){
  const el = cwSheet ? cwModal() : document.getElementById('certWatchModal');
  if(!el) return;
  if(!cwSheet){ el.classList.remove('active'); return; }
  const s = cwSheet, sheet = el.querySelector('.sheet'), top = sheet.scrollTop;
  const at = document.activeElement, pos = at && at.id === 'cwNote' ? at.selectionStart : -1;
  if(!s.read) sheet.innerHTML = `${s.name ? cwHead(s.name, 'Certification') : `<div class="tc-sheet-h"><div><h3 id="cwTitle">Certification</h3></div>${cwX()}</div>`}<p class="tc-none">One moment…</p>`;
  else if(!cwData) sheet.innerHTML = `<div class="tc-sheet-h"><div><h3 id="cwTitle">Certification</h3></div>${cwX()}</div>${cwErr(s)}<button type="button" class="tc-save" data-cw-retry>Try again</button>`;
  else sheet.innerHTML = s.type === 'list' ? cwListHtml() : cwOneHtml();
  el.classList.add('active');
  sheet.scrollTop = top;
  const box = pos >= 0 && document.getElementById('cwNote');
  if(box){ box.focus(); box.setSelectionRange(pos, pos); }
}
function cwClose(){ cwSheet = null; cwDraw(); }
function cwStart(type, name){
  cwData = null;                       // always what is true now
  cwSheet = {type, name: name || '', note: '', day: '', read: false, busy: false, error: '', copied: false, move: false, cid: {}};
  cwDraw();
  cwLoad();
}
function cwOpenList(){ cwStart('list'); }
function cwOpen(name){ cwStart('one', name); }
// One id a try, so a second one after a lost signal never keeps it twice.
function cwCid(k){ return cwSheet.cid[k] = cwSheet.cid[k] || 'cw' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
async function cwSave(type, data, words, stay){
  const s = cwSheet, key = type + JSON.stringify(data), p = cwPerson(s.name);
  if(s.busy) return;
  if(tcLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
  s.busy = true; s.error = '';
  cwDraw();
  const err = await cwPost(type, data, cwCid(key));
  s.busy = false;
  if(err){ s.error = err; if(cwSheet === s) cwDraw(); else tcToast(err); return; }
  delete s.cid[key];
  if(p && ['book', 'talk'].includes(type)) cwDone.add(p.state + p.name);
  if(p && type === 'step' && Object.entries(p.off.steps).every(([k, v]) => v || k === data.key) && data.done) cwDone.add('off' + p.name);
  tcToast(words);
  if(typeof hlState !== 'undefined') hlState.at = 0;              // Home's lines read again
  if(typeof tcShown === 'function' && tcShown()){ tcAt = 0; if(tcOnPage()) tcLoad(true); }
  const ny = document.getElementById('needsyouView');
  if(ny && ny.classList.contains('active') && typeof renderNeedsYou === 'function') renderNeedsYou();
  if(cwSheet !== s) return;
  if(stay){ s.note = ''; await cwLoad(); } else cwClose();
}
async function cwClick(e){
  const s = cwSheet, q = sel => e.target.closest(sel);
  let b;
  if(!s) return;
  if(e.target.id === 'certWatchModal' || q('[data-cw-close]')){ cwClose(); return; }
  if(q('[data-cw-retry]')){ s.read = false; s.error = ''; cwDraw(); cwLoad(); return; }
  if((b = q('[data-cw-open]'))){ s.type = 'one'; s.name = b.dataset.cwOpen; s.note = ''; s.day = ''; cwDraw(); document.querySelector('#certWatchModal .sheet').scrollTop = 0; return; }
  const p = cwPerson(s.name);
  if(!p) return;
  const first = tcFirst(p.name);
  if(q('[data-cw-told]')){ cwSave('told', {name: p.name}, `Saved. ${first} knows.`); return; }
  if(q('[data-cw-goal]')){ cwClose(); grOpenGoal(p.name); return; }
  if((b = q('[data-cw-day]'))){ s.day = b.dataset.cwDay; cwDraw(); return; }
  if(q('[data-cw-move]')){ s.move = true; s.day = p.book.date; cwDraw(); return; }
  if(q('[data-cw-book]')){ cwSave('book', {name: p.name, date: s.day}, `Booked for ${tcDate(s.day)}`); return; }
  if(q('[data-cw-review]')){ cwClose(); fmOpenForm('certification', {employee: p.name, level: 'cert_member'}); return; }
  if((b = q('[data-cw-talk]'))){
    const off = b.dataset.cwTalk === 'off', note = s.note.trim();
    if(!note){ s.error = 'Say why it stays in the box above.'; cwDraw(); document.getElementById('cwNote').focus(); return; }
    if(tcLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
    if(await hubConfirm(off ? {title: `Take ${first}’s certification off?`, body: 'The Admin Team is asked to change the pay rate for the next pay period, then the level.', ok: 'Take it off', danger: true}
      : {title: `Keep ${first} certified?`, body: 'The count starts over at the next cutoff.', ok: 'Keep it'})) cwSave('talk', {name: p.name, outcome: off ? 'off' : 'keep', note}, off ? 'Saved. The Admin Team has the next steps.' : `Saved. ${first} stays certified.`);
    return;
  }
  if((b = q('[data-cw-step]'))){
    const k = b.dataset.cwStep, done = !p.off.steps[k];
    if(k === 'level' && !tcLooking() && !(await hubConfirm({title: `Set ${first} back to Team Member?`, body: 'Their profile shows Team Member, and the path to certified starts again.', ok: 'Set the level', danger: true}))) return;
    cwSave('step', {of: p.off.id, key: k, done}, done ? 'Done' : 'Not done yet', true);
    return;
  }
  if(q('[data-cw-copy]')){
    try{ await navigator.clipboard.writeText(cwMessage(p)); s.copied = true; cwDraw(); }catch(err){ tcToast('Couldn’t copy. Press and hold the words instead.'); }
    return;
  }
  if(q('[data-cw-undo]')){
    if(tcLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
    if(await hubConfirm({title: 'Take this back?', body: `${first} is certified again and the conversation is due.`, ok: 'Take it back', danger: true})) cwSave('undo', {of: p.off.id}, 'Taken back');
  }
}
document.addEventListener('click', e => { if(e.target.closest('[data-cw-list]')) cwOpenList(); });
document.addEventListener('keydown', e => { if(e.key === 'Escape' && cwSheet && !document.querySelector('.cf-scrim')) cwClose(); });
