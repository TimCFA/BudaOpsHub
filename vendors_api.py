"""Approved vendors (Tim, Dec 11 2026: "a way to recommend approved vendors
based on what the need is. We've had an issue with calling out the wrong
vendors and paying way more than we should because of it"; then "we likely
don't need an entire page dedicated to it ... it should just show up as a
suggestion for the admin employee who is picking up the ticket to resolve
it").

A page of its own under Requests, Approved Vendors (/vendors; Tim, Dec 11
2026, after all: "Honestly we should have a page with our list of approved
vendors ... We do still want to have the suggestion card on the form
submission"): every kind of need by group, who to call for it, and the same
detail the ticket shows; Team Leads and up read it, the keepers change it.
And a ticket in the Forms inbox from a form that asks for
it (`vendorHint` in form-definitions.js: the Repair or Supply Request when
something is broken) shows which approved vendor to call for that kind of
need: who to call first (what we pay, what to check before calling, the
number), the backup, and who not to call for it and why. The kind of need is
worked out from the ticket's own words (static/js/vendors.js, `avMatch`);
whoever picks the ticket up can choose another, and that choice is kept
for the ticket. The same card keeps the list: a kind of need, the words that
point to it, its vendors.

Who: the keepers, the Forms inbox's readers (app.py _turnover_access: a
director, the manager PIN, the Admin Team), change the list and pick for a
ticket. Team Leads read the list (they are the ones on shift when something
breaks), never the tickets' picks. Team Members and Trainers see nothing.

Storage: one Firebase record per event under vendors/events/<id>, written
once and never changed (hospitality_api.py's way); what stands is folded
from them. Never a saved-state section, so it never touches
/api/state/sync. Each record carries the page's own id (`cid`) so a phone
that sends it twice keeps it once.

  GET  /api/vendors                          the list (Team Leads and up); each ticket's pick (keepers)
  POST /api/vendors/events {type, cid, data}
        need  {id?, name, group, words, first, backup, avoid}   add or change one kind of need
        drop  {id}                                       take one off the list
        pick  {ticket, need}                             this ticket's kind of need ('' = back to the words)
"""
import re
import secrets
import threading
import time

from flask import jsonify, request

ROOT = 'vendors'
EVENT_TYPES = ('need', 'drop', 'pick')
NAME_MAX = 60
WORD_MAX = 30
WORDS_MAX = 30
NOTE_MAX = 300
PHONE_MAX = 30
AVOID_MAX = 5
MAX_BODY = 20_000
TICKET_RE = re.compile(r'^[a-z][a-z0-9_]{0,47}/[0-9a-f]{8,24}$')
NEED_ID_RE = re.compile(r'^[a-z0-9]{1,24}$')
GROUPS = ('kitchen', 'building', 'other')      # Kitchen equipment, The building, Everything else
READERS = ('lead', 'admin', 'director')

# The kinds of need the store calls someone out for, as a start: no vendor
# is filled in (the Admin Team adds the store's own), and any of them can be
# renamed, changed or taken off. The words are what a team member is likely
# to type on the repair form; Spanish too, since the kitchen fills it in.
STARTING_NEEDS = [
    {'id': 'fryers', 'group': 'kitchen', 'name': 'Fryers and filtration',
     'words': ['fryer', 'fryers', 'frier', 'filter', 'filtration', 'oil', 'freidora']},
    {'id': 'cold', 'group': 'kitchen', 'name': 'Walk-in, freezer and reach-ins',
     'words': ['walk-in', 'walk in', 'walkin', 'cooler', 'freezer', 'reach-in', 'reach in', 'fridge', 'refrigerator', 'refrigeration',
               'congelador', 'refrigerador', 'cámara fría']},
    {'id': 'ice', 'group': 'kitchen', 'name': 'Ice machine', 'words': ['ice', 'ice machine', 'hielo']},
    {'id': 'cooking', 'group': 'kitchen', 'name': 'Grills, ovens and holding cabinets',
     'words': ['grill', 'grills', 'oven', 'toaster', 'holding cabinet', 'hhc', 'warmer', 'pressure', 'parrilla', 'horno']},
    {'id': 'drinks', 'group': 'kitchen', 'name': 'Drinks and dispensers',
     'words': ['tea', 'lemonade', 'soda', 'fountain', 'dispenser', 'drink', 'beverage', 'coffee', 'carbonator', 'co2']},
    {'id': 'plumbing', 'group': 'building', 'name': 'Plumbing and drains',
     'words': ['plumbing', 'sink', 'drain', 'toilet', 'leak', 'leaking', 'faucet', 'clog', 'clogged', 'water heater', 'grease trap',
               'fuga', 'baño', 'lavabo']},
    {'id': 'hvac', 'group': 'building', 'name': 'AC and heat',
     'words': ['ac', 'a/c', 'air conditioning', 'air conditioner', 'hvac', 'heat', 'heater', 'thermostat', 'aire']},
    {'id': 'electrical', 'group': 'building', 'name': 'Electrical and lights',
     'words': ['electrical', 'electric', 'outlet', 'breaker', 'power', 'light', 'lights', 'bulb', 'luz', 'luces']},
    {'id': 'hood', 'group': 'kitchen', 'name': 'Hood and exhaust', 'words': ['hood', 'exhaust', 'vent', 'campana']},
    {'id': 'pests', 'group': 'building', 'name': 'Pests', 'words': ['pest', 'pests', 'bug', 'bugs', 'roach', 'roaches', 'ants', 'mouse', 'mice', 'rat', 'flies',
                                              'plaga', 'cucaracha']},
    {'id': 'doors', 'group': 'building', 'name': 'Doors, locks and glass', 'words': ['door', 'doors', 'lock', 'locks', 'key', 'glass', 'window', 'puerta']},
    {'id': 'tech', 'group': 'other', 'name': 'Registers, headsets and screens',
     'words': ['pos', 'register', 'ipos', 'tablet', 'headset', 'headsets', 'printer', 'kds', 'screen', 'monitor', 'internet', 'wifi',
               'speaker', 'audífono']},
    {'id': 'outside', 'group': 'building', 'name': 'Outside, parking and signs',
     'words': ['parking', 'lot', 'landscaping', 'sign', 'signs', 'dumpster', 'sprinkler', 'canopy', 'pothole']},
]


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _text(v, cap):
    return re.sub(r'\s+', ' ', str(v or '')).strip()[:cap] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ''


