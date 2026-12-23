// ===== GROWTH PLANS THAT GET FOLLOWED UP (Tim, Dec 23 2026) =====
// "Love that, lets do it"; of two mock-ups he picked A, "Inside Talent and
// Needs you" (project files, growth-plans/). There is no page of its own:
//
//   Talent     whoever keeps talent sees the follow-ups in Needs you and This
//              week, and a Growth plans card that opens the whole list.
//   Needs you  the coach's row the day a goal is due (grNeedsYou, from
//              `growth` on /api/home/lines), a trainer's phone included.
//   A profile  the person's own goal, their coach and the day they talk next
//              (grCardHtml on PEAs and training), never a coach's note.
//
// The rules are the server's (growth_api.py). The sheets open from any of
// the three, so they are drawn here, in the Talent sheets' own look
// (talent-center.css). Leaders' words are English only; the person's own card
// carries the kitchen's Spanish.

const GR_HOW = {there: ['Got there', 'good'], getting: ['Getting there', 'warn'], stuck: ['Stuck', 'bad']};
const GR_BACK = [[7, '1 week'], [14, '2 weeks'], [28, '4 weeks']];
let grSheet = null;                       // {type: 'goal' | 'follow' | 'list', ...}
let grMine = {name: '', data: null};      // the profile card's read
const grDone = new Set();                 // followed up on this device since Home's lines were read

