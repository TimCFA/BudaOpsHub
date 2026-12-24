// ===== FORMS (Tim, Oct 21 2026) =====
// The store's Connecteam forms, rebuilt: the Forms tab is for everyone;
// whoever reads the submissions (directors, the manager PIN, the Admin Team)
// gets a Submissions switch at the top; directors and managers add their own
// forms in Manage → Forms. The engine (static/forms/forms-engine.js) draws
// every form from its definition (static/forms/form-definitions.js, plus the
// added ones from the server) and talks to forms_api.py. Leader-only forms
// and choices show once a leader signs in; the server checks again.

const FM_ENDPOINT = `${typeof API_BASE !== 'undefined' ? API_BASE : ''}/api/forms`;
// Buda only (Tim, Oct 23 2026): the forms don't ask which store, and the
// submissions don't split by store.
const FM_STORES = [{v: 'buda', l: 'Buda'}];
// The shared board's tab (Tim, Dec 12 2026: "lets change \"board\" to \"All\" or
// something that makes more sense"): it holds the team's repair and supply
// requests, not every form; Tim then picked "All Tickets" (Dec 12 2026: "Can we
// change \"Team\" to \"All Tickets\"").
const FM_BOARD_NAME = 'All Tickets';
let fmApp = null;            // the engine's form library, once mounted
let fmInbox = null;          // the engine's inbox, once mounted
let fmMode = '';             // 'board' | 'mine' | 'fill' | 'inbox' | 'uniforms' ('' until first drawn)
let fmFrom = 'fill';         // where Uniform orders' back button goes
let fmUniformsIn = '';       // which of the Uniform order and Uniform credit cards the mounted library has
let fmCustom = [];           // forms added in Manage (hidden ones too, for a manager)
let fmCustomLoaded = false;
let fmAccess = {};           // every form's {send, read, was} (forms_api.py), from /definitions
let fmAccessCanChange = false;  // a director: Manage → Forms changes who sends and reads
let fmAccessOpen = '';       // the form open in Manage → Forms' access list
let fmBuilder = null;        // the form open in the builder
let fmBuilderNote = '';

function fmIsLeader(){
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  return typeof acUser !== 'undefined' && !!acUser && ['lead', 'admin', 'director'].includes(acUser.role);
}
// The Board and Mine (form-board.js; Tim, Dec 11 2026): the Board for anyone
// signed in by name or a manager session, Mine for someone signed in by name.
function fmCanBoard(){ return !!fmMe() || (typeof launchManager !== 'undefined' && !!launchManager); }
function fmCanMine(){ return !!fmMe() && !(typeof vaActive === 'function' && vaActive()); }
function fmCanInbox(){
  if(typeof launchManager !== 'undefined' && launchManager) return true;
  return typeof acUser !== 'undefined' && !!acUser && acUser.role === 'admin';
}
// Uniform orders live in Forms too (Tim, Oct 23 2026): a card that opens
// the order page (uniform-orders.js) here, for manager sessions as before,
// since the orders are in the private 'orders' section.
function fmUniformsShown(){ return typeof uoShown === 'function' && uoShown() && !!document.getElementById('uniformsRoot'); }
const FM_UNIFORM_CARD = {id: 'uniform_order', title: 'Uniform order', title_es: 'Pedido de uniforme', category: 'people', icon: 'shirt', audience: 'leaders',
  blurb: 'Fill it in with the team member; it comes out of their paycheck', blurb_es: 'Llénalo con el miembro del equipo; se descuenta de su cheque',
  keywords: ['uniform', 'shirt', 'jacket', 'outerwear', 'pants', 'order', 'uniforme', 'pedido'], open: () => fmOpenUniforms('new')};
