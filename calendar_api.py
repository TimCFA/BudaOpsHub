"""Talent and Meetings on the Calendar page (Tim, Dec 23 2026: "we probably
want to build a talent calendar and Meeting Calendar as well. These have been a
long sought after resource"; of three mock-ups he picked A, "One Calendar, a
tab for each"; project files, talent-meeting-calendars/).

/calendar#talent answers "what is happening next, and who is it for?" for
whoever keeps talent. The month fills itself in from the store's own talent
schedule (RHYTHM): Week 1 is the week of the month's first Monday. Each
session names who it is for, worked out from their first shift (Day 1), and
the trials' booked evaluations and the PEA deadline are there without anyone
typing them. Until a keeper has looked the schedule over and said it is right,
nothing from it reaches anyone else.

/calendar#meetings answers "when is my next meeting, and what do I bring?".
Each person is sent only the meetings they are part of: by their role, by
name, or because they lead it. Directors and the Admin Team add them and see
them all. The filter is here, never on the page.

A date is set once and repeats. Changing one asks which: only that date, or
that date and every one after; what already happened keeps its own words.

Events, one Firebase record each under secure/calendars/events/<id>, never a
saved-state section:

  GET  /api/calendars?month=YYYY-MM      the month, and what follows it
  POST /api/calendars/events   {type, cid, data}
        add      {cal, ...FIELDS}
        change   {of, from, ...FIELDS}    from that date on
        one      {of, date, ...FIELDS} or {of, date, off: true}    that date only
        end      {of, from}               that date and every one after come off
        settled  {}                       the talent schedule's days are right
"""
import re
import threading
import time
from datetime import date as _date, timedelta

from flask import jsonify, request

import cert_watch
import talent_api
from talent_api import Refused, _day, _words, key

PATH = 'secure/calendars/events'
EVENT_TYPES = ('add', 'change', 'one', 'end', 'settled')
MAX_BODY = 12_000
KEEP_SECONDS = 60
AFTER_DAYS = 45             # what is sent past the month: a phone lists what is next
TITLE_MAX, LINE_MAX, LINES_MAX, WHERE_MAX, PEOPLE_MAX, TIMES_MAX, DAYS_MAX = 80, 160, 12, 60, 40, 3, 14
MOVE_DAYS = 31              # how far one date of a repeat can move
FAR = '9999-12-31'

TALENT_KINDS = ('newhires', 'checkins', 'trials', 'trainers')
ROLES = ('director', 'lead', 'trainer', 'team')              # who a meeting is for
ROLE_OF = {'director': 'director', 'manager': 'director', 'lead': 'lead', 'trainer': 'trainer'}
WEEKDAYS = ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday')
NTH = ('First', 'Second', 'Third', 'Fourth')

START = _date(2027, 1, 4)   # the rhythm's first Week 1


def _rhythm(id, title, kind, week, weekday, times=(), days=1, who='', months=1, for_=(), notes=()):
    return {'id': id, 'cal': 'talent', 'title': title, 'kind': kind, 'date': (START + timedelta(days=7 * (week - 1) + weekday)).isoformat(),
            'days': days, 'times': [list(t) for t in times], 'repeat': 'month', 'by': 'week', 'months': months,
            'for': list(for_), 'people': [], 'lead': '', 'where': '', 'notes': list(notes), 'who': who}


