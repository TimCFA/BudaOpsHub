// ===== OUR WHY (Tim, Dec 4 2026) =====
// "Build the Scoreboard and Our Why pages as mocked up." One page for who we
// are and how we win, for everyone (a device nobody signed in on too: the
// Vision, Mission and Values were on everyone's Home until Nov 2026):
//
//   Vision, Mission and Values: Manage → Home Page's own words (homeData,
//     off Home since its redesign; they had no page until this one).
//   How we build momentum: the six pillars as LX keeps them (lxPillars,
//     Manage → TX and LX), three first; a tap shows a pillar's focus and
//     initiatives.
//   Wave Theory: the four as Guest Obsession shows them.
//   Your next role: the growth track's roles and what each takes (eoiRoles,
//     zone-reset.js), opening on the one after your own. The Expression of
//     Interest form stays on TX, for directors.
//
// Nothing is typed here and nothing is saved: a change is made where the
// words are kept. The look is the Trials page's (tr- pieces) with our-why.css.
// English only.

let owOpen = null;            // the pillar opened, by id
let owAllPillars = false;
let owRole = null;            // the role picked under Your next role

function owEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
function owOnPage(){ const v = document.getElementById('ourwhyView'); return !!(v && v.classList.contains('active')); }

// "***Headline***\n\nThe rest" → {head, body}. A headline typed in capitals
// reads in sentence case, as on the mock-up.
function owSplit(text){
  const s = String(text || '').trim();
  const m = s.match(/^\*{2,3}([\s\S]+?)\*{2,3}\s*([\s\S]*)$/);
  let head = m ? m[1].trim() : '', body = m ? m[2].trim() : s;
  if(!head){ const first = body.split(/\n+/)[0]; head = first; body = body.slice(first.length).trim(); }
  if(head && head === head.toUpperCase() && /[A-Z]/.test(head)) head = head.charAt(0) + head.slice(1).toLowerCase();
  return {head: head.replace(/[!.]$/, ''), body: body.replace(/\*{2,3}/g, '')};
}

// "• ***Hospitality*** — Serving with warmth, ..." → [{name, line}]
function owValues(text){
  return String(text || '').split(/\n+/).map(l => {
    const m = l.match(/\*{2,3}([^*]+)\*{2,3}\s*[—–-]?\s*(.*)$/);
    if(!m) return null;
    const line = m[2].replace(/\*{2,3}/g, '').trim();
    return {name: m[1].trim(), line: (line.match(/^[^.]+\./) || [line])[0]};
  }).filter(Boolean);
}

function owPillars(){
  const list = typeof lxPillars !== 'undefined' && Array.isArray(lxPillars) && lxPillars.length ? lxPillars
    : (typeof defaultPillars !== 'undefined' ? defaultPillars : []);
  return list.filter(p => p && p.title);
}

// The role after the one you hold, for those signed in by name.
function owNextRole(){
  const r = typeof acUser !== 'undefined' && acUser && acUser.role || '';
  return {trainer: 'Team Lead', lead: 'Director', director: 'Executive', admin: 'Director', manager: 'Executive'}[r] || 'Trainer';
}

const OW_CHEV = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

function owVmvHtml(){
  const h = typeof homeData !== 'undefined' && homeData ? homeData : {};
  const vision = owSplit(h.vision), mission = owSplit(h.mission), values = owValues(h.values);
  if(!vision.head && !mission.head && !values.length) return '';
  return `<section class="tr-card ow-vmv">
    ${vision.head ? `<div class="ow-block"><h3 class="tr-eyebrow">Vision</h3><p class="ow-big">${owEsc(vision.head)}</p>${vision.body ? `<p class="ow-body">${owEsc(vision.body)}</p>` : ''}</div>` : ''}
    ${mission.head ? `<div class="ow-block"><h3 class="tr-eyebrow">Mission</h3><p class="ow-big">${owEsc(mission.head)}</p>${mission.body ? `<p class="ow-body">${owEsc(mission.body)}</p>` : ''}</div>` : ''}
    ${values.length ? `<div class="ow-block"><h3 class="tr-eyebrow">Values</h3><div class="ow-values">${values.map(v => `<div class="ow-value"><b>${owEsc(v.name)}</b><span>${owEsc(v.line)}</span></div>`).join('')}</div></div>` : ''}
  </section>`;
}

