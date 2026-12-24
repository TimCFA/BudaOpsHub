// ===== PROFILES → TEAM: TURNOVER OVER TIME (Tim, Dec 9 2026) =====
// "Do I have a way to analyze not just the most recent turnover and
// retention stats but all the data I've fed?" He picked the hub's own record,
// by month, from the mock-up ("build it please"). Nothing new is kept or
// uploaded: it reads what Our Team's record already holds (app.py
// TURNOVER_PATH, handed over by /api/team/headcount to directors and the
// Admin Team only, headcount.js hcData): the headcount each day the PIN list
// changed, every departure with its reason and rehire, and everyone who
// joined the list. Under the team's summary on Profiles → Team:
//  - the last 12 months: turnover against the average team, quit and let
//    go, and how many hires were still here at day 90;
//  - by month: left and joined as bars, then a row a month (a tap lists who
//    left and who joined), 12 months or all that's kept;
//  - still here at 90 days, by the month they joined;
//  - why they left over the year, and how many could be rehired.
// The record starts with the first PIN report, so a month before it has no
// team size and no %; a person who joined before it isn't a hire here.
// Prefix `tt`. English only (directors and the Admin Team).

const TT_RETAIN_DAYS = 90;
const TT_MONTHS_SHOWN = 6;            // rows before "Show older"
const TT_HIRE_MONTHS = 6;             // hire months on "Still here at 90 days"
let ttRange = '12';                   // '12' | 'all'
let ttOpenMonth = '';
let ttAllRows = false;

const TT_MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ttKey = n => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
const ttWhen = d => (d && (d.lastDay || d.noticed)) || '';
function ttAddDays(iso, n){
  const [y, m, d] = iso.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
}
function ttDays(a, b){
  const t = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}
function ttNextMonth(ym){
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}
function ttMonthEnd(ym){ return ttAddDays(ttNextMonth(ym) + '-01', -1); }
function ttMonthName(ym, withYear){
  const [y, m] = ym.split('-').map(Number);
  return TT_MON[m - 1] + (withYear ? ` ${y}` : '');
}
const ttPct = (n, d) => d > 0 ? Math.round(n / d * 1000) / 10 : null;

// The team's size on a day: the last count on or before it (null before
// the record starts).
function ttSizeOn(counts, iso){
  let size = null;
  for(const c of counts){ if(c.date <= iso) size = c.total || 0; else break; }
  return size;
}

