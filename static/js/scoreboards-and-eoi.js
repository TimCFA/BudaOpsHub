function renderGXScoreboard(){
  // Once Smart Shop visits are uploaded, the per-pillar Smart Shop scores
  // give way to the Smart Shop panel (report-uploads.js).
  const uploadedShop = typeof rpHasSmartShop === 'function' && rpHasSmartShop();
  const shown = group => Object.entries(gxData[group]).filter(([key]) => !(uploadedShop && key === 'smartShopScore'));
  const wigContainer = document.getElementById('gxWigMetrics');
  wigContainer.innerHTML = Object.entries(gxData.wig).map(([key, metric]) => `
    <div class="gx-metric-card">
      <div class="gx-metric-value">${escapeHtml(metric.value || '—')}</div>
      <div class="gx-metric-label">${escapeHtml(metric.label)}</div>
    </div>
  `).join('');

  const dtContainer = document.getElementById('gxDtMetrics');
  dtContainer.innerHTML = Object.entries(gxData.dt).map(([key, metric]) => `
    <div class="gx-metric-card">
      <div class="gx-metric-value">${escapeHtml(metric.value || '—')}</div>
      <div class="gx-metric-label">${escapeHtml(metric.label)}</div>
    </div>
  `).join('');

  const satisfactionContainer = document.getElementById('gxSatisfactionMetrics');
  const fsTier = typeof rpFoodSafetyTier === 'function' ? rpFoodSafetyTier(gxData.satisfaction.foodSafety.value) : null;
  const satPct = parseFloat(gxData.satisfaction.highlySatisfied.value) || 0;
  satisfactionContainer.innerHTML = `
    <div style="margin-bottom:8px;">
      <div class="gx-satisfaction-ring" style="--gx-ring:${satPct}%">
        <div class="gx-satisfaction-ring-inner">
          <div class="gx-satisfaction-ring-value">${escapeHtml(gxData.satisfaction.highlySatisfied.value || '—')}</div>
          <div class="gx-satisfaction-ring-label">Highly Satisfied</div>
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;">
        <div class="gx-metric-card">
          <div class="gx-metric-value">${escapeHtml(gxData.satisfaction.top5Satisfied.value || '—')}</div>
          <div class="gx-metric-label">Top 5%</div>
        </div>
        <div class="gx-metric-card">
          <div class="gx-metric-value">${escapeHtml(gxData.satisfaction.notSatisfied.value || '—')}</div>
          <div class="gx-metric-label">% Not Satisfied</div>
        </div>
        <div class="gx-metric-card">
          <div class="gx-metric-value">${escapeHtml(gxData.satisfaction.foodSafety.value || '—')}${fsTier ? `<span class="gx-fs-tier is-${escapeHtml(fsTier.key)}">${escapeHtml(fsTier.label)}</span>` : ''}</div>
          <div class="gx-metric-label">Food Safety</div>
        </div>
      </div>
    </div>
  `;

  const craveableContainer = document.getElementById('gxCraveableMetrics');
  craveableContainer.innerHTML = shown('craveable').map(([key, metric]) => `
    <div class="gx-comparison-card">
      <div class="gx-comparison-value">
        <div class="gx-comparison-label">${escapeHtml(metric.label)}</div>
        <div class="gx-comparison-num">${escapeHtml(metric.value || '—')}</div>
      </div>
      <div class="gx-comparison-value">
        <div class="gx-comparison-label">Top 5%</div>
        <div class="gx-comparison-num">${escapeHtml(metric.top5 || '—')}</div>
      </div>
    </div>
  `).join('');

  const serviceContainer = document.getElementById('gxServiceMetrics');
  serviceContainer.innerHTML = shown('service').map(([key, metric]) => `
    <div class="gx-comparison-card">
      <div class="gx-comparison-value">
        <div class="gx-comparison-label">${escapeHtml(metric.label)}</div>
        <div class="gx-comparison-num">${escapeHtml(metric.value || '—')}</div>
      </div>
      <div class="gx-comparison-value">
        <div class="gx-comparison-label">Top 5%</div>
        <div class="gx-comparison-num">${escapeHtml(metric.top5 || '—')}</div>
      </div>
    </div>
  `).join('');

  const welcomingContainer = document.getElementById('gxWelcomingMetrics');
  welcomingContainer.innerHTML = shown('welcoming').map(([key, metric]) => `
    <div class="gx-comparison-card">
      <div class="gx-comparison-value">
        <div class="gx-comparison-label">${escapeHtml(metric.label)}</div>
        <div class="gx-comparison-num">${escapeHtml(metric.value || '—')}</div>
      </div>
      <div class="gx-comparison-value">
        <div class="gx-comparison-label">Top 5%</div>
        <div class="gx-comparison-num">${escapeHtml(metric.top5 || '—')}</div>
      </div>
    </div>
  `).join('');

  const secondMileOppContainer = document.getElementById('gxSecondMileOpportunities');
  secondMileOppContainer.innerHTML = gxData.secondMile.opportunities.map(opp => `<li>${escapeHtml(opp)}</li>`).join('');

  const secondMileContainer = document.getElementById('gxSecondMileMetrics');
  secondMileContainer.innerHTML = uploadedShop ? '' : `
    <div class="gx-metric-card">
      <div class="gx-metric-value">${escapeHtml(gxData.secondMile.smartShopScore.value || '—')}</div>
      <div class="gx-metric-label">${escapeHtml(gxData.secondMile.smartShopScore.label)}</div>
    </div>
  `;

  const coachingContainer = document.getElementById('gxTeamCoachingFocus');
  coachingContainer.innerHTML = gxData.teamMembers.coachingFocus.map(focus => `<li>${escapeHtml(focus)}</li>`).join('');

  const teamContainer = document.getElementById('gxTeamMetrics');
  teamContainer.innerHTML = `
    <div class="gx-metric-card">
      <div class="gx-metric-value">${escapeHtml(gxData.teamMembers.attentiveCourteous.value || '—')}</div>
      <div class="gx-metric-label">${escapeHtml(gxData.teamMembers.attentiveCourteous.label)}</div>
    </div>
    ${uploadedShop ? '' : `<div class="gx-metric-card">
      <div class="gx-metric-value">${escapeHtml(gxData.teamMembers.smartShopScore.value || '—')}</div>
      <div class="gx-metric-label">${escapeHtml(gxData.teamMembers.smartShopScore.label)}</div>
    </div>`}
  `;

  if(typeof rpRenderOpsPanels === 'function') rpRenderOpsPanels();

  if(gxData.lastUpdated){
    const src = gxData.cemSource;
    document.getElementById('gxUpdateTime').textContent = new Date(gxData.lastUpdated).toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'})
      + (src ? ` · CEM ${src.label}${src.n ? ` (${src.n} surveys)` : ''}` : '');
  }
}