// Each form with who sends it and who reads it as Manage → Forms has them
// (Tim, Dec 17 2026: "how do i change access to form to different levels").
// `send` is the level; a Team Leads and up or Directors and Admin form wears
// the engine's Leaders lock, a sensitive one is any read narrower than the
// inbox's. The server checks every send and read again.
function fmWithAccess(d){
  const a = fmAccess[d.id];
  if(!a) return d;
  return {...d, send: a.send, audience: ['lead', 'directors'].includes(a.send) ? 'leaders' : 'all', sensitive: a.read !== 'inbox'};
}
// A public form (the Applicant Questionnaire, filled in by applicants at
// /apply) shows in Forms to leaders only, to hand over on their own phone.
function fmDefs(){
  return [...(window.OPS_FORM_DEFINITIONS || []).filter(d => !d.public || fmIsLeader()), ...fmCustom.filter(d => !d.hidden)].map(fmWithAccess);
}
// Is the person holding the phone at this sending level? Read from acUser /
// siIdentity / launchManager, so View as shows a level's own Forms.
function fmLevelOk(level){
  if(!level || level === 'all') return true;
  const mgr = typeof launchManager !== 'undefined' && !!launchManager;
  const role = typeof acUser !== 'undefined' && acUser ? acUser.role : '';
  if(level === 'trainer') return fmIsLeader() || (typeof siTrainerOrUp === 'function' && siTrainerOrUp());
  if(level === 'lead') return fmIsLeader();
  return mgr || ['admin', 'director'].includes(role);
}
const FM_SEND_KEYS = ['trainer', 'lead', 'directors'];
const fmLevelKey = () => FM_SEND_KEYS.map(fmLevelOk).join('');
// Directors' uniform credit (team-extras.js; Tim, Oct 28 2026): a card that
// opens the request sheet, for a director signed in as themselves.
const FM_CREDIT_CARD = {id: 'uniform_credit', title: 'Uniform credit', title_es: 'Crédito de uniforme', category: 'people', icon: 'shirt', audience: 'leaders',
  blurb: 'Directors: send a receipt against your $500 a year; the admin team approves it', blurb_es: 'Directores: envía un recibo contra tus $500 al año; el equipo administrativo lo aprueba',
  keywords: ['uniform', 'credit', 'receipt', 'director', 'crédito', 'recibo'], open: () => { if(typeof apOpenCredit === 'function') apOpenCredit(); }};
const fmCreditShown = () => typeof apCreditShown === 'function' && apCreditShown();
function fmLibraryDefs(){
  return [...fmDefs().filter(d => fmLevelOk(d.send)), ...(fmUniformsShown() ? [FM_UNIFORM_CARD] : []), ...(fmCreditShown() ? [FM_CREDIT_CARD] : [])];
}
function fmOpenUniforms(pane){
  if(!fmUniformsShown()) return;
  if(fmMode !== 'uniforms') fmFrom = fmMode;
  fmMode = 'uniforms';
  if(pane && typeof uoPane !== 'undefined') uoPane = pane;
  renderForms();
  try{ document.getElementById('formsRoot').scrollIntoView({block: 'start'}); }catch(e){ /* ignore */ }
}
function fmUniformLinkHtml(){
  const open = typeof uoOpenCount === 'function' ? uoOpenCount() : 0;
  return `<button type="button" class="fm-uo-link" data-fm-uniforms="orders">
    <span class="fm-uo-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3.5L3 6.5l2 4.5 3-1.2V21h8V9.8l3 1.2 2-4.5-5-3c-.6 1.5-2.1 2.4-4 2.4S8.6 5 8 3.5z"/></svg></span>
    <span class="fm-uo-tx"><b>Uniform orders</b><small>${open ? `${open} open` : 'None open'} · mark them ordered and handed out</small></span>
    <span class="fm-uo-chev" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg></span>
  </button>`;
}
// Names on the schedule around today, for the name boxes' suggestions.
function fmRoster(){
  const names = new Set();
  [fohRoster, bohRoster].forEach(r => Object.keys(r || {}).forEach(iso => {
    if(iso >= fcAddDaysSafe(today, -14) && iso <= fcAddDaysSafe(today, 7)) (r[iso] || []).forEach(p => { if(p && p.name) names.add(p.name); });
  }));
  return [...names].filter(n => !(typeof teamHasLeft === 'function' && teamHasLeft(n))).sort();   // not who has left
}