function owPillarsHtml(){
  const all = owPillars();
  if(!all.length) return '';
  const shown = owAllPillars ? all : all.slice(0, 3);
  const rows = shown.map((p, i) => {
    const open = owOpen === (p.id || String(i));
    const more = [p.focus ? `<p><b>Focus:</b> ${owEsc(p.focus)}</p>` : '', p.initiatives ? `<p><b>Initiatives:</b> ${owEsc(p.initiatives)}</p>` : ''].join('');
    return `<button type="button" class="ow-pillar${open ? ' is-open' : ''}" data-ow-pillar="${owEsc(p.id || String(i))}" aria-expanded="${open}">
      <span class="ow-n">${i + 1}</span>
      <span class="tr-grow"><span class="ow-t">${owEsc(p.title)}</span>${p.goal ? `<span class="ow-m">Goal: ${owEsc(p.goal)}</span>` : ''}${open && more ? `<span class="ow-more">${more}</span>` : ''}</span>
      ${more ? `<span class="tr-chev ow-chev">${OW_CHEV}</span>` : ''}
    </button>`;
  }).join('');
  const toggle = all.length > 3 ? `<button type="button" class="tr-link ow-toggle" data-ow-all>${owAllPillars ? 'Show the first three' : `${all.length - 3} more`}</button>` : '';
  return `<section class="tr-card"><h3 class="tr-eyebrow">How we build momentum <span class="tr-count">${all.length} pillars</span></h3>${rows}${toggle}</section>`;
}

function owWaveHtml(){
  const wave = ['Commit to iPOS', 'Rule of Four', 'Positional Excellence', 'Pass the Pressure'];
  return `<section class="tr-card"><h3 class="tr-eyebrow">Wave Theory</h3>
    <p class="ow-pad ow-body">A mindset of extreme hustle that changes how we spend our <b>time</b>, <b>energy</b> and <b>focus</b>.</p>
    <div class="ow-wave">${wave.map(w => `<span>${owEsc(w)}</span>`).join('')}</div>
    <div class="ow-pad ow-inout"><p><b>In a wave:</b> every second matters, every detail counts.</p><p><b>Out of a wave:</b> reset and recover.</p></div>
  </section>`;
}

function owRoleHtml(){
  const roles = typeof eoiRoles !== 'undefined' ? Object.keys(eoiRoles) : [];
  if(!roles.length) return '';
  const pick = roles.includes(owRole) ? owRole : (roles.includes(owNextRole()) ? owNextRole() : roles[0]);
  const info = eoiRoles[pick], track = (typeof growthTrack !== 'undefined' ? growthTrack : []).find(g => g.role === pick);
  const mgr = typeof launchManager !== 'undefined' && launchManager;
  return `<section class="tr-card"><h3 class="tr-eyebrow">Your next role <span class="tr-count">tap to see what it takes</span></h3>
    <div class="ow-ladder" role="tablist">${roles.map(r => `<button type="button" role="tab" aria-selected="${r === pick}" class="${r === pick ? 'is-on' : ''}" data-ow-role="${owEsc(r)}">${owEsc(r)}</button>`).join('')}</div>
    <div class="ow-pad ow-role">
      ${track ? `<p class="ow-body">${owEsc(track.desc)}</p>` : ''}
      <p class="ow-req-h">What it takes: ${owEsc(info.from)} → ${owEsc(pick)}</p>
      <ul class="ow-req">${info.requirements.map(r => `<li>${owEsc(r)}</li>`).join('')}</ul>
      <p class="ow-body ow-ask">Ready to grow? Tell your director, or bring it to your next sit-down.</p>
      ${mgr ? `<button type="button" class="tr-link" data-launch-go="tx">Expressions of interest are on TX</button>` : ''}
    </div>
  </section>`;
}

function owRender(){
  const root = document.getElementById('ourWhyRoot');
  if(!root) return;
  const keepPills = typeof hubKeepPills === 'function' ? hubKeepPills(root, '.ow-ladder') : () => {};
  root.innerHTML = `<div class="tr-head"><h1 class="tr-h1">Our Why</h1><span class="tr-sub">Who we are and how we win</span></div>`
    + owVmvHtml() + owPillarsHtml() + owWaveHtml() + owRoleHtml();
  keepPills();
}

function owActivate(){ owRender(); }

document.addEventListener('click', e => {
  if(!e.target.closest('#ourwhyView')) return;
  const p = e.target.closest('[data-ow-pillar]'), all = e.target.closest('[data-ow-all]'), role = e.target.closest('[data-ow-role]');
  if(p){ owOpen = owOpen === p.dataset.owPillar ? null : p.dataset.owPillar; owRender(); }
  else if(all){ owAllPillars = !owAllPillars; owRender(); }
  else if(role){ owRole = role.dataset.owRole; owRender(); }
});