// Everything the cards draw, from the server's answer and today's date.
function ttTrend(data, todayIso){
  data = data || {};
  const counts = (data.counts || []).filter(c => c && c.date).slice().sort((a, b) => a.date.localeCompare(b.date));
  const since = counts.length ? counts[0].date : '';
  // Who left: every departure but a false alarm and one still to come.
  const deps = (data.departures || []).filter(d => d && d.status !== 'dismissed' && ttWhen(d)
    && !(d.status === 'logged' && d.lastDay && d.lastDay >= todayIso));
  const hires = (data.hires || []).filter(h => h && h.date && h.date <= todayIso);
  const thisMonth = todayIso.slice(0, 7);
  const firsts = [since, ...deps.map(ttWhen), ...hires.map(h => h.date)].filter(Boolean).sort();
  const months = [];
  if(firsts.length){
    for(let ym = firsts[0].slice(0, 7); ym <= thisMonth; ym = ttNextMonth(ym)) months.push(ym);
  }
  const rows = months.map(ym => {
    const start = ym + '-01', end = ym === thisMonth ? todayIso : ttMonthEnd(ym);
    const left = deps.filter(d => ttWhen(d).slice(0, 7) === ym).sort((a, b) => ttWhen(a).localeCompare(ttWhen(b)));
    const joined = hires.filter(h => h.date.slice(0, 7) === ym).sort((a, b) => a.date.localeCompare(b.date));
    // The team that month: the average of its first and last day, the
    // first being the record's first count in the month it started.
    let a = ttSizeOn(counts, ttAddDays(start, -1));
    if(a === null){ const c = counts.find(x => x.date.slice(0, 7) === ym); a = c ? c.total || 0 : null; }
    const b = ttSizeOn(counts, end);
    const size = a === null || b === null ? null : Math.round((a + b) / 2);
    const types = {};
    left.forEach(d => { types[d.type || 'unexplained'] = (types[d.type || 'unexplained'] || 0) + 1; });
    return {ym, left, joined, types, size, team: b, pct: size ? ttPct(left.length, size) : null,
      partial: ym === thisMonth, since, before: !since || end < since, startsHere: !!since && since.slice(0, 7) === ym && since > start};
  });

  // The last 12 months (or since the record began): who left over the
  // average team, counted only from the first count, like the 90-day pace.
  const from = ttAddDays(todayIso, -365);
  const winFrom = since && since > from ? since : from;
  const inWin = d => ttWhen(d) >= winFrom && ttWhen(d) <= todayIso;
  const left12 = since ? deps.filter(inWin) : [];
  const sizes = rows.filter(r => r.size !== null && ttMonthEnd(r.ym) >= winFrom).map(r => r.size);
  const avg = sizes.length ? Math.round(sizes.reduce((s, x) => s + x, 0) / sizes.length) : null;
  const days = since ? ttDays(winFrom, todayIso) : 0;
  const full = !!since && since <= from;
  const pct = avg ? ttPct(left12.length, avg) : null;
  const pace = !full && avg && days >= 30 ? Math.round(left12.length / avg * 365 / days * 100) : null;
  // The 12 months before, once the record holds them.
  let prior = null;
  if(since && since <= ttAddDays(todayIso, -730)){
    const pFrom = ttAddDays(todayIso, -730);
    const pLeft = deps.filter(d => ttWhen(d) >= pFrom && ttWhen(d) < from).length;
    const pSizes = rows.filter(r => r.size !== null && ttMonthEnd(r.ym) >= pFrom && r.ym + '-01' < from).map(r => r.size);
    const pAvg = pSizes.length ? pSizes.reduce((s, x) => s + x, 0) / pSizes.length : 0;
    prior = pAvg ? ttPct(pLeft, pAvg) : null;
  }

  // Still here at 90 days: a hire who has no departure on or after the day
  // they joined, within their first 90 days.
  const goneOn = {};
  deps.forEach(d => { (goneOn[ttKey(d.name)] = goneOn[ttKey(d.name)] || []).push(ttWhen(d)); });
  const leftBy90 = h => (goneOn[ttKey(h.name)] || []).some(w => w >= h.date && w < ttAddDays(h.date, TT_RETAIN_DAYS));
  const hireMonths = [];
  months.forEach(ym => {
    const hs = hires.filter(h => h.date.slice(0, 7) === ym);
    if(!hs.length) return;
    const due = hs.reduce((m, h) => { const d = ttAddDays(h.date, TT_RETAIN_DAYS); return d > m ? d : m; }, '');
    const done = due <= todayIso;
    const gone = hs.filter(leftBy90).length;
    hireMonths.push({ym, hired: hs.length, stayed: hs.length - gone, gone, done, due, pct: done ? ttPct(hs.length - gone, hs.length) : null});
  });
  const past90 = hires.filter(h => h.date >= from && ttAddDays(h.date, TT_RETAIN_DAYS) <= todayIso);
  const kept90 = past90.length ? ttPct(past90.filter(h => !leftBy90(h)).length, past90.length) : null;

  const year = left12;
  const why = {};
  year.forEach(d => { why[d.type || 'unexplained'] = (why[d.type || 'unexplained'] || 0) + 1; });
  return {since, rows, hireMonths, why, thisMonth,
    year: {left: year.length, avg, pct, pace, full, days, prior, winFrom,
      quit: year.filter(d => d.type === 'quit').length, letGo: year.filter(d => d.type === 'let-go').length,
      rehire: year.filter(d => d.rehire === 'yes').length, logged: year.filter(d => d.status === 'logged').length,
      hires90: past90.length, kept90}};
}

// ----- Drawing -----
const ttTypeLabel = id => id === 'unexplained' ? 'Not explained yet'
  : (typeof hcTypeLabel === 'function' && hcTypeLabel(id)) || 'Other';
