// ===== TALENT: THE COMMAND CENTER (Tim, Dec 23 2026) =====
// "Build out our talent hub for the sake of the talent director to have a
// clean infrastructure and command center for all things talent"; of three
// mock-ups he picked A, "Who needs you" (project files,
// talent-command-center/). It answers one question: who needs me?
//
//   Needs you    a check-in due, a week missed on a plan, a trial to decide.
//                One button each, the thing to do.
//   This week    who is coming up: check-ins, first days, who is ready to
//                certify or for a trial, a trial with items behind.
//   Where everyone is   each person once, by stage; a tap lists them.
//   Trials, This month, Tools   on a computer always in sight; on a phone
//                behind one button, since a phone is for the people.
//
// The server works all of it out from what the hub already keeps
// (talent_api.py). A check-in is the one thing recorded here. It shows for
// whoever keeps talent (hcTalentFull: directors, the manager PIN, the Admin
// Team, a Talent Leader); everyone else's Talent is the list of pages
// (bottom-nav.js renderTalent). English only: leaders' page.

const TC_FRESH_MS = 60 * 1000;
const TC_NEEDS_MAX = 8, TC_WEEK_MAX = 6, TC_FIND_MAX = 8;
let tcData = null, tcAt = 0, tcLoading = false, tcError = '', tcFor = '';
let tcFind = '';                 // what is typed in Find someone
let tcAll = {};                  // 'needs' / 'week': the whole list is showing
let tcMore = false;              // a phone's trials, numbers and tools
let tcSheet = null;              // {type: 'checkin' | 'stage', ...}
let tcTools = [];                // bottom-nav.js TALENT, the rows this person can open

const TC_ICON = {
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  flag: '<path d="M5 21V4M5 5h12l-2.5 4L17 13H5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>'
};
const TC_DO = {checkin: 'Check in', plan: 'Open plan', decide: 'Decide', trial: 'Open', ready: 'Get ready', start: 'Start a trial', follow: 'Follow up', stuck: 'Open', goal: 'Set a goal', cert: 'Open', certbook: 'Book it'};

function tcShown(){ return typeof hcTalentFull === 'function' && hcTalentFull(); }
function tcOnPage(){ const v = document.getElementById('talentView'); return !!(v && v.classList.contains('active')); }
function tcLooking(){ return typeof vaActive === 'function' && vaActive(); }
function tcEsc(s){ return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function tcSvg(k, s){ return `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TC_ICON[k]}</svg>`; }
function tcWords(name){ return String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean); }
function tcIni(name){ const w = tcWords(name); return ((w[0] || '').charAt(0) + (w.length > 1 ? w[w.length - 1].charAt(0) : '')).toUpperCase(); }
function tcFirst(name){ return tcWords(name)[0] || ''; }
function tcFold(s){ return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function tcDate(iso){ const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? '' : d.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}); }
function tcPerson(name){ return ((tcData && tcData.people) || []).find(p => p.name === name) || null; }
function tcToast(words){ if(typeof showToast === 'function') showToast(words); }

// ----- the read -----
async function tcLoad(force){
  const who = typeof siIdentity !== 'undefined' && siIdentity ? `${siIdentity.name || ''}|${siIdentity.role || ''}` : '';
  if(who !== tcFor){ tcFor = who; tcData = null; tcAt = 0; tcError = ''; tcFind = ''; }   // someone else holds the device
  if(tcLoading || (!force && tcAt && Date.now() - tcAt < TC_FRESH_MS)) return;
  tcLoading = true;
  try{
    const url = `${API_BASE}/api/talent`;
    const res = await fetch(typeof vaUrl === 'function' ? vaUrl(url) : url, {credentials: 'same-origin', cache: 'no-store'});
    const body = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(body.error || 'Couldn’t reach the server.');
    if(who === tcFor){ tcData = body; tcError = ''; }
  }catch(e){
    tcError = e && e.message && !/fetch|network/i.test(e.message) ? e.message : 'Couldn’t reach the server.';
  }
  tcAt = Date.now();       // a failed read waits its minute too, unless Try again asks
  tcLoading = false;
  tcRender();
  const now = typeof siIdentity !== 'undefined' && siIdentity ? `${siIdentity.name || ''}|${siIdentity.role || ''}` : '';
  if(now !== who && tcOnPage() && tcShown()) tcLoad(true);
}

