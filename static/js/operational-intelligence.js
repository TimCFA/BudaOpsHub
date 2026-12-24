// ===== OPERATIONAL INTELLIGENCE — TIER 1 =====
// Deterministic, rule-based insights only — no AI, no external calls, nothing
// here is ever narrated or guessed. Every number is computed directly from
// data the app already collects.

// The waste cards that were here (Waste Trend, Day-of-Week Patterns) are
// gone (Tim, Dec 6 2026: outdated look at the foot of Waste): Waste by period
// compares each period with the one before at the same point, and its
// Streaks and patterns card has the weekdays (waste-period.js).

// "Down 14 points": the change in words, and nothing changed says so.
const oiChange = (n, unit) => n ? `${n > 0 ? 'Up' : 'Down'} ${Math.abs(n)}${unit}` : 'No change';
function getSafeCountsForDates(dateList){
  const dateSet = new Set(dateList);
  return safeCounts.filter(c => dateSet.has(c.date));
}

function renderSafeCountVarianceCard(){
  const el = document.getElementById('oiSafeCount');
  if(!el) return;

  const thisWeekDates = getWeekDays(0).map(d=>d.date);
  const lastWeekDates = getWeekDays(-1).map(d=>d.date);
  const thisWeekCounts = getSafeCountsForDates(thisWeekDates);
  const lastWeekCounts = getSafeCountsForDates(lastWeekDates);

  if(thisWeekCounts.length === 0 && lastWeekCounts.length === 0){
    el.innerHTML = '<div class="oi-stat-sub">No safe counts logged yet.</div>';
    return;
  }

  const avgAbsVariance = list => list.length ? list.reduce((sum,c)=>sum+Math.abs(c.variance),0)/list.length : null;
  const balancedCount = list => list.filter(c=>Math.abs(c.variance) < 0.01).length;
  const thisWeekAvg = avgAbsVariance(thisWeekCounts);
  const lastWeekAvg = avgAbsVariance(lastWeekCounts);

  let html = '';
  if(thisWeekAvg !== null && lastWeekAvg !== null && lastWeekAvg > 0){
    const pct = Math.round(((thisWeekAvg - lastWeekAvg) / lastWeekAvg) * 100);
    const improved = pct <= 0;
    html += `
      <div class="oi-stat-row">
        <div class="oi-stat-label">Average variance, against last week</div>
        <div class="oi-stat-value ${improved ? 'oi-good' : 'oi-bad'}">${oiChange(pct, '%')}</div>
      </div>
      <div class="oi-stat-sub">$${thisWeekAvg.toFixed(2)} avg this week vs $${lastWeekAvg.toFixed(2)} last week · ${balancedCount(thisWeekCounts)}/${thisWeekCounts.length} balanced this week</div>
    `;
  } else if(thisWeekAvg !== null){
    html += `<div class="oi-stat-sub">$${thisWeekAvg.toFixed(2)} avg variance this week · ${balancedCount(thisWeekCounts)}/${thisWeekCounts.length} balanced. Not enough history yet for a week-over-week comparison</div>`;
  } else {
    html += `<div class="oi-stat-sub">No safe counts logged this week yet.</div>`;
  }

  if(thisWeekCounts.length){
    const netBias = thisWeekCounts.reduce((sum,c)=>sum+c.variance, 0);
    if(Math.abs(netBias) >= 0.01){
      html += `<div class="oi-stat-sub" style="margin-top:8px;">Running ${netBias > 0 ? 'over' : 'short'} by $${Math.abs(netBias).toFixed(2)} this week</div>`;
    }
  }

  el.innerHTML = html;
}

