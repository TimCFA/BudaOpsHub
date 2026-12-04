// ===== TRAINING GUIDES: A PAGE A POSITION (Tim, Dec 3 2026) =====
// Tim sent the store's Positional Excellence Cards and Training Guides (94
// pages of pictures) to "replace the other PEC or Training Guide resources
// on the website", but not all at once: "I dont want to add everything in
// those files yet". He picked "OMD and Primary as a sample".
//
// Its own page (/talent/guides, under Talent), for everyone: the positions
// by side, and a tap opens one (/talent/guides#omd, a step back undoes).
// A position is its card and its guide as one page, typed, never a picture
// (the pictures were 44 MB; typed, a position is a few KB, can be searched
// and reads on a phone):
//   Role description: the card's, on navy.
//   The five steps: the card's line for each; a tap opens what the Training
//   Guide says under that step (training-guides.js, the guides the hub
//   already had, word for word the store's).
//   You are winning when (green ticks) and Ask for boost when (red: it
//   needs someone), the card's own lists.
// A position with no card yet shows its guide alone, steps open.
//
// PG_CARDS is the store's card, word for word, as printed (ask before
// rewording one; "Guests needs" on OMD's is the card's own). Only OMD and
// Primary so far: the other twelve go in once Tim has seen these.
//
// Spanish: the kitchen's positions carry it under the English, the card's
// from the store's own Spanish card (`es` below), the guide's from
// training-guides.js, the page's own words from the glossary. Front of
// house stays English only.

const PG_CARDS = {
  omd: {
    name: 'OMD',
    role: 'The OMD team member delivers meals with accuracy, warmth, and urgency. This role ensures orders are verified and matched to the correct guest, communicates clearly during delays, maintains traffic flow, and brings 2nd mile service to life at the final point of the guest experience.',
    steps: [
      ['Smile & Shine', "Wave high, greet warmly, set the tone with joy, CORE 4 for every guest interaction, use the guest name and say it's nice to see you again!"],
      ['Grab & Go', 'Hustle out ready to go orders and deliver with urgency. Know your priorities: Mobile first, then Lead Car, then Traditional Drive-Thru. Stay efficient!'],
      ['Match & Hand-Off', 'Match car with vehicle descriptions, confirm names and repeat a portion of the order to deliver with accuracy.'],
      ['Close Gaps & Call it Out', 'Control traffic, close gaps, and keep the line moving to help the wave exit the lot smoothly. Communicate clearly about hold times, use park & pull when necessary, and provide guests with clear direction.'],
      ['Friendly Farewell', 'Ask if there is anything else you can do to serve our guests (PPG) & send off with see you again soon. This is the most impressionable role in the entire guest experience so make it count!']
    ],
    win: [
      'Moment Maker - Second Mile Care-giver, seeks out guests to make their day by surprise & delights',
      'Every order is delivered 100% accurate',
      'Guests are being greeted & engaged',
      'Ready to exit cars are NOT stuck in lane',
      'Guests are sent off with fond farewells'
    ],
    boost: [
      'More than 4 orders are ready to be delivered',
      'Guests needs special attention or recovery',
      'You have gift cards or payment on screen'
    ]
  },
  primary: {
    name: 'Primary',
    role: 'The Primary Team owns the sandwich production side of the centerline. Together, they build every sandwich with speed, precision, and excellence. Primary 1 assembles and labels sandwiches. Primary 2 prepares buns and pickles. Primary 3 supports the line by building deluxe setups, managing produce & cheeses, and ensuring food is fresh, safe, and ready. During peak, all three move as one — fast, fluid, and focused on getting quality sandwiches out the chute.',
    steps: [
      ['Assemble with Accuracy', 'Assemble and label every sandwich with precision—fillets facing down, folds tight, accurate labels, and placed in the correct chute.'],
      ['Stock & Support the Line', 'Use the Lean Entrée iPad and KPS when stocking chutes to prevent overstocking or understocking and ensure all necessary prep items are available.'],
      ['Check Quality & Temp Everything', 'Don’t just assemble and go—verify standards every time. Be the gatekeeper of quality.'],
      ['Flow & Rotate', 'Keep strong communication and adherence to systems to eliminate any breaks in the flow.'],
      ['Protect the Zone', 'Follow the Food Safety 5—no shortcuts, no mess. Keep everything clean, labeled, covered, and fully compliant.']
    ],
    win: [
      'LCE Chute followed & each order is 100% accurate',
      'No more than 4 orders on screen',
      'Communication is clear between peers & RAW',
      'Packaging is clean and has no excessive staining',
      'Follow ELITE Food Safety best practices',
      'Filets/Grilled - Quality/Portion is 100%'
    ],
    boost: [
      'Orders are not prepared with 100% accuracy',
      'Communication is poor with BOH and FOH',
      'You fall behind, or you have more than 4 orders on screen'
    ],
    es: {
      name: 'Primaria',
      role: 'El Equipo Primario se encarga de la producción de sándwiches en la línea central. Juntos, elaboran cada sándwich con rapidez, precisión y excelencia. El Equipo Primario 1 ensambla y etiqueta los sándwiches. El Equipo Primario 2 prepara los panecillos y los encurtidos. El Equipo Primario 3 apoya la línea construyendo instalaciones de lujo, gestionando productos y quesos, y garantizando que los alimentos estén frescos, seguros y listos para consumir. Durante las horas punta, los tres trabajan al unísono: rápidos, fluidos y enfocados en entregar sándwiches de calidad.',
      steps: [
        ['Ensamblar con precisión', 'Ensamble y etiquete cada sándwich con precisión: filetes hacia abajo, pliegues ajustados, etiquetas precisas y colocado en el conducto correcto.'],
        ['Abastecer y apoyar la línea', 'Utilice el iPad Lean Entrée y KPS al abastecer los canales para evitar el exceso o la falta de existencias y garantizar que todos los elementos de preparación necesarios estén disponibles.'],
        ['Verifique la calidad y la temperatura de todo', 'No se limite a ensamblar y listo: verifique los estándares en todo momento. Sea el guardián de la calidad.'],
        ['Fluir y rotar', 'Mantener una comunicación sólida y adherencia a los sistemas para eliminar cualquier interrupción en el flujo.'],
        ['Proteger la zona', 'Siga los 5 pasos de seguridad alimentaria: sin atajos ni desorden. Mantenga todo limpio, etiquetado, tapado y en total cumplimiento.']
      ],
      win: [
        'Se siguió el procedimiento LCE Chute y cada pedido es 100% preciso',
        'No más de 4 pedidos en pantalla',
        'La comunicación es clara entre compañeros y RAW',
        'El embalaje está limpio y no tiene manchas excesivas.',
        'Siga las mejores prácticas de seguridad alimentaria de ELITE',
        'Filetes/A la parrilla - Calidad/Porción 100%'
      ],
      boost: [
        'Los pedidos no se preparan con 100% de precisión',
        'La comunicación es deficiente con BOH y FOH',
        'Te quedas atrás o tienes más de 4 pedidos en pantalla'
      ]
    }
  }
};

