"""The Apple Watch app's side of the hub (Tim, Dec 25 2026: he picked layout
A, "One thing at a time"; the app itself is in watch/).

`GET /api/watch` answers everything the watch shows in one small reply (about
1 KB, since every watch asks again while it is on screen): the task timers,
who is on a break and who still has one coming, and the floor right now
(people on and open spots, Front and Kitchen). `POST /api/watch/break` starts,
ends or takes back a break. A timer is reset through the Timers page's own
/api/timers/events, so its credit and its misses follow the one rule.

Nothing new is kept: timers come from timers_api, breaks and spots from the
saved Set Ups and rosters. A break is written the way a phone's save is (two
changes to `setups`, a conditional write), so every other phone hears of it on
its next sync. Team Leads and up only.

The floor's counts are Set Ups' own (suDaypartTiming in setup-rules.js,
suDaypartModel in setups-board.js); tests/test_watch.py runs both on the same
days and fails if they part.
"""
import re
import time
from datetime import datetime, timedelta

from flask import jsonify, request

import setup_feed
import timers_api

MIN = 60_000
BREAK_LEN = 30                # minutes; break-planner.js BREAK_LEN
BREAK_MIN_SHIFT = 360         # minutes on the floor that earn a break; BREAK_MIN_SHIFT there
EDGE_MIN = 10                 # setup-rules.js SU_EDGE_MIN
HANDOFF_EARLY_MIN = 60        # SU_HANDOFF_EARLY_MIN
HANDOFF_LATE_MIN = 30         # SU_HANDOFF_LATE_MIN
BRIEF_MIN = 60                # daypicker-and-positions.js ROSTER_BRIEF_MIN
SIDES = ('foh', 'boh')


# ----- the roster, as Set Ups reads it --------------------------------------------

def shift_minutes(text):
    """"5:30a" → 330 (parseShiftTimeToMinutes); None when it isn't a time."""
    m = re.match(r'(\d{1,2}):(\d{2})\s*([ap])', str(text or '').strip().lower())
    if not m:
        return None
    hour, late = int(m[1]), m[3] == 'p'
    if hour == 12:
        hour = 12 if late else 0
    elif late:
        hour += 12
    return hour * 60 + int(m[2])


def _parts(entry):
    blocks = entry.get('blocks')
    return [b for b in blocks if isinstance(b, dict)] if isinstance(blocks, list) and blocks else [entry]


def shift_blocks(entry):
    """Minutes on the floor as [(start, end)] (suShiftBlocks). A shift that
    ends at or after midnight runs past the end of the day."""
    out = []
    for b in _parts(entry):
        s, e = shift_minutes(b.get('start')), shift_minutes(b.get('end'))
        if s is not None and e is not None:
            out.append((s, e + 1440 if e <= s else e))
    return out


def _roster(sections, side, date):
    days = (sections.get('rosters') or {}).get(f'{side}Roster') or {}
    people = days.get(date) if isinstance(days, dict) else None
    return [p for p in people if isinstance(p, dict) and p.get('name')] if isinstance(people, list) else []


def _is_brief(entry, start, end):
    """In a daypart for under an hour, or under half of a short one (rosterBrief)."""
    mins = 0
    for b in _parts(entry):
        s, e = shift_minutes(b.get('start')), shift_minutes(b.get('end'))
        if s is None or e is None:
            mins += end - start
            continue
        if e <= s:
            e += 1440
        mins += max(0, min(e, end) - max(s, start))
    return mins < min(BRIEF_MIN, (end - start) / 2)


def _is_on(entry, start, end):
    """On in this daypart; hours that can't be read count as on (rosterOverlaps)."""
    unread = any(shift_minutes(b.get(k)) is None for b in _parts(entry) for k in ('start', 'end'))
    return (unread or any(s < end and e > start for s, e in shift_blocks(entry))) and not _is_brief(entry, start, end)


def on_daypart(roster, start, end):
    """(people on, spots they need): a hand-off's two halves need one spot
    between them (suDaypartTiming's effective). Someone there under an hour
    isn't on (availableForDaypart), but still half of a hand-off."""
    people, on = [], sum(1 for p in roster if _is_on(p, start, end))
    for entry in roster:
        inside = [(s, e) for s, e in shift_blocks(entry) if s < end and e > start]
        if not inside:
            continue
        begins = max(start, min(s for s, _ in inside))
        ends = min(end, max(e for _, e in inside))
        people.append({'name': entry['name'], 'brief': _is_brief(entry, start, end),
                       'arrives': begins if begins > start + EDGE_MIN else None,
                       'leaves': ends if ends < end - EDGE_MIN else None})
    used, pairs = set(), 0
    for out in sorted((p for p in people if p['leaves'] is not None and p['arrives'] is None), key=lambda p: p['leaves']):
        takes = [p for p in people if p is not out and p['arrives'] is not None and p['leaves'] is None and p['name'] not in used
                 and out['leaves'] - HANDOFF_EARLY_MIN <= p['arrives'] <= out['leaves'] + HANDOFF_LATE_MIN]
        if takes:
            nearest = min(takes, key=lambda p: (abs(p['arrives'] - out['leaves']), p['name'].lower()))
            used |= {nearest['name'], out['name']}
            pairs += 1
    counted = [p for p in people if not p['brief'] or p['name'] in used]
    return on, len(counted) - pairs if counted else on


