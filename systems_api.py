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

Systems completion (Dec 14 2026; see "Systems completion" below): waste,
timers and zone resets, each day kept for good under systems/daily/, add
up to the one number on top of the board (`completion` on /api/systems),
by month and the year so far, against the goal (90% to start; directors change it on the board).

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
        goal    {pct}   directors: the systems completion goal (1 to 100)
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
EVENT_TYPES = ('none', 'config', 'goal')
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


def clean_goal(d):
    """The goal as a whole percent, 1 to 100 (Tim, Dec 15 2026: "Yes
    directors should be able to change the goal")."""
    v = d.get('pct') if isinstance(d, dict) else None
    if isinstance(v, str) and v.strip().isdigit():
        v = int(v.strip())
    if not isinstance(v, int) or isinstance(v, bool) or not 1 <= v <= 100:
        raise Refused('Pick a goal from 1% to 100%.')
    return {'pct': v}


def goal_of(events):
    """The goal standing (a share, 0.9 to start) and who set it last
    ({who, at}, None while it is the starting one)."""
    last = None
    for e in sorted(events, key=lambda e: e['id']):
        if e.get('type') == 'goal' and isinstance(e.get('data'), dict) and isinstance(e['data'].get('pct'), int):
            last = e
    if not last:
        return GOAL, None
    return last['data']['pct'] / 100, {'who': last.get('byName') or '', 'at': last.get('at')}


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


# ----- Systems completion (Tim, Dec 14 2026) ----------------------------------
# "One of our goals for 2027 will be to end the year at a 90% systems
# completion ... It'll likely be one of our KPIs that we look at a lot." He
# took the definition as recommended: three systems for now (waste logging
# by its deadlines, timers reset on time, zone resets finished by their
# handoff; leadership transition lists come later), each the share of what
# came due that was done by its deadline, late counted as not done, and the
# number is the plain average of the three (equal weight: timers come due
# dozens of times a day and zones 45, waste four). Read by month, with the
# year so far beside it.
#
# Every finished open day becomes one small record kept for good under
# systems/daily/<store>/<date>: {waste, timers, zones}, each {n: on time,
# d: came due} or left out when the hub can't tell. The waste log is kept 90
# days and zone ticks 14, so a day is worked out again each night while
# what it reads is still held (a late edit counts) and kept as it stands
# after that. The store's key is in the path so a second store's days sit
# beside these.
STORE_KEY = 'buda'
DAILY = f'{ROOT}/daily/{STORE_KEY}'
GOAL = 0.9
KPI_SYSTEMS = (
    ('waste', 'Waste logged by its deadlines'),
    ('timers', 'Timers reset on time'),
    ('zones', 'Zone resets done by their hand-off'),
)
DAILY_BACK = 85          # days worked out again each night (inside the 90 the waste log keeps)
TICKS_HELD = 13          # zone ticks are kept 14 days (list_tally.KEEP_DAYS); one spare
# When each zone reset hand-off has to be done: the end of its hour
# (zone-reset.js zoneResetDayparts: its time + 60 minutes, zrDay), and Close
# by the close deadline above (the waste one: 10:30 PM, 11:30 PM Fri-Sat).
HANDOFF_ENDS = {
    'Breakfast to Lunch (10:30am - 11:30am)': '11:30',
    'Lunch to Mid (1:00pm - 2:00pm)': '14:00',
    'Mid to Dinner (4:00pm - 5:00pm)': '17:00',
    'Dinner to Late Night (7:00pm - 8:00pm)': '20:00',
    'Close': None,
}


def waste_day(day_checks):
    """{n, d} for one day's waste checks: on time over those whose deadline
    has passed (on time, late or missed); None when none has."""
    done = [c for c in day_checks if c['status'] in ('ok', 'late', 'miss')]
    if not done:
        return None
    return {'n': sum(1 for c in done if c['status'] == 'ok'), 'd': len(done)}


