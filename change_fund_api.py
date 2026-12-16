"""Emergency change orders (Tim, Dec 14 2026: "Team leads ... should have a
small request button if we are short on change fund and need an emergency
order"). The change fund's regular order moved to Admin → Change Fund; a
Team Lead's Safe Count page keeps the order on its way and this one ask.

A Team Lead (or anyone up from there) asks: what is short, if they know,
and a line of note. The ones who order the change fund (`keeper()`: a
director, the manager PIN, the Admin Team) see it first on their Needs you
list, in red, and on Admin → Change Fund, where marking an order placed
answers it ("ordered"), or they mark it handled another way with a line
on how. The one who asked can take it back. Only one ask stands at a time:
a second leader sees the first one's and doesn't send another.

Storage: one Firebase record per event under changeFund/events/<id>,
written once and never changed (the Pass's way, like roster_off_api.py),
so two servers overlapping during a deploy can't wipe each other's work.
Not a saved-state section; never goes through /api/state/sync. Each record
carries the page's own id for it (`cid`), so a phone that sends it again
after losing signal doesn't ask twice.

  GET  /api/change-fund/asks                       Team Leads and up
        {asks: open ones, and those closed in the last RECENT_DAYS}
  POST /api/change-fund/events  {type, cid, data}
        ask       {short: [item keys], note}        Team Leads and up
        close     {of, how: ordered|handled, note}  the keepers
        withdraw  {of}                              the one who asked, or a keeper
"""
import re
import secrets
import threading
import time

from flask import jsonify, request

ROOT = 'changeFund'
LEADS = ('director', 'manager', 'admin', 'lead')
# The bills and coin rolls a change order holds (safe-order.js SO_ITEMS).
ITEMS = ('1', '5', '10', '20', '50', '100', 'Nickels', 'Dimes', 'Quarters')
EVENT_TYPES = ('ask', 'close', 'withdraw')
CLOSE_HOW = ('ordered', 'handled')
NOTE_MAX = 200
MAX_BODY = 4_000
RECENT_DAYS = 2


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _text(v, cap):
    return re.sub(r'\s+', ' ', str(v or '')).strip()[:cap] if isinstance(v, (str, int, float)) else ''


def clean_ask(d):
    if not isinstance(d, dict):
        raise Refused('Too much at once.')
    short = d.get('short') or []
    if not isinstance(short, list) or any(k not in ITEMS for k in short):
        raise Refused('Pick from the bills and coin listed.')
    return {'short': [k for k in ITEMS if k in short], 'note': _text(d.get('note'), NOTE_MAX)}


def fold(events):
    """Every ask ({id: ask}) as it stands now."""
    asks = {}
    for e in sorted(events, key=lambda e: e['id']):
        d = e.get('data') or {}
        if e.get('type') == 'ask':
            asks[e['id']] = {'id': e['id'], 'at': e['at'], 'by': e.get('byName') or '', 'byId': e.get('by') or '',
                             'short': d.get('short') or [], 'note': d.get('note') or '', 'status': 'open'}
        else:
            a = asks.get(d.get('of'))
            if not a or a['status'] != 'open':
                continue
            a.update({'status': 'withdrawn' if e['type'] == 'withdraw' else d.get('how') or 'handled',
                      'closedAt': e['at'], 'closedBy': e.get('byName') or ''})
            if d.get('note'):
                a['closeNote'] = d['note']
    return asks


def shown(asks, now_ms):
    """Open asks, and the ones closed lately, newest first."""
    since = now_ms - RECENT_DAYS * 86400 * 1000
    out = [a for a in asks.values() if a['status'] == 'open' or (a.get('closedAt') or 0) >= since]
    out.sort(key=lambda a: a['at'], reverse=True)
    return out


class Store:
    """Every event in memory, read once from Firebase and written through;
    another server's events are picked up every SYNC_SECONDS, reading only
    what's new (ids start with their time)."""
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
                print(f'[CHANGE FUND] not read: {type(e).__name__}')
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
            print(f'[CHANGE FUND] event not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev


def register(app, me, keeper, ref):
    """Add /api/change-fund to the app. `me()` is the signed-in person ({id,
    name, role}) or None; `keeper()` says whether they order the change fund;
    `ref(path)` a Firebase reference."""
    store = Store(ref)
    app.extensions['change_fund_store'] = store

    def leader():
        p = me()
        if not p:
            raise Refused('Sign in with your clock-in PIN first.', 401)
        if p['role'] not in LEADS:
            raise Refused('Team Leads and up ask for change.', 403)
        return p

    @app.after_request
    def _change_fund_never_cached(resp):
        if request.path.startswith('/api/change-fund'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _change_fund_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _change_fund_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503

    @app.route('/api/change-fund/asks')
    def change_fund_asks():
        leader()
        store.ensure()
        return jsonify({'asks': shown(fold(store.events.values()), int(time.time() * 1000)), 'keeper': bool(keeper())})

    @app.route('/api/change-fund/events', methods=['POST'])
    def change_fund_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = leader()
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), _text(body.get('cid'), 40)
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        store.ensure(force=True)                        # a second leader may have asked a moment ago
        with store.lock:
            same = store.by_cid(cid)
            if same:                                    # sent again after losing signal: already kept
                return jsonify({'ok': True, 'id': same['id'], 'again': True, 'asks': shown(fold(store.events.values()), int(time.time() * 1000))})
            asks = fold(store.events.values())
            if typ == 'ask':
                data = clean_ask(body.get('data'))
                open_ask = next((a for a in asks.values() if a['status'] == 'open'), None)
                if open_ask:
                    raise Refused(f'{open_ask["by"] or "A leader"} already asked. The Admin Team has it.', 409)
            else:
                d = body.get('data') if isinstance(body.get('data'), dict) else {}
                target = asks.get(_text(d.get('of'), 40))
                if not target:
                    raise Refused('That ask isn’t here any more.', 404)
                if target['status'] != 'open':
                    raise Refused('That ask was already answered.', 409)
                if typ == 'close':
                    if not keeper():
                        raise Refused('The Admin Team answers these.', 403)
                    how = d.get('how')
                    if how not in CLOSE_HOW:
                        raise Refused('Ordered, or handled another way?')
                    data = {'of': target['id'], 'how': how, 'note': _text(d.get('note'), NOTE_MAX)}
                else:
                    if target['byId'] != p['id'] and not keeper():
                        raise Refused('Only the leader who asked can take it back.', 403)
                    data = {'of': target['id']}
            at, eid = store.next_id()
            ev = {'id': eid, 'at': at, 'type': typ, 'by': p['id'], 'byName': p['name'], 'data': data}
            if cid:
                ev['cid'] = cid
            store.append(ev)
            out = shown(fold(store.events.values()), int(time.time() * 1000))
        return jsonify({'ok': True, 'id': eid, 'asks': out})
