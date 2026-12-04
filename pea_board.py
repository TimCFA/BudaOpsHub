"""The PEA Scores page (Tim, Dec 1 2026: "a live pea scoreboard more easily
accessible than hiding in the TX scoreboard ... i want my leaders accessing
this information more").

The board is worked out on the server from Levelset itself (the share link's
ratings, levelset_sync.fetch_area), not from the saved 'pea' section, so it is
as fresh as Levelset and never depends on a manager having synced. Nothing is
stored: app.py keeps the last answer in memory for a minute or two.

Who sees what (app.py /api/pea/board): Team Leads and up, every score,
leaders' included (Tim, Dec 1 2026, asked: "Everything Levelset shows").
Never a rater's name, never a note, for anyone. `full=False` still gives the
Set Ups cut (no leader's scores) should that call change.

A score is a position's average over the person's latest five overall
ratings, and its tier, the same as everywhere else in the hub
(pea_mine.scores_for, pea-ratings.js).
"""
from datetime import date, timedelta

import pea_mine

# pea-ratings.js PEA_POSITION_GROUPS (tests/test_pea_board.py checks).
POSITION_GROUPS = (
    ('foh', ('iPOS', 'Bagging', 'Drinks 1/3', 'Drinks 2', 'OMD', 'Host', 'Runner')),
    ('boh', ('Breader', 'Primary', 'Secondary', 'Machines', 'Fries', 'Prep')),
    ('lead', ('Team Lead', 'Trainer')),
    ('new', ('3H Week',)),
)
# The page's three sides: front of house, the kitchen, and the rest
# (leadership and 3H Week ratings).
SIDES = ('foh', 'boh', 'more')
_SIDE_OF_GROUP = {'foh': 'foh', 'boh': 'boh', 'lead': 'more', 'new': 'more'}
_ORDER = [p for _, ps in POSITION_GROUPS for p in ps]
_GROUP_OF = {p: g for g, ps in POSITION_GROUPS for p in ps}
WEEK_DAYS = 7
# Home's number (Tim, Dec 3 2026: "PEAs completed per day will be our
# metric"): PEAs given this month so far, over the days the store has been
# open this month, today included. Closed Sundays (timers_api DEFAULT_CONFIG
# 'closedDays'); a PEA dated on a closed day still counts.
CLOSED_DAYS = (6,)
TREND_WEEKS = 13      # the 90 days Levelset's share link gives, by week


def _monday(iso):
    d = date.fromisoformat(iso[:10])
    return d - timedelta(days=d.weekday())


def side_of(position, area=''):
    group = _GROUP_OF.get(position)
    if group:
        return _SIDE_OF_GROUP[group]
    return 'boh' if str(area).upper() == 'BOH' else 'foh'


def _pos_key(position):
    return (_ORDER.index(position), '') if position in _ORDER else (len(_ORDER), position.lower())


def open_days(first, today, closed=CLOSED_DAYS):
    """Days the store opens from first to today, both included."""
    return sum(1 for i in range((today - first).days + 1)
               if (first + timedelta(days=i)).weekday() not in closed)


def board(ratings, full, today=None):
    """ratings: levelset_sync.normalize rows, each with its 'area'.
    full: everyone (directors); else Team Members and Trainers only."""
    today = today or date.today()
    week_from = (today - timedelta(days=WEEK_DAYS - 1)).isoformat()
    rows = [r for r in ratings or [] if isinstance(r, dict) and r.get('employee') and r.get('position')
            and isinstance(r.get('overall'), (int, float)) and r.get('at')]

    latest_role = {}
    for r in rows:
        who = r['employee']
        if who not in latest_role or r['at'] >= latest_role[who][0]:
            latest_role[who] = (r['at'], str(r.get('role') or ''))
    hidden = set() if full else {w for w, (_, role) in latest_role.items() if pea_mine.LEADER_ROLE.search(role)}

    cells = {}            # (side, person, position) -> [(at, overall)]
    # Analyze (Tim, Dec 3 2026: "selecting certain positions, analyzing PEA
    # data"): every rating a position got, by the store's week (Monday on).
    this_monday = today - timedelta(days=today.weekday())
    first_monday = this_monday - timedelta(weeks=TREND_WEEKS - 1)
    by_week = {}          # (side, position) -> {monday: [overall]}
    week = dict.fromkeys(SIDES, 0)
    month_from = today.replace(day=1).isoformat()
    month = dict.fromkeys(SIDES, 0)
    total = dict.fromkeys(SIDES, 0)
    for r in rows:
        if r['employee'] in hidden:
            continue
        side = side_of(r['position'], r.get('area'))
        cells.setdefault((side, r['employee'], r['position']), []).append((r['at'], float(r['overall'])))
        total[side] += 1
        try:
            monday = _monday(r['at'])
        except ValueError:
            monday = None
        if monday and first_monday <= monday <= this_monday:
            by_week.setdefault((side, r['position']), {}).setdefault(monday, []).append(float(r['overall']))
        if r['at'][:10] >= week_from:
            week[side] += 1
        if month_from <= r['at'][:10] <= today.isoformat():
            month[side] += 1

    out = {}
    for side in SIDES:
        people, positions = {}, {}
        for (s, who, pos), list_ in cells.items():
            if s != side:
                continue
            list_.sort(key=lambda x: x[0], reverse=True)
            recent = list_[:pea_mine.RECENT]
            avg = sum(o for _, o in recent) / len(recent)
            tier = pea_mine.tier_for(avg)[0]
            cell = {'position': pos, 'avg': round(avg, 2), 'tier': tier, 'n': len(recent),
                    'total': len(list_), 'last': list_[0][0][:10]}
            people.setdefault(who, []).append(cell)
            positions.setdefault(pos, []).append({'name': who, 'avg': cell['avg'], 'tier': tier, 'last': cell['last']})
        counts = {'crushing': 0, 'rise': 0, 'notyet': 0}
        person_rows = []
        for who, mine in people.items():
            mine.sort(key=lambda c: _pos_key(c['position']))
            for c in mine:
                counts[c['tier']] += 1
            person_rows.append({'name': who, 'avg': round(sum(c['avg'] for c in mine) / len(mine), 2),
                                'last': max(c['last'] for c in mine), 'positions': mine})
        person_rows.sort(key=lambda p: p['name'].lower())
        position_rows = []
        for pos in sorted(positions, key=_pos_key):
            here = sorted(positions[pos], key=lambda p: (-p['avg'], p['name'].lower()))
            tally = {'crushing': 0, 'rise': 0, 'notyet': 0}
            for p in here:
                tally[p['tier']] += 1
            avg = sum(p['avg'] for p in here) / len(here)
            weeks = by_week.get((side, pos), {})
            trend = []
            for i in range(TREND_WEEKS):
                monday = first_monday + timedelta(weeks=i)
                got = weeks.get(monday, [])
                trend.append({'from': monday.isoformat(), 'n': len(got),
                              'avg': round(sum(got) / len(got), 2) if got else None})
            position_rows.append({'position': pos, 'avg': round(avg, 2), 'tier': pea_mine.tier_for(avg)[0],
                                  'counts': tally, 'people': here, 'trend': trend})
        out[side] = {'people': person_rows, 'positions': position_rows, 'counts': counts,
                     'ratings': total[side], 'week': week[side], 'month': month[side]}
    days = open_days(today.replace(day=1), today)
    given = sum(month.values())
    return {'sides': out, 'full': bool(full),
            'month': {'from': month_from, 'given': given, 'days': days,
                      'perDay': round(given / days, 1) if days else None}}
