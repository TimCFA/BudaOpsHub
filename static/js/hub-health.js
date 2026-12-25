// ===== HUB HEALTH (Tim, Oct 19 2026) =====
// Two halves:
//  1. Every phone sends one small note per visit (POST /api/health/visit):
//     how long until the page was usable (the saved data loaded), home-screen
//     app or browser, the signed-in role (never a name), and which tabs it
//     opened. Tabs opened later go in a note when the page is put away.
//  2. Manage → Health reads the week (GET /api/health, managers only): saves
//     that landed, refused and retried (app.py counts those as they happen),
//     how fast the hub opens, what the team opens, who uses it, the deploy.
//  3. Slow tabs (Tim, Oct 22 2026: speed is a top priority): each tab is
//     timed from the tap to its content on screen (the next frame, or for a
//     tab that waits on the server, until its data shows), and Health lists
//     the slowest. Only opens count, not a redraw when saved data comes in.

let hhViews = {};          // tabs opened since the last note
let hhOpens = {};          // {view: [ms, ...]} since the last note
let hhWaitOpen = null;     // {view, t0}: an open waiting on the server for its content
let hhVisitSent = false;
const HH_OPENS_PER_NOTE = 20;
const HH_SLOW_MS = 1000;

// Tabs whose content waits on the server the first time.
const HH_WAITS = {
  headcount: () => typeof hcAllowed === 'function' && hcAllowed() && !hcData,
  health: () => !hhData,
};

function hhTimed(view, ms){
  if(!/^[a-z]{2,20}$/.test(view) || !(ms >= 0 && ms < 60000)) return;
  const list = hhOpens[view] = hhOpens[view] || [];
  if(list.length < HH_OPENS_PER_NOTE) list.push(Math.round(ms));
}
// Timing starts at the tap (t0, performance.now()); it ends on the frame
// after the content is drawn.
function hhTimeOpen(view, t0){
  if(HH_WAITS[view] && HH_WAITS[view]()){ hhWaitOpen = {view, t0}; return; }
  if(hhWaitOpen && hhWaitOpen.view !== view) hhWaitOpen = null;     // left before it showed
  requestAnimationFrame(() => setTimeout(() => hhTimed(view, performance.now() - t0), 0));
}
// A waiting tab's data has been drawn.
function hhOpenArrived(view){
  if(!hhWaitOpen || hhWaitOpen.view !== view) return;
  const {t0} = hhWaitOpen;
  hhWaitOpen = null;
  requestAnimationFrame(() => setTimeout(() => hhTimed(view, performance.now() - t0), 0));
}

function hhNoteView(view, t0){
  if(!/^[a-z]{2,20}$/.test(view)) return;
  hhViews[view] = (hhViews[view] || 0) + 1;
  if(t0 !== undefined && view !== 'manage') hhTimeOpen(view, t0);
  if(view !== 'manage') return;
  if(typeof manageCurrentTab === 'function' && manageCurrentTab() === 'health') hhLoad();
  // Loaded ahead on the way into Manage, so Health opens at once (Tim, Oct 22 2026).
  else if(typeof launchManager !== 'undefined' && launchManager && Date.now() - hhAt > 60000){
    if(typeof requestIdleCallback === 'function') requestIdleCallback(() => hhLoad(), {timeout: 2000});
    else setTimeout(hhLoad, 300);
  }
}

function hhRole(){
  if(typeof vaActive === 'function' && vaActive()) return 'director';   // Tim viewing as someone still counts as Tim
  const role = typeof acUser !== 'undefined' && acUser ? acUser.role : '';
  if(typeof launchManager !== 'undefined' && launchManager) return role === 'manager' ? 'manager' : 'director';
  return ['lead', 'trainer', 'member', 'admin'].includes(role) ? role : 'none';
}

function hhSend(body, beacon){
  const json = JSON.stringify(body);
  try{
    if(beacon && navigator.sendBeacon && navigator.sendBeacon(`${API_BASE}/api/health/visit`, new Blob([json], {type: 'application/json'}))) return;
    fetch(`${API_BASE}/api/health/visit`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: json, keepalive: true}).catch(() => {});
  }catch(err){ /* a count is never worth an error */ }
}

