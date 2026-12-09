// ===== TENURE (Tim, Dec 9 2026) =====
// "I also need a way to analyze our tenure of our team, who is within their
// first 90 days, 180 days, 2 years, etc"
//
// A view of Profiles (/talent/profiles#tenure, People | Tenure | Team at the
// top; a "Tenure" row on Talent opens it). It reads the same list as
// Profiles (/api/profiles: the clock-in PIN list and the Directors, each
// with the hire date Profiles holds), so who sees whom is Profiles' rule:
//   Team Leads                  their Team Members and Trainers
//   Directors, the Admin Team,  everyone
//   the manager PIN
// Nothing is saved or typed here. Someone with no hire date is listed apart,
// with where to fill it in.
//
// The bands are TN_BANDS: change a line to change a band. `under` is how
// long someone has been with us when they move on to the next band: "90d"
// days, "6m" months, "2y" years. The last band has no `under`.
const TN_BANDS = [
  {key: 'd90',  label: 'First 90 days',      under: '90d'},
  {key: 'd180', label: '90 to 180 days',     under: '180d'},
  {key: 'y1',   label: '180 days to 1 year', under: '1y'},
  {key: 'y2',   label: '1 to 2 years',       under: '2y'},
  {key: 'y5',   label: '2 to 5 years',       under: '5y'},
  {key: 'y5p',  label: '5 years and up'}
];
const TN_SOON_DAYS = 30;     // "Coming up": who reaches the next band within this many days

let tnSide = 'all';          // all | foh | boh
let tnRole = 'all';          // all | member | trainer | leader
let tnOpenBands = new Set(['d90']);

const tnH = s => typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const tnToday = () => typeof today !== 'undefined' && today ? today : new Date().toISOString().slice(0, 10);

// ----- dates (YYYY-MM-DD, no time zones) -----
function tnAdd(iso, step){
  const m = /^(\d+)([dmy])$/.exec(String(step || ''));
  if(!m || !/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
  const n = Number(m[1]);
  const [y, mo, d] = iso.split('-').map(Number);
  let dt;
  if(m[2] === 'd') dt = new Date(Date.UTC(y, mo - 1, d + n));
  else {
    const months = m[2] === 'y' ? n * 12 : n;
    dt = new Date(Date.UTC(y, mo - 1 + months, 1));
    const last = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    dt.setUTCDate(Math.min(d, last));   // Feb 29 + 1y = Feb 28
  }
  return dt.toISOString().slice(0, 10);
}
const tnDays = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

// Which band a hire date is in today ('' with no date or one still to come).
function tnBandOf(hireDate, now){
  now = now || tnToday();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(hireDate || '') || hireDate > now) return '';
  const b = TN_BANDS.find(x => x.under && now < tnAdd(hireDate, x.under));
  return (b || TN_BANDS[TN_BANDS.length - 1]).key;
}
// The next line someone crosses: {band, date, days} or null.
function tnNextOf(hireDate, now){
  now = now || tnToday();
  const key = tnBandOf(hireDate, now);
  const b = TN_BANDS.find(x => x.key === key);
  if(!b || !b.under) return null;
  const date = tnAdd(hireDate, b.under);
  const next = TN_BANDS[TN_BANDS.indexOf(b) + 1];
  return {band: next.key, label: next.label, under: b.under, date, days: tnDays(now, date)};
}
// "90d" → "90 days", "1y" → "1 year", "6m" → "6 months": a line crossed.
function tnReach(under){
  const m = /^(\d+)([dmy])$/.exec(String(under || ''));
  if(!m) return '';
  const n = Number(m[1]), w = {d: 'day', m: 'month', y: 'year'}[m[2]];
  return `${n} ${w}${n === 1 ? '' : 's'}`;
}
// "Day 34", "8 mo", "2 yrs 3 mo": how long, the way Profiles says it.
function tnLength(hireDate, now){
  now = now || tnToday();
  if(!hireDate || hireDate > now) return '';
  const day = tnDays(hireDate, now) + 1;
  if(day <= 90) return `Day ${day}`;
  const [y, m, d] = hireDate.split('-').map(Number), [ty, tm, td] = now.split('-').map(Number);
  const months = (ty - y) * 12 + (tm - m) - (td < d ? 1 : 0);
  if(months < 12) return `${months} mo`;
  const yrs = Math.floor(months / 12), mo = months % 12;
  return `${yrs} yr${yrs === 1 ? '' : 's'}${mo ? ` ${mo} mo` : ''}`;
}
function tnMedianDays(dates, now){
  const ds = dates.map(h => tnDays(h, now)).sort((a, b) => a - b);
  if(!ds.length) return null;
  const mid = Math.floor(ds.length / 2);
  return ds.length % 2 ? ds[mid] : Math.round((ds[mid - 1] + ds[mid]) / 2);
}
function tnSpan(days){
  if(days === null) return '–';
  if(days < 90) return `${days + 1} days`;
  const months = Math.floor(days / 30.44);
  if(months < 12) return `${months} months`;
  const yrs = Math.floor(months / 12), mo = months % 12;
  return `${yrs} yr${yrs === 1 ? '' : 's'}${mo ? ` ${mo} mo` : ''}`;
}

