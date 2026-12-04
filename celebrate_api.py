"""Celebrate (Tim, Dec 3 2026: "I'll be partially taking over on things like
birthday celebrations, anniversary celebrations, team acknowledgements").

Birthdays and work anniversaries come from Profiles (the birthday and hire
date a director or the Admin Team keeps there, or imports from a sheet), for
everyone on the team today: the clock-in PIN list and the directors. Nobody
types a celebration in.

Who sees what (Tim, Dec 4 2026, "Everyone signed in, day only"):
  - everyone signed in by name, and the manager PIN: this month's birthdays
    and anniversaries, the name and the day only. Never a birth year or an
    age; an anniversary says how many years, which is no secret.
  - the planners (a director, the manager PIN, the Admin Team: the people who
    already see birthdays in Profiles): what's coming up and just passed with
    the age someone turns, whether it was celebrated and how, and who has no
    birthday or hire date on file.
  - shout-outs: everyone signed in reads them; Team Leads and up give them;
    the one who gave it or a planner takes one down.

Storage: one Firebase record per event under celebrate/events/<id>, written
once and never changed (roster_off_api.py's way). `mark` says a celebration
happened and how; `unmark` takes a mark back; `shout` is a shout-out and
`unshout` takes one down. Never a saved-state section, so it never touches
/api/state/sync. Each record carries the page's own id (`cid`) so a phone
that sends it twice keeps it once.

  GET  /api/celebrate                         signed in
  POST /api/celebrate/events {type, cid, data}
        mark    {kind, name, date, how, note}   planners
        unmark  {of}                             planners
        shout   {to, value, text}                Team Leads and up
        unshout {of}                             its giver, or a planner
"""
import calendar
import re
import secrets
import threading
import time
from datetime import date as _date, timedelta

from flask import jsonify, request

ROOT = 'celebrate'
LEADS = ('director', 'manager', 'admin', 'lead')
KINDS = ('birthday', 'anniversary')
# How a celebration was marked, in the order the sheet offers them.
HOW = {
    'card': 'Card signed',
    'treat': 'Treat or meal',
    'huddle': 'Called out at huddle',
    'gift': 'Gift',
    'other': 'Something else',
}
# The store's values (homeData): a shout-out names the one it showed.
VALUES = ('Hospitality', 'Hustle', 'Humility')
EVENT_TYPES = ('mark', 'unmark', 'shout', 'unshout')
PLAN_BEHIND = 7          # days back the planner shows (missed or marked)
PLAN_AHEAD = 20          # days ahead: this week and the next two
SHOUT_DAYS = 60          # shout-outs shown this many days
SHOUT_MAX = 60
TEXT_MAX = 400
NOTE_MAX = 200
MAX_BODY = 8_000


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


def name_key(name):
    """A name as the hub compares it. "Brooks, Ava" (a sheet's Last, First)
    reads as "ava brooks"."""
    s = re.sub(r'\s+', ' ', str(name or '')).strip()
    if s.count(',') == 1:
        last, first = [p.strip() for p in s.split(',')]
        if last and first:
            s = f'{first} {last}'
    s = re.sub(r'\([^)]*\)', ' ', s)                 # "Dulce (Valeria) Garza": the nickname isn't the name
    return re.sub(r'[^a-z0-9 ]', '', re.sub(r'\s+', ' ', s.lower())).strip()


def same_person(a, b):
    """The same person under two spellings (app.py _same_person's rule): the
    same words, or the same first name with the shorter name's last word
    among the longer one's later words ("Ana Diaz" / "Ana Maria Diaz")."""
    x, y = name_key(a).split(), name_key(b).split()
    if not x or not y:
        return False
    if x == y:
        return True
    if x[0] != y[0] or len(x) < 2 or len(y) < 2:
        return False
    short, long_ = (x, y) if len(x) <= len(y) else (y, x)
    return short[-1] in long_[1:]


def match_profiles(people, profiles):
    """Each person on the team with their profile ({key: (person, profile or
    None)}). A profile counts for one person only: the exact name first,
    then the one spelling rule where it points one way only, never a guess
    between two."""
    out, used = {}, set()
    by_key = {}
    for i, p in enumerate(profiles):
        by_key.setdefault(name_key(p.get('name')), []).append(i)
    left = []
    for person in people:
        k = name_key(person['name'])
        hit = [i for i in by_key.get(k, []) if i not in used]
        if hit:
            used.add(hit[0])
            out[k] = (person, profiles[hit[0]])
        else:
            left.append(person)
    for person in left:
        k = name_key(person['name'])
        hit = [i for i, p in enumerate(profiles) if i not in used and same_person(person['name'], p.get('name'))]
        rivals = [q for q in left if hit and same_person(q['name'], profiles[hit[0]].get('name'))]
        if len(hit) == 1 and len(rivals) == 1:
            used.add(hit[0])
            out[k] = (person, profiles[hit[0]])
        else:
            out[k] = (person, None)
    return out


