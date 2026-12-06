"""Hospitality Supplies (Tim, Dec 5-6 2026: "a way to order hospitality
supplies specifically"; he approved the mock-up on Dec 6: "Yes build it
please").

The Admin Team's own document is the starting list, word for word: each
month the restaurant builds 60 hospitality kits for Remarkable Moments, so
the monthly items are ordered on or around the 15th to arrive before the
1st, against a budget of about $1,000. The "as needed" items are ordered
only when a leader in the restaurant asks for them.

Who does what:
  - the orderers (a director, the manager PIN, the Admin Team: app.py
    _turnover_access) see the month's order, tick each line as they buy it,
    mark the order placed and change the list itself (items, prices, links,
    the budget, the kit count and the order day).
  - Team Leads and up ask for items and see where their asks stand.
  - whoever is a Team Lead or up marks what arrived (it arrives at the
    restaurant).
  - Team Members and Trainers: nothing here.

Storage: one Firebase record per event under hospitality/events/<id>,
written once and never changed (celebrate_api.py's way); what stands is
folded from them. Never a saved-state section, so it never touches
/api/state/sync. Each record carries the page's own id (`cid`) so a phone
that sends it twice keeps it once.

  GET  /api/hospitality                       Team Leads and up
  POST /api/hospitality/events {type, cid, data}
        ask     {item, what, qty, note, needBy}    Team Leads and up
        unask   {of}                               its asker, or an orderer
        place   {kind, kits, lines, note}          orderers
        unplace {of}                               orderers
        arrive  {order, lines}                     Team Leads and up
        list    {items, settings}                  orderers
"""
import calendar
import re
import secrets
import threading
import time
from datetime import date as _date

from flask import jsonify, request

ROOT = 'hospitality'
LEADS = ('director', 'manager', 'admin', 'lead')
EVENT_TYPES = ('ask', 'unask', 'place', 'unplace', 'arrive', 'list')
GROUPS = ('monthly', 'asneeded')

# The Admin Team's "Hospitality Ordering" document (sent by Tim, Dec 5
# 2026), word for word where it gives a figure. Prices are its "rough
# estimate" per item; the line totals are worked out here. Its magnets line
# reads 60 x $1.25 = $165 (60 x $1.25 is $75): the unit price is kept and
# the Admin Team corrects it on the list if $165 was the real figure.
MYPROMO = 'https://www.mypromomall.com/storeitem.html?vid=20200318517&iid='
BUYERQUEST = 'https://www.buyerquest.net/chickfila/catalog/product/view/id/'
STARTING_ITEMS = [
    {'id': 'magnets', 'group': 'monthly', 'name': 'Assorted magnets', 'qty': 60, 'unit': 'each', 'price': 1.25,
     'links': ['https://www.mypromomall.com/chick-fil-a/shop/shop/home-office/magnets'], 'note': ''},
    {'id': 'cups', 'group': 'monthly', 'name': 'Stadium cups', 'qty': 60, 'unit': 'each', 'price': 0.95,
     'links': [MYPROMO + '48163'], 'note': ''},
    {'id': 'sunglasses', 'group': 'monthly', 'name': 'Sunglasses', 'qty': 60, 'unit': 'each', 'price': 1.50,
     'links': [MYPROMO + '48267'], 'note': ''},
    {'id': 'cowbells', 'group': 'monthly', 'name': 'Cow bells', 'qty': 60, 'unit': 'each', 'price': 2.35,
     'links': [MYPROMO + '108958'], 'note': ''},
    {'id': 'plushies', 'group': 'monthly', 'name': 'Cow plushies', 'qty': 1, 'unit': 'case of 125', 'price': 331,
     'links': [BUYERQUEST + '21556/'], 'note': 'A case of 125 covers two months of kits: skip it when a case is on hand.'},
    {'id': 'bigcow', 'group': 'monthly', 'name': 'Big Cow', 'qty': 1, 'unit': 'each', 'price': 107,
     'links': [BUYERQUEST + '6001/'], 'note': ''},
    {'id': 'filler', 'group': 'asneeded', 'name': 'Red crinkle cut filler', 'qty': 1, 'unit': 'bag', 'price': 12,
     'links': ['https://www.amazon.com/dp/B0DCN6LP3N'], 'note': ''},
    {'id': 'cowhat', 'group': 'asneeded', 'name': 'Cow hat or headband', 'qty': 1, 'unit': 'each', 'price': 78,
     'links': [BUYERQUEST + '6071/'], 'note': ''},
    {'id': 'balloons', 'group': 'asneeded', 'name': 'Cow balloons', 'qty': 1, 'unit': 'set of 300 (3 bags of 100)', 'price': 25,
     'links': ['https://www.amazon.com/dp/B0BRRVH48T'], 'note': ''},
    {'id': 'balloonbase', 'group': 'asneeded', 'name': 'Cow balloon base and sticks', 'qty': 1, 'unit': 'set', 'price': 23,
     'links': ['https://www.amazon.com/dp/B0B1842TR6'], 'note': ''},
    {'id': 'crayons', 'group': 'asneeded', 'name': 'Crayons', 'qty': 1, 'unit': 'box of 1000', 'price': 40,
     'links': ['https://www.amazon.com/dp/B09ZZRPZ4B'], 'note': ''},
    {'id': 'bigticket', 'group': 'asneeded', 'name': 'Big ticket items', 'qty': 1, 'unit': 'each', 'price': 0,
     'links': ['https://shop.chick-fil-a.com/collections/shop-all'], 'note': 'Say in the note what you have in mind.'},
    {'id': 'stickers', 'group': 'asneeded', 'name': 'Stickers', 'qty': 1, 'unit': 'order', 'price': 0,
     'links': ['https://studio.cfahome.com/en/create/search/media/2588887',
               'https://studio.cfahome.com/en/create/search/media/2411179',
               'https://studio.cfahome.com/en/create/search/media/2632306',
               'https://studio.cfahome.com/en/create/search/media/2411178'],
     'note': 'CFA processes sticker orders only twice a month, on the 1st and the 15th.'},
]
STARTING_SETTINGS = {'budget': 1000, 'kits': 60, 'orderDay': 15, 'remindDays': 5}

