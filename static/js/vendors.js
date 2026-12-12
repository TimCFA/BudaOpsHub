// Approved vendors (Tim, Dec 11 2026: "We've had an issue with calling out
// the wrong vendors and paying way more than we should because of it").
// vendors_api.py has the rules and who may read them.
//
// Two places, one list:
//  - Approved Vendors, a page under Requests (/vendors; Tim: "Honestly we
//    should have a page with our list of approved vendors"): every kind of
//    need by group, "Call <first>" under each, a search ("What needs
//    fixing?"), and a tap opens one (/vendors#<id>, a step back undoes): who
//    to call first, what we pay, what to check first, the backup, who not to
//    call and why. Team Leads and up read it; the keepers (a director, the
//    manager PIN, the Admin Team) add, change and take off.
//  - The suggestion on a ticket in the Forms inbox ("it should just show up
//    as a suggestion for the admin employee who is picking up the ticket"):
//    a ticket from a form with `vendorHint` (form-definitions.js) shows one
//    card under its answers, the kind of need worked out from the ticket's
//    own words (`avMatch`; the "What is broken?" answer counts most). "Not
//    this?" picks another kind for that ticket, kept on the server.
// Prefix `av`; its look is static/css/vendors.css. English only (leaders and
// the Admin Team).
(function (global) {
  'use strict';

  // ----- the matching, pure (tests/test_vendors.py runs it in node) -----

  function avNorm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9/]+/g, ' ').trim();
  }

  // Every answer on the ticket as words; the lead answers ("What is broken?")
  // apart, since they count three times.
  function avTicketText(values, strong) {
    var parts = [];
    (function walk(v) {
      if (v == null) return;
      if (typeof v === 'string') { if (!/^data:/.test(v)) parts.push(v); }
      else if (Array.isArray(v)) v.forEach(walk);
      else if (typeof v === 'object') Object.keys(v).forEach(function (k) { walk(v[k]); });
    })(values || {});
    var lead = (strong || []).map(function (k) { return (values || {})[k]; }).filter(function (x) { return typeof x === 'string'; });
    return { all: ' ' + avNorm(parts.join(' ')) + ' ', lead: ' ' + avNorm(lead.join(' ')) + ' ' };
  }

  // The kind of need whose words the ticket says most: { need, words } or null.
  // A word counts once, as a whole word or phrase ("ac" is not in "back");
  // one in a lead answer counts three times. A tie goes to the earlier kind.
  function avMatch(needs, values, strong) {
    var t = avTicketText(values, strong), best = null;
    (needs || []).forEach(function (n) {
      var score = 0, hit = [], seen = [];
      (n.words || []).forEach(function (w) {
        var k = avNorm(w);
        if (!k) return;
        var pat = ' ' + k + ' ';
        if ((t.all.indexOf(pat) > -1 || t.all.indexOf(' ' + k + 's ') > -1) && seen.indexOf(k) < 0) {
          seen.push(k);
          score += t.lead.indexOf(pat) > -1 || t.lead.indexOf(' ' + k + 's ') > -1 ? 3 : 1;
          hit.push(w);
        }
      });
      if (score && (!best || score > best.score)) best = { need: n, words: hit, score: score };
    });
    return best;
  }

  // The page's search: a kind of need by its name, its words or its vendors.
  function avFind(needs, q) {
    var k = avNorm(q);
    if (!k) return (needs || []).slice();
    return (needs || []).filter(function (n) {
      var hay = ' ' + avNorm([n.name].concat(n.words || [], n.first ? n.first.name : '', n.backup ? n.backup.name : '').join(' ')) + ' ';
      return k.split(' ').every(function (w) { return hay.indexOf(' ' + w) > -1; });
    });
  }

  // Should this ticket get the card? `vendorHint: true`, or
  // `{ skipIf: { field, eq } }` (the Repair or Supply Request skips supplies).
  function avWants(def, values) {
    var h = def && def.vendorHint;
    if (!h) return false;
    var s = h.skipIf;
    return !(s && values && values[s.field] === s.eq);
  }

  var AV_GROUPS = [{ v: 'kitchen', l: 'Kitchen equipment' }, { v: 'building', l: 'The building' }, { v: 'other', l: 'Everything else' }];

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { avMatch: avMatch, avWants: avWants, avNorm: avNorm, avFind: avFind, AV_GROUPS: AV_GROUPS };
    return;
  }

  // ----- talking to the server -----

  var base = function () { return typeof API_BASE === 'string' ? API_BASE : ''; };
  var state = null;            // what /api/vendors sent: { needs, picks, keeper }
  var stateAt = 0;

  function api(method, path, body) {
    return fetch(base() + '/api/vendors' + path, {
      method: method, credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || 'Couldn’t reach the server. Try again in a moment.'); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function load(force) {
    if (state && !force && Date.now() - stateAt < 60000) return Promise.resolve(state);
    return api('GET', '').then(function (j) { state = j; stateAt = Date.now(); return j; });
  }
  function send(type, data) {
    var cid = 'av' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return api('POST', '/events', { type: type, cid: cid, data: data }).then(function (j) { if (j.state) { state = j.state; stateAt = Date.now(); } return j; });
  }

  // ----- pieces both places draw -----

  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) {
      [].concat(arguments[i]).forEach(function (c) { if (c != null && c !== false) el.append(c.nodeType ? c : String(c)); });
    }
    return el;
  }
  function svg(path, size) {
    var s = h('span', { class: 'av-ic', 'aria-hidden': 'true' });
    s.innerHTML = '<svg viewBox="0 0 24 24" width="' + (size || 18) + '" height="' + (size || 18) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + path + '</svg>';
    return s;
  }
  var PHONE = '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/>';
  var GROUP_IC = {
    kitchen: '<path d="M6 13.9A4 4 0 0 1 7 6.1a5 5 0 0 1 10 0 4 4 0 0 1 1 7.8V21H6z"/><path d="M6 17h12"/>',
    building: '<path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-6h6v6"/>',
    other: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>'
  };

  function callBtn(v, quiet) {
    if (!v.phone) return null;
    return h('a', { class: 'av-call' + (quiet ? ' quiet' : ''), href: 'tel:' + v.phone.replace(/[^0-9+]/g, '') }, svg(PHONE), 'Call ' + v.phone);
  }
  function when(ms) {
    return ms ? new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  }

  // Who to call for one kind of need: Call first, the backup, who not to call.
  function needBody(n, onAdd) {
    var out = [];
    if (n.first) {
      out.push(h('div', { class: 'av-first' },
        h('span', { class: 'av-pill good' }, 'Call first'),
        h('div', { class: 'av-name' }, n.first.name),
        n.first.rate ? h('div', { class: 'av-kv' }, h('b', null, 'What we pay: '), n.first.rate) : null,
        n.first.note ? h('div', { class: 'av-kv' }, h('b', null, 'Before you call: '), n.first.note) : null,
        callBtn(n.first)));
    } else {
      out.push(h('div', { class: 'av-none' }, 'No approved vendor for ' + n.name.toLowerCase() + ' yet.',
        onAdd ? h('button', { type: 'button', class: 'av-link', onclick: onAdd }, 'Add one') : null));
    }
    if (n.backup) {
      out.push(h('div', { class: 'av-backup' },
        h('span', { class: 'av-pill' }, 'Backup'), h('div', { class: 'av-name sm' }, n.backup.name),
        n.backup.rate ? h('div', { class: 'av-kv' }, n.backup.rate) : null,
        n.backup.note ? h('div', { class: 'av-kv' }, n.backup.note) : null,
        callBtn(n.backup, true)));
    }
    if ((n.avoid || []).length) {
      out.push(h('div', { class: 'av-avoid' }, h('div', { class: 'av-avoid-t' }, 'Don’t call for this'),
        n.avoid.map(function (a) { return h('div', { class: 'av-avoid-r' }, h('b', null, a.name), a.why ? ' · ' + a.why : ''); })));
    }
    return out;
  }

  // Add or change one kind of need, every line of it. done(saved need or
  // null, cancelled) once it's saved, cancelled or taken off.
  function editor(need, done) {
    var n = need || { name: '', group: 'other', words: [], first: null, backup: null, avoid: [] };
    var box = h('div', { class: 'av-editor' });
    function inp(label, val, attrs) {
      var i = h('input', Object.assign({ class: 'av-in', value: val || '', 'aria-label': label }, attrs || {}));
      return { el: h('label', { class: 'av-f' }, h('span', null, label), i), input: i };
    }
    var name = inp('Kind of need', n.name, { placeholder: 'e.g. Ice machine', maxlength: 60 });
    var group = n.group || 'other';
    var groups = h('div', { class: 'av-chips', role: 'radiogroup', 'aria-label': 'Group' });
    AV_GROUPS.forEach(function (g) {
      groups.append(h('button', { type: 'button', class: 'av-chip', role: 'radio', 'aria-checked': String(group === g.v), onclick: function (e) {
        group = g.v;
        Array.prototype.forEach.call(groups.children, function (b) { b.setAttribute('aria-checked', 'false'); });
        e.currentTarget.setAttribute('aria-checked', 'true');
      } }, g.l));
    });
    var words = inp('Words that point here', (n.words || []).join(', '), { placeholder: 'ice, ice machine, hielo' });
    function vendorBlock(title, v) {
      var f = { name: inp('Company', v && v.name, { maxlength: 60 }), phone: inp('Phone', v && v.phone, { type: 'tel', maxlength: 30 }),
        rate: inp('What we pay', v && v.rate, { placeholder: 'e.g. $95 trip + $110/hr', maxlength: 300 }),
        note: inp(title === 'Call first' ? 'Before you call' : 'When to use them', v && v.note, { maxlength: 300 }) };
      f.el = h('div', { class: 'av-eb' }, h('div', { class: 'av-eb-t' }, title), f.name.el, f.phone.el, f.rate.el, f.note.el);
      f.val = function () { return { name: f.name.input.value, phone: f.phone.input.value, rate: f.rate.input.value, note: f.note.input.value }; };
      return f;
    }
    var first = vendorBlock('Call first', n.first), backup = vendorBlock('Backup', n.backup);
    var avoids = (n.avoid || []).concat([{ name: '', why: '' }]).slice(0, 5).map(function (a) {
      var x = { name: inp('Company', a.name, { maxlength: 60 }), why: inp('Why not', a.why, { placeholder: 'e.g. $350 emergency fee, not on contract', maxlength: 300 }) };
      x.el = h('div', { class: 'av-avoid-in' }, x.name.el, x.why.el);
      return x;
    });
    var err = h('div', { class: 'av-err', role: 'alert', hidden: true });
    function oops(e) { err.hidden = false; err.textContent = e && e.message ? e.message : 'Couldn’t save. Try again.'; }
    var save = h('button', { type: 'button', class: 'av-save' }, 'Save vendors');
    save.addEventListener('click', function () {
      save.disabled = true; save.textContent = 'Saving…'; err.hidden = true;
      var data = { id: need ? n.id : '', name: name.input.value, group: group, words: words.input.value, first: first.val(), backup: backup.val(),
        avoid: avoids.map(function (a) { return { name: a.name.input.value, why: a.why.input.value }; }) };
      send('need', data).then(function () {
        var id = need ? n.id : (state.needs[state.needs.length - 1] || {}).id;
        done((state.needs || []).filter(function (x) { return x.id === id; })[0] || null, false);
      }, function (e) { save.disabled = false; save.textContent = 'Save vendors'; oops(e); });
    });
    var foot = h('div', { class: 'av-foot' }, h('button', { type: 'button', class: 'av-link', onclick: function () { done(need || null, true); } }, 'Cancel'));
    if (need) {
      var drop = h('button', { type: 'button', class: 'av-link bad' }, 'Take off the list');
      drop.addEventListener('click', function () {
        if (drop.dataset.sure !== '1') { drop.dataset.sure = '1'; drop.textContent = 'Take “' + n.name + '” off the list?'; return; }
        send('drop', { id: n.id }).then(function () { done(null, false); }, oops);
      });
      foot.append(drop);
    }
    box.append(h('div', { class: 'av-need' }, need ? 'Edit ' + n.name : 'Add a kind of need'),
      name.el, h('div', { class: 'av-f' }, h('span', null, 'Group'), groups),
      words.el, h('div', { class: 'av-why' }, 'Separate them with commas. A repair ticket that says one of these suggests this vendor.'),
      first.el, backup.el,
      h('div', { class: 'av-eb bad' }, h('div', { class: 'av-eb-t' }, 'Don’t call for this'), avoids.map(function (a) { return a.el; })),
      err, save, foot);
    return box;
  }

  // ----- the card on a ticket -----

  function avTicketCard(sub, def) {
    if (!sub || !avWants(def, sub.values)) return null;
    var ticket = sub.formId + '/' + sub.id;
    var box = h('div', { class: 'av-wrap' }, h('div', { class: 'of-cat' }, 'Approved vendor'));
    var card = h('div', { class: 'av-card' }, h('div', { class: 'av-quiet' }, 'Looking up who to call…'));
    box.append(card);
    var choosing = false, editing = null;
    var strong = (def.vendorHint && def.vendorHint.strong) || [];

    function needOf(id) { return (state.needs || []).filter(function (n) { return n.id === id; })[0] || null; }
    function current() {
      var p = (state.picks || {})[ticket];
      if (p && needOf(p.need)) return { need: needOf(p.need), picked: p };
      var m = avMatch(state.needs, sub.values, strong);
      return m ? { need: m.need, words: m.words } : null;
    }

    function draw() {
      card.innerHTML = '';
      if (editing) {
        card.append(editor(editing.need, function (saved, cancelled) {
          var made = !editing.need && saved && !cancelled;
          editing = null;
          if (made) return send('pick', { ticket: ticket, need: saved.id }).then(draw, draw);
          draw();
        }));
        return;
      }
      var cur = current();
      if (!cur || choosing) return drawChoose(cur);
      var n = cur.need;
      card.append(h('div', { class: 'av-top' },
        h('div', null, h('div', { class: 'av-need' }, n.name),
          h('div', { class: 'av-why' }, cur.picked ? 'Picked by ' + (cur.picked.by || 'someone') + ' · ' + when(cur.picked.at)
            : 'From the ticket: “' + cur.words.slice(0, 2).join('”, “') + '”')),
        h('button', { type: 'button', class: 'av-link', onclick: function () { choosing = true; draw(); } }, 'Not this?')));
      needBody(n, function () { editing = { need: n }; draw(); }).forEach(function (el) { card.append(el); });
      card.append(h('div', { class: 'av-foot' },
        n.at ? h('span', null, 'Updated ' + when(n.at) + (n.by ? ' by ' + n.by : '')) : h('span'),
        h('button', { type: 'button', class: 'av-link', onclick: function () { editing = { need: n }; draw(); } }, 'Edit ' + n.name)));
    }

    function drawChoose(cur) {
      card.append(h('div', { class: 'av-need' }, cur ? 'Which kind of need is it?' : 'Which kind of need is this?'),
        h('div', { class: 'av-why' }, cur ? 'Pick the right one. It stays with this ticket.' : 'Nothing in the ticket points to one yet. Pick it and the vendor shows here.'));
      var chips = h('div', { class: 'av-chips' });
      (state.needs || []).forEach(function (n) {
        chips.append(h('button', { type: 'button', class: 'av-chip', 'aria-checked': String(!!cur && cur.need.id === n.id), onclick: function () { pick(n.id); } }, n.name));
      });
      chips.append(h('button', { type: 'button', class: 'av-chip av-add', onclick: function () { editing = { need: null }; choosing = false; draw(); } }, '+ Add a kind of need'));
      card.append(chips);
      var row = h('div', { class: 'av-foot' });
      if ((state.picks || {})[ticket]) row.append(h('button', { type: 'button', class: 'av-link', onclick: function () { pick(''); } }, 'Go by the ticket’s words'));
      if (cur) row.append(h('button', { type: 'button', class: 'av-link', onclick: function () { choosing = false; draw(); } }, 'Cancel'));
      card.append(row);
    }

    function pick(id) {
      card.classList.add('busy');
      send('pick', { ticket: ticket, need: id }).then(function () { choosing = false; card.classList.remove('busy'); draw(); },
        function (e) {
          card.classList.remove('busy');
          card.append(h('div', { class: 'av-err', role: 'alert' }, e.message || 'Couldn’t save. Try again.'));
        });
    }

    load(true).then(draw, function (e) {
      card.innerHTML = '';
      card.append(h('div', { class: 'av-quiet' }, e.message || 'Couldn’t load the approved vendors.'));
    });
    return box;
  }

  // ----- the page: Approved Vendors under Requests -----

  var pg = { open: '', editing: false, q: '', err: '' };
  function root() { return document.getElementById('vendorsRoot'); }
  function onPage() { var v = document.getElementById('vendorsView'); return !!(v && v.classList.contains('active')); }
  // Team Leads and up, like Hospitality Supplies (the server says who keeps it).
  function avShown() { return !(typeof scHidden === 'function' && scHidden()); }

  function fromAddress() {
    var k = '';
    try { k = decodeURIComponent(location.hash.slice(1)); } catch (e) { k = ''; }
    pg.open = /^[a-z0-9]{1,24}$/.test(k) ? k : '';
    pg.editing = false;
  }
  function setHash(key, how) {
    if (!window.history || !history.pushState || !onPage()) return;
    var hash = key ? '#' + key : '';
    if (location.hash === hash) return;
    history[how === 'push' ? 'pushState' : 'replaceState']({ view: 'vendors' }, '', location.pathname + location.search + hash);
  }
  function go(key) {
    pg.open = key; pg.editing = false;
    setHash(key, 'push');
    render();
    window.scrollTo({ top: 0 });
  }
  function back() {
    if (location.hash && history.state && history.state.view === 'vendors') history.back();
    else go('');
  }

  function render() {
    var r = root();
    if (!r) return;
    r.innerHTML = '';
    if (!state) {
      r.append(h('div', { class: 'av-quiet av-pad' }, pg.err || 'Loading the approved vendors…'));
      return;
    }
    var keeper = !!state.keeper;
    if (pg.open === 'new' && keeper) {
      r.append(pageBack(), h('div', { class: 'av-card' }, editor(null, function (saved, cancelled) {
        if (saved && !cancelled) { pg.open = saved.id; setHash(saved.id, 'replace'); render(); }
        else back();
      })));
      return;
    }
    var need = (state.needs || []).filter(function (n) { return n.id === pg.open; })[0];
    if (need) return drawNeed(r, need, keeper);
    drawList(r, keeper);
  }
  function pageBack() {
    return h('button', { type: 'button', class: 'av-back', onclick: back }, svg('<path d="m15 18-6-6 6-6"/>'), 'Approved Vendors');
  }

  function drawNeed(r, n, keeper) {
    r.append(pageBack());
    if (pg.editing) {
      r.append(h('div', { class: 'av-card' }, editor(n, function (saved) {
        pg.editing = false;
        if (!saved) { pg.open = ''; setHash('', 'replace'); }
        render();
        window.scrollTo({ top: 0 });
      })));
      return;
    }
    var edit = function () { pg.editing = true; render(); };
    r.append(h('div', { class: 'av-banner' },
      h('div', { class: 'av-banner-l' }, n.name),
      h('div', { class: 'av-banner-big' }, n.first ? 'Call ' + n.first.name : 'No approved vendor yet'),
      n.first && n.first.rate ? h('div', { class: 'av-banner-d' }, n.first.rate) : null));
    r.append(h('div', { class: 'av-card' }, needBody(n, keeper ? edit : null)));
    var words = (n.words || []).slice(0, 8).join(', ');
    r.append(h('div', { class: 'av-foot av-pad' },
      h('span', null, (n.at ? 'Updated ' + when(n.at) + (n.by ? ' by ' + n.by : '') + '. ' : '') + (words ? 'Repair tickets that say ' + words + ' suggest it.' : '')),
      keeper ? h('button', { type: 'button', class: 'av-link', onclick: edit }, 'Edit') : null));
  }

  function drawList(r, keeper) {
    var listBox = h('div');
    var search = h('input', { class: 'av-search', type: 'search', placeholder: 'What needs fixing? (fryer, ice, AC…)', 'aria-label': 'Find a vendor', value: pg.q });
    search.addEventListener('input', function () { pg.q = search.value; drawRows(); });
    r.append(h('div', { class: 'av-head' },
      h('h2', { class: 'av-h1' }, 'Approved Vendors'),
      h('p', { class: 'av-sub' }, 'Who we call for what, and what it costs. ' + (keeper ? 'You keep this list, and it shows on repair tickets.' : 'Kept by the Admin Team.'))),
      search, listBox);
    function drawRows() {
      listBox.innerHTML = '';
      var found = avFind(state.needs, pg.q);
      if (!found.length) listBox.append(h('div', { class: 'av-none av-gap' }, 'Nothing on the list matches “' + pg.q + '”.',
        keeper ? h('button', { type: 'button', class: 'av-link', onclick: function () { go('new'); } }, 'Add it') : null));
      AV_GROUPS.forEach(function (g) {
        var rows = found.filter(function (n) { return (n.group || 'other') === g.v; });
        if (!rows.length) return;
        listBox.append(h('div', { class: 'av-eyebrow' }, g.l), h('div', { class: 'av-rows' }, rows.map(function (n) {
          return h('button', { type: 'button', class: 'av-row', onclick: function () { go(n.id); } },
            h('span', { class: 'av-row-ic' }, svg(GROUP_IC[g.v], 20)),
            h('span', { class: 'av-row-t' }, h('b', null, n.name),
              h('span', { class: n.first ? '' : 'av-muted' }, n.first ? 'Call ' + n.first.name : 'No approved vendor yet')),
            h('span', { class: 'av-chev', 'aria-hidden': 'true' }, '›'));
        })));
      });
      if (keeper) listBox.append(h('button', { type: 'button', class: 'av-addrow', onclick: function () { go('new'); } }, '+ Add a kind of need'));
    }
    drawRows();
  }

  function avActivate() {
    fromAddress();
    render();
    load(false).then(function () { pg.err = ''; render(); }, function (e) {
      pg.err = e.status === 401 || e.status === 403 ? 'Approved vendors are for Team Leads and up.' : (e.message || 'Couldn’t load the approved vendors.');
      render();
    });
  }
  window.addEventListener('popstate', function () { if (onPage()) { fromAddress(); render(); } });

  global.avTicketCard = avTicketCard;
  global.avMatch = avMatch;
  global.avShown = avShown;
  global.avActivate = avActivate;
})(typeof window !== 'undefined' ? window : this);
