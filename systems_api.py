"""Systems: was each system done by its deadline (Tim, Dec 9 2026: "for the
sake of systems completion tracking, to track waste logging, the two
deadlines will be 2pm and 10:30pm (on weekdays) and 11:30pm (on weekends)").

The first system is waste logging. Every open day has two checks a side
(Front and Kitchen): lunch, waste logged from the start of the day to the
lunch deadline (2:00 PM), and close, waste logged from then to the close
deadline (10:30 PM, 11:30 PM on the late nights: Friday and Saturday, the
nights the store closes at 11). Nobody does anything new: the waste log
already keeps when each entry was logged (`ts`), its side and its initials.
A check is

  ok      something was logged in its window, by the deadline
  late    nothing by the deadline, and the first entry came within LATE_MIN
          after it (the close window then starts LATE_GAP_MIN after that
          entry, so one late log isn't both)
  miss    nothing by the deadline nor in the LATE_MIN after it
  due     the window is open and nothing is logged yet
  overdue past the deadline, inside the LATE_MIN, nothing logged yet
  later   the window hasn't started

A window where nothing was wasted is marked with "Nothing to log" on the
Waste page (a `none` event), which counts as logged at the time it was
tapped, from NONE_OPENS_MIN before the deadline (so the close can't be
marked at 3 PM). The deadlines, the late nights and the closed days are a setting
directors change in Manage → Waste (a `config` event). Sundays are closed.

Shaped so other systems (zone resets, food safety, PEAs a day...) can be
added as more rows of the Systems board: `SYSTEMS` names each, and
`/api/systems` answers each one's checks in the same shape.

Who sees it: Team Leads and up (the build's assumption until Tim says),
with the initials on each check. The Waste page's own line reads today's
checks for its side, with no initials (`/api/systems/today`).

Storage: one Firebase record per event under systems/events/<id>, written
once (the Pass's way), never a saved-state section, so it never touches
/api/state/sync. The waste entries themselves are read from the saved
`waste` section, read only.

  GET  /api/systems?from=YYYY-MM-DD&to=YYYY-MM-DD   Team Leads and up
  GET  /api/systems/today                          anyone the hub lets in
  POST /api/systems/events {type, cid, data}
        none    {side, window, who}   anyone (today's open window or its late time)
        config  {lunch, close, closeLate, lateDays, closedDays}   directors
"""
import re
import secrets
import threading
import time
from datetime import date as _date, datetime, time as _time, timedelta

from flask import jsonify, request

ROOT = 'systems'
LEADS = ('director', 'manager', 'admin', 'lead')
SETTERS = ('director', 'manager')
SIDES = ('foh', 'boh')
WINDOWS = ('lunch', 'close')
SYSTEMS = {
    'waste': {'label': 'Waste logged', 'windows': {'lunch': 'by lunch', 'close': 'by close'}},
}
EVENT_TYPES = ('none', 'config')
DEFAULT_CONFIG = {'lunch': '14:00', 'close': '22:30', 'closeLate': '23:30', 'lateDays': [4, 5], 'closedDays': [6]}
LATE_MIN = 120          # an entry this long after a deadline is late, not missed
NONE_OPENS_MIN = 90     # Nothing to log can be tapped from this long before a deadline
LATE_GAP_MIN = 30       # after a late lunch log, the close log is one this long after it
DAY_STARTS = 4          # entries before 4 AM belong to the night before (the PEAs' rule)
MAX_DAYS = 100
MAX_BODY = 4_000


def _now_ms():
    return int(time.time() * 1000)


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _text(v, cap):
    return re.sub(r'\s+', ' ', str(v or '')).strip()[:cap] if isinstance(v, (str, int, float)) else ''


def _iso(v):
    v = str(v or '')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v):
        return ''
    try:
        _date.fromisoformat(v)
    except ValueError:
        return ''
    return v


def _mins(hhmm):
    h, m = hhmm.split(':')
    return int(h) * 60 + int(m)


def _hhmm(v, default):
    v = str(v or '')
    m = re.fullmatch(r'(\d{1,2}):(\d{2})', v)
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        return default
    return f'{int(m.group(1)):02d}:{m.group(2)}'


