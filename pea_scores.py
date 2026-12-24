"""The PEA scores board on the PEAs page (Tim, Dec 19 2026: "more of a
replica of the Levelset embedded resource where its a easily navigable
platform for seeing PEA scores and notes"; he picked the v3 mock-up, Dec 23
2026: "Build it as mocked up"; project files, pea-team/board3.html).

Three tabs, as Levelset's own board: People (a person a row, a position a
column), Position (a position's people, its five steps, the latest 4 as
ticks) and Leaders (a leader a row, the average they give at each position,
their last 10 PEAs given). Front or Kitchen; 90 days or This month changes
only the PEA counts, never a score.

A score is the average of the person's latest 4 PEAs at a position, as
Levelset's "Last 4 avg" and everywhere else in the hub (pea_mine.RECENT).
The ratings are the saved ones (a year kept) and Levelset's live read
(90 days), each PEA once. Only people on the team today (pea_mine.on_team).
No notes here: a tap reads the person's PEAs from /api/pea/history, which
keeps My PEAs' rule on notes. Nothing is stored.
"""
from datetime import date, timedelta

import pea_board
import pea_mine

RECENT = pea_mine.RECENT
WINDOW_DAYS = 90          # Levelset's share link: "Rolling 90 days"
LEADER_LATEST = 10        # Levelset's Leadership View: "Last 10 Ratings Given"
SIDES = ('foh', 'boh')
# The positions each side lists, in Levelset's order; a leadership
# position (Team Lead, Trainer) goes on the side the PEA was given on.
SIDE_POSITIONS = {
    'foh': ('Drinks 1/3', 'Drinks 2', 'iPOS', 'Host', 'OMD', 'Bagging', 'Runner', '3H Week', 'Team Lead', 'Trainer'),
    'boh': ('Breader', 'Primary', 'Secondary', 'Machines', 'Fries', 'Prep', 'Team Lead', 'Trainer'),
}


def _minute(at):
    return str(at or '')[:16]


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def _avg(xs):
    return round(sum(xs) / len(xs), 2) if xs else None


def _side(position, area, home):
    s = pea_board.side_of(position, area)
    if s in SIDES:
        return s
    a = str(area or '').upper()
    return 'boh' if a == 'BOH' else 'foh' if a == 'FOH' else home


def gather(pea, live=()):
    """Every PEA once: [{at, employee, role, leader, position, steps, overall, area}],
    from the saved section and Levelset's live read (a PEA in both is one)."""
    pea = pea if isinstance(pea, dict) else {}
    saved = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    lst = lambda k: saved.get(k) if isinstance(saved.get(k), list) else []
    names, roles, positions, rows = lst('names'), lst('roles'), lst('positions'), lst('rows')
    out, seen = [], set()

    def add(at, who, role, leader, pos, steps, overall, area):
        if not who or not pos or not at or not _num(overall) or len(steps) != 5 or not all(_num(s) for s in steps):
            return
        key = (_minute(at), who, pos, leader)
        if key in seen:
            return
        seen.add(key)
        out.append({'at': str(at), 'employee': who, 'role': role, 'leader': leader, 'position': pos,
                    'steps': [round(float(s), 2) for s in steps], 'overall': round(float(overall), 2), 'area': area})

    pick = lambda xs, i: xs[i] if isinstance(i, int) and 0 <= i < len(xs) and isinstance(xs[i], str) else ''
    for r in rows:
        if isinstance(r, list) and len(r) >= 11:
            add(r[0], pick(names, r[1]), pick(roles, r[2]), pick(names, r[3]), pick(positions, r[4]), list(r[5:10]), r[10], '')
    for r in live or ():
        if isinstance(r, dict):
            add(r.get('at'), str(r.get('employee') or ''), str(r.get('role') or ''), str(r.get('leader') or ''),
                str(r.get('position') or ''), list(r.get('criteria') or ()), r.get('overall'), str(r.get('area') or ''))
    return out