async function fmLoadCustom(){
  try{
    const res = await fetch(`${FM_ENDPOINT}/definitions`, {cache: 'no-store'});
    if(!res.ok) return;
    const data = await res.json();
    fmCustom = Array.isArray(data.forms) ? data.forms : [];
    fmAccess = data.access && typeof data.access === 'object' ? data.access : {};
    fmAccessCanChange = !!data.canChange;
    fmCustomLoaded = true;
  }catch(e){ /* offline: the built-in forms still work */ }
}

async function renderForms(){
  const root = document.getElementById('formsRoot');
  if(!root || typeof OpsForms === 'undefined') return;
  if(!fmCustomLoaded) await fmLoadCustom();
  // Forms opens on Send a form (Tim, Dec 12 2026: "make it so that the
  // first one that pops up is send form instead of board"); the Admin Team's
  // opens on the Inbox, where they move the requests along.
  if(!fmMode) fmMode = typeof acUser !== 'undefined' && acUser && acUser.role === 'admin' && fmCanInbox() ? 'inbox' : 'fill';
  if(fmMode === 'uniforms' && !fmUniformsShown()) fmMode = 'fill';
  if(fmMode === 'inbox' && !fmCanInbox()) fmMode = 'fill';
  if(fmMode === 'board' && !fmCanBoard()) fmMode = 'fill';
  if(fmMode === 'mine' && !fmCanMine()) fmMode = fmCanBoard() ? 'board' : 'fill';
  if(fmFrom === 'inbox' && !fmCanInbox()) fmFrom = 'fill';
  const sw = document.getElementById('formsSwitch');
  const tabs = [['fill', fmCanInbox() ? 'Send' : 'Send a form'], fmCanBoard() && ['board', FM_BOARD_NAME], fmCanMine() && ['mine', 'Mine'], fmCanInbox() && ['inbox', 'Inbox']].filter(Boolean);
  sw.innerHTML = tabs.length > 1 ? `
    <div class="fm-switch" role="tablist" aria-label="Forms">
      ${tabs.map(([m, l]) => `<button type="button" role="tab" aria-selected="${fmMode === m}" class="${fmMode === m ? 'is-on' : ''}" data-fm-mode="${m}">${l}</button>`).join('')}
    </div>` : '';
  const board = document.getElementById('formsBoard');
  board.hidden = fmMode !== 'board' && fmMode !== 'mine';
  if(typeof fbMineLine === 'function') fbMineLine(document.getElementById('formsMineLine'), fmMode === 'fill' && fmCanMine());
  if(!board.hidden){
    document.getElementById('formsFill').hidden = true;
    document.getElementById('formsInbox').hidden = true;
    document.getElementById('formsUniforms').hidden = true;
    document.getElementById('formsUniformLink').hidden = true;
    sw.hidden = false;
    if(typeof fbRender === 'function') fbRender(fmMode, board);
    return;
  }
  const fill = document.getElementById('formsFill'), inbox = document.getElementById('formsInbox');
  const uniforms = document.getElementById('formsUniforms'), link = document.getElementById('formsUniformLink');
  sw.hidden = fmMode === 'uniforms';
  fill.hidden = fmMode !== 'fill';
  inbox.hidden = fmMode !== 'inbox';
  uniforms.hidden = fmMode !== 'uniforms';
  link.hidden = !(fmMode === 'inbox' && fmUniformsShown());
  link.innerHTML = link.hidden ? '' : fmUniformLinkHtml();
  if(fmMode === 'uniforms'){
    document.getElementById('formsUniformsBack').lastChild.textContent = fmFrom === 'inbox' ? ' Inbox' : ' All forms';
    renderUniformsView();
    return;
  }
  if(fmMode === 'fill'){
    // The Uniform order card comes and goes with a manager sign-in, the
    // Uniform credit card with a director's own.
    // So do the forms a sending level opens (a sign-in, View as).
    const shown = `${fmUniformsShown()}|${fmCreditShown()}|${fmLevelKey()}`;
    if(fmApp && fmUniformsIn !== shown){ fmHashDone = false; fmApp = null; fill.innerHTML = ''; fill.className = ''; }
    if(!fmApp){
      fmUniformsIn = shown;
      fmApp = OpsForms.mount(fill, {endpoint: FM_ENDPOINT, definitions: fmLibraryDefs(), isLeader: fmIsLeader(), roster: fmRoster(), stores: FM_STORES,
        signedIn: fmSignedIn, me: fmMe, needSignIn: fmNeedSignIn, quick: FM_QUICK});
    }
    else fmApp.setLeader(fmIsLeader());
    fmFromHash();
  } else {
    if(!fmInbox) fmInbox = OpsForms.mountInbox(inbox, {endpoint: FM_ENDPOINT, definitions: fmDefs(), stores: FM_STORES,
      // The approved vendor on a repair ticket (vendors.js), a Certification Review's pass (certification.js).
      ticketExtra: (sub, def) => (typeof crtTicketCard === 'function' && crtTicketCard(sub)) || (typeof avTicketCard === 'function' ? avTicketCard(sub, def) : null)});
    else fmInbox.refresh();
  }
}

