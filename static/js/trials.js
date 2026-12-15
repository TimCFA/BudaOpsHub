// ===== TRIALS: TRAINER AND TEAM LEAD (Tim, Dec 3 2026) =====
// "I feel like it's an antiquated ui and structure. Feel free to start
// completely over from scratch... The content should still be based on the
// trainer and team lead playbooks." He picked "Build it as mocked up".
//
// Its own page (/talent/trials, under Talent). The server has the rules
// (trials_api.py) and sends each trial worked out; this page only draws it
// and sends what someone does.
//
//   The board (Team Leads and up): everyone in a trial, by playbook, what
//   needs someone first (a decision due, someone ready to be watched, items
//   behind), each with their day, a bar of what's signed off against where
//   they should be, and what's next.
//   A trial: a banner for where they are (the playbook's week and its
//   motto), what's up now (anything behind first), the numbers the hub
//   already keeps, the weeks with a dot an item, the sit-downs.
//   Signing an item off: what the playbook says, then the store's PEA scale
//   (Not yet / On the rise / Crushing it) and a line on what you saw. On the
//   rise or Crushing it signs it off; Not yet keeps it open and needs a note.
//   Every trial ends with a decision (directors): certify, extend two weeks,
//   or not yet.
//   The person in a trial sees their own (Home has a line for it): what's
//   next, what their coach saw, their wins, and "I'm ready" for their coach.
//
// What someone does is kept on the phone first (trOutbox in localStorage,
// each with its own id so the server never keeps it twice) and sent from
// there, again after a lost signal. English only: the trials are the
// leadership team's, front and back.

const TR_FRESH_MS = 60 * 1000;
const TR_OUTBOX_KEY = 'trOutbox';
const TR_WIDE = window.matchMedia ? window.matchMedia('(min-width: 960px)') : {matches: false};

let trData = null, trAt = 0, trLoading = false, trError = '', trDenied = false;
let trOpen = '';          // the trial open on the page ('' = the board)
let trFilter = 'all';     // all / trainer / lead
let trShowFinished = false;
let trPeriodOpen = null;  // a period opened on the weeks card
let trSheet = null;       // the sheet up: {type, ...}
let trMineRow = null, trMineAt = 0, trMineWho = '';

function trEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function trInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
function trFirst(name){ return String(name || '').trim().split(/\s+/)[0] || ''; }
// Who signed: their first name; the old trackers' sign-offs say where they came from.
function trBy(by){ return by === 'Carried over' ? 'carried over' : by === (trData && trData.me && trData.me.name) ? 'you' : trFirst(by); }
function trDate(iso, weekday){
  const d = new Date(String(iso) + 'T12:00:00');
  return isNaN(d) ? '' : d.toLocaleDateString('en-US', weekday ? {weekday: 'short', month: 'short', day: 'numeric'} : {month: 'short', day: 'numeric'});
}
function trWhen(ms){
  if(!ms) return '';
  const d = new Date(ms), iso = typeof toLocalISODate === 'function' ? toLocalISODate(d) : d.toISOString().slice(0, 10);
  const t = typeof today !== 'undefined' ? today : '';
  return iso === t ? 'today' : trDate(iso, true);
}
const trPlural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
const TR_ICON = {
  back: '<path d="M15 6l-6 6 6 6"/>',
  chev: '<path d="M9 6l6 6-6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 5v16M8 7h7"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7L11.5 7M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.5-1.5"/>',
  hand: '<path d="M8 11V5.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10.5V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 4 15.5L3 12a1.5 1.5 0 0 1 2.6-1.4L8 13"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
function trSvg(k, s){ return `<svg viewBox="0 0 24 24" width="${s || 18}" height="${s || 18}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${TR_ICON[k]}</svg>`; }

// ----- who sees it -----
function trLeader(){ return !(typeof scHidden === 'function' && scHidden()); }
// The page is a leader's, or the person in a trial's (Home finds that out).
function trShown(){ return trLeader() || !!trMineRow; }

// ----- the outbox -----
function trOutbox(){ try{ const o = JSON.parse(localStorage.getItem(TR_OUTBOX_KEY) || '[]'); return Array.isArray(o) ? o : []; }catch(e){ return []; } }
function trKeepOutbox(o){ try{ localStorage.setItem(TR_OUTBOX_KEY, JSON.stringify(o)); }catch(e){ /* private mode: this visit only */ } }
function trCid(){ return 'tr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
let trSending = false, trRetry = 0;
async function trFlush(){
  if(trSending) return;
  const box = trOutbox();
  if(!box.length) return;
  trSending = true;
  let failed = false;
  try{
    for(const ev of box){
      let res, body = {};
      try{
        res = await fetch(`${API_BASE}/api/trials/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(ev)});
        body = await res.json().catch(() => ({}));
      }catch(e){ failed = true; break; }
      if(res.status >= 500 || res.status === 401){ failed = true; break; }   // offline, a deploy, signed out: try again
      trKeepOutbox(trOutbox().filter(x => x.cid !== ev.cid));
      if(res.ok && body.trial) trMerge(body.trial);
      else if(!res.ok && typeof showToast === 'function') showToast(body.error || 'That wasn’t kept.');
      if(!res.ok) trAt = 0;              // the page may be out of date: read it again
    }
  }finally{
    trSending = false;
  }
  if(failed){
    clearTimeout(trRetry);
    trRetry = setTimeout(trFlush, 20000);
  }else if(!trAt){
    trLoad(true);
  }
  trRender();
}
window.addEventListener('online', () => trFlush());

function trSend(type, data){
  const ev = {type, cid: trCid(), data};
  const box = trOutbox();
  box.push(ev);
  trKeepOutbox(box);
  trFlush();
  return ev;
}
// The server's copy of one trial, in place of the page's.
function trMerge(v){
  if(!trData || !v) return;
  const done = !!v.decision;
  trData.trials = (trData.trials || []).filter(t => t.id !== v.id);
  trData.finished = (trData.finished || []).filter(t => t.id !== v.id);
  if(done) trData.finished.unshift(v); else trData.trials.push(v);
}
function trFind(id){
  if(!trData) return null;
  return (trData.trials || []).concat(trData.finished || []).find(t => t.id === id) || null;
}
function trPending(trialId, itemId){
  return trOutbox().some(e => e.data && e.data.trial === trialId && (!itemId || e.data.item === itemId));
}

// ----- loading -----
async function trLoad(force){
  if(trLoading) return;
  if(!force && trData && Date.now() - trAt < TR_FRESH_MS) return;
  trLoading = true;
  trRender();
  try{
    const res = await fetch(`${API_BASE}/api/trials`, {credentials: 'same-origin', cache: 'no-store'});
    const data = await res.json().catch(() => ({}));
    trDenied = res.status === 403 || res.status === 401;
    if(!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    trData = data;
    trAt = Date.now();
    trError = '';
  }catch(err){
    trError = err.message || 'Couldn’t load the trials.';
  }finally{
    trLoading = false;
    trRender();
  }
}

function trActivate(){
  trFromAddress();
  trLoad(false);
  trFlush();
  trRender();
}

// ----- the address: /talent/trials#<trial> opens one, a step back undoes -----
function trOnPage(){ const v = document.getElementById('trialsView'); return !!(v && v.classList.contains('active')); }
function trAddress(id, how){
  if(!window.history || !history.pushState || !trOnPage()) return;
  if(typeof PL_PATHS !== 'undefined' && location.pathname.replace(/\/+$/, '') !== PL_PATHS.trials) return;
  const hash = id ? '#' + id : '';
  if(location.hash === hash) return;
  history[how === 'push' ? 'pushState' : 'replaceState']({view: 'trials'}, '', location.pathname + location.search + hash);
}
function trFromAddress(){ trOpen = decodeURIComponent(location.hash.slice(1)) || ''; trPeriodOpen = null; }
window.addEventListener('popstate', () => { if(trOnPage()){ trFromAddress(); trSheet = null; trRender(); } });

function trOpenTrial(id){
  trOpen = id;
  trPeriodOpen = null;
  trAddress(id, 'push');
  trRender();
  if(!TR_WIDE.matches) window.scrollTo(0, 0);
}
function trBack(){
  if(location.hash && history.state && history.state.view === 'trials') history.back();
  else { trOpen = ''; trAddress('', 'replace'); trRender(); }
  window.scrollTo(0, 0);
}

// ----- the parts -----
function trBook(kind){ return trData && trData.playbooks ? trData.playbooks[kind] : null; }
function trItem(kind, id){ const b = trBook(kind); return b ? b.items.find(i => i.id === id) : null; }
function trPeriod(kind, id){ const b = trBook(kind); return b ? b.periods.find(p => p.id === id) : null; }
function trRef(kind, ref){ const b = trBook(kind); return String(ref || '').replace(/^Playbook/, b ? b.book : 'Playbook'); }
function trRow(t, id){ return t.items.find(i => i.id === id); }

const TR_STATUS = {
  decide: {label: 'Decision due', cls: 'bad'},
  behind: {label: n => `${n} behind`, cls: 'bad'},
  ontrack: {label: 'On track', cls: 'good'},
  soon: {label: 'Starts soon', cls: 'quiet'},
  certified: {label: 'Certified', cls: 'good'},
  notyet: {label: 'Not yet', cls: 'quiet'}
};
function trPill(t){
  if(t.ready && !t.decision) return '<span class="tr-pill is-bad">Ready to be watched</span>';
  const s = TR_STATUS[t.status] || TR_STATUS.ontrack;
  const label = typeof s.label === 'function' ? s.label(t.behind.length) : s.label;
  return `<span class="tr-pill is-${s.cls}">${trEsc(label)}</span>`;
}
function trBar(t){
  const done = t.total ? t.done / t.total * 100 : 0, due = t.total ? Math.min(100, t.expected / t.total * 100) : 0;
  return `<div class="hub-meter is-sm tr-track${done < 30 ? ' is-low' : ''}" style="--p:${done.toFixed(1)}" role="img" aria-label="${t.done} of ${t.total} signed off; ${t.expected} expected by now"><i style="width:${done.toFixed(1)}%"></i><b>${t.done} of ${t.total}</b><s style="left:${due.toFixed(1)}%"></s></div>`;
}
function trWhere(t){
  const p = trPeriod(t.kind, t.period);
  return `Day ${Math.max(1, Math.min(t.day, t.length))} of ${t.length}${p ? ` · ${p.label}` : ''}`;
}

function trBoardRow(t, selected){
  const nxt = trItem(t.kind, t.next);
  return `<button type="button" class="tr-row${selected ? ' is-sel' : ''}" data-tr-open="${trEsc(t.id)}">
    <span class="tr-ini">${trEsc(trInitials(t.name))}</span>
    <span class="tr-grow">
      <span class="tr-top"><span class="tr-name">${trEsc(t.name)}</span>${trPill(t)}</span>
      <span class="tr-meta">${trEsc(trWhere(t))}${t.coach ? ` · Coach ${trEsc(t.coach)}` : ''}</span>
      ${trBar(t)}
      ${t.decision ? '' : nxt ? `<span class="tr-next"><em>Next:</em> ${trEsc(nxt.title)}</span>` : '<span class="tr-next">Every item signed off</span>'}
    </span>
    <span class="tr-chev">${trSvg('chev', 20)}</span>
  </button>`;
}

// The one thing on the board that needs someone.
function trBoardBanner(list){
  const due = list.find(t => t.status === 'decide');
  if(due){
    const b = trBook(due.kind);
    return trBanner('bad', 'Needs you this week', `${trFirst(due.name)}’s decision is due`, `${b ? b.label : ''} trial ends ${trDate(due.ends, true)}`);
  }
  const ready = list.find(t => t.ready);
  if(ready) return trBanner('bad', 'Ready to be watched', trFirst(ready.name), `Asked ${trWhen(ready.ready.at)}${ready.coach ? ` · Coach ${ready.coach}` : ''}`);
  const behind = list.filter(t => t.status === 'behind');
  if(behind.length) return trBanner('bad', 'Behind', behind.length === 1 ? `${trFirst(behind[0].name)} has ${trPlural(behind[0].behind.length, 'item')} behind` : `${behind.length} people have items behind`, 'Items from earlier weeks not signed off yet');
  if(list.length) return trBanner('ok', 'All on track', list.length === 1 ? `${trFirst(list[0].name)} is on track` : `All ${list.length} on track`, 'Nothing from an earlier week is waiting');
  return trBanner('navy', 'Trials', 'No one is in a trial', 'Start one when someone is ready for Trainer or Team Lead');
}
function trBanner(tone, label, big, detail, bar){
  return `<section class="tr-banner is-${tone}">
    <span class="tr-banner-k">${trEsc(label)}</span>
    <span class="tr-banner-big">${trEsc(big)}</span>
    ${detail ? `<span class="tr-banner-sub">${trEsc(detail)}</span>` : ''}
    ${bar !== undefined ? `<span class="hub-ring is-on-navy tr-banner-ring" style="--p:${Math.round(Math.max(0, Math.min(1, bar)) * 100)}" aria-hidden="true"><b>${Math.round(Math.max(0, Math.min(1, bar)) * 100)}%</b></span>` : ''}
  </section>`;
}

function trBoardHtml(selected){
  // Someone who has left the team drops off the board (team-departed.js teamHasLeft).
  const all = (trData.trials || []).filter(t => !(typeof teamHasLeft === 'function' && teamHasLeft(t.name)));
  const counts = {all: all.length, trainer: all.filter(t => t.kind === 'trainer').length, lead: all.filter(t => t.kind === 'lead').length};
  const list = all.filter(t => trFilter === 'all' || t.kind === trFilter);
  const seg = [['all', 'All'], ['trainer', 'Trainer'], ['lead', 'Team Lead']].map(([k, l]) =>
    `<button type="button" class="tr-seg-b${trFilter === k ? ' is-on' : ''}" data-tr-filter="${k}" aria-pressed="${trFilter === k}">${l} ${counts[k]}</button>`).join('');
  const groups = ['trainer', 'lead'].map(kind => {
    const rows = list.filter(t => t.kind === kind);
    if(!rows.length) return '';
    const b = trBook(kind);
    return `<section class="tr-card"><h3 class="tr-eyebrow">${trEsc(b.label)} · ${b.days} days</h3>${rows.map(t => trBoardRow(t, t.id === selected)).join('')}</section>`;
  }).join('');
  const fin = trData.finished || [];
  return `
    <div class="tr-head">
      <button type="button" class="tr-crumb" data-tr-talent>${trSvg('back', 16)}Talent</button>
      <h2 class="tr-h1">Trials</h2>
      <p class="tr-sub">Everyone on their way to Trainer or Team Lead</p>
    </div>
    ${all.length ? `<div class="tr-seg" role="group" aria-label="Which trials">${seg}</div>` : ''}
    ${trBoardBanner(list)}
    ${groups}
    ${trData.may && trData.may.start ? `<button type="button" class="tr-btn" data-tr-start>Start a trial</button>` : ''}
    ${fin.length ? `<button type="button" class="tr-link" data-tr-finished aria-expanded="${trShowFinished}">${trShowFinished ? 'Hide finished trials' : `Finished trials (${fin.length})`}</button>` : ''}
    ${trShowFinished && fin.length ? `<section class="tr-card">${fin.map(t => trBoardRow(t, t.id === selected)).join('')}</section>` : ''}`;
}

// ----- one trial -----
function trItemRow(t, row, own){
  const it = trItem(t.kind, row.id), late = t.behind.includes(row.id);
  const p = trPeriod(t.kind, row.period);
  const pending = trPending(t.id, row.id);
  let tick = '<span class="tr-tick"></span>', meta = '', metaCls = '';
  if(row.state === 'done'){
    tick = `<span class="tr-tick is-done${row.grade >= 3 ? ' is-win' : ''}">${trSvg('check', 16)}</span>`;
    meta = `${(trData.grades || {})[row.grade] || ''} · ${trBy(row.by)}${row.by === 'Carried over' ? '' : `, ${trWhen(row.at)}`}`;
  }else if(row.state === 'notyet'){
    tick = '<span class="tr-tick is-notyet"></span>';
    meta = row.note ? `Not yet · ${row.note}` : 'Not yet · try again';
    metaCls = 'is-warn';
  }else if(late){
    tick = '<span class="tr-tick is-late"></span>';
    meta = `From ${p ? p.label : 'an earlier week'} · not signed off`;
    metaCls = 'is-bad';
  }else{
    meta = own ? it.desc : trRef(t.kind, it.ref);
  }
  if(late && row.state === 'notyet') meta = `From ${p ? p.label : 'an earlier week'} · ${meta}`;
  if(pending) meta = 'Sending…';
  return `<button type="button" class="tr-item" data-tr-item="${trEsc(row.id)}">
    ${tick}
    <span class="tr-grow"><span class="tr-it">${trEsc(it.title)}</span><span class="tr-it-meta ${metaCls}">${trEsc(meta)}</span></span>
    <span class="tr-chev">${trSvg('chev', 18)}</span>
  </button>`;
}

function trNumbersHtml(t, title){
  const ns = t.numbers || [];
  if(!ns.length) return '';
  return `<section class="tr-card"><h3 class="tr-eyebrow">${trEsc(title)}</h3><div class="tr-tiles">${ns.map(n => `
    <div class="tr-tile${n.of && n.n < n.of * Math.min(1, t.day / t.base) * 0.75 ? ' is-low' : ''}">
      <b>${n.n}${n.of ? ` <small>/ ${n.of}</small>` : ''}</b>
      <span class="tr-tile-l">${trEsc(n.label)}</span>
      <span class="tr-tile-src">${trSvg('link', 11)}${trEsc(n.src)}</span>
    </div>`).join('')}</div></section>`;
}

function trWeeksHtml(t){
  const b = trBook(t.kind);
  return `<section class="tr-card"><h3 class="tr-eyebrow">The ${b.days} days</h3>${b.periods.map(p => {
    const rows = t.items.filter(r => r.period === p.id);
    const now = p.id === t.period && !t.decision;
    const open = trPeriodOpen === p.id;
    const dots = rows.map(r => `<i class="${r.state === 'done' ? 'is-done' : t.behind.includes(r.id) ? 'is-late' : r.state === 'notyet' ? 'is-notyet' : ''}"></i>`).join('');
    return `<button type="button" class="tr-wk${now ? ' is-now' : ''}" data-tr-period="${p.id}" aria-expanded="${open}">
        <span class="tr-wk-w">${trEsc(p.short)}</span><span class="tr-wk-t">${trEsc(t.kind === 'trainer' ? p.motto : p.theme)}</span><span class="tr-dots" aria-label="${rows.filter(r => r.state === 'done').length} of ${rows.length} signed off">${dots}</span>
      </button>${open ? `<div class="tr-wk-items">${rows.map(r => trItemRow(t, r, false)).join('')}</div>` : ''}`;
  }).join('')}</section>`;
}

function trSitdownsHtml(t){
  const b = trBook(t.kind);
  return `<section class="tr-card"><h3 class="tr-eyebrow">Sit-downs</h3>${b.sitdowns.map(s => {
    const day = s.day + (s.item ? 0 : t.length - t.base);
    const iso = (() => { const d = new Date(t.start + 'T12:00:00'); d.setDate(d.getDate() + day - 1); return typeof toLocalISODate === 'function' ? toLocalISODate(d) : d.toISOString().slice(0, 10); })();
    const row = s.item ? trRow(t, s.item) : null;
    const done = row ? row.state === 'done' : !!t.decision;
    return `<div class="tr-ms${done ? ' is-done' : ''}"><span class="tr-ms-day"><b>${day}</b><span>${trEsc(trDate(iso).toUpperCase())}</span></span>
      <span class="tr-grow"><span class="tr-it">${trEsc(s.title)}</span><span class="tr-it-meta">${trEsc(done ? (row ? `Done · ${trBy(row.by)}` : 'Decided') : s.about)}</span></span></div>`;
  }).join('')}</section>`;
}

function trDecisionHtml(t){
  const d = t.decision, ext = (t.decisions || []).filter(x => x.outcome === 'extend');
  const lines = ext.map(x => `<p class="tr-quiet">Extended two weeks by ${trEsc(x.by)}, ${trEsc(trWhen(x.at))}${x.note ? `: “${trEsc(x.note)}”` : ''}</p>`).join('');
  if(!d) return lines ? `<section class="tr-card tr-pad">${lines}</section>` : '';
  const label = d.outcome === 'certify' ? `Certified as ${trBook(t.kind).label}` : 'Not yet';
  return `<section class="tr-card tr-pad"><h3 class="tr-eyebrow">The decision</h3><p class="tr-decided">${trEsc(label)}</p>
    <p class="tr-quiet">${trEsc(d.by)}, ${trEsc(trWhen(d.at))}${d.note ? `: “${trEsc(d.note)}”` : ''}</p>${lines}</section>`;
}

function trPersonHtml(t, own){
  const b = trBook(t.kind), p = trPeriod(t.kind, t.period);
  const may = trData.may || {};
  const day = Math.max(1, Math.min(t.day, t.length));
  let banner;
  if(t.decision) banner = trBanner(t.decision.outcome === 'certify' ? 'ok' : 'navy', `${b.label} trial · finished`, t.decision.outcome === 'certify' ? 'Certified' : 'Not yet', `Decided ${trWhen(t.decision.at)}`);
  else if(t.status === 'soon') banner = trBanner('navy', `${b.label} trial`, `Starts ${trDate(t.start, true)}`, p ? p.theme : '');
  else if(own) banner = trBanner('navy', `Day ${day} of ${t.length}`, t.behind.length ? `${t.behind.length === 1 ? 'One' : t.behind.length === 2 ? 'Two' : t.behind.length} from earlier to finish` : (t.kind === 'trainer' ? p.motto : p.theme), t.behind.length ? `Then this week: ${t.kind === 'trainer' ? p.motto : p.theme}` : (t.kind === 'trainer' ? p.theme : p.motto), day / t.length);
  else if(t.status === 'decide') banner = trBanner('bad', `Day ${day} of ${t.length} · decision due`, `Certify, extend or not yet`, `${t.done} of ${t.total} signed off · ends ${trDate(t.ends, true)}`, day / t.length);
  else banner = trBanner('navy', `${p.label}${t.kind === 'trainer' ? ` of ${b.periods.length}` : ''} · Day ${day} of ${t.length}`, t.kind === 'trainer' ? p.motto : p.theme, `${t.kind === 'trainer' ? p.theme : p.motto}${t.behind.length ? ` · ${t.behind.length} still open from earlier` : ''}`, day / t.length);

  const now = t.now.map(id => trRow(t, id)).filter(Boolean);
  const nowDone = now.filter(r => r.state === 'done').length;
  const ready = t.ready && !t.decision ? `<section class="tr-note is-bad">${trSvg('hand', 18)}<span>${own ? `You told ${trEsc(t.coach ? trFirst(t.coach) : 'your coach')} you’re ready, ${trEsc(trWhen(t.ready.at))}.` : `${trEsc(trFirst(t.name))} is ready to be watched (asked ${trEsc(trWhen(t.ready.at))}).`}</span></section>` : '';
  const pendingNote = trPending(t.id) ? '<p class="tr-quiet tr-sending">Sending what you did… it’s kept on this phone until it goes.</p>' : '';

  if(own){
    const wins = t.items.filter(r => r.state === 'done').sort((a, c) => c.at - a.at);
    const upNext = now.filter(r => r.state !== 'done');
    return `
      <div class="tr-head">
        <h2 class="tr-h1">Your trial</h2>
        <p class="tr-sub">${trEsc(b.label)}${t.coach ? ` · Coach ${trEsc(t.coach)}` : ''}</p>
      </div>
      ${banner}${ready}${pendingNote}
      ${upNext.length && !t.decision ? `<section class="tr-card"><h3 class="tr-eyebrow">Up next</h3>${upNext.map(r => trItemRow(t, r, true)).join('')}</section>
        ${t.ready ? '' : `<button type="button" class="tr-btn" data-tr-ready>I’m ready, ask ${trEsc(t.coach ? trFirst(t.coach) : 'my coach')} to watch</button>`}` : ''}
      ${wins.length ? `<section class="tr-card"><h3 class="tr-eyebrow">Your wins</h3>${wins.map(r => trItemRow(t, r, true)).join('')}</section>` : ''}
      ${trNumbersHtml(t, 'Your numbers')}
      ${trWeeksHtml(t)}
      ${trDecisionHtml(t)}`;
  }
  const owner = may.decide;
  return `
    <div class="tr-head">
      ${TR_WIDE.matches ? '' : `<button type="button" class="tr-crumb" data-tr-back>${trSvg('back', 16)}Trials</button>`}
      <div class="tr-who"><span class="tr-ini is-navy is-lg">${trEsc(trInitials(t.name))}</span>
        <span><h2 class="tr-h1 is-name">${trEsc(t.name)}</h2><span class="tr-sub">${trEsc(b.label)} trial${t.coach ? ` · Coach ${trEsc(t.coach)}` : ''} · started ${trEsc(trDate(t.start))}</span></span></div>
    </div>
    ${banner}${ready}${pendingNote}
    ${t.decision ? '' : `<section class="tr-card"><h3 class="tr-eyebrow">This week <span class="tr-count">${nowDone} of ${now.length} signed off</span></h3>${now.map(r => trItemRow(t, r, false)).join('') || '<p class="tr-quiet tr-pad">Every item is signed off.</p>'}</section>`}
    ${owner && !t.decision ? `<button type="button" class="tr-btn${t.status === 'decide' ? '' : ' is-quiet'}" data-tr-decide>${t.status === 'decide' ? 'Make the decision' : 'Decide early'}</button>` : ''}
    ${trNumbersHtml(t, t.kind === 'trainer' ? 'The numbers this quarter' : 'The numbers in the trial')}
    ${trWeeksHtml(t)}
    ${trSitdownsHtml(t)}
    ${trDecisionHtml(t)}
    ${owner || (may.coach && !t.decision) ? `<div class="tr-quiet-actions">${t.decision ? '' : `<button type="button" class="tr-link" data-tr-coach>Change coach</button>`}${owner ? '<button type="button" class="tr-link is-bad" data-tr-remove>Started by mistake? Take it off</button>' : ''}</div>` : ''}`;
}

// ----- the page -----
function trRender(){
  const root = document.getElementById('trialsRoot');
  if(!root) return;
  if(!trData){
    root.innerHTML = `<div class="tr-head"><h2 class="tr-h1">Trials</h2></div>
      <section class="tr-card tr-pad">${trLoading ? '<p class="tr-quiet">Loading the trials…</p>' : `<p class="tr-quiet">${trEsc(trDenied ? 'Trials are for Team Leads and up, and the person in one.' : trError || 'Loading the trials…')}</p>${trDenied ? '' : '<button type="button" class="tr-btn is-quiet" data-tr-reload>Try again</button>'}`}</section>`;
    trDrawSheet();
    return;
  }
  const leader = trData.may && trData.may.mark;
  const err = trError ? `<p class="tr-quiet tr-err">Showing what was loaded ${trEsc(trWhen(trAt))}. ${trEsc(trError)}</p>` : '';
  if(!leader){
    const t = (trData.trials || [])[0];
    root.innerHTML = err + (t ? trPersonHtml(t, true) : '<section class="tr-card tr-pad"><p class="tr-quiet">You’re not in a trial right now.</p></section>');
    trDrawSheet();
    return;
  }
  const open = trOpen ? trFind(trOpen) : null;
  if(trOpen && !open && trData) trOpen = '';
  if(TR_WIDE.matches){
    const list = (trData.trials || []).filter(t => trFilter === 'all' || t.kind === trFilter);
    const shown = open || list[0] || null;
    root.innerHTML = err + `<div class="tr-cols"><div class="tr-col-board">${trBoardHtml(shown && shown.id)}</div><div class="tr-col-person">${shown ? trPersonHtml(shown, false) : ''}</div></div>`;
  }else{
    root.innerHTML = err + (open ? trPersonHtml(open, false) : trBoardHtml(''));
  }
  trDrawSheet();
}
if(TR_WIDE.addEventListener) TR_WIDE.addEventListener('change', () => { if(trOnPage()) trRender(); });

// ----- the sheets -----
function trModal(){
  let el = document.getElementById('trialsModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tr-overlay';
    el.id = 'trialsModal';
    el.innerHTML = '<div class="sheet tr-sheet" role="dialog" aria-modal="true" aria-labelledby="trSheetTitle"></div>';
    el.addEventListener('click', e => { if(e.target === el) trCloseSheet(); });
    document.body.appendChild(el);
  }
  return el;
}
function trCloseSheet(){ trSheet = null; const el = document.getElementById('trialsModal'); if(el) el.classList.remove('active'); }

function trGradeTiles(sel, attr){
  return `<div class="tr-grade" role="radiogroup" aria-label="How did it go?">${[1, 2, 3].map(g => `
    <button type="button" role="radio" aria-checked="${sel === g}" class="tr-grade-b g${g}${sel === g ? ' is-sel' : ''}" ${attr}="${g}"><b>${g}</b><span>${trEsc(trData.grades[g])}</span></button>`).join('')}</div>`;
}

function trSheetHtml(){
  const s = trSheet;
  if(s.type === 'item'){
    const t = trFind(s.trial), it = t && trItem(t.kind, s.item), row = t && trRow(t, s.item);
    if(!it) return '';
    const p = trPeriod(t.kind, it.period), b = trBook(t.kind);
    const hist = (row.history || []).concat(row.grade ? [{grade: row.grade, note: row.note, by: row.by, at: row.at}] : []).reverse();
    const histHtml = hist.map(h => `<p class="tr-hist"><b>${trEsc(trData.grades[h.grade])}</b> · ${trEsc(h.by === 'Carried over' ? 'Carried over' : `${h.by}, ${trWhen(h.at)}`)}${h.note ? `: “${trEsc(h.note)}”` : ''}</p>`).join('');
    const may = trData.may && trData.may.mark && !t.decision && !s.own;
    const ready = s.grade && (s.grade >= 2 || s.note.trim());
    return `
      <span class="tr-small">${trEsc(p ? p.label : '')} · ${trEsc(b.tracks[it.track] || '')}</span>
      <h2 class="tr-sheet-title" id="trSheetTitle">${trEsc(it.title)}</h2>
      <div class="tr-what">${trEsc(it.desc)}<span class="tr-ref">${trSvg('book', 13)}${trEsc(trRef(t.kind, it.ref))}</span></div>
      ${may ? `
        <h3 class="tr-eyebrow tr-lbl">How did it go?</h3>
        ${trGradeTiles(s.grade, 'data-tr-grade')}
        <h3 class="tr-eyebrow tr-lbl">What did you see?</h3>
        <textarea class="tr-note-in" data-tr-note rows="3" maxlength="400" placeholder="${s.grade === 1 ? 'What to work on before next time' : 'What they did, in a line'}">${trEsc(s.note)}</textarea>
        ${histHtml}
        <button type="button" class="tr-btn" data-tr-signoff ${ready ? '' : 'disabled'}>${s.grade === 1 ? 'Save, keep it open' : 'Sign off'}</button>
        <p class="tr-quiet tr-center">On the rise or Crushing it signs it off; Not yet keeps it open.</p>`
      : `${histHtml || `<p class="tr-quiet">${s.own ? 'Not signed off yet. When you’ve done it, ask your coach to watch.' : 'Not signed off yet.'}</p>`}
         <button type="button" class="tr-btn is-quiet" data-tr-close>Close</button>`}`;
  }
  if(s.type === 'decide'){
    const t = trFind(s.trial), b = trBook(t.kind);
    const opts = [['certify', `Certify as ${b.label}`, 'Closes the trial and keeps the record.'],
      ['extend', 'Extend two weeks', `Keeps it open on the ${trPlural(t.total - t.done, 'item')} not signed off.`],
      ['notyet', 'Not yet', 'Closes the trial with your reasons, kept for next time.']];
    const ready = s.outcome && (s.outcome === 'certify' || s.note.trim());
    return `
      <span class="tr-small">${trEsc(b.label)} trial · Day ${Math.min(t.day, t.length)} of ${t.length}</span>
      <h2 class="tr-sheet-title" id="trSheetTitle">How did the ${t.length} days go?</h2>
      <div class="tr-tiles is-3"><div class="tr-tile"><b>${t.done} <small>/ ${t.total}</small></b><span class="tr-tile-l">Signed off</span></div>
        ${(t.numbers || []).slice(0, 2).map(n => `<div class="tr-tile"><b>${n.n}${n.of ? ` <small>/ ${n.of}</small>` : ''}</b><span class="tr-tile-l">${trEsc(n.label)}</span></div>`).join('')}</div>
      <div class="tr-dec">${opts.map(([k, l, c]) => `<button type="button" class="tr-dec-b${s.outcome === k ? ' is-sel' : ''}" data-tr-outcome="${k}" aria-pressed="${s.outcome === k}"><b>${trEsc(l)}</b><span>${trEsc(c)}</span></button>`).join('')}</div>
      <textarea class="tr-note-in" data-tr-note rows="2" maxlength="400" placeholder="${s.outcome === 'certify' ? 'Anything to note (optional)' : 'Why, in a sentence or two'}">${trEsc(s.note)}</textarea>
      <button type="button" class="tr-btn" data-tr-save-decision ${ready ? '' : 'disabled'}>Save the decision</button>`;
  }
  if(s.type === 'start'){
    const names = (trData.names || []).map(n => `<option value="${trEsc(n)}">`).join('');
    const ready = s.kind && s.name.trim();
    return `
      <h2 class="tr-sheet-title" id="trSheetTitle">Start a trial</h2>
      <div class="tr-dec is-2">${['trainer', 'lead'].map(k => `<button type="button" class="tr-dec-b${s.kind === k ? ' is-sel' : ''}" data-tr-kind="${k}" aria-pressed="${s.kind === k}"><b>${trEsc(trBook(k).label)}</b><span>${trEsc(trBook(k).about)}</span></button>`).join('')}</div>
      <label class="tr-field"><span class="tr-eyebrow">Who</span><input type="text" list="trNames" data-tr-field="name" value="${trEsc(s.name)}" autocomplete="off" placeholder="Their name"></label>
      <label class="tr-field"><span class="tr-eyebrow">Their coach</span><input type="text" list="trNames" data-tr-field="coach" value="${trEsc(s.coach)}" autocomplete="off" placeholder="Who signs most of it off"></label>
      <label class="tr-field"><span class="tr-eyebrow">Day 1</span><input type="date" data-tr-field="start" value="${trEsc(s.start)}"></label>
      <datalist id="trNames">${names}</datalist>
      <button type="button" class="tr-btn" data-tr-save-start ${ready ? '' : 'disabled'}>Start the trial</button>`;
  }
  if(s.type === 'coach'){
    return `
      <h2 class="tr-sheet-title" id="trSheetTitle">Change coach</h2>
      <label class="tr-field"><span class="tr-eyebrow">Coach</span><input type="text" list="trNames" data-tr-field="coach" value="${trEsc(s.coach)}" autocomplete="off"></label>
      <datalist id="trNames">${(trData.names || []).map(n => `<option value="${trEsc(n)}">`).join('')}</datalist>
      <button type="button" class="tr-btn" data-tr-save-coach>Save</button>`;
  }
  if(s.type === 'remove'){
    const t = trFind(s.trial);
    return `
      <h2 class="tr-sheet-title" id="trSheetTitle">Take ${trEsc(trFirst(t.name))}’s trial off?</h2>
      <p class="tr-quiet">For a trial started by mistake. It leaves the board; what was signed off is kept on the server. To end a real trial, make the decision instead.</p>
      <button type="button" class="tr-btn" data-tr-save-remove>Take it off</button>
      <button type="button" class="tr-btn is-quiet" data-tr-close>Keep it</button>`;
  }
  return '';
}
function trDrawSheet(){
  const el = trSheet ? trModal() : document.getElementById('trialsModal');
  if(!el) return;
  if(!trSheet || !trData){ el.classList.remove('active'); return; }
  const sheet = el.querySelector('.sheet');
  const active = document.activeElement, field = active && sheet.contains(active) && active.matches('textarea, input') ? (active.dataset.trField || (active.matches('[data-tr-note]') ? 'note' : '')) : '';
  sheet.innerHTML = trSheetHtml();
  el.classList.add('active');
  if(field){
    const back = field === 'note' ? sheet.querySelector('[data-tr-note]') : sheet.querySelector(`[data-tr-field="${field}"]`);
    if(back){ back.focus(); if(back.setSelectionRange && back.type !== 'date') back.setSelectionRange(back.value.length, back.value.length); }
  }
}

// ----- what a tap does -----
function trPatchMark(trialId, itemId, grade, note){
  // On the page at once; the server's copy replaces it when it answers.
  const t = trFind(trialId), row = t && trRow(t, itemId);
  if(!row) return;
  if(row.grade) row.history = (row.history || []).concat([{grade: row.grade, note: row.note, by: row.by, at: row.at}]);
  Object.assign(row, {grade, note, by: trData.me.name, at: Date.now(), state: grade >= 2 ? 'done' : 'notyet'});
  t.done = t.items.filter(r => r.state === 'done').length;
  t.behind = t.behind.filter(id => id !== itemId || grade < 2);
  t.ready = null;
}

document.addEventListener('click', e => {
  const inPage = e.target.closest('#trialsRoot'), inSheet = e.target.closest('#trialsModal');
  if(!inPage && !inSheet) return;
  const q = sel => e.target.closest(sel);
  let b;
  if((b = q('[data-tr-open]'))){ trOpenTrial(b.dataset.trOpen); return; }
  if(q('[data-tr-back]')){ trBack(); return; }
  if(q('[data-tr-talent]')){ if(typeof launchShowTab === 'function') launchShowTab('talent'); window.scrollTo(0, 0); return; }
  if((b = q('[data-tr-filter]'))){ trFilter = b.dataset.trFilter; trRender(); return; }
  if(q('[data-tr-finished]')){ trShowFinished = !trShowFinished; trRender(); return; }
  if(q('[data-tr-reload]')){ trLoad(true); return; }
  if((b = q('[data-tr-period]'))){ const id = +b.dataset.trPeriod; trPeriodOpen = trPeriodOpen === id ? null : id; trRender(); return; }
  const cur = () => {
    if(!trData) return null;
    const leader = trData.may && trData.may.mark;
    if(!leader) return (trData.trials || [])[0] || null;
    if(trOpen) return trFind(trOpen);
    if(TR_WIDE.matches) return (trData.trials || []).filter(t => trFilter === 'all' || t.kind === trFilter)[0] || null;
    return null;
  };
  if((b = q('[data-tr-item]'))){
    const t = cur();
    if(!t) return;
    const row = trRow(t, b.dataset.trItem);
    const own = !(trData.may && trData.may.mark) || (trData.me && trData.me.name === t.name);
    trSheet = {type: 'item', trial: t.id, item: row.id, grade: 0, note: '', own};
    trDrawSheet();
    return;
  }
  if(q('[data-tr-ready]')){
    const t = cur();
    if(!t) return;
    t.ready = {at: Date.now(), by: trData.me.name};
    trSend('ready', {trial: t.id});
    trRender();
    if(typeof showToast === 'function') showToast(`Asked ${t.coach ? trFirst(t.coach) : 'your coach'} to watch`);
    return;
  }
  if(q('[data-tr-decide]')){ const t = cur(); if(t){ trSheet = {type: 'decide', trial: t.id, outcome: '', note: ''}; trDrawSheet(); } return; }
  if(q('[data-tr-start]')){ trSheet = {type: 'start', kind: 'trainer', name: '', coach: '', start: typeof today !== 'undefined' ? today : ''}; trDrawSheet(); return; }
  if(q('[data-tr-coach]')){ const t = cur(); if(t){ trSheet = {type: 'coach', trial: t.id, coach: t.coach}; trDrawSheet(); } return; }
  if(q('[data-tr-remove]')){ const t = cur(); if(t){ trSheet = {type: 'remove', trial: t.id}; trDrawSheet(); } return; }
  // In a sheet.
  if(q('[data-tr-close]')){ trCloseSheet(); return; }
  if(!trSheet) return;
  if((b = q('[data-tr-grade]'))){ trSheet.grade = +b.dataset.trGrade; trDrawSheet(); return; }
  if((b = q('[data-tr-outcome]'))){ trSheet.outcome = b.dataset.trOutcome; trDrawSheet(); return; }
  if((b = q('[data-tr-kind]'))){ trSheet.kind = b.dataset.trKind; trDrawSheet(); return; }
  if(q('[data-tr-signoff]')){
    const s = trSheet;
    if(!s.grade || (s.grade < 2 && !s.note.trim())) return;
    trPatchMark(s.trial, s.item, s.grade, s.note.trim());
    trSend('mark', {trial: s.trial, item: s.item, grade: s.grade, note: s.note.trim()});
    trCloseSheet();
    trRender();
    // Crushing it says so, by name (Tim, Dec 8 2026: encouraging lines).
    const who = trFirst((trFind(s.trial) || {}).name);
    if(typeof showToast === 'function') showToast(s.grade >= 3 ? `Signed off. Crushing it${who ? `, ${who}` : ''}.` : s.grade >= 2 ? 'Signed off' : 'Saved · still open');
    return;
  }
  if(q('[data-tr-save-decision]')){
    const s = trSheet;
    if(!s.outcome || (s.outcome !== 'certify' && !s.note.trim())) return;
    trSend('decide', {trial: s.trial, outcome: s.outcome, note: s.note.trim()});
    trCloseSheet();
    trRender();
    return;
  }
  if(q('[data-tr-save-start]')){
    const s = trSheet;
    if(!s.kind || !s.name.trim()) return;
    trSend('start', {kind: s.kind, name: s.name.trim(), coach: s.coach.trim(), start: s.start});
    trCloseSheet();
    trRender();
    if(typeof showToast === 'function') showToast(`Starting ${trFirst(s.name)}’s trial…`);
    return;
  }
  if(q('[data-tr-save-coach]')){
    const s = trSheet, t = trFind(s.trial);
    if(t) t.coach = s.coach.trim();
    trSend('coach', {trial: s.trial, coach: s.coach.trim()});
    trCloseSheet();
    trRender();
    return;
  }
  if(q('[data-tr-save-remove]')){
    const s = trSheet;
    trSend('remove', {trial: s.trial});
    trData.trials = (trData.trials || []).filter(t => t.id !== s.trial);
    trData.finished = (trData.finished || []).filter(t => t.id !== s.trial);
    trCloseSheet();
    if(trOpen === s.trial) trBack();
    trRender();
  }
});
document.addEventListener('input', e => {
  if(!trSheet || !e.target.closest('#trialsModal')) return;
  const el = e.target;
  if(el.matches('[data-tr-note]')) trSheet.note = el.value;
  else if(el.dataset.trField) trSheet[el.dataset.trField] = el.value;
  // Only the button's state changes; redrawing would lose the keyboard.
  const btn = document.querySelector('#trialsModal .tr-btn:not(.is-quiet)');
  const s = trSheet;
  if(btn) btn.disabled = s.type === 'item' ? !(s.grade && (s.grade >= 2 || s.note.trim()))
    : s.type === 'decide' ? !(s.outcome && (s.outcome === 'certify' || s.note.trim()))
    : s.type === 'start' ? !(s.kind && s.name.trim()) : false;
});
document.addEventListener('keydown', e => { if(e.key === 'Escape' && trSheet) trCloseSheet(); });

// ----- Home: the person in a trial gets one line (right-now.js) -----
// Read once signed in by name, at most every ten minutes; nothing until it's in.
const TR_MINE_EVERY_MS = 10 * 60 * 1000;
function trMineLoad(){
  const v = typeof rnViewer === 'function' ? rnViewer() : null;
  // View as (view-as.js): that person's own trial, asked for as them.
  const as = typeof vaActive === 'function' && vaActive() && typeof vaUrl === 'function';
  const who = v && v.name ? v.name + (as ? '|as' : '') : '';
  if(who !== trMineWho){ trMineWho = who; trMineRow = null; trMineAt = 0; }
  if(!who || Date.now() - trMineAt < TR_MINE_EVERY_MS) return;
  trMineAt = Date.now();
  fetch(as ? vaUrl(`${API_BASE}/api/trials/mine`) : `${API_BASE}/api/trials/mine`, {credentials: 'same-origin', cache: 'no-store'}).then(r => (r.ok ? r.json() : null)).then(d => {
    if(trMineWho !== who) return;
    const had = !!trMineRow;
    trMineRow = d && d.trial ? d.trial : null;
    if(!!trMineRow !== had && typeof window.bnavSync === 'function') window.bnavSync();
    const home = document.getElementById('homeView');
    if(trMineRow && home && home.classList.contains('active') && typeof renderRightNow === 'function') renderRightNow();
  }).catch(() => {});
}
function trHomeRow(v, boh){
  if(typeof rnRow !== 'function' || !v || !v.name) return null;
  if(!['member', 'trainer'].includes(v.role)) return null;
  trMineLoad();
  const t = trMineRow;
  if(!t) return null;
  const day = Math.max(1, Math.min(t.day, t.length));
  const row = rnRow(`${t.done}/${t.total}`, `your ${t.label} trial: Day ${day} of ${t.length}${t.next ? ` · next: ${t.next}` : ''}`, boh && typeof esText === 'function' ? esText('Your trial, day N of M', day, t.length) : '', 'trial', t.behind ? 'warn' : '');
  row.bar = t.total ? t.done / t.total : 0;
  return row;
}