function renderTXScoreboard(){
  renderEOI();
  const eventsContainer = document.getElementById('txEventsContainer');
  if(txData.events.length === 0){
    eventsContainer.innerHTML = '<div style="text-align:center;color:var(--text-secondary);padding:20px;">No upcoming events</div>';
  } else {
    eventsContainer.innerHTML = txData.events.map(evt => {
      const eventDate = parseLocalISODate(evt.date);
      const dateStr = eventDate.toLocaleDateString('en-US', {month:'short', day:'numeric'});
      return `
        <div class="tx-event-card">
          <div class="tx-event-date">${dateStr}</div>
          <div class="tx-event-name">${escapeHtml(evt.name)}</div>
        </div>
      `;
    }).join('');
  }

  const trialContainer = document.getElementById('txTrialContainer');
  if(txData.trialTrainers.length === 0){
    trialContainer.innerHTML = '<div style="text-align:center;color:var(--text-secondary);padding:20px;font-size:12px;">No trainers in trial</div>';
  } else {
    trialContainer.innerHTML = txData.trialTrainers.map(trainer => {
      const startDate = parseLocalISODate(trainer.startDate);
      const dateStr = startDate.toLocaleDateString('en-US', {month:'short', day:'numeric'});
      return `
        <div class="tx-trial-card">
          <div class="tx-trial-name">${escapeHtml(trainer.name)}</div>
          <div class="tx-trial-date">Started: ${dateStr}</div>
        </div>
      `;
    }).join('');
  }

  const certContainer = document.getElementById('txCertContainer');
  if(txData.certCompetitive.length === 0){
    certContainer.innerHTML = '<div style="text-align:center;color:var(--text-secondary);padding:20px;font-size:12px;">No one in progress</div>';
  } else {
    certContainer.innerHTML = txData.certCompetitive.map(cert => {
      const targetDate = parseLocalISODate(cert.targetDate);
      const dateStr = targetDate.toLocaleDateString('en-US', {month:'short', day:'numeric'});
      return `
        <div class="tx-cert-card">
          <div class="tx-cert-name">${escapeHtml(cert.name)}</div>
          <div class="tx-cert-level">${escapeHtml(cert.level === 'Team Leader' ? 'Team Lead' : cert.level)}</div>
          <div class="tx-cert-target">Target: ${dateStr}</div>
        </div>
      `;
    }).join('');
  }

  const celebContainer = document.getElementById('txCelebrationContainer');
  if(txData.celebrations.length === 0){
    celebContainer.innerHTML = '<div class="celeb-empty">No celebrations this month.</div>';
  } else {
    celebContainer.innerHTML = txData.celebrations.map(celeb => {
      const isBirthday = String(celeb.type).toLowerCase() === 'birthday';   // older saves have 'Birthday'
      const icon = isBirthday ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h16"/><path d="M5 20v-6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v6"/><path d="M5 16c2 1.5 4-1.5 6 0s4 1.5 6 0 2-1.5 2 0"/><path d="M12 12V8"/><path d="M12 5c-1 1-1 2 0 3 1-1 1-2 0-3z"/></svg>' : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9L6.7 19.5l1.1-6L3.4 9.3l6-.8z"/></svg>';
      return `
        <div class="celeb-card ${isBirthday ? 'celeb-birthday' : 'celeb-anniversary'}">
          <div class="celeb-icon">${icon}</div>
          <div class="celeb-name">${escapeHtml(celeb.name)}</div>
          <div class="celeb-date">${escapeHtml(celeb.date)}</div>
        </div>
      `;
    }).join('');
  }
}

