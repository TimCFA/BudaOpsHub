"""The team's requests (Tim, Dec 3 2026: "allowing for releasing and picking
up shifts"; availability and time off "done through the hotschedules replica
that we build in opshub"; approvals "by any director, executive, admin or
operator. We can keep it that way for now"). Phase 2 of the scheduler; he
picked "Build it as mocked up" that evening.

Someone signed in by name releases a shift of their own in a published week.
It stays theirs until someone else asks to pick it up and a director, the
Admin Team or the manager PIN approves; then the shift is theirs in the
published week (and in the draft, if the draft still had it as published) and
the approver's page hands that one day to Set Ups the way a publish does.
Time off (whole days) and availability (a day of the week each: any time,
not available, or between two times) wait for the same people. What was
approved is checked by two rules in the builder: scheduled on approved time
off, and outside their availability.

Off for the team until a director switches it on (Tim's call); until then
only those who build the schedule see the team's side, to try it.

From tomorrow on: today's shift is a call or a text to a leader (the same
line Directors' Week draws). Nobody answers their own request.

Storage, never a saved-state section, so it never touches /api/state/sync:
  sched/requests/events/<id>   one record each: release, keep, pickup,
                               withdraw, timeoff, avail, decide, void
  sched/requests/settings      {on, by, at}
Requests are folded from the events (`fold`); the rules live here only, and
the pages (static/js/schedule-requests.js) draw what these routes send.
Nothing here writes the saved rosters.

  GET  /api/schedule/mine                 the signed-in person's shifts, open shifts, time off, availability
  POST /api/schedule/mine     {op: release|keep|pickup|withdraw|timeoff|avail, ...}
  GET  /api/schedule/requests             what waits for an answer, and what was answered this week
  POST /api/schedule/requests {op: decide, id, ok, why?} | {op: switch, on}
  GET  /api/schedule/requests/export?kind=availability&week=YYYY-MM-DD | kind=timeoff
"""
import csv
import io
import secrets
import threading
import time
from datetime import date as _date, timedelta

from flask import Response, jsonify, request

import pea_mine
import schedule_api as S
from schedule_api import Refused, Unavailable

ROOT = 'sched/requests'
EVENT_TYPES = ('release', 'keep', 'pickup', 'withdraw', 'timeoff', 'avail', 'decide', 'void')
WEEKS_SHOWN = 4                  # this week and the three after: what the team's side reads
TIMEOFF_MAX_DAYS = 31
TIMEOFF_AHEAD_DAYS = 365
WAITING_MAX = 12                 # requests one person can have waiting
NOTE_MAX = 200
ANSWERED_DAYS = 7
ANSWERED_SHOWN = 30
AVAIL_MIN = 60                   # the shortest stretch someone can give as a day's availability
RELEASABLE = ('foh', 'boh', 'truck')
SHIFT_FIELDS = ('week', 'shift', 'date', 'start', 'end', 'side', 'name')


def fold(events):
    """({release id: release}, {request id: request}) from the events, oldest
    first. A release is open, asked (someone wants it), taken, kept (taken
    back) or void (the schedule changed under it). A request is a pick-up,
    time off or availability: waiting, approved, declined, withdrawn or void."""
    rel, ask = {}, {}
    for ev in sorted(events, key=lambda e: (e.get('at') or 0, e.get('id') or '')):
        t, d, eid = ev.get('type'), ev.get('data') or {}, ev.get('id')
        who = {'by': ev.get('by') or '', 'byId': ev.get('byId') or '', 'at': ev.get('at') or 0}
        if t == 'release':
            if any(r['shift'] == d.get('shift') and r['week'] == d.get('week') and r['state'] in ('open', 'asked') for r in rel.values()):
                continue
            rel[eid] = dict(who, id=eid, state='open', pickup=None, **{k: d.get(k) for k in SHIFT_FIELDS})
        elif t in ('keep', 'void'):
            r = rel.get(d.get('release'))
            if r and r['state'] in ('open', 'asked') and (t == 'void' or r['byId'] == who['byId']):
                if r['pickup']:
                    ask[r['pickup']].update(state='void', decidedAt=who['at'], why=d.get('why') or ('Taken back' if t == 'keep' else 'The schedule changed'))
                r.update(state='kept' if t == 'keep' else 'void', pickup=None, endedAt=who['at'])
        elif t == 'pickup':
            r = rel.get(d.get('release'))
            if r and r['state'] == 'open' and r['byId'] != who['byId']:
                ask[eid] = dict(who, id=eid, kind='pickup', state='waiting', release=r['id'])
                r.update(state='asked', pickup=eid)
        elif t == 'timeoff':
            ask[eid] = dict(who, id=eid, kind='timeoff', state='waiting', **{k: d.get(k) or '' for k in ('from', 'to', 'note', 'asked')})
        elif t == 'avail':
            ask[eid] = dict(who, id=eid, kind='avail', state='waiting', days=d.get('days') or {}, source=d.get('source') or '')
        elif t == 'withdraw':
            a = ask.get(d.get('req'))
            if a and a['byId'] == who['byId'] and (a['state'] == 'waiting' or (a['kind'] == 'timeoff' and a['state'] == 'approved')):
                a.update(state='withdrawn', decidedAt=who['at'])
                if a['kind'] == 'pickup':
                    rel[a['release']].update(state='open', pickup=None)
        elif t == 'decide':
            a = ask.get(d.get('req'))
            if a and a['state'] == 'waiting':
                ok = d.get('ok') is True
                a.update(state='approved' if ok else 'declined', decidedBy=who['by'], decidedAt=who['at'], why=d.get('why') or '')
                if a['kind'] == 'pickup':
                    r = rel[a['release']]
                    if ok:
                        r.update(state='taken', takenBy=a['by'], endedAt=who['at'])
                    else:
                        r.update(state='open', pickup=None)
    return rel, ask