def _low(name):
    return str(name or '').strip().lower()


def _shadowing(sections, side, date, daypart, spots):
    """Trainers on their new hire's spot with none of their own: the two need
    one spot between them (new-hires.js nhShadowing). A pairing is only ever
    made for a new hire, so it is taken at its word here."""
    pairs = (sections.get('setups') or {}).get('trainPairs') or {}
    placed = {_low(n) for names in spots.values() for n in names}
    out = set()
    for who in placed:
        key = f'{side}||{date}||{who}'
        trainer = _low(pairs.get(key))
        if trainer and pairs.get(f'{key}||{daypart}') != '' and trainer not in placed:
            out.add(trainer)
    return out


def floor(sections, layout, side, now):
    """{daypart, on, open: [spots nobody is on]} for one side at a moment."""
    date, minute = now.date().isoformat(), now.hour * 60 + now.minute
    dayparts, times = layout[side]['dayparts'], [timers_api._mins(t) for t in layout[side]['times']]
    i = max((n for n, t in enumerate(times) if t <= minute), default=0)
    start, end, daypart = times[i], times[i + 1] if i + 1 < len(times) else times[i] + 120, dayparts[i]
    saved = ((sections.get('manager') or {}).get('positionLists') or {}).get(side) or {}
    slots = saved.get(daypart) or layout[side]['positions'].get(daypart, [])

    prefix, spots = f'{side}||{date}||{daypart}||', {}
    for key, value in ((sections.get('setups') or {}).get('posAssignments') or {}).items():
        if key.startswith(prefix):
            spots[key[len(prefix):]] = setup_feed.split_names(value)
    roster = _roster(sections, side, date)
    on, needed = on_daypart(roster, start, end)
    shadowing = _shadowing(sections, side, date, daypart, spots)
    sharing = sum(1 for p in roster if _low(p['name']) in shadowing and _is_on(p, start, end))
    headcount = max(0, needed - sharing)
    return {'daypart': daypart.split(' (')[0], 'on': on, 'open': [s for s in slots[:headcount] if not spots.get(s)]}


# ----- breaks -----------------------------------------------------------------------

def break_key(side, date, name):
    return f'{side}||{date}||{name}'                # breakKeyFor


def breaks(sections, now, now_ms):
    """Who is on a break (first back first), then who is on the floor and
    still has one coming (longest on first). A break is owed from six hours
    on the floor; one whose half hour is up is done, as on Set Ups."""
    date, minute = now.date().isoformat(), now.hour * 60 + now.minute
    setups = sections.get('setups') or {}
    running, done = setups.get('breakCountdowns') or {}, setups.get('completedBreaks') or {}
    everyone = {p['name'] for side in SIDES for p in _roster(sections, side, date)}
    shown = setup_feed.display_names(everyone)
    out, owed = [], []
    for side in SIDES:
        for p in _roster(sections, side, date):
            key, blocks = break_key(side, date, p['name']), shift_blocks(p)
            who = {'side': side, 'name': p['name'], 'short': shown.get(_low(p['name']), p['name'])}
            until = running.get(key)
            if isinstance(until, (int, float)) and not isinstance(until, bool):
                if until > now_ms:
                    out.append({**who, 'until': int(until)})
                continue
            if done.get(key) or sum(e - s for s, e in blocks) < BREAK_MIN_SHIFT:
                continue
            here = next(((s, e) for s, e in blocks if s <= minute < e), None)
            if here:
                midnight = datetime(now.year, now.month, now.day, tzinfo=now.tzinfo)
                owed.append({**who, 'since': int((midnight + timedelta(minutes=min(s for s, _ in blocks))).timestamp() * 1000),
                             'off': int((midnight + timedelta(minutes=max(e for _, e in blocks))).timestamp() * 1000)})
    return (sorted(out, key=lambda b: b['until']) + sorted(owed, key=lambda b: (b['since'], b['off'], b['short'].lower())))