const ttShortDate = iso => { const [, m, d] = iso.split('-').map(Number); return `${TT_MON[m - 1]} ${d}`; };

function ttBannerHtml(t){
  const y = t.year;
  const label = y.full ? 'Turnover · last 12 months' : t.since ? `Turnover · since ${ttShortDate(t.since)}` : 'Turnover';
  const hero = y.pct === null ? '—' : `${Math.round(y.pct)}%`;
  const foot = y.avg === null ? 'Counts start with the next PIN report.'
    : `${y.left} left against an average team of ${y.avg}.`
      + (y.prior !== null ? ` ${y.pct <= y.prior ? 'Down' : 'Up'} from ${Math.round(y.prior)}% the 12 months before.` : '')
      + (y.pace !== null ? ` About ${y.pace}% a year at this pace.` : '');
  const cur = t.rows.find(r => r.ym === t.thisMonth);
  const stat = (l, v, n) => `<div class="tt-stat"><span class="tt-k">${l}</span><b>${v}</b><small>${n}</small></div>`;
  const other = y.left - y.quit - y.letGo;
  return `
    <div class="tt-banner">
      <div class="tt-lead"><span class="tt-k">${escapeHtml(label)}</span><b class="tt-hero">${hero}</b><p>${escapeHtml(foot)}</p></div>
      <div class="tt-stats">
        ${stat('This month', `${cur ? cur.left.length : 0} left`, `${cur ? cur.joined.length : 0} joined · ${TT_MON[Number(t.thisMonth.slice(5)) - 1]} 1–${Number(today.slice(8))}`)}
        ${stat('Quit · let go', `${y.quit} · ${y.letGo}`, other > 0 ? `${other} other` : 'no others')}
        ${stat(`Here at ${TT_RETAIN_DAYS} days`, y.kept90 === null ? '—' : `${Math.round(y.kept90)}%`,
          y.kept90 === null ? 'once a hire is past day 90' : `of ${y.hires90} hire${y.hires90 === 1 ? '' : 's'} past day ${TT_RETAIN_DAYS}`)}
      </div>
    </div>`;
}

function ttChartHtml(rows){
  const max = Math.max(1, ...rows.map(r => Math.max(r.left.length, r.joined.length)));
  const h = n => `${(n / max * 100).toFixed(1)}%`;
  const many = rows.length > 13;
  return `
    <div class="tt-chart${many ? ' is-many' : ''}" style="--tt-n:${rows.length}" role="img" aria-label="Left and joined by month">
      ${rows.map(r => `<button type="button" class="tt-col${r.partial ? ' is-now' : ''}${r.ym === ttOpenMonth ? ' is-open' : ''}" data-tt-month="${r.ym}" aria-label="${ttMonthName(r.ym, true)}: ${r.left.length} left, ${r.joined.length} joined">
        <i class="tt-l" style="height:${h(r.left.length)}"></i><i class="tt-j" style="height:${h(r.joined.length)}"></i></button>`).join('')}
    </div>
    <div class="tt-months${many ? ' is-many' : ''}" style="--tt-n:${rows.length}">${rows.map((r, i) => `<span>${many && i % 3 && i !== rows.length - 1 ? '' : ttMonthName(r.ym)}</span>`).join('')}</div>
    <div class="tt-key"><span><i class="tt-l"></i>Left</span><span><i class="tt-j"></i>Joined</span><span><i class="tt-l is-now"></i>This month so far</span></div>`;
}

// One plain sentence on what stands out.
function ttSaysMonths(rows){
  const done = rows.filter(r => !r.partial && !r.before);
  if(!done.length) return 'The first full month shows here once it ends.';
  const most = done.slice().sort((a, b) => b.left.length - a.left.length || b.ym.localeCompare(a.ym))[0];
  if(!most.left.length) return 'Nobody has left in a full month on record.';
  const quit = most.types.quit || 0;
  return `${ttMonthName(most.ym, true)} lost the most people: ${most.left.length}${quit ? `, ${quit} of them quit` : ''}.`
    + (done.length > 1 ? ` ${done.filter(r => r.joined.length >= r.left.length).length} of ${done.length} months gained as many as they lost.` : '');
}

