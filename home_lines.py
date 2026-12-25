"""Home's lines that the phone can't work out by itself (Tim, Dec 6 2026:
"I'd like to be really intentional with the home page"; the list he ticked).

One read, GET /api/home/lines, for whoever is signed in. It answers only what
that person's Home shows, from what the hub already holds (nothing is stored
here, and nothing new is read from the database but the forms count, kept
FORMS_KEEP seconds):

  celebrate  their own birthday or work anniversary today (no age), and the
             shout-outs they were given in the last SHOUT_DAYS days
  planner    for those who plan celebrations (directors, the manager PIN, the
             Admin Team): how many are coming in the next PLAN_DAYS days
  plan       a new hire's own position this week on their training plan
             (asked for with ?plan=1, so only a new hire's Home costs it)
  given      a Trainer's own PEAs given this month, and who they gave one to
             today (Tim: trainers "mainly need to see their personal rate of
             PEA completions"; the leaders' line stays the store's)
  rate       a Trainer's PEA completion over the last RATE_DAYS days: of the
             finished shifts Set Ups paired them with a new hire, how many
             had that new hire's PEA (New Hires' own count; Tim, Dec 7 2026)
  trainees   a Trainer's new hires (Set Ups' pairing) with their day number
  forms      for those who read the Forms inbox: how many are new
  huddles    Team Leads and up: today's dayparts on both sides, whether the
             pre-huddle is written and the huddle closed

Each part is left out, never an error, when its source can't be read.
static/js/home-lines.js draws them. Tests: tests/test_home_lines.py.
"""
import time

import trainee_hours
from datetime import date as _date, datetime, timedelta

from flask import jsonify, request

SHOUT_DAYS = 3
PLAN_DAYS = 7
FORMS_KEEP = 30 * 60
RATE_DAYS = 30
LEADS = ('lead', 'admin', 'director', 'manager')
PLANNERS = ('admin', 'director', 'manager')      # who plans celebrations (app.py _turnover_access)


def name_key(name):
    return ' '.join(str(name or '').lower().split())


def same(a, b):
    """The same person under two spellings (app.py _same_person's rule)."""
    x, y = name_key(a).split(), name_key(b).split()
    if not x or not y:
        return False
    if x == y:
        return True
    if len(x) < 2 or len(y) < 2 or x[0] != y[0]:
        return False
    short, long_ = (x, y) if len(x) <= len(y) else (y, x)
    return short[-1] in long_[1:]


def celebrate_mine(name, occurrences, shouts, now_ms):
    """Today's celebrations that are this person's, and their recent
    shout-outs. `occurrences`: celebrate_api.occurrences for today;
    `shouts`: celebrate_api.fold's. Never an age."""
    mine = [{'kind': r['kind'], **({'years': r['years']} if r['kind'] == 'anniversary' else {})}
            for r in occurrences or () if same(r.get('name'), name)]
    since = now_ms - SHOUT_DAYS * 86400 * 1000
    got = sorted((s for s in (shouts or {}).values() if s.get('at', 0) >= since and same(s.get('to'), name)),
                 key=lambda s: s['at'], reverse=True)
    return {'mine': mine, 'shouts': [{'by': s.get('by') or '', 'value': s.get('value') or '', 'text': s.get('text') or '', 'at': s['at']}
                                     for s in got[:3]]}


def planner_coming(occurrences, marks, mark_key):
    """How many celebrations are coming (today included) and not yet marked,
    with the first three: name, kind and day only."""
    left = [r for r in occurrences or () if not (marks or {}).get(mark_key(r['kind'], r['name'], r['date']))]
    return {'count': len(left), 'next': [{'name': r['name'], 'kind': r['kind'], 'date': r['date']} for r in left[:3]]}


def plan_this_week(name, people, today):
    """A new hire's own week on the plan: {'week', 'position'} or None.
    `people` is trainee_hours.report's."""
    for p in people or ():
        if not same(p.get('name'), name):
            continue
        for w in p.get('plan') or ():
            try:
                start = datetime.strptime(w['from'], '%Y-%m-%d').date()
            except (KeyError, TypeError, ValueError):
                continue
            if start <= today <= start + timedelta(days=6) and w.get('position'):
                return {'week': w.get('week'), 'position': w['position']}
        return None
    return None


def pea_given(name, ratings, today, open_days):
    """A rater's own PEAs this month: {'given', 'days', 'today': [names]}.
    `ratings`: levelset_sync.normalize rows (each with 'leader', 'employee',
    'at'); `open_days(first, today)` the days the store has been open."""
    month, day = today.strftime('%Y-%m'), today.isoformat()
    mine = [r for r in ratings or () if isinstance(r, dict) and same(r.get('leader'), name) and str(r.get('at') or '')[:7] == month]
    rated = []
    for r in mine:
        who = str(r.get('employee') or '').strip()
        if str(r.get('at'))[:10] == day and who and not any(same(who, x) for x in rated):
            rated.append(who)
    return {'given': len(mine), 'days': open_days(today.replace(day=1), today), 'today': rated}


def pea_rate(name, people, today_iso, days=None):
    """A trainer's PEA completion: {'shifts', 'done', 'days'}. `people` is
    trainee_hours.report's (each new hire's 'peaShifts': the finished shifts
    that count, each with its 'trainers' from Set Ups' pairing and its
    'peas'). It is the count the New Hires page shows beside each trainer on
    the PEA days sheet, so the two never disagree: a shift is done when the
    new hire has a PEA dated that day, whoever gave it. Today isn't counted
    (it isn't over)."""
    days = RATE_DAYS if days is None else days
    first = (datetime.strptime(today_iso, '%Y-%m-%d').date() - timedelta(days=days)).isoformat()
    shifts = done = 0
    for p in people or ():
        for x in (p.get('peaShifts') or ()) if isinstance(p, dict) else ():
            if first <= str(x.get('date') or '') < today_iso and any(same(t, name) for t in x.get('trainers') or ()):
                shifts += 1
                done += 1 if x.get('peas') else 0
    return {'shifts': shifts, 'done': done, 'days': days}