# ----- timers -----------------------------------------------------------------------

def timers(events, now_ms, tz):
    """Each timer as the Timers page has it, soonest first; none while the
    store is closed. `due` is None for one nobody has ever reset, `paused` is
    when a paused one is back (its close, when paused for the day)."""
    f = timers_api.fold(events)
    hours = timers_api.hours_on(datetime.fromtimestamp(now_ms / 1000, tz).date(), f['config']['hours'], tz)
    if not hours or not hours[0] <= now_ms < hours[1]:
        return []
    out = []
    for t in f['config']['timers']:
        row = {'id': t['id'], 'name': t['name'], 'every': t['interval'], 'due': None}
        c = timers_api.cycle(t, f['last'].get(t['id']), now_ms, f['config']['hours'], tz, f['pauses'].get(t['id']))
        if c:
            row['due'] = c['due']
            if c['paused']:
                row['paused'] = c['paused'][1]
        out.append(row)
    return sorted(out, key=lambda r: ('paused' in r, r['due'] is None, r['due'] or 0))


# ----- the reply --------------------------------------------------------------------

def build(sections, events, layout, now_ms, tz, me=None):
    now = datetime.fromtimestamp(now_ms / 1000, tz)
    config = timers_api.fold(events)['config']
    hours = timers_api.hours_on(now.date(), config['hours'], tz)
    is_open = bool(hours) and hours[0] <= now_ms < hours[1]
    return {'now': now_ms, 'open': is_open, 'me': (me or {}).get('name') or '',
            'timers': timers(events, now_ms, tz), 'breaks': breaks(sections, now, now_ms),
            'floor': {side: floor(sections, layout, side, now) for side in SIDES} if is_open else None}


def break_ops(sections, date, now_ms, side, name, do):
    """The changes to `setups` one tap makes, [] when it is already so."""
    setups = sections.get('setups') or {}
    key = break_key(side, date, name)
    until = (setups.get('breakCountdowns') or {}).get(key)
    done = bool((setups.get('completedBreaks') or {}).get(key))
    if do == 'start':
        return [] if until or done else [{'o': 'set', 'p': ['breakCountdowns', key], 'v': now_ms + BREAK_LEN * MIN}]
    clear = [{'o': 'del', 'p': ['breakCountdowns', key]}] if until else []
    if do == 'cancel':                             # a start tapped by mistake
        return clear
    return clear + ([] if done else [{'o': 'set', 'p': ['completedBreaks', key], 'v': True}])


def register(app, me, may_open, sections, events, layout, change_setups, tz):
    """Add /api/watch. `may_open()` is Team Leads and up; `sections()` the
    saved state; `events()` the timers' events; `change_setups(make)` saves the
    changes make(sections) returns to the latest Set Ups."""

    @app.after_request
    def _watch_never_cached(resp):
        if request.path.startswith('/api/watch'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    def closed():
        if may_open():
            return None
        if not me():
            return jsonify({'error': 'Sign in with your clock-in PIN.', 'signIn': True}), 401
        return jsonify({'error': 'The watch app is for Team Leads and up.'}), 403

    def saved():
        got = sections()
        if got is None:
            raise timers_api.Unavailable()
        return got

    def unavailable():
        return jsonify({'error': 'The hub couldn’t be read. Try again in a moment.'}), 503

    def reply():
        now_ms = int(time.time() * 1000)
        try:
            return jsonify(build(saved(), events(), layout(), now_ms, tz, me()))
        except timers_api.Unavailable:
            return unavailable()

    @app.route('/api/watch')
    def watch_state():
        return closed() or reply()

    @app.route('/api/watch/break', methods=['POST'])
    def watch_break():
        no = closed()
        if no:
            return no
        body = request.get_json(silent=True)
        body = body if isinstance(body, dict) else {}
        side, name, do = body.get('side'), body.get('name'), body.get('do')
        if side not in SIDES or not isinstance(name, str) or do not in ('start', 'done', 'cancel'):
            return jsonify({'error': 'Unknown step.'}), 400
        now_ms = int(time.time() * 1000)
        date = datetime.fromtimestamp(now_ms / 1000, tz).date().isoformat()
        try:
            here = any(p['name'] == name for p in _roster(saved(), side, date))
        except timers_api.Unavailable:
            return unavailable()
        if not here:
            return jsonify({'error': 'They aren’t on today’s roster any more.'}), 409
        try:
            change_setups(lambda now: break_ops(now, date, now_ms, side, name, do))
        except Exception as e:
            print(f'[WATCH] break not saved: {type(e).__name__}')
            return jsonify({'error': 'That didn’t save. Try again.'}), 503
        return reply()
