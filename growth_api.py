"""Growth plans that get followed up (Tim, Dec 23 2026: "love that, lets do
it"; of two mock-ups he picked A, "Inside Talent and Needs you"; project
files, growth-plans/).

The Certification Review and a trial's decision both end with what to work on
next, and nothing brought it back up. A growth goal does: what someone is
working on, how we will know, who coaches it and the day to check back. When
that day comes it is on the coach's Needs you until they say how it is going:
Got there closes it, Getting there and Stuck set the next day.

  - Whoever keeps talent (app.py `_talent_access`) sets a goal, changes its
    coach, takes one off and sees them all. The coach follows up on their own.
  - A person has MAX_OPEN goals at once, never sets, coaches or follows up on
    their own, and sees the goal, the coach and the day they talk next: never
    a follow-up's answer or its note.
  - Someone certified, or whose trial or review ended, with no goal set since
    is "No goal yet" on Talent for IDEA_DAYS, with the next steps already
    written there as the start of one. A review's words are for those who read
    reviews (forms_api), so a Talent Leader sees only the trials'.
  - On Talent's Needs you: your own follow-ups, anyone Stuck, and another
    coach's follow-up a week late. Never on Home.

Goals are folded from events, one Firebase record each under
secure/growth/events/<id>, never a saved-state section.

  GET  /api/growth/person?name=   their goals (the coach's or a keeper's view, else their own)
  GET  /api/growth/goal?id=       one goal to follow up on, with what the hub knows
  POST /api/growth/events         {type, cid, data}
        goal    {name, what, know, coach, next}
        follow  {goal, how: there | getting | stuck, note, next}
        seen    {goal}          the coach opened a goal someone gave them
        coach   {goal, coach}
        remove  {goal}
"""
import re
from datetime import date as _date, timedelta

from flask import jsonify, request

import talent_api
from talent_api import Refused, _day, _plural, _words, key

PATH = 'secure/growth/events'
EVENT_TYPES = ('goal', 'follow', 'seen', 'coach', 'remove')
HOWS = ('there', 'getting', 'stuck')
WHAT_MAX, KNOW_MAX, NOTE_MAX = 120, 200, 600
MAX_BODY = 8_000
MAX_OPEN = 2                # goals at once, so each one is worked on
NEXT_MAX = 120              # days ahead a check back can be
SOON_DAYS = 3               # on the coach's Needs you this many days ahead
IDEA_DAYS = 30              # "No goal yet" is asked for this long
COACH_LATE = 7              # another coach's follow-up reaches Talent this late
COACH_ROLES = ('trainer', 'lead', 'director')
POSITIONS = talent_api.FOH + talent_api.BOH


class Store(talent_api.Store):
    path, types, tag = PATH, EVENT_TYPES, 'GROWTH'


def position_of(*texts):
    """The position a goal names, for its PEAs, shifts and guide; '' if none."""
    for text in texts:
        for p in sorted(POSITIONS, key=len, reverse=True):
            if re.search(rf'(?<![\w/]){re.escape(p)}(?![\w/])', str(text or ''), re.I):
                return p
    return ''


def fold(events):
    """{id: goal}, in the order they were set."""
    out = {}
    for e in sorted(events, key=lambda e: e['id']):
        d, t = e.get('data') or {}, e.get('type')
        if t == 'goal':
            out[e['id']] = {'id': e['id'], 'name': d.get('name') or '', 'what': d.get('what') or '', 'know': d.get('know') or '',
                            'coach': d.get('coach') or '', 'by': e.get('byName') or '', 'date': d.get('date') or '', 'next': d.get('next') or '',
                            'status': 'open', 'stuck': False, 'reached': '', 'log': [], 'told': key(d.get('coach')) == key(e.get('byName'))}
            continue
        g = out.get(d.get('goal'))
        if not g or g['status'] == 'removed':
            continue
        if t == 'remove':
            g['status'] = 'removed'
        elif g['status'] != 'open':
            continue
        elif t == 'seen':
            g['told'] = True
        elif t == 'coach':
            g['coach'], g['told'] = d.get('coach') or '', key(d.get('coach')) == key(e.get('byName'))
        elif t == 'follow':
            g['log'].append({'date': d.get('date') or '', 'by': e.get('byName') or '', 'how': d.get('how'), 'note': d.get('note') or ''})
            g['stuck'], g['told'] = d.get('how') == 'stuck', True
            if d.get('how') == 'there':
                g['status'], g['reached'] = 'reached', d.get('date') or ''
            else:
                g['next'] = d.get('next') or g['next']
    return {k: g for k, g in out.items() if g['status'] != 'removed'}