def _phone(v):
    """What someone types for a number, kept as typed but only the parts a
    phone number has (digits, spaces, + ( ) - . and an "ext")."""
    s = _text(v, PHONE_MAX)
    return s if re.fullmatch(r'[0-9 +().\-x#extEXT]*', s) and sum(c.isdigit() for c in s) >= 3 else ''


def _vendor(v):
    if not isinstance(v, dict):
        return None
    name = _text(v.get('name'), NAME_MAX)
    if not name:
        return None
    return {'name': name, 'phone': _phone(v.get('phone')), 'rate': _text(v.get('rate'), NOTE_MAX),
            'note': _text(v.get('note'), NOTE_MAX)}


def clean_words(words):
    if isinstance(words, str):
        words = words.split(',')
    out = []
    for w in words if isinstance(words, list) else []:
        w = _text(w, WORD_MAX).lower()
        if w and w not in out:
            out.append(w)
    return out[:WORDS_MAX]


def clean_need(d, known):
    """A kind of need from a phone → the record kept, or Refused."""
    name = _text(d.get('name'), NAME_MAX)
    if len(name) < 2:
        raise Refused('Name the kind of need, like "Ice machine".')
    nid = str(d.get('id') or '')
    if nid and not NEED_ID_RE.match(nid):
        raise Refused('Unknown kind of need.')
    if not nid:
        base = re.sub(r'[^a-z0-9]', '', name.lower())[:16] or 'need'
        nid = base if base not in known else f'{base[:12]}{secrets.token_hex(2)}'
    first, backup = _vendor(d.get('first')), _vendor(d.get('backup'))
    if backup and not first:
        first, backup = backup, None
    avoid = []
    for a in d.get('avoid') if isinstance(d.get('avoid'), list) else []:
        if isinstance(a, dict) and _text(a.get('name'), NAME_MAX):
            avoid.append({'name': _text(a.get('name'), NAME_MAX), 'why': _text(a.get('why'), NOTE_MAX)})
    group = d.get('group') if d.get('group') in GROUPS else 'other'
    return {'id': nid, 'name': name, 'group': group, 'words': clean_words(d.get('words')), 'first': first, 'backup': backup,
            'avoid': avoid[:AVOID_MAX]}


def fold(events):
    """What stands: the kinds of need in their order (the starting list until
    one is changed) and each ticket's chosen kind."""
    needs = {n['id']: dict(n, words=list(n['words']), first=None, backup=None, avoid=[], at=0, by='')
             for n in STARTING_NEEDS}
    order = [n['id'] for n in STARTING_NEEDS]
    picks = {}
    for e in sorted(events, key=lambda e: e['id']):
        t, d = e.get('type'), e.get('data') or {}
        if t == 'need' and isinstance(d.get('need'), dict) and d['need'].get('id'):
            n = d['need']
            if n['id'] not in needs or n['id'] not in order:
                order.append(n['id'])
            needs[n['id']] = dict(n, at=e['at'], by=e.get('byName') or '')
        elif t == 'drop':
            if d.get('id') in order:
                order.remove(d['id'])
        elif t == 'pick' and d.get('ticket'):
            if d.get('need'):
                picks[d['ticket']] = {'need': d['need'], 'by': e.get('byName') or '', 'at': e['at']}
            else:
                picks.pop(d['ticket'], None)
    return {'needs': [needs[i] for i in order], 'picks': picks}