function renderZoneResetTrendCard(){
  const el = document.getElementById('oiZoneReset');
  if(!el) return;

  const thisWeekDates = getWeekDays(0).map(d=>d.date);
  const lastWeekDates = getWeekDays(-1).map(d=>d.date);
  const pctsFor = dateList => dateList.map(d => zoneChecklistHistory[d] ? zoneChecklistHistory[d].overall : null).filter(v => v !== null);
  const avg = list => list.length ? list.reduce((s,v)=>s+v,0)/list.length : null;
  const thisWeekAvg = avg(pctsFor(thisWeekDates));
  const lastWeekAvg = avg(pctsFor(lastWeekDates));

  let html = '';
  if(thisWeekAvg !== null && lastWeekAvg !== null){
    const delta = Math.round(thisWeekAvg - lastWeekAvg);
    const improved = delta >= 0;
    html += `
      <div class="oi-stat-row">
        <div class="oi-stat-label">Average done, against last week</div>
        <div class="oi-stat-value ${improved ? 'oi-good' : 'oi-bad'}">${oiChange(delta, Math.abs(delta) === 1 ? ' point' : ' points')}</div>
      </div>
      <div class="oi-stat-sub">${Math.round(thisWeekAvg)}% avg this week vs ${Math.round(lastWeekAvg)}% last week</div>
    `;
  } else if(thisWeekAvg !== null){
    html += `<div class="oi-stat-sub">${Math.round(thisWeekAvg)}% avg completion this week. Not enough history yet for a week-over-week comparison</div>`;
  } else {
    html += `<div class="oi-stat-sub">No Zone Reset checklists completed yet this week.</div>`;
  }

  const greatDays = Object.keys(zoneChecklistHistory).filter(d => zoneChecklistHistory[d].overall >= 95);
  const streak = openDayStreak(greatDays);
  html += `<div class="oi-stat-sub" style="margin-top:8px;">${streak > 0 ? `${streak} day${streak===1?'':'s'} in a row at 95%+ completion` : 'No current 95%+ completion streak'}</div>`;

  el.innerHTML = html;
}

function complianceRateForWeek(dateList, doneDates){
  const applicable = dateList.filter(d => d <= today);
  if(applicable.length === 0) return null;
  const done = applicable.filter(d => doneDates.includes(d)).length;
  return {rate: Math.round((done/applicable.length)*100), done, total: applicable.length};
}

function renderComplianceTrendCard(){
  const el = document.getElementById('oiCompliance');
  if(!el) return;

  const thisWeekDates = getWeekDays(0).map(d=>d.date);
  const lastWeekDates = getWeekDays(-1).map(d=>d.date);
  // The OE Walkthrough is hidden from Zone Reset & Walkthroughs for now, so it
  // is left out here too (it would read 0% every day). To bring it back, add
  // {label: 'FOH OE Walkthrough', doneDates: fohOEDays} and restore the card title.
  const rows = [
    {label: 'Food Safety', doneDates: foodSafetyDays}
  ];

  let html = '';
  rows.forEach(row=>{
    const thisWeek = complianceRateForWeek(thisWeekDates, row.doneDates);
    const lastWeek = complianceRateForWeek(lastWeekDates, row.doneDates);
    if(!thisWeek){
      html += `<div class="oi-stat-sub" style="margin-bottom:10px;">${row.label}: no applicable days yet this week.</div>`;
      return;
    }
    let compareHtml;
    if(lastWeek !== null){
      const delta = thisWeek.rate - lastWeek.rate;
      const improved = delta >= 0;
      compareHtml = `<span class="${improved ? 'oi-good' : 'oi-bad'}" style="font-weight:700;">${oiChange(delta, Math.abs(delta) === 1 ? ' point' : ' points')}</span> from last week (${lastWeek.rate}%)`;
    } else {
      compareHtml = 'not enough history yet for a week-over-week comparison';
    }
    html += `
      <div class="oi-stat-row">
        <div class="oi-stat-label">${row.label}</div>
        <div class="oi-stat-value">${thisWeek.rate}%</div>
      </div>
      <div class="oi-stat-sub" style="margin-bottom:10px;">${thisWeek.done}/${thisWeek.total} days this week · ${compareHtml}</div>
    `;
  });

  el.innerHTML = html;
}