def trainees_of(name, pairs, days, today_iso):
    """The new hires a trainer is paired with (Set Ups' trainPairs: the
    standing trainer, or today's pick), with their day number when Profiles
    has one. `days`: [{name, day}]. Names are as the pairs hold them (lower
    case); the phone matches them to its roster."""
    out, off = [], set()
    pairs = trainee_hours.without_standing(pairs)   # the standing trainer is off for now
    for k, v in pairs.items():                       # today's picks win over the standing trainer
        parts = str(k).split('||')
        if len(parts) == 3 and parts[1] == today_iso:
            (out.append(parts[2]) if v and same(v, name) else off.add(parts[2]))
    for k, v in pairs.items():
        parts = str(k).split('||')
        if len(parts) == 2 and parts[0] == 'std' and v and same(v, name) and parts[1] not in off and parts[1] not in out:
            out.append(parts[1])
    day_of = lambda who: next((d['day'] for d in days or () if same(d.get('name'), who)), None)
    return [{'name': who, 'day': day_of(who)} for who in out]


def huddles_today(folded, windows, sides, day_iso):
    """Today's dayparts on each side: [{side, name, start, end, preOpens,
    pre, post}]. `folded`: huddle_api.fold's huddles; `windows`: [(name,
    start ms, end ms, preOpens ms)]."""
    out = []
    for side in sides:
        for name, start, end, opens in windows:
            h = (folded or {}).get(f'{day_iso}|{side}|{name}') or {}
            out.append({'side': side, 'name': name, 'start': start, 'end': end, 'preOpens': opens,
                        'pre': bool(h.get('pre')), 'post': bool(h.get('post'))})
    return out


def register(app, me, sources):
    """Add GET /api/home/lines. `me()` is the signed-in person ({id, name,
    role}) or None. `sources` is a dict of functions, each read only when its
    part is asked for: celebrate(name, planner) -> (mine, planner) | None;
    plan(name); given(name); trainees(name); forms(); huddles(); planner()."""
    forms_kept = {}

    def part(out, key, fn):
        try:
            got = fn()
            if got is not None:
                out[key] = got
        except Exception as e:
            print(f'[HOME LINES] {key} not read: {type(e).__name__}')

    def forms_waiting(seen=False):
        # Viewed as the Admin Team (View as): what the Admin Team can read.
        who = 'admin' if seen else sources['forms_reader']()
        if not who:
            return None
        kept = forms_kept.get(who)
        if kept and time.time() - kept[0] < FORMS_KEEP:
            return kept[1]
        got = {'waiting': sources['forms'](who) if seen else sources['forms'](), 'asOf': int(time.time() * 1000)}
        forms_kept[who] = (time.time(), got)
        return got

    @app.route('/api/home/lines')
    def home_lines_get():
        p = me()
        if not p:
            return jsonify({'error': 'Sign in to see your Home.'}), 401
        named = p.get('id') != 'director'                 # the shared PINs carry no name
        role, name, out = p.get('role'), p.get('name') or '', {}
        # `seen`: Tim viewing as this person (app.py _seen_me): theirs, not his.
        seen = bool(p.get('seen'))
        is_planner = (role in PLANNERS) if seen else bool(sources['planner']())
        if named or is_planner:
            def cel():
                got = sources['celebrate'](name if named else '', is_planner)
                if got is None:
                    return None
                if got[0] is not None:
                    out['celebrate'] = got[0]
                return got[1]
            part(out, 'planner', cel)
        if named and request.args.get('plan') == '1' and role in ('member', 'trainer'):
            part(out, 'plan', lambda: sources['plan'](name))
        if named and role == 'trainer':
            part(out, 'given', lambda: sources['given'](name))
            if sources.get('rate'):
                part(out, 'rate', lambda: sources['rate'](name))
            part(out, 'trainees', lambda: sources['trainees'](name))
        if role == 'admin':
            part(out, 'forms', lambda: forms_waiting(seen))
            # Passed Certification Reviews with changes still to make (forms_api.certs_waiting;
            # read from the inbox's own one-minute copy, so never kept here).
            if sources.get('certs'):
                part(out, 'certs', lambda: sources['certs']('admin' if seen else None))
        # What their trials wait on them for (Needs you; trials_api.waiting).
        if named and sources.get('trials'):
            part(out, 'trials', lambda: sources['trials'](p) or None)
        # The growth goals they coach that are due (Needs you; growth_api.waiting).
        if named and sources.get('growth'):
            part(out, 'growth', lambda: sources['growth'](p) or None)
        # Certification at the month's cutoff (Needs you; cert_watch.waiting).
        if role in LEADS and sources.get('certwatch'):
            part(out, 'certwatch', lambda: sources['certwatch'](p) or None)
        # Someone else is leading, or nobody is on to (Needs you; daypart_leads.waiting).
        if named and role == 'director' and sources.get('leads'):
            part(out, 'leads', lambda: sources['leads'](p) or None)
        # Phones locked out after wrong PINs (Needs you; sign_in_guard.py), never under View as.
        if role in PLANNERS and not seen and sources.get('signin'):
            part(out, 'signin', sources['signin'])
        if role in LEADS:
            part(out, 'huddles', sources['huddles'])
        resp = jsonify(out)
        resp.headers['Cache-Control'] = 'no-store'
        return resp
