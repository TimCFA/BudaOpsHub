// ===== CELEBRATE (Tim, Dec 3-4 2026) =====
// "I'll be partially taking over on things like birthday celebrations,
// anniversary celebrations, team acknowledgements." Its own page
// (/celebrate). Birthdays and work anniversaries come from Profiles, so
// nobody types them; the server (celebrate_api.py) works them out and sends
// each person only what they may see.
//
//   Everyone signed in: today's banner, this month's birthdays and
//   anniversaries (name and day only, never a year or an age; Tim, Dec 4
//   2026), and the shout-outs.
//   The planners (directors, the manager PIN, the Admin Team: who sees
//   birthdays in Profiles): Coming up, the last week and the next three,
//   with the age someone turns, what went by unmarked in red, and a
//   Celebrate button that keeps how it was marked; who has no birthday or
//   hire date on file, with the way to Profiles' import.
//   Team Leads and up give shout-outs, each naming the value it showed
//   (Hospitality, Hustle, Humility); the giver or a planner takes one down.
//
// The look is the Trials page's (Home's language): it uses trials.css's
// tr- pieces (banner, cards, rows, sheet, buttons) and celebrate.css adds
// its own. English only: a culture page the leaders run.

const CEL_FRESH_MS = 60 * 1000;
let celData = null, celAt = 0, celLoading = false, celError = '', celDenied = false;
let celTab = 'coming';     // the planner's: coming / shouts
let celSheet = null;       // the sheet up: {type, ...}
let celBusy = false;

function celEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function celInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  return ((w[0] || '')[0] || '').toUpperCase() + (w.length > 1 ? (w[w.length - 1][0] || '').toUpperCase() : '');
}
function celFirst(name){ return String(name || '').trim().split(/\s+/)[0] || ''; }
function celDay(iso){ const d = new Date(String(iso) + 'T12:00:00'); return isNaN(d) ? null : d; }
function celDow(iso){ const d = celDay(iso); return d ? d.toLocaleDateString('en-US', {weekday: 'short'}) : ''; }
function celNum(iso){ const d = celDay(iso); return d ? d.getDate() : ''; }
function celLong(iso){ const d = celDay(iso); return d ? d.toLocaleDateString('en-US', {weekday: 'long', month: 'short', day: 'numeric'}) : ''; }
function celAddDays(iso, n){ const d = celDay(iso); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function celWhen(ms){
  if(!ms) return '';
  const d = new Date(ms), iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const t = celData && celData.today;
  if(iso === t) return 'today';
  if(t && iso === celAddDays(t, -1)) return 'yesterday';
  return d.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
}
const celPlural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
function celYears(n){ return n === 1 ? '1 year with us' : `${n} years with us`; }

const CEL_ICON = {
  cake: '<path d="M4 20h16"/><path d="M5 20v-6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6"/><path d="M5 16c2 1.5 4-1.5 6 0s4 1.5 6 0 2-1.5 2 0"/><path d="M12 12V8"/><path d="M12 5c-1 1-1 2 0 3 1-1 1-2 0-3z"/>',
  star: '<path d="M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 16.6 6.7 19.5l1.1-6L3.4 9.3l6-.8z"/>',
  heart: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
  check: '<path d="M5 12l5 5L20 7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/>'
};
function celSvg(k, s){ return `<svg viewBox="0 0 24 24" width="${s || 16}" height="${s || 16}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${CEL_ICON[k]}</svg>`; }

// Who can open the page: everyone signed in by name, and the manager PIN;
// never a signed-out device (the names are the team's).
function celShown(){ return !(typeof scSignedOut === 'function' && scSignedOut()); }
function celOnPage(){ const v = document.getElementById('celebrateView'); return !!(v && v.classList.contains('active')); }

async function celLoad(force){
  if(celLoading || (!force && celData && Date.now() - celAt < CEL_FRESH_MS)) return;
  celLoading = true;
  try{
    const res = await fetch(`${API_BASE}/api/celebrate`, {credentials: 'same-origin', cache: 'no-store'});
    if(res.status === 401 || res.status === 403){ celDenied = true; celData = null; }
    else if(!res.ok) throw new Error('status ' + res.status);
    else { celData = await res.json(); celAt = Date.now(); celDenied = false; celError = ''; }
  }catch(e){
    celError = 'Couldn’t reach the server. Pull down or open the page again in a moment.';
  }finally{
    celLoading = false;
  }
  if(celOnPage()) celRender();
}

function celActivate(){
  celRender();
  celLoad(false);
}

async function celSend(type, data){
  if(celBusy) return false;
  celBusy = true;
  const cid = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  try{
    const res = await fetch(`${API_BASE}/api/celebrate/events`, {method: 'POST', credentials: 'same-origin', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({type, cid, data})});
    const out = await res.json().catch(() => ({}));
    if(!res.ok){ if(celSheet) celSheet.error = out.error || 'That didn’t save. Try again.'; return false; }
    return true;
  }catch(e){
    if(celSheet) celSheet.error = 'Couldn’t reach the server. Try again in a moment.';
    return false;
  }finally{
    celBusy = false;
  }
}

// ----- the rows -----
function celKind(r, withAge){
  if(r.kind === 'birthday') return `<span class="cel-kind is-bday">${celSvg('cake', 14)} Birthday</span>${withAge && r.age ? ` · turns ${r.age}` : ''}`;
  return `<span class="cel-kind">${celSvg('star', 14)} ${celEsc(celYears(r.years))}</span>`;
}
function celWhenBox(iso){
  return `<span class="cel-when"><span class="cel-dow">${celEsc(celDow(iso))}</span><b>${celNum(iso)}</b></span>`;
}
function celTeamRow(r){
  const today = celData.today === r.date;
  const past = r.date < celData.today;
  return `<div class="cel-row${today ? ' is-today' : ''}${past ? ' is-past' : ''}">${celWhenBox(r.date)}<span class="tr-ini">${celEsc(celInitials(r.name))}</span>
    <span class="tr-grow"><span class="tr-name">${celEsc(r.name)}</span><span class="tr-meta">${celKind(r, false)}${today ? ' · <b class="cel-now">Today</b>' : ''}</span></span></div>`;
}
function celPlanRow(r, i){
  const t = celData.today, past = r.date < t, today = r.date === t;
  const act = r.marked
    ? `<button type="button" class="cel-act is-done" data-cel-open="${i}" aria-label="Celebrated: see how">${celSvg('check', 15)} Done</button>`
    : `<button type="button" class="cel-act${past || today ? ' is-red' : ''}" data-cel-open="${i}">Celebrate</button>`;
  const role = r.role && r.role !== 'member' ? ` · ${celEsc(celRole(r.role))}` : '';
  const how = r.marked ? `<span class="cel-how-line">${celEsc((celData.how || {})[r.marked.how] || '')}${r.marked.note ? `: ${celEsc(r.marked.note)}` : ''}</span>` : '';
  return `<div class="cel-row${today ? ' is-today' : ''}">${celWhenBox(r.date)}<span class="tr-ini">${celEsc(celInitials(r.name))}</span>
    <span class="tr-grow"><span class="tr-name">${celEsc(r.name)}</span><span class="tr-meta">${celKind(r, true)}${role}</span>${how}</span>${act}</div>`;
}
function celRole(role){ return ({trainer: 'Trainer', lead: 'Team Lead', admin: 'Admin Team', director: 'Director'})[role] || ''; }

function celShoutHtml(s){
  return `<div class="cel-shout">
    <div class="cel-shout-top"><span class="tr-ini">${celEsc(celInitials(s.to))}</span>
      <span class="tr-grow"><span class="tr-name">${celEsc(s.to)}</span><span class="tr-meta">from ${celEsc(s.mine ? 'you' : celFirst(s.by))} · ${celEsc(celWhen(s.at))}</span></span>
      <span class="tr-pill is-quiet">${celEsc(s.value)}</span></div>
    <p class="cel-shout-text">${celEsc(s.text)}</p>
    ${s.canRemove ? `<button type="button" class="cel-shout-x" data-cel-unshout="${celEsc(s.id)}">Take down</button>` : ''}
  </div>`;
}
function celShoutsCard(){
  const list = celData.shouts || [];
  const give = celData.mayShout ? '<button type="button" class="cel-give" data-cel-give>+ Give one</button>' : '';
  const body = list.length ? list.map(celShoutHtml).join('')
    : `<p class="tr-quiet tr-pad">${celData.mayShout ? 'No shout-outs yet. Catch someone doing it right and give the first one.' : 'No shout-outs yet.'}</p>`;
  return `<section class="tr-card"><h3 class="tr-eyebrow">Shout-outs ${give}</h3>${body}</section>`;
}

// ----- the page -----
function celHead(sub){
  return `<div class="tr-head"><h1 class="tr-h1">Celebrate</h1><span class="tr-sub">${celEsc(sub)}</span></div>`;
}
function celTodayBanner(list){
  const today = list.filter(r => r.date === celData.today);
  if(!today.length) return '';
  const first = today[0];
  const big = first.kind === 'birthday' ? `Happy birthday, ${celFirst(first.name)}!` : `${celFirst(first.name)}: ${celYears(first.years)}!`;
  const rest = today.slice(1).map(r => r.kind === 'birthday' ? `${celFirst(r.name)}’s birthday` : `${celFirst(r.name)}’s ${celPlural(r.years, 'year')}`);
  return `<div class="tr-banner is-navy"><span class="tr-banner-k">Today</span><span class="tr-banner-big">${celEsc(big)}</span>${rest.length ? `<span class="tr-banner-sub">and ${celEsc(rest.join(', '))}</span>` : ''}</div>`;
}

function celTeamHtml(){
  const month = celData.month || [];
  const mName = celDay(celData.today).toLocaleDateString('en-US', {month: 'long'});
  const rows = month.map(celTeamRow).join('');
  return celHead(`This month at CFA Buda`) + celTodayBanner(month) + `
    <section class="tr-card"><h3 class="tr-eyebrow">${celEsc(mName)} <span class="tr-count">${month.length ? celPlural(month.length, 'celebration') : ''}</span></h3>
      ${rows || `<p class="tr-quiet tr-pad">No birthdays or anniversaries on file this month.</p>`}</section>` + celShoutsCard();
}

function celPlannerHtml(){
  const t = celData.today, list = celData.coming || [];
  // This week runs to Saturday; the store is closed Sundays.
  const dow = celDay(t).getDay(), weekEnd = celAddDays(t, 6 - dow);
  const missed = list.filter(r => r.date < t && !r.marked);
  const groups = [
    {k: 'Went by', rows: list.filter(r => r.date < t), sub: 'the last 7 days'},
    {k: 'This week', rows: list.filter(r => r.date >= t && r.date <= weekEnd), sub: ''},
    {k: 'Next two weeks', rows: list.filter(r => r.date > weekEnd), sub: ''}
  ];
  let banner;
  if(missed.length){
    const names = missed.slice(0, 2).map(r => `${celFirst(r.name)}’s ${r.kind === 'birthday' ? 'birthday' : celPlural(r.years, 'year')} (${celDow(r.date)})`);
    banner = `<div class="tr-banner is-bad"><span class="tr-banner-k">Needs someone</span><span class="tr-banner-big">${celEsc(celPlural(missed.length, 'celebration'))} went by unmarked</span><span class="tr-banner-sub">${celEsc(names.join(' and '))}${missed.length > 2 ? ' and more' : ''}</span></div>`;
  }else{
    const todays = list.filter(r => r.date === t);
    banner = todays.length ? celTodayBanner(list)
      : `<div class="tr-banner is-ok"><span class="tr-banner-k">All caught up</span><span class="tr-banner-big">${list.filter(r => r.date >= t).length ? celPlural(list.filter(r => r.date >= t && r.date <= weekEnd).length, 'celebration') + ' this week' : 'Nothing coming up'}</span><span class="tr-banner-sub">Everything from the last week was marked.</span></div>`;
  }
  const idx = new Map(list.map((r, i) => [r, i]));
  const cards = groups.filter(g => g.rows.length || g.k === 'This week').map(g => `
    <section class="tr-card"><h3 class="tr-eyebrow">${celEsc(g.k)} <span class="tr-count">${celEsc(g.sub || (g.rows.length ? celPlural(g.rows.length, 'celebration') : ''))}</span></h3>
      ${g.rows.length ? g.rows.map(r => celPlanRow(r, idx.get(r))).join('') : '<p class="tr-quiet tr-pad">Nothing this week.</p>'}</section>`).join('');
  const miss = celData.missing || {birthday: [], hireDate: []};
  const missHtml = (miss.birthday.length || miss.hireDate.length) ? `
    <section class="tr-card cel-missing"><h3 class="tr-eyebrow">Not on file</h3>
      ${miss.birthday.length ? `<details class="cel-det"><summary><b>${celEsc(celPlural(miss.birthday.length, 'person', 'people'))}</b> with no birthday</summary><p>${celEsc(miss.birthday.join(', '))}</p></details>` : ''}
      ${miss.hireDate.length ? `<details class="cel-det"><summary><b>${celEsc(celPlural(miss.hireDate.length, 'person', 'people'))}</b> with no hire date</summary><p>${celEsc(miss.hireDate.join(', '))}</p></details>` : ''}
      <div class="tr-pad"><button type="button" class="tr-btn is-quiet" data-cel-profiles>Add them in Profiles → Team</button></div></section>` : '';
  const seg = `<div class="tr-seg" role="tablist">${[['coming', 'Coming up'], ['shouts', 'Shout-outs'], ['month', 'Team view']].map(([k, l]) =>
    `<button type="button" role="tab" aria-selected="${celTab === k}" class="tr-seg-b${celTab === k ? ' is-on' : ''}" data-cel-tab="${k}">${l}</button>`).join('')}</div>`;
  let body;
  if(celTab === 'shouts') body = celShoutsCard();
  else if(celTab === 'month'){
    const month = celData.month || [];
    const mName = celDay(t).toLocaleDateString('en-US', {month: 'long'});
    body = `<p class="tr-quiet cel-lead">What the team sees: the name and the day, never the year or an age.</p>` + celTodayBanner(month) + `
      <section class="tr-card"><h3 class="tr-eyebrow">${celEsc(mName)} <span class="tr-count">${month.length ? celPlural(month.length, 'celebration') : ''}</span></h3>
      ${month.map(celTeamRow).join('') || '<p class="tr-quiet tr-pad">No birthdays or anniversaries on file this month.</p>'}</section>`;
  }
  else body = banner + cards + missHtml;
  return celHead('Birthdays, anniversaries and shout-outs') + seg + body;
}

function celRender(){
  const root = document.getElementById('celebrateRoot');
  if(!root) return;
  if(!celShown() || celDenied){
    root.innerHTML = celHead('Birthdays, anniversaries and shout-outs') + '<p class="tr-quiet">Sign in to see who we’re celebrating.</p>';
    return;
  }
  if(!celData){
    root.innerHTML = celHead('Birthdays, anniversaries and shout-outs') + `<p class="tr-quiet">${celEsc(celError || 'Loading…')}</p>`;
    return;
  }
  const err = celError ? `<p class="tr-err">${celEsc(celError)}</p>` : '';
  root.innerHTML = err + (celData.planner ? celPlannerHtml() : celTeamHtml());
  celDrawSheet();
}

// ----- the sheets -----
function celModal(){
  let el = document.getElementById('celebrateModal');
  if(!el){
    el = document.createElement('div');
    el.className = 'overlay tr-overlay';
    el.id = 'celebrateModal';
    el.innerHTML = '<div class="sheet tr-sheet" role="dialog" aria-modal="true" aria-labelledby="celSheetTitle"></div>';
    el.addEventListener('click', e => { if(e.target === el) celCloseSheet(); });
    el.addEventListener('click', celSheetClick);
    el.addEventListener('input', e => {
      if(!celSheet) return;
      if(e.target.matches('[data-cel-note]')) celSheet.note = e.target.value;
      if(e.target.matches('[data-cel-text]')) celSheet.text = e.target.value;
      if(e.target.matches('[data-cel-to]')) celSheet.to = e.target.value;
      const go = el.querySelector('[data-cel-save]');
      if(go) go.disabled = !celReady();
    });
    el.addEventListener('change', e => {
      if(celSheet && e.target.matches('[data-cel-to]')){ celSheet.to = e.target.value; const go = el.querySelector('[data-cel-save]'); if(go) go.disabled = !celReady(); }
    });
    document.body.appendChild(el);
  }
  return el;
}
function celCloseSheet(){ celSheet = null; const el = document.getElementById('celebrateModal'); if(el) el.classList.remove('active'); }
function celReady(){
  const s = celSheet;
  if(!s) return false;
  if(s.type === 'mark') return !!s.how && (s.how !== 'other' || !!(s.note || '').trim());
  if(s.type === 'shout') return !!s.to && !!s.value && (s.text || '').trim().length >= 3;
  return true;
}
function celSheetHtml(){
  const s = celSheet, err = s.error ? `<p class="tr-err">${celEsc(s.error)}</p>` : '';
  if(s.type === 'mark'){
    const r = s.rec;
    const what = r.kind === 'birthday' ? `${celFirst(r.name)}’s birthday${r.age ? `, turning ${r.age}` : ''}` : `${celFirst(r.name)}’s ${celPlural(r.years, 'year')} with us`;
    if(r.marked){
      return `<span class="tr-small">${celEsc(celLong(r.date))}</span><h2 class="tr-sheet-title" id="celSheetTitle">${celEsc(what)}</h2>
        <div class="tr-what">${celSvg('check', 15)} <b>${celEsc((celData.how || {})[r.marked.how] || '')}</b>${r.marked.note ? `: “${celEsc(r.marked.note)}”` : ''}<br><span class="tr-meta">Marked by ${celEsc(r.marked.by || 'a director')}, ${celEsc(celWhen(r.marked.at))}</span></div>
        ${err}<button type="button" class="tr-btn is-quiet" data-cel-close>Done</button>
        <button type="button" class="tr-link is-bad" data-cel-unmark="${celEsc(r.marked.id)}">Not celebrated after all</button>`;
    }
    const opts = Object.entries(celData.how || {}).map(([k, l]) =>
      `<button type="button" class="tr-dec-b${s.how === k ? ' is-sel' : ''}" data-cel-how="${k}" aria-pressed="${s.how === k}"><b>${celEsc(l)}</b></button>`).join('');
    return `<span class="tr-small">${celEsc(celLong(r.date))}</span><h2 class="tr-sheet-title" id="celSheetTitle">${celEsc(what)}</h2>
      <div class="tr-eyebrow tr-lbl">How did we celebrate?</div><div class="tr-dec cel-how">${opts}</div>
      <label class="tr-field"><span class="tr-eyebrow">A note ${s.how === 'other' ? '' : '(optional)'}</span><textarea class="tr-note-in" rows="2" maxlength="200" data-cel-note placeholder="e.g. Cookie cake at the 3pm huddle">${celEsc(s.note || '')}</textarea></label>
      ${err}<button type="button" class="tr-btn" data-cel-save ${celReady() ? '' : 'disabled'}>Mark celebrated</button>
      <button type="button" class="tr-link" data-cel-close>Cancel</button>`;
  }
  if(s.type === 'shout'){
    const team = celData.team || [];
    const vals = (celData.values || []).map(v => `<button type="button" class="tr-dec-b${s.value === v ? ' is-sel' : ''}" data-cel-value="${celEsc(v)}" aria-pressed="${s.value === v}"><b>${celEsc(v)}</b></button>`).join('');
    return `<h2 class="tr-sheet-title" id="celSheetTitle">Give a shout-out</h2>
      <label class="tr-field"><span class="tr-eyebrow">Who</span><select class="tr-note-in" data-cel-to><option value="">Pick someone</option>${team.map(n => `<option${s.to === n ? ' selected' : ''}>${celEsc(n)}</option>`).join('')}</select></label>
      <div class="tr-eyebrow tr-lbl">The value it showed</div><div class="tr-dec is-3 cel-vals">${vals}</div>
      <label class="tr-field"><span class="tr-eyebrow">What they did</span><textarea class="tr-note-in" rows="3" maxlength="400" data-cel-text placeholder="What you saw, so the team can see it too">${celEsc(s.text || '')}</textarea></label>
      <p class="tr-quiet">Everyone signed in sees it.</p>
      ${err}<button type="button" class="tr-btn" data-cel-save ${celReady() ? '' : 'disabled'}>Post shout-out</button>
      <button type="button" class="tr-link" data-cel-close>Cancel</button>`;
  }
  if(s.type === 'unshout'){
    const sh = (celData.shouts || []).find(x => x.id === s.id);
    return `<h2 class="tr-sheet-title" id="celSheetTitle">Take down ${celEsc(sh ? celFirst(sh.to) + '’s' : 'this')} shout-out?</h2>
      <p class="tr-quiet">It comes off the page for everyone.</p>${err}
      <button type="button" class="tr-btn" data-cel-save>Take it down</button><button type="button" class="tr-link" data-cel-close>Keep it</button>`;
  }
  return '';
}
function celDrawSheet(){
  if(!celSheet){ const el = document.getElementById('celebrateModal'); if(el) el.classList.remove('active'); return; }
  const el = celModal();
  el.querySelector('.tr-sheet').innerHTML = celSheetHtml();
  el.classList.add('active');
}
async function celSheetClick(e){
  const s = celSheet;
  if(!s) return;
  if(e.target.closest('[data-cel-close]')){ celCloseSheet(); return; }
  const how = e.target.closest('[data-cel-how]');
  if(how){ s.how = how.dataset.celHow; celDrawSheet(); return; }
  const val = e.target.closest('[data-cel-value]');
  if(val){ s.value = val.dataset.celValue; celDrawSheet(); return; }
  const un = e.target.closest('[data-cel-unmark]');
  if(un){
    if(await celSend('unmark', {of: un.dataset.celUnmark})){ celCloseSheet(); await celLoad(true); } else celDrawSheet();
    return;
  }
  if(!e.target.closest('[data-cel-save]') || !celReady()) return;
  let ok = false;
  if(s.type === 'mark') ok = await celSend('mark', {kind: s.rec.kind, name: s.rec.name, date: s.rec.date, how: s.how, note: s.note || ''});
  else if(s.type === 'shout') ok = await celSend('shout', {to: s.to, value: s.value, text: s.text});
  else if(s.type === 'unshout') ok = await celSend('unshout', {of: s.id});
  if(ok){
    const msg = s.type === 'mark' ? 'Marked celebrated' : s.type === 'shout' ? 'Shout-out posted' : 'Taken down';
    celCloseSheet();
    if(typeof showToast === 'function') showToast(msg);
    await celLoad(true);
  }else celDrawSheet();
}

document.addEventListener('click', e => {
  const root = document.getElementById('celebrateRoot');
  if(!root || !root.contains(e.target) || !celData) return;
  const tab = e.target.closest('[data-cel-tab]');
  if(tab){ celTab = tab.dataset.celTab; celRender(); return; }
  const open = e.target.closest('[data-cel-open]');
  if(open){ const rec = (celData.coming || [])[Number(open.dataset.celOpen)]; if(rec){ celSheet = {type: 'mark', rec, how: '', note: ''}; celDrawSheet(); } return; }
  if(e.target.closest('[data-cel-give]')){ celSheet = {type: 'shout', to: '', value: '', text: ''}; celDrawSheet(); return; }
  const un = e.target.closest('[data-cel-unshout]');
  if(un){ celSheet = {type: 'unshout', id: un.dataset.celUnshout}; celDrawSheet(); return; }
  if(e.target.closest('[data-cel-profiles]') && typeof launchShowTab === 'function'){ launchShowTab('headcount'); window.scrollTo({top: 0}); }
});