def view(g, today):
    """The coach's and the keepers' view."""
    due = _day(g['next'])
    return dict(g, late=(today - due).days if due and g['status'] == 'open' else None, position=position_of(g['what'], g['know']), log=g['log'][::-1])


def own_view(g):
    """The person's own: never how a follow-up went, or a note."""
    return dict({k: g[k] for k in ('id', 'what', 'know', 'coach', 'next', 'status', 'reached')}, position=position_of(g['what'], g['know']))


def ideas(trials, reviews, goals, same, today):
    """Who finished something with what's next written down and has no goal set
    since: [{name, from, text, date}], newest first. trials: the decided ones
    [{name, kind, outcome, idp, date}]; reviews: the Certification Reviews
    this person may read [{name, passed, level, idp, date}]."""
    got = [dict(r, trial=True) for r in trials] + [dict(r, trial=False) for r in reviews]
    out = []
    for r in sorted(got, key=lambda r: (r['date'], r['trial']), reverse=True):
        day = _day(r['date'])
        if not day or not 0 <= (today - day).days <= IDEA_DAYS or any(same(o['name'], r['name']) for o in out):
            continue
        if any(same(g['name'], r['name']) and (g['status'] == 'open' or g['date'] >= r['date']) for g in goals):
            continue
        yes = r.get('outcome') == 'certify' if r['trial'] else r.get('passed')
        what = (f'{r["kind"]} trial' if r['trial'] else 'Certification Review') + (' passed' if yes else ', not yet')
        out.append({'name': r['name'], 'from': f'{what} · {_words(day)}', 'source': f'From the {"trial" if r["trial"] else "Certification Review"}',
                    'text': r.get('idp') or '', 'date': r['date']})
    return out