def clean_config(d):
    if not isinstance(d, dict):
        raise Refused('Those deadlines don’t look right.')
    dc = DEFAULT_CONFIG
    days = lambda v, dv: sorted({x for x in v if isinstance(x, int) and not isinstance(x, bool) and 0 <= x <= 6}) if isinstance(v, list) else list(dv)
    cfg = {'lunch': _hhmm(d.get('lunch'), dc['lunch']), 'close': _hhmm(d.get('close'), dc['close']),
           'closeLate': _hhmm(d.get('closeLate'), dc['closeLate']),
           'lateDays': days(d.get('lateDays'), dc['lateDays']), 'closedDays': days(d.get('closedDays'), dc['closedDays'])}
    if _mins(cfg['close']) <= _mins(cfg['lunch']) or _mins(cfg['closeLate']) <= _mins(cfg['lunch']):
        raise Refused('The close deadline has to be after the lunch deadline.')
    if len(cfg['closedDays']) > 6:
        raise Refused('The store has to be open some day.')
    return cfg


def _at(day, hhmm, tz):
    h, m = hhmm.split(':')
    return int(datetime.combine(day, _time(int(h), int(m)), tz).timestamp() * 1000)


def deadlines(day, cfg, tz):
    """{start, lunch, close} in ms for a store date, or None when closed."""
    if day.weekday() in cfg.get('closedDays', []):
        return None
    close = cfg['closeLate'] if day.weekday() in cfg.get('lateDays', []) else cfg['close']
    return {'start': _at(day, f'{DAY_STARTS:02d}:00', tz), 'lunch': _at(day, cfg['lunch'], tz), 'close': _at(day, close, tz),
            'closeAt': close}


def fold(events):
    """The config standing ({} for the default) and the Nothing to log marks
    ({(date, side, window): {at, who}}, the first one kept)."""
    cfg, nones = None, {}
    for e in sorted(events, key=lambda e: e['id']):
        if e.get('type') == 'config':
            cfg = e['data']
        elif e.get('type') == 'none':
            d = e['data']
            nones.setdefault((d['date'], d['side'], d['window']), {'at': e['at'], 'who': d.get('who') or e.get('byName') or ''})
    return dict(DEFAULT_CONFIG, **(cfg or {})), nones


def _side(e):
    return 'boh' if e.get('section') == 'boh' else 'foh'


def waste_checks(entries, nones, cfg, tz, start, end, now):
    """Every open day from start to end (dates), oldest first: {date, closeAt,
    checks: [{side, window, due, status, at, who, nothing}]}."""
    logs = {s: [] for s in SIDES}
    for e in entries or []:
        if isinstance(e, dict) and isinstance(e.get('ts'), (int, float)) and not isinstance(e.get('ts'), bool):
            logs[_side(e)].append((int(e['ts']), _text(e.get('who'), 8)))
    for s in SIDES:
        logs[s].sort()
    days, day = [], start
    while day <= end:
        dl = deadlines(day, cfg, tz)
        if dl:
            iso, checks = day.isoformat(), []
            for side in SIDES:
                after = dl['start']                 # entries after this count for the window
                for w in WINDOWS:
                    due = dl[w]
                    first = next(((t, who) for t, who in logs[side] if after <= t <= due + LATE_MIN * 60000), None)
                    mark = nones.get((iso, side, w))
                    hit, nothing = first, False
                    if mark and (not hit or mark['at'] < hit[0]):
                        hit, nothing = (mark['at'], mark['who']), True
                    if hit and hit[0] <= due:
                        status = 'ok'
                    elif hit and hit[0] <= now:
                        status = 'late'
                    elif now < after:
                        status = 'later'
                    elif now <= due:
                        status = 'due'
                    elif now <= due + LATE_MIN * 60000:
                        status = 'overdue'
                    else:
                        status = 'miss'
                    # A late lunch log isn't also the close log: the close
                    # window starts LATE_GAP_MIN after it.
                    after = max(due, hit[0] + LATE_GAP_MIN * 60000) if status == 'late' else due
                    checks.append({'side': side, 'window': w, 'due': due, 'status': status,
                                   'at': hit[0] if hit and status in ('ok', 'late') else None,
                                   'who': hit[1] if hit and status in ('ok', 'late') else '', 'nothing': nothing and status in ('ok', 'late')})
            days.append({'date': iso, 'closeAt': dl['closeAt'], 'checks': checks})
        day += timedelta(days=1)
    return days


def summary(days):
    """On time, late and missed over the days, in all and per window."""
    def blank():
        return {'ok': 0, 'late': 0, 'miss': 0, 'checks': 0}
    out = {'all': blank(), **{w: blank() for w in WINDOWS}}
    for d in days:
        for c in d['checks']:
            if c['status'] in ('ok', 'late', 'miss'):
                for k in ('all', c['window']):
                    out[k][c['status']] += 1
                    out[k]['checks'] += 1
    for v in out.values():
        v['rate'] = round(v['ok'] / v['checks'], 4) if v['checks'] else None
    return out