def timers_by_day(events, tz):
    """{date iso: {n, d}}: each day's timer cycles (by when they came due,
    the store day starting at 4 AM), on time over all of them. A cycle the
    server wrote a miss for stays a miss (huddle_api.timer_cycles' rule)."""
    done, missed = {}, set()
    for e in events or ():
        d = e.get('data') if isinstance(e, dict) else None
        if not isinstance(d, dict):
            continue
        due = d.get('due')
        if not isinstance(due, (int, float)) or isinstance(due, bool):
            continue
        key = (d.get('timerId'), int(due))
        if e.get('type') == 'miss' or (e.get('type') == 'reset' and d.get('status') == 'missed'):
            missed.add(key)
        elif e.get('type') == 'reset' and d.get('status') in ('ontime', 'late'):
            done[key] = d['status']
    out = {}
    for key in set(done) | missed:
        day = (datetime.fromtimestamp(key[1] / 1000, tz) - timedelta(hours=DAY_STARTS)).date().isoformat()
        v = out.setdefault(day, {'n': 0, 'd': 0})
        v['d'] += 1
        if key not in missed and done.get(key) == 'ontime':
            v['n'] += 1
    return out


def _tick_at(mark):
    """When an item was ticked: its `ts`, True for an old tick with no time
    (counted as on time: the hub can't say otherwise), None when not ticked."""
    if isinstance(mark, dict):
        ts = mark.get('ts')
        return int(ts) if isinstance(ts, (int, float)) and not isinstance(ts, bool) else True
    return True if mark else None


def zones_day(day, ticks, cfg, tz):
    """{n, d} for one open day's zone resets: every zone at every hand-off
    (45), done when each of its items was ticked by the hand-off's end.
    `ticks` is that day's zoneChecklistState ({handoff: {zone: {item: mark}}})."""
    import huddle_api                      # its zones and hand-offs are the hub's one list
    dl = deadlines(day, cfg, tz)
    if not dl:
        return None
    ticks = ticks if isinstance(ticks, dict) else {}
    n = d = 0
    for handoff, _ in huddle_api.HANDOFFS:
        end = HANDOFF_ENDS.get(handoff)
        due = _at(day, end, tz) if end else dl['close']
        marks = ticks.get(handoff) if isinstance(ticks.get(handoff), dict) else {}
        for zone, total in huddle_api.ZONE_ITEMS.items():
            d += 1
            items = marks.get(zone) if isinstance(marks.get(zone), dict) else {}
            on_time = 0
            for mark in items.values():
                at = _tick_at(mark)
                if at is True or (at is not None and at <= due):
                    on_time += 1
            if on_time >= total:
                n += 1
    return {'n': n, 'd': d}


def daily_plan(today, kept, entries, nones, cfg, tz, timer_events, ticks):
    """{date iso: record} to write: each finished open day of the last
    DAILY_BACK, worked out from what the hub still holds, a part the hub
    can no longer tell (its source trimmed) kept as it was. Only records
    that changed. `today` is the store's date; `ticks` zoneChecklistState."""
    kept = kept if isinstance(kept, dict) else {}
    ticks = ticks if isinstance(ticks, dict) else {}
    first_tick = min((k for k in ticks if isinstance(k, str) and re.match(r'^\d{4}-\d{2}-\d{2}$', k)), default=None)
    start, end = today - timedelta(days=DAILY_BACK), today - timedelta(days=1)
    now = int(datetime.combine(today, _time(DAY_STARTS, 0), tz).timestamp() * 1000)
    waste = {d['date']: waste_day(d['checks']) for d in waste_checks(entries, nones, cfg, tz, start, end, now)} if start <= end else {}
    timers = timers_by_day(timer_events, tz)
    out = {}
    day = start
    while day <= end:
        iso = day.isoformat()
        if deadlines(day, cfg, tz):
            old = kept.get(iso) if isinstance(kept.get(iso), dict) else {}
            zones = None
            if day >= today - timedelta(days=TICKS_HELD) and first_tick and iso >= first_tick:
                zones = zones_day(day, ticks.get(iso), cfg, tz)
            rec = {}
            for key, got in (('waste', waste.get(iso)), ('timers', timers.get(iso)), ('zones', zones)):
                val = got if got is not None else old.get(key)
                if isinstance(val, dict):
                    rec[key] = {'n': int(val.get('n') or 0), 'd': int(val.get('d') or 0)}
            if rec and rec != {k: v for k, v in old.items() if k in ('waste', 'timers', 'zones')}:
                out[iso] = rec
        day += timedelta(days=1)
    return out