def talent(goals, found, names, viewer, today, same):
    """What Talent draws: {needs, week, card}. names: who is on the page;
    viewer: whoever is looking ('' for the manager PIN)."""
    on = {key(n): n for n in names}
    who = lambda n: on.get(key(n)) or next((x for x in names if same(x, n)), None)
    needs, week, mine_of = [], [], lambda g: bool(viewer) and same(g['coach'], viewer)
    row = lambda name, what, meta, tag, tone, do, arg, order: {
        'kind': 'growth', 'name': name, 'what': what, 'meta': meta, 'tag': tag, 'tone': tone, 'do': do, 'arg': arg, 'order': order}
    shown, quarter = [], _date(today.year, (today.month - 1) // 3 * 3 + 1, 1).isoformat()
    reached = 0
    for g in goals:
        name = who(g['name'])
        if not name:
            continue
        if g['status'] == 'reached':
            reached += g['reached'] >= quarter
            continue
        v = dict(view(g, today), name=name)
        shown.append(v)
        mine, late, due = mine_of(g), v['late'], _day(g['next'])
        with_ = f'Growth goal with {"you" if mine else g["coach"]}'
        if g['stuck'] and not (mine and late is not None and late >= 0):
            last = g['log'][-1]
            if not mine:
                needs.append(row(name, f'Stuck: {g["what"]}', f'{with_} · said so {_words(_day(last["date"]))}', 'Needs help', 'bad', 'stuck', g['id'], -1))
                continue
        if late is None:
            continue
        if late >= 0 and (mine or late >= COACH_LATE):
            needs.append(row(name, g['what'], f'{with_} · check back {"was " if late else ""}{_words(due)}', f'{_plural(late, "day")} late' if late else 'Today', 'bad', 'follow', g['id'], -late))
        elif mine and -talent_api.AHEAD_DAYS <= late < 0:
            week.append(row(name, g['what'], f'{with_} · check back {_words(due)}', due.strftime('%a'), 'warn', 'follow', g['id'], -late))
    none = []
    for i in found:
        name = who(i['name'])
        if name:
            none.append(dict(i, name=name))
            week.append(row(name, 'No growth goal yet', i['from'] + (f' · next: {i["text"]}' if i['text'] else ''), 'Next step', 'warn', 'goal', '', 7))
    shown.sort(key=lambda g: (not g['stuck'], g['next'], key(g['name'])))
    return {'needs': needs, 'week': week,
            'card': {'goals': shown, 'none': none, 'reached': reached,
                     'week': sum(1 for g in shown if g['late'] is not None and g['late'] >= -talent_api.AHEAD_DAYS)}}


def waiting(goals, name, today, same):
    """What waits on a coach, for Needs you: [{id, name, what, late, new}]."""
    out = []
    for g in goals:
        if g['status'] != 'open' or not same(g['coach'], name) or same(g['name'], name):
            continue
        late = (today - _day(g['next'])).days if _day(g['next']) else None
        if late is not None and late >= -SOON_DAYS:
            out.append({'id': g['id'], 'name': g['name'], 'what': g['what'], 'late': late, 'next': g['next']})
        elif not g['told']:
            out.append({'id': g['id'], 'name': g['name'], 'what': g['what'], 'late': late, 'next': g['next'], 'new': True})
    return sorted(out, key=lambda g: -(g['late'] if g['late'] is not None else -999))


def facts(g, ratings, days):
    """What the hub knows about the position a goal names since it was set:
    {position, now, was, shifts}, or None. ratings: [(at, position, overall,
    ...)]; days: {date: [positions worked]}."""
    pos = position_of(g['what'], g['know'])
    if not pos:
        return None
    got = sorted((str(r[0]), float(r[2])) for r in ratings or () if r[1] == pos)
    before, since = [s for at, s in got if at[:10] < g['date']], [s for at, s in got if at[:10] >= g['date']]
    out = {'position': pos, 'now': round(got[-1][1], 2) if got else None, 'was': round(before[-1], 2) if before and since else None,
           'shifts': sum(1 for d, ps in days.items() if d >= g['date'] and pos in ps)}
    return out if got or out['shifts'] else None


def clean(typ, d, me, keeper, today, goals, team, coaches, same):
    """The event's data as it's kept, or Refused. team: who can have a goal;
    coaches: who can coach one. Names."""
    d = d if isinstance(d, dict) else {}
    text = lambda v, cap: re.sub(r'\s+', ' ', str(v or '')).strip()[:cap]
    day = _day(today)
    named = me['id'] != 'director'
    pick = lambda v, names: next((n for n in names if key(n) == key(v)), '')

    def check_back():
        nxt = _day(d.get('next')) if re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(d.get('next') or '')) else None
        if not nxt or not 0 < (nxt - day).days <= NEXT_MAX:
            raise Refused('Pick a day to check back, in the next four months.')
        if nxt.weekday() == 6:
            nxt += timedelta(days=1)             # closed on Sundays
        return nxt.isoformat()

    def coach_for(name):
        c = pick(d.get('coach'), coaches)
        if not c:
            raise Refused('Pick who coaches it.')
        if same(c, name):
            raise Refused('Someone else coaches their goal.')
        return c

    if typ == 'goal':
        if not keeper:
            raise Refused('Directors, the admin team and Talent Leaders set growth goals.', 403)
        name = pick(d.get('name'), team)
        if not name:
            raise Refused('Pick someone on the team.')
        if named and same(name, me['name']):
            raise Refused('Someone else sets your growth goal.', 403)
        what, know = text(d.get('what'), WHAT_MAX), text(d.get('know'), KNOW_MAX)
        if not what:
            raise Refused('Say what they are working on.')
        if not know:
            raise Refused('Say how you will both know.')
        if sum(1 for g in goals.values() if g['status'] == 'open' and same(g['name'], name)) >= MAX_OPEN:
            raise Refused(f'They have {MAX_OPEN} goals already. Finish one first.', 409)
        return {'name': name, 'what': what, 'know': know, 'coach': coach_for(name), 'next': check_back(), 'date': today}

    g = goals.get(text(d.get('goal'), 40))
    if not g:
        raise Refused('That goal isn’t here any more.', 404)
    if named and same(g['name'], me['name']):
        raise Refused('Your coach follows up on your goal.', 403)
    mine = named and same(g['coach'], me['name'])
    if not (keeper or (mine and typ in ('follow', 'seen'))):
        raise Refused('Only the coach or whoever keeps talent can do that.', 403)
    if g['status'] != 'open' and typ != 'remove':
        raise Refused('That goal is already finished.', 409)
    if typ == 'follow':
        how, note = d.get('how'), text(d.get('note'), NOTE_MAX)
        if how not in HOWS:
            raise Refused('How is it going?')
        if how == 'stuck' and not note:
            raise Refused('Say what is in the way, so someone can help.')
        out = {'goal': g['id'], 'how': how, 'note': note, 'date': today}
        return out if how == 'there' else dict(out, next=check_back())
    if typ == 'coach':
        return {'goal': g['id'], 'coach': coach_for(g['name'])}
    return {'goal': g['id']}