function renderEOI(){
  const track = document.getElementById('growthTrack');
  track.innerHTML = growthTrack.map((g,i)=>{
    const clickable = eoiRoles[g.role] ? `data-role="${escapeHtml(g.role)}"` : '';
    const active = (g.role === currentEOIRole) ? 'active' : '';
    const cursor = eoiRoles[g.role] ? 'cursor:pointer;' : 'cursor:default;opacity:0.85;';
    return `<div class="growth-pill ${active}" ${clickable} style="background:${escapeHtml(g.color)};${cursor}">
      <div class="role-name">${escapeHtml(g.role)}</div>
    </div>`;
  }).join('');

  renderEOIRequirements();
}

function renderEOIRequirements(){
  const roleInfo = eoiRoles[currentEOIRole];
  const reqBox = document.getElementById('eoiRequirements');
  if(!roleInfo){ reqBox.innerHTML = ''; return; }
  reqBox.innerHTML = `
    <div class="eoi-req-card">
      <div class="eoi-req-title">What it takes: ${escapeHtml(roleInfo.from)} → ${currentEOIRole}</div>
      <ul>${roleInfo.requirements.map(r=>`<li>${r}</li>`).join('')}</ul>
    </div>
  `;
  const checklist = document.getElementById('eoiReqChecklist');
  checklist.innerHTML = roleInfo.requirements.map((r,i)=>`
    <div class="checklist-item" data-reqidx="${i}">
      <input type="checkbox">
      <span>${r}</span>
    </div>
  `).join('');
}

function renderEOISubmissions(){
  const container = document.getElementById('eoiSubmissionsContainer');
  if(!container) return;
  if(eoiSubmissions.length === 0){
    container.innerHTML = '<div style="text-align:center;color:var(--text-secondary);padding:20px;font-size:12px;">No submissions yet</div>';
    return;
  }
  const sorted = [...eoiSubmissions].sort((a,b)=> b.timestamp - a.timestamp);
  container.innerHTML = sorted.map(sub => {
    const date = new Date(sub.timestamp).toLocaleDateString('en-US', {month:'short', day:'numeric', year:'numeric'});
    const metReqsHtml = sub.metRequirements && sub.metRequirements.length
      ? `<div class="eoi-sub-detail"><b>Meets:</b> ${sub.metRequirements.map(escapeHtml).join(', ')}</div>` : '';
    const extras = [
      sub.timeInRole ? `<b>Time in role:</b> ${escapeHtml(sub.timeInRole)}` : '',
      sub.growthArea ? `<b>Growth area:</b> ${escapeHtml(sub.growthArea)}` : '',
      sub.availability ? `<b>Availability:</b> ${escapeHtml(sub.availability)}` : '',
      sub.leader ? `<b>Wants to talk to:</b> ${escapeHtml(sub.leader)}` : '',
      sub.comments ? `<b>Comments:</b> ${escapeHtml(sub.comments)}` : ''
    ].filter(Boolean).map(t=>`<div class="eoi-sub-detail">${t}</div>`).join('');
    return `
      <div class="eoi-submission" data-id="${escapeHtml(sub.id)}">
        <div class="eoi-sub-top">
          <span class="eoi-sub-name">${escapeHtml(sub.name)} <span style="font-weight:400;color:var(--text-secondary);">(${escapeHtml(String(sub.section || '').toUpperCase())})</span></span>
          <span class="eoi-sub-date">${date} <button class="eoi-delete-btn" aria-label="Delete this form" data-id="${escapeHtml(sub.id)}" style="background:none;border:none;color:var(--cfa-red);cursor:pointer;font-weight:700;margin-left:8px;"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button></span>
        </div>
        <div class="eoi-sub-role">${escapeHtml(sub.currentRole)} → ${escapeHtml(sub.targetRole)}</div>
        <div class="eoi-sub-detail"><b>Why:</b> ${escapeHtml(sub.why)}</div>
        ${metReqsHtml}
        ${extras}
      </div>
    `;
  }).join('');
}