MAX_ITEMS = 60
MAX_LINES = 60
MAX_LINKS = 6
NAME_MAX = 80
NOTE_MAX = 300
UNIT_MAX = 40
LINK_MAX = 600
MAX_QTY = 10_000
MAX_PRICE = 50_000
ASK_QTY_MAX = 99
RECENT_DAYS = 45         # asks and orders shown this far back
HOME_DAYS = 3            # an ask's news stays on its asker's Home this long
ORDERS_SHOWN = 24
MAX_BODY = 40_000


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _text(v, cap):
    return re.sub(r'\s+', ' ', str(v or '')).strip()[:cap] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ''


def _iso(v):
    v = str(v or '')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v):
        return None
    try:
        return _date.fromisoformat(v)
    except ValueError:
        return None


def _num(v, lo, hi):
    """A number from a phone, or None. Money keeps its cents."""
    if isinstance(v, bool):
        return None
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    if n != n or n < lo or n > hi:
        return None
    return round(n, 2)


def _int(v, lo, hi):
    n = _num(v, lo, hi)
    return int(n) if n is not None and n == int(n) else None


def _link(v):
    s = _text(v, LINK_MAX)
    if not s:
        return ''
    if not re.match(r'^https?://', s, re.I):
        if re.match(r'^[a-z][a-z0-9+.-]*:', s, re.I):
            return ''                      # another kind of link (javascript:, mailto:...): not a store's page
        s = 'https://' + s
    return s if re.fullmatch(r'https?://[^\s<>"\']+', s, re.I) else ''


def month_add(ym, n):
    y, m = int(ym[:4]), int(ym[5:7]) + n
    while m > 12:
        y, m = y + 1, m - 12
    while m < 1:
        y, m = y - 1, m + 1
    return f'{y:04d}-{m:02d}'


def clean_items(items):
    """The list as the orderers keep it. A bad item is refused, never
    quietly dropped."""
    if not isinstance(items, list) or not items:
        raise Refused('The list needs at least one item.')
    if len(items) > MAX_ITEMS:
        raise Refused(f'Up to {MAX_ITEMS} items.')
    out, ids = [], set()
    for it in items:
        if not isinstance(it, dict):
            raise Refused('An item didn’t read.')
        name = _text(it.get('name'), NAME_MAX)
        if not name:
            raise Refused('Every item needs a name.')
        iid = re.sub(r'[^a-z0-9]', '', str(it.get('id') or '').lower())[:24] or re.sub(r'[^a-z0-9]', '', name.lower())[:16] or 'item'
        base, n = iid, 2
        while iid in ids:
            iid, n = f'{base}{n}', n + 1
        ids.add(iid)
        group = it.get('group') if it.get('group') in GROUPS else 'asneeded'
        qty = _int(it.get('qty') if it.get('qty') not in (None, '') else 1, 1, MAX_QTY)
        if qty is None:
            raise Refused(f'{name}: how many, as a whole number.')
        price = _num(it.get('price') if it.get('price') not in (None, '') else 0, 0, MAX_PRICE)
        if price is None:
            raise Refused(f'{name}: the price as dollars.')
        links = [l for l in (_link(x) for x in (it.get('links') or [])[:MAX_LINKS]) if l] if isinstance(it.get('links'), list) else []
        out.append({'id': iid, 'group': group, 'name': name, 'qty': qty, 'unit': _text(it.get('unit'), UNIT_MAX) or 'each',
                    'price': price, 'links': links, 'note': _text(it.get('note'), NOTE_MAX)})
    return out