def approved(ask):
    """What the rules check: {'off': {name key: [(first day, last day)]},
    'avail': {name key: days}}, each person's latest approved availability."""
    off, avail, at = {}, {}, {}
    for a in ask.values():
        if a['state'] != 'approved':
            continue
        k = S.key(a['by'])
        if a['kind'] == 'timeoff':
            off.setdefault(k, []).append((a['from'], a['to']))
        elif a['kind'] == 'avail' and a.get('decidedAt', 0) >= at.get(k, 0):
            avail[k], at[k] = a['days'], a.get('decidedAt', 0)
    return {'off': off, 'avail': avail}


def clean_avail(raw):
    """Someone's availability as the page sent it: a day of the week each."""
    if not isinstance(raw, dict):
        raise Refused('That availability didn’t come through.')
    out = {}
    for k in S.DAY_KEYS:
        d = raw.get(k) if isinstance(raw.get(k), dict) else {}
        if d.get('kind') in ('any', 'none'):
            out[k] = {'kind': d['kind']}
        elif d.get('kind') == 'part':
            a, b = d.get('from'), d.get('to')
            if any(isinstance(x, bool) or not isinstance(x, int) for x in (a, b)) or not 0 <= a < b <= S.LATEST_END:
                raise Refused('The end of a day’s hours has to be after the start.')
            if b - a < AVAIL_MIN:
                raise Refused('A day’s hours are at least an hour.')
            out[k] = {'kind': 'any'} if a <= S.AVAIL_OPEN and b >= S.AVAIL_CLOSE else {'kind': 'part', 'from': a, 'to': b}
        else:
            raise Refused('Pick something for every day, Monday to Saturday.')
    return out


def handed(shift, name, role):
    """A shift as it stands once someone else has it: their name, a Team
    Leader's shift only if they are one, nobody's training day."""
    out = {k: v for k, v in shift.items() if k not in ('id', 'leader', 'training')}
    out['name'] = name
    if role == 'lead' and shift['side'] in S.FLOOR:
        out['leader'] = True
    return out


def _same_shift(r, s):
    """Is the shift still the one that was released?"""
    return bool(s) and S.key(s['name']) == S.key(r['name']) and all(s.get(k) == r.get(k) for k in ('date', 'start', 'end', 'side'))


def _sig(f):
    """What makes a flag the same flag once a shift has changed hands: a
    shift that was already too short stays too short whoever works it, so
    only what the hand-over itself breaks is new."""
    return (f['rule'], f['date'], f['side'], tuple(f['shifts']), f['text']) if f['shifts'] else (f['id'], f['text'])


def _cover(f):
    """How far short a day's side is, for the flags about who is on the
    floor: minutes with no Team Leader, person-minutes under or over the
    floor. None for every other flag."""
    if f['rule'] == 'leader':
        return sum(b - a for a, b in f.get('gaps') or [])
    if f['rule'].startswith('floor_'):
        return (f.get('missing') or 0) + sum((b - a) * n for a, b, n, _ in f.get('over') or [])
    return None


