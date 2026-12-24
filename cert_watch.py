"""Earning and keeping certification, by the month (Tim, Dec 23 2026: "we
probably want to have an automatic flagging system to follow that rule"; of
two mock-ups he picked A, "Inside Talent and Needs you"; project files,
certification-watch/).

The cutoff is the last Thursday of each month, and what counts is whether
someone's PEAs are green that day:

  not certified  all green at a cutoff: the next month is probation. Still all
                 green at the next cutoff: their evaluation is due.
  certified      under green on a PEA at a cutoff: the next month is probation
                 (the PIP). Still under green at the next cutoff: the
                 conversation is due, and certification comes off.

How the gaps were filled (picture 1 of the mock-ups):
  - Green is Crushing It on every position they are rated on, on the side they
    are rated on most, READY_MIN at least. Any one position under it counts,
    red the same as yellow.
  - Back to green at the second cutoff ends the probation. Slipping before
    certifying starts over at the next all-green cutoff.
  - No new PEA that month: the last score stands. From NUDGE_DAYS before the
    cutoff someone on probation with no new PEA is listed.
  - The hub flags and a leader decides: no level or pay changes by itself.
  - Team Members only, for now. The first cutoff is FIRST; nothing before it
    counts.
  - Only cutoffs after someone's level was last set count, and after a
    conversation, so a new certification or a kept one starts clean.

Every cutoff is worked out again from the dated PEAs, so nothing is stored for
it. What is kept is what a leader did, one Firebase record each under
secure/certWatch/events/<id>, never a saved-state section:

  GET  /api/certwatch          where everyone stands
  POST /api/certwatch/events   {type, cid, data}
        told  {name}                  they know about their probation month
        book  {name, date}            the evaluation's day
        talk  {name, outcome, note}   outcome: off | keep (a director)
        step  {of, key, done}         after it came off: pay, tell, level
        undo  {of}                    a talk saved by mistake, before the level is back

A pass is the Certification Review's own (forms_api): the day they were
cleared is kept there, and the day pay changes on the HR file. Here the talk's
own day is the day certification came off.
"""
import re
import time
from datetime import date as _date, timedelta

from flask import jsonify, request

import talent_api
import trainee_hours
from talent_api import MAX_BODY, NOTE_MAX, READY_MIN, Refused, _day, _plural, _words

FIRST = _date(2026, 12, 31)
NUDGE_DAYS = 7
BOOK_MAX = 60
KEEP_SECONDS = 60
EVENT_TYPES = ('told', 'book', 'talk', 'step', 'undo')
STEPS = ('pay', 'tell', 'level')
PATH = 'secure/certWatch/events'


class Store(talent_api.Store):
    path, types, tag = PATH, EVENT_TYPES, 'CERT WATCH'


# ----- The rule -----