def clean_settings(s):
    s = s if isinstance(s, dict) else {}
    budget = _num(s.get('budget', STARTING_SETTINGS['budget']), 0, 1_000_000)
    kits = _int(s.get('kits', STARTING_SETTINGS['kits']), 0, 10_000)
    day = _int(s.get('orderDay', STARTING_SETTINGS['orderDay']), 1, 28)
    remind = _int(s.get('remindDays', STARTING_SETTINGS['remindDays']), 0, 20)
    if budget is None:
        raise Refused('The budget as dollars.')
    if kits is None:
        raise Refused('How many kits, as a whole number.')
    if day is None:
        raise Refused('The order day, 1 to 28.')
    if remind is None:
        raise Refused('Reminder days, 0 to 20.')
    return {'budget': budget, 'kits': kits, 'orderDay': day, 'remindDays': remind}


def clean_lines(lines, asks):
    """An order's lines: what was bought, how many, at what price each. A
    line for an ask names it."""
    if not isinstance(lines, list) or not lines:
        raise Refused('Tick what you ordered first.')
    if len(lines) > MAX_LINES:
        raise Refused(f'Up to {MAX_LINES} lines an order.')
    out, used = [], set()
    for ln in lines:
        if not isinstance(ln, dict):
            raise Refused('A line didn’t read.')
        name = _text(ln.get('name'), NAME_MAX)
        qty = _int(ln.get('qty'), 1, MAX_QTY)
        price = _num(ln.get('price') if ln.get('price') not in (None, '') else 0, 0, MAX_PRICE)
        if not name or qty is None or price is None:
            raise Refused(f'{name or "A line"}: how many, and the price as dollars.')
        rec = {'item': re.sub(r'[^a-z0-9]', '', str(ln.get('item') or '').lower())[:24], 'name': name, 'qty': qty,
               'unit': _text(ln.get('unit'), UNIT_MAX), 'price': price, 'total': round(qty * price, 2)}
        ask = _text(ln.get('ask'), 40)
        if ask:
            a = asks.get(ask)
            if not a or a['status'] != 'waiting':
                raise Refused('One of those asks was already ordered or withdrawn. Open the page again.', 409)
            if ask in used:
                raise Refused('An ask is on the order twice.')
            used.add(ask)
            rec['ask'] = ask
        out.append(rec)
    return out


