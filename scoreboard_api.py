"""The Scoreboard's lead measures (Tim, Dec 4 2026: "Build the Scoreboard and
Our Why pages as mocked up").

The Scoreboard is the store's 4DX scoreboard: the Wildly Important Goal on
top (the page draws it from the uploads it already holds), then six lead
measures the hub keeps by itself, so nobody types a number in:

  pea        PEAs given per day (Levelset, the PEA Scores page's read),
             against the pillar's 15 a day
  zones      Zone Reset items ticked, out of every item of every handoff,
             finished days only (the saved ticks, else lists/tally)
  timers     task timer cycles that came due, done on time
  huddles    pre-huddles written, out of the dayparts that have started,
             Front and Kitchen together
  foodSafety days with a finished food safety walkthrough, out of the days
             the store opened (today counts once it has one)
  waste      finished days under the daily waste limit

Each measure is counted by the store's week (Monday to Saturday) for the
weeks of this quarter, so This week draws the last few as bars and Quarter
draws them all. Quarter also has each zone's share this quarter, weakest
first, split by handoff (`zone_board`; Tim, Dec 7 2026). This file is the rules (no Flask, no Firebase); register()
adds /api/scoreboard, read only, for Team Leads and up and the manager PIN.

The goals are the hub's starting numbers (GOALS) until Tim sets his own;
only the PEA one is the store's (pillar 2: 15 daily PEA submissions).
"""
import time
from datetime import date as _date, datetime, timedelta

from flask import jsonify

import huddle_api
import list_tally
import timers_api

GOALS = {'pea': 15, 'zones': 0.9, 'timers': 0.9, 'huddles': 1.0, 'foodSafety': 1.0, 'waste': 1.0}
MEASURES = ('pea', 'zones', 'timers', 'huddles', 'foodSafety', 'waste')
DAY_ITEMS = len(huddle_api.HANDOFFS) * list_tally.HANDOFF_TOTAL     # every Zone Reset item of a day
SIDES = ('foh', 'boh')


def monday_of(day):
    return day - timedelta(days=day.weekday())