// ----- the parts -----
function tcRowHtml(r, i, list){
  const p = tcPerson(r.name), tap = p && p.team;
  const words = `<span class="tc-av" aria-hidden="true">${tcEsc(tcIni(r.name))}</span><span class="tc-tx"><span class="tc-l1"><b>${tcEsc(r.name)}</b><span class="tc-what"><i> · </i>${tcEsc(r.what)}</span></span><span class="tc-meta">${tcEsc(r.meta)}</span></span>`;
  return `<li class="tc-row">${tap ? `<button type="button" class="tc-who" data-tc-person="${tcEsc(r.name)}" title="Open ${tcEsc(tcFirst(r.name))}’s profile">${words}</button>` : `<span class="tc-who">${words}</span>`}
    <span class="tc-tag is-${r.tone}">${tcEsc(r.tag)}</span><button type="button" class="tc-do" data-tc-do="${list}:${i}" aria-label="${tcEsc(TC_DO[r.do])}: ${tcEsc(r.name)}">${tcEsc(TC_DO[r.do])}</button></li>`;
}
function tcListHtml(list, rows, max, empty){
  if(!rows.length) return `<p class="tc-none">${empty}</p>`;
  const shown = tcAll[list] ? rows : rows.slice(0, max), left = rows.length - shown.length;
  return `<ul class="tc-card tc-rows">${shown.map((r, i) => tcRowHtml(r, i, list)).join('')}${left ? `<li><button type="button" class="tc-rest" data-tc-all="${list}">${left} more</button></li>` : ''}</ul>`;
}
function tcStagesHtml(){
  return tcData.stages.map(s => `<button type="button" class="tc-stage" data-tc-stage="${s.key}"><span class="tc-stage-lb">${tcEsc(s.label)}</span><b>${s.n}</b>${s.note ? `<span class="tc-tag is-${s.note.tone}">${tcEsc(s.note.text)}</span>` : ''}</button>`).join('');
}
function tcTrialsHtml(){
  const n = tcData.trials.reduce((a, c) => a + c.trials.length, 0);
  return `<div class="tc-h"><h3>Trials</h3><span class="tc-h-sub">${n === 1 ? '1 person' : `${n} people`}</span><button type="button" class="tc-link" data-tc-go="trials">Open Trials ›</button></div>
    <div class="tc-card tc-trials">${tcData.trials.map(c => `<div class="tc-trial-col"><span class="tc-eye">${tcEsc(c.label)}</span>${c.trials.length
      ? c.trials.map(t => `<button type="button" class="tc-trial" data-tc-trial="${tcEsc(t.id)}"><b>${tcEsc(t.name)}</b><span>${tcEsc(t.sub)}</span></button>`).join('')
      : '<span class="tc-trial-none">Nobody right now</span>'}</div>`).join('')}</div>`;
}
function tcMonthHtml(){
  const n = tcData.numbers || {}, c = n.checkins || {held: 0, due: 0};
  const row = (label, sub, value) => `<div class="tc-num"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><b>${value}</b></div>`;
  return `<section class="tc-month"><h3 class="tc-eye">This month</h3>
    ${row('Check-ins held', c.due ? '' : 'None due yet', c.due ? `${c.held} of ${c.due}` : '0')}
    ${n.peas != null ? row('PEAs a day', `Goal ${n.peaGoal}`, n.peas) : ''}
    ${n.kept ? row('Hires here at 90 days', 'Last 12 months', `${n.kept.pct}%`) : ''}
    ${row('On the team', 'Team Members, Trainers, Team Leads', n.team || 0)}</section>`;
}
function tcToolsHtml(){
  return `<h3 class="tc-eye tc-tools-h">Tools</h3><div class="tc-card tc-tools">${tcTools.map(t => `<button type="button" class="tc-tool" data-talent="${t.key}">${t.icon}<span>${tcEsc(t.label)}</span></button>`).join('')}</div>`;
}
function tcFoundHtml(){
  const words = tcFold(tcFind).split(/\s+/).filter(Boolean);
  const hits = tcData.people.filter(p => words.every(w => tcFold(p.name).includes(w)));
  if(!hits.length) return `<p class="tc-none">Nobody on the team by that name.</p>`;
  return `<ul class="tc-card tc-rows">${hits.slice(0, TC_FIND_MAX).map(tcPersonRowHtml).join('')}</ul>${hits.length > TC_FIND_MAX ? `<p class="tc-none">${hits.length - TC_FIND_MAX} more. Keep typing.</p>` : ''}`;
}
function tcPersonRowHtml(p){
  const words = `<span class="tc-av" aria-hidden="true">${tcEsc(tcIni(p.name))}</span><span class="tc-tx"><span class="tc-l1"><b>${tcEsc(p.name)}</b></span><span class="tc-meta">${tcEsc(p.sub)}</span></span>`;
  return `<li class="tc-row">${p.team ? `<button type="button" class="tc-who" data-tc-person="${tcEsc(p.name)}">${words}</button>` : `<span class="tc-who">${words}</span>`}<button type="button" class="tc-do" data-tc-check="${tcEsc(p.name)}" aria-label="Check in: ${tcEsc(p.name)}">Check in</button></li>`;
}