def fold(events):
    """What stands: {'items', 'settings', 'orders': {id: order},
    'asks': {id: ask}}. An ask is waiting until an order carries it
    (ordered), and arrived once that line did; withdrawn is gone."""
    items, settings, listed = None, None, None
    orders, asks = {}, {}
    for e in sorted(events, key=lambda e: e['id']):
        t, d = e.get('type'), e.get('data') or {}
        if t == 'list':
            items, settings, listed = d.get('items'), d.get('settings'), {'at': e['at'], 'by': e.get('byName') or ''}
        elif t == 'ask':
            asks[e['id']] = {'id': e['id'], 'at': e['at'], 'byId': e.get('by') or '', 'by': e.get('byName') or '',
                             'item': d.get('item') or '', 'name': d.get('name') or '', 'qty': d.get('qty') or 1,
                             'unit': d.get('unit') or '', 'note': d.get('note') or '', 'needBy': d.get('needBy') or '',
                             'status': 'waiting', 'order': None, 'changedAt': e['at']}
        elif t == 'unask':
            a = asks.get(d.get('of'))
            if a and a['status'] == 'waiting':
                a['status'], a['changedAt'], a['withdrawnBy'] = 'withdrawn', e['at'], e.get('byName') or ''
        elif t == 'place':
            lines = [dict(l, arrived=0) for l in d.get('lines') or []]
            orders[e['id']] = {'id': e['id'], 'at': e['at'], 'by': e.get('byName') or '', 'kind': d.get('kind') or 'monthly',
                               'kits': d.get('kits') or '', 'note': d.get('note') or '', 'lines': lines,
                               'total': round(sum(l['total'] for l in lines), 2)}
            for l in lines:
                a = asks.get(l.get('ask'))
                if a and a['status'] == 'waiting':
                    a['status'], a['order'], a['changedAt'] = 'ordered', e['id'], e['at']
        elif t == 'unplace':
            o = orders.pop(d.get('of'), None)
            for l in (o or {}).get('lines', []):
                a = asks.get(l.get('ask'))
                if a and a['order'] == o['id']:
                    a['status'], a['order'], a['changedAt'] = 'waiting', None, e['at']
        elif t == 'arrive':
            o = orders.get(d.get('order'))
            if not o:
                continue
            which = d.get('lines')
            for i, l in enumerate(o['lines']):
                if (which == 'all' or (isinstance(which, list) and i in which)) and not l['arrived']:
                    l['arrived'], l['arrivedBy'] = e['at'], e.get('byName') or ''
                    a = asks.get(l.get('ask'))
                    if a and a['order'] == o['id']:
                        a['status'], a['changedAt'] = 'arrived', e['at']
    return {'items': items if isinstance(items, list) else [dict(i, links=list(i['links'])) for i in STARTING_ITEMS],
            'settings': settings if isinstance(settings, dict) else dict(STARTING_SETTINGS),
            'listed': listed, 'orders': orders, 'asks': asks}


def cycle(state, today):
    """This month's order: for next month's kits, due on the order day.
    'placed' once an order for those kits stands; before the reminder window
    'early', inside it 'due', past the day 'late'."""
    s = state['settings']
    ym = today.isoformat()[:7]
    kits = month_add(ym, 1)
    due = today.replace(day=min(int(s.get('orderDay') or 15), 28))
    placed = sorted((o for o in state['orders'].values() if o['kind'] == 'monthly' and o['kits'] == kits), key=lambda o: o['at'])
    days = (due - today).days
    if placed:
        status = 'placed'
    elif days < 0:
        status = 'late'
    elif days <= int(s.get('remindDays') or 0):
        status = 'due'
    else:
        status = 'early'
    return {'kits': kits, 'kitsLabel': calendar.month_name[int(kits[5:7])], 'due': due.isoformat(), 'daysLeft': days,
            'status': status, 'order': placed[-1]['id'] if placed else None}