def board(pea, live=(), today=None, team=None, raters=True, hidden_raters=()):
    """{sides: {foh|boh: {positions, people, summary, leaders}}, labels, month, windowDays}.

    `team`: the Levelset names on the team today, or None to hide nobody.
    `raters`: send the Leaders tab (Team Leads and up). `hidden_raters`:
    leaders whose PEAs a reader doesn't see given (the directors', for
    anyone not a director; Raters' rule since Dec 19 2026)."""
    today = today or date.today()
    since = (today - timedelta(days=WINDOW_DAYS - 1)).isoformat()
    month = today.replace(day=1).isoformat()
    pea = pea if isinstance(pea, dict) else {}
    saved = pea.get('peaRatings') if isinstance(pea.get('peaRatings'), dict) else {}
    labels = saved.get('labels') if isinstance(saved.get('labels'), dict) else {}
    every = gather(pea, live)

    # The side a person mostly works, for a leadership PEA with no area.
    lean = {}
    for r in every:
        s = pea_board.side_of(r['position'], r['area'])
        if s in SIDES:
            lean.setdefault(r['employee'], {'foh': 0, 'boh': 0})[s] += 1
    home = lambda who: 'boh' if (lean.get(who) or {}).get('boh', 0) > (lean.get(who) or {}).get('foh', 0) else 'foh'

    hidden = set(hidden_raters or ())
    sides = {}
    for side in SIDES:
        mine = [dict(r, side=_side(r['position'], r['area'], home(r['employee']))) for r in every]
        mine = [r for r in mine if r['side'] == side]
        rated = [r for r in mine if team is None or r['employee'] in team]
        by = {}
        for r in rated:
            by.setdefault(r['employee'], {}).setdefault(r['position'], []).append(r)
        order = [p for p in SIDE_POSITIONS[side] if any(p in ps for ps in by.values())]
        order += sorted({p for ps in by.values() for p in ps} - set(order))

        people = []
        for who, ps in by.items():
            scores = {}
            for pos, rs in ps.items():
                rs.sort(key=lambda r: r['at'], reverse=True)
                top = rs[:RECENT]
                scores[pos] = {'score': _avg([r['overall'] for r in top]), 'ticks': [r['overall'] for r in top],
                               'steps': [_avg([r['steps'][k] for r in top]) for k in range(5)],
                               'last': rs[0]['at'][:10],
                               'n90': sum(1 for r in rs if r['at'][:10] >= since),
                               'nMonth': sum(1 for r in rs if r['at'][:10] >= month)}
            latest = max((r for rs in ps.values() for r in rs), key=lambda r: r['at'])
            people.append({'name': who, 'role': latest['role'], 'last': latest['at'][:10], 'scores': scores})
        people.sort(key=lambda p: p['name'].lower())

        summary = {}
        for pos in order:
            got = [p['scores'][pos] for p in people if pos in p['scores']]
            summary[pos] = {'score': _avg([g['score'] for g in got]),
                            'steps': [_avg([g['steps'][k] for g in got]) for k in range(5)],
                            'n90': sum(g['n90'] for g in got), 'nMonth': sum(g['nMonth'] for g in got)}

        leaders = []
        if raters:
            gave = {}
            for r in rated:
                lead = r['leader']
                if lead and lead not in hidden and (team is None or lead in team) and r['at'][:10] >= since:
                    gave.setdefault(lead, []).append(r)
            for lead, rs in gave.items():
                rs.sort(key=lambda r: r['at'], reverse=True)
                at = {}
                for r in rs:
                    at.setdefault(r['position'], []).append(r)
                leaders.append({'name': lead, 'last': rs[0]['at'][:10],
                                'n90': len(rs), 'nMonth': sum(1 for r in rs if r['at'][:10] >= month),
                                'positions': {pos: {'avg': _avg([r['overall'] for r in x]), 'n90': len(x),
                                                    'nMonth': sum(1 for r in x if r['at'][:10] >= month)}
                                              for pos, x in at.items()},
                                'latest': [{'at': r['at'], 'employee': r['employee'], 'position': r['position'],
                                            'steps': r['steps'], 'overall': r['overall']} for r in rs[:LEADER_LATEST]]})
            leaders.sort(key=lambda l: l['name'].lower())
        sides[side] = {'positions': order, 'people': people, 'summary': summary, 'leaders': leaders}

    shown = {p for s in sides.values() for p in s['positions']}
    return {'sides': sides, 'month': month, 'windowDays': WINDOW_DAYS, 'recent': RECENT, 'raters': bool(raters),
            'labels': {p: [str(x) for x in v] for p, v in labels.items() if p in shown and isinstance(v, list) and len(v) == 5}}
