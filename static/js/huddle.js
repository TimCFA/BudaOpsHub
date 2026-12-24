// ===== HUDDLE (Tim, Nov 18 2026; made simpler Dec 2026) =====
// The huddle for each daypart, and the store's focus for the month and the
// week, on the Lists tab. Team Leads and up.
//
// Dec 2026 (Tim: "we need to re-work this functionality and making it
// simpler and more of a value add"; he picked the mock-up's direction): a
// huddle is something the leader says out loud to the team, so the page
// writes it for them from what the hub already holds, and asks for little.
//   The day: the dayparts as a strip, the one that's up open below it.
//   "Say to the team": the focus, the note the last leader left, who is new
//     on this daypart, who to celebrate, how this daypart went last time
//     (huddle_api.py, `brief`). Nothing typed.
//   Before the shift, two taps: the ONE priority (a number to hit if there
//     is one) and who you'll coach, picked from who's on this daypart.
//   After the shift, three: did the priority land, who won the shift, one
//     line for the next leader (it is on their huddle).
//   Directors: the week on one screen (huddles closed, priorities hit, the
//     grid, who won a shift).
// The old Pre-Shift Card's huddles (a purpose, three goals) still show as
// they were written, and close goal by goal.
//
// The rules live on the server (huddle_api.py): when each opens, who may
// write, what a huddle holds. This page draws what the server sends and
// posts what was filled in; the quick picks come from the server too.
// Front of house and the kitchen each have their own huddles (FOH / Kitchen
// at the top, remembered on the device). FOH stays English only; on the
// kitchen's side every phrase carries its Spanish from the glossary
// (spanish.js, the Huddle section; CLAUDE.md, Spanish) through L / es / P
// below, and tests/test_huddle.py fails if one is missing. The directors'
// week is English, like their other pages. Line icons, never emoji.
// People's text only reaches the page through h().
(function(){
  'use strict';
  const API = '/api/huddle';
  const POLL_MS = 30000;
  const RESULTS = ['hit', 'partly', 'missed'];
  const FEW = 6;                                   // names offered before "more"
  const LS = {
    get: (k, d) => { try { const v = localStorage.getItem('huddle.' + k); return v === null ? d : v; } catch (e) { return d; } },
    set: (k, v) => { try { localStorage.setItem('huddle.' + k, v); } catch (e) {} },
  };
  const ICONS = {
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    pencil: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.8-4.5 4.3 1.1 6.1L12 16.9l-5.4 2.9 1.1-6.1-4.5-4.3 6.1-.8z"/>',
    hand: '<path d="M4 12h13"/><path d="m12 6 6 6-6 6"/>',
    person: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20a7 7 0 0 1 14 0"/>',
    cake: '<path d="M4 21h16"/><path d="M5 21v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7"/><path d="M5 16c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 5 0"/><path d="M12 12V8"/><path d="M12 5.5c.8-.8.8-1.7 0-2.5-.8.8-.8 1.7 0 2.5z"/>',
    chart: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
    target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".5"/>',
  };

  const S = {root: null, side: LS.get('side', 'foh') === 'boh' ? 'boh' : 'foh', status: 'loading', error: '', data: null, date: null, mode: 'day', week: null, offset: 0, form: null, pick: null, busy: false, poll: null, seq: 0};

  /* ---------- helpers ---------- */
  const h = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const icon = k => `<svg class="hd-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;
  const now = () => Date.now() + S.offset;
  // Spanish beside the English, on the kitchen's side only.
  const boh = () => S.side === 'boh';
  const esOf = (en, ...a) => boh() && typeof esText === 'function' ? esText(en, ...a) : '';
  const es = (en, ...a) => { const t = esOf(en, ...a); return t ? ` <span class="es" lang="es">${h(t)}</span>` : ''; };
  const L = en => h(en) + es(en);                                                   // a phrase, then its Spanish
  const P = en => { const t = esOf(en); return h(t ? `${en} / ${t}` : en); };       // a placeholder
  const both = en => { const t = esOf(en); return t ? `${en} · ${t}` : en; };       // a toast, an error
  const dpEs = n => boh() && typeof esDaypart === 'function' && esDaypart(n) ? ` <span class="es" lang="es">${h(esDaypart(n))}</span>` : '';
  const resultLabel = r => r === 'hit' ? L('Hit') : r === 'partly' ? L('Partly') : L('Missed');
  const shortName = n => String(n).replace(/\s*\(.*$/, '');
  const timeText = n => { const m = String(n).match(/\(([^)]+)\)/); return m ? m[1].replace('-', '–') : ''; };
  const first = n => String(n || '').trim().split(/\s+/)[0];
  const money = v => '$' + (Math.round(v * 100) % 100 ? v.toFixed(2) : Math.round(v).toLocaleString('en-US'));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  // Times read in the store's time zone, whatever the device is set to.
  function fmtTime(ms){
    const o = {hour: 'numeric', minute: '2-digit'};
    try { return new Date(ms).toLocaleTimeString('en-US', {...o, timeZone: (S.data && S.data.tz) || undefined}); } catch (e) { return new Date(ms).toLocaleTimeString('en-US', o); }
  }
  const atNoon = iso => new Date(iso + 'T12:00:00');
  const addDays = (iso, n) => { const d = atNoon(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const dayLabel = (iso, opts) => atNoon(iso).toLocaleDateString('en-US', opts || {weekday: 'short', month: 'short', day: 'numeric'});
  function toast(msg){ if(typeof showToast === 'function') showToast(msg); }
  function shown(){ const v = document.getElementById('huddleView'); return !!(v && v.classList.contains('active')); }
  // A huddle written on the old Pre-Shift Card: a purpose, or goals other than the ONE priority.
  const oldCard = pre => !!pre && (!!pre.purpose || (pre.goals || []).some(g => g.kind !== 'priority'));

  /* ---------- server ---------- */
  async function api(path, opts = {}){
    const r = await fetch(API + path, {method: opts.method || 'GET', credentials: 'same-origin', cache: 'no-store',
      headers: opts.body ? {'Content-Type': 'application/json'} : {}, body: opts.body ? JSON.stringify(opts.body) : undefined});
    let d = {};
    try { d = await r.json(); } catch (e) {}
    if(!r.ok){ const err = new Error(both(d.error || 'The Huddle couldn’t reach the server. Try again in a moment.')); err.status = r.status; throw err; }
    return d;
  }
  function take(d){
    S.data = d;
    S.offset = d.serverTime - Date.now();
    S.status = 'ready';
    S.error = '';
    if(!S.pick || !d.dayparts.some(x => x.name === S.pick)) S.pick = upNext(d);
  }
  async function load(){
    const seq = ++S.seq;
    try {
      const q = '?side=' + S.side + (S.date ? '&date=' + encodeURIComponent(S.date) : '');
      const [d, w] = await Promise.all([api('/state' + q), S.mode === 'week' ? api('/week' + q) : null]);
      if(seq !== S.seq) return;                 // a newer ask is on its way
      take(d);
      S.week = w;
      if(!d.me.canFocus) S.mode = 'day';
    } catch (e) {
      if(seq !== S.seq) return;
      S.status = e.status === 403 ? 'locked' : (S.data ? 'ready' : 'error');
      S.error = e.message;
    }
    if(!S.form) render();                       // never redraw under someone typing
  }
  async function send(type, data, done){
    if(S.busy) return;
    S.busy = true;
    paintBusy();
    try {
      take(await api('/events', {method: 'POST', body: {type, data: {...data, side: S.side}}}));
      S.form = null;
      toast(both(done));
    } catch (e) {
      S.busy = false;
      paintBusy();
      const box = S.root.querySelector('.hd-error');
      if(box){ box.textContent = e.message; box.hidden = false; box.scrollIntoView({block: 'nearest'}); } else toast(e.message);
      return;
    }
    S.busy = false;
    render();
  }
  function paintBusy(){
    S.root.querySelectorAll('[data-hd-save]').forEach(b => { b.disabled = S.busy; });
  }

  /* ---------- where a daypart stands ---------- */
  function phase(dp){
    const d = S.data, n = now();
    if(d.date !== d.today) return d.date < d.today ? 'past' : 'ahead';
    if(dp.post) return 'closed';
    if(dp.pre) return n >= dp.end ? 'due' : n >= dp.start ? 'running' : 'set';
    return n >= dp.preOpens ? (n >= dp.start ? 'late' : 'open') : 'ahead';
  }
  // The daypart the page opens on: one left to close today, else the one on now, else the next; another day, the first.
  function upNext(d){
    const n = Date.now() + (d.serverTime - Date.now());
    if(d.date !== d.today || !d.dayparts.length) return d.dayparts.length ? d.dayparts[0].name : null;
    const due = d.dayparts.find(x => x.pre && !x.post && n >= x.end);
    const on = d.dayparts.find(x => n >= x.start && n < x.end);
    const next = d.dayparts.find(x => n < x.start);
    return (due || on || next || d.dayparts[d.dayparts.length - 1]).name;
  }
  function stripHtml(){
    const d = S.data;
    return `<div class="hd-strip" role="group" aria-label="Dayparts">${d.dayparts.map(dp => {
      const ph = phase(dp), n = now();
      const isNow = d.date === d.today && n >= dp.start && n < dp.end;
      const [cls, say] = ph === 'closed' || (ph === 'past' && dp.post) ? ['is-done', `${icon('check')}Closed${es('Huddle closed')}`]
        : ph === 'due' ? ['is-due', L('Close it')]
        : ph === 'past' ? ['is-none', dp.pre ? L('Not closed') : L('No huddle')]
        : ph === 'running' || ph === 'set' ? ['is-set', L('Set')]
        : ph === 'late' ? ['is-due', L('Not set')]
        : ph === 'open' ? ['', L('Open')]
        : ['', d.date === d.today ? h(fmtTime(dp.preOpens)) : '&nbsp;'];
      return `<button type="button" class="hd-strip-b ${cls} ${isNow ? 'is-now' : ''}" data-hd-pick-dp="${h(dp.name)}" aria-pressed="${dp.name === S.pick}"><span>${h(shortName(dp.name))}</span><b>${say}</b></button>`;
    }).join('')}</div>`;
  }

  /* ---------- the focus ---------- */
  function periodLabel(scope){
    const d = S.data;
    if(scope === 'month') return atNoon(d.month + '-01').toLocaleDateString('en-US', {month: 'long'});
    return `${dayLabel(d.week, {month: 'short', day: 'numeric'})} – ${dayLabel(addDays(d.week, 5), {month: 'short', day: 'numeric'})}`;
  }
  function focusOpen(scope){
    const d = S.data;                           // this week or month, or one ahead
    return scope === 'month' ? d.month >= d.today.slice(0, 7) : addDays(d.week, 6) >= d.today;
  }
  function pillarTitles(){
    try { return (typeof lxPillars !== 'undefined' && Array.isArray(lxPillars) ? lxPillars : []).map(p => p && p.title).filter(Boolean); } catch (e) { return []; }
  }
  function focusFormHtml(scope){
    const f = S.data.focus[scope] || {};
    const tags = pillarTitles();
    if(f.tag && !tags.includes(f.tag)) tags.push(f.tag);
    return `
      <form class="hd-focus-form" data-hd-form="focus" data-hd-scope="${scope}">
        <label class="hd-field"><span>The ONE focus for ${scope === 'week' ? 'the week' : 'the month'}</span><input type="text" data-hd-f="text" maxlength="120" value="${h(f.text)}" placeholder="${scope === 'week' ? 'Sub 3-minute drive-thru' : 'Every guest feels known'}"></label>
        <label class="hd-field"><span>Why it matters, in one line</span><input type="text" data-hd-f="why" maxlength="160" value="${h(f.why)}"></label>
        ${tags.length ? `<div class="hd-field"><span>Scoreboard pillar (optional)</span><input type="hidden" data-hd-f="tag" value="${h(f.tag)}"><div class="hd-picks">${tags.map(t => `<button type="button" class="hd-pick ${t === f.tag ? 'is-on' : ''}" data-hd-pick="tag" data-hd-val="${h(t)}">${h(t)}</button>`).join('')}</div></div>` : ''}
        <p class="hd-error" hidden></p>
        <div class="hd-actions"><button type="submit" class="hd-btn is-light" data-hd-save>Save the focus</button><button type="button" class="hd-link is-light" data-hd-cancel>Cancel</button></div>
        <p class="hd-form-note">Leave the focus empty and save to clear it.</p>
      </form>`;
  }
  // The focus as a banner a leader reads out: the month's, then the week's, each only once it's set.
  function focusHtml(){
    const d = S.data;
    const cols = ['month', 'week'].map(scope => {
      const f = d.focus[scope];
      const editing = S.form && S.form.kind === 'focus' && S.form.scope === scope;
      const canSet = d.me.canFocus && focusOpen(scope);
      if(!f && !editing && !canSet) return '';
      return `
        <div class="hd-focus-col">
          <div class="hd-focus-k"><span>${scope === 'week' ? L('This week’s focus') : L('This month’s focus')}</span>${canSet && !editing ? `<button type="button" class="hd-focus-set" data-hd-focus-edit="${scope}">${icon('pencil')}${f ? 'Change' : 'Set'}</button>` : ''}</div>
          ${editing ? focusFormHtml(scope) : f
            ? `<b class="hd-focus-text">${h(f.text)}</b>${f.why ? `<p class="hd-focus-why">${h(f.why)}</p>` : ''}`
            : `<p class="hd-focus-none">No focus for ${h(periodLabel(scope))} yet. Set one so every huddle aims at it.</p>`}
        </div>`;
    }).join('');
    return cols ? `<div class="hd-focus">${cols}</div>` : '';
  }

  /* ---------- what to say to the team ---------- */
  function lastText(dp, last){
    const bits = [];
    const p = last.productivity;
    if(p) bits.push(p.goal !== null && p.goal !== undefined
      ? `<b class="${p.actual >= p.goal ? 'is-ok' : 'is-bad'}">${money(p.actual)}/hr</b>, goal ${money(p.goal)}${es('P an hour, goal G', money(p.actual), money(p.goal))}`
      : `<b>${money(p.actual)}/hr</b>${es('P an hour', money(p.actual))}`);
    const t = last.timers;
    if(t) bits.push(t.missed ? `<b class="is-bad">${plural(t.missed, 'timer', 'timers')} missed</b>` : `timers <b class="is-ok">all on time</b>`);
    const z = last.zones;
    if(z) bits.push(`Zone Reset <b class="${z.done === z.total ? 'is-ok' : 'is-bad'}">${z.done} of ${z.total}</b> zones`);
    return bits.join(' · ');
  }
  function briefHtml(dp){
    const b = dp.brief || {}, rows = [];
    const row = (ic, main, sub) => `<li class="hd-say-row"><span class="hd-say-ic">${icon(ic)}</span><div>${main}${sub ? `<small>${sub}</small>` : ''}</div></li>`;
    if(b.note){
      const when = b.note.date === S.data.date ? `${h(shortName(b.note.daypart))}` : `${h(dayLabel(b.note.date, {weekday: 'long'}))} ${h(shortName(b.note.daypart))}`;
      rows.push(row('hand', `“${h(b.note.text)}”`, `From ${h(b.note.by)}, closing ${when}${es('From N', b.note.by)}`));
    }
    const hires = b.newHires || [];
    const crew = (dp.people || []).length;
    if(hires.length) rows.push(row('person', `Welcome ${hires.map(x => `<b>${h(first(x.name))}</b> (Day ${x.day})`).join(', ')}${es('Welcome the new hires')}`,
      crew ? `${plural(crew, 'person', 'people')} on this daypart${es('N people on this daypart', crew)}` : ''));
    else if(crew) rows.push(row('person', `${plural(crew, 'person', 'people')} on this daypart${es('N people on this daypart', crew)}`, ''));
    const cel = b.celebrate || [];
    if(cel.length) rows.push(row('cake', cel.map(c => c.kind === 'birthday' ? `Happy birthday, <b>${h(first(c.name))}</b>` : `<b>${h(first(c.name))}</b>’s work anniversary`).join(' · ') + es('Celebrate them today'), L('Celebrate')));
    if(b.last && !boh()) rows.push(row('chart', `Last ${h(shortName(dp.name))}: ${lastText(dp, b.last)}`, `${h(dayLabel(b.last.date, {weekday: 'long'}))}, from what the hub recorded`));
    else if(b.last && b.last.productivity) rows.push(row('chart', `${L('Last time')}: ${lastText(dp, b.last)}`, h(dayLabel(b.last.date, {weekday: 'long'}))));
    return `
      <div class="hd-say">
        <p class="hd-k">${L('Say to the team')}</p>
        ${rows.length ? `<ul class="hd-say-list">${rows.join('')}</ul>` : `<p class="hd-quiet">${L('Nothing from the hub for this daypart yet. Lead with your ONE priority.')}</p>`}
      </div>`;
  }

  /* ---------- a daypart's card ---------- */
  function planHtml(dp){
    const pre = dp.pre, post = dp.post, res = (post && post.results) || {};
    const goals = pre.goals || [];
    const one = !oldCard(pre) && goals.length === 1 ? goals[0] : null;
    const r1 = one && res[one.id] ? res[one.id].result : null;
    const banner = `
      <div class="knp-hero hd-hero is-banner ${r1 === 'hit' ? 'is-ok' : r1 === 'missed' ? 'is-bad' : ''}">
        <span class="hd-hero-k">${L('The ONE priority')}${r1 ? ` · ${resultLabel(r1)}` : ''}</span>
        <b>${h(pre.priority)}${es(pre.priority)}</b>
        ${one && one.target ? `<span class="hd-hero-t">${icon('target')}${h(one.target)}</span>` : ''}
      </div>`;
    // An old card's purpose and goals, as they were written.
    const old = oldCard(pre) ? `
      ${pre.purpose ? `<p class="hd-line">${h(pre.purpose)}${es(pre.purpose)}</p>` : ''}
      <ul class="hd-goals">${goals.map(g => { const r = res[g.id]; return `
        <li class="hd-goal ${r ? 'is-' + h(r.result) : ''}"><span class="hd-goal-text">${h(g.text)}${es(g.text)}${g.target ? ` <b class="hd-target">${h(g.target)}</b>` : ''}</span>${r ? `<span class="hd-result is-${h(r.result)}">${resultLabel(r.result)}</span>` : ''}</li>`; }).join('')}</ul>` : '';
    return `
      ${banner}${old}
      ${pre.develop ? `<p class="hd-line">${icon('person')}<span>${L('Coaching')} <b>${h(pre.develop.who)}</b>${pre.develop.skill ? `: ${h(pre.develop.skill)}` : ''}${pre.develop.pea ? ` <span class="hd-chip">${L('PEA today')}</span>` : ''}</span></p>` : ''}
      ${post && post.recognition ? `<p class="hd-line is-win">${icon('star')}<span><b>${h(post.recognition.who)}</b> won the shift${post.recognition.what ? `: ${h(post.recognition.what)}` : ''}${es('N won the shift', post.recognition.who)}</span></p>` : ''}
      ${post && post.handoff ? `<p class="hd-line">${icon('hand')}<span><b>${L('For the next leader:')}</b> ${h(post.handoff)}</span></p>` : ''}
      <p class="hd-by">Set by ${h(pre.by)} at ${h(fmtTime(pre.first || pre.at))}${post ? ` · closed by ${h(post.by)} at ${h(fmtTime(post.at))}` : ''}${es('Set by N at T', pre.by, fmtTime(pre.first || pre.at))}${post ? es('closed by N at T', post.by, fmtTime(post.at)) : ''}</p>`;
  }
  function actionsHtml(dp, ph){
    const key = h(dp.name);
    const edit = `<button type="button" class="hd-link" data-hd-open="pre" data-hd-dp="${key}">${icon('pencil')}${L('Change it')}</button>`;
    if(ph === 'open' || ph === 'late') return `<div class="hd-actions"><button type="button" class="hd-btn" data-hd-open="pre" data-hd-dp="${key}">${L('Start the huddle')}</button></div>`;
    if(ph === 'set') return `<div class="hd-actions">${edit}</div>`;
    if(ph === 'running' || ph === 'due') return `<div class="hd-actions"><button type="button" class="hd-btn ${ph === 'due' ? '' : 'is-quiet'}" data-hd-open="post" data-hd-dp="${key}">${L('Close the shift')}</button>${edit}</div>`;
    if(ph === 'closed') return `<div class="hd-actions"><button type="button" class="hd-link" data-hd-open="post" data-hd-dp="${key}">${icon('pencil')}${L('Change how it went')}</button></div>`;
    return '';
  }
  function waitingHtml(dp, ph){
    const d = S.data;
    const say = ph === 'past' ? L('No huddle was set for this daypart.')
      : ph === 'ahead' ? (d.date === d.today ? `The huddle opens at ${h(fmtTime(dp.preOpens))}, ${d.preOpensMin} minutes before the daypart.${es('Huddle opens at T', fmtTime(dp.preOpens), d.preOpensMin)}` : L('The huddle opens on the day.'))
      : ph === 'late' ? L('The daypart has started. It can still be set today.')
      : '';
    return say ? `<p class="hd-quiet">${say}</p>` : '';
  }
  function cardHtml(dp){
    const d = S.data, n = now(), ph = phase(dp);
    const isNow = d.date === d.today && n >= dp.start && n < dp.end;
    const badge = dp.post ? `<span class="hd-done">${icon('check')}Closed${es('Huddle closed')}</span>`
      : ph === 'due' ? `<span class="knp-now">${L('Close it')}</span>` : isNow ? `<span class="knp-now">${L('now')}</span>` : '';
    const showBrief = !dp.post && ph !== 'past';
    return `
      <section class="knp-card hd-card ${isNow ? 'is-now' : ''} ${dp.post ? 'is-closed' : ''}">
        <div class="knp-head"><h3>${h(shortName(dp.name))} <span>${h(timeText(dp.name))}</span>${dpEs(dp.name)}</h3>${badge}</div>
        ${boh() ? '' : `<p class="hd-lead"><span class="hd-k">Lead Captain</span>${dp.leads.length ? h(dp.leads.join(' / ')) : '<i>Not on Set Ups yet</i>'}</p>`}
        ${dp.pre ? planHtml(dp) : waitingHtml(dp, ph)}
        ${showBrief ? briefHtml(dp) : ''}
        ${actionsHtml(dp, ph)}
        ${numbersHtml(dp)}
      </section>`;
  }

  /* ---------- the shift's numbers ---------- */
  function statsHtml(dp){
    const n = dp.numbers;
    if(!n) return '';
    const stat = (label, value, note, cls) => `<div class="knp-stat ${cls || ''}"><span class="knp-k">${label}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
    const stats = [];
    const p = n.productivity;
    if(p && p.actual !== null) stats.push(stat(L('Productivity'), `${money(p.actual)}<i>/hr</i>`, p.goal !== null ? (p.actual >= p.goal ? `goal ${money(p.goal)}: met${es('goal G: met', money(p.goal))}` : `goal ${money(p.goal)}: ${money(p.goal - p.actual)} under${es('goal G: U under', money(p.goal), money(p.goal - p.actual))}`) : L('no goal set'), p.goal === null ? '' : p.actual >= p.goal ? 'is-ok' : 'is-under'));
    else if(p) stats.push(stat(L('Productivity goal'), `${money(p.goal)}<i>/hr</i>`, L('the actual comes in with the sales upload')));
    const t = n.timers;
    if(t){ const all = t.ontime + t.late + t.missed; stats.push(stat('Timers', `${t.ontime} of ${all}`, `on time${t.late ? ` · ${t.late} late` : ''}${t.missed ? ` · ${t.missed} missed` : ''}`, t.missed ? 'is-over' : t.late ? 'is-under' : 'is-ok')); }
    stats.push(stat(L('Waste logged'), n.waste ? money(n.waste.cost) : '$0', boh()
      ? (n.waste ? `${plural(n.waste.count, 'entry', 'entries')}${es('N entries, kitchen', n.waste.count)}` : L('nothing logged, kitchen'))
      : (n.waste ? plural(n.waste.count, 'entry', 'entries') : 'nothing logged')));
    if(n.foodSafety) stats.push(stat(L('Food safety'), String(n.foodSafety), `${n.foodSafety === 1 ? 'walkthrough' : 'walkthroughs'} finished${es('N walkthroughs', n.foodSafety)}`, 'is-ok'));
    const zones = n.zones || [];
    zones.forEach(z => stats.push(stat(`Zone Reset · ${h(shortName(z.handoff))}`, `${z.done} of ${z.zones.length}`, 'zones finished', z.done === z.zones.length ? 'is-ok' : z.checked ? 'is-under' : '')));
    return `<div class="knp-stats">${stats.join('')}</div>`;
  }
  // Folded on the card: the huddle is the talk, the numbers are there for whoever wants them.
  function numbersHtml(dp){
    const s = statsHtml(dp);
    return s ? `<details class="hd-numbers"><summary>${L('This shift’s numbers')}</summary>${s}</details>` : '';
  }

  /* ---------- the sheets ---------- */
  const chips = (list, field, on, extra) => `<div class="hd-picks">${list.map(p => `<button type="button" class="hd-pick ${p === on ? 'is-on' : ''}" data-hd-pick="${field}" data-hd-val="${h(p)}">${h(p)}${es(p)}</button>`).join('')}${extra || ''}</div>`;
  // Who's on this daypart: the first few as chips, the rest behind "more".
  function peopleChips(dp, field, on){
    // New hires on this daypart first (the ones most worth coaching or naming), then the rest; never the leader themselves.
    const me = S.data.me.name, hires = ((dp.brief || {}).newHires || []).map(x => x.name);
    const all = [...hires, ...(dp.people || []).filter(n => !hires.includes(n))].filter(n => n !== me);
    if(on && !all.includes(on)) all.unshift(on);
    if(!all.length) return `<input type="text" data-hd-f="${field}" maxlength="60" value="${h(on)}" placeholder="${P('Someone on this shift')}">`;
    const shown = all.slice(0, FEW), rest = all.slice(FEW);
    const more = rest.length ? `<button type="button" class="hd-pick is-more" data-hd-more>+ ${rest.length} ${L('more')}</button>` : '';
    return `<input type="hidden" data-hd-f="${field}" value="${h(on)}">
      ${chips(shown, field, on, more)}
      ${rest.length ? `<div class="hd-picks" hidden data-hd-rest>${rest.map(p => `<button type="button" class="hd-pick ${p === on ? 'is-on' : ''}" data-hd-pick="${field}" data-hd-val="${h(p)}">${h(p)}</button>`).join('')}</div>` : ''}`;
  }
  function preSheetHtml(dp){
    const d = S.data, pre = dp.pre || {goals: []}, dev = pre.develop || {};
    const target = ((pre.goals || []).find(g => g.kind === 'priority') || {}).target || '';
    const own = pre.priority && !d.picks.priority.includes(pre.priority);
    return `
      <form class="hd-sheet" data-hd-form="pre" data-hd-dp="${h(dp.name)}" aria-label="Huddle">
        <span class="hd-grab" aria-hidden="true"></span>
        <button type="button" class="hd-sheet-x" data-hd-cancel aria-label="Close"></button>
        <h3 class="hd-sheet-h">${h(shortName(dp.name))} ${L('huddle')}</h3>
        <p class="hd-sheet-s">${L('Two taps. What to say is on the card already.')}</p>
        <p class="hd-q">${L('Your ONE priority')}</p>
        <input type="hidden" data-hd-f="priority" value="${h(pre.priority)}">
        ${chips(d.picks.priority, 'priority', pre.priority, `<button type="button" class="hd-pick ${own ? 'is-on' : ''}" data-hd-own>${L('Another priority')}</button>`)}
        <input type="text" data-hd-f="own" maxlength="80" value="${own ? h(pre.priority) : ''}" placeholder="${P('Your ONE priority')}" aria-label="Your ONE priority" ${own ? '' : 'hidden'}>
        <input type="text" data-hd-f="target" maxlength="24" value="${h(target)}" placeholder="${P('A number to hit (optional)')}" aria-label="A number to hit">
        <p class="hd-q">${L('Who will you coach?')}</p>
        ${peopleChips(dp, 'who', dev.who || '')}
        <label class="hd-check"><input type="checkbox" data-hd-f="pea" ${dev.pea ? 'checked' : ''}><span>${L('A PEA on them today')}</span></label>
        <p class="hd-error" hidden></p>
        <div class="hd-actions"><button type="submit" class="hd-btn" data-hd-save>${L('Save the huddle')}</button><button type="button" class="hd-link" data-hd-cancel>${L('Cancel')}</button></div>
      </form>`;
  }
  function postSheetHtml(dp){
    const pre = dp.pre, post = dp.post || {results: {}}, rec = post.recognition || {};
    const goals = pre.goals || [];
    const old = oldCard(pre);
    return `
      <form class="hd-sheet" data-hd-form="post" data-hd-dp="${h(dp.name)}" aria-label="Close the shift">
        <span class="hd-grab" aria-hidden="true"></span>
        <button type="button" class="hd-sheet-x" data-hd-cancel aria-label="Close"></button>
        <h3 class="hd-sheet-h">${L('Close the shift')}: ${h(shortName(dp.name))}</h3>
        <p class="hd-sheet-s">${L('The ONE priority')}: ${h(pre.priority)}${pre.develop ? ` · ${L('Coaching')} ${h(pre.develop.who)}` : ''}</p>
        ${statsHtml(dp)}
        ${goals.map(g => { const r = (post.results || {})[g.id] || {}; return `
        <div class="hd-goal-row" data-hd-result-for="${h(g.id)}">
          <p class="hd-q">${old ? `${h(g.text)}${es(g.text)}` : L('Did the priority land?')}</p>
          <div class="hd-results" role="group" aria-label="Result">${RESULTS.map(v => `<button type="button" class="hd-res is-${v}" data-hd-res="${v}" aria-pressed="${r.result === v}">${resultLabel(v)}</button>`).join('')}</div>
          ${r.why ? `<input type="hidden" data-hd-f="why" value="${h(r.why)}">` : ''}
        </div>`; }).join('')}
        <p class="hd-q">${L('Who won the shift?')}</p>
        ${peopleChips(dp, 'rwho', rec.who || '')}
        <input type="text" data-hd-f="what" maxlength="160" value="${h(rec.what)}" placeholder="${P('For what (optional)')}" aria-label="For what">
        <p class="hd-q">${L('One thing for the next leader')}</p>
        <input type="text" data-hd-f="handoff" maxlength="200" value="${h(post.handoff)}" placeholder="${P('It shows on their huddle')}" aria-label="One thing for the next leader">
        <p class="hd-error" hidden></p>
        <div class="hd-actions"><button type="submit" class="hd-btn" data-hd-save>${L('Close the shift')}</button><button type="button" class="hd-link" data-hd-cancel>${L('Cancel')}</button></div>
      </form>`;
  }
  function sheetHtml(){
    if(!S.form || S.form.kind === 'focus') return '';
    const dp = S.data.dayparts.find(x => x.name === S.form.daypart);
    if(!dp || (S.form.kind === 'post' && !dp.pre)) return '';
    return `<div class="hd-scrim" data-hd-cancel></div>${S.form.kind === 'pre' ? preSheetHtml(dp) : postSheetHtml(dp)}`;
  }
  const val = (el, f) => { const x = el.querySelector(`[data-hd-f="${f}"]`); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : ''; };
  function submit(form){
    const kind = form.dataset.hdForm;
    if(kind === 'focus'){
      send('focus', {scope: form.dataset.hdScope, date: S.data.date, text: val(form, 'text'), why: val(form, 'why'), tag: val(form, 'tag')}, 'Focus saved');
    } else if(kind === 'pre'){
      const own = form.querySelector('[data-hd-own]');
      const priority = own && own.classList.contains('is-on') ? val(form, 'own') : val(form, 'priority');
      send('pre', {date: S.data.date, daypart: form.dataset.hdDp, priority, target: val(form, 'target'),
        develop: {who: val(form, 'who'), skill: '', pea: val(form, 'pea')}}, 'Huddle saved');   // both() adds the Spanish: see TOASTS in the test
    } else {
      const results = {};
      form.querySelectorAll('[data-hd-result-for]').forEach(row => {
        const on = row.querySelector('[data-hd-res][aria-pressed="true"]');
        results[row.dataset.hdResultFor] = {result: on ? on.dataset.hdRes : '', why: val(row, 'why')};
      });
      send('post', {date: S.data.date, daypart: form.dataset.hdDp, results, recognition: {who: val(form, 'rwho'), what: val(form, 'what')}, handoff: val(form, 'handoff')}, 'Shift closed');
    }
  }

  /* ---------- the week (directors) ---------- */
  function weekHtml(){
    const w = S.week;
    if(!w) return '<p class="hd-quiet">Adding up the week…</p>';
    const t = w.totals;
    const cell = {};
    w.cells.forEach(c => { cell[c.date + '|' + c.daypart] = c; });
    const cellHtml = (day, dp) => {
      const c = cell[day + '|' + dp];
      if(!c) return '<td class="hd-wk-cell is-off" aria-label="Closed"></td>';
      const label = c.state === 'closed' ? (c.goals === 1 ? (c.hit ? icon('check') : '–') : `${c.hit}/${c.goals}`) : c.state === 'set' ? 'Set' : c.state === 'none' ? 'None' : '';
      const say = c.state === 'closed' ? `closed, ${c.hit} of ${c.goals} hit` : c.state === 'set' ? 'set, not closed' : c.state === 'none' ? 'no huddle' : 'not yet';
      return `<td class="hd-wk-cell is-${c.state}"><button type="button" data-hd-day="${day}" aria-label="${h(dayLabel(day))}, ${h(shortName(dp))}: ${say}${c.by ? ', ' + h(c.by) : ''}" title="${h(c.by)}">${label}</button></td>`;
    };
    const good = t.expected && t.closed === t.expected;
    return `
      <div class="knp-hero hd-hero is-banner ${good ? 'is-ok' : ''}"><span class="hd-hero-k">This week</span><b>${t.closed} of ${t.expected} huddles closed${t.goals ? ` · ${t.hit} ${t.hit === 1 ? 'priority' : 'priorities'} hit` : ''}</b>${t.set > t.closed ? `<span>${t.set - t.closed} set but not closed</span>` : ''}</div>
      <section class="knp-card hd-card">
        <p class="hd-k">Each huddle</p>
        <div class="hd-wk-wrap"><table class="hd-wk">
          <thead><tr><th scope="col"><span class="hd-sr">Daypart</span></th>${w.days.map(d => `<th scope="col" class="${d === w.today ? 'is-today' : ''}">${h(dayLabel(d, {weekday: 'short'}))} <b>${+d.slice(8)}</b></th>`).join('')}</tr></thead>
          <tbody>${w.dayparts.map(dp => `<tr><th scope="row" title="${h(shortName(dp))}">${h(({Breakfast: 'Bkfst', Afternoon: 'Aftn'})[shortName(dp)] || shortName(dp))}</th>${w.days.map(d => cellHtml(d, dp)).join('')}</tr>`).join('')}</tbody>
        </table></div>
        <p class="hd-key"><span class="is-closed">${icon('check')}</span> closed, priority hit <span class="is-set">Set</span> not closed yet <span class="is-none">None</span> no huddle</p>
      </section>
      <section class="knp-card hd-card">
        <p class="hd-k">Who won a shift</p>
        ${w.wins.length ? `<ul class="hd-rows">${w.wins.slice(-5).reverse().map(x => `<li>${icon('star')}<div><b>${h(x.who)}</b>${x.what ? ` · ${h(x.what)}` : ''}<small>${h(dayLabel(x.date, {weekday: 'short'}))} ${h(shortName(x.daypart))}, from ${h(x.by)}</small></div></li>`).join('')}</ul>${w.wins.length > 5 ? `<p class="hd-quiet">The latest 5 of ${w.wins.length} this week.</p>` : ''}` : '<p class="hd-quiet">No one named yet this week.</p>'}
      </section>
      ${w.leaders.length ? `<section class="knp-card hd-card"><p class="hd-k">Leaders</p><ul class="hd-rows">${w.leaders.map(l => `<li>${icon('person')}<div><b>${h(l.name)}</b><small>${plural(l.set, 'huddle', 'huddles')} · ${l.closed} closed${l.goals ? ` · ${l.hit} hit` : ''}</small></div></li>`).join('')}</ul></section>` : ''}
      <p class="knp-foot">A huddle counts once its daypart has started.</p>`;
  }

  /* ---------- the page ---------- */
  function render(){
    const root = S.root;
    if(!root) return;
    const head = `<div class="knp-headrow"><h2 class="knp-title">${L('Huddle')}</h2><p class="knp-lede">${L('Read it to the team, set your ONE priority, close it after the shift.')}</p></div>`;
    if(S.status === 'locked'){ root.innerHTML = `${head}<p class="knp-lede">${h(S.error)}</p>`; return; }
    if(!S.data){ root.innerHTML = `${head}<p class="knp-lede">${S.status === 'error' ? h(S.error) : L('Loading the huddles…')}</p>`; return; }
    const d = S.data;
    const week = [0, 1, 2, 3, 4, 5].map(i => addDays(d.week, i));
    const weekMode = S.mode === 'week' && d.me.canFocus;
    // Front of house or the kitchen (the kitchen's name carries its Spanish on both sides, so it can be found); directors also get Day / Week.
    const sides = `<div class="hd-modes" role="group" aria-label="Front of house or kitchen"><button type="button" class="hd-mode" data-hd-side="foh" aria-pressed="${!boh()}">FOH</button><button type="button" class="hd-mode" data-hd-side="boh" aria-pressed="${boh()}">Kitchen${typeof esHtml === 'function' ? esHtml('Kitchen') : ''}</button></div>`;
    const modes = `<div class="hd-switches">${sides}${d.me.canFocus ? `<div class="hd-modes" role="group" aria-label="Day or week">${[['day', 'Day'], ['week', 'Week']].map(([m, label]) => `<button type="button" class="hd-mode" data-hd-mode="${m}" aria-pressed="${S.mode === m}">${label}</button>`).join('')}</div>` : ''}</div>`;
    const dp = d.dayparts.find(x => x.name === S.pick);
    root.innerHTML = `
      ${head}
      ${modes}
      <div class="knp-days hd-days" role="group" aria-label="Pick a day">
        <button type="button" class="hd-week" data-hd-day="${addDays(d.week, -7)}" aria-label="The week before">‹</button>
        ${week.map(x => `<button type="button" class="knp-day ${x === d.date && !weekMode ? 'is-on' : ''} ${x === d.today ? 'is-today' : ''}" data-hd-day="${x}" aria-pressed="${x === d.date}"><span>${h(dayLabel(x, {weekday: 'short'}))}</span><b>${+x.slice(8)}</b></button>`).join('')}
        <button type="button" class="hd-week" data-hd-day="${addDays(d.week, 7)}" aria-label="The week after">›</button>
      </div>
      ${weekMode ? weekHtml() : d.dayparts.length ? `
      ${stripHtml()}
      ${focusHtml()}
      <div class="knp-cards hd-one">${dp ? cardHtml(dp) : ''}</div>
      ${sheetHtml()}` : `<p class="knp-lede">The store is closed ${h(dayLabel(d.date, {weekday: 'long'}))}. Pick another day.${es('The store is closed that day. Pick another day.')}</p>`}`;
  }

  function pickIn(t){
    // A quick pick fills its field with its own English (never the button's text, which carries the Spanish).
    const form = t.closest('form');
    const input = form.querySelector(`[data-hd-f="${t.dataset.hdPick}"]`);
    const on = t.classList.contains('is-on');
    input.value = t.dataset.hdVal;
    if(on) input.value = '';                    // a second tap takes it back
    form.querySelectorAll(`[data-hd-pick="${t.dataset.hdPick}"]`).forEach(b => b.classList.toggle('is-on', b === t && !on));
    if(t.dataset.hdPick === 'priority'){
      const own = form.querySelector('[data-hd-own]');
      if(own) own.classList.remove('is-on');
      const box = form.querySelector('[data-hd-f="own"]');
      if(box) box.hidden = true;
    }
  }
  function mount(){
    if(S.root) return;
    S.root = document.getElementById('huddleRoot');
    S.root.addEventListener('click', e => {
      const t = e.target.closest('button, .hd-scrim');
      if(!t || !S.root.contains(t)) return;
      if(t.dataset.hdSide){ S.side = t.dataset.hdSide === 'boh' ? 'boh' : 'foh'; LS.set('side', S.side); S.form = null; S.week = null; S.data = null; S.pick = null; S.status = 'loading'; render(); load(); return; }
      if(t.dataset.hdMode){ S.mode = t.dataset.hdMode; S.form = null; S.week = null; render(); load(); return; }
      if(t.dataset.hdDay){
        // In the week, the arrows move a week; a day (in the row or the grid) opens that day.
        if(!t.classList.contains('hd-week')) S.mode = 'day';
        S.date = t.dataset.hdDay; S.form = null; S.week = null; S.pick = null; load(); return;
      }
      if(t.dataset.hdPickDp){ S.pick = t.dataset.hdPickDp; S.form = null; render(); return; }
      if(t.dataset.hdFocusEdit){ S.form = {kind: 'focus', scope: t.dataset.hdFocusEdit}; render(); return; }
      if(t.dataset.hdOpen){ S.form = {kind: t.dataset.hdOpen, daypart: t.dataset.hdDp}; render(); return; }
      if('hdCancel' in t.dataset){ S.form = null; render(); return; }
      if('hdMore' in t.dataset){ const rest = t.closest('form').querySelector('[data-hd-rest]'); if(rest) rest.hidden = false; t.hidden = true; return; }
      if('hdOwn' in t.dataset){
        const form = t.closest('form');
        form.querySelectorAll('[data-hd-pick="priority"]').forEach(b => b.classList.remove('is-on'));
        form.querySelector('[data-hd-f="priority"]').value = '';
        t.classList.add('is-on');
        const box = form.querySelector('[data-hd-f="own"]');
        box.hidden = false; box.focus();
        return;
      }
      if(t.dataset.hdPick){ pickIn(t); return; }
      if(t.dataset.hdRes){
        t.parentNode.querySelectorAll('[data-hd-res]').forEach(b => b.setAttribute('aria-pressed', String(b === t)));
      }
    });
    S.root.addEventListener('submit', e => { e.preventDefault(); submit(e.target); });
  }

  // navigation.js: the view opened.
  window.hdActivate = function(){
    mount();
    if(!S.form) render();
    load();
    clearInterval(S.poll);
    S.poll = setInterval(() => { if(!shown()){ clearInterval(S.poll); return; } if(!document.hidden && !S.form) load(); }, POLL_MS);
  };
  window.HuddlePage = {S, phase};
})();