// Most used (Tim, Dec 12 2026: "make it a little more easy to see and more
// accessible for the team"): four big tiles over Send a form's list, each
// opening its form already pointed at the need.
const FM_QUICK = [
  {id: 'repair_request', preset: {kind: 'repair'}, icon: 'wrench', l: "Something's broken", l_es: 'Algo está roto', sub: 'Repair request', sub_es: 'Reparación'},
  {id: 'repair_request', preset: {kind: 'supplies'}, icon: 'box', l: 'We need supplies', l_es: 'Necesitamos suministros', sub: 'Supply request', sub_es: 'Suministros'},
  {id: 'time_punch', icon: 'clock', l: 'Fix my time punch', l_es: 'Corregir mi marcación', sub: 'Time Punch Adjustment', sub_es: 'Ajuste de marcación'},
  {id: 'ask_hr', icon: 'chat', l: 'Ask HR', l_es: 'Preguntar a RR. HH.', sub: 'Payroll, time off, benefits', sub_es: 'Nómina, días libres, beneficios'}
];

// Sending a form takes a sign-in (Tim, Dec 7 2026: "Form completion should
// require someone to be signed in"), a name or the manager PIN; the server
// checks again. Every "Your name" starts as the signed-in name ("an autofill
// option for names"), still free to change. A form tapped while signed out
// opens once they sign in.
function fmSignedIn(){ return typeof siSignedIn === 'function' ? siSignedIn() : true; }
function fmMe(){ return typeof acUser !== 'undefined' && acUser && acUser.name ? acUser.name : ''; }
let fmPending = '';
function fmNeedSignIn(def){
  fmPending = def && def.id ? def.id : '';
  if(typeof siOpen === 'function') siOpen('Sign in with your clock-in PIN to fill out a form.');
}

// Open one form from anywhere (Hub's Feedback tile), or from the address:
// /forms#feedback opens the Feedback form, a link Tim can text the team.
const FM_HASH_FORMS = {feedback: 'hub_feedback'};
async function fmOpenForm(id, preset){
  if(typeof launchShowTab === 'function') launchShowTab('forms');
  fmMode = 'fill';
  await renderForms();
  if(fmApp) fmApp.open(id, preset);
  window.scrollTo(0, 0);
}
let fmHashDone = false;
function fmFromHash(){
  if(fmHashDone) return;
  const id = FM_HASH_FORMS[(location.hash || '').slice(1)];
  if(!id || !document.getElementById('formsView').classList.contains('active')) return;
  fmHashDone = true;
  fmOpenForm(id);
}

// After a sign-in change: leader forms in or out, the Submissions switch.
function fmSync(){
  if(fmApp) fmApp.setLeader(fmIsLeader());
  if(fmPending && fmSignedIn() && fmApp){ const id = fmPending; fmPending = ''; fmApp.open(id); }
  if(!fmCanInbox() && fmInbox){ fmInbox = null; document.getElementById('formsInbox').innerHTML = ''; }
  if(document.getElementById('formsView').classList.contains('active')) renderForms();
}

// Start over with the latest forms (after one is added or changed).
function fmRemount(){
  fmApp = null; fmInbox = null;
  ['formsFill', 'formsInbox'].forEach(id => { const el = document.getElementById(id); if(el){ el.innerHTML = ''; el.className = ''; } });
}