def on_year(month, day, year):
    """This year's day for a month and day (Feb 29 is Feb 28 in a year
    without one)."""
    last = calendar.monthrange(year, month)[1]
    return _date(year, month, min(day, last))


def occurrences(people, profiles, start, end):
    """Every birthday and work anniversary between start and end, both
    included, for the people on the team: [{key, name, role, kind, date,
    years | age}]. An anniversary is a whole year or more; a hire date in
    the future or a birthday that can't be right is left out."""
    out = []
    for key, (person, prof) in match_profiles(people, profiles).items():
        if not prof:
            continue
        for kind, field in (('birthday', 'birthday'), ('anniversary', 'hireDate')):
            base = _iso(prof.get(field))
            if not base:
                continue
            for year in range(start.year, end.year + 1):
                day = on_year(base.month, base.day, year)
                if not (start <= day <= end):
                    continue
                n = year - base.year
                if n < 1:
                    continue
                rec = {'key': key, 'name': person['name'], 'role': person.get('role') or 'member',
                       'kind': kind, 'date': day.isoformat()}
                rec['years' if kind == 'anniversary' else 'age'] = n
                out.append(rec)
    out.sort(key=lambda r: (r['date'], r['kind'] != 'birthday', r['name'].lower()))
    return out


def missing(people, profiles):
    """Who on the team has no birthday, and who no hire date, on file."""
    no_bday, no_hire = [], []
    for key, (person, prof) in match_profiles(people, profiles).items():
        if not prof or not _iso(prof.get('birthday')):
            no_bday.append(person['name'])
        if not prof or not _iso(prof.get('hireDate')):
            no_hire.append(person['name'])
    return sorted(no_bday, key=str.lower), sorted(no_hire, key=str.lower)


def mark_key(kind, name, day):
    return f'{kind}:{name_key(name)}:{day}'


def fold(events):
    """What stands: {'marks': {mark key: mark}, 'shouts': {id: shout}}."""
    marks, shouts, gone = {}, {}, set()
    for e in sorted(events, key=lambda e: e['id']):
        t, d = e.get('type'), e.get('data') or {}
        if t == 'mark':
            k = mark_key(d['kind'], d['name'], d['date'])
            marks[k] = {'id': e['id'], 'at': e['at'], 'by': e.get('byName') or '', **d}
        elif t == 'unmark':
            for k, m in list(marks.items()):
                if m['id'] == d.get('of'):
                    del marks[k]
        elif t == 'shout':
            shouts[e['id']] = {'id': e['id'], 'at': e['at'], 'byId': e.get('by') or '', 'by': e.get('byName') or '', **d}
        elif t == 'unshout':
            gone.add(d.get('of'))
    for of in gone:
        shouts.pop(of, None)
    return {'marks': marks, 'shouts': shouts}


def public(rec):
    """A celebration as the team sees it: the name and the day."""
    out = {'name': rec['name'], 'kind': rec['kind'], 'date': rec['date']}
    if rec['kind'] == 'anniversary':
        out['years'] = rec['years']
    return out


def clean_mark(d, people):
    if not isinstance(d, dict):
        raise Refused('Too much at once.')
    kind, name, day = d.get('kind'), _text(d.get('name'), 80), _iso(d.get('date'))
    if kind not in KINDS:
        raise Refused('A birthday or an anniversary.')
    if not name or not day:
        raise Refused('Whose celebration, and which day?')
    how = d.get('how')
    if how not in HOW:
        raise Refused('Pick how it was celebrated.')
    note = _text(d.get('note'), NOTE_MAX)
    if how == 'other' and not note:
        raise Refused('Say how in the note.')
    return {'kind': kind, 'name': name, 'date': day.isoformat(), 'how': how, 'note': note}


