// ===== A TRIAL AS ONE PATH (Tim, Dec 23 2026) =====
// "When someone goes into a trial there should be a button a director can push
// to open up a checklist of pre-work ... completing the actual evaluation in
// operations hub." Of two mock-ups he picked A, "One path on the trial page".
//
// The four stages on a person's trial (trials.js draws the page and the board
// round them; trials_api.py has every rule, trial_prep.py the lists and areas):
//   Getting ready  the pre-work, resources and touchpoints. Day 1 waits for it.
//                  Passwords and keys are the Admin Team's to tick: a tick
//                  only, nothing is ever typed there.
//   Trial          the playbook's items, as before (a Team Member's 30 days
//                  are their plan on New Hires).
//   Evaluation     booked, both sides' pre-work, then the areas scored on the
//                  PEA scale beside what the hub and the leaders already know.
//   Decision       certify, extend or not yet (directors). Certify sends the
//                  Certification Review, so the Admin Team's steps start.
// The person sees their own path: what they need, their dates, their own
// rating, then their result. Scores half given are kept on the device
// (trpDrafts) until they are sent. A kitchen Team Member's own page carries
// its Spanish (trpEs); the leaders' pages are English only.

const TRP_KEY = 'trPathDrafts';
const TRP_STAGES = [['ready', 'Getting ready'], ['trial', 'Trial'], ['evaluation', 'Evaluation'], ['decision', 'Decision']];
let trStage = '';           // the stage tapped on the open trial ('' = where it stands)
let trpScoring = '';        // a trial whose areas were opened before its evaluation day

// ----- what's half done, on this device -----
let trpDraftsMem = null;
function trpDrafts(){
  if(!trpDraftsMem) try{ trpDraftsMem = JSON.parse(localStorage.getItem(TRP_KEY) || '{}') || {}; }catch(e){ trpDraftsMem = {}; }
  return trpDraftsMem;
}
function trpDraft(id, part){
  const d = trpDrafts(), k = `${part}:${id}`;
  if(!d[k]) d[k] = {scores: {}, notes: {}};
  return d[k];
}
function trpKeep(){ try{ localStorage.setItem(TRP_KEY, JSON.stringify(trpDrafts())); }catch(e){ /* private mode: this visit only */ } }
function trpDrop(id, part){ delete trpDrafts()[`${part}:${id}`]; trpKeep(); }
function trpHasDraft(id, part){ const d = trpDrafts()[`${part}:${id}`]; return !!(d && (Object.keys(d.scores).length || Object.keys(d.notes).length)); }

// ----- the parts -----
function trpAreas(t){ return (trData.areas || {})[t.kind] || []; }
function trpTime(hm){
  const m = /^(\d\d):(\d\d)$/.exec(hm || '');
  return m ? `${(+m[1] % 12) || 12}:${m[2]} ${+m[1] < 12 ? 'AM' : 'PM'}` : '';
}
function trpWhen(b){ return b && b.date ? trDate(b.date, true) + (b.time ? ` · ${trpTime(b.time)}` : '') : ''; }
// Days from the store's today to a date (negative once it's past).
function trpDaysTo(iso){
  const a = new Date((trData && trData.today || today) + 'T12:00:00'), b = new Date(String(iso) + 'T12:00:00');
  return isNaN(b) ? null : Math.round((b - a) / 86400000);
}
function trpIn(iso){
  const n = trpDaysTo(iso);
  return n === null ? '' : n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : `${trPlural(-n, 'day')} ago`;
}
function trpScore(n){ return n === null || n === undefined ? '' : String(Math.round(n * 10) / 10); }
function trpAverage(t, scores){
  const got = trpAreas(t).map(a => scores[a.id]).filter(Boolean);
  return got.length && got.length === trpAreas(t).length ? got.reduce((s, x) => s + x, 0) / got.length : null;
}
// The kitchen's Spanish on someone's own trial, never on a leader's page.
function trpEs(en, ...args){
  if(typeof rnOpeningSide !== 'function' || rnOpeningSide() !== 'boh' || typeof esText !== 'function') return '';
  const s = esText(en, ...args);
  return s ? `<span class="trp-es" lang="es">${trEsc(s)}</span>` : '';
}
function trpTick(done, bad){ return `<span class="tr-tick${done ? ' is-done' : bad ? ' is-late' : ''}">${done ? trSvg('check', 16) : ''}</span>`; }
const TRP_HUB = '<span class="trp-hub">Hub checks</span>';
function trpRow(done, title, meta, end, cls){
  return `<div class="trp-row${cls ? ' ' + cls : ''}">${trpTick(done)}<span class="tr-grow"><span class="tr-it">${title}</span>${meta ? `<span class="tr-it-meta">${meta}</span>` : ''}</span>${end || ''}</div>`;
}
function trpAct(label, attrs){ return `<button type="button" class="trp-act${/^(Undo|Change)$/.test(label) ? ' is-quiet' : ''}" ${attrs}>${trEsc(label)}</button>`; }

// ----- where everyone is, for the board -----
// 'need' (a decision, items behind, someone to watch), 'ready', 'eval', 'trial'.
const TRP_GROUPS = [['need', 'Needs someone'], ['eval', 'Evaluation'], ['ready', 'Getting ready'], ['trial', 'In a trial']];
function trpGroup(t){
  if(!t.begun || t.status === 'soon') return 'ready';
  if(t.stage === 'decision' || t.day >= t.length) return 'need';
  if(t.stage === 'evaluation') return 'eval';
  return t.ready || t.behind.length ? 'need' : 'trial';
}
function trpPill(t){
  const pill = (cls, s) => `<span class="tr-pill is-${cls}">${trEsc(s)}</span>`;
  if(t.decision) return '';
  if(!t.begun) return t.prepDone === t.prep.length ? pill('good', 'Ready to begin') : pill('quiet', `${t.prepDone} of ${t.prep.length} ready`);
  if(t.stage === 'decision') return t.own ? '' : pill('bad', 'Decision due');
  if(t.stage === 'evaluation' && t.needsEval){
    if(!t.evaluation) return pill('bad', 'Book the evaluation');
    const n = trpDaysTo(t.evaluation.date);
    return n < 0 ? pill('bad', 'Finish the evaluation') : pill('quiet', n === 0 ? 'Today' : trDate(t.evaluation.date, true));
  }
  return '';
}