// The head is drawn once so a redraw never takes the keyboard away.
function tcRender(){
  const root = document.getElementById('talentRoot');
  if(!root || !tcShown()) return;
  root.classList.add('tc');
  if(!root.querySelector('.tc-top')){
    root.innerHTML = `<div class="tc-top"><h2 class="tc-title">Talent</h2>
        <label class="tc-find">${tcSvg('search')}<input type="search" id="tcFind" placeholder="Find someone" aria-label="Find someone" autocomplete="off" enterkeyhint="search"></label>
        <button type="button" class="tc-start" data-tc-start hidden>${tcSvg('flag', 16)}Start a trial</button></div><div id="tcBody"></div>`;
    const box = root.querySelector('#tcFind');
    box.addEventListener('input', () => { tcFind = box.value; tcDrawBody(); });
  }
  const box = root.querySelector('#tcFind');
  if(document.activeElement !== box && box.value !== tcFind) box.value = tcFind;
  root.querySelector('[data-tc-start]').hidden = !(tcData && tcData.may && tcData.may.start);
  tcDrawBody();
  tcDrawSheet();
}
function tcDrawBody(){
  const el = document.getElementById('tcBody');
  if(!el) return;
  let html;
  if(!tcData){
    html = tcError ? `<div class="tc-card tc-wait"><p>${tcEsc(tcError)}</p><button type="button" class="tc-do" data-tc-retry>Try again</button></div>` : '<p class="tc-none">Looking at who needs you…</p>';
    html += `<div class="tc-alone">${tcToolsHtml()}</div>`;          // the pages never wait on it
  } else if(tcFind.trim()){
    html = tcFoundHtml();
  } else {
    const needs = tcData.needs, week = tcData.week;
    html = `<div class="tc-page${tcMore ? ' is-more' : ''}">
      <section class="tc-where"><div class="tc-h"><h3>Where everyone is</h3></div><div class="tc-stages">${tcStagesHtml()}</div></section>
      <div class="tc-main">
        <section class="tc-needs"><div class="tc-h"><h3>Needs you</h3>${needs.length ? `<span class="tc-count">${needs.length}</span>` : ''}</div>${tcListHtml('needs', needs, TC_NEEDS_MAX, `<span class="tc-ok">${tcSvg('check', 16)}</span>Nobody is waiting on you.`)}</section>
        <section class="tc-week"><div class="tc-h"><h3>This week</h3></div>${tcListHtml('week', week, TC_WEEK_MAX, 'Nothing coming up in the next seven days.')}</section>
        <button type="button" class="tc-fold" data-tc-more aria-expanded="${tcMore}">${tcMore ? 'Show less' : 'Certification, growth plans, trials and tools'}</button>
        <section class="tc-strip">${tcTrialsHtml()}</section>
      </div>
      <div class="tc-side">${tcData.cert && typeof cwTalentCard === 'function' ? `<section class="tc-grow">${cwTalentCard(tcData.cert)}</section>` : ''}${tcData.growth && typeof grTalentCard === 'function' ? `<section class="tc-grow">${grTalentCard(tcData.growth)}</section>` : ''}${tcMonthHtml()}<section class="tc-toolbox">${tcToolsHtml()}</section></div>
    </div>`;
  }
  if(el.dataset.drawn !== html){ el.innerHTML = html; el.dataset.drawn = html; }
}
// What bottom-nav.js calls when the page opens: tools = [{key, label, icon}].
function tcActivate(tools){
  tcTools = tools;
  tcLoad(false);
  tcRender();
}

