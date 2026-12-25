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
// words are kept. English only. The look is a poster (Tim, Dec 25 2026: the
// page read "a little bland and one note color wise"; of three mock-ups he
// picked C, "White with color"; project files, uniform-look/our-why/): white
// cards with the brand's colors in the words, the mission and the icons.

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

// A heart for our mission's "winning hearts", behind the vision.
const OW_HEART = '<svg class="ow-heart" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21C5 15.4 2 12 2 7.9 2 4.9 4.3 3 6.9 3 9 3 10.9 4.1 12 6c1.1-1.9 3-3 5.1-3C19.7 3 22 4.9 22 7.9 22 12 19 15.4 12 21z"/></svg>';
// Each value's own mark; one the store adds later gets the heart.
const OW_VALUE_ICONS = {
  hospitality: '<path d="M20.5 5.500a5 5 0 0 0-7.1 0L12 6.900l-1.4-1.400a5 5 0 0 0-7.1 7.100L12 21l8.5-8.400a5 5 0 0 0 0-7.100z"/>',
  hustle: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  humility: '<path d="M12 21v-9M12 12C12 8 9 6 4 6c0 5 3 7 8 6zM12 14c0-4 3-7 8-7 0 5-3 8-8 7z"/>'
};
const owIcon = name => `<span class="ow-ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${OW_VALUE_ICONS[String(name).toLowerCase()] || OW_VALUE_ICONS.hospitality}</svg></span>`;

function owVmvHtml(){
  const h = typeof homeData !== 'undefined' && homeData ? homeData : {};
  const vision = owSplit(h.vision), mission = owSplit(h.mission), values = owValues(h.values);
  const poster = (cls, label, x, mark) => x.head ? `<section class="ow-poster ${cls}">${mark}<h2 class="ow-label">${label}</h2><p class="ow-big">${owEsc(x.head)}</p>${x.body ? `<p class="ow-body">${owEsc(x.body)}</p>` : ''}</section>` : '';
  const top = poster('ow-vision', 'Our vision', vision, OW_HEART) + poster('ow-mission', 'Our mission', mission, '');
  return (top ? `<div class="ow-top">${top}</div>` : '')
    + (values.length ? `<h2 class="sr-only">Our values</h2><div class="ow-values">${values.map(v => `<div class="ow-value">${owIcon(v.name)}<div><b>${owEsc(v.name)}</b><span>${owEsc(v.line)}</span></div></div>`).join('')}</div>` : '');
}

const owHead = (title, note) => `<div class="ow-head"><h2>${title}</h2>${note ? `<span>${note}</span>` : ''}</div>`;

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
  return `<section>${owHead('How we build momentum', `${all.length} pillars`)}<div class="ow-card">${rows}${toggle}</div></section>`;
}

function owWaveHtml(){
  const wave = ['Commit to iPOS', 'Rule of Four', 'Positional Excellence', 'Pass the Pressure'];
  return `<section>${owHead('Wave Theory')}
    <p class="ow-body ow-lead">A mindset of extreme hustle that changes how we spend our <b>time</b>, <b>energy</b> and <b>focus</b>.</p>
    <div class="ow-wave">${wave.map(w => `<span>${owEsc(w)}</span>`).join('')}</div>
    <div class="ow-inout"><p><b>In a wave:</b> every second matters, every detail counts.</p><p><b>Out of a wave:</b> reset and recover.</p></div>
  </section>`;
}

function owRoleHtml(){
  const roles = typeof eoiRoles !== 'undefined' ? Object.keys(eoiRoles) : [];
  if(!roles.length) return '';
  const pick = roles.includes(owRole) ? owRole : (roles.includes(owNextRole()) ? owNextRole() : roles[0]);
  const info = eoiRoles[pick], track = (typeof growthTrack !== 'undefined' ? growthTrack : []).find(g => g.role === pick);
  const mgr = typeof launchManager !== 'undefined' && launchManager;
  return `<section>${owHead('Your next role', 'Tap to see what it takes')}<div class="ow-card">
    <div class="ow-ladder" role="tablist">${roles.map(r => `<button type="button" role="tab" aria-selected="${r === pick}" class="${r === pick ? 'is-on' : ''}" data-ow-role="${owEsc(r)}">${owEsc(r)}</button>`).join('')}</div>
    <div class="ow-role">
      ${track ? `<p class="ow-body">${owEsc(track.desc)}</p>` : ''}
      <p class="ow-req-h">What it takes: ${owEsc(info.from)} → ${owEsc(pick)}</p>
      <ul class="ow-req">${info.requirements.map(r => `<li>${owEsc(r)}</li>`).join('')}</ul>
      <p class="ow-body ow-ask">Ready to grow? Tell your director, or bring it to your next sit-down.</p>
      ${mgr ? `<button type="button" class="tr-link" data-launch-go="tx">Expressions of interest are on TX</button>` : ''}
    </div>
  </div></section>`;
}

function owRender(){
  const root = document.getElementById('ourWhyRoot');
  if(!root) return;
  root.innerHTML = `<div class="tr-head"><h1 class="tr-h1">Our Why</h1></div>`
    + owVmvHtml() + `<div class="ow-two">${owPillarsHtml()}${owWaveHtml()}</div>` + owRoleHtml();
}

function owActivate(){ owRender(); }

document.addEventListener('click', e => {
  if(!e.target.closest('#ourwhyView')) return;
  const p = e.target.closest('[data-ow-pillar]'), all = e.target.closest('[data-ow-all]'), role = e.target.closest('[data-ow-role]');
  if(p){ owOpen = owOpen === p.dataset.owPillar ? null : p.dataset.owPillar; owRender(); }
  else if(all){ owAllPillars = !owAllPillars; owRender(); }
  else if(role){ owRole = role.dataset.owRole; owRender(); }
});