function hhFlushViews(beacon){
  if(!hhVisitSent || (!Object.keys(hhViews).length && !Object.keys(hhOpens).length)) return;
  const views = hhViews, opens = hhOpens;
  hhViews = {};
  hhOpens = {};
  hhSend({views, opens}, beacon);
}

// The visit: once the saved data is on the page (that's when it's usable),
// and a moment for the sign-in check to say who's holding it.
(async () => {
  try{ await stateLoaded; }catch(err){ return; }
  const ready = Math.round(performance.now());
  setTimeout(() => {
    const views = hhViews, opens = hhOpens;
    hhViews = {};
    hhOpens = {};
    hhSend({visit: 1, ready, app: typeof stateStandalone === 'function' && stateStandalone(), role: hhRole(), views, opens});
    hhVisitSent = true;
  }, 3000);
})();
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') hhFlushViews(true); });
setInterval(() => hhFlushViews(false), 5 * 60 * 1000);

// ----- Manage → Health -----
const HH_VIEW_LABELS = {home: 'Home', positions: 'Set Ups', wastelog: 'Waste', scoreboard: 'Scoreboard', zonereset: 'Zone Reset', huddle: 'Huddle', pea: 'PEAs', talent: 'Talent', newhires: 'New Hires', trials: 'Trials', celebrate: 'Celebrate', ourwhy: 'Our Why', hospitality: 'Hospitality Supplies', leaderboards: 'Leaderboards', vendors: 'Approved Vendors', admin: 'Admin', points: 'Points', payscale: 'Pay Scale',
  foodsafety: 'Food Safety', safecount: 'Safe Count', prepboard: 'Prep Board', knownumbers: 'Know the Numbers', cem: 'CEM Insights', calendar: 'Calendar', manage: 'Manage',
  directors: 'Directors', forecast: 'Forecast', uniforms: 'Uniforms', tx: 'TX', lx: 'LX', forms: 'Forms', headcount: 'Profiles',
  health: 'Manage → Health'};
const HH_ROLE_LABELS = {member: 'Team Members', trainer: 'Trainers', lead: 'Team Leads', admin: 'Admin Team', director: 'Directors', manager: 'Manager PIN', none: 'not signed in'};
let hhData = null, hhBusy = false, hhError = '', hhAt = 0;

async function hhLoad(){
  if(hhBusy) return;
  hhBusy = true;
  try{
    const res = await fetch(`${API_BASE}/api/health`);
    if(!res.ok) throw new Error(res.status === 403 ? 'Sign in with the manager PIN or a director account.' : 'Couldn’t read the counts. Try again in a moment.');
    hhData = await res.json();
    // Frozen pages (stuck-check.js) come apart, so the week stays one read.
    try{
      const st = await fetch(`${API_BASE}/api/health/stuck`);
      hhData.stuck = st.ok ? (await st.json()).stuck || [] : null;
    }catch(e){ hhData.stuck = null; }
    hhAt = Date.now();
    hhError = '';
  }catch(err){
    hhError = err.message || 'Couldn’t reach the hub.';
  }finally{
    hhBusy = false;
  }
  hhRender();
  if(hhData && document.getElementById('manageTab-health').getAttribute('aria-selected') === 'true') hhOpenArrived('health');
}

function hhPct(list, p){
  if(!list.length) return null;
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}
function hhSecs(ms){ return ms === null ? '—' : (ms / 1000).toFixed(1) + 's'; }
function hhTapSecs(ms){ return ms !== null && ms < 1000 ? (ms / 1000).toFixed(2) + 's' : hhSecs(ms); }
function hhWhen(ms){
  if(!ms) return '—';
  const d = new Date(ms);
  const day = toLocalISODate(d) === today ? 'today' : d.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'});
  return `${day} ${d.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit'})}`;
}