def quarter_weeks(today):
    """The Mondays of the weeks this quarter, the first the week its first day falls in, up to this week."""
    first = _date(today.year, 3 * ((today.month - 1) // 3) + 1, 1)
    m, this, out = monday_of(first), monday_of(today), []
    while m <= this:
        out.append(m)
        m += timedelta(weeks=1)
    return out


def week_days(monday, today, hours):
    """The days of a week the store opened, up to today."""
    closed = hours.get('closedDays', [6])
    return [d for d in (monday + timedelta(days=i) for i in range(7)) if d <= today and d.weekday() not in closed]


# ----- each measure, for one week -------------------------------------------------------

def pea_week(ratings, days):
    """{'n': PEAs dated in the week's days, 'd': days open so far}; None without ratings."""
    if ratings is None:
        return None
    want = {d.isoformat() for d in days}
    if not want:
        return {'n': 0, 'd': 0}
    lo, hi = min(want), max(want)
    n = sum(1 for r in ratings if isinstance(r, dict) and isinstance(r.get('at'), str) and lo <= r['at'][:10] <= hi)
    return {'n': n, 'd': len(want)}


def zones_day(day_iso, ticks, tally):
    """Items ticked on a day, or None when the hub holds nothing for it."""
    t = (ticks or {}).get(day_iso)
    if isinstance(t, dict):
        return sum(list_tally.checked_in(t.get(h)) for h, _ in huddle_api.HANDOFFS)
    rec = (tally or {}).get(day_iso)
    if isinstance(rec, dict):
        return sum(int((rec.get(h) or {}).get('checked') or 0) for h, _ in huddle_api.HANDOFFS if isinstance(rec.get(h), dict))
    return None


def zones_week(days, today, ticks, tally):
    """{'n': items ticked, 'd': items in all} over the week's finished days with a record."""
    n = d = 0
    for day in days:
        if day >= today:
            continue
        got = zones_day(day.isoformat(), ticks, tally)
        if got is None:
            continue
        n += min(got, DAY_ITEMS)
        d += DAY_ITEMS
    return {'n': n, 'd': d}


def zones_of_day(day_iso, ticks, tally):
    """{handoff: [[zone, ticked, items]]} for a finished day, or None when
    the hub can't split it by zone: its ticks are held, else its tally
    record carries zones on every handoff it names (a handoff it doesn't
    name had nobody leading and nothing ticked: every zone at none). A day
    trimmed before records kept zones (Nov 2026) has none to give."""
    t = (ticks or {}).get(day_iso)
    if isinstance(t, dict):
        return {h: list_tally.zones_in(t.get(h)) for h, _ in huddle_api.HANDOFFS}
    rec = (tally or {}).get(day_iso)
    if not isinstance(rec, dict):
        return None
    out = {}
    for h, _ in huddle_api.HANDOFFS:
        got = rec.get(h)
        if isinstance(got, dict):
            if not isinstance(got.get('zones'), list):
                return None
            out[h] = got['zones']
        else:
            out[h] = list_tally.zones_in(None)
    return out


def zone_board(today, hours, ticks, tally):
    """Which zones keep getting missed this quarter (Tim, Dec 7 2026: a card
    on the Scoreboard's Quarter tab): every zone's items ticked out of its
    items on each handoff of each finished day the hub can split by zone,
    the weakest first, with each handoff's own share (the weakest of those
    first) so a zone missed only at Close says so. Same days as the zones
    measure, less the ones that can't be split."""
    by, days, first = {}, 0, None
    for monday in quarter_weeks(today):
        for day in week_days(monday, today, hours):
            if day >= today:
                continue
            got = zones_of_day(day.isoformat(), ticks, tally)
            if got is None:
                continue
            days += 1
            first = first or day.isoformat()
            for h, zones in got.items():
                for z in zones:
                    try:
                        name, n, d = str(z[0]), int(z[1]), int(z[2])
                    except (IndexError, TypeError, ValueError):
                        continue
                    if name not in huddle_api.ZONE_ITEMS or d <= 0:
                        continue
                    row = by.setdefault(name, {'zone': name, 'n': 0, 'd': 0, 'handoffs': {}})
                    row['n'] += min(n, d)
                    row['d'] += d
                    hh = row['handoffs'].setdefault(h, {'handoff': h, 'n': 0, 'd': 0})
                    hh['n'] += min(n, d)
                    hh['d'] += d
    order = [h for h, _ in huddle_api.HANDOFFS]
    zones = []
    for row in by.values():
        hs = [dict(x, value=round(x['n'] / x['d'], 3)) for x in row['handoffs'].values() if x['d']]
        hs.sort(key=lambda x: (x['value'], order.index(x['handoff']) if x['handoff'] in order else 99))
        value = round(row['n'] / row['d'], 3) if row['d'] else None
        zones.append({'zone': row['zone'], 'n': row['n'], 'd': row['d'], 'value': value,
                      'tone': tone(value, GOALS['zones']), 'handoffs': hs})
    zones.sort(key=lambda z: (z['value'] if z['value'] is not None else 2, z['zone'].lower()))
    return {'days': days, 'from': first, 'zones': zones}


def timers_week(events, start, end):
    c = huddle_api.timer_cycles(events, start, end) or {'ontime': 0, 'late': 0, 'missed': 0}
    return {'n': c['ontime'], 'd': c['ontime'] + c['late'] + c['missed'], 'late': c['late'], 'missed': c['missed']}


def huddles_week(huddles, days, hours, tz, now_ms):
    """{'n': pre-huddles written, 'd': dayparts started}, both sides."""
    n = d = 0
    for day in days:
        for name, start, _ in huddle_api.windows(day, hours, tz):
            if start > now_ms:
                continue
            for side in SIDES:
                d += 1
                h = huddles.get(f'{day.isoformat()}|{side}|{name}') or {}
                n += bool(h.get('pre'))
    return {'n': n, 'd': d}


def walkthrough_done(rec):
    if not isinstance(rec, dict):
        return False
    rounds = [rec] + [r for r in (rec.get('more') or {}).values() if isinstance(r, dict)]
    return any(isinstance(r.get('completedAt'), (int, float)) for r in rounds)


def food_safety_week(days, today, walkthroughs):
    """{'n': days with a finished walkthrough, 'd': days open} (today only once it has one)."""
    n = d = 0
    for day in days:
        done = walkthrough_done((walkthroughs or {}).get(day.isoformat()))
        if day >= today and not done:
            continue
        d += 1
        n += done
    return {'n': n, 'd': d}


def waste_by_day(entries, day_of):
    out = {}
    for e in entries or ():
        if not isinstance(e, dict) or not isinstance(e.get('cost'), (int, float)):
            continue
        day = day_of(e)
        if day:
            out[day] = out.get(day, 0.0) + e['cost']
    return out


def waste_week(days, today, totals, limit):
    """{'n': finished days at or under the limit, 'd': finished days}; None without a limit."""
    if not isinstance(limit, (int, float)) or limit <= 0:
        return None
    n = d = 0
    for day in days:
        if day >= today:
            continue
        d += 1
        n += totals.get(day.isoformat(), 0.0) <= limit
    return {'n': n, 'd': d}


def rate(m, key):
    """A week's figure: PEAs a day, or a share from 0 to 1; None when there's nothing to count."""
    if not m or not m.get('d'):
        return None
    return round(m['n'] / m['d'], 1) if key == 'pea' else round(m['n'] / m['d'], 3)


def tone(value, goal):
    """'good' at the goal, 'bad' under three quarters of it, else 'mid'."""
    if value is None:
        return 'none'
    if value >= goal - 1e-9:
        return 'good'
    return 'bad' if value < goal * 0.75 else 'mid'


def board(today, now_ms, tz, hours, sections, timer_events, huddles, ratings, tally, waste_limit, day_of):
    """The quarter's weeks, each with the six measures. `ratings` is None
    when Levelset couldn't be read; `huddles` is huddle_api.fold's."""
    sections = sections if isinstance(sections, dict) else {}
    ops = sections.get('ops') if isinstance(sections.get('ops'), dict) else {}
    ticks = ops.get('zoneChecklistState') if isinstance(ops.get('zoneChecklistState'), dict) else {}
    walks = ops.get('foodSafetyWalkthroughs') if isinstance(ops.get('foodSafetyWalkthroughs'), dict) else {}
    waste = waste_by_day((sections.get('waste') or {}).get('entries'), day_of)
    weeks = []
    for monday in quarter_weeks(today):
        days = week_days(monday, today, hours)
        start = timers_api._at(monday, '00:00', tz)
        end = min(now_ms, timers_api._at(monday + timedelta(days=7), '00:00', tz))
        counts = {
            'pea': pea_week(ratings, days),
            'zones': zones_week(days, today, ticks, tally),
            'timers': timers_week(timer_events, start, end),
            'huddles': huddles_week(huddles, days, hours, tz, now_ms),
            'foodSafety': food_safety_week(days, today, walks),
            'waste': waste_week(days, today, waste, waste_limit),
        }
        weeks.append({'from': monday.isoformat(), 'to': (monday + timedelta(days=5)).isoformat(),
                      'current': monday == monday_of(today),
                      'measures': {k: (dict(v, value=rate(v, k), tone=tone(rate(v, k), GOALS[k])) if v is not None else None)
                                   for k, v in counts.items()}})
    q = (today.month - 1) // 3 + 1
    return {'today': today.isoformat(), 'quarter': f'Q{q} {today.year}', 'goals': GOALS, 'measures': list(MEASURES),
            'weeks': weeks, 'peaRead': ratings is not None, 'wasteLimit': waste_limit,
            'zoneBoard': zone_board(today, hours, ticks, tally)}


def register(app, me, manager, tz, hours, sections, timer_events, huddle_events, ratings, tally, waste_limit, day_of):
    """Add GET /api/scoreboard. Every source is a function, read when asked;
    one that fails counts as nothing this time (the page says which)."""

    def read(fn, what, default=None):
        try:
            got = fn()
            return default if got is None else got
        except Exception as e:
            print(f'[SCOREBOARD] {what} not read: {type(e).__name__}')
            return default

    @app.route('/api/scoreboard')
    def scoreboard_get():
        p = me()
        if not (manager() or (p and p.get('role') in huddle_api.LEADS)):
            return jsonify({'error': 'The Scoreboard’s lead measures are for Team Leads and up.'}), 403
        now = int(time.time() * 1000)
        today = datetime.fromtimestamp(now / 1000, tz).date()
        h = read(hours, 'hours') or timers_api.DEFAULT_CONFIG['hours']
        folded = huddle_api.fold(read(huddle_events, 'huddles', []))['huddles']
        out = board(today, now, tz, h, read(sections, 'saved state', {}), read(timer_events, 'timers', []), folded,
                    read(ratings, 'Levelset'), read(tally, 'tally', {}), read(waste_limit, 'waste limit'), day_of)
        resp = jsonify(out)
        resp.headers['Cache-Control'] = 'no-store'
        return resp