// ----- who -----
// people: [{name, role, level, director, hireDate, side}] (Profiles' list).
function tnRoleOf(p){
  const leader = typeof pfIsLeader === 'function' ? pfIsLeader(p) : ['lead', 'admin', 'director'].includes(p.role) || p.director;
  if(leader) return 'leader';
  return p.role === 'trainer' ? 'trainer' : 'member';
}
function tnPick(people, side, role){
  return people.filter(p => (side === 'all' || p.side === side) && (role === 'all' || tnRoleOf(p) === role));
}
// Everything the view shows, worked out once.
function tnSummary(people, now){
  now = now || tnToday();
  const dated = people.filter(p => tnBandOf(p.hireDate, now));
  const bands = TN_BANDS.map(b => ({...b, people: []}));
  dated.forEach(p => bands.find(b => b.key === tnBandOf(p.hireDate, now)).people.push(p));
  bands.forEach(b => b.people.sort((a, c) => c.hireDate.localeCompare(a.hireDate) || a.name.localeCompare(c.name)));   // newest first
  const soon = dated.map(p => ({p, next: tnNextOf(p.hireDate, now)}))
    .filter(x => x.next && x.next.days >= 0 && x.next.days <= TN_SOON_DAYS)
    .sort((a, b) => a.next.days - b.next.days || a.p.name.localeCompare(b.p.name));
  const missing = people.filter(p => !tnBandOf(p.hireDate, now)).sort((a, b) => a.name.localeCompare(b.name));
  return {total: people.length, dated: dated.length, bands, soon, missing,
    median: tnMedianDays(dated.map(p => p.hireDate), now),
    early: bands[0].people.length,
    longest: dated.length ? dated.reduce((a, b) => (a.hireDate <= b.hireDate ? a : b)) : null};
}

