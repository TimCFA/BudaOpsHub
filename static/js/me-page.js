// ===== THE NAME MENU (Tim, Oct 30 2026; short since Dec 3 2026) =====
// Tapping your name at the top opens this: who you're signed in as, your
// level, and three ways on: My profile, Edit Home, Sign out (Tim, Dec 3 2026:
// "Not you? Switch" only opened a sheet that offered Sign out again).
// Tim, Dec 3 2026: "i dont want people to see that everytime they click on
// their name. It should be very minimal information listed when you click
// on your name." Everything that was on the long Me page (your week, PEA,
// next level, badges, permit, PTO, uniforms, career goals) is on your own
// profile now (profiles.js, /talent/profiles), one tap away.
//
// The badge tiles and a leader's roles are drawn here and used by the
// profile (mpBadgeTile, mpLeaderHtml). A kitchen team member's menu carries
// Spanish (their roster side); the front's stays English. Nothing here is
// contact or emergency information.

let mpShown = false;
const MP_BADGES_SEEN = 'hubBadgesSeen';   // when this device last showed its owner their badges (Home's "New badge" line; profiles.js sets it)

const MP_ICON_X = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const MP_ICON_GO = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';

function mpMyName(){ return typeof siIdentity !== 'undefined' && siIdentity && siIdentity.name ? siIdentity.name : ''; }
const mpH = s => typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s);
const mpEs = en => typeof esLine === 'function' ? esLine(en) : '';

// ----- open / close -----
function mpOpenMine(){
  if(!mpMyName()){ if(typeof siOpen === 'function') siOpen(); return; }
  mpShown = true;
  if(typeof apMineLoad === 'function') apMineLoad();   // the level, if this device hasn't it yet (team-extras.js)
  if(typeof mptLoad === 'function') mptLoad();         // your points and conversations you owe (my-points.js)
  mpDraw();
}
function mpClose(){
  mpShown = false;
  const layer = document.getElementById('mpLayer');
  if(layer) layer.hidden = true;
  document.body.classList.remove('mp-on');
}
function mpSide(name){
  const on = typeof rnOnRoster === 'function' ? rnOnRoster(name, today) : [];
  const floor = on.find(o => o.side === 'foh' || o.side === 'boh');
  if(floor) return floor.side;
  return typeof rnDeviceSide === 'function' ? rnDeviceSide() : 'foh';
}

// ----- badges (badges.py; Tim, Nov 23 2026) -----
// The server works them out from what the hub already records; this draws
// them. Earned ones wear their level's medal ring, the rest are faint with
// how close the next level is. Season badges count this quarter; earlier
// quarters' sit in a row of their own.
const mpBadgeSvg = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const MP_BADGE_ICONS = {
  zone: mpBadgeSvg('<rect x="4" y="3.5" width="16" height="17" rx="2.5"/><path d="M8 9l2 2 4-4M8 15.5h8"/>'),
  star: mpBadgeSvg('<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z"/>'),
  check: mpBadgeSvg('<circle cx="12" cy="12" r="8.5"/><path d="M8 12.5l3 3 5-6"/>'),
  up: mpBadgeSvg('<path d="M4 17l5.5-5.5 3.5 3.5L20 8"/><path d="M14.5 8H20v5.5"/>'),
  ticket: mpBadgeSvg('<path d="M4 8.5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1.6a1.9 1.9 0 0 0 0 3.8v1.6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1.6a1.9 1.9 0 0 0 0-3.8z"/><path d="M10 12l1.5 1.5L14.5 10"/>'),
  heart: mpBadgeSvg('<path d="M12 19.5s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7a4.2 4.2 0 0 1 7.5 2.5c0 5.4-7.5 10-7.5 10z"/>'),
  clipboard: mpBadgeSvg('<rect x="5" y="4.5" width="14" height="16" rx="2"/><path d="M9 4.5V3.5h6v1M8.5 10h7M8.5 13.5h7M8.5 17h4"/>'),
  people: mpBadgeSvg('<circle cx="9" cy="8.5" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9.5" r="2.4"/><path d="M15.5 14.2A4.5 4.5 0 0 1 20.5 19"/>'),
  flag: mpBadgeSvg('<path d="M5.5 21V4M5.5 4.5h11l-2 4 2 4h-11"/>'),
  clock: mpBadgeSvg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  chat: mpBadgeSvg('<path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H10l-4 3.5v-3.5h0a2 2 0 0 1-1.5-2z"/>'),
};
function mpIsLeader(d){
  return ['lead', 'director', 'manager', 'admin'].includes(d.role) || ['lead', 'cert_lead', 'director', 'cert_director', 'executive', 'cert_executive', 'operator'].includes(d.level);
}
function mpBadgeTile(b){
  const earned = b.level > 0;
  const tier = !earned ? 'none' : b.levels.length === 1 ? 'gold' : ['bronze', 'silver', 'gold'][Math.min(b.level, 3) - 1];
  const total = b.next || b.levels[b.levels.length - 1];
  const unit = !b.unit ? '' : b.next === 1 ? ` ${b.unit.replace(/s$/, '')}` : ` ${b.unit}`;   // "0 of 1 position"
  const progress = b.next === null || b.next === undefined
    ? (b.levels.length > 1 ? 'Top level' : 'Earned')
    : b.id === 'tenure' ? `${b.count} of ${b.next} days` : `${b.count} of ${b.next}${unit}`;
  const pct = b.next ? Math.max(0, Math.min(1, b.count / total)) : 1;
  return `<li class="mp-badge is-${tier}" title="${mpH(b.what)}">
      <span class="mp-badge-ic">${MP_BADGE_ICONS[b.icon] || MP_BADGE_ICONS.star}</span>
      <b>${mpH(b.name)}${mpEs(b.name)}</b>
      <small class="mp-badge-lv">${earned ? mpH(b.levelName) : b.kind === 'season' ? 'This quarter' : 'Not yet'}</small>
      <small class="mp-badge-what">${mpH(b.what)}</small>
      ${b.next ? `<span class="hub-ring is-sm mp-badge-ring" style="--p:${Math.round(pct * 100)}" aria-hidden="true"><b>${Math.round(pct * 100)}%</b></span>` : ''}
      <small class="mp-badge-to">${mpH(progress)}</small>
    </li>`;
}
// ----- leaders: roles and the quarter's focus (leaders.js) -----
function mpLeaderHtml(d){
  const leadUp = mpIsLeader(d);
  if(!leadUp || typeof leaderRoster === 'undefined' || !Array.isArray(leaderRoster)) return '';
  const k = typeof dirKey === 'function' ? dirKey(d.name) : d.name.toLowerCase();
  const me = leaderRoster.find(r => r && r.name && dirKey(r.name) === k);
  const cardOf = key => typeof LD_ROLE_CARDS !== 'undefined' ? (Object.entries(LD_ROLE_CARDS).find(([, keys]) => keys.includes(key)) || [key])[0] : key;
  const roles = me && Array.isArray(me.roles) ? [...new Set(me.roles.map(cardOf))] : [];
  const focus = typeof ldFocusFor === 'function' ? ldFocusFor(d.name) : [];
  if(!roles.length && !focus.length) return '';
  return `<section class="mp-sec">
      <h3>Leading</h3>
      ${roles.length ? `<div class="mp-chips">${roles.map(r => `<span class="mp-chip">${mpH(r)}</span>`).join('')}</div>` : ''}
      ${focus.length ? `<h4>This quarter’s focus</h4><ul class="mp-focus">${focus.map(f => `<li>${mpH(typeof f === 'string' ? f : (f && f.text) || '')}</li>`).join('')}</ul>` : ''}
    </section>`;
}