// The week in one object: sums, the load times, views and roles.
function hhWeek(data){
  const days = Object.keys(data.days || {}).sort();
  const w = {saves: 0, refused: 0, refusedBy: {}, retried: 0, visits: 0, app: 0, ready: [], views: {}, roles: {}, opens: {}, open: 0, perDay: [], down: {}, downDays: 0, out: {}, outCalls: {}, outDays: 0};
  days.forEach(day => {
    const r = data.days[day] || {};
    const refused = Object.values(r.refused || {}).reduce((a, b) => a + b, 0);
    w.saves += r.saves || 0; w.refused += refused; w.retried += r.retried || 0;
    w.visits += r.visits || 0; w.app += r.app || 0;
    w.ready.push(...(r.ready || []));
    Object.entries(r.refused || {}).forEach(([k, n]) => { w.refusedBy[k] = (w.refusedBy[k] || 0) + n; });
    Object.entries(r.views || {}).forEach(([k, n]) => { w.views[k] = (w.views[k] || 0) + n; });
    Object.entries(r.opens || {}).forEach(([k, list]) => { if(Array.isArray(list)) (w.opens[k] = w.opens[k] || []).push(...list); });
    Object.entries(r.roles || {}).forEach(([k, n]) => { w.roles[k] = (w.roles[k] || 0) + n; });
    if(r.visits || r.saves) w.open++;
    const down = Object.values(r.fbDown || {}).reduce((a, b) => a + b, 0);
    Object.entries(r.fbDown || {}).forEach(([k, n]) => { w.down[k] = (w.down[k] || 0) + n; });
    if(down) w.downDays++;
    const out = Object.values(r.webOut || {}).reduce((a, b) => a + b, 0);
    Object.entries(r.webOut || {}).forEach(([k, n]) => { w.out[k] = (w.out[k] || 0) + n; });
    Object.entries(r.webCalls || {}).forEach(([k, n]) => { w.outCalls[k] = (w.outCalls[k] || 0) + n; });
    if(out) w.outDays++;
    w.perDay.push({day, visits: r.visits || 0, saves: r.saves || 0, refused, retried: r.retried || 0, down, out});
  });
  return w;
}

