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
// Made more useful and better looking the same night (Tim: "See if we can
// elevate the aesthetic or functionality at all"):
//   The list: "Your position today" for someone Set Ups has on a spot (one
//   tap to its guide), "Find in the guides" (every line of every card and
//   guide; a result opens its position at that step), and a line under each
//   position saying what it is.
//   A position: the role's first sentence in big type, the steps as one
//   path, winning and boost as washed green and red cards, the positions
//   before and after it at the foot.
//   The kitchen's pages have Both / English / Español (remembered on the
//   device): Español makes the Spanish the page's own text, full size.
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

const PG_LANG_KEY = 'cfaBudaGuideLang';
let pgOpen = '';        // the position open on the page ('' = the list)
let pgSteps = null;     // which of its steps are open: a Set of their numbers from 0
let pgQuery = '';       // what's typed in "Find in the guides"
let pgRise = false;     // the next draw is an arrival: the cards rise in

function pgEsc(s){ return typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
const pgIcon = (d, s) => `<svg viewBox="0 0 24 24" width="${s || 20}" height="${s || 20}" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PG_CHEV = '<path d="m9 6 6 6-6 6"/>', PG_BACK = '<path d="m15 6-6 6 6 6"/>', PG_DOWN = '<path d="m6 9 6 6 6-6"/>';
const PG_TICK = '<path d="m5 12 5 5 9-10"/>', PG_HORN = '<path d="M3 11v2a1 1 0 0 0 1 1h3l5 4V6L7 10H4a1 1 0 0 0-1 1z"/><path d="M16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12"/>';
const PG_FIND = '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', PG_X = '<path d="M6 6l12 12M18 6 6 18"/>';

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
const pgEvery = p => (p.guide.sections || []).map((_, i) => i);   // every step's number
const pgNoNum = t => String(t || '').replace(/^\s*\d+\.\s*/, '');

// ----- Spanish: the kitchen's pages, three ways (remembered on the device) -----
// both: the English with its Spanish under it, as the kitchen's other
// screens; en: English alone; es: the Spanish as the page's own text.
function pgLang(){
  let v = '';
  try { v = localStorage.getItem(PG_LANG_KEY) || ''; } catch(e){ v = ''; }
  return v === 'en' || v === 'es' ? v : 'both';
}
function pgSetLang(v){
  try { if(v === 'both') localStorage.removeItem(PG_LANG_KEY); else localStorage.setItem(PG_LANG_KEY, v); } catch(e){}
}
const pgMode = boh => boh ? pgLang() : 'en';   // front of house is English only
// A line of the card or guide, with its Spanish where the page shows it.
function pgT(boh, en, es){
  const m = pgMode(boh);
  if(m === 'es' && es) return `<span lang="es">${pgEsc(es)}</span>`;
  return pgEsc(en) + (m === 'both' && es ? `<span class="es es-line" lang="es">${pgEsc(es)}</span>` : '');
}
// One of the page's own labels, from the glossary.
function pgLabel(boh, en){
  const m = pgMode(boh), es = m === 'en' ? '' : esText(en);
  if(m === 'es' && es) return `<span class="pg-lb" lang="es">${pgEsc(es)}</span>`;
  return `<span class="pg-lb">${pgEsc(en)}${es ? `<span class="es es-line" lang="es">${pgEsc(es)}</span>` : ''}</span>`;
}

// The page opens (a tap, an address), or the hub draws the open page again
// because saved data came in. A redraw keeps what the person has open and
// typed, and leaves the search box alone while it has the keyboard.
function pgActivate(opened){
  if(opened !== false || !pgSteps){
    pgFromAddress();
    pgRise = true;
    pgRender();
  } else if(document.activeElement && document.activeElement.id === 'pgFind') pgRenderList();
  else pgRender();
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
function pgSet(key, step){
  const p = pgFind(key);
  pgOpen = p ? p.key : '';
  // With a card the steps start closed (the card's line is the quick read);
  // a guide alone starts open. A search result opens its own step.
  pgSteps = new Set(p && step >= 0 ? [step] : p && !p.card ? pgEvery(p) : []);
}
function pgFromAddress(){
  let h = '';
  try { h = decodeURIComponent(location.hash.slice(1)); } catch(e){ h = ''; }
  pgSet(h);
}
window.addEventListener('popstate', () => { if(pgOnPage()){ pgFromAddress(); pgRise = true; pgRender(); } });

function pgOpenPosition(key, step){
  pgSet(key, step);
  pgAddress(pgOpen, 'push');
  pgRise = true;
  pgRender();
  const at = step >= 0 ? document.querySelector(`#guidesRoot [data-pg-step="${step}"]`) : null;
  if(at && at.scrollIntoView){ at.scrollIntoView({block: 'start'}); window.scrollBy(0, -84); }
  else window.scrollTo(0, 0);
}
function pgBack(){
  if(location.hash && history.state && history.state.view === 'guides') history.back();
  else { pgSet(''); pgAddress('', 'replace'); pgRise = true; pgRender(); }
  window.scrollTo(0, 0);
}
// Opened from somewhere else in the hub (a link on another page).
function pgGo(key){
  if(typeof launchShowTab === 'function') launchShowTab('guides');
  if(key && pgFind(key)) pgOpenPosition(key);
}