class Store:
    """The events, kept in memory once read; another server's events are
    picked up every SYNC_SECONDS, reading only what's new (ids start with
    their time)."""
    SYNC_SECONDS = 60
    OVERLAP_MS = 10 * 60 * 1000

    def __init__(self, ref):
        self.ref = ref
        self.lock = threading.RLock()
        self.reset()

    def reset(self):
        self.events, self.loaded, self.synced, self.last_at = {}, False, 0, 0

    def ensure(self, force=False):
        if self.loaded and not force and time.time() - self.synced < self.SYNC_SECONDS:
            return
        with self.lock:
            if self.loaded and not force and time.time() - self.synced < self.SYNC_SECONDS:
                return
            try:
                ref = self.ref(f'{ROOT}/events')
                if self.loaded and hasattr(ref, 'order_by_key'):
                    raw = ref.order_by_key().start_at(f'{max(0, self.last_at - self.OVERLAP_MS):013d}').get()
                else:
                    raw = ref.get()
            except Exception as e:
                print(f'[VENDORS] not read: {type(e).__name__}')
                if self.loaded:
                    return
                raise Unavailable()
            for k, v in (raw or {}).items():
                if isinstance(v, dict) and v.get('id') == k and v.get('type') in EVENT_TYPES and isinstance(v.get('data'), dict):
                    self.events.setdefault(k, v)
                    self.last_at = max(self.last_at, v.get('at') or 0)
            self.loaded, self.synced = True, time.time()

    def by_cid(self, cid):
        return next((e for e in self.events.values() if cid and e.get('cid') == cid), None)

    def next_id(self):
        at = max(int(time.time() * 1000), self.last_at + 1)
        self.last_at = at
        return at, f'{at:013d}-{secrets.token_hex(3)}'

    def append(self, ev):
        try:
            self.ref(f'{ROOT}/events/{ev["id"]}').set(ev)
        except Exception as e:
            print(f'[VENDORS] event not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev


def register(app, me, keeper, ref):
    """Add /api/vendors to the app. `me()` is the signed-in person ({id, name,
    role}) or None; `keeper()` true for a director, the manager PIN or the
    Admin Team (the Forms inbox's readers); `ref(path)` a Firebase
    reference."""
    store = Store(ref)
    app.extensions['vendors_store'] = store

    def who():
        if not keeper():
            raise Refused('Approved vendors are for directors and the Admin Team.', 403)
        p = me() or {}
        return {'id': p.get('id') or '', 'name': p.get('name') or 'Manager'}

    def reader():
        if keeper():
            return True
        p = me()
        if not p:
            raise Refused('Sign in to see the approved vendors.', 401)
        if p.get('role') not in READERS:
            raise Refused('Approved vendors are for Team Leads and up.', 403)
        return False

    @app.after_request
    def _vendors_never_cached(resp):
        if request.path.startswith('/api/vendors'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _vendors_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _vendors_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503

    @app.route('/api/vendors')
    def vendors_get():
        is_keeper = reader()
        store.ensure()
        state = fold(store.events.values())
        if not is_keeper:
            state['picks'] = {}
        state['keeper'] = is_keeper
        return jsonify(state)

    @app.route('/api/vendors/events', methods=['POST'])
    def vendors_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = who()
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), _text(body.get('cid'), 40)
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        data = body.get('data') if isinstance(body.get('data'), dict) else {}
        with store.lock:
            store.ensure(force=True)
            same = store.by_cid(cid)
            if same:
                return jsonify({'ok': True, 'id': same['id'], 'again': True, 'state': dict(fold(store.events.values()), keeper=True)})
            state = fold(store.events.values())
            known = {n['id'] for n in state['needs']}
            if typ == 'need':
                n = clean_need(data, known | {s['id'] for s in STARTING_NEEDS})
                if not data.get('id') and any(x['name'].lower() == n['name'].lower() for x in state['needs']):
                    raise Refused(f'“{n["name"]}” is already on the list.', 409)
                data = {'need': n}
            elif typ == 'drop':
                nid = str(data.get('id') or '')
                if nid not in known:
                    raise Refused('That kind of need isn’t on the list.', 404)
                data = {'id': nid}
            elif typ == 'pick':
                ticket = str(data.get('ticket') or '')
                if not TICKET_RE.match(ticket):
                    raise Refused('Which ticket?')
                nid = str(data.get('need') or '')
                if nid and nid not in known:
                    raise Refused('That kind of need isn’t on the list.', 404)
                data = {'ticket': ticket, 'need': nid}
            at, eid = store.next_id()
            ev = {'id': eid, 'at': at, 'type': typ, 'by': p['id'], 'byName': p['name'], 'data': data}
            if cid:
                ev['cid'] = cid
            store.append(ev)
            return jsonify({'ok': True, 'id': eid, 'state': dict(fold(store.events.values()), keeper=True)})