// ----- the sheets -----
function tcModal(){
  let el = document.getElementById('talentModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tc-overlay';
    el.id = 'talentModal';
    el.innerHTML = '<div class="sheet tc-sheet" role="dialog" aria-modal="true" aria-labelledby="tcSheetTitle"></div>';
    el.addEventListener('click', e => { if(e.target === el) tcCloseSheet(); });
    document.body.appendChild(el);
  }
  return el;
}
function tcCloseSheet(){ tcSheet = null; tcDrawSheet(); }
function tcOpenCheckin(name, rung){
  const p = tcPerson(name);
  if(!p) return;
  tcSheet = {type: 'checkin', name, rung: rung === 'back' ? '' : rung || '', label: rung && rung === p.rung ? p.rungLabel : '', how: '', note: '', busy: false, error: '',
    cid: 'tc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)};      // one id a check-in, so a second try never keeps it twice
  tcDrawSheet();
}
function tcSheetTitle(s){
  const first = tcFirst(s.name);
  if(!s.label) return `Check in with ${first}`;
  return s.label === 'Check back' ? `Check back in with ${first}` : `${first}’s ${s.label.charAt(0).toLowerCase() + s.label.slice(1)} check-in`;
}
function tcCheckinHtml(){
  const s = tcSheet, p = tcPerson(s.name);
  if(!p) return '';
  const facts = [];
  if(p.shifts != null) facts.push([p.shifts, p.shifts === 1 ? 'shift' : 'shifts']);
  if(p.weeks && p.weeks[1]) facts.push([`${p.weeks[0]} of ${p.weeks[1]}`, 'weeks of the plan']);
  else if(p.green[1]) facts.push([`${p.green[0]} of ${p.green[1]}`, 'positions green']);
  if(p.lastPea) facts.push([p.lastPea.score.toFixed(1), `latest PEA, ${tcEsc(p.lastPea.position)}`]);
  const how = (k, words) => `<button type="button" role="radio" aria-checked="${s.how === k}" class="tc-how${s.how === k ? ' is-on' : ''}" data-tc-how="${k}">${words}</button>`;
  return `<div class="tc-sheet-h"><span class="tc-av" aria-hidden="true">${tcEsc(tcIni(p.name))}</span><div><h3 id="tcSheetTitle">${tcEsc(tcSheetTitle(s))}</h3><p>${tcEsc(p.sub)}</p></div>
      <button type="button" class="tc-x" data-tc-close aria-label="Close">${tcSvg('x')}</button></div>
    ${facts.length ? `<div class="tc-facts">${facts.map(f => `<div><b>${f[0]}</b><span>${f[1]}</span></div>`).join('')}</div>` : ''}
    <h4 class="tc-eye">How are they doing?</h4>
    <div class="tc-hows" role="radiogroup" aria-label="How are they doing?">${how('well', 'Going well')}${how('support', 'Needs support')}</div>
    <h4 class="tc-eye">${s.how === 'support' ? 'What they need' : 'What you heard'}</h4>
    <textarea class="tc-note" id="tcNote" rows="3" maxlength="600" aria-label="${s.how === 'support' ? 'What they need' : 'What you heard'}" placeholder="${s.how === 'support' ? 'So the next leader knows. You’ll see them here again in a week.' : 'A line or two. They don’t see it.'}">${tcEsc(s.note)}</textarea>
    <p class="tc-err" role="alert"${s.error ? '' : ' hidden'}>${tcEsc(s.error)}</p>
    <button type="button" class="tc-save" data-tc-save${tcReady(s) ? '' : ' disabled'}>${s.busy ? 'Saving…' : 'Save check-in'}</button>
    ${p.checkins.length ? `<h4 class="tc-eye">Earlier check-ins</h4><ul class="tc-past">${p.checkins.map(c => `<li><span class="tc-past-l"><b>${tcEsc(tcDate(c.date))}</b> · ${tcEsc(c.by)}<span class="tc-tag is-${c.how === 'well' ? 'good' : 'warn'}">${c.how === 'well' ? 'Going well' : 'Needed support'}</span></span>${c.note ? `<span class="tc-past-n">${tcEsc(c.note)}</span>` : ''}${c.mine ? `<button type="button" class="tc-link" data-tc-undo="${tcEsc(c.id)}">Remove</button>` : ''}</li>`).join('')}</ul>` : ''}`;
}
function tcReady(s){ return !!s.how && !s.busy && (s.how !== 'support' || !!s.note.trim()); }
function tcStageHtml(){
  const s = tcData.stages.find(x => x.key === tcSheet.key);
  if(!s) return '';
  const who = s.people.map(tcPerson).filter(Boolean);
  return `<div class="tc-sheet-h"><div><h3 id="tcSheetTitle">${tcEsc(s.label)}</h3><p>${s.n === 1 ? '1 person' : `${s.n} people`}</p></div><button type="button" class="tc-x" data-tc-close aria-label="Close">${tcSvg('x')}</button></div>
    ${who.length ? `<ul class="tc-rows">${who.map(tcPersonRowHtml).join('')}</ul>` : '<p class="tc-none">Nobody right now.</p>'}`;
}
function tcDrawSheet(){
  const el = tcSheet && tcData ? tcModal() : document.getElementById('talentModal');
  if(!el) return;
  if(!tcSheet || !tcData || !tcOnPage()){ el.classList.remove('active'); return; }
  const sheet = el.querySelector('.sheet');
  const note = document.activeElement && document.activeElement.id === 'tcNote' ? document.activeElement.selectionStart : -1;
  sheet.innerHTML = tcSheet.type === 'checkin' ? tcCheckinHtml() : tcStageHtml();
  el.classList.add('active');
  if(note >= 0){ const box = sheet.querySelector('#tcNote'); if(box){ box.focus(); box.setSelectionRange(note, note); } }
}

async function tcPost(type, data, cid){
  let res, body = {};
  try{
    res = await fetch(`${API_BASE}/api/talent/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})});
    body = await res.json().catch(() => ({}));
  }catch(e){ return 'No signal. It’s still here: try again.'; }
  return res.ok ? '' : body.error || 'Not saved. Try again.';
}
async function tcSave(){
  const s = tcSheet;
  if(!s || s.type !== 'checkin' || !tcReady(s)) return;
  if(tcLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
  s.busy = true; s.error = '';
  tcDrawSheet();
  const err = await tcPost('checkin', {name: s.name, rung: s.rung, how: s.how, note: s.note.trim()}, s.cid);
  s.busy = false;
  if(err){ s.error = err; if(tcSheet === s) tcDrawSheet(); else tcToast(err); return; }
  if(tcSheet === s) tcCloseSheet();
  tcToast(s.how === 'well' ? 'Check-in saved' : `Saved. ${tcFirst(s.name)} is back here in a week.`);
  tcLoad(true);
}

// ----- where a tap goes -----
// Trials has its own page and sheets: wait until it holds its trials, then ask it.
async function tcOnTrials(then){
  launchShowTab('trials');
  window.scrollTo(0, 0);
  for(let i = 0; i < 80 && (typeof trData === 'undefined' || !trData); i++){
    if(typeof trError !== 'undefined' && trError && !trLoading) return;      // the page says why
    await new Promise(r => setTimeout(r, 100));
  }
  if(typeof trData !== 'undefined' && trData && trOnPage()) then();
}
function tcStartTrial(name, kind){
  if(tcLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
  tcOnTrials(() => {
    if(typeof window.trStartOpen === 'function'){          // Trials' own sheet, with the person filled in
      window.trStartOpen();
      if(!trSheet || trSheet.type !== 'start') return;
      Object.assign(trSheet, {name: name || '', kind: kind || trSheet.kind});
      trDrawSheet();
      if(name && typeof trpCheck === 'function') trpCheck();
      return;
    }
    trSheet = {type: 'start', kind: kind || 'trainer', name: name || '', coach: '', start: typeof today !== 'undefined' ? today : ''};
    trDrawSheet();
  });
}
function tcDo(r){
  if(!r) return;
  if(r.do === 'checkin') tcOpenCheckin(r.name, r.arg);
  else if(r.do === 'plan'){
    if(typeof thOpen !== 'undefined') thOpen.add(r.arg);
    if(typeof thFind !== 'undefined') thFind = '';
    launchShowTab('newhires');
    tcScrollTo(() => typeof thId === 'function' && document.getElementById(thId(r.arg)));
  }
  else if(r.do === 'trial') tcOnTrials(() => trOpenTrial(r.arg));
  else if(r.do === 'decide') tcOnTrials(() => {
    trOpenTrial(r.arg);
    if(typeof trpDecisionHtml === 'function'){ trStage = 'decision'; trRender(); }      // decided on the trial's own page
    else if(!tcLooking()){ trSheet = {type: 'decide', trial: r.arg, outcome: '', note: ''}; trDrawSheet(); }
  });
  else if(r.do === 'ready'){ launchShowTab('onboarding'); window.scrollTo(0, 0); }
  else if(r.do === 'start') tcStartTrial(r.name, 'trainer');
  else if(r.do === 'follow' || r.do === 'stuck') grOpenFollow(r.arg);      // growth goals: growth.js
  else if(r.do === 'goal') grOpenGoal(r.name);
  else if(r.do === 'cert' || r.do === 'certbook') cwOpen(r.name);          // the month's cutoff: cert-watch.js
}
async function tcScrollTo(find){
  for(let i = 0; i < 40; i++){
    const el = find();
    if(el){ el.scrollIntoView({block: 'start'}); window.scrollBy(0, -80); return; }
    await new Promise(r => setTimeout(r, 100));
  }
}

document.addEventListener('click', async e => {
  const inPage = e.target.closest('#talentRoot.tc'), inSheet = e.target.closest('#talentModal');
  if(!inPage && !inSheet) return;
  const q = sel => e.target.closest(sel);
  let b;
  if((b = q('[data-tc-do]'))){ const [list, i] = b.dataset.tcDo.split(':'); tcDo(tcData[list][+i]); return; }
  if((b = q('[data-tc-person]'))){ tcCloseSheet(); if(typeof pfOpenProfile === 'function') pfOpenProfile(b.dataset.tcPerson); window.scrollTo(0, 0); return; }
  if((b = q('[data-tc-check]'))){ const p = tcPerson(b.dataset.tcCheck); tcOpenCheckin(b.dataset.tcCheck, p && p.rung); return; }
  if((b = q('[data-tc-stage]'))){ tcSheet = {type: 'stage', key: b.dataset.tcStage}; tcDrawSheet(); return; }
  if((b = q('[data-tc-trial]'))){ const id = b.dataset.tcTrial; tcOnTrials(() => trOpenTrial(id)); return; }
  if((b = q('[data-tc-go]'))){ launchShowTab(b.dataset.tcGo); window.scrollTo(0, 0); return; }
  if((b = q('[data-tc-all]'))){ tcAll[b.dataset.tcAll] = true; tcDrawBody(); return; }
  if(q('[data-tc-more]')){ tcMore = !tcMore; tcDrawBody(); return; }
  if(q('[data-tc-retry]')){ tcError = ''; tcLoad(true); tcDrawBody(); return; }
  if(q('[data-tc-start]')){ tcStartTrial(); return; }
  if(q('[data-tc-close]')){ tcCloseSheet(); return; }
  if((b = q('[data-tc-how]'))){ tcSheet.how = b.dataset.tcHow; tcDrawSheet(); return; }
  if(q('[data-tc-save]')){ tcSave(); return; }
  if((b = q('[data-tc-undo]'))){
    const of = b.dataset.tcUndo;
    if(tcLooking()){ tcToast('View as: a look only. Nothing changes.'); return; }
    if(!(await hubConfirm({title: 'Remove this check-in?', body: 'It comes off their record and counts as not held.', ok: 'Remove', danger: true}))) return;
    const err = await tcPost('undo', {of}, 'tcu' + of.replace(/[^\w-]/g, ''));
    if(err) tcToast(err); else { tcCloseSheet(); tcLoad(true); }
  }
});
document.addEventListener('input', e => {
  if(e.target.id !== 'tcNote' || !tcSheet) return;
  tcSheet.note = e.target.value;
  const save = document.querySelector('#talentModal [data-tc-save]');
  if(save) save.disabled = !tcReady(tcSheet);        // never redrawn under the keyboard
});
document.addEventListener('keydown', e => { if(e.key === 'Escape' && tcSheet && !document.querySelector('.cf-scrim')) tcCloseSheet(); });
