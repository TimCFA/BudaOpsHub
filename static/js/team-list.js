// ===== THE TEAM LIST (Manage → Directors; Tim, Oct 23 2026) =====
// One list of everyone at Buda, each with their role, in place of the
// separate Directors and Leaders lists:
//  - The directors and the Managing Partner (`directors`, names as
//    HotSchedules has them, for their Administrative shifts). They sign in
//    with Google, the director PIN, or their own clock-in PIN: a name on this
//    list makes that PIN a director's sign-in (app.py _pin_role; Tim, Oct 25
//    2026).
//  - Everyone on the clock-in PIN list (the store's PIN report, read through
//    /api/team/headcount; the PINs never leave the server), with their role:
//    Admin Team, Team Lead, Trainer or Team Member. Changing it here changes
//    what they see when they sign in (/api/team/role).
//  - A Team Lead's focus (Stewardship, Talent, Drive-Thru…) is their PEC
//    role card, kept on the hub's leader list (`leaderRoster`), which is
//    what Set Ups, the Leaders page and the Directors brief count as
//    leaders. Setting someone Team Lead here adds them to it; another role
//    takes them off. Being on it is what makes a PIN sign in as a Team Lead
//    (app.py _team_role), so a PIN report that names no roles can't undo it
//    (Tim, Oct 27 2026). A Team Lead on the PIN list who isn't on it yet
//    gets a banner that adds them.

const TL_ROLES = {director: 'Director', mp: 'Managing Partner', admin: 'Admin Team', lead: 'Team Lead', trainer: 'Trainer', member: 'Team Member', outside: 'Not in restaurant'};
const TL_ORDER = ['director', 'mp', 'admin', 'lead', 'trainer', 'member', 'outside'];
const TL_TEAM_ROLES = ['admin', 'lead', 'trainer', 'member'];
let tlFilter = 'all';
let tlSearch = '';
let tlSaving = '';       // the name whose role is being saved
let tlError = '';
let tlRowsShown = [];    // the rows as last drawn (a row's key is its place in them)

function tlSame(a, b){
  if(typeof rnSame === 'function') return rnSame(a, b);
  const k = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  return k(a) === k(b);
}
function tlLeaders(){ return Array.isArray(leaderRoster) ? leaderRoster : []; }
function tlLeaderFor(name){ return tlLeaders().find(r => r && tlSame(r.name, name)) || null; }

// Everyone, in role order: [{kind: 'director' | 'pin' | 'leader', name, role, i}].
function tlPeople(){
  const team = typeof hcData !== 'undefined' && hcData && Array.isArray(hcData.team) ? hcData.team : null;
  const rows = dirList().map((d, i) => ({kind: 'director', i, name: d.name || '', role: /managing partner/i.test(d.title || '') ? 'mp' : 'director'}));
  (team || []).forEach(p => {
    if(rows.some(r => r.kind === 'director' && r.name && tlSame(r.name, p.name))) return;
    // The role they sign in as: on the leader list is a Team Lead (app.py
    // _team_role; Tim, Oct 27 2026), whatever the PIN report said.
    const role = TL_TEAM_ROLES.includes(p.role) ? p.role : 'member';
    // Not in restaurant (Tim, Dec 18 2026): their own group, last.
    if(p.outside){ rows.push({kind: 'pin', name: p.name, role: 'outside', signIn: role}); return; }
    rows.push({kind: 'pin', name: p.name, role: (role === 'member' || role === 'trainer') && tlLeaderFor(p.name) ? 'lead' : role});
  });
  // On the leader list but not on the PIN list (or a director): kept, marked.
  if(team) tlLeaders().forEach((r, i) => {
    if(r && r.name && !rows.some(x => x.name && tlSame(x.name, r.name)) && !(typeof teamHasLeft === 'function' && teamHasLeft(r.name))) rows.push({kind: 'leader', i, name: r.name, role: 'lead'});
  });
  const at = r => TL_ORDER.indexOf(r.role);
  rows.sort((a, b) => (a.kind === 'director' && !a.name ? 1 : 0) - (b.kind === 'director' && !b.name ? 1 : 0) || at(a) - at(b) || a.name.localeCompare(b.name));
  return {rows, loaded: !!team};
}

// Where the leader list and the roles disagree.
function tlMismatch(rows){
  const missing = rows.filter(r => r.kind === 'pin' && r.role === 'lead' && !tlLeaderFor(r.name));
  const extra = rows.filter(r => r.kind === 'pin' && r.role !== 'lead' && tlLeaderFor(r.name));
  return {missing, extra};
}