// ----- the menu -----
function mpDraw(){
  let layer = document.getElementById('mpLayer');
  if(!layer){
    layer = document.createElement('div');
    layer.id = 'mpLayer';
    layer.className = 'mp-layer';
    document.body.appendChild(layer);
    layer.addEventListener('click', mpClick);
  }
  if(!mpShown){ layer.hidden = true; return; }
  layer.hidden = false;
  document.body.classList.add('mp-on');
  const name = mpMyName();
  const boh = name && mpSide(name) === 'boh';
  const role = typeof siIdentity !== 'undefined' && siIdentity ? siIdentity.role : '';
  const roleLabel = typeof acRoleLabel === 'function' ? acRoleLabel(role) : '';
  const level = typeof apMine !== 'undefined' && apMine && apMine.name && apMine.levelLabel ? apMine.levelLabel : '';
  const sub = [level, roleLabel].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ');
  const editHome = typeof heOpen === 'function' && typeof heMe === 'function' && heMe();
  const row = (attr, label, n) => `<button type="button" class="mp-go" ${attr}><span>${mpH(label)}${mpEs(label)}</span>${n !== undefined ? `<span class="mp-go-n">${mpH(n)}</span>` : ''}${MP_ICON_GO}</button>`;
  layer.innerHTML = `<div class="mp-scrim" data-mp-close></div>
    <div class="mp-sheet mp-menu${boh ? ' is-boh' : ''}" role="dialog" aria-modal="true" aria-labelledby="mpTitle">
      <div class="mp-head">
        <div><span class="mp-kicker">Signed in as${mpEs('Signed in as')}</span><h2 id="mpTitle">${mpH(name || 'Me')}${typeof crtStars === 'function' && typeof apMine !== 'undefined' && apMine && apMine.name ? crtStars(apMine.level) : ''}</h2>${sub ? `<p class="mp-sub">${mpH(sub)}</p>` : ''}</div>
        <button type="button" class="mp-close" data-mp-close aria-label="Close">${MP_ICON_X}</button>
      </div>
      <div class="mp-goes">
        ${row('data-mp-profile', 'My profile')}
        ${editHome ? row('data-mp-home', 'Edit Home') : ''}
        ${typeof mptMenuRows === 'function' ? mptMenuRows(row) : ''}
      </div>
      <div class="mp-foot"><button type="button" class="btn btn-ghost" data-mp-signout>Sign out${mpEs('Sign out')}</button></div>
    </div>`;
}

// ----- taps -----
function mpClick(e){
  const t = e.target;
  if(t.closest('[data-mp-close]')){ mpClose(); return; }
  if(t.closest('[data-mp-profile]')){ mpClose(); if(typeof pfOpenMine === 'function') pfOpenMine(); return; }
  if(t.closest('[data-mp-signout]')){ mpClose(); if(typeof acSignOut === 'function') acSignOut(); return; }
  if(t.closest('[data-mp-home]')){ mpClose(); heOpen(); return; }
  const pts = t.closest('[data-mpt-open]');
  if(pts){ mpClose(); if(typeof mptOpen === 'function') mptOpen(pts.dataset.mptOpen); return; }
}
document.addEventListener('keydown', e => { if(e.key === 'Escape' && mpShown) mpClose(); });