document.getElementById('formsSwitch').addEventListener('click', e => {
  const b = e.target.closest('[data-fm-mode]');
  if(!b) return;
  fmMode = b.dataset.fmMode;
  renderForms();
});
document.getElementById('formsRoot').addEventListener('click', e => {
  const go = e.target.closest('[data-fm-uniforms]');
  if(go){ fmOpenUniforms(go.dataset.fmUniforms); return; }
  if(e.target.closest('#formsUniformsBack')){ fmMode = fmFrom; renderForms(); }
});

// ===== Manage → Forms: the forms directors and managers add =====
const FM_TYPES = [
  ['text', 'Short answer'], ['textarea', 'Paragraph'], ['person', 'A name'], ['number', 'Number'], ['currency', 'Dollar amount'],
  ['date', 'Date'], ['time', 'Time'], ['choice', 'Pick one'], ['multi', 'Pick any'], ['yesno', 'Yes / No'],
  ['photo', 'Photos'], ['signature', 'Signature']
];
const FM_CATEGORIES = [['ops', 'Around the restaurant'], ['people', 'Team & HR'], ['money', 'Money & receipts'], ['safety', 'Report an incident']];

function fmNewQuestion(){ return {type: 'text', label: '', label_es: '', required: true, options: []}; }
function fmBlankForm(){ return {title: '', title_es: '', blurb: '', category: 'ops', audience: 'all', sensitive: false, askStore: true, hidden: false, fields: [{...fmNewQuestion(), type: 'person', label: 'Your name', label_es: 'Tu nombre'}, fmNewQuestion()]}; }
// A saved form back into the builder (its store question is the builder's checkbox).
function fmEditable(d){
  return {...d, fields: (d.fields || []).filter(f => f.type !== 'store').map(f => ({...f, options: (f.options || []).map(o => ({l: o.l, l_es: o.l_es || ''}))}))};
}

// Who can send each form and who reads what's sent (Tim, Dec 17 2026: he
// picked a setting on every form, built-in ones too). A director taps a form
// open and picks; each tap saves (forms_api.py /access, which checks again).
const FM_SEND = [['all', 'Everyone', 'Anyone signed in'], ['trainer', 'Trainers and up', 'Trainers, Team Leads, directors, Admin'],
  ['lead', 'Team Leads and up', 'Team Leads, directors, Admin, the manager PIN'], ['directors', 'Directors and Admin', 'Anyone who opens Manage']];
const FM_READ = [['inbox', 'Directors, Admin and the manager PIN', "Everyone who reads the Forms inbox", 'the Forms inbox'],
  ['admin', 'Directors and Admin', 'Not the shared manager PIN'], ['directors', 'Directors only', 'Not the Admin Team or the manager PIN']];
const fmLabel = (list, v) => (list.find(x => x[0] === v) || list[0])[1];
const fmShort = (list, v) => { const x = list.find(y => y[0] === v) || list[0]; return x[3] || x[1]; };
const fmAccChanged = a => !!a && !!a.was && (a.send !== a.was.send || a.read !== a.was.read);

function fmAccessRowHtml(d){
  const a = fmAccess[d.id];
  if(!a) return '';
  const open = fmAccessCanChange && fmAccessOpen === d.id;
  // The Applicant Questionnaire is sent by applicants at /apply with no
  // sign-in (forms_api.py `public`): who sends it is fixed, who reads it isn't.
  const sendLabel = a.public ? 'Applicants at /apply, no sign-in' : fmLabel(FM_SEND, a.send);
  const line = `Sends: ${sendLabel} · Reads: ${fmShort(FM_READ, a.read)}`;
  const head = `<span class="fm-list-t"><b>${escapeHtml(d.title)}</b><small>${escapeHtml(line)}</small></span>
    ${fmAccChanged(a) ? '<span class="fm-acc-chip">Changed</span>' : ''}`;
  if(!fmAccessCanChange) return `<li class="fm-acc-li">${head}</li>`;
  const opts = (list, cur, key, was) => `<div class="fm-acc-opts${list.length === 3 ? ' is-3' : ''}" role="group">${list.map(([v, l, help]) => `
      <button type="button" class="fm-acc-opt${v === cur ? ' is-on' : ''}" aria-pressed="${v === cur}" data-${key}="${v}">
        <b>${l}</b><small>${help}${v === was ? ' · as built' : ''}</small></button>`).join('')}</div>`;
  return `<li class="fm-acc-li${open ? ' is-open' : ''}">
    <button type="button" class="fm-acc-row" data-fm-acc="${escapeHtml(d.id)}" aria-expanded="${open}">${head}
      <svg class="fm-acc-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>
    ${open ? `<div class="fm-acc-open" data-fm-acc-id="${escapeHtml(d.id)}">
      <div class="fm-acc-lab">Who can send it</div>${a.public ? '<p class="fm-note">Applicants, at /apply, with no sign-in. That can’t change.</p>' : opts(FM_SEND, a.send, 'fm-send', a.was.send)}
      <div class="fm-acc-lab">Who reads what's sent</div>${opts(FM_READ, a.read, 'fm-read', a.was.read)}
      ${fmAccChanged(a) ? '<button type="button" class="btn btn-ghost fm-sm" data-fm-acc-reset>Back to how it was built</button>' : ''}
    </div>` : ''}
  </li>`;
}