// ----- the strip of four -----
function trpStageOf(t){ return trStage || t.stage; }
function trpStripHtml(t, es){
  const at = t.decision ? 4 : TRP_STAGES.findIndex(s => s[0] === t.stage), on = trpStageOf(t);
  return `<div class="trp-strip" role="group" aria-label="The four stages">${TRP_STAGES.map(([k, l], i) => {
    const done = i < at;
    return `<button type="button" class="trp-st${k === on ? ' is-on' : done ? ' is-done' : ''}${i === at && k !== on ? ' is-here' : ''}" data-trp-stage="${k}" aria-pressed="${k === on}">${done ? trSvg('check', 14) : ''}<span>${l}${es ? trpEs(l) : ''}</span></button>`;
  }).join('')}</div>`;
}

// ----- 1. Getting ready -----
function trpPrepMeta(p){
  if(p.how === 'coach') return p.done ? p.note : p.about;
  if(p.done && p.date) return trpWhen(p) + (p.by ? ` · set by ${trBy(p.by)}` : '');
  if(p.done) return `${trBy(p.by) === 'you' ? 'You' : trBy(p.by)}, ${trWhen(p.at)}`;
  return p.about;
}
function trpPrepAct(t, p){
  const may = trData.may || {};
  if(t.begun || !may.mark || t.own) return '';
  if(trOutbox().some(e => e.data && e.data.trial === t.id && e.data.item === p.id)) return '<span class="trp-hub">Sending…</span>';
  if(p.how === 'coach') return may.coach ? trpAct(p.done ? 'Change' : 'Pick', 'data-tr-coach') : '';
  if(p.how === 'eval') return trpAct(p.done ? 'Change' : 'Book', 'data-trp-book="eval"');
  if(p.who === 'admin' && !may.access) return '<span class="trp-hub">Admin Team</span>';
  if(p.how === 'book') return trpAct(p.done ? 'Change' : 'Book', `data-trp-book="${trEsc(p.id)}"`);
  return trpAct(p.done ? 'Undo' : 'Done', `data-trp-tick="${trEsc(p.id)}"`);
}
function trpListWords(list){
  const w = list.map(p => p.label);
  return w.length > 3 ? `${w.slice(0, 2).join(', ')} and ${w.length - 2} more` : w.length > 1 ? `${w.slice(0, -1).join(', ')} and ${w[w.length - 1]}` : w[0] || '';
}
function trpReadyHtml(t){
  const may = trData.may || {}, left = t.prep.filter(p => !p.done), all = !left.length;
  if(!t.prep.length) return `${trBanner('navy', 'Getting ready', t.begun && t.day >= 1 ? 'Already under way' : `Day 1 is ${trDate(t.start, true)}`, t.begun && t.day >= 1 ? 'This trial had begun before its pre-work was kept here' : '')}`;
  const banner = t.begun ? trBanner('ok', 'Getting ready', 'All set', t.day >= 1 ? `Day 1 was ${trDate(t.start, true)}` : `Day 1 is ${trDate(t.start, true)}`)
    : trBanner(all ? 'ok' : 'navy', `Before Day 1 · ${trDate(t.start, true)}`, all ? 'Everything is ready' : `${t.prepDone} of ${t.prep.length} ready`, all ? (may.start ? 'Begin when you are' : `${trData.director || 'A director'} begins it`) : `Left: ${trpListWords(left)}`);
  const group = (g, label) => {
    const rows = t.prep.filter(p => p.group === g);
    return rows.length ? `<section class="tr-card"><h3 class="tr-eyebrow">${label} <span class="tr-count">${rows.filter(p => p.done).length} of ${rows.length}</span></h3>${rows.map(p => trpRow(p.done, trEsc(p.label), trEsc(trpPrepMeta(p)), trpPrepAct(t, p))).join('')}</section>` : '';
  };
  return `${banner}<div class="trp-two">${group('resources', 'Resources')}${group('touch', 'Touchpoints')}</div>
    ${!t.begun && may.start && !t.own ? `<button type="button" class="tr-btn" data-trp-begin ${all && !trPending(t.id) ? '' : 'disabled'}>${all ? `Begin ${trEsc(trFirst(t.name))}’s trial` : `Begin when all ${t.prep.length} are ready`}</button>` : ''}`;
}

// ----- 3. The evaluation -----
function trpFacts(t){ return t.facts || {}; }
function trpPeasSaid(t){ const f = trpFacts(t); return f.peas ? `${f.crushing} of ${trPlural(f.peas, 'position')}` : 'No PEA ratings in the hub yet'; }
function trpPeasGreen(t){ const f = trpFacts(t); return !!f.peas && f.crushing === f.peas; }

