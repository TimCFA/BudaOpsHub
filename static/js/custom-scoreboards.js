// ===== CUSTOM SCOREBOARDS (admin-configurable trackers) =====
// Generic dashboard builder: each item is a title + optional notes + a flexible
// list of label/value metric pairs, all admin-entered from Manage. Not tied to
// waste, safe counts, or any other hardcoded feature — for one-off trackers
// that don't (yet) warrant dedicated code. Reuses existing .gx-metric-card
// styling so no new CSS is needed.
let scoreboardItems = []; // persisted: [{icon, title, notes, metrics: [{label, value}]}]

function renderCustomScoreboards(){
  const container = document.getElementById('customScoreboardContainer');
  if(!container) return;
  if(scoreboardItems.length === 0){
    container.innerHTML = '<div style="text-align:center;color:var(--text-secondary);padding:16px;font-size:12px;">No custom scoreboards yet. Add one in Manage → Scoreboards.</div>';
    return;
  }
  container.innerHTML = scoreboardItems.map(item => `
    <div class="standup-card">
      <h3>${item.icon ? escapeHtml(item.icon) + ' ' : ''}${escapeHtml(item.title || 'Untitled')}</h3>
      ${(item.metrics && item.metrics.length) ? `
        <div class="gx-metrics-grid">
          ${item.metrics.map(m => `
            <div class="gx-metric-card">
              <div class="gx-metric-value">${escapeHtml(m.value || '—')}</div>
              <div class="gx-metric-label">${escapeHtml(m.label || '')}</div>
            </div>
          `).join('')}
        </div>
      ` : ''}
      ${item.notes ? `<p style="font-size:13px;color:var(--text-primary);line-height:1.6;white-space:pre-wrap;margin:${(item.metrics && item.metrics.length) ? '14px' : '0'} 0 0;">${escapeHtml(item.notes)}</p>` : ''}
    </div>
  `).join('');
}

// Manage edits a copy (sbDraft) that is saved as you go: 1.5 s after the
// last keystroke, when a field is left, and after adding or removing a
// scoreboard or a metric (Tim, Oct 2026). A redraw from another device's
// changes waits while the copy has typing not yet saved, or a field here has
// the cursor; opening Manage starts fresh.
let sbDraft = [];
let sbDraftDirty = false;
let sbTimer = null;

async function sbCommit(){
  clearTimeout(sbTimer);
  scoreboardItems = JSON.parse(JSON.stringify(sbDraft));
  sbDraftDirty = false;
  await saveState();
  renderCustomScoreboards();
  if(typeof mvSavedNote === 'function') mvSavedNote(document.getElementById('scoreboardManageList'));
}