document.getElementById('eoiSubmissionsContainer') && document.getElementById('eoiSubmissionsContainer').addEventListener('click', async (e)=>{
  const btn = e.target.closest('.eoi-delete-btn');
  if(!btn) return;
  const sub = eoiSubmissions.find(s => s.id === btn.dataset.id);
  if(!(await hubConfirm({title: `Delete ${sub && sub.name ? sub.name + '’s' : 'this'} expression of interest?`, body: 'It can’t be undone.', ok: 'Delete', danger: true}))) return;
  eoiSubmissions = eoiSubmissions.filter(s => s.id !== btn.dataset.id);
  await saveState();
  renderEOISubmissions();
});

document.getElementById('growthTrack').addEventListener('click', (e)=>{
  const pill = e.target.closest('.growth-pill');
  if(!pill || !pill.dataset.role) return;
  currentEOIRole = pill.dataset.role;
  renderEOI();
  document.getElementById('eoiPanel').style.display = 'block';
  document.getElementById('eoiPanel').scrollIntoView({behavior:'smooth', block:'nearest'});
});

document.getElementById('btnCloseEOI').addEventListener('click', ()=>{
  document.getElementById('eoiPanel').style.display = 'none';
});

document.getElementById('eoiReqChecklist').addEventListener('click', (e)=>{
  const row = e.target.closest('.checklist-item');
  if(!row) return;
  row.classList.toggle('checked');
  const cb = row.querySelector('input[type="checkbox"]');
  cb.checked = !cb.checked;
});

document.getElementById('eoiForm').addEventListener('submit', async (e)=>{
  e.preventDefault();
  const section = document.querySelector('input[name="eoiSection"]:checked').value;
  const metReqs = [...document.querySelectorAll('#eoiReqChecklist input:checked')].map(cb=>{
    return cb.closest('.checklist-item').querySelector('span').textContent;
  });
  const submission = {
    id: 'eoi' + Date.now(),
    timestamp: Date.now(),
    name: document.getElementById('eoiName').value,
    section,
    currentRole: document.getElementById('eoiCurrentRole').value,
    targetRole: currentEOIRole,
    timeInRole: document.getElementById('eoiTimeInRole').value,
    metRequirements: metReqs,
    why: document.getElementById('eoiWhy').value,
    growthArea: document.getElementById('eoiGrowthArea').value,
    availability: document.getElementById('eoiAvailability').value,
    leader: document.getElementById('eoiLeader').value,
    comments: document.getElementById('eoiComments').value
  };
  eoiSubmissions.push(submission);
  await saveState();
  document.getElementById('eoiForm').reset();
  renderEOIRequirements();
  document.getElementById('eoiPanel').style.display = 'none';
  showToast('Expression of Interest submitted');
});

function renderHomeQuote(){
  const quote = homeQuoteCurrent();
  const box = document.getElementById('homeQuoteBox');
  // The opening mark is drawn big in red by the stylesheet; the words stand alone.
  document.getElementById('homeQuote').textContent = quote.text;
  // The kitchen's Spanish, under the English and marked as a translation;
  // it shows only while Home is on the kitchen's side (right-now.js sets
  // is-boh on the box).
  const es = document.getElementById('homeQuoteEs');
  if(es){
    es.textContent = quote.es || '';
    if(quote.es){ const t = document.createElement('small'); t.textContent = 'Traducción'; es.appendChild(t); }
  }
  document.getElementById('homeQuoteAuthor').textContent = quote.author;
  document.getElementById('homeQuoteSource').textContent = quote.source;
  box.classList.remove('is-short', 'is-long');
  const size = homeQuoteSize(quote.text);
  if(size) box.classList.add(size);
  box.setAttribute('aria-label', '\u201c' + quote.text + '\u201d ' + quote.author + ', ' + quote.source + '. Tap for another quote.');
}

document.getElementById('homeQuoteBox').addEventListener('click', ()=>{
  homeQuoteNext();
  renderHomeQuote();
});

function renderHomeScoreboard(){
  const hour = new Date().getHours();
  let greeting = '';
  // The Right Now card adds the name (right-now.js rnGreet).
  if(hour < 12) greeting = 'Good morning';
  else if(hour < 17) greeting = 'Good afternoon';
  else greeting = 'Good evening';
  
  document.getElementById('homeGreeting').textContent = greeting + '.';
  const dateEl = document.getElementById('homeDate');
  if(dateEl) dateEl.textContent = formatVerboseDate(today);
  renderHomeQuote();
  if(typeof renderRightNow === 'function') renderRightNow();
  // Vision, Mission and Values and the Monthly Leadership Wins are no longer drawn
  // here (Tim, Nov 18 2026): Home is the welcome and the Right Now card. homeData
  // keeps them, edited in Manage.
}