// What the hub and the leaders already know, beside the areas.
function trpKnowsHtml(t){
  const f = trpFacts(t), self = t.eval.self, tiles = [];
  if(t.total) tiles.push([t.done, t.total, 'Items signed off']);
  (t.numbers || []).slice(0, 2).forEach(n => tiles.push([n.n, n.of, n.label]));
  if(f.peas) tiles.push([f.crushing, f.peas, 'Positions Crushing It']);
  if(self && self.score) tiles.push([trpScore(self.score), 0, 'Their own rating']);
  const seen = t.items.filter(r => r.note).sort((a, b) => b.at - a.at).slice(0, 6);
  const quote = (who, text) => `<p class="trp-saw"><b>${trEsc(who)}</b> ${trEsc(text)}</p>`;
  const saw = (t.eval.coachNote && t.eval.coachNote.note ? quote(`${trFirst(t.eval.coachNote.by)}, for the evaluation.`, t.eval.coachNote.note) : '')
    + (self && self.note ? quote(`${trFirst(t.name)}, about themselves.`, self.note) : '')
    + seen.map(r => { const it = trItem(t.kind, r.id); return quote(`${r.by === 'Carried over' ? 'Earlier' : trFirst(r.by)}, ${it ? it.title : ''}.`, r.note); }).join('');
  const past = (t.evals || []).filter(x => x.score);
  return `${tiles.length ? `<section class="tr-card"><h3 class="tr-eyebrow">What the hub knows</h3><div class="tr-tiles">${tiles.map(([n, of, l]) => `<div class="tr-tile"><b>${trEsc(n)}${of ? ` <small>/ ${of}</small>` : ''}</b><span class="tr-tile-l">${trEsc(l)}</span></div>`).join('')}</div></section>` : ''}
    ${saw ? `<section class="tr-card"><h3 class="tr-eyebrow">What leaders saw</h3><div class="trp-saws">${saw}</div></section>` : ''}
    ${past.length ? `<section class="tr-card tr-pad"><p class="tr-quiet">Earlier evaluation${past.length > 1 ? 's' : ''}: ${past.map(x => `${trpScore(x.score)}${x.date ? `, ${trEsc(trDate(x.date))}` : ''}`).join(' · ')}</p></section>` : ''}`;
}
function trpChoices(sel, attrs, es){
  return `<div class="trp-pick" role="radiogroup">${[1, 2, 3].map(g => `<button type="button" role="radio" aria-checked="${sel === g}" class="trp-g g${g}${sel === g ? ' is-sel' : ''}" ${attrs}="${g}">${trEsc((trData.grades || {})[g] || g)}${es ? trpEs((trData.grades || {})[g]) : ''}</button>`).join('')}</div>`;
}
function trpScoresOf(t){
  const d = trpDraft(t.id, 'ev');
  return {scores: {...t.eval.scores, ...d.scores}, notes: {...t.eval.notes, ...d.notes}};
}
function trpAreasHtml(t){
  const cur = trpScoresOf(t), areas = trpAreas(t), self = t.eval.self, n = areas.filter(a => cur.scores[a.id]).length;
  return `<section class="tr-card"><h3 class="tr-eyebrow">The evaluation <span class="tr-count">${n} of ${areas.length}</span></h3>${areas.map(a => {
    const g = cur.scores[a.id] || 0, mine = self && self.scores[a.id];
    return `<div class="trp-area"><span class="trp-area-t">${trEsc(a.title)}</span><span class="tr-it-meta">${trEsc(a.about)}</span>
      ${trpChoices(g, `data-trp-area="${a.id}" data-trp-g`)}
      ${mine ? `<span class="tr-it-meta">${trEsc(trFirst(t.name))} said: ${trEsc(trData.grades[mine])}</span>` : ''}
      ${g ? `<textarea class="trp-in" rows="${g === 3 ? 1 : 2}" maxlength="400" data-trp-f="note:${a.id}" aria-label="${trEsc(a.title)}: what you saw" placeholder="${g === 1 ? 'What was missing' : 'What you saw, in a line'}">${trEsc(cur.notes[a.id] || '')}</textarea>` : ''}</div>`;
  }).join('')}</section>`;
}
function trpResultHtml(t){
  const cur = trpScoresOf(t), avg = trpAverage(t, cur.scores), pass = trData.pass || 2.5, left = trpAreas(t).filter(a => !cur.scores[a.id]).length;
  const changed = trpHasDraft(t.id, 'ev'), some = Object.keys(cur.scores).length;
  const by = (t.eval.by || []).length ? `<p class="tr-quiet">Scored by ${trEsc(t.eval.by.join(' and '))}</p>` : '';
  return `<section class="tr-card tr-pad"><h3 class="tr-eyebrow trp-flat">Result so far</h3>
    ${avg !== null ? `<p class="trp-score${avg >= pass ? ' is-pass' : ''}"><b>${trpScore(avg)}</b> out of 3 · passes at ${pass}</p>` : `<p class="tr-quiet">${some ? `${trPlural(left, 'area')} left to score` : 'Score every area to see it'}</p>`}
    ${by}
    ${avg !== null ? `<button type="button" class="tr-btn" data-trp-score>${changed ? 'Save, then the decision' : 'Next: the decision'}</button>` : `<button type="button" class="tr-btn is-quiet" data-trp-score ${changed && some ? '' : 'disabled'}>Save so far</button>`}</section>`;
}
function trpEvalHtml(t){
  const b = t.eval.book, first = trEsc(trFirst(t.name)), days = b ? trpDaysTo(b.date) : null, may = trData.may || {};
  if(!t.begun) return trBanner('navy', 'Evaluation', b ? trpWhen(b) : 'Not booked yet', 'It opens once the trial has begun');
  const scored = t.eval.score !== null && t.eval.score !== undefined;
  const banner = scored ? trBanner('ok', b ? trpWhen(b) : 'Evaluation', 'The evaluation is done', `Scored by ${(t.eval.by || []).join(' and ')}`)
    : b ? trBanner(days < 0 ? 'bad' : 'navy', trpWhen(b), days < 0 ? `It was ${trpIn(b.date)}` : `Evaluation ${trpIn(b.date)}`, b.with ? `With ${b.with}` : '')
    : trBanner(t.stage === 'evaluation' ? 'bad' : 'navy', 'Evaluation', 'Not booked yet', `The trial ends ${trDate(t.ends, true)}`);
  const open = scored || trpScoring === t.id || trpHasDraft(t.id, 'ev') || Object.keys(t.eval.scores).length || (days !== null && days <= 0);
  const self = t.eval.self, note = t.eval.coachNote && t.eval.coachNote.note;
  const before = `<section class="tr-card"><h3 class="tr-eyebrow">Before it</h3>
      ${trpRow(!!self, `${first} rates themselves`, self ? `Sent ${trEsc(trWhen(self.at))}` : 'The same areas, waiting on their own trial page')}
      ${trpRow(!!note, 'Coach’s notes', note ? `${trEsc(trBy(t.eval.coachNote.by) === 'you' ? 'You' : trFirst(t.eval.coachNote.by))}, ${trEsc(trWhen(t.eval.coachNote.at))}` : `What ${t.coach ? trEsc(trFirst(t.coach)) : 'the coach'} saw over the trial`, scored ? '' : trpAct(note ? 'Change' : 'Write', 'data-trp-coachnote'))}
      ${t.total ? trpRow(t.done === t.total, 'Items signed off', `${t.done} of ${t.total}`, TRP_HUB) : ''}
      ${trpRow(trpPeasGreen(t), 'Every PEA Crushing It', trEsc(trpPeasSaid(t)), TRP_HUB)}</section>`;
  const book = scored ? '' : `<button type="button" class="tr-btn is-quiet" data-trp-book="eval">${b ? 'Change the time' : 'Book the evaluation'}</button>`;
  if(!open) return `${banner}${before}${book}<button type="button" class="tr-link" data-trp-scoring>Score it now</button>`;
  return `${banner}<div class="trp-split"><div>${trpAreasHtml(t)}</div><div class="trp-side">${trpResultHtml(t)}${before}${trpKnowsHtml(t)}${book}</div></div>`;
}