function renderScoreboardManage(opening){
  const list = document.getElementById('scoreboardManageList');
  if(!list) return;
  if(!opening && list.contains(document.activeElement)) return;
  if(opening || !sbDraftDirty){ sbDraft = JSON.parse(JSON.stringify(scoreboardItems)); sbDraftDirty = false; }
  if(sbDraft.length === 0){
    list.innerHTML = '<div style="text-align:center;color:var(--text-secondary);padding:16px;font-size:12px;">No scoreboards yet. Add one below.</div>';
    return;
  }
  list.innerHTML = sbDraft.map((item, i) => `
    <div style="background:var(--cfa-light);border:1px solid var(--border);border-radius:var(--radius);padding:14px;margin-bottom:12px;">
      <div style="display:flex;gap:8px;margin-bottom:8px;">
        <input type="text" value="${escapeHtml(item.icon || '')}" placeholder="Icon" style="width:50px;padding:8px;border:1px solid var(--border);border-radius:6px;text-align:center;font-family:var(--font-ui);" data-sb-field="icon" data-idx="${i}">
        <input type="text" value="${escapeHtml(item.title || '')}" placeholder="Title" style="flex:1;padding:8px;border:1px solid var(--border);border-radius:6px;font-family:var(--font-ui);font-size:12px;" data-sb-field="title" data-idx="${i}">
        <button data-sb-delete-item="${i}" aria-label="Remove this scoreboard" style="background:none;border:none;color:var(--cfa-red);cursor:pointer;font-weight:bold;"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <textarea placeholder="Notes / description (optional)" style="width:100%;padding:8px;border:1px solid var(--border);border-radius:6px;font-family:var(--font-ui);font-size:12px;resize:vertical;min-height:50px;margin-bottom:10px;" data-sb-field="notes" data-idx="${i}">${escapeHtml(item.notes || '')}</textarea>
      <div style="font-size:10px;text-transform:uppercase;color:var(--text-secondary);font-weight:600;margin-bottom:6px;letter-spacing:0.04em;">Metrics</div>
      <div>
        ${(item.metrics || []).map((m, mi) => `
          <div style="display:flex;gap:6px;margin-bottom:6px;">
            <input type="text" value="${escapeHtml(m.label || '')}" placeholder="Label" style="flex:1;padding:6px;border:1px solid var(--border);border-radius:4px;font-family:var(--font-ui);font-size:11px;" data-sb-metric-field="label" data-idx="${i}" data-midx="${mi}">
            <input type="text" value="${escapeHtml(m.value || '')}" placeholder="Value" style="flex:1;padding:6px;border:1px solid var(--border);border-radius:4px;font-family:var(--font-ui);font-size:11px;" data-sb-metric-field="value" data-idx="${i}" data-midx="${mi}">
            <button data-sb-delete-metric="${i}" aria-label="Remove this metric" data-midx="${mi}" style="background:none;border:none;color:var(--cfa-red);cursor:pointer;font-weight:bold;"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </div>
        `).join('')}
      </div>
      <button data-sb-add-metric="${i}" class="btn btn-secondary" style="width:auto;padding:6px 10px;font-size:10px;margin-top:4px;">+ Add a metric</button>
    </div>
  `).join('');
}

// Typing into a field just mutates the array in place — no re-render on every
// keystroke, so focus never gets lost mid-edit (unlike a full re-render pattern).
document.getElementById('scoreboardManageList').addEventListener('input', (e)=>{
  const idx = e.target.dataset.idx;
  if(e.target.matches('[data-sb-field]')){
    sbDraft[idx][e.target.dataset.sbField] = e.target.value;
    sbDraftDirty = true;
  }
  if(e.target.matches('[data-sb-metric-field]')){
    const midx = e.target.dataset.midx;
    sbDraft[idx].metrics[midx][e.target.dataset.sbMetricField] = e.target.value;
    sbDraftDirty = true;
  }
  if(sbDraftDirty){ clearTimeout(sbTimer); sbTimer = setTimeout(sbCommit, 1500); }
});
document.getElementById('scoreboardManageList').addEventListener('change', ()=>{ if(sbDraftDirty) sbCommit(); });

document.getElementById('scoreboardManageList').addEventListener('click', async (e)=>{
  const delItem = e.target.closest('[data-sb-delete-item]');
  if(delItem){
    const item = sbDraft[delItem.dataset.sbDeleteItem];
    if(!(await hubConfirm({title: `Delete “${(item && item.title) || 'Untitled'}”?`, body: 'This scoreboard goes for good. It can’t be undone.', ok: 'Delete', danger: true}))) return;
    sbDraft.splice(delItem.dataset.sbDeleteItem, 1);
    sbDraftDirty = true;
    renderScoreboardManage();
    sbCommit();
    return;
  }
  const delMetric = e.target.closest('[data-sb-delete-metric]');
  if(delMetric){
    const idx = delMetric.dataset.sbDeleteMetric;
    const midx = delMetric.dataset.midx;
    sbDraft[idx].metrics.splice(midx, 1);
    sbDraftDirty = true;
    renderScoreboardManage();
    sbCommit();
    return;
  }
  const addMetric = e.target.closest('[data-sb-add-metric]');
  if(addMetric){
    const idx = addMetric.dataset.sbAddMetric;
    if(!sbDraft[idx].metrics) sbDraft[idx].metrics = [];
    sbDraft[idx].metrics.push({label: '', value: ''});
    sbDraftDirty = true;
    renderScoreboardManage();
    sbCommit();
    return;
  }
});

document.getElementById('btnAddScoreboardItem').addEventListener('click', ()=>{
  sbDraft.push({icon: '', title: 'New scoreboard', notes: '', metrics: []});
  sbDraftDirty = true;
  renderScoreboardManage();
  sbCommit();
});