// ----- The look (Tim, Dec 8 2026: "Updating the UI on the team member level
// and sign in"; the native drop downs read "low tech and old" on View as) -----
// Everyone as a row: their initials, their name, a line under it (their
// focus, or what needs a look), and the role on the right. Under Everyone
// the rows sit under their role's name. A tap opens the row in place: the
// role as buttons, a Team Lead's focus, Open profile, and Left the team.
// A role change, and taking someone off, asks once in the row itself
// (`tlAsk`) before anything is saved: this list decides what each person
// can see and do, so nothing changes on a single slip of the finger.
let tlOpen = '';         // the key of the row that is open
let tlAsk = null;        // {key, kind: 'role' | 'remove', role}: waiting on a yes
const TL_GROUP_NAMES = {director: 'Directors', mp: 'Managing Partner', admin: 'Admin Team', lead: 'Team Leads', trainer: 'Trainers', member: 'Team Members', outside: 'Not in restaurant'};
const TL_ABOUT = {
  director: 'Everything in the hub, Manage included.',
  mp: 'Everything in the hub, Manage included.',
  admin: 'Forms, orders, profiles and the office side of the hub; not Set Ups.',
  lead: 'Runs the floor: Set Ups, huddles, PEAs, Lists and the leader pages.',
  trainer: 'A Team Member who trains: their trainees and their PEAs.',
  member: 'Their own day, their zone, their PEAs and the team’s pages.',
  outside: 'On payroll, never in the restaurant: off every team list and count. They keep their PIN.'};
const TL_QUIET_DAYS = 14;  // no shift on the schedule in this long: worth a look

