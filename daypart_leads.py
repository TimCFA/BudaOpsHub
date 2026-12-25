"""Who leads each part of the day (Tim, Dec 24 2026: "Rules for who leads each
day part"), front of house. The hub names three leads a day from the schedule:

  Morning    Early Breakfast, Breakfast, Lunch   6:00 to 1:00
  Afternoon  Transition, Mid                     1:00 to 5:00
  Night      Dinner, Close                       5:00 to close

The rules, in order:
  1. A Team Lead who is on for the whole block leads it. With nobody on for all
     of it, whoever is on for most of it does; the lead before them stays until
     they arrive, and someone else finishes it if they leave early.
  2. Two or more: whoever isn't leading another block that day, then whoever
     has led the smallest share of the blocks they could have in the last four
     weeks. Their Team Lead PEA only breaks a tie.
  3. Someone who comes off the schedule: the next one moves up.
The hub never says why someone was picked (Tim: "I would say not to explain why
someone is being picked").

Directors change a lead ahead of time, Team Leads on the day; a change on the
day is a swap, kept with who made it, when and why, and each director sees it
on Needs you until they tap Got it (Tim: "assigned vs actual shift
leadership").

Only the server writes the lead on Set Ups (posAssignments
'foh||<date>||<daypart>||Lead Captain'), so timers, zones, the huddle and the
rest read it where they always have. Everything behind it is events under
leads/events/<id> in Firebase, never a saved-state section:

  named  {date, parts}                       the hub's own naming, as the schedule comes in
  pick   {date, block, name, parts, was, ahead, why, note}   a leader's change
  moved  {date, parts, off}                  the next one up, on the day
  day    {date, assigned, led, could}        a finished day, for good
  seen   {of}                                a director's Got it

  GET  /api/leads/week?from=   directors: the week's leads, assigned and actual
  POST /api/leads/swap         {date, block, name, why, note, cid}
  POST /api/leads/seen         {of}

Tests: tests/test_daypart_leads.py.
"""
import re
from datetime import date as _date, datetime, timedelta

from flask import jsonify, request

import talent_api
from talent_api import MAX_BODY, Refused, Unavailable

LEAD = 'Lead Captain'
# Set Ups' dayparts (timers_api.FOH_DAYPARTS, zone-reset.js fohDayparts), with when each starts.
DAYPARTS = [('Early Breakfast (6:00-8:00)', 360), ('Breakfast (8:00-10:30)', 480), ('Lunch (10:30-1:00)', 630),
            ('Transition (1:00-2:00)', 780), ('Mid (2:00-5:00)', 840), ('Dinner (5:00-8:00)', 1020), ('Close (8:00-10:00)', 1200)]
NAMES = [n for n, _ in DAYPARTS]
BLOCKS = [('morning', 'Morning', NAMES[0:3]), ('afternoon', 'Afternoon', NAMES[3:5]), ('night', 'Night', NAMES[5:7])]
BLOCK_OF = {dp: b for b, _, dps in BLOCKS for dp in dps}
LATE_DAYS = (4, 5)                  # Friday and Saturday close at 11
CLOSE, CLOSE_LATE = 1320, 1380
SLACK = 10                          # a shift starting 6:05 is on for the morning
BRIEF_MIN = 60                      # under an hour of a daypart isn't leading it (Set Ups' rosterBrief)
SHARE_DAYS = 28
NOTICE_DAYS = 3                     # a swap waits on Needs you this long at most
AHEAD_DAYS = 7                      # nobody to lead: directors hear a week ahead
WHY = {'called_in': 'Called in', 'late': 'Running late', 'left': 'Left early', 'elsewhere': 'Needed elsewhere', 'other': 'Something else'}
OWNERS = ('director', 'manager')    # any day, and the week
SWAPPERS = OWNERS + ('lead', 'admin')
EVENT_TYPES = ('named', 'pick', 'moved', 'day', 'seen')


class Store(talent_api.Store):
    path, types, tag = 'leads/events', EVENT_TYPES, 'LEADS'


HUB = {'id': 'hub', 'name': ''}