def clean_shout(d, people):
    if not isinstance(d, dict):
        raise Refused('Too much at once.')
    to = _text(d.get('to'), 80)
    who = next((p for p in people if name_key(p['name']) == name_key(to)), None)
    if not who:
        raise Refused('Pick someone on the team.')
    value = d.get('value')
    if value not in VALUES:
        raise Refused('Pick the value it showed.')
    text = _text(d.get('text'), TEXT_MAX)
    if len(text) < 3:
        raise Refused('Say what they did.')
    return {'to': who['name'], 'value': value, 'text': text}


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
                print(f'[CELEBRATE] not read: {type(e).__name__}')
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
            print(f'[CELEBRATE] event not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev


def register(app, me, people, profiles, planner, today, ref):
    """Add /api/celebrate to the app. `me()` is the signed-in person ({id,
    name, role}) or None; `people()` the team today ([{name, role}]);
    `profiles()` every Profiles record ({key: {name, birthday, hireDate}});
    `planner()` true for a director, the manager PIN or the Admin Team;
    `today()` the store's date (ISO); `ref(path)` a Firebase reference."""
    store = Store(ref)
    app.extensions['celebrate_store'] = store

    def signed_in():
        p = me()
        if not p:
            raise Refused('Sign in to see celebrations.', 401)
        return p

    def team():
        try:
            return [p for p in (people() or []) if isinstance(p, dict) and p.get('name')]
        except Exception as e:
            print(f'[CELEBRATE] team not read: {type(e).__name__}')
            return []

    def profile_list():
        try:
            got = profiles() or {}
        except Exception as e:
            print(f'[CELEBRATE] profiles not read: {type(e).__name__}')
            return []
        return [v for v in got.values() if isinstance(v, dict) and v.get('name')]

    @app.after_request
    def _celebrate_never_cached(resp):
        if request.path.startswith('/api/celebrate'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _celebrate_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _celebrate_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503

    @app.route('/api/celebrate')
    def celebrate_get():
        p = signed_in()
        now = _date.fromisoformat(today())
        crew, profs = team(), profile_list()
        month_start = now.replace(day=1)
        month_end = now.replace(day=calendar.monthrange(now.year, now.month)[1])
        store.ensure()
        state = fold(store.events.values())
        since = int((time.time() - SHOUT_DAYS * 86400) * 1000)
        is_planner = bool(planner())
        shouts = sorted((s for s in state['shouts'].values() if s['at'] >= since), key=lambda s: s['at'], reverse=True)[:SHOUT_MAX]
        out = {
            'today': now.isoformat(),
            'month': [public(r) for r in occurrences(crew, profs, month_start, month_end)],
            'shouts': [{'id': s['id'], 'at': s['at'], 'to': s['to'], 'value': s['value'], 'text': s['text'], 'by': s['by'],
                        'mine': s['byId'] == p['id'], 'canRemove': is_planner or s['byId'] == p['id']} for s in shouts],
            'mayShout': p['role'] in LEADS,
            'team': sorted((c['name'] for c in crew), key=str.lower) if p['role'] in LEADS else [],
            'values': list(VALUES),
            'planner': is_planner,
        }
        if is_planner:
            recs = occurrences(crew, profs, now - timedelta(days=PLAN_BEHIND), now + timedelta(days=PLAN_AHEAD))
            for r in recs:
                m = state['marks'].get(mark_key(r['kind'], r['name'], r['date']))
                if m:
                    r['marked'] = {'id': m['id'], 'how': m['how'], 'note': m.get('note') or '', 'by': m['by'], 'at': m['at']}
                r.pop('key', None)
            no_bday, no_hire = missing(crew, profs)
            out['coming'] = recs
            out['missing'] = {'birthday': no_bday, 'hireDate': no_hire}
            out['how'] = HOW
        return jsonify(out)

    @app.route('/api/celebrate/events', methods=['POST'])
    def celebrate_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = signed_in()
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), _text(body.get('cid'), 40)
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        is_planner = bool(planner())
        if typ in ('mark', 'unmark') and not is_planner:
            raise Refused('Directors and the Admin Team mark celebrations.', 403)
        if typ == 'shout' and p['role'] not in LEADS:
            raise Refused('Team Leads and up give shout-outs.', 403)
        store.ensure()
        with store.lock:
            same = store.by_cid(cid)
            if same:
                return jsonify({'ok': True, 'id': same['id'], 'again': True})
            data = body.get('data') if isinstance(body.get('data'), dict) else {}
            if typ == 'mark':
                data = clean_mark(data, team())
            elif typ == 'shout':
                data = clean_shout(data, team())
            else:
                of = _text(data.get('of'), 40)
                if of and of not in store.events:
                    store.ensure(force=True)
                target = store.events.get(of)
                want = 'mark' if typ == 'unmark' else 'shout'
                if not target or target.get('type') != want:
                    raise Refused('That isn’t here any more.', 404)
                if typ == 'unshout' and not is_planner and target.get('by') != p['id']:
                    raise Refused('Only the one who gave it, or a director, takes it down.', 403)
                data = {'of': target['id']}
            at, eid = store.next_id()
            ev = {'id': eid, 'at': at, 'type': typ, 'by': p['id'], 'byName': p['name'], 'data': data}
            if cid:
                ev['cid'] = cid
            store.append(ev)
        return jsonify({'ok': True, 'id': eid})
