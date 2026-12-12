"""Points for the team, and notes to the Admin Team (Tim, Dec 12 2026).

A feedback form asked that team members see their own points and history
and get word each time; Tim moved Points to the Admin Team ("this will be an
exclusively admin tool") and, on the mock-up he approved, asked that the
team's side not be "a blatant dispute function": each event carries a quiet
"Add a note", "a way to communicate something to the admin person who is
reviewing the points", never a yes / no on the points.

Three things, none of them a change to the points themselves (those stay in
the private `points` saved-state section, kept by the Admin Team on
Admin → Points):

  GET  /api/me/points       the signed-in person's own points this quarter:
                            their confirmed events (the page scores them with
                            the same engine, points-engine.js), their notes
                            and the replies, and the ladder steps a leader has
                            been put on with them ("Conversations you owe").
  GET  /api/points/notes    every note and "talk is done" (the Admin Team, the
                            owner, directors to read)
  POST /api/points/notes {type, cid, data}
        note    {event, text}   a team member, on one of their own events
        reply   {note, text}    the Admin Team or the owner
        seen    {note}          read, no reply needed (the Admin Team or the owner)
        talked  {tm, at}        the leader put on that step, or the Admin Team

Storage: one Firebase record per event under points/notes/<id>, written once
and never changed (vendors_api.py's way), never a saved-state section, so it
never touches /api/state/sync. Each carries the page's own id (`cid`) so a
phone that sends it twice keeps it once.

Nobody sees anyone else's points here: /api/me/points answers for the
signed-in name only (or, under View as, the person being viewed, on a GET).
"""
import re
import secrets
import threading
import time

from flask import jsonify, request

import pea_mine

ROOT = 'points'
EVENT_TYPES = ('note', 'reply', 'seen', 'talked')
NOTE_MAX = 600
MAX_BODY = 8_000
STEPS = (20, 30, 50, 75, 100)
STEP_LABELS = {20: 'Leader conversation', 30: 'Documented warning', 50: 'Write-up', 75: 'PIP + suspension', 100: 'Termination'}
LEADER_ROLES = ('lead', 'director', 'admin', 'manager')


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _text(v, cap):
    if not isinstance(v, str):
        return ''
    v = re.sub(r'[ \t]+', ' ', v.replace('\r', '')).strip()
    return re.sub(r'\n{3,}', '\n\n', v)[:cap]