function hhRender(){
  const root = document.getElementById('hubHealthRoot');
  if(!root) return;
  if(hhError && !hhData){ root.innerHTML = `<p class="dir-empty">${escapeHtml(hhError)}</p>`; return; }
  if(!hhData){ root.innerHTML = '<p class="dir-empty">Loading…</p>'; return; }
  const w = hhWeek(hhData);
  const mid = hhPct(w.ready, 0.5), slow = hhPct(w.ready, 0.9);
  const perDay = Math.max(1, w.open);
  const views = Object.entries(w.views).sort((a, b) => b[1] - a[1]);
  const top = views.length ? views[0][1] : 1;
  const roles = Object.entries(w.roles).sort((a, b) => b[1] - a[1]);
  const refusedWhy = Object.entries(w.refusedBy).map(([code, n]) => `${n} × ${code === '400' ? 'rejected' : code === '413' ? 'too large' : code === '500' ? 'server error' : 'HTTP ' + code}`).join(', ');
  const tile = (n, label, cls, dark) => `<div class="hh-tile${dark ? ' is-dark' : ''}"><b class="${cls || ''}">${escapeHtml(String(n))}</b><span>${escapeHtml(label)}</span></div>`;
  root.innerHTML = `
    <div class="hh-tiles">
      ${tile(w.refused, w.refused ? `saves refused · ${refusedWhy}` : 'saves refused this week', w.refused ? 'is-bad' : 'is-ok', true)}
      ${tile(w.retried, `saves retried · ${w.saves.toLocaleString('en-US')} landed`, '', true)}
      ${tile(hhSecs(mid), 'typical time to open', '', false)}
      ${tile(hhSecs(slow), 'slowest 1 in 10 opens', slow !== null && slow > 4000 ? 'is-bad' : '', false)}
    </div>
    <div class="hh-sub">
      <h4>What the team opens <span>a day, last 7 days</span></h4>
      ${views.length ? views.slice(0, 10).map(([v, n]) => `
        <div class="hh-bar${n / top < 0.05 ? ' is-dim' : ''}"><span class="hh-l">${escapeHtml(HH_VIEW_LABELS[v] || v)}</span><span class="hh-t"><i style="width:${Math.max(2, Math.round(n / top * 100))}%"></i></span><span class="hh-v">${Math.round(n / perDay)}</span></div>`).join('') : '<p class="dir-empty">No visits counted yet. Give it a day.</p>'}
      ${w.visits ? `<p class="hh-note">${w.visits.toLocaleString('en-US')} visits · ${Math.round(w.app / w.visits * 100)}% from the home-screen app · ${roles.map(([r, n]) => `${HH_ROLE_LABELS[r] || r} ${Math.round(n / w.visits * 100)}%`).join(', ')}</p>` : ''}
    </div>
    ${hhStuckHtml(hhData.stuck)}
    ${hhSlowHtml(w)}
    ${hhOutHtml(w)}
    ${hhDownHtml(w)}
    <div class="hh-sub">
      <h4>Day by day</h4>
      <table class="hh-days"><thead><tr><th>Day</th><th>Visits</th><th>Saves</th><th>Refused</th><th>Retried</th><th>Sent</th><th>Database</th></tr></thead><tbody>
        ${[...w.perDay].reverse().map(d => `<tr><td>${escapeHtml(new Date(d.day + 'T12:00:00').toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric'}))}</td><td>${d.visits}</td><td>${d.saves}</td><td class="${d.refused ? 'is-bad' : ''}">${d.refused}</td><td>${d.retried}</td><td>${d.out ? hhMB(d.out) : '—'}</td><td>${d.down ? hhMB(d.down) : '—'}</td></tr>`).join('')}
      </tbody></table>
    </div>
    <div class="hh-sub">
      <h4>The live hub</h4>
      <p class="hh-note">Build <b>${escapeHtml(hhData.build || '?')}</b> · live since ${escapeHtml(hhWhen(hhData.liveSince))} · last save landed ${escapeHtml(hhWhen(hhData.lastSaveAt))}</p>
      <div class="hh-actions">
        <button type="button" class="btn btn-ghost hh-refresh" data-hh-refresh>${hhBusy ? 'Checking…' : 'Refresh'}</button>
        <button type="button" class="btn btn-ghost hh-refresh" data-hh-download>Download</button>
      </div>
      <p class="hh-note">Download saves this week as one file to send to Claude for an update.</p>
    </div>`;
}

// ----- Download (Tim, Dec 17 2026: "a way to download the information
// from the health tab so i can just easily upload here to give you
// updates"). One text file: what the page shows, in words, then every
// count it was drawn from (the same read, nothing new kept). No names: the
// counts carry none, and a frozen page's note carries none.
function hhReportText(data, now){
  const w = hhWeek(data);
  const at = new Date(now || Date.now());
  const days = Math.max(1, w.open), pct = p => { const v = hhPct(w.ready, p); return v === null ? '—' : hhSecs(v); };
  const L = [];
  const head = t => { L.push('', `## ${t}`); };
  L.push('# Ops Hub Buda: Manage → Health', `Downloaded ${at.toISOString()} (${at.toLocaleString('en-US', {timeZone: 'America/Chicago'})} Central)`,
    `Build ${data.build || '?'} · live since ${data.liveSince ? new Date(data.liveSince).toISOString() : '?'} · last save landed ${data.lastSaveAt ? new Date(data.lastSaveAt).toISOString() : '?'}`,
    `The week: ${Object.keys(data.days || {}).sort().join(', ')}`);
  head('Saves and opening');
  L.push(`Saves landed: ${w.saves} · refused: ${w.refused}${Object.keys(w.refusedBy).length ? ' (' + Object.entries(w.refusedBy).map(([c, n]) => `${n} × HTTP ${c}`).join(', ') + ')' : ''} · retried: ${w.retried}`,
    `Time to open: typical ${pct(0.5)}, slowest 1 in 10 ${pct(0.9)} (${w.ready.length} timed)`);
  head('What the team opens (a day)');
  Object.entries(w.views).sort((a, b) => b[1] - a[1]).forEach(([v, n]) => L.push(`- ${HH_VIEW_LABELS[v] || v}: ${Math.round(n / days)} (${n} in the week)`));
  if(w.visits) L.push(`${w.visits} visits · ${Math.round(w.app / w.visits * 100)}% from the home-screen app · ` +
    Object.entries(w.roles).sort((a, b) => b[1] - a[1]).map(([r, n]) => `${HH_ROLE_LABELS[r] || r} ${Math.round(n / w.visits * 100)}%`).join(', '));
  head('Slowest tabs (tap to content)');
  Object.entries(w.opens).filter(([, l]) => l.length)
    .map(([v, l]) => ({v, n: l.length, mid: hhPct(l, 0.5), slow: hhPct(l, 0.9), over: l.filter(ms => ms >= HH_SLOW_MS).length}))
    .sort((a, b) => b.slow - a.slow)
    .forEach(r => L.push(`- ${HH_VIEW_LABELS[r.v] || r.v}: typical ${hhTapSecs(r.mid)}, slowest 1 in 10 ${hhTapSecs(r.slow)}, ${r.over} over 1 s, ${r.n} opens`));
  head('Frozen pages (newest first)');
  if(data.stuck === null || data.stuck === undefined) L.push('Couldn’t be read.');
  else if(!data.stuck.length) L.push('None.');
  else hhStuckReal(data.stuck).rows.forEach(r => L.push(`- ${new Date(r.ts || 0).toISOString()} · ${HH_STUCK_KINDS[r.kind] || r.kind} · ${r.view || '?'} · ${r.device || '?'}${r.role ? ' · ' + (HH_ROLE_LABELS[r.role] || r.role) : ''}${r.build ? ' · build ' + r.build : ''}` +
    `${r.n ? ' · n ' + r.n : ''}${r.ms ? ' · ' + r.ms + ' ms' : ''}${r.ago ? ' · ago ' + r.ago + ' s' : ''}${r.at ? ' · at: ' + r.at : ''}${r.top ? ' · on top: ' + r.top : ''}${(r.errors || []).length ? ' · errors: ' + r.errors.join(' / ') : ''}`));
  if(data.stuck && hhStuckReal(data.stuck).asleep) L.push(`${hhStuckReal(data.stuck).asleep} older "busy" notes left out: they counted a phone asleep on the page as busy, not a freeze.`);
  const sized = (title, map, name, extra) => {
    const rows = Object.entries(map).sort((a, b) => b[1] - a[1]);
    if(!rows.length) return;
    const n = Math.max(1, extra.days);
    head(`${title} (a day)`);
    rows.forEach(([k, b]) => L.push(`- ${name(k)}: ${hhMB(b / n)}${extra.calls ? ` · ${Math.round((extra.calls[k] || 0) / n)} calls` : ''}`));
    L.push(`In all: ${hhMB(rows.reduce((a, [, b]) => a + b, 0) / n)} a day over ${extra.days} ${extra.days === 1 ? 'day' : 'days'} counted`);
  };
  sized('Data sent to phones', w.out, hhOutName, {days: w.outDays, calls: w.outCalls});
  sized('Database downloads', w.down, hhDownName, {days: w.downDays});
  head('Day by day');
  L.push('Day | Visits | Saves | Refused | Retried | Sent | Database');
  [...w.perDay].reverse().forEach(d => L.push(`${d.day} | ${d.visits} | ${d.saves} | ${d.refused} | ${d.retried} | ${d.out ? hhMB(d.out) : '—'} | ${d.down ? hhMB(d.down) : '—'}`));
  head('Every count (JSON, as /api/health and /api/health/stuck sent it)');
  L.push('```json', JSON.stringify(data), '```', '');
  return L.join('\n');
}

// A phone or iPad (the Home Screen app can't save a link's file) gets the
// share sheet: Save to Files, or straight into the Claude app. A computer
// saves the file.
async function hhDownload(){
  if(!hhData) return;
  const text = hhReportText(hhData, Date.now());
  const name = `ops-hub-health-${toLocalISODate(new Date())}.txt`;
  const file = typeof File === 'function' ? new File([text], name, {type: 'text/plain'}) : null;
  const touch = window.matchMedia && window.matchMedia('(hover:none) and (pointer:coarse)').matches;
  if(touch && file && navigator.canShare && navigator.canShare({files: [file]})){
    try{ await navigator.share({files: [file], title: name}); return; }
    catch(e){ if(e && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(new Blob([text], {type: 'text/plain'}));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// What the database sent the server (Dec 3 2026): Firebase's free plan
// counts these downloads each month. By where in the database, a day.
function hhMB(bytes){ return bytes >= 1e6 ? (bytes / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1e3)) + ' KB'; }
const HH_DOWN_LABELS = {'state': 'Saved data, read', 'w:state': 'Saved data, written'};
// Each saved-data row names its section (Dec 13 2026: seven rows all read
// "Saved data, read", so Health couldn't say which section cost what).
function hhDownName(k){
  const w = k.startsWith('w:'), base = w ? k.slice(2) : k;
  const [top, sub] = base.split('~');
  const label = HH_DOWN_LABELS[w ? 'w:' + top : top];
  if(label) return sub ? `${label}: ${sub}` : `${label}: all of it`;
  return (w ? 'Written: ' : '') + base.replace(/~/g, ' / ');
}
function hhDownHtml(w){
  const rows = Object.entries(w.down).sort((a, b) => b[1] - a[1]);
  if(!rows.length) return '';
  const days = Math.max(1, w.downDays), top = rows[0][1];
  return `<div class="hh-sub">
      <h4>Database downloads <span>a day, last 7 days</span></h4>
      ${rows.slice(0, 10).map(([k, n]) => `
        <div class="hh-bar${n / top < 0.05 ? ' is-dim' : ''}"><span class="hh-l">${escapeHtml(hhDownName(k))}</span><span class="hh-t"><i style="width:${Math.max(2, Math.round(n / top * 100))}%"></i></span><span class="hh-v">${hhMB(n / days)}</span></div>`).join('')}
      <p class="hh-note">${hhMB(rows.reduce((a, [, n]) => a + n, 0) / days)} a day in all. Firebase's free plan allows 10 GB a month.</p>
    </div>`;
}

// What the server sent the phones (Dec 17 2026): Render's Hobby plan
// allows 5 GB a month. By kind of reply, a day (app.py _out_meter).
const HH_OUT_LABELS = {
  'static': 'Scripts, styles and pictures', 'page': 'The page itself',
  'state~sync': 'Saved data, checks every 30 s', 'state~load': 'Saved data, opening the hub',
  'state~patch': 'Saves', 'home~lines': 'Home’s lines', 'timers~state': 'Timers',
};
function hhOutName(k){ return HH_OUT_LABELS[k] || k.replace(/~/g, '/'); }
function hhOutHtml(w){
  const rows = Object.entries(w.out).sort((a, b) => b[1] - a[1]);
  if(!rows.length) return '';
  const days = Math.max(1, w.outDays), top = rows[0][1];
  const total = rows.reduce((a, [, n]) => a + n, 0) / days;
  return `<div class="hh-sub">
      <h4>Data sent to phones <span>a day, last 7 days</span></h4>
      ${rows.slice(0, 10).map(([k, n]) => `
        <div class="hh-bar${n / top < 0.05 ? ' is-dim' : ''}"><span class="hh-l">${escapeHtml(hhOutName(k))} · ${Math.round((w.outCalls[k] || 0) / days).toLocaleString('en-US')}×</span><span class="hh-t"><i style="width:${Math.max(2, Math.round(n / top * 100))}%"></i></span><span class="hh-v">${hhMB(n / days)}</span></div>`).join('')}
      <p class="hh-note">About ${hhMB(total)} a day in all, ${hhMB(total * 30)} a month at this rate. Render’s plan includes 5 GB a month, then $0.15 a GB.</p>
    </div>`;
}

// Frozen pages (stuck-check.js; Tim, Dec 8 2026): what a page saw when it
// stopped taking taps, newest first, last 7 days.
const HH_STUCK_KINDS = {
  taps: 'Taps on buttons stopped working',
  notouch: 'Scrolled, but no touch reached the page',
  stall: 'The page was busy and couldn’t answer',
  onscreen: 'Closed while it was frozen',
  error: 'Script error',
  partial: 'Didn’t load whole',
  old: 'Opened an old copy of the page',
};
// A "busy" note from before Dec 18 2026 timed the gap on the wall clock, so
// a phone locked on a page and picked up later counted as busy the whole
// time (Dec 17 2026: nearly all of them, on Set Ups, the page left open
// most). Only notes timed on the page's own clock (`clock: 'awake'`) are
// freezes; the rest are left out and counted in one line.
function hhStuckReal(list){
  const all = Array.isArray(list) ? list : [];
  const rows = all.filter(r => !(r.kind === 'stall' && r.clock !== 'awake'));
  return {rows, asleep: all.length - rows.length};
}
function hhStuckHtml(list){
  if(list === null) return '';
  const {rows, asleep} = hhStuckReal(list);
  const asleepNote = asleep ? `<p class="hh-note">${asleep} older “busy” ${asleep === 1 ? 'note' : 'notes'} left out: ${asleep === 1 ? 'it' : 'they'} counted a phone asleep on the page as busy, not a freeze.</p>` : '';
  if(!rows.length) return `<div class="hh-sub"><h4>Frozen pages <span>last 7 days</span></h4><p class="dir-empty">None. A page that stops taking taps reports it here.</p>${asleepNote}</div>`;
  const what = r => {
    const bits = [];
    if(r.kind === 'taps' && r.n) bits.push(`${r.n} taps in a row`);
    if(r.kind === 'stall' && r.ms) bits.push(`${(r.ms / 1000).toFixed(1)}s`);
    if(r.kind === 'stall' && r.ago != null) bits.push(`last touch ${r.ago}s before`);
    if(r.kind === 'notouch' && r.ago) bits.push(`no touch for ${r.ago}s`);
    if(r.kind === 'partial') bits.push(r.n > 1 ? 'still after reloading' : 'reloaded itself');
    if(r.kind === 'onscreen' && r.ago) bits.push(`${Math.round(r.ago / 60)} min before this load`);
    return bits.join(' · ');
  };
  return `<div class="hh-sub">
      <h4>Frozen pages <span>last 7 days, newest first</span></h4>
      <ul class="hh-stuck">${rows.slice(0, 20).map(r => `
        <li><b>${escapeHtml(HH_STUCK_KINDS[r.kind] || r.kind)}</b>${what(r) ? ` <span>${escapeHtml(what(r))}</span>` : ''}
          <small>${escapeHtml(hhWhen(r.ts))} · ${escapeHtml(r.view || '?')} · ${escapeHtml(r.device || '?')}${r.role ? ' · ' + escapeHtml(HH_ROLE_LABELS[r.role] || r.role) : ''}${r.build ? ' · build ' + escapeHtml(r.build) : ''}</small>
          ${r.at ? `<small>At: ${escapeHtml(r.at)}</small>` : ''}
          ${r.top ? `<small>On top: ${escapeHtml(r.top)}</small>` : ''}
          ${(r.errors || []).length ? `<small>Errors: ${escapeHtml(r.errors.join(' / '))}</small>` : ''}
        </li>`).join('')}</ul>${asleepNote}
    </div>`;
}

// Slowest tabs first: tap to content, typical and the slowest 1 in 10.
function hhSlowHtml(w){
  const rows = Object.entries(w.opens).filter(([, l]) => l.length)
    .map(([v, l]) => ({v, n: l.length, mid: hhPct(l, 0.5), slow: hhPct(l, 0.9), over: l.filter(ms => ms >= HH_SLOW_MS).length}))
    .sort((a, b) => b.slow - a.slow);
  const body = rows.length ? `<table class="hh-days hh-slow"><thead><tr><th>Tab</th><th>Typical</th><th>Slowest 1 in 10</th><th>Over 1 sec</th><th>Opens</th></tr></thead><tbody>
      ${rows.slice(0, 10).map(r => `<tr><td>${escapeHtml(HH_VIEW_LABELS[r.v] || r.v)}</td><td>${hhTapSecs(r.mid)}</td><td class="${r.slow >= HH_SLOW_MS ? 'is-bad' : ''}">${hhTapSecs(r.slow)}</td><td class="${r.over ? 'is-bad' : ''}">${r.over}</td><td>${r.n.toLocaleString('en-US')}</td></tr>`).join('')}
    </tbody></table>` : '<p class="dir-empty">No tabs timed yet. Phones start timing after they reload.</p>';
  return `<div class="hh-sub">
      <h4>Slowest tabs <span>tap to content, last 7 days</span></h4>
      ${body}
      <p class="hh-note">Over a second is slow: it shows in red.</p>
    </div>`;
}

document.getElementById('hubHealthRoot').addEventListener('click', e => {
  if(e.target.closest('[data-hh-refresh]')) hhLoad();
  if(e.target.closest('[data-hh-download]')) hhDownload();
});
document.getElementById('manageTabs').addEventListener('click', e => {
  const b = e.target.closest('[data-manage-go]');
  if(b && b.dataset.manageGo === 'health'){ hhTimeOpen('health', performance.now()); hhViews.health = (hhViews.health || 0) + 1; hhLoad(); }
});