def last_thursday(year, month):
    end = _date(year + month // 12, month % 12 + 1, 1) - timedelta(days=1)
    return end - timedelta(days=(end.weekday() - 3) % 7)


def cutoffs(today):
    """(the cutoffs that have ended, the next one). A cutoff's own day still
    counts, so it ends when that Thursday does."""
    past, y, m = [], FIRST.year, FIRST.month
    while True:
        c = last_thursday(y, m)
        if c >= today:
            return past, c
        past.append(c)
        y, m = y + m // 12, m % 12 + 1


def mark(ratings, day):
    """How their PEAs stood at the end of `day`: {date, state: green | under |
    few | none, under: [{position, score}], rated}. few: green so far, on
    fewer positions than count."""
    side, got = talent_api.scores(ratings, day)
    under = [{'position': g['position'], 'score': g['score']} for g in got if g['tier'] != 'crushing']
    under.sort(key=lambda u: u['score'])
    state = 'none' if not got else 'under' if under else 'green' if len(got) >= READY_MIN else 'few'
    return {'date': day.isoformat(), 'state': state, 'under': under, 'rated': len(got)}


def run_of(marks, state):
    n = 0
    for m in reversed(marks):
        if m['state'] != state:
            break
        n += 1
    return n


def fold(events):
    """What leaders did: {told, book, talk}, each [event data + id, by, at],
    oldest first; a talk carries its steps."""
    out = {'told': [], 'book': [], 'talk': []}
    talks, gone = {}, set()
    for e in sorted(events, key=lambda e: e['id']):
        d, typ = e.get('data') or {}, e.get('type')
        if typ in out:
            rec = dict(d, id=e['id'], by=e.get('byName') or '', at=e.get('at') or 0)
            if typ == 'talk':
                rec['steps'] = {}
                talks[e['id']] = rec
            out[typ].append(rec)
        elif typ == 'step' and d.get('of') in talks and d.get('key') in STEPS:
            steps = talks[d['of']]['steps']
            if d.get('done'):
                steps[d['key']] = {'by': e.get('byName') or '', 'date': d.get('date') or ''}
            else:
                steps.pop(d['key'], None)
        elif typ == 'undo':
            gone.add(d.get('of'))
    out['talk'] = [t for t in out['talk'] if t['id'] not in gone]
    return out


def stand(today, ratings, certified, since, did, waiting=False, trial=False, held=None):
    """Where one Team Member stands, or None when there is nothing to say.

    certified, since: their level now and the day it was set (or None); did:
    their own {told, book, talk}; waiting: a passed review is with the Admin
    Team; trial: in a Team Member trial; held: the day their last evaluation
    was held and not passed.

    state: green (probation, all green) | evaluate | yellow (probation, under)
    | talk (the conversation is due) | off (it came off; the Admin Team's
    steps) | track (all green today) | slip (certified, under green today)."""
    past, nxt = cutoffs(today)
    talks = [d for d in did['talk'] if _day(d.get('date'))]
    last_off = next((x for x in reversed(talks) if x['outcome'] == 'off'), None)
    out = {'next': nxt.isoformat(), 'certified': certified}

    # It came off, and the Admin Team isn't finished. Certified again since: over.
    if last_off and not (certified and since and since > _day(last_off['date'])):
        steps = {k: last_off['steps'].get(k) for k in STEPS}
        if not certified and not steps['level']:
            steps['level'] = {'by': '', 'date': since.isoformat() if since else ''}      # set on Profiles instead
        if not all(steps.values()):
            return dict(out, state='off', marks=[], under=[], need=[],
                        off={'id': last_off['id'], 'date': last_off['date'], 'by': last_off['by'], 'note': last_off['note'], 'steps': steps})

    after = max([d for d in [since] + [_day(x['date']) for x in talks] if d], default=None)
    marks = [mark(ratings, c) for c in past if not after or c > after]
    now = mark(ratings, today)
    want = 'under' if certified else 'green'
    run = run_of(marks, want)
    last = past[-1] if past else None
    out.update(marks=marks[-2:], under=(marks[-1]['under'] if certified and run else now['under']))
    if not run:
        if not certified and (trial or waiting):
            return None
        return dict(out, state='slip' if certified else 'track', need=[]) if now['state'] == want else None

    # A new PEA since the cutoff: on each position under green, or any at all.
    day_of = lambda r: _day(trainee_hours.pea_day(r[0]))
    fresh = {r[1] for r in ratings or () if day_of(r) and day_of(r) > last}
    need = [u['position'] for u in marks[-1]['under'] if u['position'] not in fresh] if certified else ([] if fresh else ['any'])
    if (nxt - today).days > NUDGE_DAYS:
        need = []
    if certified:
        state = 'talk' if run >= 2 else 'yellow'
    elif waiting or (held and held > last):
        return None             # with the Admin Team, or held and not yet: the next cutoff asks again
    elif trial and run >= 2:
        return None             # the trial has its own evaluation
    else:
        state = 'evaluate' if run >= 2 else 'green'
    probation = state in ('green', 'yellow')
    told = next((x for x in reversed(did['told']) if _day(x.get('date')) and _day(x['date']) > last), None)
    out.update(state=state, need=need if probation else [], told={'by': told['by'], 'date': told['date']} if told and probation else None)
    if state == 'evaluate':
        due = _day(marks[-run + 1]['date'])        # the second green cutoff of this run
        book = next((x for x in reversed(did['book']) if _day(x.get('at_day')) and _day(x['at_day']) > due and (not held or _day(x['at_day']) > held)), None)
        out['book'] = {'date': book['date'], 'by': book['by']} if book else None
    return out


def everyone(today, team, did, same):
    """[{name, state, ...}] for the Team Members with something to say.
    team: [{name, ratings, certified, since, waiting, trial, held}]."""
    out = []
    for p in team:
        mine = {k: [x for x in did[k] if same(x['name'], p['name'])] for k in did}
        s = stand(today, p['ratings'], p['certified'], p['since'], mine, p.get('waiting'), p.get('trial'), p.get('held'))
        if s:
            s['name'] = p['name']
            s['now'] = [{'position': g['position'], 'score': g['score'], 'tier': g['tier']} for g in
                        sorted(talent_api.scores(p['ratings'], today)[1], key=lambda g: g['score'])]
            out.append(s)
    return sorted(out, key=lambda s: talent_api.key(s['name']))


# ----- What it says, on Talent and Needs you -----

def _under(us):
    return ' and '.join([', '.join(u['position'] for u in us[:-1]), us[-1]['position']] if len(us) > 1 else [us[-1]['position']]) if us else 'a PEA'


def flag(s, today):
    """The row someone gets while there is something to do: {list: needs |
    week, what, meta, tag, tone, do, short}, or None."""
    nxt, st = _words(_day(s['next'])), s['state']
    row = lambda lst, what, meta, tag, tone, do='cert', short='': {'list': lst, 'what': what, 'meta': meta, 'tag': tag, 'tone': tone, 'do': do, 'short': short}
    if st == 'talk':
        worst = s['marks'][-1]['under'][0]
        return row('needs', 'Certification conversation', f'Certified · {worst["position"]} at {worst["score"]:.2f} · under green at two cutoffs in a row',
                   'Talk due', 'bad', short=f'Under green on {_under(s["marks"][-1]["under"])} at two cutoffs in a row')
    if st == 'evaluate':
        b = _day((s.get('book') or {}).get('date'))
        meta = f'All green at two cutoffs in a row · {_plural(s["marks"][-1]["rated"], "position")}'
        if not b:
            return row('needs', 'Certification evaluation', meta, 'Not booked', 'bad', 'certbook', 'All green at two cutoffs in a row')
        if b <= today:
            return row('needs', 'Certification evaluation', f'Booked for {_words(b)} · the review is still to send', 'Today' if b == today else 'Review to send', 'bad',
                       short=f'Booked for {_words(b)}, then send the review')
        if b <= today + timedelta(days=talent_api.AHEAD_DAYS):
            return row('week', 'Certification evaluation', f'{_words(b)} · {meta[0].lower()}{meta[1:]}', b.strftime('%a'), 'warn')
        return None
    if st == 'off':
        n = sum(1 for v in s['off']['steps'].values() if v)
        return row('needs', 'Certification came off', f'{_words(_day(s["off"]["date"]))} · {n} of {len(STEPS)} steps done', 'Steps to do', 'bad',
                   short='Pay rate, tell them when it changes, then their level')
    if st in ('green', 'yellow'):
        if s['need']:
            on = '' if s['need'] == ['any'] else ' on ' + _under([{'position': p} for p in s['need']])
            return row('week', f'No new PEA{on} since the cutoff', f'Probation month · the cutoff is {nxt}', 'Needs a PEA', 'warn')
        if s['told']:
            return None
        if st == 'yellow':
            worst = s['marks'][-1]['under'][0]
            return row('week', f'Probation month, {_under(s["marks"][-1]["under"])} under green',
                       f'Certified · {worst["score"]:.2f} on {_words(_day(s["marks"][-1]["date"]))} · has until {nxt}', 'Let them know', 'warn')
        return row('week', 'Probation month, all green', f'Stays green through {nxt} and the evaluation is next', 'Let them know', 'warn')
    return None


ORDER = {'talk': -2, 'evaluate': -1, 'off': 0, 'yellow': 3, 'green': 4}


def talent(items, today, paper):
    """What talent_api.build joins to its lists: rows for Needs you and This
    week, the card, and whose evaluation is due. paper: they make the pay and
    level changes, so what came off is theirs too."""
    out = {'needs': [], 'week': [], 'due': [s['name'] for s in items if s['state'] == 'evaluate']}
    for s in items:
        f = flag(s, today) if s['state'] != 'off' or paper else None
        if f:
            out[f['list']].append({'kind': 'cert', 'name': s['name'], 'what': f['what'], 'meta': f['meta'], 'tag': f['tag'], 'tone': f['tone'],
                                   'do': f['do'], 'arg': '', 'order': ORDER[s['state']]})
    n = lambda st: sum(1 for s in items if s['state'] == st)
    out['card'] = {'next': cutoffs(today)[1].isoformat(), 'green': n('green'), 'evaluate': n('evaluate'), 'yellow': n('yellow'), 'talk': n('talk')}
    return out


def waiting(items, today, decides, paper):
    """The Needs you rows: the conversation for those who hold it, an
    evaluation to book or hold for whoever keeps talent, the steps after it
    came off for those who make them."""
    out = []
    for s in items:
        if (s['state'] == 'talk' and decides) or s['state'] == 'evaluate' or (s['state'] == 'off' and paper):
            f = flag(s, today)
            if f and f['list'] == 'needs':
                out.append({'name': s['name'], 'state': s['state'], 'booked': bool(s.get('book')), 'meta': f['short'], 'tag': f['tag']})
    return out


# ----- What a leader may record -----

def clean(typ, d, may, today, items):
    """The event's data as it's kept, or Refused. items: everyone()."""
    d = d if isinstance(d, dict) else {}
    text = lambda v, cap: re.sub(r'\s+', ' ', str(v or '')).strip()[:cap]
    day = _day(today)
    if typ in ('step', 'undo'):
        s = next((s for s in items if s['state'] == 'off' and s['off']['id'] == text(d.get('of'), 40)), None)
        if not s:
            raise Refused('That isn’t open any more.', 409)
        steps = s['off']['steps']
        if typ == 'undo':
            if not may['decide']:
                raise Refused('Only a director takes that back.', 403)
            if steps['level']:
                raise Refused('Their level is already back. Set it on their profile instead.', 409)
            return {'of': s['off']['id']}
        if not may['paper']:
            raise Refused('The Admin Team and directors make these changes.', 403)
        k, done = d.get('key'), bool(d.get('done'))
        if k not in STEPS:
            raise Refused('Unknown step.')
        if k == 'level' and not done:
            raise Refused('Set their level on their profile instead.', 409)
        if k == 'level' and not steps['pay']:
            raise Refused('The pay rate comes first.', 409)
        return {'of': s['off']['id'], 'key': k, 'done': done, 'date': today}
    s = next((s for s in items if talent_api.key(s['name']) == talent_api.key(d.get('name'))), None)
    state = s and s['state']
    if typ == 'told':
        if state not in ('green', 'yellow'):
            raise Refused('They aren’t on a probation month now.', 409)
        return {'name': s['name'], 'date': today}
    if typ == 'book':
        when = _day(d.get('date'))
        if state != 'evaluate':
            raise Refused('Their evaluation isn’t due now.', 409)
        if not when or not 0 <= (when - day).days <= BOOK_MAX:
            raise Refused('Pick a day in the next two months.')
        if when.weekday() == 6:
            raise Refused('The store is closed on Sundays. Pick another day.')
        return {'name': s['name'], 'date': when.isoformat(), 'at_day': today}
    if not may['decide']:
        raise Refused('A director holds this conversation.', 403)
    if state != 'talk':
        raise Refused('No conversation is due with them now.', 409)
    how, note = d.get('outcome'), text(d.get('note'), NOTE_MAX)
    if how not in ('off', 'keep'):
        raise Refused('Does certification come off or stay?')
    if not note:
        raise Refused('Say what you talked about.' if how == 'off' else 'Say why it stays.')
    return {'name': s['name'], 'outcome': how, 'note': note, 'date': today}


def register(app, me, seen, may, sources, today, ref, same):
    """Add /api/certwatch. `may(p)` {keep, decide, paper} for a person;
    `sources`: team() -> everyone()'s team, set_level(name, level), pay(name,
    since) -> the day a removal's pay change starts or ''; `same(a, b)` one
    person."""
    store = Store(ref)
    app.extensions['certwatch_store'] = store
    kept = {'at': 0, 'day': '', 'team': None}

    def team(fresh=False):
        """Levels, reviews and every PEA: kept a minute, since each leader's
        Home asks and nothing here is about who is asking."""
        if fresh or kept['team'] is None or kept['day'] != today() or time.time() - kept['at'] > KEEP_SECONDS:
            kept.update(team=sources['team'](), at=time.time(), day=today())
        return kept['team']

    def items(fresh=False):
        store.ensure()
        with store.lock:
            did = fold(list(store.events.values()))
        return everyone(_day(today()), team(fresh), did, same)

    store.forget = lambda: kept.update(team=None)
    store.for_talent = lambda p: talent(items(), _day(today()), may(p)['paper'])

    # The Calendar's Talent tab (calendar_api.py): the evaluations with a day.
    store.booked = lambda: [(s['name'], s['book']['date']) for s in items() if s.get('book')]

    def waiting_on(p):
        m = may(p)
        return waiting(items(), _day(today()), m['decide'], m['paper']) if m['keep'] else []
    store.waiting_on = waiting_on

    def who(p):
        m = may(p) if p else None
        if not m or not m['keep']:
            raise Refused('Directors, the admin team and Talent Leaders only.', 403)
        return m

    @app.after_request
    def _certwatch_never_cached(resp):
        if request.path.startswith('/api/certwatch'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/certwatch')
    def certwatch_get():
        m = who(seen())
        got = items()
        for s in got:
            if s['state'] == 'off':
                s['off']['payOn'] = sources['pay'](s['name'], s['off']['date'])
        if not m['paper']:                  # the pay and level changes aren't a Talent Leader's
            got = [s for s in got if s['state'] != 'off']
        return jsonify({'today': today(), 'next': cutoffs(_day(today()))[1].isoformat(), 'may': m, 'people': got})

    @app.route('/api/certwatch/events', methods=['POST'])
    def certwatch_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = me()
        m = who(p)
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), re.sub(r'[^\w-]', '', str(body.get('cid') or ''))[:40]
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        store.ensure()
        with store.lock:
            same_one = store.by_cid(cid)
            if same_one:                                # sent again after losing signal: already kept
                return jsonify({'ok': True, 'id': same_one['id'], 'again': True})
            now = items(fresh=True)
            data = clean(typ, body.get('data'), m, today(), now)
            if typ == 'step' and data['key'] == 'level':
                name = next(s['name'] for s in now if s['state'] == 'off' and s['off']['id'] == data['of'])
                try:
                    sources['set_level'](name, 'member')
                except Exception as e:
                    print(f'[CERT WATCH] level not set: {type(e).__name__}')
                    raise talent_api.Unavailable()
            ev = store.append(typ, p, data, cid)
            store.forget()
        return jsonify({'ok': True, 'id': ev['id']})

    return store