function ttRowHtml(r){
  const kinds = Object.entries(r.types).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${n} ${ttTypeLabel(k).toLowerCase()}`).join(', ');
  const parts = [`<b>${r.left.length} left</b>${kinds ? ` · ${escapeHtml(kinds)}` : ''}`, `${r.joined.length} joined`];
  if(r.team !== null) parts.push(`team ${r.team}`);
  const right = r.partial ? '<span class="tt-pct is-quiet">—<small>so far</small></span>'
    : r.pct === null ? '<span class="tt-pct is-quiet">—<small>before counts</small></span>'
    : `<span class="tt-pct">${r.pct}%</span>`;
  const open = r.ym === ttOpenMonth;
  const who = (list, word) => list.length ? `<div class="tt-who"><span class="tt-k">${word}</span>${list.map(x => `<div class="tt-person"><span>${escapeHtml(x.name || '')}</span><small>${escapeHtml(word === 'Left'
      ? [ttTypeLabel(x.type || 'unexplained'), ttShortDate(ttWhen(x))].join(' · ')
      : ttShortDate(x.date))}</small></div>`).join('')}</div>` : '';
  return `
    <li class="tt-row${open ? ' is-open' : ''}">
      <button type="button" class="tt-row-go" data-tt-month="${r.ym}" aria-expanded="${open}">
        <span class="tt-m">${ttMonthName(r.ym)}<small>${r.ym.slice(0, 4)}</small></span>
        <span class="tt-d">${parts.join(' · ')}${r.startsHere ? `<small>Counts start ${escapeHtml(ttShortDate(r.since))}</small>` : ''}</span>
        ${right}
      </button>
      ${open ? `<div class="tt-open">${who(r.left, 'Left')}${who(r.joined, 'Joined')}${!r.left.length && !r.joined.length ? '<p class="tt-note">Nobody left or joined.</p>' : ''}</div>` : ''}
    </li>`;
}

function ttRetainHtml(t){
  const list = t.hireMonths.slice(-TT_HIRE_MONTHS).reverse();
  if(!list.length) return `
    <section class="hc-card tt-card">
      <h3 class="hc-h">Still here at ${TT_RETAIN_DAYS} days <span>by hire month</span></h3>
      <p class="tt-note">A hire shows here once a PIN report adds someone new.</p>
    </section>`;
  const done = list.filter(m => m.done);
  let says = 'Each hire month counts once everyone in it is past day 90.';
  if(done.length){
    const best = done.slice().sort((a, b) => b.pct - a.pct || b.hired - a.hired)[0];
    const worst = done.slice().sort((a, b) => a.pct - b.pct || b.hired - a.hired)[0];
    says = done.length > 1 && best.ym !== worst.ym && best.pct !== worst.pct
      ? `${ttMonthName(best.ym)}'s hires stayed best (${Math.round(best.pct)}%); ${ttMonthName(worst.ym)}'s least (${Math.round(worst.pct)}%).`
      : `${Math.round(best.pct)}% of ${ttMonthName(best.ym)}'s hires were still here at day 90.`;
  }
  return `
    <section class="hc-card tt-card">
      <h3 class="hc-h">Still here at ${TT_RETAIN_DAYS} days <span>by hire month</span></h3>
      <p class="tt-say">${escapeHtml(says)}</p>
      <ul class="tt-rows">${list.map(m => `
        <li class="tt-ret">
          <span class="tt-m">${ttMonthName(m.ym)}<small>${m.ym.slice(0, 4)}</small></span>
          <span class="tt-d">${m.hired} hired · ${m.stayed} still here${m.done ? '' : ` · day ${TT_RETAIN_DAYS} by ${escapeHtml(ttShortDate(m.due))}`}
            <span class="hub-meter is-sm tt-track${m.done ? ' is-good' : ' is-pending'}${m.stayed / m.hired < .3 ? ' is-low' : ''}" style="--p:${(m.stayed / m.hired * 100).toFixed(1)}"><i style="width:${(m.stayed / m.hired * 100).toFixed(1)}%"></i><b>${m.stayed} of ${m.hired}</b></span></span>
          ${m.done ? `<span class="tt-pill ${m.pct >= 75 ? 'is-good' : 'is-warn'}">${Math.round(m.pct)}%</span>` : '<span class="tt-pct is-quiet"><small>not yet</small></span>'}
        </li>`).join('')}</ul>
    </section>`;
}