def register(app, me, seen, keeper, people, same, sources, today, ref):
    """Add /api/growth to the app. `me()` the signed-in person or None;
    `seen()` the same, or the person viewed under View as; `keeper(p)` they
    keep talent; `people()` the team [{name, role}]; `same(a, b)` one person;
    `sources`: finished(p) -> (trials, the reviews p reads) for ideas(), known(name)
    -> (ratings, {date: positions}) for facts()."""
    store = Store(ref)
    app.extensions['growth_store'] = store

    def goals():
        store.ensure()
        with store.lock:
            return fold(list(store.events.values()))

    def who(p):
        if not p:
            raise Refused('Sign in to see this.', 401)
        return p

    def named(p):
        return p['id'] != 'director'

    def roles():
        ps = people()
        return ([x['name'] for x in ps if x.get('role') in talent_api.ROLES], [x['name'] for x in ps if x.get('role') in COACH_ROLES])

    def found(all_goals, p):
        return ideas(*sources['finished'](p), list(all_goals.values()), same, _day(today()))

    def for_talent(names, p):
        got = goals()
        return talent(list(got.values()), found(got, p), names, p['name'] if named(p) else '', _day(today()), same)

    def waiting_on(p):
        return waiting(list(goals().values()), p['name'], _day(today()), same)

    store.for_talent, store.waiting_on = for_talent, waiting_on

    @app.after_request
    def _growth_never_cached(resp):
        if request.path.startswith('/api/growth'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.route('/api/growth/person')
    def growth_person():
        p, name = who(seen()), re.sub(r'\s+', ' ', str(request.args.get('name') or '')).strip()[:80]
        got = goals()
        theirs = [g for g in got.values() if same(g['name'], name or p['name'])]
        if named(p) and same(name or p['name'], p['name']):
            return jsonify({'own': True, 'may': False, 'goals': [own_view(g) for g in theirs]})
        keeps = keeper(p)
        out = {'own': False, 'may': False, 'goals': [view(g, _day(today())) for g in theirs if keeps or (named(p) and same(g['coach'], p['name']))]}
        if keeps:
            team, coaches = roles()
            out['may'] = any(key(n) == key(name) for n in team)
            out['full'] = sum(1 for g in theirs if g['status'] == 'open') >= MAX_OPEN
            out['coaches'] = [n for n in coaches if not same(n, name)]
            out['idea'] = next((i for i in found(got, p) if same(i['name'], name)), None)
        return jsonify(out)

    @app.route('/api/growth/goal')
    def growth_goal():
        p = who(seen())
        g = goals().get(str(request.args.get('id') or ''))
        if g and named(p) and same(g['name'], p['name']):
            g = None
        keeps = keeper(p)
        if not g or not (keeps or (named(p) and same(g['coach'], p['name']))):
            raise Refused('That goal isn’t here any more.', 404)
        out = {'goal': view(g, _day(today())), 'may': keeps, 'facts': None}
        try:
            out['facts'] = facts(g, *sources['known'](g['name']))
        except Exception as e:
            print(f'[GROWTH] facts not read: {type(e).__name__}')
        if keeps:
            out['coaches'] = [n for n in roles()[1] if not same(n, g['name'])]
        return jsonify(out)

    @app.route('/api/growth/events', methods=['POST'])
    def growth_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = who(me())
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), re.sub(r'[^\w-]', '', str(body.get('cid') or ''))[:40]
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        team, coaches = roles()
        keeps = keeper(p)
        store.ensure()
        with store.lock:
            same_one = store.by_cid(cid)
            if same_one:                                # sent again after losing signal: already kept
                return jsonify({'ok': True, 'id': same_one['id'], 'again': True})
            data = clean(typ, body.get('data'), p, keeps, today(), fold(list(store.events.values())), team, coaches, same)
            ev = store.append(typ, p, data, cid)
        return jsonify({'ok': True, 'id': ev['id'], 'next': data.get('next') or ''})

    return store