# The store's talent schedule (project files, talent-schedule/). `who` is how a
# session finds its people: day30 / day90 / day180, first (their first shift is
# that week), begin (their trial starts that week).
RHYTHM = (
    _rhythm('t-class', 'New class starts', 'newhires', 1, 0, who='first', notes=('Day 1 welcome',)),
    _rhythm('t-anniversary', 'Anniversary check-ins done', 'checkins', 1, 4),
    _rhythm('t-trials', 'Trainer Trials begin', 'trials', 1, 0, days=6, who='begin'),
    _rhythm('t-90', '90 Day Engagement', 'checkins', 2, 1, (('09:00', '11:00'), ('17:00', '19:00')), who='day90'),
    _rhythm('t-180a', '180 Day Engagement', 'checkins', 2, 3, (('17:00', '19:00'),), who='day180'),
    _rhythm('t-interviews', 'Group Interviews', 'newhires', 3, 2, (('08:00', '11:00'), ('17:00', '20:00'))),
    _rhythm('t-180b', '180 Day Engagement', 'checkins', 3, 3, (('09:00', '11:00'),), who='day180'),
    _rhythm('t-onboarding', 'Onboarding Meeting', 'newhires', 4, 0, (('09:00', '10:00'), ('17:00', '18:00'))),
    _rhythm('t-trainers', 'Trainer Meeting', 'trainers', 4, 2, (('08:00', '09:00'), ('18:30', '19:30')), for_=('trainer',)),
    _rhythm('t-orientation', 'Trainer Orientation', 'trainers', 4, 2, (('17:00', '18:00'),)),
    _rhythm('t-30', '30 Day Engagement', 'checkins', 4, 3, (('09:00', '10:00'), ('17:00', '18:00')), who='day30'),
    _rhythm('t-celebrate', 'Progress celebrations', 'checkins', 4, 4, notes=('In the restaurant',)),
    _rhythm('t-evals', 'Certified and Trainer Trial evals', 'trials', 4, 0, days=6, notes=('60 minutes, 1:1',)),
    _rhythm('t-quarter', 'Quarterly Trainer evals', 'trials', 4, 0, days=6, months=3),
)


class Store(talent_api.Store):
    path, types, tag = PATH, EVENT_TYPES, 'CALENDARS'


# ----- When -----

def first_monday(y, m):
    d = _date(y, m, 1)
    return d + timedelta(days=-d.weekday() % 7)


def _months(y, m, step):
    while True:
        yield y, m
        m += step
        y, m = y + (m - 1) // 12, (m - 1) % 12 + 1


def talent_week(d):
    """(year, month, week 1 to 5) of the talent month a day is in: its weeks
    start on Mondays, Week 1 on the month's first."""
    mon = d - timedelta(days=d.weekday())
    return mon.year, mon.month, (mon.day - 1) // 7 + 1


def _in_month(entry, d):
    """How a monthly date falls: ('week', n) of the talent month, ('last', 0)
    for the last such weekday, or ('nth', n)."""
    n = (d.day - 1) // 7 + 1
    if entry.get('by') == 'week' and talent_week(d)[2] <= 4:
        return 'week', talent_week(d)[2]
    return ('last', 0) if n > 4 else ('nth', n)