function fmAccessHtml(){
  const all = [...(window.OPS_FORM_DEFINITIONS || []), ...fmCustom].filter(d => fmAccess[d.id]);
  if(!all.length) return '';
  const cats = window.OPS_FORM_CATEGORIES || FM_CATEGORIES.map(([id, l]) => ({id, l}));
  const groups = cats.map(c => [c.l, all.filter(d => d.category === c.id)]);
  const rest = all.filter(d => !cats.some(c => c.id === d.category));
  if(rest.length) groups.push(['Other', rest]);
  return `
    <section class="fm-acc">
      <h3 class="fm-acc-h">Who can send and read each form</h3>
      <p class="fm-note">${fmAccessCanChange ? 'Tap a form to change who can send it and who reads what comes in. It changes on every phone at once.' : 'Only a director changes who can send and read a form.'}</p>
      ${groups.filter(([, list]) => list.length).map(([l, list]) => `
        <div class="fm-acc-cat">${escapeHtml(l)}</div>
        <ul class="fm-list fm-acc-list">${list.map(fmAccessRowHtml).join('')}</ul>`).join('')}
    </section>`;
}

async function fmSaveAccess(id, change){
  const res = await fetch(`${FM_ENDPOINT}/access/${encodeURIComponent(id)}`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(change)});
  const data = await res.json().catch(() => ({}));
  if(!res.ok) throw new Error(data.error || 'Could not save that');
  fmAccess[id] = data.access;
  fmRemount();
}

async function renderFormsManage(){
  const root = document.getElementById('formsManageRoot');
  if(!root) return;
  await fmLoadCustom();
  if(fmBuilder){ root.innerHTML = fmBuilderHtml(); return; }
  root.innerHTML = `
    ${fmAccessHtml()}
    <h3 class="fm-acc-h">Forms you added</h3>
    <p class="fm-note">The store's ${(window.OPS_FORM_DEFINITIONS || []).length} forms are built in. Add your own here: they show on the Forms tab right away, and what's sent comes to the Forms inbox.</p>
    ${fmCustom.length ? `<ul class="fm-list">${fmCustom.map(d => `
      <li class="${d.hidden ? 'is-hidden' : ''}">
        <span class="fm-list-t"><b>${escapeHtml(d.title)}</b><small>${(d.fields || []).filter(f => f.type !== 'store').length} questions${d.hidden ? ' · hidden' : ''}</small></span>
        <button type="button" class="btn btn-ghost fm-sm" data-fm-edit="${escapeHtml(d.id)}">Edit</button>
        <button type="button" class="btn btn-ghost fm-sm" data-fm-hide="${escapeHtml(d.id)}">${d.hidden ? 'Show' : 'Hide'}</button>
      </li>`).join('')}</ul>` : '<p class="fm-note">No forms added yet.</p>'}
    <button type="button" class="btn btn-primary fm-add" data-fm-new>Add a form</button>`;
}