def _rate(v):
    return round(v['n'] / v['d'], 4) if v and v.get('d') else None


def _add_up(records):
    """{waste, timers, zones: {n, d, rate}, rate, days} over some days' records.
    The overall rate is the plain average of the systems that had anything
    come due (equal weight)."""
    out = {k: {'n': 0, 'd': 0} for k, _ in KPI_SYSTEMS}
    days = 0
    for rec in records:
        days += 1
        for k, _ in KPI_SYSTEMS:
            v = rec.get(k)
            if isinstance(v, dict):
                out[k]['n'] += int(v.get('n') or 0)
                out[k]['d'] += int(v.get('d') or 0)
    rates = []
    for k, _ in KPI_SYSTEMS:
        out[k]['rate'] = _rate(out[k])
        if out[k]['rate'] is not None:
            rates.append(out[k]['rate'])
    out['rate'] = round(sum(rates) / len(rates), 4) if rates else None
    out['days'] = days
    return out


def completion(daily, today, goal=None, goal_set=None):
    """The number for the board: each month on record (oldest first, the
    last 12 at most), the current month and the year so far, finished days
    only."""
    daily = daily if isinstance(daily, dict) else {}
    recs = {k: v for k, v in daily.items() if isinstance(v, dict) and isinstance(k, str) and k < today.isoformat()}
    by_month = {}
    for iso, rec in recs.items():
        by_month.setdefault(iso[:7], []).append(rec)
    months = [dict(_add_up(by_month[m]), month=m) for m in sorted(by_month)[-12:]]
    year = str(today.year)
    return {'goal': GOAL if goal is None else goal, 'goalSet': goal_set, 'store': STORE_KEY, 'systems': [{'key': k, 'label': l} for k, l in KPI_SYSTEMS],
            'month': dict(_add_up(by_month.get(today.isoformat()[:7], [])), month=today.isoformat()[:7]),
            'year': dict(_add_up([r for k, r in recs.items() if k.startswith(year)]), year=year),
            'months': months, 'since': min(recs) if recs else None}


class Daily:
    """The daily records, read from Firebase once and written through."""

    def __init__(self, ref):
        self.ref = ref
        self.lock = threading.RLock()
        self.days = None

    def reset(self):
        self.days = None

    def all(self):
        with self.lock:
            if self.days is None:
                try:
                    got = self.ref(DAILY).get()
                except Exception as e:
                    print(f'[SYSTEMS] daily not read: {type(e).__name__}')
                    raise Unavailable()
                self.days = dict(got) if isinstance(got, dict) else {}
            return self.days

    def put(self, iso, rec):
        self.ref(f'{DAILY}/{iso}').set(rec)
        with self.lock:
            if self.days is not None:
                self.days[iso] = rec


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
    daily = Daily(ref)
    app.extensions['systems_daily'] = daily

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
        try:
            done = completion(daily.all(), store_day(now), *goal_of(store.events.values()))
        except Unavailable:
            done = None                             # the board still shows the waste checks
        return jsonify({'systems': {'waste': {'label': SYSTEMS['waste']['label'], 'days': days, 'summary': summary(days)}},
                        'config': cfg, 'lateMin': LATE_MIN, 'today': store_day(now).isoformat(),
                        'canSet': p['role'] in SETTERS, 'completion': done})

    def upkeep(sections, timer_events):
        """One nightly run (app.py, beside the lists upkeep): each finished
        day's record written where it changed. Returns the days written."""
        store.ensure()
        cfg, nones = fold(store.events.values())
        today = store_day(now_ms())
        sections = sections if isinstance(sections, dict) else {}
        waste = sections.get('waste') if isinstance(sections.get('waste'), dict) else {}
        ops = sections.get('ops') if isinstance(sections.get('ops'), dict) else {}
        todo = daily_plan(today, daily.all(), waste.get('entries') or [], nones, cfg, tz, timer_events,
                          ops.get('zoneChecklistState'))
        for iso in sorted(todo):
            daily.put(iso, todo[iso])
        return sorted(todo)
    app.extensions['systems_upkeep'] = upkeep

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
            elif typ == 'goal':
                if not p or p['role'] not in SETTERS:
                    raise Refused('Directors set the goal.', 403)
                clean = clean_goal(data)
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