function grLooking(){ return typeof vaActive === 'function' && vaActive(); }
function grIso(d){ return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
// A day this many days on, never a Sunday (the store is closed).
function grAhead(days){ const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + days); if(d.getDay() === 0) d.setDate(d.getDate() + 1); return grIso(d); }
function grCid(){ return 'gr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
async function grGet(path){
  const url = `${API_BASE}/api/growth/${path}`;
  const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'});
  const body = await res.json().catch(() => ({}));
  if(!res.ok) throw new Error(body.error || 'Couldn’t reach the server.');
  return body;
}
async function grPost(type, data, cid){
  let res, body = {};
  try{
    res = await fetch(`${API_BASE}/api/growth/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})});
    body = await res.json().catch(() => ({}));
  }catch(e){ return 'No signal. It’s still here: try again.'; }
  return res.ok ? '' : body.error || 'Not saved. Try again.';
}
// Everything that shows goals reads again after a change.
function grChanged(){
  if(typeof hlState !== 'undefined') hlState.at = 0;
  if(typeof tcShown === 'function' && tcShown() && typeof tcLoad === 'function'){ tcAt = 0; if(tcOnPage()) tcLoad(true); }
  const name = grMine.name;
  grMine = {name: '', data: null};
  if(name) grCardLoad(name);
  const ny = document.getElementById('needsyouView');
  if(ny && ny.classList.contains('active') && typeof renderNeedsYou === 'function') renderNeedsYou();
}

// ----- Needs you -----
function grNeedsYou(){
  const d = typeof hlGet === 'function' ? hlGet() : null, list = d && Array.isArray(d.growth) ? d.growth : [];
  return list.filter(g => !grDone.has(g.id + (g.new ? 'new' : g.next))).map(g => ({
    now: !g.new && g.late >= 0, label: 'Growth goal',
    what: g.new ? `You’re coaching ${g.name}` : `Follow up with ${g.name}`,
    meta: g.what, go: 'growth:' + g.id,
    tag: g.new ? 'New' : g.late > 0 ? `${g.late} ${g.late === 1 ? 'day' : 'days'} late` : g.late === 0 ? 'Today' : g.late === -1 ? 'Tomorrow' : `In ${-g.late} days`,
    open: () => grOpenFollow(g.id, g.new ? g : null)
  }));
}
window.grNeedsYou = grNeedsYou;

// ----- the card on Talent, and the list behind it -----
function grTalentCard(card){
  if(!card) return '';
  const row = (label, n) => `<div class="gr-n"><span>${label}</span><b>${n}</b></div>`;
  return `<div class="tc-h"><h3>Growth plans</h3><button type="button" class="tc-link" data-gr-list>See all ›</button></div>
    <div class="tc-card gr-nums">${row('Working on a goal', new Set(card.goals.map(g => g.name)).size)}${row('Check back this week', card.week)}${row('No goal yet', card.none.length)}${row('Goals reached this quarter', card.reached)}</div>`;
}
function grCard(){ return (typeof tcData !== 'undefined' && tcData && tcData.growth) || null; }
function grListHtml(){
  const c = grCard();
  if(!c) return '';
  const line = (name, sub, tag, tone, btn) => `<li class="tc-row"><span class="tc-who"><span class="tc-av" aria-hidden="true">${tcEsc(tcIni(name))}</span><span class="tc-tx"><span class="tc-l1"><b>${tcEsc(name)}</b></span><span class="tc-meta">${tcEsc(sub)}</span>${tag ? `<span><span class="tc-tag is-${tone}">${tcEsc(tag)}</span></span>` : ''}</span></span>${btn}</li>`;
  const goal = g => line(g.name, `${g.what} · coach ${g.coach}`,
    g.stuck ? 'Stuck' : g.late > 0 ? `${g.late} ${g.late === 1 ? 'day' : 'days'} late` : g.late === 0 ? 'Today' : tcDate(g.next), g.stuck || g.late >= 0 ? 'bad' : g.late >= -6 ? 'warn' : 'off',
    `<button type="button" class="tc-do" data-gr-open="${tcEsc(g.id)}" aria-label="Open ${tcEsc(g.name)}’s goal">Open</button>`);
  const group = (title, rows) => rows.length ? `<h4 class="tc-eye">${title}</h4><ul class="tc-rows">${rows.join('')}</ul>` : '';
  const needs = c.goals.filter(g => g.stuck || g.late >= 0), rest = c.goals.filter(g => !(g.stuck || g.late >= 0));
  return `<div class="tc-sheet-h"><div><h3 id="grTitle">Growth plans</h3><p>${c.goals.length === 1 ? '1 goal' : `${c.goals.length} goals`} · ${c.reached} reached this quarter</p></div>${grX()}</div>
    <button type="button" class="tc-save" data-gr-new="">Set a goal</button>
    ${group('Needs a follow up', needs.map(goal))}
    ${group('This week', rest.filter(g => g.late >= -6).map(goal))}
    ${group('No goal yet', c.none.map(i => line(i.name, i.from, '', '', `<button type="button" class="tc-do" data-gr-new="${tcEsc(i.name)}" aria-label="Set a goal: ${tcEsc(i.name)}">Set a goal</button>`)))}
    ${group('On the way', rest.filter(g => g.late < -6).map(goal))}
    ${c.goals.length || c.none.length ? '' : '<p class="tc-none">No goals yet. Set the first one.</p>'}`;
}

// ----- the sheets -----
function grX(){ return `<button type="button" class="tc-x" data-gr-close aria-label="Close">${tcSvg('x')}</button>`; }
function grPill(attr, value, words, on){ return `<button type="button" role="radio" aria-checked="${on}" class="gr-pill${on ? ' is-on' : ''}" ${attr}="${tcEsc(value)}">${tcEsc(words)}</button>`; }
function grBackHtml(s){
  const own = !GR_BACK.some(b => grAhead(b[0]) === s.next);
  return `<h4 class="tc-eye">Check back</h4><div class="gr-pills" role="radiogroup" aria-label="Check back">${GR_BACK.map(([n, w]) => grPill('data-gr-next', grAhead(n), w, s.next === grAhead(n))).join('')}
    <label class="gr-pill gr-day${own ? ' is-on' : ''}">${own ? tcEsc(tcDate(s.next)) : 'Pick a day'}<input type="date" id="grDay" value="${tcEsc(s.next)}" min="${grAhead(1)}" max="${grAhead(119)}" aria-label="Pick a day to check back"></label></div>`;
}
function grCoachHtml(s){
  const me = typeof siIdentity !== 'undefined' && siIdentity ? siIdentity.name || '' : '';
  const names = s.info.coaches || [], mine = names.find(n => tcFold(n) === tcFold(me));
  const near = [mine, s.coach, ...(s.near || [])].filter((n, i, a) => n && names.includes(n) && a.indexOf(n) === i).slice(0, 4);
  const words = tcFold(s.find || '').split(/\s+/).filter(Boolean);
  const list = names.filter(n => words.every(w => tcFold(n).includes(w))).slice(0, 8);
  return `<h4 class="tc-eye">Who coaches it?</h4><div class="gr-pills" role="radiogroup" aria-label="Who coaches it?">${near.map(n => grPill('data-gr-coach', n, n === mine ? 'Me' : n, s.coach === n)).join('')}<button type="button" class="gr-pill" data-gr-more aria-expanded="${!!s.more}">Someone else</button></div>
    ${s.more ? `<input class="gr-in gr-find" id="grFind" type="search" placeholder="Find a leader or trainer" aria-label="Find a leader or trainer" autocomplete="off" value="${tcEsc(s.find || '')}"><div class="gr-pills gr-found" id="grFound">${grFoundHtml(list, s.coach)}</div>` : ''}`;
}
function grFoundHtml(list, coach){ return list.length ? list.map(n => grPill('data-gr-coach', n, n, n === coach)).join('') : '<p class="tc-none">No leader or trainer by that name.</p>'; }
function grErr(s){ return `<p class="tc-err" role="alert"${s.error ? '' : ' hidden'}>${tcEsc(s.error)}</p>`; }
function grHead(s, title, sub){ return `<div class="tc-sheet-h"><span class="tc-av" aria-hidden="true">${tcEsc(tcIni(s.name))}</span><div><h3 id="grTitle">${tcEsc(title)}</h3><p>${tcEsc(sub)}</p></div>${grX()}</div>`; }
function grWaitHtml(s){ return s.error ? `${grErr(s)}<button type="button" class="tc-save" data-gr-retry>Try again</button>` : '<p class="tc-none">One moment…</p>'; }
function grPeople(){ return ((typeof tcData !== 'undefined' && tcData && tcData.people) || []).filter(p => p.team); }
function grPickHtml(s){
  const words = tcFold(s.find || '').split(/\s+/).filter(Boolean);
  const hits = grPeople().filter(p => words.every(w => tcFold(p.name).includes(w)));
  return hits.length ? `<ul class="tc-rows">${hits.slice(0, 8).map(p => `<li><button type="button" class="tc-who gr-who" data-gr-new="${tcEsc(p.name)}"><span class="tc-av" aria-hidden="true">${tcEsc(tcIni(p.name))}</span><span class="tc-tx"><span class="tc-l1"><b>${tcEsc(p.name)}</b></span><span class="tc-meta">${tcEsc(p.sub)}</span></span></button></li>`).join('')}</ul>${hits.length > 8 ? `<p class="tc-none">${hits.length - 8} more. Keep typing.</p>` : ''}` : '<p class="tc-none">Nobody on the team by that name.</p>';
}
function grGoalHtml(){
  const s = grSheet;
  if(!s.name) return `<div class="tc-sheet-h"><div><h3 id="grTitle">Who is the goal for?</h3></div>${grX()}</div><input class="gr-in gr-find" id="grFind" type="search" placeholder="Find someone" aria-label="Find someone" autocomplete="off" value="${tcEsc(s.find || '')}"><div id="grFound">${grPickHtml(s)}</div>`;
  const first = tcFirst(s.name), i = s.info && s.info.idea;
  const head = grHead(s, `A goal for ${first}`, i ? i.from : 'One thing to get better at');
  if(!s.info) return head + grWaitHtml(s);
  if(!s.info.may) return `${head}<p class="tc-none">Goals are for the team on the PIN list.</p>`;
  if(s.info.full) return `${head}<p class="tc-none">${tcEsc(first)} has two goals already. Finish one first.</p>`;
  return `${head}
    ${i && i.text ? `<div class="gr-from"><b>${tcEsc(i.source)}</b><span>${tcEsc(i.text)}</span>${s.what.trim() === i.text.slice(0, 120).trim() ? '' : '<button type="button" class="tc-link" data-gr-use>Use this</button>'}</div>` : ''}
    <h4 class="tc-eye">What are they working on?</h4><input class="gr-in" id="grWhat" maxlength="120" aria-label="What are they working on?" placeholder="Lead a lunch rush on iPOS" value="${tcEsc(s.what)}">
    <h4 class="tc-eye">We will know when</h4><input class="gr-in" id="grKnow" maxlength="200" aria-label="We will know when" placeholder="They run a full lunch with no help, twice" value="${tcEsc(s.know)}">
    ${grCoachHtml(s)}${grBackHtml(s)}
    <p class="gr-hint">${tcEsc(first)} sees the goal, their coach and the day you talk next.</p>
    ${grErr(s)}<button type="button" class="tc-save" data-gr-save${grReady(s) ? '' : ' disabled'}>${s.busy ? 'Saving…' : 'Set the goal'}</button>`;
}
function grFactsHtml(f){
  if(!f) return '';
  const cells = [];
  if(f.now != null) cells.push([f.now.toFixed(1), `latest ${tcEsc(f.position)} PEA${f.was != null ? `, was ${f.was.toFixed(1)}` : ''}`]);
  cells.push([f.shifts, `${tcEsc(f.position)} ${f.shifts === 1 ? 'shift' : 'shifts'} since`]);
  return `<div class="tc-facts">${cells.map(c => `<div><b>${c[0]}</b><span>${c[1]}</span></div>`).join('')}</div>`;
}
function grFollowHtml(){
  const s = grSheet, g = s.info && s.info.goal;
  if(!g) return `<div class="tc-sheet-h"><div><h3 id="grTitle">Growth goal</h3></div>${grX()}</div>${grWaitHtml(s)}`;
  const first = tcFirst(g.name), open = g.status === 'open', past = g.log;
  const head = grHead(s, s.fresh ? `You’re coaching ${first}` : `Follow up with ${first}`, `Goal set ${tcDate(g.date)} by ${g.by}`);
  const goal = `<div class="gr-goal"><b>${tcEsc(g.what)}</b><span>We will know when: ${tcEsc(g.know)}</span>${s.info.may ? `<span>Coach: ${tcEsc(g.coach)}</span>` : ''}</div>`;
  const how = k => `<button type="button" role="radio" aria-checked="${s.how === k}" class="tc-how gr-how${s.how === k ? ` is-${GR_HOW[k][1]}` : ''}" data-gr-how="${k}">${GR_HOW[k][0]}</button>`;
  const tools = s.info.may && open ? `<div class="gr-tools"><button type="button" class="tc-link" data-gr-swap aria-expanded="${!!s.swap}">Change the coach</button><button type="button" class="tc-link" data-gr-remove>Take the goal off</button></div>${s.swap ? grCoachHtml(s) : ''}` : '';
  return `${head}${goal}${grFactsHtml(s.info.facts)}
    ${s.fresh ? `<p class="gr-hint">It is on your Needs you when it is time to check back, ${tcEsc(tcDate(g.next))}.</p>` : ''}
    ${open ? `<h4 class="tc-eye">How is it going?</h4><div class="tc-hows gr-hows" role="radiogroup" aria-label="How is it going?">${how('there')}${how('getting')}${how('stuck')}</div>
    <h4 class="tc-eye">${s.how === 'stuck' ? 'What is in the way' : 'What you saw'}</h4><textarea class="tc-note" id="grNote" rows="3" maxlength="600" aria-label="${s.how === 'stuck' ? 'What is in the way' : 'What you saw'}" placeholder="${s.how === 'stuck' ? 'So whoever keeps talent can help.' : `A line or two. ${tcEsc(first)} doesn’t see it.`}">${tcEsc(s.note)}</textarea>
    ${s.how === 'there' ? '' : grBackHtml(s)}
    ${grErr(s)}<button type="button" class="tc-save" data-gr-save${grReady(s) ? '' : ' disabled'}>${s.busy ? 'Saving…' : s.how === 'there' ? 'Save, goal reached' : 'Save follow up'}</button>` : `<p class="tc-none">Reached ${tcEsc(tcDate(g.reached))}.</p>`}
    ${past.length ? `<h4 class="tc-eye">So far</h4><ul class="tc-past">${past.map(c => `<li><span class="tc-past-l"><b>${tcEsc(tcDate(c.date))}</b> · ${tcEsc(c.by)}<span class="tc-tag is-${GR_HOW[c.how][1]}">${GR_HOW[c.how][0]}</span></span>${c.note ? `<span class="tc-past-n">${tcEsc(c.note)}</span>` : ''}</li>`).join('')}</ul>` : ''}${tools}`;
}
function grReady(s){
  if(s.busy) return false;
  return s.type === 'goal' ? !!(s.what.trim() && s.know.trim() && s.coach && s.next) : !!s.how && (s.how !== 'stuck' || !!s.note.trim()) && (s.how === 'there' || !!s.next);
}
function grModal(){
  let el = document.getElementById('growthModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tc-overlay';
    el.id = 'growthModal';
    el.innerHTML = '<div class="sheet tc-sheet" role="dialog" aria-modal="true" aria-labelledby="grTitle"></div>';
    document.body.appendChild(el);
    el.addEventListener('click', grClick);
    el.addEventListener('input', grInput);
    el.addEventListener('change', e => { if(e.target.id === 'grDay' && e.target.value){ grSheet.next = e.target.value; grDraw(); } });
  }
  return el;
}
function grDraw(){
  const el = grSheet ? grModal() : document.getElementById('growthModal');
  if(!el) return;
  if(!grSheet){ el.classList.remove('active'); return; }
  const sheet = el.querySelector('.sheet'), at = document.activeElement, id = at && sheet.contains(at) ? at.id : '', top = sheet.scrollTop;
  const pos = id && at.selectionStart != null ? at.selectionStart : -1;
  sheet.innerHTML = grSheet.type === 'goal' ? grGoalHtml() : grSheet.type === 'follow' ? grFollowHtml() : grListHtml();
  el.classList.add('active');
  sheet.scrollTop = top;
  const box = id && document.getElementById(id);
  if(box && box.type !== 'date'){ box.focus(); if(pos >= 0) box.setSelectionRange(pos, pos); }
}
function grClose(){ grSheet = null; grDraw(); }
function grOpenList(){ grSheet = {type: 'list'}; grDraw(); }
function grOpenGoal(name){
  grSheet = {type: 'goal', name: name || '', what: '', know: '', coach: '', next: grAhead(14), find: '', more: false, info: null, busy: false, error: '', cid: grCid()};
  grDraw();
  if(name) grFill(grSheet);
}
// fresh: a goal someone just gave them to coach; opening it is what takes that row off.
function grOpenFollow(id, fresh){
  grSheet = {type: 'follow', id, fresh: !!fresh, name: '', how: '', note: '', coach: '', next: grAhead(14), find: '', more: false, info: null, busy: false, error: '', cid: grCid()};
  grDraw();
  grFill(grSheet);
  if(fresh && !grLooking()) grPost('seen', {goal: id}, 'grs' + id.replace(/[^\w-]/g, '')).then(err => { if(!err){ grDone.add(id + 'new'); grChanged(); } });
}
async function grFill(s){
  try{
    const info = await grGet(s.type === 'goal' ? `person?name=${encodeURIComponent(s.name)}` : `goal?id=${encodeURIComponent(s.id)}`);
    s.info = info; s.error = '';
    if(s.type === 'goal'){
      const me = typeof siIdentity !== 'undefined' && siIdentity ? siIdentity.name || '' : '';
      s.coach = (info.coaches || []).find(n => tcFold(n) === tcFold(me)) || '';
      s.more = !s.coach;
    } else { s.name = info.goal.name; s.coach = info.goal.coach; }
  }catch(e){ s.error = e && e.message && !/fetch|network/i.test(e.message) ? e.message : 'Couldn’t reach the server.'; }
  if(grSheet === s) grDraw();
}
async function grSave(){
  const s = grSheet;
  if(!s || !grReady(s)) return;
  if(grLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
  s.busy = true; s.error = '';
  grDraw();
  const err = s.type === 'goal'
    ? await grPost('goal', {name: s.name, what: s.what.trim(), know: s.know.trim(), coach: s.coach, next: s.next}, s.cid)
    : await grPost('follow', {goal: s.id, how: s.how, note: s.note.trim(), next: s.how === 'there' ? '' : s.next}, s.cid);
  s.busy = false;
  if(err){ s.error = err; if(grSheet === s) grDraw(); else tcToast(err); return; }
  if(s.type === 'follow') grDone.add(s.id + s.info.goal.next);
  if(grSheet === s) grClose();
  const first = tcFirst(s.name);
  tcToast(s.type === 'goal' ? `Goal set for ${first}` : s.how === 'there' ? `${first} got there. Tell them well done.` : `Saved. Check back ${tcDate(s.next)}.`);
  grChanged();
}
async function grStep(type, data, words){
  const s = grSheet;
  if(grLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
  const err = await grPost(type, data, grCid());
  if(err){ tcToast(err); return; }
  tcToast(words);
  if(grSheet === s) grClose();
  grChanged();
}
async function grClick(e){
  if(e.target.id === 'growthModal'){ grClose(); return; }
  const s = grSheet, q = sel => e.target.closest(sel);
  let b;
  if(!s) return;
  if(q('[data-gr-close]')){ grClose(); return; }
  if(q('[data-gr-retry]')){ s.error = ''; grDraw(); grFill(s); return; }
  if((b = q('[data-gr-open]'))){ grOpenFollow(b.dataset.grOpen); return; }
  if((b = q('[data-gr-new]'))){ grOpenGoal(b.dataset.grNew); return; }
  if((b = q('[data-gr-how]'))){ s.how = b.dataset.grHow; grDraw(); return; }
  if((b = q('[data-gr-next]'))){ s.next = b.dataset.grNext; grDraw(); return; }
  if(q('[data-gr-use]')){ s.what = s.info.idea.text.slice(0, 120); grDraw(); return; }
  if(q('[data-gr-more]')){ s.more = !s.more; grDraw(); return; }
  if(q('[data-gr-swap]')){ s.swap = !s.swap; grDraw(); return; }
  if((b = q('[data-gr-coach]'))){
    const name = b.dataset.grCoach;
    if(s.type === 'follow'){ if(name !== s.info.goal.coach) grStep('coach', {goal: s.id, coach: name}, `${name} coaches it now`); return; }
    s.coach = name; s.near = [name]; s.more = false; grDraw(); return;
  }
  if(q('[data-gr-remove]')){
    if(grLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
    if(await hubConfirm({title: 'Take this goal off?', body: `It comes off ${tcFirst(s.name)}’s profile and nobody is asked to follow up.`, ok: 'Take it off', danger: true})) grStep('remove', {goal: s.id}, 'Goal taken off');
    return;
  }
  if(q('[data-gr-save]')) grSave();
}
function grInput(e){
  const s = grSheet, t = e.target;
  if(!s) return;
  if(t.id === 'grFind'){                               // only what is under the box is redrawn
    s.find = t.value;
    const words = tcFold(s.find).split(/\s+/).filter(Boolean);
    document.getElementById('grFound').innerHTML = s.type === 'goal' && !s.name ? grPickHtml(s) : grFoundHtml(s.info.coaches.filter(n => words.every(w => tcFold(n).includes(w))).slice(0, 8), s.coach);
    return;
  }
  if(t.id === 'grWhat') s.what = t.value;
  else if(t.id === 'grKnow') s.know = t.value;
  else if(t.id === 'grNote') s.note = t.value;
  else return;
  const save = document.querySelector('#growthModal [data-gr-save]');
  if(save) save.disabled = !grReady(s);
}

// ----- the card on a profile (profiles.js, PEAs and training) -----
async function grCardLoad(name){
  const mine = grMine = {name, data: null};
  try{ mine.data = await grGet(`person?name=${encodeURIComponent(name)}`); }catch(e){ return; }     // the profile still draws
  if(grMine === mine && typeof pfRender === 'function' && typeof pfOnPage === 'function' && pfOnPage()) pfRender();
}
function grCardHtml(name, es){
  const d = grMine.name === name ? grMine.data : null;
  if(!d) return '';
  const say = typeof es === 'function' ? es : () => '';
  const open = d.goals.filter(g => g.status === 'open'), done = d.goals.filter(g => g.status === 'reached').reverse();
  if(!open.length && !done.length && !d.may) return '';
  const guide = g => d.own && g.position && typeof PG_OF_POSITION !== 'undefined' && PG_OF_POSITION[g.position] ? `<div class="pf-foot"><button type="button" class="ld-link" data-gr-guide="${tcEsc(PG_OF_POSITION[g.position])}">Open the ${tcEsc(g.position)} guide${say('Open the guide')}</button></div>` : '';
  const kv = (label, value) => `<div class="gr-kv"><span>${label}${d.own ? say(label) : ''}</span><span>${tcEsc(value)}</span></div>`;
  const one = g => `<div class="gr-own"><b>${tcEsc(g.what)}</b>${kv(d.own ? 'You will know when' : 'We will know when', g.know)}${kv(d.own ? 'Your coach' : 'Coach', g.coach)}${kv(d.own ? 'You talk again' : 'Check back', tcDate(g.next))}</div>
      ${d.own ? guide(g) : `<div class="pf-foot"><button type="button" class="ld-link" data-gr-follow="${tcEsc(g.id)}">Follow up</button></div>`}`;
  return `<section class="pf-card gr-card"><div class="pf-hd"><span class="pf-eyebrow">${d.own ? `What you are working on${say('What you are working on')}` : 'Growth plan'}</span></div>
    ${open.map(one).join('') || (d.may ? '<div class="gr-own"><span>No goal right now.</span></div>' : '')}
    ${done.length ? `<div class="gr-own"><span class="pf-eyebrow">Goals reached${say('Goals reached')}</span>${done.slice(0, 5).map(g => `<span class="gr-done"><b>${tcEsc(g.what)}</b><span class="tc-tag is-good">${tcEsc(tcDate(g.reached))}</span></span>`).join('')}</div>` : ''}
    ${d.may && !d.full ? `<div class="pf-foot"><button type="button" class="ld-link" data-gr-set="${tcEsc(name)}">Set a goal</button></div>` : ''}</section>`;
}

document.addEventListener('click', e => {
  let b;
  if((b = e.target.closest('[data-gr-list]'))) grOpenList();
  else if((b = e.target.closest('[data-gr-follow]'))) grOpenFollow(b.dataset.grFollow);
  else if((b = e.target.closest('[data-gr-set]'))) grOpenGoal(b.dataset.grSet);
  else if((b = e.target.closest('[data-gr-guide]')) && typeof pgGo === 'function') pgGo(b.dataset.grGuide);
});
document.addEventListener('keydown', e => { if(e.key === 'Escape' && grSheet && !document.querySelector('.cf-scrim')) grClose(); });