def order_view(o):
    left = sum(1 for l in o['lines'] if not l['arrived'])
    return dict(o, linesLeft=left, arrived=max((l['arrived'] for l in o['lines']), default=0) if not left else 0)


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
                print(f'[HOSPITALITY] not read: {type(e).__name__}')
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
            print(f'[HOSPITALITY] event not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev


def register(app, me, orderer, today, ref):
    """Add /api/hospitality to the app. `me()` is the signed-in person ({id,
    name, role}) or None; `orderer()` true for a director, the manager PIN
    or the Admin Team; `today()` the store's date (ISO); `ref(path)` a
    Firebase reference."""
    store = Store(ref)
    app.extensions['hospitality_store'] = store

    def leader():
        p = me()
        if not p:
            raise Refused('Sign in to order hospitality supplies.', 401)
        if p['role'] not in LEADS and not orderer():
            raise Refused('Hospitality supplies are for Team Leads and up.', 403)
        return p

    @app.after_request
    def _hospitality_never_cached(resp):
        if request.path.startswith('/api/hospitality'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _hospitality_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _hospitality_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503

    @app.route('/api/hospitality')
    def hospitality_get():
        p = leader()
        now = _date.fromisoformat(today())
        store.ensure()
        state = fold(store.events.values())
        is_orderer = bool(orderer())
        since = int((time.time() - RECENT_DAYS * 86400) * 1000)
        cyc = cycle(state, now)
        orders = sorted(state['orders'].values(), key=lambda o: o['at'], reverse=True)
        asks = sorted(state['asks'].values(), key=lambda a: a['at'], reverse=True)
        mine = [a for a in asks if a['byId'] == p['id'] and (a['status'] in ('waiting', 'ordered') or a['changedAt'] >= since)]
        news_since = int((time.time() - HOME_DAYS * 86400) * 1000)
        out = {
            'today': now.isoformat(),
            'orderer': is_orderer,
            'settings': state['settings'],
            'items': state['items'],
            'cycle': cyc,
            'current': order_view(state['orders'][cyc['order']]) if cyc['order'] else None,
            'mine': mine,
            'news': [{'id': a['id'], 'name': a['name'], 'status': a['status'], 'at': a['changedAt']}
                     for a in mine if a['status'] in ('ordered', 'arrived') and a['changedAt'] >= news_since],
        }
        if is_orderer:
            out['waiting'] = [a for a in reversed(asks) if a['status'] == 'waiting']
            out['recentAsks'] = [a for a in asks if a['status'] != 'waiting' and a['changedAt'] >= since]
            out['orders'] = [order_view(o) for o in orders[:ORDERS_SHOWN]]
            out['open'] = [order_view(o) for o in orders if any(not l['arrived'] for l in o['lines']) and o['id'] != cyc['order']]
            out['listed'] = state['listed']
        return jsonify(out)

    @app.route('/api/hospitality/events', methods=['POST'])
    def hospitality_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = leader()
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), _text(body.get('cid'), 40)
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        is_orderer = bool(orderer())
        if typ in ('place', 'unplace', 'list') and not is_orderer:
            raise Refused('Directors and the Admin Team place orders and keep the list.', 403)
        data = body.get('data') if isinstance(body.get('data'), dict) else {}
        with store.lock:
            store.ensure(force=True)          # another server's events first: an ask may just have been ordered
            same = store.by_cid(cid)
            if same:
                return jsonify({'ok': True, 'id': same['id'], 'again': True})
            state = fold(store.events.values())
            if typ == 'ask':
                item = re.sub(r'[^a-z0-9]', '', str(data.get('item') or '').lower())[:24]
                it = next((i for i in state['items'] if i['id'] == item), None)
                what = _text(data.get('what'), NAME_MAX)
                if not it and not what:
                    raise Refused('Pick an item, or say what you need.')
                qty = _int(data.get('qty'), 1, ASK_QTY_MAX)
                if qty is None:
                    raise Refused(f'How many, 1 to {ASK_QTY_MAX}.')
                need = data.get('needBy') or ''
                if need and not _iso(need):
                    raise Refused('Pick a day it’s needed by.')
                note = _text(data.get('note'), NOTE_MAX)
                if not it and len(what) < 2:
                    raise Refused('Say what you need.')
                data = {'item': it['id'] if it else '', 'name': it['name'] if it else what, 'unit': it['unit'] if it else '',
                        'qty': qty, 'note': note, 'needBy': need}
            elif typ == 'unask':
                a = state['asks'].get(_text(data.get('of'), 40))
                if not a:
                    raise Refused('That ask isn’t here any more.', 404)
                if a['status'] != 'waiting':
                    raise Refused('It was already ordered.', 409)
                if not is_orderer and a['byId'] != p['id']:
                    raise Refused('Only the one who asked, or the Admin Team, withdraws it.', 403)
                data = {'of': a['id']}
            elif typ == 'place':
                kind = 'extra' if data.get('kind') == 'extra' else 'monthly'
                kits = str(data.get('kits') or '')
                if kind == 'monthly' and not re.fullmatch(r'\d{4}-\d{2}', kits):
                    raise Refused('Which month’s kits?')
                data = {'kind': kind, 'kits': kits if kind == 'monthly' else '',
                        'lines': clean_lines(data.get('lines'), state['asks']), 'note': _text(data.get('note'), NOTE_MAX)}
            elif typ == 'unplace':
                o = state['orders'].get(_text(data.get('of'), 40))
                if not o:
                    raise Refused('That order isn’t here any more.', 404)
                if any(l['arrived'] for l in o['lines']):
                    raise Refused('Part of it already arrived, so it stays.', 409)
                data = {'of': o['id']}
            elif typ == 'arrive':
                o = state['orders'].get(_text(data.get('order'), 40))
                if not o:
                    raise Refused('That order isn’t here any more.', 404)
                which = data.get('lines')
                if which != 'all':
                    if not isinstance(which, list) or not which or not all(isinstance(i, int) and not isinstance(i, bool) and 0 <= i < len(o['lines']) for i in which):
                        raise Refused('Which lines arrived?')
                    which = sorted(set(which))
                data = {'order': o['id'], 'lines': which}
            elif typ == 'list':
                data = {'items': clean_items(data.get('items')), 'settings': clean_settings(data.get('settings'))}
            at, eid = store.next_id()
            ev = {'id': eid, 'at': at, 'type': typ, 'by': p['id'], 'byName': p['name'], 'data': data}
            if cid:
                ev['cid'] = cid
            store.append(ev)
        return jsonify({'ok': True, 'id': eid})