function ttWhyHtml(t){
  const y = t.year;
  if(y.left < 1) return '';
  const rows = Object.entries(t.why).sort((a, b) => b[1] - a[1]);
  const bar = (label, n, cls) => `<div class="hc-why"><span class="hc-why-l">${escapeHtml(label)}</span><span class="hc-why-bar"><i class="${cls || ''}" style="width:${(n / y.left * 100).toFixed(1)}%"></i></span><b>${n}</b></div>`;
  return `
    <section class="hc-card tt-card">
      <h3 class="hc-h">Why they left <span>${y.full ? 'last 12 months · ' : t.since ? `since ${escapeHtml(ttShortDate(t.since))} · ` : ''}${y.left}</span></h3>
      ${rows.map(([k, n]) => bar(ttTypeLabel(k), n)).join('')}
      ${y.logged ? bar('Eligible for rehire', y.rehire, 'tt-good') : ''}
    </section>`;
}

function ttHtml(){
  if(typeof hcData === 'undefined' || !hcData) return '';
  const t = ttTrend(hcData, today);
  if(!t.since && !t.rows.length) return '';
  const rows = ttRange === 'all' ? t.rows : t.rows.slice(-13);
  const listed = rows.slice().reverse();
  const shown = ttAllRows ? listed : listed.slice(0, TT_MONTHS_SHOWN);
  const span = rows.length ? `${ttMonthName(rows[0].ym, true)} – ${ttMonthName(rows[rows.length - 1].ym, true)}` : '';
  const chip = (v, label) => `<button type="button" class="tt-chip${ttRange === v ? ' is-on' : ''}" aria-pressed="${ttRange === v}" data-tt-range="${v}">${label}</button>`;
  return `
    <div class="tt-eyebrow">Turnover over time</div>
    ${ttBannerHtml(t)}
    <section class="hc-card tt-card">
      <h3 class="hc-h">By month <span>${escapeHtml(span)}</span></h3>
      <p class="tt-say">${escapeHtml(ttSaysMonths(rows))}</p>
      ${t.rows.length > 13 ? `<div class="tt-chips">${chip('12', '12 months')}${chip('all', 'All kept')}</div>` : ''}
      ${ttChartHtml(rows)}
    </section>
    <div class="tt-two">
      <section class="hc-card tt-card">
        <h3 class="hc-h">Each month <span>tap one for who</span></h3>
        <ul class="tt-rows">${shown.map(ttRowHtml).join('')}</ul>
        ${listed.length > shown.length ? `<button type="button" class="ld-link tt-more" data-tt-more>Show ${listed.length - shown.length} older</button>` : ''}
        <p class="tt-note">Turnover % is who left that month over the team's size that month. The record starts ${escapeHtml(ttShortDate(t.since || today))} ${escapeHtml((t.since || today).slice(0, 4))}, with the first PIN report.</p>
      </section>
      ${ttRetainHtml(t)}
    </div>
    ${ttWhyHtml(t)}`;
}

(function(){
  const root = document.getElementById('headcountRoot');
  if(!root) return;
  root.addEventListener('click', e => {
    const t = e.target.closest('[data-tt-month],[data-tt-range],[data-tt-more]');
    if(!t) return;
    if(t.dataset.ttRange){ ttRange = t.dataset.ttRange; }
    else if(t.hasAttribute('data-tt-more')){ ttAllRows = true; }
    else if(t.dataset.ttMonth){
      ttOpenMonth = ttOpenMonth === t.dataset.ttMonth ? '' : t.dataset.ttMonth;
      // A tap on a bar opens its row, older ones too.
      if(t.classList.contains('tt-col')) ttAllRows = true;
    }
    if(typeof renderHeadcountView === 'function') renderHeadcountView();
  });
})();