// ----- 4. The decision -----
function trpDecisionHtml(t){
  const may = trData.may || {}, first = trEsc(trFirst(t.name)), pass = trData.pass || 2.5, score = t.eval.score;
  const has = score !== null && score !== undefined, needs = t.needsEval, passed = has && score >= pass;
  if(t.decision){
    const c = t.decision.outcome === 'certify';
    return `${trBanner(c ? 'ok' : 'navy', `Decided ${trWhen(t.decision.at)}`, c ? 'Certified' : 'Not yet', t.decision.score ? `${trpScore(t.decision.score)} out of 3` : '')}
      ${trDecisionHtml(t)}
      ${t.decision.idp ? `<section class="tr-card tr-pad"><h3 class="tr-eyebrow trp-flat">Next steps (IDP)</h3><p class="trp-said">${trEsc(t.decision.idp)}</p></section>` : ''}
      ${c && t.decision.review ? '<p class="tr-quiet tr-center">The Certification Review went to the Admin Team: pay rate, message and approval.</p>' : ''}`;
  }
  if(!t.begun) return trBanner('navy', 'Decision', 'Still to come', 'After the trial and the evaluation');
  const self = t.eval.self && t.eval.self.score;
  const banner = has ? trBanner(passed ? 'ok' : 'navy', `Passes at ${pass} or better`, `${trpScore(score)} out of 3`, self ? `${trFirst(t.name)} rated themselves ${trpScore(self)}` : '')
    : trBanner('navy', `Day ${Math.max(1, Math.min(t.day, t.length))} of ${t.length}`, needs ? 'Finish the evaluation first' : 'Certify, extend or not yet', needs ? 'Certifying waits for it' : `${t.done} of ${t.total} signed off · ends ${trDate(t.ends, true)}`);
  const d = trpDraft(t.id, 'dec'), green = trpPeasGreen(t), peas = green || !!d.peas;
  const checks = needs ? `<section class="tr-card"><h3 class="tr-eyebrow">Ready to certify?</h3>
      ${trpRow(passed, `Score ${pass} or better`, has ? trpScore(score) : 'Not scored yet', TRP_HUB)}
      ${trpRow(peas, 'Every PEA Crushing It', d.peas && !green ? 'You said so' : trEsc(trpPeasSaid(t)), green ? TRP_HUB : may.decide ? trpAct(d.peas ? 'Undo' : 'Yes', 'data-trp-check="peas"') : '')}
      ${trpRow(!!d.pathway, 'Pathway finished', d.pathway ? 'You ticked it' : 'Look in Pathway', may.decide ? trpAct(d.pathway ? 'Undo' : 'Done', 'data-trp-check="pathway"') : '')}
      ${t.total ? trpRow(t.done === t.total, 'All items signed off', `${t.done} of ${t.total}`, TRP_HUB) : ''}</section>` : '';
  if(!may.decide) return `${banner}${checks}<p class="tr-quiet tr-center">A director makes the decision.</p>`;
  const out = d.outcome || '', label = trBook(t.kind).label;
  const go = out === 'certify' ? `Certify ${first}` : out === 'extend' ? 'Extend two weeks' : out ? 'Close it as not yet' : 'Pick one';
  return `${banner}<div class="trp-two"><div>${checks}</div><div>
      <section class="tr-card tr-pad"><h3 class="tr-eyebrow trp-flat">Next steps for ${first} (IDP)</h3>
        <textarea class="trp-in" rows="3" maxlength="800" data-trp-f="idp" placeholder="What to work on next. ${first} sees this.">${trEsc(d.idp || '')}</textarea></section>
      <section class="tr-card tr-pad"><h3 class="tr-eyebrow trp-flat">Your decision</h3>
        <div class="trp-outs" role="radiogroup">${[['certify', 'Certify'], ['extend', 'Extend two weeks'], ['notyet', 'Not yet']].map(([k, l]) => `<button type="button" role="radio" aria-checked="${out === k}" class="trp-out${out === k ? ' is-sel' : ''}" data-trp-out="${k}">${l}</button>`).join('')}</div>
        <p class="tr-quiet">${out === 'certify' ? (needs ? `Certify as ${trEsc(label)}. It sends the Certification Review for you, and the Admin Team gets the pay rate, message and approval steps.` : `Certify as ${trEsc(label)}. It closes the trial and keeps the record.`)
          : out === 'extend' ? 'Two more weeks, then another evaluation.' : out === 'notyet' ? 'Closes the trial. Everything is kept for next time.' : 'Certify, extend or not yet.'}</p>
        <textarea class="trp-in" rows="2" maxlength="400" data-trp-f="why" placeholder="${out === 'certify' || !out ? 'Anything to add (leaders only)' : 'Why, in a sentence or two (leaders only)'}">${trEsc(d.why || '')}</textarea></section>
    </div></div>
    <button type="button" class="tr-btn" data-trp-decide ${out && !trPending(t.id) ? '' : 'disabled'}>${go}</button>`;
}
// What stops the decision, in words, or ''.
function trpDecideStops(t, d){
  if(d.outcome !== 'certify') return (d.why || '').trim() ? '' : 'Say why, in a sentence or two.';
  if(!t.needsEval) return '';
  if(t.eval.score === null || t.eval.score === undefined) return 'Finish the evaluation first.';
  if(t.eval.score < (trData.pass || 2.5)) return `The evaluation came to ${trpScore(t.eval.score)}. It passes at ${trData.pass || 2.5}.`;
  if(!trpPeasGreen(t) && !d.peas) return 'Every PEA has to be Crushing It first.';
  if(!d.pathway) return 'Tick Pathway finished first.';
  return (d.idp || '').trim() ? '' : 'Write their next steps (IDP) first.';
}

