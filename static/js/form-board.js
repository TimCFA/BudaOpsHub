// ===== FORMS: THE BOARD AND MINE (Tim, Dec 11 2026) =====
// "Make it plainly obvious which items have been moved to in-progress, done,
// whatever ... this platform is meant to create visibility from our team to
// know what tasks she is working on and the progress of each one" (Aaliyah,
// the Admin Team, moves them in the inbox, forms-engine.js). Two views on the
// Forms page, beside Send a form (forms.js):
//
//   Board  everyone signed in: where each Repair or Supply Request stands
//          (Tim: "Only repair or supply requests should go on the shared
//          board for now"; forms_api.py BOARD_FORMS). What is being worked
//          on now on a navy banner, then Working on it, Waiting, New, and
//          Done this week folded. Never who sent it.
//   Mine   someone signed in by name: everything they sent, each with its
//          steps (Sent, Seen, Working on it or Waiting, Done) and the notes
//          (a sensitive form's steps only). The server says what's theirs.
//
// One read each (/api/forms/board, /api/forms/mine), at most every FB_EVERY
// while open. English only for now. Prefix fb. Tests: tests/test_form_board.py.
const FB_EVERY = 30 * 1000;
const FB_STEPS = ['Sent', 'Seen', 'Working on it', 'Done'];
const FB_LABEL = {new: 'New', seen: 'Seen', in_progress: 'Working on it', waiting: 'Waiting', done: 'Done'};
const FB_WAITING = {vendor: 'a vendor', part: 'a part', approval: 'an approval', director: 'a director', other: 'something else'};
let fbData = {board: null, mine: null}, fbAt = {board: 0, mine: 0}, fbErr = {board: '', mine: ''};
let fbOpen = '', fbShowDone = false;

function fbEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function fbWaitText(w){ return w && FB_WAITING[w] ? `Waiting on ${FB_WAITING[w]}` : 'Waiting'; }
function fbStatusText(it){ return it.status === 'waiting' ? fbWaitText(it.waitingOn) : (FB_LABEL[it.status] || 'New'); }
// How far along: Sent 1, Seen 2, Working on it or Waiting 3, Done 4.
function fbStage(status){ return ({new: 1, seen: 2, in_progress: 3, waiting: 3, done: 4})[status] || 1; }
function fbAgo(ms){
  if(!ms) return '';
  const s = (Date.now() - ms) / 1000;
  if(s < 60) return 'just now';
  if(s < 3600) return `${Math.floor(s / 60)}m ago`;
  if(s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if(s < 86400 * 2) return 'yesterday';
  if(s < 86400 * 7) return new Date(ms).toLocaleDateString('en-US', {weekday: 'short'});
  return new Date(ms).toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}
function fbWhen(ms){ return ms ? new Date(ms).toLocaleString('en-US', {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : ''; }
function fbDaysOpen(it){ return it.status === 'done' ? 0 : Math.floor((Date.now() - (it.createdAt || Date.now())) / 86400000); }

async function fbLoad(which, force){
  if(!force && fbData[which] && Date.now() - fbAt[which] < FB_EVERY) return;
  fbAt[which] = Date.now();
  try{
    const res = await fetch(`${FM_ENDPOINT}/${which}`, {credentials: 'same-origin', cache: 'no-store'});
    const data = await res.json().catch(() => ({}));
    if(!res.ok){ fbErr[which] = data.error || "Couldn't load it. Try again."; return; }
    fbErr[which] = '';
    fbData[which] = Array.isArray(data.items) ? data.items : [];
  }catch(e){ fbErr[which] = fbData[which] ? '' : "Couldn't reach the hub. Check the signal and try again."; }
}

function fbTrackHtml(it, labels){
  const n = fbStage(it.status), done = it.status === 'done';
  return `<div class="fb-track" aria-hidden="true">${[1, 2, 3, 4].map(i => `<i class="${i <= n ? (done ? 'is-done' : 'is-on') : ''}"></i>`).join('')}</div>
    ${labels ? `<div class="fb-track-l">${FB_STEPS.map((l, i) => `<span${i + 1 === n ? ' class="is-now"' : ''}>${i === 2 && it.status === 'waiting' ? 'Waiting' : l}</span>`).join('')}</div>` : ''}`;
}
// A form's own name (the server only knows its id); a repair's title is the item itself.
function fbTitle(it){
  const d = it.formId !== 'repair_request' && typeof fmDefs === 'function' ? fmDefs().find(x => x.id === it.formId) : null;
  return (d && d.title) || it.title;
}
function fbPill(it){ return `<span class="fb-pill s-${fbEsc(it.status || 'new')}">${fbEsc(FB_LABEL[it.status] || 'New')}</span>`; }
const FB_IC = {
  repair: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>',
  supplies: '<path d="M21 8l-9-5-9 5v8l9 5 9-5zM3 8l9 5 9-5M12 13v8"/>',
  form: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 13h6M9 17h6"/>'
};
function fbIcon(kind){ return `<span class="fb-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${FB_IC[kind] || FB_IC.form}</svg></span>`; }

// ----- the Board -----
function fbBoardRow(it){
  const sub = it.status === 'waiting' ? fbWaitText(it.waitingOn) + (it.note ? ` · “${it.note}”` : '')
    : it.note && it.status !== 'new' ? `“${it.note}”` : [it.area, it.kind === 'supplies' ? 'Supplies' : 'Repair'].filter(Boolean).join(' · ');
  const days = fbDaysOpen(it);
  return `<div class="fb-row">
    ${fbIcon(it.kind)}
    <div class="fb-tx">
      <div class="fb-t">${fbEsc(it.title)}</div>
      <div class="fb-b">${fbEsc(sub)}</div>
      ${it.vendor ? `<div class="fb-b fb-vendor">Vendor: ${fbEsc(it.vendor)}</div>` : ''}
      ${fbTrackHtml(it)}
      <div class="fb-meta"><span>Sent ${fbEsc(fbAgo(it.createdAt))}${days >= 3 ? ` · ${days} days` : ''}</span><span>${it.status === 'new' ? 'Not opened yet' : `${fbEsc(it.by || '')}${it.by ? ' · ' : ''}${fbEsc(fbAgo(it.at))}`}</span></div>
    </div>
    ${fbPill(it)}
  </div>`;
}
function fbBoardHtml(items){
  if(!items.length) return `<div class="fb-empty"><b>Nothing on the board</b>No repair or supply requests are open. Send one from Send a form and it shows here.</div>`;
  const by = s => items.filter(it => s.includes(it.status));
  const working = by(['in_progress']), waiting = by(['waiting']), fresh = by(['new', 'seen']), done = by(['done']);
  // The banner: what's being worked on now (the latest moved), else what waits longest.
  const now = working[0] || null;
  const oldestWait = waiting.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
  const head = now ? {l: `${now.by || 'The Admin Team'} is on`, t: now.title, d: now.note || [now.area, `started ${fbAgo(now.at)}`].filter(Boolean).join(' · ')}
    : oldestWait ? {l: 'Waiting the longest', t: oldestWait.title, d: `${fbWaitText(oldestWait.waitingOn)} · sent ${fbAgo(oldestWait.createdAt)}`}
    : fresh.length ? {l: 'Up next', t: fresh[fresh.length - 1].title, d: `Sent ${fbAgo(fresh[fresh.length - 1].createdAt)}`}
    : {l: 'All caught up', t: 'Nothing open right now', d: `${done.length} done this week`};
  const group = (label, list) => list.length ? `<div class="fb-ey">${label}<b>${list.length}</b></div><div class="fb-card">${list.map(fbBoardRow).join('')}</div>` : '';
  return `<div class="fb-hero">
      <div class="fb-hero-l">${fbEsc(head.l)}</div><div class="fb-hero-t">${fbEsc(head.t)}</div><div class="fb-hero-d">${fbEsc(head.d)}</div>
      <div class="fb-tiles">
        <div><b>${working.length}</b>Working on it</div><div><b>${waiting.length}</b>Waiting</div>
        <div><b>${fresh.length}</b>New</div><div><b>${done.length}</b>Done this week</div>
      </div>
    </div>
    ${group('Working on it', working)}${group('Waiting', waiting)}${group('New', fresh)}
    ${done.length ? `<button type="button" class="fb-ey fb-fold" data-fb-done aria-expanded="${fbShowDone}">Done this week<b>${done.length} · ${fbShowDone ? 'hide' : 'show'}</b></button>
      ${fbShowDone ? `<div class="fb-card">${done.map(fbBoardRow).join('')}</div>` : ''}` : ''}`;
}

// ----- Mine -----
function fbMineRow(it){
  const open = fbOpen === it.id;
  const sub = it.status === 'waiting' ? fbWaitText(it.waitingOn) : it.note && it.status !== 'done' ? `“${it.note}”` : `Sent ${fbAgo(it.createdAt)}`;
  return `<div class="fb-mine${open ? ' is-open' : ''}${it.status !== 'done' ? ' is-live' : ''}">
    <button type="button" class="fb-mine-h" data-fb-open="${fbEsc(it.id)}" aria-expanded="${open}">
      <span class="fb-tx">
        <span class="fb-t">${fbEsc(fbTitle(it))}</span>
        <span class="fb-b">${fbEsc(sub)}</span>
        ${fbTrackHtml(it, open)}
      </span>
      <span class="fb-side">${fbPill(it)}<svg class="fb-chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></span>
    </button>
    ${open ? fbMineDetailHtml(it) : ''}
  </div>`;
}
function fbMineDetailHtml(it){
  const steps = (it.history || []).slice().reverse();
  return `<div class="fb-mine-d">
    <div class="fb-ey">What you sent</div>
    <div class="fb-ans" data-fb-ans="${fbEsc(it.id)}"><div class="fb-empty sm">Loading…</div></div>
    <div class="fb-ey">Where it stands</div>
    ${it.vendor ? `<div class="fb-vendor-box">Vendor: <b>${fbEsc(it.vendor)}</b></div>` : ''}
    <div class="fb-tl">
      ${steps.map((x, i) => `<div class="fb-ev${i === 0 && it.status !== 'done' ? ' is-now' : ''}">
        <div class="fb-ev-w">${fbEsc(x.status === 'waiting' ? fbWaitText(x.waitingOn) : (FB_LABEL[x.status] || x.status))}</div>
        <div class="fb-ev-n">${fbEsc([x.by, fbWhen(x.at)].filter(Boolean).join(' · '))}</div>
        ${x.note ? `<div class="fb-ev-q">${fbEsc(x.note)}</div>` : ''}
      </div>`).join('')}
      <div class="fb-ev"><div class="fb-ev-w">Sent</div><div class="fb-ev-n">You · ${fbEsc(fbWhen(it.createdAt))}</div></div>
    </div>
    ${it.onBoard ? '<div class="fb-foot">The team sees where this stands on the All Tickets tab.</div>' : '<div class="fb-foot">Only you and whoever reads the inbox see this one.</div>'}
  </div>`;
}
function fbMineHtml(items){
  if(!items.length) return `<div class="fb-empty"><b>Nothing sent yet</b>Forms you send while signed in show here, with where each one stands.</div>`;
  const live = items.filter(it => it.status !== 'done'), done = items.filter(it => it.status === 'done');
  return `${live.length ? `<div class="fb-ey">Open<b>${live.length}</b></div>${live.map(fbMineRow).join('')}` : ''}
    ${done.length ? `<div class="fb-ey">Done<b>${done.length}</b></div>${done.slice(0, 20).map(fbMineRow).join('')}` : ''}`;
}

// Draw one of the two into its box, then again once the server answers.
async function fbRender(which, el, force){
  if(!el) return;
  const draw = () => {
    const items = fbData[which];
    if(!items){ el.innerHTML = fbErr[which] ? `<div class="fb-empty">${fbEsc(fbErr[which])}</div>` : '<div class="fb-empty">Loading…</div>'; return; }
    el.innerHTML = `<div class="fb-page">${which === 'board' ? fbBoardHtml(items) : fbMineHtml(items)}</div>`;
    if(which === 'mine') fbFillAnswers(el);
  };
  draw();
  await fbLoad(which, force);
  if(!el.hidden) draw();
}

// A request opened on Mine shows everything that was sent (Tim, Dec 12 2026:
// "click on the ticket and see the full details of it"): its answers and
// photos, read once from /api/forms/mine/<form>/<id> (the sender's own only)
// and drawn by the inbox's own read-only answers. Kept in memory.
const fbFull = {};
let fbAnsEngine = null;
function fbAnswersEl(sub){
  if(typeof OpsForms === 'undefined' || typeof fmDefs !== 'function') return null;
  const enc = encodeURIComponent;
  if(!fbAnsEngine) fbAnsEngine = OpsForms.mountInbox(document.createElement('div'), {endpoint: FM_ENDPOINT, definitions: fmDefs(),
    stores: typeof FM_STORES !== 'undefined' ? FM_STORES : [], answersOnly: true,
    fileUrl: (f, id, field, i) => `${FM_ENDPOINT}/mine/file/${enc(f)}/${enc(id)}/${enc(field)}/${i}`});
  return fbAnsEngine.answers(sub);
}
function fbPutAnswers(box, got){
  box.innerHTML = '';
  if(got.err){ box.innerHTML = `<div class="fb-empty sm">${fbEsc(got.err)}</div>`; return; }
  const el = fbAnswersEl(got.sub);
  if(el && el.textContent.trim()) box.append(el);
  else box.innerHTML = '<div class="fb-empty sm">No answers to show.</div>';
}
async function fbFillAnswers(root){
  const box = root.querySelector('[data-fb-ans]');
  if(!box) return;
  const id = box.dataset.fbAns, it = (fbData.mine || []).find(x => x.id === id);
  if(!it) return;
  if(!fbFull[id]){
    try{
      const res = await fetch(`${FM_ENDPOINT}/mine/${encodeURIComponent(it.formId)}/${encodeURIComponent(id)}`, {credentials: 'same-origin', cache: 'no-store'});
      const data = await res.json().catch(() => ({}));
      fbFull[id] = res.ok ? {sub: data} : {err: data.error || "Couldn't load it. Try again."};
    }catch(e){ return void (box.innerHTML = '<div class="fb-empty sm">Couldn\'t reach the hub. Check the signal and try again.</div>'); }
  }
  const now = root.querySelector(`[data-fb-ans="${CSS.escape(id)}"]`);
  if(now) fbPutAnswers(now, fbFull[id]);
}

// One line over Send a form (Tim, Dec 12 2026: Forms "a little more easy to
// see and more accessible for the team"): how many of yours are still open
// and where the newest stands, a tap to Mine. Nothing when none are open.
// The same read as Mine, so it costs nothing more.
function fbMineLineHtml(items){
  const live = (items || []).filter(it => it.status !== 'done');
  if(!live.length) return '';
  const it = live[0], n = live.length;
  return `<button type="button" class="fb-line" data-fb-mine-line>
    <span class="fb-tx">
      <span class="fb-t">${n === 1 ? 'Your request is open' : `${n} of yours are open`}</span>
      <span class="fb-b">${fbEsc(fbTitle(it))} · ${fbEsc(fbStatusText(it))}</span>
    </span>
    <span class="fb-line-go">Mine<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></span>
  </button>`;
}
async function fbMineLine(el, show){
  if(!el) return;
  if(!show){ el.hidden = true; el.innerHTML = ''; return; }
  const draw = () => { const h = fbMineLineHtml(fbData.mine); el.innerHTML = h; el.hidden = !h; };
  draw();
  await fbLoad('mine');
  if(show) draw();
}

document.getElementById('formsMineLine').addEventListener('click', e => {
  const b = e.target.closest('[data-fb-mine-line]');
  if(!b || typeof renderForms !== 'function') return;
  const live = (fbData.mine || []).filter(it => it.status !== 'done');
  if(live.length === 1) fbOpen = live[0].id;
  fmMode = 'mine';
  renderForms();
});

document.getElementById('formsBoard').addEventListener('click', e => {
  if(e.target.closest('[data-fb-done]')){ fbShowDone = !fbShowDone; fbRender('board', e.currentTarget); return; }
  const o = e.target.closest('[data-fb-open]');
  if(o){ fbOpen = fbOpen === o.dataset.fbOpen ? '' : o.dataset.fbOpen; fbRender('mine', e.currentTarget); }
});