def _newly(after, before):
    """The flags a hand-over itself causes: ones that were not there, and a
    day's cover only where it got worse (a leader picking up a member's
    shift shortens the gap, and that is not a problem to show)."""
    same = {_sig(f) for f in before}
    cover = {(f['rule'], f['date'], f['side']): _cover(f) for f in before if _cover(f) is not None}
    out = []
    for f in after:
        if f['level'] == 'note':
            continue
        c = _cover(f)
        if c is None:
            if _sig(f) not in same:
                out.append(f)
        elif c > cover.get((f['rule'], f['date'], f['side']), 0):
            out.append(f)
    return out


def _snap(r):
    return {k: r[k] for k in ('date', 'start', 'end', 'side', 'week')}


def _cell(v):
    """A spreadsheet never runs a name as a formula."""
    v = str(v)
    return "'" + v if v[:1] in ('=', '+', '-', '@') else v


def _hs_time(m):
    h, mm = (m // 60) % 24, m % 60
    return f"{(h + 11) % 12 + 1}:{mm:02d} {'AM' if h < 12 else 'PM'}"


def availability_csv(monday, people):
    """A week's availability in the layout of the HotSchedules Availability
    Report the store's weekly build reads: a row a person, a column a day."""
    days = S.week_days(monday)
    out = io.StringIO()
    w = csv.writer(out, quoting=csv.QUOTE_MINIMAL, lineterminator='\r\n')
    w.writerow(['Employees'] + [f"{S.day_name(d)}  {int(d[5:7])}/{int(d[8:])}/{d[2:4]}" for d in days])
    for name, avail in sorted(people, key=lambda x: S.key(x[0])):
        row = [_cell(name)]
        for k in S.DAY_KEYS:
            d = (avail or {}).get(k) or {}
            row.append('Not on file' if not avail else 'Unavailable All Day' if d.get('kind') == 'none' else
                       f"Partially Available {_hs_time(d['from'])} - {_hs_time(d['to'])}" if d.get('kind') == 'part' else 'Available All Day')
        w.writerow(row)
    return out.getvalue()


def timeoff_csv(rows):
    out = io.StringIO()
    w = csv.writer(out, quoting=csv.QUOTE_MINIMAL, lineterminator='\r\n')
    w.writerow(['Name', 'From', 'To', 'Status', 'Asked', 'Answered by', 'Note'])
    for a in rows:
        w.writerow([_cell(a['by']), a['from'], a['to'], 'Approved' if a['state'] == 'approved' else 'Waiting', a.get('asked') or '',
                    a.get('decidedBy') or '', _cell(a.get('note') or '')])
    return out.getvalue()


class Asks:
    """Every event in memory, read once from Firebase and written through;
    another server's events are picked up every SYNC_SECONDS, only what is
    new (ids start with their time), with the switch read beside them."""
    SYNC_SECONDS = 60
    OVERLAP_MS = 10 * 60 * 1000

    def __init__(self, ref):
        self.ref = ref
        self.lock = threading.RLock()
        self.reset()

    def reset(self):
        self.events, self.loaded, self.synced, self.last_at, self.settings, self._state = {}, False, 0, 0, {}, None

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
                settings = self.ref(f'{ROOT}/settings').get()
            except Exception as e:
                print(f'[SCHEDULE] requests not read: {type(e).__name__}')
                if self.loaded:
                    return
                raise Unavailable()
            for k, v in (raw or {}).items() if isinstance(raw, dict) else ():
                if isinstance(v, dict) and v.get('id') == k and v.get('type') in EVENT_TYPES and isinstance(v.get('data'), dict) and k not in self.events:
                    self.events[k] = v
                    self.last_at = max(self.last_at, v.get('at') or 0)
                    self._state = None
            self.settings = settings if isinstance(settings, dict) else {}
            self.loaded, self.synced = True, time.time()

    def add(self, typ, p, data):
        with self.lock:
            at = max(int(time.time() * 1000), self.last_at + 1)
            eid = f'{at:013d}-{secrets.token_hex(3)}'
            ev = {'id': eid, 'type': typ, 'at': at, 'by': p['name'], 'byId': p['id'], 'data': data}
            try:
                self.ref(f'{ROOT}/events/{eid}').set(ev)
            except Exception as e:
                print(f'[SCHEDULE] request not written: {type(e).__name__}')
                raise Unavailable()
            self.events[eid], self.last_at, self._state = ev, at, None
            return ev

    def switch(self, on, p):
        with self.lock:
            rec = {'on': bool(on), 'by': p['name'], 'at': int(time.time() * 1000)}
            try:
                self.ref(f'{ROOT}/settings').set(rec)
            except Exception as e:
                print(f'[SCHEDULE] requests switch not written: {type(e).__name__}')
                raise Unavailable()
            self.settings = rec

    def state(self):
        self.ensure()
        with self.lock:
            if self._state is None:
                rel, ask = fold(self.events.values())
                self._state = {'rel': rel, 'ask': ask, 'approved': approved(ask)}
            return dict(self._state, on=self.settings.get('on') is True, switched=self.settings)


def register(app, me, ref, today, sched):
    """Add the team's requests to the app. `sched` is what
    schedule_api.register returned (its week store, team and hooks)."""
    store, the_team, body, stamp = sched['store'], sched['team'], sched['body'], sched['stamp']
    asks = Asks(ref)
    app.extensions['schedule_asks'] = asks
    sched['hooks']['asks'] = lambda: asks.state()['approved']
    sched['hooks']['waiting'] = lambda: sum(1 for row in _waiting(asks.state(), today()))

    def _waiting(st, now):
        """Requests still waiting for an answer whose day hasn't passed."""
        for a in sorted(st['ask'].values(), key=lambda a: a['at']):
            if a['state'] != 'waiting':
                continue
            last = st['rel'][a['release']]['date'] if a['kind'] == 'pickup' else a['to'] if a['kind'] == 'timeoff' else None
            if last is None or last >= now:
                yield a

    def named():
        """Whoever is signed in by their own name (the shared PINs carry none)."""
        p = me()
        if not p:
            raise Refused('Sign in with your clock-in PIN to see your requests.', 401)
        if p['role'] == 'manager' and p['id'] == 'director':
            raise Refused('The manager PIN has no name. Sign in with your own clock-in PIN.', 403)
        return p

    def approver():
        p = me()
        if not p:
            raise Refused('Sign in to see the team’s requests.', 401)
        if p['role'] not in S.BUILDERS:
            raise Refused('A director or the Admin Team answers requests.', 403)
        return p

    def weeks_now(extra=None):
        first = _date.fromisoformat(S.monday_of(today()))
        mondays = [(first + timedelta(days=7 * i)).isoformat() for i in range(WEEKS_SHOWN)]
        out = {}
        for monday in mondays + ([extra] if extra and extra not in mondays else []):
            days = S.week_days(monday)
            tree = store.week(monday)
            meta = tree.get('meta') if isinstance(tree.get('meta'), dict) else {}
            live = S.shifts_of(tree.get('live'), days) if meta.get('publishedAt') else {}
            out[monday] = {'monday': monday, 'days': days, 'live': live}
        return out

    def name_in(w, name):
        """How a person is spelled on a week's schedule: the same words, else
        the hub's one way of matching a name, never a guess between two."""
        if 'names' not in w:
            w['names'] = {S.key(s['name']): s['name'] for s in w['live'].values()}
        memo = w.setdefault('memo', {})
        if name not in memo:
            hit = w['names'].get(S.key(name)) or pea_mine.match_name(name, list(w['names'].values()), {})
            memo[name] = hit or None
        return memo[name]

    def shifts_for(w, name):
        hit = name_in(w, name)
        return sorted((s for s in w['live'].values() if S.key(s['name']) == S.key(hit)), key=S._order) if hit else []

    def break_rule(rules):
        brk = next(r for r in rules if r['id'] == 'break')
        return {v['k']: v['v'] for v in brk['vals']} if brk['on'] else None

    def rules():
        return S.rules_now(store.rest()['rules'])

    # ----- the team's side -----

    def mine_view(p):
        st = asks.state()
        trying = not st['on'] and p['role'] in S.BUILDERS
        if not st['on'] and not trying:
            return {'on': False}
        now, weeks, brk = today(), weeks_now(), break_rule(rules())
        rel, ask = st['rel'], st['ask']
        live_rel = {(r['week'], r['shift']): r for r in rel.values() if r['state'] in ('open', 'asked')}
        shifts, sides = [], set()
        for w in weeks.values():
            for s in shifts_for(w, p['name']):
                sides.add(s['side'])
                if s['date'] < now:
                    continue
                r = live_rel.get((w['monday'], s['id']))
                r = r if r and _same_shift(r, s) else None
                row = {'id': s['id'], 'week': w['monday'], 'date': s['date'], 'start': s['start'], 'end': s['end'], 'side': s['side'],
                       'may': s['date'] > now and s['side'] in RELEASABLE and not r}
                if r:
                    row['release'] = {'id': r['id'], 'state': r['state'], 'by': ask[r['pickup']]['by'] if r['pickup'] else ''}
                shifts.append(row)
        open_shifts = []
        for r in rel.values():
            w = weeks.get(r['week'])
            s = w['live'].get(r['shift']) if w else None
            if r['state'] != 'open' or r['date'] <= now or r['byId'] == p['id'] or not _same_shift(r, s):
                continue
            mine = shifts_for(w, p['name'])
            if S.key(s['name']) == S.key(name_in(w, p['name']) or '') or (sides and s['side'] not in sides):
                continue
            if any(m['date'] == s['date'] and m['start'] < s['end'] and s['start'] < m['end'] for m in mine):
                continue
            open_shifts.append({'id': r['id'], 'date': s['date'], 'start': s['start'], 'end': s['end'], 'side': s['side'], 'by': s['name'],
                                'after': S.paid_minutes(mine + [s], brk)})
        open_shifts.sort(key=lambda o: (o['date'], o['start']))
        since = (time.time() - ANSWERED_DAYS * 86400) * 1000
        pickups, timeoff, avail_now, avail_wait = [], [], None, None
        for a in sorted((a for a in ask.values() if a['byId'] == p['id']), key=lambda a: a['at']):
            fresh = a.get('decidedAt', 0) >= since
            if a['kind'] == 'pickup':
                r = rel[a['release']]
                if (a['state'] == 'waiting' and r['date'] >= now) or (a['state'] in ('approved', 'declined', 'void') and fresh):
                    pickups.append(dict(_snap(r), id=a['id'], state=a['state'], at=a['at'], name=r['name'], why=a.get('why') or ''))
            elif a['kind'] == 'timeoff':
                if (a['state'] in ('waiting', 'approved') and a['to'] >= now) or (a['state'] == 'declined' and fresh):
                    timeoff.append({k: a.get(k) or '' for k in ('id', 'from', 'to', 'note', 'state', 'at', 'asked', 'why')})
            elif a['state'] == 'approved' and (not avail_now or a.get('decidedAt', 0) >= avail_now.get('decidedAt', 0)):
                avail_now = a
            elif a['state'] == 'waiting':
                avail_wait = a
        return {
            'on': True, 'trying': trying, 'today': now, 'me': p['name'],
            'answer': sum(1 for _ in _waiting(st, now)) if p['role'] in S.BUILDERS else None,
            'weeks': [{'week': w['monday'], 'published': bool(w['live']), 'minutes': S.paid_minutes(shifts_for(w, p['name']), brk)} for w in weeks.values()],
            'shifts': shifts, 'open': open_shifts, 'pickups': pickups, 'timeoff': sorted(timeoff, key=lambda t: t['from']),
            'avail': {'now': avail_now['days'] if avail_now else None,
                      'waiting': {'id': avail_wait['id'], 'days': avail_wait['days'], 'at': avail_wait['at']} if avail_wait else None},
        }

    def act(p, b):
        st = asks.state()
        if not st['on'] and p['role'] not in S.BUILDERS:
            raise Refused('Requests aren’t switched on yet.', 403)
        now, op = today(), b.get('op')
        rel, ask = st['rel'], st['ask']
        mine_waiting = sum(1 for a in _waiting(st, now) if a['byId'] == p['id'])

        def room():
            if mine_waiting >= WAITING_MAX:
                raise Refused('You have a lot waiting for an answer. Give those a chance first.')

        if op == 'release':
            monday = S._iso(b.get('week'))
            w = weeks_now().get(monday)
            s = w['live'].get(str(b.get('shift') or '')) if w else None
            if not s or S.key(s['name']) != S.key(name_in(w, p['name']) or ''):
                raise Refused('That shift isn’t one of yours on the published schedule.')
            if s['date'] <= now:
                raise Refused('A shift can be released up to the day before. For today’s, call or text a leader.')
            if s['side'] not in RELEASABLE:
                raise Refused('An office shift isn’t released here. Talk to a director.')
            old = next((r for r in rel.values() if r['week'] == monday and r['shift'] == s['id'] and r['state'] in ('open', 'asked')), None)
            if old and _same_shift(old, s):
                raise Refused('That shift is already released.')
            if old:
                asks.add('void', p, {'release': old['id'], 'why': 'The schedule changed'})
            asks.add('release', p, {'week': monday, 'shift': s['id'], 'date': s['date'], 'start': s['start'], 'end': s['end'],
                                    'side': s['side'], 'name': s['name']})
        elif op == 'keep':
            r = rel.get(str(b.get('id') or ''))
            if not r or r['byId'] != p['id'] or r['state'] not in ('open', 'asked'):
                raise Refused('That shift isn’t released any more.')
            asks.add('keep', p, {'release': r['id']})
        elif op == 'pickup':
            room()
            weeks = weeks_now()                    # before the requests' lock: an approval holds the weeks' lock, then this one
            with asks.lock:
                rel = asks.state()['rel']
                r = rel.get(str(b.get('id') or ''))
                w = weeks.get(r['week']) if r else None
                s = w['live'].get(r['shift']) if w else None
                if not r or r['state'] != 'open' or not _same_shift(r, s):
                    raise Refused('Someone else asked for that shift first, or it was taken back.', 409)
                if r['date'] <= now:
                    raise Refused('A shift can be picked up until the day before. For today’s, call or text a leader.')
                if r['byId'] == p['id'] or S.key(s['name']) == S.key(name_in(w, p['name']) or ''):
                    raise Refused('That shift is yours already.')
                if any(m['date'] == s['date'] and m['start'] < s['end'] and s['start'] < m['end'] for m in shifts_for(w, p['name'])):
                    raise Refused('You are already working then.')
                asks.add('pickup', p, {'release': r['id']})
        elif op == 'withdraw':
            a = ask.get(str(b.get('id') or ''))
            if not a or a['byId'] != p['id'] or not (a['state'] == 'waiting' or (a['kind'] == 'timeoff' and a['state'] == 'approved')):
                raise Refused('That request can’t be taken back any more.')
            asks.add('withdraw', p, {'req': a['id']})
        elif op == 'timeoff':
            room()
            first, last = S._iso(b.get('from')), S._iso(b.get('to') or b.get('from'))
            if not first or not last or last < first:
                raise Refused('Pick the first and the last day off.')
            if first <= now:
                raise Refused('Time off starts tomorrow or later. For today, call or text a leader.')
            span = (_date.fromisoformat(last) - _date.fromisoformat(first)).days + 1
            if span > TIMEOFF_MAX_DAYS:
                raise Refused(f'One request is {TIMEOFF_MAX_DAYS} days at most. For longer, talk to a director.')
            if (_date.fromisoformat(first) - _date.fromisoformat(now)).days > TIMEOFF_AHEAD_DAYS:
                raise Refused('That is more than a year away.')
            if any(a['byId'] == p['id'] and a['kind'] == 'timeoff' and a['state'] in ('waiting', 'approved') and a['from'] <= last and first <= a['to']
                   for a in ask.values()):
                raise Refused('You already asked for time off on some of those days.')
            asks.add('timeoff', p, {'from': first, 'to': last, 'note': S._text(b.get('note'), NOTE_MAX), 'asked': now})
        elif op == 'avail':
            room()
            days = clean_avail(b.get('days'))
            if st['approved']['avail'].get(S.key(p['name'])) == days:
                raise Refused('That is your availability already.')
            for a in ask.values():
                if a['byId'] == p['id'] and a['kind'] == 'avail' and a['state'] == 'waiting':
                    asks.add('withdraw', p, {'req': a['id']})          # the newer ask stands in for it
            asks.add('avail', p, {'days': days})
        else:
            raise Refused('Unknown request.')

    # ----- the approvers' side -----

    def side_of(weeks, name):
        """The side someone is mostly scheduled on in the weeks at hand, or ''."""
        n = {}
        for w in weeks.values():
            for s in shifts_for(w, name):
                if s['side'] in S.FLOOR:
                    n[s['side']] = n.get(s['side'], 0) + 1
        return max(n, key=n.get) if n else ''

    def requests_view(p, more=None):
        st = asks.state()
        now, weeks, rule_list, team = today(), weeks_now(), rules(), the_team()
        brk, rel, ask = break_rule(rule_list), st['rel'], st['ask']
        notice = next(r for r in rule_list if r['id'] == 'notice')
        base = {}

        def flags_of(monday, shifts):
            return S.check(shifts, monday, rule_list, team, st['approved'])

        rows = {'shifts': [], 'timeoff': [], 'avail': []}
        for a in _waiting(st, now):
            if a['kind'] == 'pickup':
                r = rel[a['release']]
                w = weeks.get(r['week'])
                s = w['live'].get(r['shift']) if w else None
                row = dict(_snap(r), id=a['id'], at=a['at'], picker=a['by'], releaser=r['name'])
                if not _same_shift(r, s):
                    row['stale'] = True
                else:
                    live = list(w['live'].values())
                    if r['week'] not in base:
                        base[r['week']] = flags_of(r['week'], live)
                    theirs = shifts_for(w, a['by'])
                    after = handed(s, name_in(w, a['by']) or a['by'], team.info(a['by'])['role'])
                    new = _newly(flags_of(r['week'], [dict(after, id=s['id']) if x['id'] == s['id'] else x for x in live]), base[r['week']])
                    row.update(flags=[{'tag': f['tag'] or f['label'], 'title': f['title'], 'text': f['text'], 'level': f['level']} for f in new[:4]],
                               pickerFrom=S.paid_minutes(theirs, brk), pickerTo=S.paid_minutes(theirs + [s], brk),
                               releaserTo=S.paid_minutes([x for x in shifts_for(w, s['name']) if x['id'] != s['id']], brk))
                rows['shifts'].append(row)
            elif a['kind'] == 'timeoff':
                first, last = a['from'], a['to']
                on_days = [dict(_snap(dict(s, week=w['monday']))) for w in weeks.values() for s in shifts_for(w, a['by']) if first <= s['date'] <= last]
                side = side_of(weeks, a['by'])
                others = {x['byId'] for x in ask.values() if x['kind'] == 'timeoff' and x['state'] == 'approved' and x['byId'] != a['byId']
                          and x['from'] <= last and first <= x['to'] and (not side or side_of(weeks, x['by']) in ('', side))}
                ahead = (_date.fromisoformat(first) - _date.fromisoformat(a['asked'])).days if a.get('asked') else None
                rows['timeoff'].append({'id': a['id'], 'at': a['at'], 'name': a['by'], 'from': first, 'to': last, 'note': a['note'], 'asked': a.get('asked') or '',
                                        'days': sum(1 for i in range((_date.fromisoformat(last) - _date.fromisoformat(first)).days + 1)
                                                    if (_date.fromisoformat(first) + timedelta(days=i)).weekday() < 6),
                                        'shifts': on_days, 'side': side, 'others': len(others),
                                        'short': ahead if notice['on'] and ahead is not None and ahead < notice['vals'][0]['v'] else None,
                                        'notice': notice['vals'][0]['v']})
            else:
                rows['avail'].append({'id': a['id'], 'at': a['at'], 'name': a['by'], 'days': a['days'],
                                      'was': st['approved']['avail'].get(S.key(a['by']))})
        released = []
        for r in rel.values():
            w = weeks.get(r['week'])
            if r['state'] == 'open' and r['date'] > now and w and _same_shift(r, w['live'].get(r['shift'])):
                released.append(dict(_snap(r), id=r['id'], at=r['at'], name=r['name']))
        since = (time.time() - ANSWERED_DAYS * 86400) * 1000
        answered = []
        for a in ask.values():
            if a['state'] in ('approved', 'declined') and a.get('decidedAt', 0) >= since:
                row = {'id': a['id'], 'kind': a['kind'], 'state': a['state'], 'name': a['by'], 'by': a.get('decidedBy') or '', 'at': a['decidedAt'], 'why': a.get('why') or ''}
                if a['kind'] == 'pickup':
                    row.update(_snap(rel[a['release']]), releaser=rel[a['release']]['name'])
                elif a['kind'] == 'timeoff':
                    row.update({'from': a['from'], 'to': a['to']})
                answered.append(row)
        answered.sort(key=lambda r: r['at'], reverse=True)
        waiting = rows['shifts'] + rows['timeoff'] + rows['avail']
        on_file = len(st['approved']['avail'])
        return dict({
            'on': st['on'], 'switched': {k: st['switched'].get(k) for k in ('by', 'at') if st['switched'].get(k)}, 'today': now,
            'count': len(waiting), 'oldest': min((r['at'] for r in waiting), default=None),
            'shifts': rows['shifts'], 'timeoff': rows['timeoff'], 'avail': rows['avail'],
            'released': sorted(released, key=lambda r: (r['date'], r['start'])),
            'answered': answered[:ANSWERED_SHOWN], 'answeredCount': len(answered),
            'onFile': {'avail': on_file, 'timeoff': sum(len(v) for v in st['approved']['off'].values())},
            'week': S.monday_of(now), 'may': {'switch': p['role'] in S.RULE_OWNERS},
        }, **(more or {}))

    def decide(p, b):
        st = asks.state()
        a = st['ask'].get(str(b.get('id') or ''))
        if not a:
            raise Refused('That request isn’t there any more.', 404)
        if a['state'] != 'waiting':
            raise Refused('That one was already answered or taken back.', 409)
        if a['byId'] == p['id']:
            raise Refused('Someone else answers your own request.', 403)
        ok, why = b.get('ok') is True, S._text(b.get('why'), NOTE_MAX)
        more = None
        if a['kind'] == 'pickup' and ok:
            r = st['rel'][a['release']]
            if r['date'] < today():
                raise Refused('That shift has passed.')
            days = S.week_days(r['week'])
            with store.lock:
                tree = store.week(r['week'], force=True)
                live = S.shifts_of(tree.get('live'), days)
                w = {'monday': r['week'], 'days': days, 'live': live}
                s = live.get(r['shift'])
                to = name_in(w, a['by']) or a['by']
                done = bool(s) and S.key(s['name']) == S.key(to) and all(s.get(k) == r.get(k) for k in ('date', 'start', 'end', 'side'))
                if not done:                       # a second try after the week was written and the answer wasn't
                    if not _same_shift(r, s):
                        asks.add('void', p, {'release': r['id'], 'why': 'The schedule changed'})
                        raise Refused('That shift changed after it was released, so it can’t be handed over. The request was cleared.', 409)
                    new = dict(handed(s, to, the_team().info(a['by'])['role']), by=p['name'], at=int(time.time() * 1000))
                    updates = {f"live/{s['id']}": new}
                    draft = S.shifts_of(tree.get('draft'), days).get(s['id'])
                    if draft and all(draft.get(k) == s.get(k) for k in ('name', 'date', 'side', 'start', 'end')):
                        updates[f"draft/{s['id']}"] = dict(new, **({'note': draft['note']} if draft.get('note') else {}))
                    updates.update(stamp(p))
                    store.write(r['week'], updates)
                    live = S.shifts_of(store.week(r['week']).get('live'), days)
                more = {'apply': {'week': r['week'], 'date': r['date'], 'days': {r['date']: S.roster_days(live.values(), days)[r['date']]}}}
            print(f"[SCHEDULE] pick-up approved: {r['date']} {S.clock(r['start'])}")
        asks.add('decide', p, {'req': a['id'], 'ok': ok, 'why': why})
        return more

    @app.route('/api/schedule/mine', methods=['GET', 'POST'])
    def schedule_mine():
        p = named()
        if request.method == 'POST':
            act(p, body())
            return jsonify(dict(mine_view(p), ok=True))
        return jsonify(mine_view(p))

    @app.route('/api/schedule/requests', methods=['GET', 'POST'])
    def schedule_requests():
        p = approver()
        if request.method == 'GET':
            if request.args.get('fresh') == '1':
                asks.ensure(force=True)
            return jsonify(requests_view(p))
        b = body()
        if b.get('op') == 'switch':
            if p['role'] not in S.RULE_OWNERS:
                raise Refused('A director switches requests on.', 403)
            if not isinstance(b.get('on'), bool):
                raise Refused('On or off?')
            asks.switch(b['on'], p)
            return jsonify(dict(requests_view(p), ok=True))
        if b.get('op') != 'decide':
            raise Refused('Unknown request.')
        return jsonify(dict(requests_view(p, decide(p, b)), ok=True))

    @app.route('/api/schedule/requests/export')
    def schedule_requests_export():
        approver()
        st = asks.state()
        kind = request.args.get('kind')
        if kind == 'availability':
            monday = S._iso(request.args.get('week')) or S.monday_of(today())
            if S.monday_of(monday) != monday:
                raise Refused('That week isn’t one the hub can read.')
            avail = st['approved']['avail']
            people = {S.key(x['name']): x['name'] for x in the_team().people}
            rows = [(people.get(k) or next((a['by'] for a in st['ask'].values() if S.key(a['by']) == k), k), days) for k, days in avail.items()]
            rows += [(name, None) for k, name in people.items() if k not in avail]
            text, name = availability_csv(monday, rows), f'Availability_{monday}.csv'
        elif kind == 'timeoff':
            now = today()
            rows = sorted((a for a in st['ask'].values() if a['kind'] == 'timeoff' and a['state'] in ('waiting', 'approved') and a['to'] >= now),
                          key=lambda a: (a['from'], S.key(a['by'])))
            text, name = timeoff_csv(rows), f'Time_off_from_{now}.csv'
        else:
            raise Refused('Availability or time off?')
        return Response('﻿' + text, mimetype='text/csv', headers={'Content-Disposition': f'attachment; filename="{name}"'})

    return asks