// ----- the person's own path -----
function trpDatesHtml(t){
  const dates = [{date: t.start, label: 'Day 1', meta: '', es: 'Day 1'}]
    .concat(t.prep.filter(p => p.how === 'book' && p.date).map(p => ({date: p.date, label: p.label.replace(/ booked$/, ''), meta: trpTime(p.time)})))
    .concat(t.eval.book ? [{date: t.eval.book.date, label: 'Your evaluation', es: 'Your evaluation', meta: [trpTime(t.eval.book.time), t.eval.book.with ? `with ${t.eval.book.with}` : ''].filter(Boolean).join(' ')}] : [])
    .sort((a, b) => a.date < b.date ? -1 : 1);
  return `<section class="tr-card"><h3 class="tr-eyebrow"><span>Dates to know${trpEs('Dates to know')}</span></h3>${dates.map(d => {
    const at = new Date(d.date + 'T12:00:00');
    return `<div class="tr-ms${trpDaysTo(d.date) < 0 ? ' is-done' : ''}"><span class="tr-ms-day"><b>${at.getDate()}</b><span>${trEsc(at.toLocaleDateString('en-US', {month: 'short'}).toUpperCase())}</span></span><span class="tr-grow"><span class="tr-it">${trEsc(d.label)}${d.es ? trpEs(d.es) : ''}</span>${d.meta ? `<span class="tr-it-meta">${trEsc(d.meta)}</span>` : ''}</span></div>`;
  }).join('')}</section>`;
}
function trpOwnReadyHtml(t){
  const left = t.prep.length - t.prepDone, coach = t.coach ? trFirst(t.coach) : 'Your coach', res = t.prep.filter(p => p.group === 'resources');
  const banner = t.begun ? trBanner('ok', 'Getting ready', t.day >= 1 ? 'You’re under way' : 'You’re ready', t.day >= 1 ? '' : `Day 1 is ${trDate(t.start, true)}`)
    : trBanner('navy', `Starts ${trDate(t.start, true)}`, left ? 'You’re almost ready' : 'You’re ready', left ? `${coach} is getting ${left === 1 ? 'one more thing' : left + ' things'} set up` : 'See you on Day 1');
  return `${banner}${res.length ? `<section class="tr-card"><h3 class="tr-eyebrow"><span>What you’ll need${trpEs('What you’ll need')}</span></h3>${res.map(p => trpRow(p.done, trEsc(p.label), p.done ? `Ready${trpEs('Ready')}` : `On its way${trpEs('On its way')}`)).join('')}</section>` : ''}${trpDatesHtml(t)}`;
}
function trpOwnEvalHtml(t){
  const b = t.eval.book, self = t.eval.self, d = trpDraft(t.id, 'self'), areas = trpAreas(t), change = trpScoring === t.id;
  if(t.decision) return trpOwnResultHtml(t);
  const banner = trBanner('navy', b ? trpWhen(b) : 'Your evaluation', b ? `Your evaluation is ${trpIn(b.date)}` : 'Not booked yet', b && b.with ? `With ${b.with}` : '');
  if(!t.begun) return banner;
  if(self && !change) return `${banner}<section class="tr-card"><h3 class="tr-eyebrow"><span>What you said${trpEs('What you said')}</span></h3>${areas.map(a => `<div class="trp-row"><span class="tr-grow"><span class="tr-it">${trEsc(a.title)}${trpEs(a.title)}</span><span class="tr-it-meta">${trEsc(trData.grades[self.scores[a.id]] || '')}${trpEs(trData.grades[self.scores[a.id]])}</span></span></div>`).join('')}</section>
    <button type="button" class="tr-link" data-trp-scoring>Change it${trpEs('Change it')}</button>`;
  const cur = {...(self ? self.scores : {}), ...d.scores}, all = areas.every(a => cur[a.id]);
  return `${banner}<section class="tr-card"><h3 class="tr-eyebrow"><span>Rate yourself first${trpEs('Rate yourself first')}</span> <span class="tr-count">${areas.filter(a => cur[a.id]).length} of ${areas.length}</span></h3>${areas.map(a => `<div class="trp-area"><span class="trp-area-t">${trEsc(a.title)}${trpEs(a.title)}</span><span class="tr-it-meta">${trEsc(a.about)}${trpEs(a.about)}</span>${trpChoices(cur[a.id] || 0, `data-trp-area="${a.id}" data-trp-g`, true)}</div>`).join('')}
      <div class="trp-area"><textarea class="trp-in" rows="3" maxlength="400" data-trp-f="self" aria-label="Anything you want your leaders to know" placeholder="Anything you want your leaders to know">${trEsc(d.notes.self !== undefined ? d.notes.self : self ? self.note : '')}</textarea></div></section>
    <button type="button" class="tr-btn" data-trp-self ${all ? '' : 'disabled'}>Send to my leaders${trpEs('Send to my leaders')}</button>`;
}
function trpOwnResultHtml(t){
  const d = t.decision, areas = trpAreas(t);
  if(!d) return trBanner('navy', 'Decision', 'Still to come', 'Your leaders sit down with you after your evaluation');
  const c = d.outcome === 'certify';
  return `${trBanner(c ? 'ok' : 'navy', `${trBook(t.kind).label} trial`, c ? 'You’re certified' : 'Not yet', c ? 'You earned it. Congratulations.' : 'Your next steps are below')}
    ${d.idp ? `<section class="tr-card tr-pad"><h3 class="tr-eyebrow trp-flat"><span>Your next steps${trpEs('Your next steps')}</span></h3><p class="trp-said">${trEsc(d.idp)}</p></section>` : ''}
    ${Object.keys(t.eval.scores).length ? `<section class="tr-card"><h3 class="tr-eyebrow"><span>How it went${trpEs('How it went')}</span></h3>${areas.map(a => trpRow(t.eval.scores[a.id] >= 2, trEsc(a.title) + trpEs(a.title), trEsc(trData.grades[t.eval.scores[a.id]] || '') + trpEs(trData.grades[t.eval.scores[a.id]]))).join('')}</section>` : ''}`;
}