function fmBuilderHtml(){
  const d = fmBuilder;
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}"${v === cur ? ' selected' : ''}>${l}</option>`).join('');
  return `
    <div class="fm-b">
      <div class="fm-b-row"><label>Title<input data-fm-f="title" value="${escapeHtml(d.title)}" maxlength="80" placeholder="e.g. Catering Order Check"></label>
        <label>Title in Spanish <small>optional</small><input data-fm-f="title_es" value="${escapeHtml(d.title_es || '')}" maxlength="80"></label></div>
      <label>One line about it <small>optional</small><input data-fm-f="blurb" value="${escapeHtml(d.blurb || '')}" maxlength="140"></label>
      <label>Section<select data-fm-f="category">${opt(FM_CATEGORIES, d.category)}</select></label>
      <label class="fm-check"><input type="checkbox" data-fm-f="askStore"${d.askStore ? ' checked' : ''}> Ask which store</label>
      ${d.id ? '' : '<p class="fm-note">Everyone can send it and the Forms inbox reads it. Change that under Who can send and read each form once it is added.</p>'}
      <div class="fm-b-qs">${d.fields.map((f, i) => `
        <div class="fm-q" data-fm-q="${i}">
          <div class="fm-q-head"><b>${i + 1}</b>
            <select data-fm-qf="type" aria-label="Kind of answer">${opt(FM_TYPES, f.type)}</select>
            <label class="fm-check"><input type="checkbox" data-fm-qf="required"${f.required ? ' checked' : ''}> Required</label>
            <span class="fm-q-move">
              <button type="button" class="fm-icon" data-fm-move="-1" aria-label="Move up"${i === 0 ? ' disabled' : ''}>↑</button>
              <button type="button" class="fm-icon" data-fm-move="1" aria-label="Move down"${i === d.fields.length - 1 ? ' disabled' : ''}>↓</button>
              <button type="button" class="fm-icon" data-fm-remove aria-label="Remove question"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
            </span>
          </div>
          <input data-fm-qf="label" value="${escapeHtml(f.label)}" maxlength="200" placeholder="The question">
          <input data-fm-qf="label_es" value="${escapeHtml(f.label_es || '')}" maxlength="200" placeholder="In Spanish (optional)">
          ${f.type === 'choice' || f.type === 'multi' ? `<textarea data-fm-qf="options" rows="3" placeholder="One choice per line (at least two)">${escapeHtml((f.options || []).map(o => o.l).join('\n'))}</textarea>` : ''}
        </div>`).join('')}</div>
      <button type="button" class="btn btn-ghost fm-sm" data-fm-addq>+ Add a question</button>
      ${fmBuilderNote ? `<p class="fm-err" role="alert">${escapeHtml(fmBuilderNote)}</p>` : ''}
      <div class="fm-b-bar">
        <button type="button" class="btn btn-ghost" data-fm-cancel>Cancel</button>
        <button type="button" class="btn btn-primary" data-fm-save>${d.id ? 'Save changes' : 'Add the form'}</button>
      </div>
    </div>`;
}

// What's typed in the builder back into fmBuilder (before any redraw).
function fmReadBuilder(){
  const root = document.getElementById('formsManageRoot');
  root.querySelectorAll('[data-fm-f]').forEach(el => { fmBuilder[el.dataset.fmF] = el.type === 'checkbox' ? el.checked : el.value; });
  root.querySelectorAll('[data-fm-q]').forEach(q => {
    const f = fmBuilder.fields[+q.dataset.fmQ];
    q.querySelectorAll('[data-fm-qf]').forEach(el => {
      const k = el.dataset.fmQf;
      if(k === 'required') f.required = el.checked;
      else if(k === 'options') f.options = el.value.split('\n').map(l => l.trim()).filter(Boolean).map(l => ({l}));
      else f[k] = el.value;
    });
  });
}

async function fmSaveForm(form){
  const res = await fetch(`${FM_ENDPOINT}/definitions`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(form)});
  const data = await res.json().catch(() => ({}));
  if(!res.ok) throw new Error(data.error || 'Could not save the form');
  fmCustomLoaded = false;
  fmRemount();
  return data.form;
}