def _key(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


def _display(name):
    """A punch report's "Last, First" the way the hub shows it."""
    parts = str(name or '').split(',')
    return f'{parts[1].strip()} {parts[0].strip()}' if len(parts) > 1 else str(name or '').strip()


def quarter_records(points):
    """(quarter, {tm: record}) as the Admin Team scores it today; never the
    test run's sandbox."""
    points = points if isinstance(points, dict) else {}
    settings = points.get('pointsSettings') if isinstance(points.get('pointsSettings'), dict) else {}
    q = str(settings.get('quarter') or '')
    recs = (points.get('pointsRecords') or {}).get(q) if isinstance(points.get('pointsRecords'), dict) else None
    return q, (recs if isinstance(recs, dict) else {})


def find_record(name, recs, team=None):
    """The record key for a signed-in name, or None: the same name first, then
    the hub's one spelling rule (pea_mine.name_matches) only where it points
    one way. A record matched by hand on Points' roster (pointsTeam's name)
    counts as that name."""
    team = team if isinstance(team, dict) else {}
    me = _key(name)
    if not me:
        return None
    cands = {}
    for tm, r in recs.items():
        if not isinstance(r, dict):
            continue
        names = {str(r.get('tmName') or ''), str((team.get(tm) or {}).get('name') or '') if isinstance(team.get(tm), dict) else ''}
        cands[tm] = [n for n in names if n]
    exact = [tm for tm, ns in cands.items() if any(_key(_display(n)) == me or _key(n) == me for n in ns)]
    if len(exact) == 1:
        return exact[0]
    if exact:
        return None
    hits = [tm for tm, ns in cands.items() if any(pea_mine.name_matches(name, n) for n in ns)]
    return hits[0] if len(hits) == 1 else None


def excluded(tm, team, role):
    """Not scored: marked so on Points' roster, or a leader (the page's own
    rule, ptExcluded, counts anyone on the leader list) unless marked scored."""
    t = team.get(tm) if isinstance(team, dict) and isinstance(team.get(tm), dict) else {}
    if isinstance(t.get('excluded'), bool):
        return t['excluded']
    return role in LEADER_ROLES


def mine(points, name, role):
    """What the person may see of their own record: confirmed events only (a
    call still to be made isn't theirs yet), nothing a leader wrote about
    them (memos, notes on the record) and no other person."""
    q, recs = quarter_records(points)
    team = (points or {}).get('pointsTeam') if isinstance((points or {}).get('pointsTeam'), dict) else {}
    tm = find_record(name, recs, team)
    if not q or not tm or excluded(tm, team, role):
        return {'quarter': q, 'tm': '', 'events': []}
    keep = ('id', 'date', 'type', 'status', 'points', 'punchN', 'detail', 'seq')
    events = [{k: e[k] for k in keep if k in e} for e in (recs[tm].get('events') or [])
              if isinstance(e, dict) and e.get('status') == 'confirmed']
    return {'quarter': q, 'tm': tm, 'events': events}


def owed_by(points, name):
    """The ladder steps a leader has been put on and nobody has closed with a
    memo: [{tm, name, at, label, since}]."""
    q, recs = quarter_records(points)
    me = _key(name)
    out = []
    for tm, r in recs.items():
        if not isinstance(r, dict):
            continue
        acks = r.get('acks') if isinstance(r.get('acks'), dict) else {}
        for at, a in (r.get('assign') or {}).items() if isinstance(r.get('assign'), dict) else []:
            try:
                at = int(at)
            except (TypeError, ValueError):
                continue
            if at in STEPS and isinstance(a, dict) and _key(a.get('leader')) == me and not acks.get(str(at)) and not acks.get(at):
                out.append({'tm': tm, 'name': _display(r.get('tmName') or tm), 'at': at, 'label': STEP_LABELS[at],
                            'since': str(a.get('at') or '')[:10]})
    return sorted(out, key=lambda o: (-o['at'], o['name']))


def fold(events):
    """Notes with their replies, and each step's "talk is done"."""
    notes, talked = {}, {}
    for e in sorted(events, key=lambda e: e['id']):
        t, d = e.get('type'), e.get('data') or {}
        if t == 'note':
            notes[e['id']] = {'id': e['id'], 'at': e['at'], 'tm': d.get('tm'), 'name': e.get('byName') or '', 'event': d.get('event'),
                              'date': d.get('date') or '', 'label': d.get('label') or '', 'text': d.get('text') or '',
                              'quarter': d.get('quarter') or '', 'reply': None, 'seen': None}
        elif t in ('reply', 'seen') and d.get('note') in notes:
            n = notes[d['note']]
            if t == 'reply':
                n['reply'] = {'text': d.get('text') or '', 'by': e.get('byName') or '', 'at': e['at']}
            n['seen'] = n['seen'] or {'by': e.get('byName') or '', 'at': e['at']}
        elif t == 'talked' and d.get('tm'):
            talked[f"{d['tm']}|{d.get('quarter') or ''}|{d.get('at')}"] = {'tm': d['tm'], 'at': d.get('at'), 'quarter': d.get('quarter') or '',
                                                                            'by': e.get('byName') or '', 'when': e['at']}
    return {'notes': list(notes.values()), 'talked': list(talked.values())}


class Store:
    """The events, kept in memory once read; another server's are picked up
    every SYNC_SECONDS, reading only what's new (ids start with their time)."""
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
                ref = self.ref(f'{ROOT}/notes')
                if self.loaded and hasattr(ref, 'order_by_key'):
                    raw = ref.order_by_key().start_at(f'{max(0, self.last_at - self.OVERLAP_MS):013d}').get()
                else:
                    raw = ref.get()
            except Exception as e:
                print(f'[POINTS] notes not read: {type(e).__name__}')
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
            self.ref(f'{ROOT}/notes/{ev["id"]}').set(ev)
        except Exception as e:
            print(f'[POINTS] note not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev


def register(app, me, seen_me, keeper, reader, points, ref):
    """Add the routes. `me()` the signed-in person ({id, name, role}) or None;
    `seen_me()` the same, or the person being viewed as on a GET; `keeper()`
    true for the Admin Team or the owner (they answer notes); `reader()` true
    for them and directors by name; `points()` the saved `points` section;
    `ref(path)` a Firebase reference."""
    store = Store(ref)
    app.extensions['points_notes_store'] = store

    @app.after_request
    def _points_never_cached(resp):
        if request.path.startswith('/api/points/notes') or request.path == '/api/me/points':
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _points_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _points_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503

    def named(p):
        if not p or not p.get('name') or p.get('id') == 'director':
            raise Refused('Sign in with your own name to see your points.', 401)
        return p

    @app.route('/api/me/points')
    def me_points():
        p = named(seen_me())
        data = points() or {}
        out = mine(data, p['name'], p.get('role'))
        try:
            store.ensure()
            folded = fold(store.events.values())
        except Unavailable:
            folded = {'notes': [], 'talked': []}
        notes = [n for n in folded['notes'] if out['tm'] and n['tm'] == out['tm'] and n['quarter'] == out['quarter']]
        done = {(t['tm'], t['quarter'], t['at']) for t in folded['talked']}
        owed = [o for o in owed_by(data, p['name']) if (o['tm'], out['quarter'] or quarter_records(data)[0], o['at']) not in done]
        return jsonify({'quarter': out['quarter'], 'events': out['events'],
                        'notes': [{k: n[k] for k in ('id', 'at', 'event', 'date', 'label', 'text', 'reply')} for n in notes],
                        'owed': owed, 'seen': bool(p.get('seen'))})

    @app.route('/api/points/notes')
    def points_notes():
        if not reader():
            raise Refused('Points is for the Admin Team.', 403)
        store.ensure()
        return jsonify(dict(fold(store.events.values()), keeper=bool(keeper())))

    @app.route('/api/points/notes', methods=['POST'])
    def points_note_post():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = named(me())
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), _text(body.get('cid'), 40)
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        d = body.get('data') if isinstance(body.get('data'), dict) else {}
        data_now = points() or {}
        q, recs = quarter_records(data_now)
        with store.lock:
            store.ensure(force=True)
            same = store.by_cid(cid)
            if same:
                return jsonify({'ok': True, 'id': same['id'], 'again': True})
            folded = fold(store.events.values())
            if typ == 'note':
                own = mine(data_now, p['name'], p.get('role'))
                ev = next((e for e in own['events'] if e.get('id') == d.get('event')), None)
                if not ev:
                    raise Refused('That isn’t one of your points.', 404)
                text = _text(d.get('text'), NOTE_MAX)
                if len(text) < 2:
                    raise Refused('Write a line for the Admin Team.')
                data = {'tm': own['tm'], 'quarter': own['quarter'], 'event': ev['id'], 'date': str(ev.get('date') or ''),
                        'label': _text(d.get('label'), 80), 'text': text}
            elif typ in ('reply', 'seen'):
                if not keeper():
                    raise Refused('Only the Admin Team answers notes.', 403)
                if not any(n['id'] == d.get('note') for n in folded['notes']):
                    raise Refused('That note isn’t here.', 404)
                data = {'note': d['note']}
                if typ == 'reply':
                    text = _text(d.get('text'), NOTE_MAX)
                    if len(text) < 2:
                        raise Refused('Write a reply, or mark it read.')
                    data['text'] = text
            else:   # talked
                try:
                    at = int(d.get('at'))
                except (TypeError, ValueError):
                    raise Refused('Which step?')
                tm = str(d.get('tm') or '')
                if tm not in recs or at not in STEPS:
                    raise Refused('That step isn’t on Points.', 404)
                if not keeper() and not any(o['tm'] == tm and o['at'] == at for o in owed_by(data_now, p['name'])):
                    raise Refused('That conversation isn’t yours.', 403)
                data = {'tm': tm, 'at': at, 'quarter': q}
            at_ms, eid = store.next_id()
            row = {'id': eid, 'at': at_ms, 'type': typ, 'by': p.get('id') or '', 'byName': p['name'], 'data': data}
            if cid:
                row['cid'] = cid
            store.append(row)
            return jsonify({'ok': True, 'id': eid})