// ----- the sheets (trials.js trSheetHtml asks here first) -----
function trpNamesHtml(){ return `<datalist id="trNames">${(trData.names || []).map(n => `<option value="${trEsc(n)}">`).join('')}</datalist>`; }
function trpKinds(sel){
  return `<div class="trp-outs" role="radiogroup">${['member', 'trainer', 'lead'].map(k => `<button type="button" role="radio" aria-checked="${sel === k}" class="trp-out${sel === k ? ' is-sel' : ''}" data-trp-kind="${k}">${trEsc(trBook(k).label)}</button>`).join('')}</div>`;
}
function trpSheetHtml(s){
  if(s.type === 'start'){
    const b = trBook(s.kind), f = s.facts, past = s.start && trpDaysTo(s.start) < 0;
    const ends = s.start ? (() => { const d = new Date(s.start + 'T12:00:00'); d.setDate(d.getDate() + b.days - 1); return trDate(toLocalISODate(d), true); })() : '';
    return `<h2 class="tr-sheet-title" id="trSheetTitle">Start a trial</h2>
      <h3 class="tr-eyebrow tr-lbl">Which trial</h3>${trpKinds(s.kind)}
      <label class="tr-field"><span class="tr-eyebrow">Who</span><input type="text" list="trNames" data-tr-field="name" value="${trEsc(s.name)}" autocomplete="off" placeholder="Their name"></label>
      <label class="tr-field"><span class="tr-eyebrow">Their coach</span><input type="text" list="trNames" data-tr-field="coach" value="${trEsc(s.coach)}" autocomplete="off" placeholder="Who signs most of it off"></label>
      <label class="tr-field"><span class="tr-eyebrow">Day 1</span><input type="date" data-tr-field="start" value="${trEsc(s.start)}"></label>
      <p class="tr-quiet">${past ? 'Already under way: it starts on the trial, with no pre-work.' : `${b.days} days${ends ? `, through ${trEsc(ends)}` : ''}. Day 1 waits for the pre-work.`}</p>
      ${f ? `<h3 class="tr-eyebrow tr-lbl">The hub checks</h3><div class="trp-checks">
        ${trpRow(f.levelOk, s.kind === 'member' ? 'On the team' : `${trEsc(f.needs)} or above`, trEsc(f.level ? `${f.level} on their profile` : 'No level on their profile'))}
        ${s.kind === 'member' ? '' : trpRow(trpPeasGreen({facts: f}), 'Every PEA Crushing It', trEsc(trpPeasSaid({facts: f})))}</div>${f.levelOk && (s.kind === 'member' || trpPeasGreen({facts: f})) ? '' : '<p class="tr-quiet">You can still start it. This is only so you know.</p>'}` : ''}
      ${trpNamesHtml()}
      <button type="button" class="tr-btn" data-tr-save-start ${s.name.trim() ? '' : 'disabled'}>${past ? 'Start the trial' : 'Start and open the checklist'}</button>`;
  }
  if(s.type === 'book'){
    const t = trFind(s.trial), ev = s.item === 'eval', p = ev ? null : t.prep.find(x => x.id === s.item);
    return `<span class="tr-small">${trEsc(t.name)}</span><h2 class="tr-sheet-title" id="trSheetTitle">${ev ? 'Book the evaluation' : trEsc(p.label)}</h2>
      <p class="tr-quiet">${ev ? `The trial ends ${trEsc(trDate(t.ends, true))}.` : trEsc(p.about)}</p>
      <div class="trp-when"><label class="tr-field"><span class="tr-eyebrow">Day</span><input type="date" data-tr-field="date" value="${trEsc(s.date)}"></label>
      <label class="tr-field"><span class="tr-eyebrow">Time</span><input type="time" step="900" data-tr-field="time" value="${trEsc(s.time)}"></label></div>
      ${ev ? `<label class="tr-field"><span class="tr-eyebrow">Who does it</span><input type="text" data-tr-field="with" maxlength="160" value="${trEsc(s.with)}" placeholder="Full names, with a comma between"></label><p class="tr-quiet">It shows on Needs you for them that day.</p>` : ''}
      <button type="button" class="tr-btn" data-trp-save-book ${s.date ? '' : 'disabled'}>Book it</button>
      ${!ev && p.done ? '<button type="button" class="tr-btn is-quiet" data-trp-unbook>Take the booking off</button>' : ''}`;
  }
  if(s.type === 'coachnote'){
    const t = trFind(s.trial);
    return `<span class="tr-small">${trEsc(t.name)}</span><h2 class="tr-sheet-title" id="trSheetTitle">Coach’s notes</h2>
      <p class="tr-quiet">What you saw over the trial, for whoever does the evaluation. ${trEsc(trFirst(t.name))} doesn’t see this.</p>
      <textarea class="tr-note-in" data-tr-note rows="5" maxlength="800" placeholder="Where they’re strong, and what still needs work">${trEsc(s.note)}</textarea>
      <button type="button" class="tr-btn" data-trp-save-coachnote>Save</button>`;
  }
  if(s.type === 'lists'){
    const group = (g, l) => `<h3 class="tr-eyebrow tr-lbl">${l}</h3>${s.items.map((p, i) => p.group !== g ? '' : `<div class="trp-row"><span class="tr-grow"><span class="tr-it">${trEsc(p.label)}</span>${p.about ? `<span class="tr-it-meta">${trEsc(p.about)}</span>` : ''}</span>${['coach', 'eval'].includes(p.id) ? '<span class="trp-hub">Always</span>' : trpAct('Remove', `data-trp-unlist="${i}" aria-label="Remove ${trEsc(p.label)}"`)}</div>`).join('')}`;
    return `<h2 class="tr-sheet-title" id="trSheetTitle">Pre-work lists</h2>
      <p class="tr-quiet">What has to be ready before Day 1. A change is for trials started from now on.</p>
      <h3 class="tr-eyebrow tr-lbl">Which trial</h3>${trpKinds(s.kind)}
      ${group('resources', 'Resources')}${group('touch', 'Touchpoints')}
      <label class="tr-field"><span class="tr-eyebrow">Add something</span><input type="text" data-tr-field="add" maxlength="80" value="${trEsc(s.add)}" placeholder="What they need" autocomplete="off"></label>
      <div class="trp-outs trp-gap">${trpAct('Add to Resources', 'data-trp-list="resources"')}${trpAct('Add to Touchpoints', 'data-trp-list="touch"')}</div>
      <button type="button" class="tr-btn" data-trp-save-lists ${s.dirty ? '' : 'disabled'}>Save this list</button>`;
  }
  if(s.type === 'director'){
    return `<h2 class="tr-sheet-title" id="trSheetTitle">Talent director</h2>
      <p class="tr-quiet">The one person who starts trials, changes the pre-work lists and begins Day 1. With nobody picked, any director or Talent Leader can.</p>
      <label class="tr-field"><span class="tr-eyebrow">Who</span><input type="text" list="trNames" data-tr-field="name" value="${trEsc(s.name)}" autocomplete="off" placeholder="Their name"></label>${trpNamesHtml()}
      <button type="button" class="tr-btn" data-trp-save-director>Save</button>
      ${trData.director ? '<button type="button" class="tr-btn is-quiet" data-trp-clear-director>Nobody in particular</button>' : ''}`;
  }
  return '';
}