const PG_WIDE = window.matchMedia ? window.matchMedia('(min-width: 860px)') : {matches: false};
let pgOpen = '';        // the position open on the page ('' = the list)
let pgSteps = null;     // which of its steps are open: a Set of their numbers from 0

function pgEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
const pgIcon = (d, s) => `<svg viewBox="0 0 24 24" width="${s || 20}" height="${s || 20}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PG_CHEV = '<path d="m9 6 6 6-6 6"/>', PG_BACK = '<path d="m15 6-6 6 6 6"/>', PG_DOWN = '<path d="m6 9 6 6 6-6"/>';
const PG_TICK = '<path d="m5 12 5 5 9-10"/>', PG_HORN = '<path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>';

// Every position with a guide, by side, in the guides' own order. The
// kitchen's Trainer guide shares the front's id, so its key says which.
function pgAll(){
  const out = [];
  const add = (side, list) => (list || []).forEach(g => {
    const name = String(g.title || '').replace(/\s*Training Guide$/, '');
    const key = side === 'boh' && g.id === 'trainer' ? 'kitchen-trainer' : g.id;
    out.push({key, side, name, guide: g, card: side === 'boh' && g.id === 'trainer' ? null : (PG_CARDS[g.id] || null)});
  });
  add('foh', typeof fohTrainingGuidesData !== 'undefined' ? fohTrainingGuidesData : []);
  add('boh', typeof bohTrainingGuidesData !== 'undefined' ? bohTrainingGuidesData : []);
  return out;
}
function pgFind(key){ return pgAll().find(p => p.key === key) || null; }
// The kitchen's side first on a kitchen device or for someone on the kitchen's floor today.
function pgSides(){
  const mine = typeof rnOpeningSide === 'function' ? rnOpeningSide() : 'foh';
  return mine === 'boh' ? ['boh', 'foh'] : ['foh', 'boh'];
}
// A kitchen position's Spanish name: its card's; until a card is typed in,
// the name the store's Spanish card gives it (its title).
const PG_NAMES_ES = {secondary: 'Secundaria', fries: 'Papas Fritas', machines: 'Máquinas', prep: 'Preparación', breading: 'Empanado'};
function pgNameEs(p){
  if(p.side !== 'boh') return '';
  if(p.card && p.card.es) return p.card.es.name;
  return p.guide.id === 'trainer' ? esText('Trainer') : (PG_NAMES_ES[p.guide.id] || '');
}
const pgEs = (boh, t) => boh && t ? `<span class="es es-line" lang="es">${pgEsc(t)}</span>` : '';
const pgLabel = (boh, en) => `<span class="pg-lb">${en}${boh ? esLine(en) : ''}</span>`;   // a label, its Spanish under it in the kitchen
const pgEvery = p => (p.guide.sections || []).map((_, i) => i);   // every step's number
const pgNoNum = t => String(t || '').replace(/^\s*\d+\.\s*/, '');

function pgActivate(){
  pgFromAddress();
  pgRender();
}

// ----- the address: /talent/guides#<position> opens one, a step back undoes -----
function pgOnPage(){ const v = document.getElementById('guidesView'); return !!(v && v.classList.contains('active')); }
function pgAddress(key, how){
  if(!window.history || !history.pushState || !pgOnPage()) return;
  if(typeof PL_PATHS !== 'undefined' && location.pathname.replace(/\/+$/, '') !== PL_PATHS.guides) return;
  const hash = key ? '#' + key : '';
  if(location.hash === hash) return;
  history[how === 'push' ? 'pushState' : 'replaceState']({view: 'guides'}, '', location.pathname + location.search + hash);
}
function pgSet(key){
  const p = pgFind(key);
  pgOpen = p ? p.key : '';
  // With a card the steps start closed (the card's line is the quick read);
  // a guide alone starts open.
  pgSteps = new Set(p && !p.card ? pgEvery(p) : []);
}
function pgFromAddress(){
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)); } catch(e){ h = ''; }
  pgSet(h);
}
window.addEventListener('popstate', () => { if(pgOnPage()){ pgFromAddress(); pgRender(); } });

function pgOpenPosition(key){
  pgSet(key);
  pgAddress(pgOpen, 'push');
  pgRender();
  window.scrollTo(0, 0);
}
function pgBack(){
  if(location.hash && history.state && history.state.view === 'guides') history.back();
  else { pgSet(''); pgAddress('', 'replace'); pgRender(); }
  window.scrollTo(0, 0);
}
// Opened from somewhere else in the hub (a link on another page).
function pgGo(key){
  if(typeof launchShowTab === 'function') launchShowTab('guides');
  if(key && pgFind(key)) pgOpenPosition(key);
}

// ----- the list -----
function pgListHtml(){
  const all = pgAll();
  const group = side => {
    const boh = side === 'boh';
    const rows = all.filter(p => p.side === side);
    if(!rows.length) return '';
    return `<section class="pg-card">
      <h3 class="pg-eyebrow">${boh ? pgLabel(true, 'Kitchen') : 'Front of house'}<span class="pg-count">${rows.length}</span></h3>
      ${rows.map(p => `<button type="button" class="pg-row" data-pg-open="${pgEsc(p.key)}">
        <span class="pg-grow"><span class="pg-name">${pgEsc(p.name)}${boh && pgNameEs(p) ? ` <span class="es" lang="es">${pgEsc(pgNameEs(p))}</span>` : ''}</span>
        <span class="pg-meta">${p.card ? 'Card and guide' + (boh ? esHtml('Card and guide') : '') : 'Guide' + (boh ? esHtml('Guide') : '')}</span></span>
        <span class="pg-chev">${pgIcon(PG_CHEV, 18)}</span></button>`).join('')}
    </section>`;
  };
  return `<div class="pg-head"><h2 class="pg-h1">Training Guides</h2>
      <span class="pg-sub">What good looks like at every position.</span></div>
    <div class="pg-cols">${pgSides().map(group).join('')}</div>`;
}

// ----- a position -----
function pgStepsHtml(p){
  const boh = p.side === 'boh';
  const card = p.card, es = boh && card && card.es ? card.es : null;
  const secs = p.guide.sections || [], secsEs = boh ? (p.guide.sectionsEs || []) : [];
  const n = Math.max(secs.length, card ? card.steps.length : 0);
  const rows = [];
  for(let i = 0; i < n; i++){
    const sec = secs[i], secEs = secsEs[i];
    const title = card && card.steps[i] ? card.steps[i][0] : pgNoNum(sec && sec.title);
    const titleEs = es && es.steps[i] ? es.steps[i][0] : pgNoNum(secEs && secEs.title);
    const line = card && card.steps[i] ? card.steps[i][1] : '';
    const lineEs = es && es.steps[i] ? es.steps[i][1] : '';
    const items = sec ? sec.items || [] : [];
    const open = pgSteps && pgSteps.has(i);
    rows.push(`<div class="pg-step${open ? ' is-open' : ''}">
      <button type="button" class="pg-step-b" data-pg-step="${i}" aria-expanded="${open ? 'true' : 'false'}"${items.length ? '' : ' disabled'}>
        <span class="pg-num">${i + 1}</span>
        <span class="pg-grow"><span class="pg-step-t">${pgEsc(title)}</span>${pgEs(boh, titleEs)}
          ${line ? `<span class="pg-step-l">${pgEsc(line)}</span>${pgEs(boh, lineEs)}` : ''}</span>
        ${items.length ? `<span class="pg-chev">${pgIcon(PG_DOWN, 18)}</span>` : ''}
      </button>
      ${open && items.length ? `<div class="pg-detail"><span class="pg-small">${pgLabel(boh, 'From the Training Guide')}</span>
        <ul class="pg-list">${items.map((t, k) => `<li>${pgEsc(t)}${pgEs(boh, secEs && secEs.items && secEs.items[k])}</li>`).join('')}</ul></div>` : ''}
    </div>`);
  }
  const allOpen = pgSteps && pgSteps.size >= n;
  const word = allOpen ? 'Close all' : 'Open all';
  return `<section class="pg-card pg-steps">
    <h3 class="pg-eyebrow">${pgLabel(boh, 'The five steps')}
      <button type="button" class="pg-all" data-pg-all="${allOpen ? 'close' : 'open'}">${pgLabel(boh, word)}</button></h3>
    ${rows.join('')}
  </section>`;
}
function pgTicksHtml(p, which){
  const boh = p.side === 'boh';
  const list = p.card[which] || [], listEs = boh && p.card.es ? p.card.es[which] || [] : [];
  const win = which === 'win';
  const label = win ? 'You are winning when' : 'Ask for boost when';
  return `<section class="pg-card pg-ticks ${win ? 'is-win' : 'is-boost'}">
    <h3 class="pg-eyebrow">${pgLabel(boh, label)}</h3>
    <ul class="pg-tick-list">${list.map((t, i) => `<li><span class="pg-tick">${pgIcon(win ? PG_TICK : PG_HORN, 16)}</span><span class="pg-grow">${pgEsc(t)}${pgEs(boh, listEs[i])}</span></li>`).join('')}</ul>
  </section>`;
}
function pgPositionHtml(p){
  const boh = p.side === 'boh';
  const card = p.card, es = boh && card && card.es ? card.es : null;
  const kind = card ? 'Positional Excellence Card' : 'Training Guide';
  const head = `<div class="pg-head">
      <button type="button" class="pg-crumb" data-pg-back>${pgIcon(PG_BACK, 16)} Training Guides</button>
      <span class="pg-small">${pgLabel(boh, kind)}</span>
      <h2 class="pg-h1">${pgEsc(p.name)}${boh && pgNameEs(p) ? ` <span class="es" lang="es">${pgEsc(pgNameEs(p))}</span>` : ''}</h2>
    </div>`;
  if(!card) return head + pgStepsHtml(p);
  return `${head}
    <section class="pg-banner">
      <span class="pg-banner-k">${pgLabel(boh, 'Role description')}</span>
      <p class="pg-banner-t">${pgEsc(card.role)}</p>
      ${es ? `<p class="pg-banner-es" lang="es">${pgEsc(es.role)}</p>` : ''}
    </section>
    <div class="pg-cols is-card">
      <div>${pgStepsHtml(p)}</div>
      <div>${pgTicksHtml(p, 'win')}${pgTicksHtml(p, 'boost')}</div>
    </div>`;
}

function pgRender(){
  const root = document.getElementById('guidesRoot');
  if(!root) return;
  const p = pgOpen ? pgFind(pgOpen) : null;
  root.innerHTML = p ? pgPositionHtml(p) : pgListHtml();
}

document.addEventListener('click', e => {
  const root = e.target.closest('#guidesRoot');
  if(!root) return;
  const open = e.target.closest('[data-pg-open]');
  if(open){ pgOpenPosition(open.dataset.pgOpen); return; }
  if(e.target.closest('[data-pg-back]')){ pgBack(); return; }
  const step = e.target.closest('[data-pg-step]');
  if(step && pgSteps){
    const i = +step.dataset.pgStep;
    if(pgSteps.has(i)) pgSteps.delete(i); else pgSteps.add(i);
    pgRender();
    return;
  }
  const all = e.target.closest('[data-pg-all]');
  if(all){
    const p = pgFind(pgOpen);
    pgSteps = new Set(all.dataset.pgAll === 'open' && p ? pgEvery(p) : []);
    pgRender();
  }
});