// ----- drawing -----
const TN_SIDES = [['all', 'Everyone'], ['foh', 'Front'], ['boh', 'Kitchen']];
const TN_ROLES = [['all', 'All roles'], ['member', 'Team Members'], ['trainer', 'Trainers'], ['leader', 'Leaders', 'full']];
const tnDate = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'});
const tnInitials = n => typeof rnInitials === 'function' ? rnInitials(n) : String(n || '').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
function tnRoleLabel(p){
  return p.levelLabel || (typeof HC_ROLE_LABELS !== 'undefined' && HC_ROLE_LABELS[p.role]) || {member: 'Team Member', trainer: 'Trainer', leader: 'Leader'}[tnRoleOf(p)];
}
const TN_SIDE_NAME = {foh: 'Front', boh: 'Kitchen'};
function tnRowHtml(p, right, now){
  const meta = [tnRoleLabel(p), TN_SIDE_NAME[p.side] || ''].filter(Boolean).join(' · ');
  const since = p.hireDate ? `Hired ${tnDate(p.hireDate)}` : '';
  return `<button type="button" class="pf-row tn-row" data-pf-open="${tnH(p.name)}">
      <span class="pf-ini">${tnH(tnInitials(p.name))}</span>
      <span class="pf-grow"><span class="pf-name">${tnH(p.name)}</span><span class="pf-meta">${tnH(meta)}</span></span>
      ${right ? `<span class="tn-len">${tnH(right)}${since ? `<small>${tnH(since)}</small>` : ''}</span>` : ''}
    </button>`;
}
function tnHtml(people, opts){
  opts = opts || {};
  const now = opts.now || tnToday();
  const full = !!opts.full;
  if(!full && tnRole === 'leader') tnRole = 'all';
  const shown = tnPick(people, tnSide, tnRole);
  const s = tnSummary(shown, now);
  const chips = (list, on, attr) => list.filter(c => !c[2] || full)
    .map(([k, label]) => `<button type="button" class="pf-chip${on === k ? ' is-on' : ''}" aria-pressed="${on === k}" ${attr}="${k}">${tnH(label)}${k === 'all' && attr === 'data-tn-side' ? ` · ${people.length}` : ''}</button>`).join('');
  const most = Math.max(1, ...s.bands.map(b => b.people.length));
  const pct = n => s.dated ? Math.round(n / s.dated * 100) : 0;
  const longTimers = s.bands.slice(-2).reduce((n, b) => n + b.people.length, 0);
  const banner = s.dated ? `<div class="pf-banner tn-banner">
      <span class="pf-lab">Typical time with us</span>
      <span class="pf-big">${tnH(tnSpan(s.median))}</span>
      <span class="pf-det">${s.early} in their first 90 days (${pct(s.early)}%) · ${longTimers} here 2 years or more${s.longest ? ` · longest: ${tnH(s.longest.name.split(' ')[0])}, ${tnH(tnLength(s.longest.hireDate, now))}` : ''}</span>
    </div>` : '';
  const bands = s.bands.map(b => {
    const open = tnOpenBands.has(b.key) && b.people.length;
    return `<div class="tn-band${open ? ' is-open' : ''}">
        <button type="button" class="tn-bandhd" data-tn-band="${b.key}" aria-expanded="${!!open}" ${b.people.length ? '' : 'disabled'}>
          <span class="tn-bl">${tnH(b.label)}</span>
          <span class="tn-track"><span class="tn-fill is-${b.key}" style="width:${Math.round(b.people.length / most * 100)}%"></span></span>
          <span class="tn-n">${b.people.length}<small>${pct(b.people.length)}%</small></span>
        </button>
        ${open ? `<div class="pf-list">${b.people.map(p => tnRowHtml(p, tnLength(p.hireDate, now), now)).join('')}</div>` : ''}
      </div>`;
  }).join('');
  const soon = s.soon.length ? `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">Coming up</span><small>next ${TN_SOON_DAYS} days</small></div>
      <div class="pf-list">${s.soon.map(x => tnRowHtml(x.p, `${tnReach(x.next.under)} ${x.next.days === 0 ? 'today' : `on ${tnDate(x.next.date).replace(/, \d{4}$/, '')}`}`, now)).join('')}</div>
    </section>` : '';
  const missing = s.missing.length ? `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">No hire date yet</span><small>${s.missing.length} not counted above</small></div>
      <p class="pf-intro tn-intro">${full
        ? 'Fill them in on Team → Import birthdays and hire dates (a spreadsheet), or one at a time on a person’s Record tab.'
        : 'A director or the Admin Team can add their hire date in Profiles.'}</p>
      ${full ? `<div class="tn-act"><button type="button" class="pf-btn is-ink" data-pf-view="team">Import hire dates</button></div>` : ''}
      <div class="pf-list">${s.missing.map(p => tnRowHtml(p, '', now)).join('')}</div>
    </section>` : '';
  return `
    <div class="pf-chips" role="group" aria-label="Side">${chips(TN_SIDES, tnSide, 'data-tn-side')}</div>
    <div class="pf-chips" role="group" aria-label="Role">${chips(TN_ROLES, tnRole, 'data-tn-role')}</div>
    ${s.total ? banner : '<p class="pf-note">Nobody here.</p>'}
    ${s.dated ? `<section class="pf-card">
      <div class="pf-hd"><span class="pf-eyebrow">By time with us</span><small>${s.dated} with a hire date · tap a line for names</small></div>
      <div class="tn-bands">${bands}</div>
    </section>` : ''}
    ${soon}${missing}`;
}

// ----- the page: Profiles draws it (profiles.js pfRender), taps come here -----
function tnOpen(){
  if(typeof pfShowTenure === 'function') pfShowTenure();
}
document.addEventListener('click', e => {
  const t = e.target.closest('#headcountRoot [data-tn-side], #headcountRoot [data-tn-role], #headcountRoot [data-tn-band]');
  if(!t) return;
  if(t.dataset.tnSide) tnSide = t.dataset.tnSide;
  else if(t.dataset.tnRole) tnRole = t.dataset.tnRole;
  else if(t.dataset.tnBand){ const k = t.dataset.tnBand; if(tnOpenBands.has(k)) tnOpenBands.delete(k); else tnOpenBands.add(k); }
  if(typeof pfRender === 'function') pfRender();
});

if(typeof module !== 'undefined' && module.exports){
  module.exports = {TN_BANDS, tnAdd, tnReach, tnBandOf, tnNextOf, tnLength, tnSummary, tnPick, tnRoleOf, tnHtml,
    set: o => { if(o.side) tnSide = o.side; if(o.role) tnRole = o.role; if(o.open) tnOpenBands = new Set(o.open); }};
}