// The start sheet, from the board or from Talent (the page loads first there).
function trStartOpen(){
  const open = () => {
    if(!(trData && trData.may && trData.may.start)) return;
    const d = new Date(trData.today + 'T12:00:00');
    d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7));             // next Monday
    trSheet = {type: 'start', kind: 'trainer', name: '', coach: '', start: toLocalISODate(d), facts: null};
    trDrawSheet();
  };
  if(!trOnPage() && typeof launchShowTab === 'function') launchShowTab('trials');
  if(trData) open(); else trLoad(true).then(open);
}
window.trStartOpen = trStartOpen;
let trpCheckTimer = 0;
function trpCheck(){
  const s = trSheet;
  clearTimeout(trpCheckTimer);
  if(!s || s.type !== 'start') return;
  const name = (trData.names || []).find(n => n.toLowerCase() === s.name.trim().toLowerCase());
  if(!name){ if(s.facts){ s.facts = null; trDrawSheet(); } return; }
  const kind = s.kind;
  trpCheckTimer = setTimeout(() => {
    fetch(`${API_BASE}/api/trials/check?name=${encodeURIComponent(name)}&kind=${kind}`, {credentials: 'same-origin', cache: 'no-store'}).then(r => (r.ok ? r.json() : null)).then(d => {
      if(trSheet !== s || s.kind !== kind || s.name.trim().toLowerCase() !== name.toLowerCase()) return;
      s.facts = d && d.facts || null;
      trDrawSheet();
    }).catch(() => {});
  }, 250);
}

// ----- what a tap does (trials.js's own listener asks here first) -----
function trpClick(q, t){
  let b;
  const say = m => { if(typeof showToast === 'function') showToast(m); };
  if((b = q('[data-trp-stage]'))){ trStage = b.dataset.trpStage; trRender(); return true; }
  if(q('[data-trp-lists]')){ trSheet = {type: 'lists', kind: 'member', items: trData.lists.member.slice(), add: '', dirty: false}; trDrawSheet(); return true; }
  if(q('[data-trp-director]')){ trSheet = {type: 'director', name: trData.director || ''}; trDrawSheet(); return true; }
  if(t && (b = q('[data-trp-tick]'))){
    const p = t.prep.find(x => x.id === b.dataset.trpTick), done = !p.done;
    Object.assign(p, {done, by: trData.me.name, at: Date.now()});
    t.prepDone = t.prep.filter(x => x.done).length;
    trSend('prep', {trial: t.id, item: p.id, done});
    trRender();
    return true;
  }
  if(t && (b = q('[data-trp-book]'))){
    const item = b.dataset.trpBook, ev = item === 'eval', p = ev ? null : t.prep.find(x => x.id === item), had = ev ? t.eval.book : p.done ? p : null;
    const d = new Date(t.start + 'T12:00:00');
    d.setDate(d.getDate() + (ev ? t.length : p.day || 1) - 1);
    if(d.getDay() === 0) d.setDate(d.getDate() - 1);
    trSheet = {type: 'book', trial: t.id, item, date: had ? had.date : toLocalISODate(d), time: had ? had.time : '', with: ev ? (had ? had.with : [trData.me.name, t.coach].filter((n, i, a) => n && n !== 'Director' && a.indexOf(n) === i).join(', ')) : ''};
    trDrawSheet();
    return true;
  }
  if(t && q('[data-trp-begin]')){
    trSend('begin', {trial: t.id});
    trStage = '';
    say(`${trFirst(t.name)}’s trial has begun`);
    trRender();
    return true;
  }
  if(t && q('[data-trp-newhires]')){ launchShowTab('newhires'); window.scrollTo(0, 0); return true; }
  if(t && q('[data-trp-scoring]')){ trpScoring = t.id; trRender(); return true; }
  if(t && q('[data-trp-coachnote]')){ trSheet = {type: 'coachnote', trial: t.id, note: (t.eval.coachNote || {}).note || ''}; trDrawSheet(); return true; }
  if(t && (b = q('[data-trp-g]'))){
    const d = trpDraft(t.id, t.own ? 'self' : 'ev');
    d.scores[b.dataset.trpArea] = +b.dataset.trpG;
    trpKeep();
    trRender();
    return true;
  }
  if(t && q('[data-trp-score]')){
    if(trpHasDraft(t.id, 'ev')){
      const cur = trpScoresOf(t), low = trpAreas(t).find(a => cur.scores[a.id] === 1 && !(cur.notes[a.id] || '').trim());
      if(low){ say(`Say what was missing for ${low.title}.`); return true; }
      trSend('score', {trial: t.id, scores: cur.scores, notes: cur.notes});
      Object.assign(t.eval, {scores: cur.scores, notes: cur.notes, score: trpAverage(t, cur.scores), by: (t.eval.by || []).includes(trData.me.name) ? t.eval.by : (t.eval.by || []).concat(trData.me.name)});
      trpDrop(t.id, 'ev');
      if(t.eval.score === null) say('Saved so far');
      else t.stage = 'decision';
    }
    trStage = t.eval.score === null ? 'evaluation' : 'decision';
    trRender();
    if(t.eval.score !== null) window.scrollTo(0, 0);
    return true;
  }
  if(t && q('[data-trp-self]')){
    const d = trpDraft(t.id, 'self'), was = t.eval.self || {}, scores = {...(was.scores || {}), ...d.scores}, note = (d.notes.self !== undefined ? d.notes.self : was.note || '').trim();
    trSend('self', {trial: t.id, scores, note});
    t.eval.self = {scores, note, at: Date.now(), score: trpAverage(t, scores)};
    trpDrop(t.id, 'self');
    trpScoring = '';
    say('Sent. Your leaders see it at your evaluation.');
    trRender();
    window.scrollTo(0, 0);
    return true;
  }
  if(t && (b = q('[data-trp-check]'))){ const d = trpDraft(t.id, 'dec'); d[b.dataset.trpCheck] = !d[b.dataset.trpCheck]; trpKeep(); trRender(); return true; }
  if(t && (b = q('[data-trp-out]'))){ trpDraft(t.id, 'dec').outcome = b.dataset.trpOut; trpKeep(); trRender(); return true; }
  if(t && q('[data-trp-decide]')){ trpDecide(t); return true; }

  // In a sheet.
  const s = trSheet;
  if(!s) return false;
  if((b = q('[data-trp-kind]'))){
    s.kind = b.dataset.trpKind;
    if(s.type === 'lists') Object.assign(s, {items: trData.lists[s.kind].slice(), add: '', dirty: false});
    else { s.facts = null; trpCheck(); }
    trDrawSheet();
    return true;
  }
  if((b = q('[data-trp-unlist]'))){ s.items.splice(+b.dataset.trpUnlist, 1); s.dirty = true; trDrawSheet(); return true; }
  if((b = q('[data-trp-list]'))){
    const label = s.add.trim();
    if(!label){ say('Type what to add first.'); return true; }
    s.items.push({id: '', group: b.dataset.trpList, how: 'tick', label, about: ''});
    Object.assign(s, {add: '', dirty: true});
    trDrawSheet();
    return true;
  }
  if(q('[data-trp-save-lists]')){
    trData.lists[s.kind] = s.items;
    trSend('preplist', {kind: s.kind, items: s.items.map(p => ({id: p.id, label: p.label, group: p.group}))});
    trCloseSheet();
    say(`${trBook(s.kind).label} pre-work saved`);
    return true;
  }
  if((b = q('[data-trp-save-director], [data-trp-clear-director]'))){
    const name = b.matches('[data-trp-clear-director]') ? '' : s.name.trim();
    const known = name ? (trData.names || []).find(n => n.toLowerCase() === name.toLowerCase()) : '';
    if(name && !known){ say('Pick a name from the team list.'); return true; }
    trSend('director', {name: known});
    trCloseSheet();
    say(known ? `${trFirst(known)} starts trials now` : 'Directors and Talent Leaders start trials');
    return true;
  }
  if(q('[data-trp-save-book]')){
    const x = trFind(s.trial), ev = s.item === 'eval', at = {date: s.date, time: s.time};
    if(new Date(s.date + 'T12:00:00').getDay() === 0){ say('We’re closed on Sundays. Pick another day.'); return true; }
    if(ev){
      trSend('book', {trial: x.id, ...at, with: s.with.trim()});
      x.eval.book = {...at, with: s.with.trim(), by: trData.me.name};
      x.evaluation = at;
    }else trSend('prep', {trial: x.id, item: s.item, done: true, ...at});
    const p = x.prep.find(i => i.id === s.item || (ev && i.how === 'eval'));
    if(p) Object.assign(p, at, {done: true, by: trData.me.name});
    x.prepDone = x.prep.filter(i => i.done).length;
    trCloseSheet();
    trRender();
    return true;
  }
  if(q('[data-trp-unbook]')){
    const x = trFind(s.trial), p = x.prep.find(i => i.id === s.item);
    Object.assign(p, {done: false, date: '', time: ''});
    x.prepDone = x.prep.filter(i => i.done).length;
    trSend('prep', {trial: x.id, item: s.item, done: false});
    trCloseSheet();
    trRender();
    return true;
  }
  if(q('[data-trp-save-coachnote]')){
    const x = trFind(s.trial);
    x.eval.coachNote = {note: s.note.trim(), by: trData.me.name, at: Date.now()};
    trSend('coachnote', {trial: x.id, note: s.note.trim()});
    trCloseSheet();
    trRender();
    return true;
  }
  return false;
}
async function trpDecide(t){
  const d = trpDraft(t.id, 'dec'), first = trFirst(t.name), stop = trpDecideStops(t, d);
  if(stop){ if(typeof showToast === 'function') showToast(stop); return; }
  const c = d.outcome === 'certify';
  const ask = c ? {title: `Certify ${first}?`, body: t.needsEval ? 'The trial closes and the Certification Review goes to the Admin Team for the pay rate, the message and the approval.' : 'The trial closes and the record is kept.', ok: `Certify ${first}`}
    : d.outcome === 'extend' ? {title: `Extend ${first}’s trial?`, body: 'Two more weeks, then another evaluation.', ok: 'Extend'}
    : {title: `Close ${first}’s trial as not yet?`, body: 'Everything is kept for next time.', ok: 'Close it'};
  if(!(await hubConfirm(ask))) return;
  trSend('decide', {trial: t.id, outcome: d.outcome, note: (d.why || '').trim(), idp: (d.idp || '').trim(), ...(c && t.needsEval ? {pathway: true, peas: true} : {})});
  trStage = '';
  trRender();
}
// Words typed on the page itself are kept as they're typed; nothing is redrawn.
document.addEventListener('input', e => {
  const f = e.target.dataset && e.target.dataset.trpF, t = f && trShownTrial();
  if(!t || !e.target.closest('#trialsRoot')) return;
  if(f === 'self') trpDraft(t.id, 'self').notes.self = e.target.value;
  else if(f.startsWith('note:')) trpDraft(t.id, 'ev').notes[f.slice(5)] = e.target.value;
  else trpDraft(t.id, 'dec')[f] = e.target.value;
  trpKeep();
  const go = document.querySelector('#trialsRoot [data-trp-score][disabled]');
  if(go && f.startsWith('note:')) go.disabled = false;
});