document.getElementById('formsManageRoot').addEventListener('click', async e => {
  const accRow = e.target.closest('[data-fm-acc]');
  if(accRow){ fmAccessOpen = fmAccessOpen === accRow.dataset.fmAcc ? '' : accRow.dataset.fmAcc; renderFormsManage(); return; }
  const pick = e.target.closest('[data-fm-send], [data-fm-read], [data-fm-acc-reset]');
  const panel = pick && pick.closest('[data-fm-acc-id]');
  if(panel){
    const id = panel.dataset.fmAccId, a = fmAccess[id];
    if(!a) return;
    const change = pick.dataset.fmSend ? {send: pick.dataset.fmSend} : pick.dataset.fmRead ? {read: pick.dataset.fmRead} : {...a.was};
    if((change.send || a.send) === a.send && (change.read || a.read) === a.read) return;
    // Letting more people read a form built for fewer asks once first.
    const wider = change.read && FM_READ.findIndex(x => x[0] === change.read) < FM_READ.findIndex(x => x[0] === a.read);
    if(wider && a.was.read !== 'inbox' && FM_READ.findIndex(x => x[0] === change.read) < FM_READ.findIndex(x => x[0] === a.was.read)){
      const d = [...(window.OPS_FORM_DEFINITIONS || []), ...fmCustom].find(x => x.id === id);
      const ok = typeof hubConfirm === 'function' ? await hubConfirm({title: 'Let more people read these?',
        body: `${d ? d.title : 'This form'} was built for ${fmLabel(FM_READ, a.was.read).toLowerCase()}. ${fmLabel(FM_READ, change.read)} will read every one sent, past ones too.`,
        ok: 'Let them read it', danger: true}) : true;
      if(!ok) return;
    }
    try{ await fmSaveAccess(id, change); showToast('Saved'); }
    catch(err){ showToast(err.message); }
    renderFormsManage();
    return;
  }
  if(e.target.closest('[data-fm-new]')){ fmBuilder = fmBlankForm(); fmBuilderNote = ''; renderFormsManage(); return; }
  const edit = e.target.closest('[data-fm-edit]');
  if(edit){ const d = fmCustom.find(x => x.id === edit.dataset.fmEdit); if(d){ fmBuilder = fmEditable(d); fmBuilderNote = ''; renderFormsManage(); } return; }
  const hide = e.target.closest('[data-fm-hide]');
  if(hide){
    const d = fmCustom.find(x => x.id === hide.dataset.fmHide);
    if(!d) return;
    try{ await fmSaveForm({...fmEditable(d), hidden: !d.hidden}); showToast(d.hidden ? 'Shown on the Forms tab' : 'Hidden from the Forms tab'); }
    catch(err){ showToast(err.message); }
    renderFormsManage();
    return;
  }
  if(!fmBuilder) return;
  fmReadBuilder();
  if(e.target.closest('[data-fm-cancel]')){ fmBuilder = null; renderFormsManage(); return; }
  if(e.target.closest('[data-fm-addq]')){ fmBuilder.fields.push(fmNewQuestion()); renderFormsManage(); return; }
  const q = e.target.closest('[data-fm-q]');
  const move = e.target.closest('[data-fm-move]');
  if(q && move){
    const i = +q.dataset.fmQ, j = i + (+move.dataset.fmMove);
    if(j >= 0 && j < fmBuilder.fields.length) [fmBuilder.fields[i], fmBuilder.fields[j]] = [fmBuilder.fields[j], fmBuilder.fields[i]];
    renderFormsManage();
    return;
  }
  if(q && e.target.closest('[data-fm-remove]')){ fmBuilder.fields.splice(+q.dataset.fmQ, 1); renderFormsManage(); return; }
  if(e.target.closest('[data-fm-save]')){
    const btn = e.target.closest('[data-fm-save]');
    btn.disabled = true;
    try{
      const saved = await fmSaveForm(fmBuilder);
      fmBuilder = null; fmBuilderNote = '';
      showToast(`"${saved.title}" is on the Forms tab`);
    }catch(err){ fmBuilderNote = err.message; }
    renderFormsManage();
  }
});
// A new kind of answer may add or drop the choices box.
document.getElementById('formsManageRoot').addEventListener('change', e => {
  if(fmBuilder && e.target.matches('[data-fm-qf="type"]')){ fmReadBuilder(); renderFormsManage(); }
});