function tlInitials(name){
  const w = String(name || '').replace(/\(.*?\)/g, ' ').trim().split(/\s+/).filter(Boolean);
  if(!w.length) return '+';
  return ((w[0][0] || '') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
}
// A row's key: a director or leader-list row by its place in that list, a
// PIN row by name, so an open row stays open when a role moves it.
function tlKeyOf(r){ return `${r.kind}:${r.kind === 'pin' ? r.name : r.i}`; }
function tlDayLabel(iso){
  const d = new Date(String(iso) + 'T12:00:00');
  return isNaN(d) ? '' : d.toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
}
// The last day each name is on the rosters (two weeks back, and what's
// published ahead), or null while the rosters hold nothing recent: no flag
// is better than a wrong one.
function tlLastShifts(){
  const t = typeof today === 'string' ? today : '';
  const since = t ? new Date(new Date(t + 'T12:00:00').getTime() - TL_QUIET_DAYS * 864e5).toISOString().slice(0, 10) : '';
  const seen = new Map();
  let any = false;
  const srcs = [typeof fohRoster !== 'undefined' ? fohRoster : null, typeof bohRoster !== 'undefined' ? bohRoster : null, typeof truckShifts !== 'undefined' ? truckShifts : null];
  srcs.forEach(src => Object.entries(src || {}).forEach(([iso, list]) => {
    if(!Array.isArray(list) || !list.length) return;
    if(since && iso >= since) any = true;
    list.forEach(p => {
      if(!p || !p.name) return;
      const k = String(p.name).trim().toLowerCase().replace(/\s+/g, ' ');
      if(!seen.has(k) || seen.get(k) < iso) seen.set(k, iso);
    });
  }));
  if(!any) return null;
  return {since, of(name){
    const k = String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if(seen.has(k)) return seen.get(k);
    let best = '';
    seen.forEach((iso, other) => { if(iso > best && tlSame(other, name)) best = iso; });
    return best;
  }};
}
// Gave notice: still on the PIN list through their last day (hcData.departed).
function tlLeaving(name){
  const list = typeof hcData !== 'undefined' && hcData && Array.isArray(hcData.departed) ? hcData.departed : [];
  const hit = list.find(d => d && d.lastDay && tlSame(d.name, name));
  return hit && (typeof today !== 'string' || hit.lastDay >= today) ? hit.lastDay : '';
}
// Someone on the floor with no shift in two weeks: maybe they left.
function tlQuiet(r, shifts){
  if(!shifts || r.kind !== 'pin' || !['member', 'trainer', 'lead'].includes(r.role) || tlLeaving(r.name)) return false;
  const last = shifts.of(r.name);
  return !last || last < shifts.since;
}

// A Team Lead's focus: what's picked, as chips (in the open row).
function tlFocusHtml(r, key){
  const entry = tlLeaderFor(r.name);
  const on = entry && Array.isArray(entry.roles) ? entry.roles : [];
  const roles = typeof LD_ROLES !== 'undefined' ? LD_ROLES : [];
  // A focus with an area opens it in full (sign-in.js ROLE_AREAS; Tim, Dec 11 2026).
  const areas = typeof ROLE_AREAS !== 'undefined' ? ROLE_AREAS : {};
  const opens = on.filter(role => areas[role]).map(role => typeof ROLE_AREA_LABELS !== 'undefined' && ROLE_AREA_LABELS[areas[role]] || areas[role]);
  const can = roles.filter(role => areas[role]);
  return `<div class="tl-part"><span class="tl-part-h">Focus</span><p class="tl-part-note">Their PEC role card: it shows on their leader card. Tap to turn one on or off.${can.length ? ` ${escapeHtml(can.join(', '))} also opens ${can.length === 1 ? 'its area' : 'their areas'} of the hub in full.` : ''}</p>
    <div class="tl-focus" aria-label="${escapeHtml(r.name)}’s focus">${roles.map(role => `<button type="button" class="ld-chip${on.includes(role) ? ' is-on' : ''}" data-tl-focus="${escapeHtml(role)}" data-tl-key="${key}" aria-pressed="${on.includes(role)}">${escapeHtml(role)}</button>`).join('')}</div>
    ${opens.length ? `<p class="tl-part-note tl-area">Opens ${escapeHtml(opens.join(' and '))} in full for them.</p>` : ''}</div>`;
}

// The kitchen pages (Food Safety, the Prep Board; Tim, Dec 17 2026): a Team
// Member's or Trainer's switch over what the rosters say (sign-in.js
// siKitchenPagesShown). Team Leads and up always have them, so no switch.
const TL_KITCHEN = [['', 'Automatic'], ['always', 'Always'], ['never', 'Never']];
function tlKitchenHtml(r, key){
  if(r.kind !== 'pin' || !['member', 'trainer'].includes(r.role) || typeof siKitchenPick !== 'function') return '';
  const pick = siKitchenPick(r.name);
  const side = siKitchenSide(r.name);
  const auto = side === 'foh' ? 'Automatic hides them: they work the front.'
    : side === 'boh' ? 'Automatic shows them: they work the kitchen.'
    : 'Automatic shows them until the schedule says which side they work.';
  return `<div class="tl-part"><span class="tl-part-h">Food Safety and Prep Board</span>
      <div class="tl-roles" role="group" aria-label="${escapeHtml(r.name)}’s kitchen pages">${TL_KITCHEN.map(([v, label]) =>
        `<button type="button" class="tl-role-btn${v === pick ? ' is-on' : ''}" data-tl-kitchen="${v}" data-tl-key="${key}" aria-pressed="${v === pick}">${label}</button>`).join('')}</div>
      <p class="tl-part-note">${escapeHtml(auto)}</p>
    </div>`;
}

function tlSubLine(r, shifts){
  if(r.kind === 'director' && !r.name) return '<span class="tl-sub is-warn">Type their name as HotSchedules has it</span>';
  if(r.kind === 'leader') return '<span class="tl-sub is-warn">On the leader list, not the PIN list</span>';
  const leaving = r.kind === 'pin' ? tlLeaving(r.name) : '';
  if(leaving) return `<span class="tl-sub is-warn">Leaving · last day ${escapeHtml(tlDayLabel(leaving))}</span>`;
  if(tlQuiet(r, shifts)){
    const last = shifts.of(r.name);
    return `<span class="tl-sub is-warn">${last ? `Last shift ${escapeHtml(tlDayLabel(last))}` : `No shifts in ${TL_QUIET_DAYS} days`} · still here?</span>`;
  }
  if(r.role === 'lead'){
    const entry = tlLeaderFor(r.name);
    const on = entry && Array.isArray(entry.roles) ? entry.roles : [];
    return `<span class="tl-sub">${on.length ? escapeHtml(on.join(' · ')) : 'No focus yet'}</span>`;
  }
  return '';
}

function tlChevron(open){
  return `<svg class="tl-go${open ? ' is-open' : ''}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>`;
}

function tlOpenHtml(r, key){
  const roles = r.kind === 'director' ? ['director', 'mp'] : r.kind === 'pin' ? TL_TEAM_ROLES : ['lead'];
  const first = String(r.name || 'them').split(/\s+/)[0];
  const ask = tlAsk && tlAsk.key === key ? tlAsk : null;
  key = escapeHtml(key);
  const saving = tlSaving && tlSaving === r.name;
  const name = r.kind === 'director'
    ? `<label class="tl-part"><span class="tl-part-h">Name</span><input type="text" class="tl-name-in" value="${escapeHtml(r.name)}" maxlength="80" placeholder="Name as in HotSchedules" data-tl-name="${key}" aria-label="Director’s name"></label>` : '';
  const roleAsk = ask && ask.kind === 'role' ? `<div class="tl-ask" role="alert">
      <p><b>Make ${escapeHtml(first)} ${/^[aeiou]/i.test(TL_ROLES[ask.role]) ? 'an' : 'a'} ${escapeHtml(TL_ROLES[ask.role])}?</b> ${escapeHtml(TL_ABOUT[ask.role])}${r.kind === 'pin' ? ' It changes what they see the next time they open the hub.' : ''}</p>
      <div class="tl-ask-go"><button type="button" class="btn btn-primary" data-tl-yes="${key}">Yes, make ${escapeHtml(first)} ${/^[aeiou]/i.test(TL_ROLES[ask.role]) ? 'an' : 'a'} ${escapeHtml(TL_ROLES[ask.role])}</button><button type="button" class="btn btn-ghost" data-tl-no>Cancel</button></div>
    </div>` : '';
  const role = r.kind === 'leader' || r.role === 'outside' ? '' : `<div class="tl-part"><span class="tl-part-h">Role</span>
      <div class="tl-roles" role="group" aria-label="${escapeHtml(r.name || 'New director')}’s role">${roles.map(x => {
        const on = x === r.role, pending = ask && ask.kind === 'role' && ask.role === x;
        return `<button type="button" class="tl-role-btn${on ? ' is-on' : ''}${pending ? ' is-pending' : ''}" data-tl-pick="${x}" data-tl-key="${key}" aria-pressed="${on}"${saving ? ' disabled' : ''}>${escapeHtml(TL_ROLES[x])}</button>`;
      }).join('')}</div>
      ${saving ? '<p class="tl-part-note">Saving…</p>' : `<p class="tl-part-note">${escapeHtml(TL_ABOUT[r.role] || '')}</p>`}
      ${roleAsk}
    </div>`;
  const removeWhat = r.kind === 'director' ? (r.name ? 'Take off the director team' : 'Remove this row') : r.kind === 'leader' ? 'Take off the leader list' : '';
  const removeAsk = ask && ask.kind === 'remove' ? `<div class="tl-ask is-bad" role="alert">
      <p><b>${r.kind === 'director' ? `Take ${escapeHtml(r.name)} off the director team?` : `Take ${escapeHtml(r.name)} off the leader list?`}</b> ${r.kind === 'director' ? 'Their own clock-in PIN, if they have one, signs in as a team role again; Google stays a director’s sign-in until the owner takes it off Accounts.' : 'They stop counting as a leader on Set Ups and the leader pages.'}</p>
      <div class="tl-ask-go"><button type="button" class="btn tl-btn-bad" data-tl-remove-yes="${key}">Yes, take them off</button><button type="button" class="btn btn-ghost" data-tl-no>Cancel</button></div>
    </div>` : '';
  const left = r.kind === 'pin' ? `<button type="button" class="tl-act" data-tl-left="${escapeHtml(r.name)}">${tlIcon('door')}<span><b>Left the team</b><small>Log their last day: they come off the PIN list and sign out the day after</small></span></button>` : '';
  const profile = r.name && typeof pfOpenProfile === 'function' ? `<button type="button" class="tl-act" data-tl-profile="${escapeHtml(r.name)}">${tlIcon('person')}<span><b>Open profile</b><small>PEAs, attendance, badges and their record</small></span></button>` : '';
  const remove = removeWhat && !(ask && ask.kind === 'remove') ? `<button type="button" class="tl-act is-bad" data-tl-remove="${key}">${tlIcon('minus')}<span><b>${removeWhat}</b></span></button>` : '';
  // In the restaurant or not (Tim, Dec 18 2026: "a label for people that are
  // not in restaurants"): the Admin Team keeps its own role.
  const out = r.role === 'outside';
  const where = r.kind === 'pin' && r.role !== 'admin' ? `<div class="tl-part"><span class="tl-part-h">Works in the restaurant</span>
      <div class="tl-roles" role="group" aria-label="${escapeHtml(r.name)} in the restaurant">
        <button type="button" class="tl-role-btn${out ? '' : ' is-on'}" data-tl-outside="off" data-tl-key="${key}" aria-pressed="${!out}"${saving ? ' disabled' : ''}>In the restaurant</button>
        <button type="button" class="tl-role-btn${out ? ' is-on' : ''}" data-tl-outside="on" data-tl-key="${key}" aria-pressed="${out}"${saving ? ' disabled' : ''}>Not in restaurant</button></div>
      <p class="tl-part-note">${out ? escapeHtml(TL_ABOUT.outside) : 'Someone on payroll who never works in the restaurant, like a marketing consultant: off the team lists, counts, Onboarding and New Hires.'}</p>
    </div>` : '';
  return `<div class="tl-open">
      ${name}${role}${where}
      ${r.role === 'lead' ? tlFocusHtml(r, key) : ''}
      ${tlKitchenHtml(r, key)}
      ${r.kind === 'leader' ? '<p class="tl-part-note tl-warn-note">They’re on the hub’s leader list but not the clock-in PIN list, so they can’t sign in. Check the spelling against the PIN report, or take them off.</p>' : ''}
      ${profile || left || remove || removeAsk ? `<div class="tl-acts">${profile}${left}${remove}</div>${removeAsk}` : ''}
      <button type="button" class="tl-done" data-tl-close>Done</button>
    </div>`;
}
function tlIcon(kind){
  const d = {door: '<path d="M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4"/><path d="M10 16l4-4-4-4"/><path d="M14 12H4"/>',
    person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>',
    minus: '<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>'}[kind] || '';
  return `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
}

function tlRowHtml(r, n, shifts){
  const raw = tlKeyOf(r), key = escapeHtml(raw);
  const open = tlOpen === raw;
  const warn = r.kind === 'leader' || (r.kind === 'pin' && (tlLeaving(r.name) || tlQuiet(r, shifts)));
  return `<li class="tl-row is-${r.role}${open ? ' is-open' : ''}${warn ? ' is-warn' : ''}" data-tl-row="${key}">
      <button type="button" class="tl-head" data-tl-toggle="${key}" aria-expanded="${open}">
        <i class="tl-av" aria-hidden="true">${escapeHtml(tlInitials(r.name))}</i>
        <span class="tl-who"><span class="tl-name">${escapeHtml(r.name || 'New director')}</span>${tlSubLine(r, shifts)}</span>
        <span class="tl-role-tag">${escapeHtml(TL_ROLES[r.role] || '')}</span>
        ${tlChevron(open)}
      </button>
      ${open ? tlOpenHtml(r, raw) : ''}
    </li>`;
}

function renderTeamList(){
  const root = document.getElementById('teamListRoot');
  if(!root) return;
  const {rows, loaded} = tlPeople();
  // Only when nothing came: a reply without the list would ask again on every draw.
  if(!loaded && !(typeof hcData !== 'undefined' && hcData) && typeof hcLoad === 'function') hcLoad();
  tlRowsShown = rows;
  const shifts = loaded ? tlLastShifts() : null;
  const real = r => r.kind !== 'director' || r.name;
  const count = role => rows.filter(r => r.role === role && real(r)).length;
  const quiet = rows.filter(r => tlQuiet(r, shifts) || (r.kind === 'pin' && tlLeaving(r.name)) || r.kind === 'leader');
  const filters = [['all', 'Everyone', rows.filter(real).length], ...TL_ORDER.map(x => [x, TL_ROLES[x], count(x)]).filter(f => f[2])];
  if(quiet.length) filters.push(['check', 'Worth a look', quiet.length]);
  if(tlFilter === 'check' && !quiet.length) tlFilter = 'all';
  const q = tlSearch.trim().toLowerCase();
  const shown = rows.map((r, n) => ({r, n})).filter(({r}) => (tlFilter === 'all' || (tlFilter === 'check' ? quiet.includes(r) : r.role === tlFilter)) && (!q || r.name.toLowerCase().includes(q) || (r.kind === 'director' && !r.name)));
  const mm = loaded ? tlMismatch(rows) : {missing: [], extra: []};
  const banner = mm.missing.length || mm.extra.length ? `<div class="tl-banner" role="status">
      <p>${[mm.missing.length && `${mm.missing.length} Team Lead${mm.missing.length === 1 ? ' isn’t' : 's aren’t'} counted as ${mm.missing.length === 1 ? 'a leader' : 'leaders'} yet (${mm.missing.slice(0, 3).map(r => escapeHtml(r.name)).join(', ')}${mm.missing.length > 3 ? '…' : ''})`,
        mm.extra.length && `${mm.extra.length} ${mm.extra.length === 1 ? 'person is' : 'people are'} counted as ${mm.extra.length === 1 ? 'a leader' : 'leaders'} but ${mm.extra.length === 1 ? 'isn’t a Team Lead' : 'aren’t Team Leads'} here (${mm.extra.slice(0, 3).map(r => escapeHtml(r.name)).join(', ')}${mm.extra.length > 3 ? '…' : ''})`].filter(Boolean).join('; ')}.</p>
      <button type="button" class="du-sync-btn" data-tl-match>Count exactly the Team Leads as leaders</button>
    </div>` : '';
  // Under Everyone, with nothing typed: the rows under their role's name.
  let list = '';
  if(tlFilter === 'all' && !q){
    TL_ORDER.forEach(role => {
      const mine = shown.filter(({r}) => r.role === role);
      if(!mine.length) return;
      list += `<li class="tl-group-h" aria-hidden="true">${escapeHtml(TL_GROUP_NAMES[role])} <b>${mine.filter(({r}) => real(r)).length || ''}</b></li>${mine.map(({r, n}) => tlRowHtml(r, n, shifts)).join('')}`;
    });
  } else list = shown.map(({r, n}) => tlRowHtml(r, n, shifts)).join('');
  root.innerHTML = `
    ${tlError ? `<p class="tl-error" role="alert">${escapeHtml(tlError)}</p>` : ''}
    ${loaded ? '' : '<p class="dir-empty">Loading the PIN list…</p>'}
    ${loaded && !rows.some(r => r.kind === 'pin') ? '<p class="dir-empty">No clock-in PIN list yet: drop the store’s PIN report in Manage → Uploads and everyone shows here.</p>' : ''}
    ${banner}
    <div class="tl-tools">
      <label class="tl-find">${tlIcon('search')}<input type="search" class="tl-search" placeholder="Find someone" value="${escapeHtml(tlSearch)}" data-tl-search aria-label="Find someone" autocomplete="off"></label>
      <div class="tl-filters" role="group" aria-label="Show">${filters.map(([k, label, n]) => `<button type="button" class="tl-filter${tlFilter === k ? ' is-on' : ''}${k === 'check' ? ' is-check' : ''}" data-tl-filter="${k}" aria-pressed="${tlFilter === k}">${escapeHtml(label)} <b>${n}</b></button>`).join('')}</div>
      ${tlFilter === 'check' ? `<p class="tl-hint tl-check-note">People to check: no shift on the schedule in ${TL_QUIET_DAYS} days, leaving soon, or on the leader list without a PIN. Someone who left: tap them, then Left the team.</p>` : ''}
    </div>
    <ul class="tl-list">${list || '<li class="dir-empty">Nobody matches.</li>'}</ul>
    ${typeof hcAllowed === 'function' && hcAllowed() ? '<button type="button" class="tl-add" data-tl-add-member><i class="tl-av" aria-hidden="true">+</i><span>Add a team member</span></button>' : ''}
    <p class="tl-hint">Someone just hired, a director too: Add a team member puts them on, no PIN report needed. The PIN report (Manage → Uploads) still brings in everyone at once; uploading it with Replace ticked also takes off anyone who isn’t on it. Someone who left: tap them, then Left the team. Directors sign in with Google, the director PIN, or their own clock-in PIN.</p>
    <p class="mv-saved" data-mv-saved>Saves as you go</p>`;
}
function tlRowFor(key){
  const at = String(key).indexOf(':'), kind = String(key).slice(0, at), n = String(key).slice(at + 1);
  if(kind === 'pin') return tlRowsShown.find(r => r.kind === 'pin' && r.name === n) || null;
  return tlRowsShown.find(r => r.kind === kind && r.i === +n) || null;
}
function tlAfterLeaders(){ saveState(); if(typeof dirRerender === 'function') dirRerender(); }

// A team role: on the PIN list (sign-in), and on or off the leader list.
async function tlSetTeamRole(r, role){
  tlSaving = r.name; tlError = '';
  renderTeamList();
  try{
    const res = await fetch(`${API_BASE}/api/team/role`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: r.name, role})});
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.error || 'Couldn’t save that role.');
    hcData = data;
    const entry = tlLeaderFor(r.name);
    if(role === 'lead' && !entry){ ldEnsureOwn(); leaderRoster.push({name: r.name, roles: []}); tlAfterLeaders(); }
    else if(role !== 'lead' && entry){ leaderRoster = tlLeaders().filter(x => x !== entry); tlAfterLeaders(); }
  }catch(err){
    tlError = err.message || 'Couldn’t reach the hub. Try again.';
  }
  tlSaving = '';
  renderTeamList();
  if(typeof mvSavedNote === 'function') mvSavedNote(document.getElementById('teamListRoot'));
}

document.addEventListener('change', e => {
  const t = e.target;
  if(!t || !t.closest || !t.closest('#teamListRoot')) return;
  if(t.dataset.tlName){
    const r = tlRowFor(t.dataset.tlName);
    if(!r || r.kind !== 'director') return;
    dirEnsureOwn();
    const d = directors[r.i];
    if(d){ d.name = t.value.trim(); saveState(); dirRerender(); renderTeamList(); }
  }
});
document.addEventListener('input', e => {
  const t = e.target;
  if(!t || !t.matches || !t.matches('#teamListRoot [data-tl-search]')) return;
  tlSearch = t.value;
  const pos = t.selectionStart;
  renderTeamList();
  const again = document.querySelector('#teamListRoot [data-tl-search]');
  if(again){ again.focus(); again.setSelectionRange(pos, pos); }
});
// Someone left: Profiles → Team's own departure log, their name filled in
// (the same as a profile's "Log a departure"), so a leaver goes the one way
// the hub knows: off the schedule after their last day, off the PIN list
// (signed out) the day after.
// Not in restaurant, or back (app.py /api/team/outside).
async function tlSetOutside(r, on){
  if(on && typeof hubConfirm === 'function' && !(await hubConfirm({title: `${r.name} isn’t in the restaurant?`,
    body: 'They come off the team lists and counts, Onboarding and New Hires. They keep their PIN, and you can switch it back here.', ok: 'Not in restaurant'}))) return;
  tlSaving = r.name; tlError = '';
  renderTeamList();
  try{
    const res = await fetch(`${API_BASE}/api/team/outside`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({name: r.name, on})});
    const data = await res.json().catch(() => ({}));
    if(!res.ok) throw new Error(data.error || 'Couldn’t save that.');
    hcData = data;
    tlOpen = '';
    if(typeof obLoad === 'function') obLoad(true).then(() => { if(typeof obChanged === 'function') obChanged(); });
    showToast(on ? `${r.name} is marked Not in restaurant` : `${r.name} is back on the team`);
  }catch(err){
    tlError = err.message || 'Couldn’t reach the hub. Try again.';
  }
  tlSaving = '';
  renderTeamList();
}

function tlLogDeparture(name){
  if(typeof hcForm === 'undefined'){ showToast('Open Profiles → Team to log a departure.'); return; }
  const team = typeof hcData !== 'undefined' && hcData ? (hcData.team || []).find(x => tlSame(x.name, name)) : null;
  hcForm = {type: '', rehire: 'unsure', name, role: team ? team.role : '', roleKnown: !!team};
  if(typeof hcProfile !== 'undefined') hcProfile = null;
  if(typeof pfView !== 'undefined'){ pfView = 'team'; pfOpen = ''; }
  if(typeof launchShowTab === 'function') launchShowTab('headcount');
  if(typeof pfAddress === 'function') pfAddress('', 'replace');
  if(typeof pfRender === 'function') pfRender();
  window.scrollTo(0, 0);
}
// Someone just hired: Profiles → Team's own Add a team member (headcount.js),
// the one form for it, the way Left the team opens its departure log.
function tlAddMember(){
  if(typeof hcAddOpen !== 'function'){ showToast('Open Profiles → Team to add someone.'); return; }
  hcAddOpen();
  if(typeof pfView !== 'undefined'){ pfView = 'team'; pfOpen = ''; }
  if(typeof launchShowTab === 'function') launchShowTab('headcount');
  if(typeof pfAddress === 'function') pfAddress('', 'replace');
  if(typeof pfRender === 'function') pfRender();
  window.scrollTo(0, 0);
}
function tlSetRole(r, role){
  if(r.kind === 'director'){
    dirEnsureOwn();
    const d = directors[r.i];
    if(d){ d.title = role === 'mp' ? 'Managing Partner' : 'Director'; saveState(); dirRerender(); renderTeamList(); }
    if(typeof mvSavedNote === 'function') mvSavedNote(document.getElementById('teamListRoot'));
    return;
  }
  if(r.kind === 'pin') tlSetTeamRole(r, role);
}
document.addEventListener('click', e => {
  const t = e.target && e.target.closest ? e.target : null;
  if(!t || !t.closest('#teamListRoot')) return;
  const f = t.closest('[data-tl-filter]');
  if(f){ tlFilter = f.dataset.tlFilter; tlOpen = ''; tlAsk = null; renderTeamList(); return; }
  const tog = t.closest('[data-tl-toggle]');
  if(tog){
    const key = tog.dataset.tlToggle;
    tlOpen = tlOpen === key ? '' : key; tlAsk = null; tlError = '';
    renderTeamList();
    const row = document.querySelector(`#teamListRoot [data-tl-row="${CSS.escape(key)}"]`);
    if(row && tlOpen && row.scrollIntoView) row.scrollIntoView({block: 'nearest'});
    return;
  }
  if(t.closest('[data-tl-close]')){ tlOpen = ''; tlAsk = null; renderTeamList(); return; }
  if(t.closest('[data-tl-no]')){ tlAsk = null; renderTeamList(); return; }
  const pick = t.closest('[data-tl-pick]');
  if(pick){
    const r = tlRowFor(pick.dataset.tlKey);
    if(!r || pick.dataset.tlPick === r.role){ tlAsk = null; renderTeamList(); return; }
    // A blank director row being filled in: nothing to undo yet, no question.
    if(r.kind === 'director' && !r.name){ tlSetRole(r, pick.dataset.tlPick); return; }
    tlAsk = {key: pick.dataset.tlKey, kind: 'role', role: pick.dataset.tlPick};
    renderTeamList();
    return;
  }
  const yes = t.closest('[data-tl-yes]');
  if(yes && tlAsk && tlAsk.kind === 'role' && tlAsk.key === yes.dataset.tlYes){
    const r = tlRowFor(tlAsk.key), role = tlAsk.role;
    tlAsk = null;
    if(r) tlSetRole(r, role);
    return;
  }
  const rm = t.closest('[data-tl-remove]');
  if(rm){
    const r = tlRowFor(rm.dataset.tlRemove);
    if(!r) return;
    if(r.kind === 'director' && !r.name){ dirEnsureOwn(); directors.splice(r.i, 1); tlOpen = ''; saveState(); dirRerender(); renderTeamList(); return; }
    tlAsk = {key: rm.dataset.tlRemove, kind: 'remove'};
    renderTeamList();
    return;
  }
  const rmYes = t.closest('[data-tl-remove-yes]');
  if(rmYes && tlAsk && tlAsk.kind === 'remove' && tlAsk.key === rmYes.dataset.tlRemoveYes){
    const r = tlRowFor(tlAsk.key);
    tlAsk = null; tlOpen = '';
    if(!r) return;
    if(r.kind === 'director'){ dirEnsureOwn(); directors.splice(r.i, 1); }
    else if(r.kind === 'leader'){ ldEnsureOwn(); leaderRoster = tlLeaders().filter((x, i) => i !== r.i); }
    saveState(); dirRerender(); renderTeamList();
    showToast(`${r.name || 'They'} ${r.kind === 'director' ? 'came off the director team' : 'came off the leader list'}`);
    return;
  }
  const away = t.closest('[data-tl-outside]');
  if(away){
    const r = tlRowFor(away.dataset.tlKey);
    const on = away.dataset.tlOutside === 'on';
    if(r && r.kind === 'pin' && on !== (r.role === 'outside')) tlSetOutside(r, on);
    return;
  }
  if(t.closest('[data-tl-add-member]')){ tlAddMember(); return; }
  const left = t.closest('[data-tl-left]');
  if(left){ tlLogDeparture(left.dataset.tlLeft); return; }
  const prof = t.closest('[data-tl-profile]');
  if(prof){ if(typeof pfOpenProfile === 'function') pfOpenProfile(prof.dataset.tlProfile, 'overview'); return; }
  const kit = t.closest('[data-tl-kitchen]');
  if(kit){
    const r = tlRowFor(kit.dataset.tlKey);
    if(!r || !r.name) return;
    const picks = {};
    Object.entries(kitchenPages && typeof kitchenPages === 'object' ? kitchenPages : {}).forEach(([n, v]) => { if(!tlSame(n, r.name)) picks[n] = v; });
    if(kit.dataset.tlKitchen) picks[r.name] = kit.dataset.tlKitchen;
    kitchenPages = picks;
    saveState(); renderTeamList();
    if(typeof mvSavedNote === 'function') mvSavedNote(document.getElementById('teamListRoot'));
    return;
  }
  const focus = t.closest('[data-tl-focus]');
  if(focus){
    const r = tlRowFor(focus.dataset.tlKey);
    if(!r) return;
    ldEnsureOwn();
    let entry = tlLeaderFor(r.name);
    if(!entry){ entry = {name: r.name, roles: []}; leaderRoster.push(entry); }
    const role = focus.dataset.tlFocus;
    entry.roles = Array.isArray(entry.roles) ? entry.roles : [];
    entry.roles = entry.roles.includes(role) ? entry.roles.filter(x => x !== role) : [...entry.roles, role];
    tlAfterLeaders(); renderTeamList();
    if(typeof mvSavedNote === 'function') mvSavedNote(document.getElementById('teamListRoot'));
    return;
  }
  if(t.closest('[data-tl-match]')){
    const {missing, extra} = tlMismatch(tlPeople().rows);
    ldEnsureOwn();
    missing.forEach(r => leaderRoster.push({name: r.name, roles: []}));
    leaderRoster = leaderRoster.filter(x => !extra.some(r => x && tlSame(x.name, r.name)));
    tlAfterLeaders(); renderTeamList();
    showToast(`Leaders now match the Team Leads${missing.length ? ` · ${missing.length} added` : ''}${extra.length ? ` · ${extra.length} taken off` : ''}`);
  }
});