// ----- Needs you: what a trial waits on this person for -----
// From /api/home/lines (`trials`, trials_api.waiting): the Admin Team's
// passwords and keys, a trial ready to begin, an evaluation to book or score,
// a decision, your own rating. Never a card on Home.
const TRP_ASK = {
  access: r => [`${(r.items || []).join(' and ')}: ${r.name}`, `Before their ${r.kind} trial`],
  begin: r => [`${r.name} is ready to begin`, `${r.kind} trial · all the pre-work is done`],
  book: r => [`Book ${trFirst(r.name)}’s evaluation`, `${r.kind} trial · it ends soon`],
  score: r => [`Evaluate ${r.name}`, `${r.kind} trial · ${trDate(r.date, true)}`],
  decide: r => [`Decide ${trFirst(r.name)}’s trial`, `${r.kind} trial · certify, extend or not yet`],
  self: r => ['Rate yourself before your evaluation', trDate(r.date, true)]
};
function trNeedsYou(){
  const d = typeof hlGet === 'function' ? hlGet() : null, list = d && Array.isArray(d.trials) ? d.trials : [];
  return list.filter(r => TRP_ASK[r.what]).map(r => {
    const [what, meta] = TRP_ASK[r.what](r);
    return {now: false, label: 'Trials', what, meta, go: 'trials:' + r.id, open: () => { if(typeof launchShowTab === 'function') launchShowTab('trials'); trAt = 0; trOpenTrial(r.id); trLoad(true); }};
  });
}
window.trNeedsYou = trNeedsYou;