// What the Food Safety walkthroughs coached and corrected (Tim, Oct 20 2026):
// the last 30 days against the 30 before, the checks that keep coming back,
// which zones, and how long each zone takes (food-safety.js fsFindings).
function renderFsFindingsCard(){
  const el = document.getElementById('oiFsFindings');
  if(!el || typeof fsFindings !== 'function') return;
  const f = fsFindings(30);
  const before = fsFindings(30, (() => { const d = new Date(f.since + 'T12:00:00'); d.setDate(d.getDate() - 1); return toLocalISODate(d); })());
  if(!f.walkthroughs){ el.innerHTML = '<div class="oi-stat-sub">No walkthroughs in the last 30 days yet.</div>'; return; }
  const short = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', {month: 'short', day: 'numeric'});
  const zoneName = id => (FS_SECTIONS.find(s => s.id === id) || {}).name || id;
  let compare = '';
  if(before.walkthroughs){
    const delta = f.coached - before.coached;
    compare = ` · <span class="${delta <= 0 ? 'oi-good' : 'oi-bad'}" style="font-weight:700;">${oiChange(delta, '')}</span> from the 30 days before (${before.coached})`;
  }
  const maxZone = Math.max(1, ...f.byZone.map(z => z.count));
  const timed = f.zoneTimes.filter(z => z.minutes !== null);
  const repeats = f.repeats.filter(r => r.count > 1);   // the same check coached again
  el.innerHTML = `
    <div class="oi-stat-row">
      <div class="oi-stat-label">Coached &amp; corrected · last 30 days</div>
      <div class="oi-stat-value">${f.coached}</div>
    </div>
    <div class="oi-stat-sub">${f.walkthroughs} walkthrough${f.walkthroughs === 1 ? '' : 's'}, ${f.complete} complete on ${f.days} day${f.days === 1 ? '' : 's'}${f.minutes ? ` · about ${fsMinutesText(f.minutes)} each` : ''}${compare}</div>
    ${repeats.length ? `<div class="fsf-h">What keeps coming up</div>
    <ol class="fsf-list">${repeats.slice(0, 6).map(r => `<li><span class="fsf-n">${r.count}×</span><span class="fsf-t">${escapeHtml(r.en)}<small>${escapeHtml(zoneName(r.zone))} · last ${short(r.last)}</small></span></li>`).join('')}</ol>`
      : `<div class="oi-stat-sub" style="margin-top:8px;">${f.coached ? 'No check coached more than once in the last 30 days.' : 'Nothing coached in the last 30 days.'}</div>`}
    ${f.coached ? `<div class="fsf-h">By zone</div>
    <div class="fsf-zones">${f.byZone.filter(z => z.count).map(z => `<div class="fsf-zone"><span>${escapeHtml(z.name)}</span><span class="fsf-bar"><i style="width:${Math.round(z.count / maxZone * 100)}%"></i></span><b>${z.count}</b></div>`).join('')}</div>` : ''}
    ${timed.length ? `<div class="fsf-h">Time per zone <small>typical, first check to last</small></div>
    <div class="fsf-times">${timed.map(z => `<span>${escapeHtml(z.name)} <b>${fsMinutesText(z.minutes)}</b></span>`).join('')}</div>` : ''}
    ${f.recent.length ? `<div class="fsf-h">Latest</div>
    <ul class="fsf-recent">${f.recent.slice(0, 5).map(c => `<li>${escapeHtml(c.en)}<small>${escapeHtml(zoneName(c.zone))} · ${short(c.date)} ${formatShortTime(c.t)}${c.i ? ` · ${escapeHtml(c.i)}` : ''}</small></li>`).join('')}</ul>` : ''}`;
}

function renderOperationalIntelligence(){
  renderSafeCountVarianceCard();
  renderZoneResetTrendCard();
  renderComplianceTrendCard();
  renderFsFindingsCard();
}