def dates(entry, lo, hi):
    """The dates an entry starts on, lo to hi (dates, both included)."""
    d0 = _day(entry['date'])
    rep = entry.get('repeat') or 'once'
    if not d0 or d0 > hi:
        return []
    if rep == 'once':
        return [d0] if lo <= d0 else []
    if rep in ('week', 'weeks2'):
        step = 7 if rep == 'week' else 14
        d = d0 + timedelta(days=max(0, -(-(lo - d0).days // step)) * step)
        out = []
        while d <= hi:
            out.append(d)
            d += timedelta(days=step)
        return out
    how, n = _in_month(entry, d0)
    y, m = talent_week(d0)[:2] if how == 'week' else (d0.year, d0.month)
    out = []
    for y, m in _months(y, m, max(1, int(entry.get('months') or 1))):
        if _date(y, m, 1) > hi:
            return out
        if how == 'week':
            d = first_monday(y, m) + timedelta(days=7 * (n - 1) + d0.weekday())
        elif how == 'last':
            end = _date(y + m // 12, m % 12 + 1, 1) - timedelta(days=1)
            d = end - timedelta(days=(end.weekday() - d0.weekday()) % 7)
        else:
            d = _date(y, m, 1)
            d += timedelta(days=(d0.weekday() - d.weekday()) % 7 + 7 * (n - 1))
        if max(lo, d0) <= d <= hi:
            out.append(d)


def repeat_words(entry):
    rep, d = entry.get('repeat') or 'once', _day(entry['date'])
    if rep == 'week':
        return f'Every {WEEKDAYS[d.weekday()]}'
    if rep == 'weeks2':
        return f'Every other {WEEKDAYS[d.weekday()]}'
    if rep != 'month':
        return ''
    how, n = _in_month(entry, d)
    often = 'every quarter' if entry.get('months') == 3 else 'every month'
    if how == 'week':
        return f'Week {n}, {often}' if entry.get('days', 1) > 1 else f'{WEEKDAYS[d.weekday()]} of Week {n}, {often}'
    return f'{"Last" if how == "last" else NTH[n - 1]} {WEEKDAYS[d.weekday()]}, {often}'


# ----- What stands -----

def fold(events):
    """({id: {versions: [(from, fields)], one: {date: fields or None}, end}}, settled)"""
    out = {e['id']: {'versions': [('', e)], 'one': {}, 'end': FAR, 'by': ''} for e in RHYTHM}
    settled = False
    for e in sorted(events, key=lambda e: e['id']):
        d, typ = e.get('data') or {}, e.get('type')
        if typ == 'add':
            out[e['id']] = {'versions': [('', d)], 'one': {}, 'end': FAR, 'by': e.get('byName') or ''}
        elif typ == 'settled':
            settled = True
        elif d.get('of') in out:
            it = out[d['of']]
            if typ == 'change':
                it['versions'] = [v for v in it['versions'] if v[0] < d['from']] + [(d['from'], d['fields'])]
                # one date's own words, from there on, go with what they changed
                it['one'] = {k: v for k, v in it['one'].items() if k < d['from']}
            elif typ == 'one':
                it['one'][d['date']] = None if d.get('off') else d['fields']
            elif typ == 'end':
                it['end'] = min(it['end'], d['from'])
    return out, settled


def occurrences(items, lo, hi):
    """Every date that touches lo to hi: the entry's fields, with id, on (the
    date it falls on by its rule), date and end as it stands."""
    out, reach = [], timedelta(days=DAYS_MAX)
    for id, it in items.items():
        spans = it['versions']
        for i, (frm, f) in enumerate(spans):
            till = min(spans[i + 1][0] if i + 1 < len(spans) else FAR, it['end'])
            for d in dates(f, lo - timedelta(days=MOVE_DAYS + DAYS_MAX), hi + timedelta(days=MOVE_DAYS)):      # one date may have moved in from outside
                iso = d.isoformat()
                if not frm <= iso < till:
                    continue
                got = f
                if iso in it['one']:
                    got = it['one'][iso]
                    if got is None:
                        continue
                start = _day(got['date']) if iso in it['one'] else d
                end = start + timedelta(days=max(1, min(int(got.get('days') or 1), DAYS_MAX)) - 1)
                if end >= lo and start <= hi and end - start < reach:
                    out.append(dict(got, id=id, on=iso, date=start.isoformat(), end=end.isoformat(), by=it['by'],
                                    repeat=f.get('repeat') or 'once', words=repeat_words(f), moved=iso in it['one']))
    return sorted(out, key=lambda o: (o['date'], (o['times'] or [['']])[0][0], o['title']))


# ----- Who a talent session is for -----

def sessions_for(occ, team, trials):
    """{(id, on): [{name, sub, done}]}. team: [{name, start (date), held: [dates]}];
    trials: [{name, label, start}]. Everyone goes to the one session of their
    kind nearest the day they reach."""
    out = {(o['id'], o['on']): [] for o in occ}
    for n in talent_api.DAY_RUNGS:
        mine = [o for o in occ if o.get('who') == f'day{n}']
        for p in team if mine else ():
            due = p['start'] + timedelta(days=n - 1)
            o = min(mine, key=lambda o: (abs((_day(o['date']) - due).days), o['date']))
            if abs((_day(o['date']) - due).days) > 21:
                continue
            lo, hi = due - timedelta(days=talent_api.LATE_DAYS), due + timedelta(days=21)
            held = next((h for h in p['held'] if lo <= h <= hi), None)
            out[(o['id'], o['on'])].append({'name': p['name'], 'sub': f'Checked in {_words(held)}' if held else f'Day {n} is {_words(due)}', 'done': bool(held)})
    for o in occ:
        lo, hi = _day(o['date']), _day(o['end'])
        if o.get('who') == 'first':
            out[(o['id'], o['on'])] = [{'name': p['name'], 'sub': f'First shift {_words(p["start"])}', 'done': False} for p in team if lo <= p['start'] <= lo + timedelta(days=5)]
        elif o.get('who') == 'begin':
            out[(o['id'], o['on'])] = [{'name': t['name'], 'sub': f'{t["label"]}, Day 1 {_words(t["start"])}', 'done': False} for t in trials if t['start'] and lo <= t['start'] <= hi]
    for k in out:
        out[k].sort(key=lambda p: (p['sub'], p['name'])) if out[k] else None
    return out


def from_the_hub(trials, lo, hi):
    """What the hub already knows: booked evaluations and the PEA deadline."""
    out = []
    auto = lambda **f: dict({'id': '', 'cal': 'talent', 'times': [], 'words': '', 'where': '', 'notes': [], 'lead': '', 'auto': True}, **f)
    for t in trials:
        d = t.get('evaluation')
        if d and lo <= d <= hi:
            time = t.get('time') or ''
            out.append(auto(id='eval-' + (t['id'] or key(t['name'])), on=d.isoformat(), date=d.isoformat(), end=d.isoformat(), title=f'{_short(t["name"])}’s evaluation', kind='trials',
                            times=[[time, '']] if re.fullmatch(r'\d\d:\d\d', time) else [], notes=[t['note']], trial=t['id'], name=t['name']))
    y, m = lo.year, lo.month
    for y, m in _months(y, m, 1):
        if _date(y, m, 1) > hi:
            break
        d = cert_watch.last_thursday(y, m)
        if max(lo, cert_watch.FIRST) <= d <= hi:
            out.append(auto(id='pea', on=d.isoformat(), date=d.isoformat(), end=d.isoformat(), title='PEA deadline', kind='note', notes=['Last Thursday of the month. What is green today counts toward certification.']))
    return out


def _short(name):
    w = str(name or '').split()
    return ' '.join(w[:2]) if len(w) > 1 else (w or [''])[0]


# ----- Who sees a meeting -----

def is_meeting(o):
    return o['cal'] == 'meetings' or bool(o.get('for'))


def mine(o, p):
    """Is this person part of it?"""
    if any(key(n) == key(p['name']) for n in list(o.get('people') or ()) + [o.get('lead')] if n):
        return True
    roles = o.get('for') or ()
    return 'team' in roles or (p['role'] in ROLE_OF and ROLE_OF[p['role']] in roles)


def who_words(o, people):
    """'All Team Leads · 9 people', and the names of those added one by one."""
    label = {'director': 'Directors', 'lead': 'Team Leads', 'trainer': 'Trainers', 'team': 'The whole team'}
    roles = [r for r in ROLES if r in (o.get('for') or ())]
    if 'team' in roles:
        roles = ['team']
    n = sum(1 for p in people if 'team' in roles or ROLE_OF.get(p['role']) in roles)
    return {'groups': [label[r] for r in roles], 'n': n, 'names': list(o.get('people') or ())}


# ----- What may be saved -----

def clean(d, cal, names, today, kept=None):
    """An entry's fields as they're kept, or Refused."""
    d = d if isinstance(d, dict) else {}
    text = lambda v, cap: re.sub(r'\s+', ' ', str(v or '')).strip()[:cap]
    lst = lambda v: v if isinstance(v, list) else []
    kept = kept or {}
    out = {'cal': cal, 'title': text(d.get('title'), TITLE_MAX)}
    if not out['title']:
        raise Refused('Give it a name.')
    day = _day(d.get('date'))
    if not day or not re.fullmatch(r'\d{4}-\d\d-\d\d', str(d.get('date'))):
        raise Refused('Pick a day.')
    if not today - timedelta(days=366) <= day <= today + timedelta(days=731):
        raise Refused('Pick a day within the next two years.')
    out['date'] = day.isoformat()
    try:
        out['days'] = max(1, min(int(d.get('days') or 1), DAYS_MAX))
    except (TypeError, ValueError):
        out['days'] = 1
    times = []
    for t in lst(d.get('times'))[:TIMES_MAX]:
        a, b = (list(t) + ['', ''])[:2] if isinstance(t, list) else ('', '')
        if not a and not b:
            continue
        if not all(re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', str(x or '')) for x in (a, b)):
            raise Refused('Give a start and an end time.')
        if b <= a:
            raise Refused('The end time is before the start.')
        times.append([a, b])
    out['times'] = sorted(times)
    out['repeat'] = d.get('repeat') if d.get('repeat') in ('once', 'week', 'weeks2', 'month') else 'once'
    if out['repeat'] == 'week' and out['days'] > 7:
        raise Refused('That runs into its next one. Make it shorter, or repeat it less.')
    if out['repeat'] == 'month':
        out['by'] = 'week' if cal == 'talent' else 'nth'
        out['months'] = 3 if kept.get('months') == 3 else 1
    team = {key(n): n for n in names}
    # Someone already on it who has since left stays readable; nobody new is made up.
    was = {key(n): n for n in list(kept.get('people') or ()) + [kept.get('lead')] if n}
    known = lambda n: team.get(key(n)) or was.get(key(n))
    out['people'] = list(dict.fromkeys(x for x in (known(n) for n in lst(d.get('people'))[:PEOPLE_MAX]) if x))
    out['lead'] = known(d.get('lead')) or ''
    out['for'] = [r for r in ROLES if r in lst(d.get('for'))]
    if 'team' in out['for']:
        out['for'] = ['team']
    out['where'] = text(d.get('where'), WHERE_MAX)
    out['notes'] = [x for x in (text(n, LINE_MAX) for n in lst(d.get('notes'))) if x][:LINES_MAX]
    if cal == 'talent':
        if d.get('kind') not in TALENT_KINDS:
            raise Refused('What kind of date is it?')
        out['kind'] = d['kind']
        out['who'] = kept.get('who') or ''
        out['for'] = [r for r in out['for'] if r in (kept.get('for') or ())]
    else:
        if not out['for'] and not out['people']:
            raise Refused('Who is it for?')
        out['kind'] = out['for'][0] if out['for'] else 'people'
    return out


def register(app, me, seen, keeper, people, sources, today, ref):
    """Add /api/calendars. `me()` the signed-in person ({id, name, role}) or
    None; `seen()` the same, or the person viewed under View as; `keeper(p)`
    who keeps talent; `people()` the team [{name, role}]; `sources(p)` -> (team,
    trials) for the talent sessions; `today()` the store's date (ISO)."""
    store = Store(ref)
    app.extensions['calendars_store'] = store
    lock, held = threading.RLock(), {}

    def known(p):
        """sources(p), kept a minute: it reads as much as Talent does."""
        got = held.get(p['id'])
        if not got or time.time() - got[0] > KEEP_SECONDS:
            if len(held) > 50:
                held.clear()
            got = held[p['id']] = (time.time(), sources(p))
        return got[1]

    store.forget = held.clear

    def standing():
        store.ensure()
        with store.lock:
            return fold(list(store.events.values()))

    def rights(p):
        boss = p['role'] in ('director', 'manager', 'admin')
        return {'talent': bool(keeper(p)), 'meetings': boss}

    def may_change(o, can):
        return can['talent'] if o['cal'] == 'talent' else can['meetings']

    @app.after_request
    def _calendars_never_cached(resp):
        if request.path.startswith('/api/calendars'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/calendars')
    def calendars_get():
        p = seen() or me()
        if not p:
            raise Refused('Sign in with your own PIN to see your meetings.', 401)
        now = _day(today())
        m = re.fullmatch(r'(20\d\d)-(0[1-9]|1[0-2])', str(request.args.get('month') or ''))
        first = _date(int(m.group(1)), int(m.group(2)), 1) if m else now.replace(day=1)
        lo, hi = first - timedelta(days=7), first + timedelta(days=31 + AFTER_DAYS)
        items, settled = standing()
        can, occ, team = rights(p), occurrences(items, lo, hi), people()
        look = lambda o, **more: dict({k: o.get(k) for k in ('id', 'on', 'date', 'end', 'title', 'kind', 'times', 'words', 'where', 'lead', 'notes', 'auto', 'trial', 'moved') if o.get(k) or k in ('times', 'notes')}, **more)
        out = {'today': today(), 'month': first.isoformat()[:7], 'may': can, 'tabs': []}
        if can['talent']:
            crew, trials = known(p)
            shown = [o for o in occ if o['cal'] == 'talent']
            # Sessions just outside the window still take their own people.
            wide = [o for o in occurrences(items, lo - timedelta(days=40), hi + timedelta(days=40)) if o['cal'] == 'talent' and str(o.get('who') or '').startswith('day')]
            who = sessions_for(shown + [o for o in wide if (o['id'], o['on']) not in {(x['id'], x['on']) for x in shown}], crew, trials)
            rows = [look(o, who=who.get((o['id'], o['on'])) or [], people=o.get('people') or [], asks=bool(o.get('who')), edit=fields(o)) for o in shown]
            rows += [look(o) for o in from_the_hub(trials, lo, hi) if key(o.get('name')) != key(p['name'])]
            out['talent'] = sorted(rows, key=lambda o: (o['date'], (o['times'] or [['']])[0][0], o['title']))
            out['settled'] = settled
            out['tabs'].append('talent')
        met = [o for o in occ if is_meeting(o) and (can['meetings'] or mine(o, p)) and (o['cal'] == 'meetings' or settled or can['talent'])]
        out['meetings'] = [look(o, kind=o['for'][0] if o.get('for') else 'people', part=mine(o, p), whom=who_words(o, team),
                                **({'edit': fields(o)} if may_change(o, can) else {})) for o in met]
        if out['meetings'] or can['meetings']:
            out['tabs'].append('meetings')
        if can['talent'] or can['meetings']:
            out['names'] = sorted((x['name'] for x in team), key=key)
        return jsonify(out)

    def fields(o):
        return {k: o.get(k) for k in ('cal', 'title', 'kind', 'date', 'days', 'times', 'repeat', 'for', 'people', 'lead', 'where', 'notes')}

    @app.route('/api/calendars/events', methods=['POST'])
    def calendars_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = me()
        if not p:
            raise Refused('Sign in first.', 401)
        can = rights(p)
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), re.sub(r'[^\w-]', '', str(body.get('cid') or ''))[:40]
        d = body.get('data') if isinstance(body.get('data'), dict) else {}
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        if not (can['talent'] or can['meetings']):
            raise Refused('Directors and the Admin Team change the calendar.', 403)
        items, _ = standing()
        names, now = [x['name'] for x in people()], _day(today())
        with lock:
            same = store.by_cid(cid)
            if same:                                    # sent again after losing signal: already kept
                return jsonify({'ok': True, 'id': same['id'], 'again': True})
            if typ == 'settled':
                if not can['talent']:
                    raise Refused('Whoever keeps talent says that.', 403)
                data = {}
            elif typ == 'add':
                cal = d.get('cal')
                if cal not in ('talent', 'meetings') or not can[cal]:
                    raise Refused('You can’t add to that calendar.', 403)
                data = clean(d, cal, names, now)
            else:
                data = step(typ, d, items, can, names, now)
            ev = store.append(typ, p, data, cid)
        return jsonify({'ok': True, 'id': ev['id']})

    def step(typ, d, items, can, names, now):
        """A change to a date that is there: its own fields, or that it's off."""
        of, on = str(d.get('of') or '')[:40], _day(d.get('date' if typ == 'one' else 'from'))
        it = items.get(of)
        o = next((o for o in occurrences({of: it}, on - timedelta(days=62), on + timedelta(days=62)) if o['on'] == on.isoformat()), None) if it and on else None
        if not o:
            raise Refused('That date isn’t on the calendar any more.', 404)
        if not may_change(o, can):
            raise Refused('You can’t change that one.', 403)
        if typ == 'end':
            return {'of': of, 'from': o['on']}
        if typ == 'one' and d.get('off'):
            return {'of': of, 'date': o['on'], 'off': True}
        got = clean(d.get('fields'), o['cal'], names, now, kept=o)
        if typ == 'one':
            if abs((_day(got['date']) - on).days) > MOVE_DAYS:
                raise Refused('Move one date by a month at most, or add a new one.')
            return {'of': of, 'date': o['on'], 'fields': got}
        return {'of': of, 'from': min(o['on'], got['date']), 'fields': got}