def key_of(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


def slot(day, dp):
    return f'foh||{day}||{dp}||{LEAD}'


def close_of(day):
    return CLOSE_LATE if _date.fromisoformat(day).weekday() in LATE_DAYS else CLOSE


def window(day, dp):
    i = NAMES.index(dp)
    return DAYPARTS[i][1], DAYPARTS[i + 1][1] if i + 1 < len(DAYPARTS) else close_of(day)


# ----- The schedule -----

def _mins(s):
    m = re.match(r'^\s*(\d{1,2}):(\d{2})\s*([ap])', str(s or '').lower())
    if not m:
        return None
    return (int(m[1]) % 12 + (12 if m[3] == 'p' else 0)) * 60 + int(m[2])


def _spans(entry):
    out = []
    blocks = entry.get('blocks') if isinstance(entry.get('blocks'), list) and entry.get('blocks') else [entry]
    for b in blocks:
        s, e = _mins((b or {}).get('start')), _mins((b or {}).get('end'))
        if s is None or e is None:
            continue
        out.append((s, e if e > s else e + 1440))
    return out


def people_on(roster, leaders, directors=()):
    """{name: {'spans', 'start', 'end'}}: the Team Leads on a day's front of
    house schedule, by HotSchedules' own mark or the hub's leader list."""
    lead, own = {key_of(n) for n in leaders}, {key_of(n) for n in directors}
    out = {}
    for e in roster or []:
        if not isinstance(e, dict) or not e.get('name'):
            continue
        k = key_of(e['name'])
        spans = _spans(e)
        if spans and (k in lead or (e.get('leader') and k not in own)) and not (e.get('training') and k not in lead):
            out[e['name']] = {'spans': spans, 'start': e.get('start') or '', 'end': e.get('end') or ''}
    return out


def _covered(p, start, end):
    return sum(max(0, min(e, end) - max(s, start)) for s, e in p['spans'])


def on_for(p, day, dp):
    """On long enough to lead a daypart: an hour of it, or half of a short one."""
    s, e = window(day, dp)
    return _covered(p, s, e) >= min(BRIEF_MIN, (e - s) / 2)


def on_all(p, day, dps):
    s, e = window(day, dps[0])[0], window(day, dps[-1])[1]
    return any(a <= s + SLACK and b >= e - SLACK for a, b in p['spans'])


# ----- The rules -----

def name_day(day, people, keep, share, pea, over=()):
    """{daypart: name or None}. `keep` is who already leads what (left as it
    is); `share(name)` (led, could) of late; `pea(name)` breaks a tie; `over`
    are the dayparts already gone, never named after the fact."""
    parts = {dp: keep.get(dp) for dp in NAMES}
    blocks = []
    for b, _, dps in BLOCKS:
        todo = [dp for dp in dps if not parts[dp] and dp not in over]
        if todo:
            blocks.append((b, todo, [n for n, p in people.items() if on_all(p, day, todo)]))
    # The block with the fewest who could lead it is settled first, so its one
    # Team Lead isn't spent on another.
    for b, todo, full in sorted(blocks, key=lambda x: len(x[2]) or 99):
        busy = {n for dp, n in parts.items() if n and BLOCK_OF[dp] != b}

        def rank(n):
            led, could = share(n)
            return (n in busy, led / could if could else 0, led, -(pea(n) or 0), key_of(n))
        if full:
            best = min(full, key=rank)
            parts.update({dp: best for dp in todo})
            continue
        cover = {n: sum(_covered(p, *window(day, dp)) for dp in todo if on_for(p, day, dp)) for n, p in people.items()}
        main = min((n for n in cover if cover[n]), key=lambda n: (n in busy, -cover[n]) + rank(n), default=None)
        for dp in todo:
            here = [n for n, p in people.items() if on_for(p, day, dp)]
            i = NAMES.index(dp)
            before = parts[NAMES[i - 1]] if i else None
            parts[dp] = (main if main in here else before if before in here else min(here, key=rank, default=None))
    return parts


def main_of(day, parts, dps):
    """Who led most of a block."""
    held = {}
    for dp in dps:
        if parts.get(dp):
            s, e = window(day, dp)
            held[parts[dp]] = held.get(parts[dp], 0) + e - s
    return max(held, key=held.get) if held else None


def could_lead(day, people, parts):
    """{block: [names]}: who was on for all of it, and whoever led it."""
    out = {}
    for b, _, dps in BLOCKS:
        names = [n for n, p in people.items() if on_all(p, day, dps)]
        led = main_of(day, parts, dps)
        out[b] = sorted(set(names) | ({led} if led else set()))
    return out


# ----- What was kept -----

def fold(events):
    """{'days': {date: {parts, src, assigned, changes}}, 'records': {date: a
    finished day}, 'seen': {event id: {person ids}}}."""
    days, records, seen = {}, {}, {}
    for e in sorted(events, key=lambda e: e['id']):
        d = e['data']
        if e['type'] == 'seen':
            seen.setdefault(d.get('of'), set()).add(e['by'])
            continue
        day = d.get('date')
        if e['type'] == 'day':
            records.setdefault(day, d)
            continue
        st = days.setdefault(day, {'parts': {}, 'src': {}, 'assigned': {}, 'changes': []})
        if e['type'] == 'pick':
            for dp in d['parts']:
                st['parts'][dp], st['src'][dp] = d['name'], 'pick' if d.get('on') else 'guest'
            if d.get('ahead'):
                st['assigned'] = dict(st['parts'])
            else:
                st['changes'].append({'id': e['id'], 'at': e['at'], 'by': e['byName'], 'byId': e['by'], 'block': d['block'], 'name': d['name'],
                                      'was': d.get('was') or '', 'why': d.get('why') or '', 'note': d.get('note') or '', 'parts': d['parts']})
        else:
            for dp, n in d['parts'].items():
                if st['parts'].get(dp) != n:
                    st['src'][dp] = 'rule'
                st['parts'][dp] = n
            if e['type'] == 'named':
                st['assigned'] = dict(st['parts'])
            else:
                st['changes'].append({'id': e['id'], 'at': e['at'], 'off': d.get('off') or '', 'parts': list(d['parts'])})
    return {'days': days, 'records': records, 'seen': seen}


def shares(folded, day, people_of):
    """share(name) -> (led, could) in the four weeks before `day`: finished
    days as they went, days still to come as named."""
    since = (_date.fromisoformat(day) - timedelta(days=SHARE_DAYS)).isoformat()
    led, could = {}, {}

    def add(d, parts, names):
        for b, _, dps in BLOCKS:
            who = main_of(d, parts, dps)
            if who:
                led[key_of(who)] = led.get(key_of(who), 0) + 1
            for n in names.get(b) or []:
                could[key_of(n)] = could.get(key_of(n), 0) + 1
    for d, r in folded['records'].items():
        if since <= d < day:
            add(d, r.get('led') or {}, r.get('could') or {})
    for d, st in folded['days'].items():
        if since <= d < day and d not in folded['records']:
            add(d, st['parts'], could_lead(d, people_of(d), st['parts']))
    return lambda n: (led.get(key_of(n), 0), could.get(key_of(n), 0))


# ----- Keeping it up to date -----

def over_by(day, now_min):
    return {dp for dp in NAMES if window(day, dp)[1] <= now_min}


def next_events(folded, rosters, set_ups, leaders, directors, pea, today, now_min):
    """The events to add so every day from today on has its leads, and each
    finished day still held is kept: [(type, data, cid)]."""
    out, days = [], {d: {**s, 'parts': dict(s['parts'])} for d, s in folded['days'].items()}
    now = {**folded, 'days': days, 'records': dict(folded['records'])}
    people = {}

    def people_of(d):
        if d not in people:
            people[d] = people_on(rosters.get(d), leaders, directors)
        return people[d]
    held = sorted(d for d in rosters if re.fullmatch(r'\d{4}-\d{2}-\d{2}', d) and rosters[d])
    for d in (d for d in held if d < today and d not in now['records']):
        led = {dp: set_ups.get(slot(d, dp)) or None for dp in NAMES}
        st = days.get(d)
        rec = {'date': d, 'assigned': st['assigned'] if st else None, 'led': led, 'could': could_lead(d, people_of(d), led)}
        now['records'][d] = rec
        out.append(('day', rec, f'day-{d}'))
    for d in (d for d in held if d >= today):
        st, over = days.get(d), over_by(d, now_min) if d == today else set()
        on = {key_of(e.get('name')) for e in rosters[d] if isinstance(e, dict)}
        if st:
            cur = {dp: n for dp, n in st['parts'].items() if n}
        else:
            cur = {dp: set_ups[slot(d, dp)] for dp in NAMES if set_ups.get(slot(d, dp))}      # picked before the hub did it
        keep = {}
        for dp, n in cur.items():
            p = next((p for who, p in people_of(d).items() if key_of(who) == key_of(n)), None)
            src = st['src'].get(dp) if st else 'guest'          # a leader's pick stays unless they come off the schedule
            if dp in over or src == 'guest' or (src == 'pick' and key_of(n) in on) or (p and on_for(p, d, dp)):
                keep[dp] = n
        parts = name_day(d, people_of(d), keep, shares(now, d, people_of), pea, over)
        if st and {dp: n for dp, n in parts.items() if n} == cur:
            continue
        if not st and not any(parts.values()):
            continue
        if st and d == today:
            changed = {dp: parts[dp] for dp in NAMES if parts[dp] != cur.get(dp)}
            left = next((cur[dp] for dp in changed if cur.get(dp)), '')
            out.append(('moved', {'date': d, 'parts': changed, 'off': left}, ''))
        else:
            out.append(('named', {'date': d, 'parts': parts}, '' if st else f'named-{d}'))
        days[d] = {'parts': parts, 'src': {}, 'assigned': parts, 'changes': []}
    return out


def set_up_ops(folded, set_ups, today, now_min):
    """The saved Set Ups changes that put each day's leads on it."""
    ops = []
    for d, st in sorted(folded['days'].items()):
        if d < today:
            continue
        over = over_by(d, now_min) if d == today else set()
        for dp in NAMES:
            want, have, path = st['parts'].get(dp), set_ups.get(slot(d, dp)), ['posAssignments', slot(d, dp)]
            if want and want != have:
                ops.append({'o': 'set', 'p': path, 'v': want})
            elif not want and have and dp not in over:
                ops.append({'o': 'del', 'p': path})
    return ops


# ----- What a director reads -----

def clock(m):
    m %= 1440
    return f'{(m // 60) % 12 or 12}:{m % 60:02d}'


def runs(day, parts, dps):
    """A block's leads in turn: [{name, from, to}]; name '' is nobody."""
    out = []
    for dp in dps:
        s, e = window(day, dp)
        n = parts.get(dp) or ''
        if out and out[-1]['name'] == n:
            out[-1]['to'] = clock(e)
        else:
            out.append({'name': n, 'from': clock(s), 'to': clock(e)})
    return out


def week(folded, monday, people_of, today, now_min, off_by):
    days = []
    for i in range(6):
        d = (_date.fromisoformat(monday) + timedelta(days=i)).isoformat()
        rec, st = folded['records'].get(d), folded['days'].get(d)
        parts = (rec or {}).get('led') or (st or {}).get('parts') or {}
        assigned = (rec or {}).get('assigned') if rec else (st or {}).get('assigned')
        blocks = []
        for b, label, dps in BLOCKS:
            named = bool(rec or st)
            row = {'id': b, 'label': label, 'runs': runs(d, parts, dps) if named else [],
                   'due': d < today or (d == today and window(d, dps[0])[0] <= now_min)}      # it has started, so it counts
            if assigned:
                row['assigned'] = runs(d, assigned, dps)
                row['same'] = main_of(d, assigned, dps) == main_of(d, parts, dps)
            for c in (st or {}).get('changes', []):
                if not set(c['parts']) & set(dps):
                    continue
                if 'off' in c:
                    o = off_by(d, c['off'])
                    row['change'] = {'at': c['at'], 'by': o.get('by') or '', 'why': o.get('why') or 'Off the schedule'}
                else:
                    row['change'] = {'at': c['at'], 'by': c['by'], 'why': WHY.get(c['why'], ''), 'note': c['note']}
            who = next((p for n, p in people_of(d).items() if n == main_of(d, parts, dps)), None)
            row['hours'] = f"{who['start']} - {who['end']}" if who else ''
            blocks.append(row)
        days.append({'date': d, 'past': d < today, 'blocks': blocks})
    counts = {}
    for d in days:
        for b in d['blocks']:
            if 'assigned' not in b or not b['due']:
                continue
            dps = next(x[2] for x in BLOCKS if x[0] == b['id'])
            st, rec = folded['days'].get(d['date']) or {}, folded['records'].get(d['date'])
            a = main_of(d['date'], (rec or st).get('assigned') or {}, dps)
            led = main_of(d['date'], rec['led'] if rec else st.get('parts') or {}, dps)
            for n, k in ((a, 'assigned'), (led, 'led')):
                if n:
                    counts.setdefault(n, {'name': n, 'assigned': 0, 'led': 0})[k] += 1
    return {'days': days, 'people': sorted(counts.values(), key=lambda p: (-p['led'], p['name']))}


def turns(folded, today):
    """Each Team Lead's led and could, the last four weeks of finished days."""
    since = (_date.fromisoformat(today) - timedelta(days=SHARE_DAYS)).isoformat()
    out = {}
    for d, r in folded['records'].items():
        if not since <= d < today:
            continue
        for b, _, dps in BLOCKS:
            who = main_of(d, r.get('led') or {}, dps)
            for n in (r.get('could') or {}).get(b) or []:
                p = out.setdefault(n, {'name': n, 'led': 0, 'could': 0})
                p['could'] += 1
                p['led'] += n == who
    return sorted(out.values(), key=lambda p: (-p['led'], -p['could'], p['name']))


def waiting(folded, me_id, today, now_min=0):
    """A director's Needs you rows: the latest swap on each block that they
    didn't make and haven't seen, and blocks to come with nobody."""
    out, latest = [], {}
    since = (_date.fromisoformat(today) - timedelta(days=NOTICE_DAYS)).isoformat()
    until = (_date.fromisoformat(today) + timedelta(days=AHEAD_DAYS)).isoformat()
    for d, st in folded['days'].items():
        if since <= d <= today:
            for c in st['changes']:
                if c.get('name'):
                    latest[d, c['block']] = {**c, 'date': d}
    for c in sorted(latest.values(), key=lambda c: -c['at']):
        if c['byId'] != me_id and me_id not in folded['seen'].get(c['id'], ()):
            out.append({'kind': 'swap', 'of': c['id'], 'date': c['date'], 'block': c['block'], 'name': c['name'], 'was': c['was'],
                        'by': c['by'], 'at': c['at'], 'why': WHY.get(c['why'], ''), 'note': c['note']})
    for d, st in sorted(folded['days'].items()):
        if not today <= d <= until or d in folded['records']:
            continue
        over = over_by(d, now_min) if d == today else ()
        for b, _, dps in BLOCKS:
            none = [r for r in runs(d, st['parts'], [dp for dp in dps if dp not in over]) if not r['name']]
            of = f'gap-{d}-{b}'
            if none and me_id not in folded['seen'].get(of, ()):
                out.append({'kind': 'gap', 'of': of, 'date': d, 'block': b, 'from': none[0]['from'], 'to': none[-1]['to']})
    return out


def register(app, me, ref, sources, tz):
    """Add /api/leads. `me()` the signed-in person ({id, name, role}) or None;
    `sources`: state() -> {rosters, setUps, leaders, directors}, off(date) ->
    [{name, by, reason}] taken off that day's front schedule, pea(name),
    write(ops) puts the leads on Set Ups, team() -> names who may lead."""
    store = Store(ref)
    app.extensions['leads_store'] = store

    def clock_now():
        n = datetime.now(tz)
        return n.date().isoformat(), n.hour * 60 + n.minute

    def folded():
        with store.lock:
            return fold(list(store.events.values()))

    def add(typ, p, data, cid):
        return store.by_cid(cid) or store.append(typ, p, data, cid)

    def fill():
        """Name what has no lead yet, keep the days that finished, and put the
        leads on Set Ups. Safe to run any time."""
        store.ensure()
        with store.lock:
            s, (today, now_min) = sources['state'](), clock_now()
            for typ, data, cid in next_events(folded(), s['rosters'], s['setUps'], s['leaders'], s['directors'],
                                              sources['pea'], today, now_min):
                add(typ, HUB, data, cid)
            project(today, now_min)

    def project(today, now_min):
        ops = set_up_ops(folded(), sources['state']()['setUps'], today, now_min)
        if ops:
            sources['write'](ops)
    store.fill = fill

    def waiting_on(p):
        if p['role'] != 'director':
            return []
        store.ensure()
        return waiting(folded(), p['id'], *clock_now())
    store.waiting_on = waiting_on

    def who(roles, msg):
        p = me()
        if not p:
            raise Refused('Sign in with your clock-in PIN first.', 401)
        if p['role'] not in roles:
            raise Refused(msg, 403)
        return p

    @app.after_request
    def _leads_never_cached(resp):
        if request.path.startswith('/api/leads'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/leads/week')
    def leads_week():
        who(OWNERS, 'Directors see the week.')
        today, now_min = clock_now()
        try:
            at = _date.fromisoformat(request.args.get('from') or today)
        except ValueError:
            raise Refused('Pick a week.')
        monday = (at - timedelta(days=at.weekday())).isoformat()
        store.ensure()
        s, f = sources['state'](), folded()

        def off_by(d, name):
            return next(({'by': o['by'], 'why': o['reason']} for o in sources['off'](d) if key_of(o['name']) == key_of(name)), {})
        got = week(f, monday, lambda d: people_on(s['rosters'].get(d), s['leaders'], s['directors']), today, now_min, off_by)
        return jsonify({'monday': monday, 'today': today, 'turns': turns(f, today), **got})

    @app.route('/api/leads/swap', methods=['POST'])
    def leads_swap():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = who(SWAPPERS, 'Team Leads and directors change who leads.')
        body = request.get_json(silent=True) or {}
        text = lambda v, cap: re.sub(r'\s+', ' ', v).strip()[:cap] if isinstance(v, str) else ''
        cid, day, name = re.sub(r'[^\w-]', '', str(body.get('cid') or ''))[:40], text(body.get('date'), 10), text(body.get('name'), 80)
        try:
            _date.fromisoformat(day)
        except ValueError:
            raise Refused('Pick a day.')
        dps = next((x[2] for x in BLOCKS if x[0] == body.get('block')), None)
        if not dps:
            raise Refused('Pick a part of the day.')
        today, now_min = clock_now()
        if day < today:
            raise Refused('That day is over.')
        ahead = day > today
        if ahead and p['role'] not in OWNERS:
            raise Refused('Directors change who leads ahead of time. Team Leads swap on the day.', 403)
        why = body.get('why') if body.get('why') in WHY else ''
        if not ahead and not why:
            raise Refused('Say what happened.')
        store.ensure()
        with store.lock:
            if store.by_cid(cid):                       # sent again after losing signal
                project(today, now_min)
                return jsonify({'ok': True, 'again': True})
            s = sources['state']()
            on = [e['name'] for e in s['rosters'].get(day) or [] if isinstance(e, dict) and e.get('name')]
            name = next((n for n in on + list(sources['team']()) if key_of(n) == key_of(name)), None)
            if not name:
                raise Refused('They aren’t on the schedule that day.')
            parts = [dp for dp in dps if ahead or dp not in over_by(day, now_min)]
            if not parts:
                raise Refused('That part of the day is over.')
            st = folded()['days'].get(day) or {'parts': {}}
            was = st['parts'].get(parts[0]) or s['setUps'].get(slot(day, parts[0])) or ''
            if all(key_of(st['parts'].get(dp)) == key_of(name) for dp in parts):
                raise Refused(f'{name} already leads it.')
            if not st['parts']:                         # a day the hub hasn't named yet
                fill()
            store.append('pick', p, {'date': day, 'block': body['block'], 'name': name, 'parts': parts, 'was': was, 'on': name in on,
                                     'ahead': ahead, 'why': why, 'note': text(body.get('note'), 200)}, cid)
            project(today, now_min)
        return jsonify({'ok': True})

    @app.route('/api/leads/seen', methods=['POST'])
    def leads_seen():
        p = who(('director',), 'Directors only.')
        of = re.sub(r'[^\w-]', '', str((request.get_json(silent=True) or {}).get('of') or ''))[:60]
        store.ensure()
        with store.lock:
            f = folded()
            if not of.startswith('gap-') and of not in store.events:
                raise Refused('That isn’t there any more.', 404)
            if p['id'] not in f['seen'].get(of, ()):
                store.append('seen', p, {'of': of}, '')
        return jsonify({'ok': True})

    return store