class Store:
    """Every event in memory, read once from Firebase and written through;
    another server's events are picked up every SYNC_SECONDS."""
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
                print(f'[SYSTEMS] not read: {type(e).__name__}')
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
        at = max(_now_ms(), self.last_at + 1)
        self.last_at = at
        return at, f'{at:013d}-{secrets.token_hex(3)}'

    def append(self, ev):
        try:
            self.ref(f'{ROOT}/events/{ev["id"]}').set(ev)
        except Exception as e:
            print(f'[SYSTEMS] event not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev


def register(app, me, entries, ref, tz):
    """Add /api/systems. `me()` is the signed-in person ({id, name, role}) or
    None; `entries()` the saved waste entries; `ref(path)` a Firebase
    reference; `tz` the store's time zone."""
    store = Store(ref)
    app.extensions['systems_store'] = store

    def now_ms():
        return _now_ms()

    def store_day(ms):
        t = datetime.fromtimestamp(ms / 1000, tz) - timedelta(hours=DAY_STARTS)
        return t.date()

    @app.after_request
    def _systems_never_cached(resp):
        if request.path.startswith('/api/systems'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _systems_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _systems_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503

    @app.route('/api/systems')
    def systems_board():
        p = me()
        if not p:
            raise Refused('Sign in to see the systems board.', 401)
        if p['role'] not in LEADS:
            raise Refused('Team Leads and up see the systems board.', 403)
        start, end = _iso(request.args.get('from')), _iso(request.args.get('to'))
        if not start or not end or end < start:
            raise Refused('Pick the days.')
        a, b = _date.fromisoformat(start), _date.fromisoformat(end)
        if (b - a).days > MAX_DAYS:
            raise Refused('Too many days at once.')
        store.ensure()
        cfg, nones = fold(store.events.values())
        now = now_ms()
        b = min(b, store_day(now))                  # days still to come have nothing to say
        days = waste_checks(entries(), nones, cfg, tz, a, b, now) if a <= b else []
        return jsonify({'systems': {'waste': {'label': SYSTEMS['waste']['label'], 'days': days, 'summary': summary(days)}},
                        'config': cfg, 'lateMin': LATE_MIN, 'today': store_day(now).isoformat(),
                        'canSet': p['role'] in SETTERS})

    @app.route('/api/systems/today')
    def systems_today():
        store.ensure()
        cfg, nones = fold(store.events.values())
        now = now_ms()
        day = store_day(now)
        days = waste_checks(entries(), nones, cfg, tz, day, day, now)
        checks = [{k: c[k] for k in ('side', 'window', 'due', 'status', 'at', 'nothing')} for c in (days[0]['checks'] if days else [])]
        dl = deadlines(day, cfg, tz)
        return jsonify({'date': day.isoformat(), 'open': bool(days), 'start': dl['start'] if dl else None,
                        'closeAt': days[0]['closeAt'] if days else None,
                        'checks': checks, 'config': cfg, 'lateMin': LATE_MIN, 'noneOpensMin': NONE_OPENS_MIN, 'now': now})

    @app.route('/api/systems/events', methods=['POST'])
    def systems_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = me()
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), _text(body.get('cid'), 40)
        data = body.get('data') if isinstance(body.get('data'), dict) else {}
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        store.ensure()
        with store.lock:
            same = store.by_cid(cid)
            if same:
                return jsonify({'ok': True, 'id': same['id'], 'again': True})
            now = now_ms()
            if typ == 'config':
                if not p or p['role'] not in SETTERS:
                    raise Refused('Directors set the deadlines.', 403)
                clean = clean_config(data)
            else:
                side, w = data.get('side'), data.get('window')
                if side not in SIDES or w not in WINDOWS:
                    raise Refused('Which side and which deadline?')
                who = _text(p['name'] if p else data.get('who'), 40)
                if not who:
                    raise Refused('Sign in first (top right)')
                cfg, nones = fold(store.events.values())
                day = store_day(now)
                dl = deadlines(day, cfg, tz)
                if not dl:
                    raise Refused('The store is closed today.')
                a, due = (dl['start'], dl['lunch']) if w == 'lunch' else (dl['lunch'], dl['close'])
                if not (max(a, due - NONE_OPENS_MIN * 60000) <= now <= due + LATE_MIN * 60000):
                    raise Refused('That deadline isn’t open now.')
                if (day.isoformat(), side, w) in nones:
                    return jsonify({'ok': True, 'again': True})
                clean = {'date': day.isoformat(), 'side': side, 'window': w, 'who': who}
            at, eid = store.next_id()
            ev = {'id': eid, 'at': at, 'type': typ, 'by': p['id'] if p else '', 'byName': p['name'] if p else '', 'data': clean}
            if cid:
                ev['cid'] = cid
            store.append(ev)
        return jsonify({'ok': True, 'id': eid})