// ----- your position today -----
// The spots Set Ups has the person on today, as positions with a guide, in
// the day's order: [{key, name, side, dayparts: ['Lunch', ...]}]. Only for
// someone signed in by name; a spot with no guide (a zone, Lead Captain) is
// left out. Set Ups' spots go to positions the way the PEAs' do.
const PG_OF_POSITION = {'iPOS': 'ipos', 'Bagging': 'bagging', 'Drinks 2': 'drinks2', 'Drinks 1/3': 'drinks13', 'OMD': 'omd', 'Host': 'host',
  'Runner': 'runner', 'Breader': 'breading', 'Primary': 'primary', 'Machines': 'machines', 'Secondary': 'secondary', 'Fries': 'fries', 'Prep': 'prep'};
function pgToday(){
  if(typeof rnViewer !== 'function' || typeof rnSpotsFor !== 'function' || typeof peaPositionsForSlot !== 'function') return [];
  let v = null, spots = [];
  try {
    v = rnViewer();
    if(!v || !v.name) return [];
    const date = typeof today !== 'undefined' ? today : '';
    // Their name on the schedule can differ from their sign-in's, as on Home.
    const on = typeof rnOnRoster === 'function' ? rnOnRoster(v.name, date) : [];
    spots = rnSpotsFor([v.name, ...on.map(o => o.entry.name)], date);
  } catch(e){ return []; }
  const out = [];
  spots.forEach(s => peaPositionsForSlot(s.side, s.slot).forEach(pos => {
    const p = pgFind(PG_OF_POSITION[pos] || '');
    if(!p) return;
    const dp = String(s.dp && s.dp.name || '').replace(/\s*\(.*$/, '');
    let row = out.find(o => o.key === p.key);
    if(!row){ row = {key: p.key, name: p.name, side: p.side, dayparts: []}; out.push(row); }
    if(dp && !row.dayparts.includes(dp)) row.dayparts.push(dp);
  }));
  return out;
}
function pgTodayHtml(){
  const mine = pgToday();
  if(!mine.length) return '';
  const boh = mine.every(m => m.side === 'boh');
  return `<section class="pg-banner pg-today">
    <span class="pg-banner-k">${pgLabel(boh, mine.length > 1 ? 'Your positions today' : 'Your position today')}</span>
    <div class="pg-today-rows">${mine.map(m => `<button type="button" class="pg-today-b" data-pg-open="${pgEsc(m.key)}">
      <span class="pg-grow"><span class="pg-today-n">${pgEsc(m.name)}</span>${m.dayparts.length ? `<span class="pg-today-d">${pgEsc(m.dayparts.join(', '))}</span>` : ''}</span>
      <span class="pg-today-go">${pgLabel(m.side === 'boh', 'Open the guide')}${pgIcon(PG_CHEV, 16)}</span></button>`).join('')}</div>
  </section>`;
}

// ----- find in the guides -----
// Every line of every card and guide: [{key, name, side, step, where, text, es}].
let pgIndexMemo = null;
function pgIndex(){
  if(pgIndexMemo) return pgIndexMemo;
  const out = [];
  pgAll().forEach(p => {
    const boh = p.side === 'boh', c = p.card, es = boh && c && c.es ? c.es : null;
    const add = (step, where, text, esText_) => { if(text) out.push({key: p.key, name: p.name, side: p.side, step, where, text, es: boh ? esText_ || '' : ''}); };
    if(c){
      add(-1, 'Role description', c.role, es && es.role);
      c.steps.forEach((st, i) => add(i, st[0], st[1], es && es.steps[i] && es.steps[i][1]));
      c.win.forEach((t, i) => add(-1, 'You are winning when', t, es && es.win[i]));
      c.boost.forEach((t, i) => add(-1, 'Ask for boost when', t, es && es.boost[i]));
    }
    (p.guide.sections || []).forEach((sec, i) => {
      const secEs = boh && p.guide.sectionsEs ? p.guide.sectionsEs[i] : null;
      const title = c && c.steps[i] ? c.steps[i][0] : pgNoNum(sec.title);
      (sec.items || []).forEach((t, k) => add(i, title, t, secEs && secEs.items && secEs.items[k]));
    });
  });
  pgIndexMemo = out;
  return out;
}
// Lower case, accents off, so "maquinas" finds "Máquinas".
const pgFold = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function pgSearch(q){
  const words = pgFold(q).split(/\s+/).filter(Boolean);
  if(!words.length || words.join('').length < 2) return null;
  const hit = t => { const f = pgFold(t); return words.every(w => f.includes(w)); };
  const out = [];
  // A position by its name first, then the lines that say it.
  pgAll().forEach(p => { if(hit(p.name) || hit(pgNameEs(p))) out.push({key: p.key, name: p.name, side: p.side, step: -1, where: p.card ? 'Card and guide' : 'Guide', text: '', es: '', isName: true}); });
  // The lines that say the words together come before the ones that only have them all.
  const phrase = words.join(' '), lines = [];
  pgIndex().forEach(r => {
    if(hit(r.text)) lines.push({...r, shown: r.text});
    else if(r.es && hit(r.es)) lines.push({...r, shown: r.es, inEs: true});
  });
  const whole = r => pgFold(r.shown).includes(phrase);
  return out.concat(lines.filter(whole), lines.filter(r => !whole(r)));
}
// The line with what was typed marked in it.
function pgMarked(text, q){
  const f = pgFold(text);
  if(f.length !== String(text).length) return pgEsc(text);
  const spans = [];
  pgFold(q).split(/\s+/).filter(Boolean).forEach(w => { for(let i = f.indexOf(w); i >= 0; i = f.indexOf(w, i + w.length)) spans.push([i, i + w.length]); });
  spans.sort((a, b) => a[0] - b[0]);
  let out = '', at = 0;
  spans.forEach(([a, b]) => { if(a < at) return; out += pgEsc(text.slice(at, a)) + '<mark>' + pgEsc(text.slice(a, b)) + '</mark>'; at = b; });
  return out + pgEsc(text.slice(at));
}
const PG_MOST = 40;
function pgResultsHtml(){
  const found = pgSearch(pgQuery);
  if(!found) return '';
  const kitchen = pgSides()[0] === 'boh';
  if(!found.length) return `<section class="pg-card pg-none"><p>${pgLabel(kitchen, 'Nothing in the guides says')} “${pgEsc(pgQuery.trim())}”</p></section>`;
  const shown = found.slice(0, PG_MOST);
  return `<section class="pg-card">
    <h3 class="pg-eyebrow">${pgLabel(kitchen, 'Found')}<span class="pg-count">${found.length > PG_MOST ? `first ${PG_MOST} of ${found.length}` : found.length}</span></h3>
    ${shown.map(r => `<button type="button" class="pg-row pg-hit" data-pg-open="${pgEsc(r.key)}" data-pg-at="${r.step}">
      <span class="pg-grow"><span class="pg-hit-k">${pgMarked(r.name, r.isName ? pgQuery : '')}<i>${pgEsc(r.where)}</i></span>
      ${r.isName ? '' : `<span class="pg-hit-t"${r.inEs ? ' lang="es"' : ''}>${pgMarked(r.shown, pgQuery)}</span>`}</span>
      <span class="pg-chev">${pgIcon(PG_CHEV, 18)}</span></button>`).join('')}
  </section>`;
}

// ----- the list -----
// What a position is, in a line: its card's first sentence, else its five steps.
function pgAbout(p){
  if(p.card) return (p.card.role.match(/^.*?[.!?](?=\s|$)/) || [p.card.role])[0];
  return (p.guide.sections || []).map(s => pgNoNum(s.title).replace(/\s*\(.*$/, '')).join(' · ');
}
function pgGroupsHtml(){
  const all = pgAll();
  const group = side => {
    const boh = side === 'boh';
    const rows = all.filter(p => p.side === side);
    if(!rows.length) return '';
    return `<section class="pg-card">
      <h3 class="pg-eyebrow">${boh ? `<span class="pg-lb">Kitchen${esLine('Kitchen')}</span>` : '<span class="pg-lb">Front of house</span>'}<span class="pg-count">${rows.length}</span></h3>
      ${rows.map(p => `<button type="button" class="pg-row" data-pg-open="${pgEsc(p.key)}">
        <span class="pg-grow"><span class="pg-name">${pgEsc(p.name)}${boh && pgNameEs(p) ? ` <span class="es" lang="es">${pgEsc(pgNameEs(p))}</span>` : ''}${p.card ? '<span class="pg-pill">Card</span>' : ''}</span>
        <span class="pg-meta">${pgEsc(pgAbout(p))}</span></span>
        <span class="pg-chev">${pgIcon(PG_CHEV, 18)}</span></button>`).join('')}
    </section>`;
  };
  return `<div class="pg-cols">${pgSides().map(group).join('')}</div>`;
}
function pgListBodyHtml(){ return pgSearch(pgQuery) ? pgResultsHtml() : pgTodayHtml() + pgGroupsHtml(); }
function pgListHtml(){
  const kitchen = pgSides()[0] === 'boh';
  const ask = 'Find in the guides' + (kitchen && esText('Find in the guides') ? ' / ' + esText('Find in the guides') : '');
  return `<div class="pg-head">${typeof bnavCan === 'function' && bnavCan('talent') ? `<button type="button" class="pg-crumb" data-launch-go="talent">${pgIcon(PG_BACK, 16)} Talent</button>` : ''}<h2 class="pg-h1">Training Guides</h2>
      <span class="pg-sub">What good looks like at every position.</span></div>
    <label class="pg-find">${pgIcon(PG_FIND, 18)}
      <input type="search" id="pgFind" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="${pgEsc(ask)}" aria-label="Find in the guides" value="${pgEsc(pgQuery)}">
      <button type="button" class="pg-find-x" data-pg-clear aria-label="Clear"${pgQuery ? '' : ' hidden'}>${pgIcon(PG_X, 16)}</button></label>
    <div id="pgListBody">${pgListBodyHtml()}</div>`;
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
        <span class="pg-grow"><span class="pg-step-t">${pgT(boh, title, titleEs)}</span>
          ${line ? `<span class="pg-step-l">${pgT(boh, line, lineEs)}</span>` : ''}</span>
        ${items.length ? `<span class="pg-chev">${pgIcon(PG_DOWN, 18)}</span>` : ''}
      </button>
      ${open && items.length ? `<div class="pg-detail"><span class="pg-small">${pgLabel(boh, 'From the Training Guide')}</span>
        <ul class="pg-list">${items.map((t, k) => `<li>${pgT(boh, t, secEs && secEs.items && secEs.items[k])}</li>`).join('')}</ul></div>` : ''}
    </div>`);
  }
  const allOpen = pgSteps && pgSteps.size >= n;
  return `<section class="pg-card pg-steps">
    <h3 class="pg-eyebrow">${pgLabel(boh, 'The five steps')}
      <button type="button" class="pg-all" data-pg-all="${allOpen ? 'close' : 'open'}">${pgLabel(boh, allOpen ? 'Close all' : 'Open all')}</button></h3>
    <div class="pg-path">${rows.join('')}</div>
  </section>`;
}
function pgTicksHtml(p, which){
  const boh = p.side === 'boh';
  const list = p.card[which] || [], listEs = boh && p.card.es ? p.card.es[which] || [] : [];
  const win = which === 'win';
  return `<section class="pg-card pg-ticks ${win ? 'is-win' : 'is-boost'}">
    <h3 class="pg-eyebrow">${pgLabel(boh, win ? 'You are winning when' : 'Ask for boost when')}</h3>
    <ul class="pg-tick-list">${list.map((t, i) => `<li><span class="pg-tick">${pgIcon(win ? PG_TICK : PG_HORN, 16)}</span><span class="pg-grow">${pgT(boh, t, listEs[i])}</span></li>`).join('')}</ul>
  </section>`;
}
// The role: its first sentence in big type, the rest under it.
function pgRoleHtml(p){
  const boh = p.side === 'boh', m = pgMode(boh);
  const card = p.card, es = boh && card.es ? card.es : null;
  const split = t => { const first = (String(t).match(/^.*?[.!?](?=\s|$)/) || [t])[0]; return [first, String(t).slice(first.length).trim()]; };
  const block = (t, isEs) => { const [big, rest] = split(t); return `<p class="pg-banner-big"${isEs ? ' lang="es"' : ''}>${pgEsc(big)}</p>${rest ? `<p class="pg-banner-t"${isEs ? ' lang="es"' : ''}>${pgEsc(rest)}</p>` : ''}`; };
  return `<section class="pg-banner">
      <span class="pg-banner-k">${pgLabel(boh, 'Role description')}</span>
      ${m === 'es' && es ? block(es.role, true) : block(card.role, false)}
      ${m === 'both' && es ? `<p class="pg-banner-es" lang="es">${pgEsc(es.role)}</p>` : ''}
    </section>`;
}
// Both / English / Español, on the kitchen's pages.
function pgLangHtml(p){
  if(p.side !== 'boh') return '';
  const on = pgLang();
  return `<div class="pg-seg" role="group" aria-label="Language">${[['both', 'Both', esText('Both')], ['en', 'English', ''], ['es', 'Español', '']].map(([v, en, es]) =>
    `<button type="button" class="pg-seg-b${on === v ? ' is-on' : ''}" data-pg-lang="${v}" aria-pressed="${on === v ? 'true' : 'false'}">${en}${es ? ` <span class="es" lang="es">${es}</span>` : ''}</button>`).join('')}</div>`;
}
// The positions before and after it on its side.
function pgNextHtml(p){
  const side = pgAll().filter(x => x.side === p.side), i = side.findIndex(x => x.key === p.key);
  const prev = side[i - 1], next = side[i + 1];
  if(!prev && !next) return '';
  const boh = p.side === 'boh';
  const b = (x, dir) => x ? `<button type="button" class="pg-nav is-${dir}" data-pg-open="${pgEsc(x.key)}">${dir === 'prev' ? pgIcon(PG_BACK, 16) : ''}
      <span class="pg-grow"><span class="pg-small">${pgLabel(boh, dir === 'prev' ? 'Previous' : 'Next')}</span><span class="pg-nav-n">${pgEsc(x.name)}</span></span>${dir === 'next' ? pgIcon(PG_CHEV, 16) : ''}</button>` : '<span></span>';
  return `<nav class="pg-foot" aria-label="Other positions">${b(prev, 'prev')}${b(next, 'next')}</nav>`;
}
function pgPositionHtml(p){
  const boh = p.side === 'boh', m = pgMode(boh);
  const card = p.card;
  const head = `<div class="pg-head">
      <button type="button" class="pg-crumb" data-pg-back>${pgIcon(PG_BACK, 16)} Training Guides</button>
      <span class="pg-small">${pgLabel(boh, card ? 'Positional Excellence Card' : 'Training Guide')}</span>
      <h2 class="pg-h1">${pgEsc(p.name)}${boh && m !== 'en' && pgNameEs(p) ? ` <span class="es" lang="es">${pgEsc(pgNameEs(p))}</span>` : ''}</h2>
      ${pgLangHtml(p)}
    </div>`;
  if(!card) return head + pgStepsHtml(p) + pgNextHtml(p);
  return `${head}
    ${pgRoleHtml(p)}
    <div class="pg-cols is-card">
      <div>${pgStepsHtml(p)}</div>
      <div>${pgTicksHtml(p, 'win')}${pgTicksHtml(p, 'boost')}</div>
    </div>
    ${pgNextHtml(p)}`;
}

function pgRender(){
  const root = document.getElementById('guidesRoot');
  if(!root) return;
  const p = pgOpen ? pgFind(pgOpen) : null;
  root.innerHTML = p ? pgPositionHtml(p) : pgListHtml();
  // The cards rise in when the page or a position opens, never on a tap inside it.
  if(root.classList) root.classList.toggle('is-rise', pgRise);
  pgRise = false;
}
// Typing redraws what's under the box, never the box itself (it keeps its place and the keyboard).
function pgRenderList(){
  const body = document.getElementById('pgListBody');
  if(!body){ pgRender(); return; }
  body.innerHTML = pgListBodyHtml();
  const x = document.querySelector('#guidesRoot [data-pg-clear]');
  if(x) x.hidden = !pgQuery;
}

document.addEventListener('input', e => {
  if(!e.target || e.target.id !== 'pgFind') return;
  pgQuery = e.target.value;
  pgRenderList();
});
document.addEventListener('click', e => {
  const root = e.target.closest('#guidesRoot');
  if(!root) return;
  const open = e.target.closest('[data-pg-open]');
  if(open){ pgOpenPosition(open.dataset.pgOpen, open.dataset.pgAt === undefined ? -1 : +open.dataset.pgAt); return; }
  if(e.target.closest('[data-pg-back]')){ pgBack(); return; }
  if(e.target.closest('[data-pg-clear]')){
    pgQuery = '';
    const box = document.getElementById('pgFind');
    if(box){ box.value = ''; box.focus(); }
    pgRenderList();
    return;
  }
  const lang = e.target.closest('[data-pg-lang]');
  if(lang){ pgSetLang(lang.dataset.pgLang); pgRender(); return; }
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
