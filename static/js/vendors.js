// Approved vendors on a ticket (Tim, Dec 11 2026: "We've had an issue with
// calling out the wrong vendors and paying way more than we should"; "it
// should just show up as a suggestion for the admin employee who is picking
// up the ticket to resolve it"). vendors_api.py has the rules and who may
// read them (the Forms inbox's readers: a director, the manager PIN, the
// Admin Team).
//
// A ticket from a form with `vendorHint` (form-definitions.js) shows one
// card under its answers: the kind of need, worked out from the ticket's
// own words (`avMatch`; the "What is broken?" answer counts most), who to
// call first with what we pay and what to check first, the backup, and who
// not to call for it. "Not this" picks another kind for the ticket, kept on
// the server. The card keeps the list too: Edit changes one kind of need,
// "Add a kind of need" adds one. Nothing here is shown to anyone else.
// Prefix `av`; its look is static/css/vendors.css. English only (the Admin
// Team and directors).
(function (global) {
  'use strict';

  // ----- the matching, pure (tests/test_vendors.py runs it in node) -----

  function avNorm(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9/]+/g, ' ').trim();
  }

  // Every answer on the ticket as words, the "What is broken?" answer three
  // times over: it names the thing.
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
  // one in the lead answer counts three times. A tie goes to the earlier kind
  // on the list.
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

  // Should this ticket get the card? `vendorHint: true`, or
  // `{ skipIf: { field, eq } }` (the Repair or Supply Request skips supplies).
  function avWants(def, values) {
    var h = def && def.vendorHint;
    if (!h) return false;
    var s = h.skipIf;
    return !(s && values && values[s.field] === s.eq);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { avMatch: avMatch, avWants: avWants, avNorm: avNorm };
    return;
  }

  // ----- the card -----

  var base = function () { return typeof API_BASE === 'string' ? API_BASE : ''; };
  var state = null;            // what /api/vendors sent: { needs, picks }

  function api(method, path, body) {
    return fetch(base() + '/api/vendors' + path, {
      method: method, credentials: 'same-origin', cache: 'no-store',
      headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) throw new Error(j.error || 'Couldn’t reach the server. Try again in a moment.');
        return j;
      });
    });
  }
  function send(type, data) {
    var cid = 'av' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    return api('POST', '/events', { type: type, cid: cid, data: data }).then(function (j) { if (j.state) state = j.state; return j; });
  }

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

  var PHONE_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg>';
  function callBtn(v, quiet) {
    if (!v.phone) return null;
    var a = h('a', { class: 'av-call' + (quiet ? ' quiet' : ''), href: 'tel:' + v.phone.replace(/[^0-9+]/g, '') });
    a.innerHTML = PHONE_SVG;
    a.append('Call ' + v.phone);
    return a;
  }
  function when(ms) {
    return ms ? new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  }

  // The card for one ticket. Returns its element at once and fills it once
  // the list is in.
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
      if (editing) return drawEdit();
      var cur = current();
      if (!cur || choosing) return drawChoose(cur);
      var n = cur.need;
      card.append(h('div', { class: 'av-top' },
        h('div', null, h('div', { class: 'av-need' }, n.name),
          h('div', { class: 'av-why' }, cur.picked ? 'Picked by ' + (cur.picked.by || 'someone') + ' · ' + when(cur.picked.at)
            : 'From the ticket: “' + cur.words.slice(0, 2).join('”, “') + '”')),
        h('button', { type: 'button', class: 'av-link', onclick: function () { choosing = true; draw(); } }, 'Not this?')));
      if (n.first) {
        card.append(h('div', { class: 'av-first' },
          h('span', { class: 'av-pill good' }, 'Call first'),
          h('div', { class: 'av-name' }, n.first.name),
          n.first.rate ? h('div', { class: 'av-kv' }, h('b', null, 'What we pay: '), n.first.rate) : null,
          n.first.note ? h('div', { class: 'av-kv' }, h('b', null, 'Before you call: '), n.first.note) : null,
          callBtn(n.first)));
      } else {
        card.append(h('div', { class: 'av-none' }, 'No approved vendor for ' + n.name.toLowerCase() + ' yet.',
          h('button', { type: 'button', class: 'av-link', onclick: function () { editing = { need: n }; draw(); } }, 'Add one')));
      }
      if (n.backup) {
        card.append(h('div', { class: 'av-backup' },
          h('div', null, h('span', { class: 'av-pill' }, 'Backup'), h('div', { class: 'av-name sm' }, n.backup.name),
            n.backup.rate ? h('div', { class: 'av-kv' }, n.backup.rate) : null,
            n.backup.note ? h('div', { class: 'av-kv' }, n.backup.note) : null),
          callBtn(n.backup, true)));
      }
      if ((n.avoid || []).length) {
        card.append(h('div', { class: 'av-avoid' }, h('div', { class: 'av-avoid-t' }, 'Don’t call for this'),
          n.avoid.map(function (a) { return h('div', { class: 'av-avoid-r' }, h('b', null, a.name), a.why ? ' · ' + a.why : ''); })));
      }
      card.append(h('div', { class: 'av-foot' },
        n.at ? h('span', null, 'Updated ' + when(n.at) + (n.by ? ' by ' + n.by : '')) : h('span'),
        h('button', { type: 'button', class: 'av-link', onclick: function () { editing = { need: n }; draw(); } }, 'Edit ' + n.name)));
    }

    function drawChoose(cur) {
      card.append(h('div', { class: 'av-need' }, cur ? 'Which kind of need is it?' : 'Which kind of need is this?'),
        h('div', { class: 'av-why' }, cur ? 'Pick the right one. It stays with this ticket.' : 'Nothing in the ticket points to one yet. Pick it and the vendor shows here.'));
      var chips = h('div', { class: 'of-chips av-chips' });
      (state.needs || []).forEach(function (n) {
        chips.append(h('button', { type: 'button', class: 'of-chip of-chip-s', 'aria-pressed': String(!!cur && cur.need.id === n.id), onclick: function () {
          pick(n.id);
        } }, n.name));
      });
      chips.append(h('button', { type: 'button', class: 'of-chip of-chip-s av-add', onclick: function () { editing = { need: null }; choosing = false; draw(); } }, '+ Add a kind of need'));
      card.append(chips);
      var row = h('div', { class: 'av-foot' });
      if ((state.picks || {})[ticket]) row.append(h('button', { type: 'button', class: 'av-link', onclick: function () { pick(''); } }, 'Go by the ticket’s words'));
      if (cur) row.append(h('button', { type: 'button', class: 'av-link', onclick: function () { choosing = false; draw(); } }, 'Cancel'));
      card.append(row);
    }

    function pick(id) {
      card.classList.add('busy');
      send('pick', { ticket: ticket, need: id }).then(function () { choosing = false; card.classList.remove('busy'); draw(); },
        function (e) { card.classList.remove('busy'); oops(e); });
    }
    function oops(e) {
      var m = card.querySelector('.av-err') || h('div', { class: 'av-err', role: 'alert' });
      m.textContent = e && e.message ? e.message : 'Couldn’t save. Try again.';
      card.append(m);
    }

    // One kind of need, every line of it.
    function drawEdit() {
      var n = editing.need || { name: '', words: [], first: null, backup: null, avoid: [] };
      function inp(label, val, attrs) {
        var i = h('input', Object.assign({ class: 'of-input av-in', value: val || '', 'aria-label': label }, attrs || {}));
        return { el: h('label', { class: 'av-f' }, h('span', null, label), i), input: i };
      }
      var name = inp('Kind of need', n.name, { placeholder: 'e.g. Ice machine', maxlength: 60 });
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
      card.append(h('div', { class: 'av-need' }, editing.need ? 'Edit ' + n.name : 'Add a kind of need'),
        name.el, words.el, h('div', { class: 'av-why' }, 'Separate them with commas. A ticket that says one of these suggests this vendor.'),
        first.el, backup.el,
        h('div', { class: 'av-eb bad' }, h('div', { class: 'av-eb-t' }, 'Don’t call for this'), avoids.map(function (a) { return a.el; })));
      var save = h('button', { type: 'button', class: 'of-submit av-save' }, 'Save vendors');
      save.addEventListener('click', function () {
        save.disabled = true; save.textContent = 'Saving…';
        var data = { id: editing.need ? n.id : '', name: name.input.value, words: words.input.value, first: first.val(), backup: backup.val(),
          avoid: avoids.map(function (a) { return { name: a.name.input.value, why: a.why.input.value }; }) };
        send('need', data).then(function (j) {
          var made = editing.need ? null : (state.needs || [])[state.needs.length - 1];
          editing = null;
          if (made) return send('pick', { ticket: ticket, need: made.id }).then(draw, draw);
          draw();
        }, function (e) { save.disabled = false; save.textContent = 'Save vendors'; oops(e); });
      });
      var foot = h('div', { class: 'av-foot' }, h('button', { type: 'button', class: 'av-link', onclick: function () { editing = null; draw(); } }, 'Cancel'));
      if (editing.need) {
        var drop = h('button', { type: 'button', class: 'av-link bad' }, 'Take off the list');
        drop.addEventListener('click', function () {
          if (drop.dataset.sure !== '1') { drop.dataset.sure = '1'; drop.textContent = 'Take “' + n.name + '” off the list?'; return; }
          send('drop', { id: n.id }).then(function () { editing = null; draw(); }, oops);
        });
        foot.append(drop);
      }
      card.append(save, foot);
    }

    api('GET', '').then(function (j) { state = j; draw(); }, function (e) {
      card.innerHTML = '';
      card.append(h('div', { class: 'av-quiet' }, e.message || 'Couldn’t load the approved vendors.'));
    });
    return box;
  }

  global.avTicketCard = avTicketCard;
  global.avMatch = avMatch;
})(typeof window !== 'undefined' ? window : this);
