"""Leaderboards (Tim, Dec 11 2026: "a leaderboard section as a stand alone
feature since leaderboards should be accessible to all and we will have a few
different leaderboards"; he approved the mock-up and picked its own
category).

Three tabs, each person seeing the ones for their tier (Tim: "Show them only
the ones that pertain to their tier"): Team (everyone), Trainers (Trainers
and up), Leaders (Team Leads and up). Every board is worked out here from
what the hub already keeps; nobody types anything in:

  Team      zones finished (the list tally's closers: a zone counts for
            everyone who ticked in it once all its items are ticked), shift
            wins (the post-huddle's "who won the shift"), shout-outs
            received (Celebrate), and Specialists: each zone's pro, the
            utility player (most different zones) and streaks.
  Trainers  PEAs given (Levelset's rater), people rated, and each
            trainer's new hire PEA rate (the New Hires page's count).
  Leaders   rates, so a leader with fewer shifts can still lead (Tim:
            "I like the idea of scoring someone on their rate of
            completion"): timers on time (cycles they owned), zone resets
            as Lead Captain, PEAs on their shifts, huddles closed for the
            dayparts they led, priorities hit, waste logged by its
            deadlines in their dayparts, Set Ups ready on time; and counts:
            PEAs given, food safety walkthroughs, shout-outs given.

PEAs on your shifts (Tim: "sometimes is after the daypart they observed the
behavior for is already passed so it's sometimes hard to know who to
attribute the PEA to"): count shifts, not submission times. A shift is a
person on a position on a side on a day (from Set Ups); a PEA on that
position is credited to the last such shift that started before it was
given (up to a week back). A leader's score is the share of the shifts in
the dayparts they led that got their PEA: the Lead Captain on the front;
the kitchen has no Lead Captain, so the Team Leads and directors placed on
the kitchen's Set Ups that daypart share it.

Set Ups ready on time (Tim, Dec 11 2026: AM set ups done by 8 PM the night
before, "10am as the threshold for all PM set ups"): a half-day (AM is the
dayparts before 2 PM, PM the rest) is ready the first moment every spot the
roster calls for is filled. The page notes that moment, and how many spots
each person filled, when it saves Set Ups (POST /api/leaderboards/setups;
leaderboards.js); one record a side and half under leaderboards/setups/<date>,
never a saved-state section. Credit goes to whoever filled the most spots in
it. A half whose schedule wasn't seen before its deadline doesn't count
against anyone; a change after it was ready (a call-in) doesn't undo it.

This file is the rules only (no Firebase, no Flask): app.py reads the
records and serves.
"""
import re
from datetime import date, datetime, timedelta

import celebrate_api
import huddle_api
import pea_mine
import timers_api
import trainee_hours

PERIODS = ('week', 'month', 'quarter')
RATE_MIN = 3            # a rate board needs this many (cycles, shifts, ...) before someone is ranked
TOP = 5                 # the team sees the top five and their own row, never who's last
PEA_BACK_DAYS = 7       # a PEA is credited to a shift up to a week before it
STREAK_DAYS = 60        # a streak looks back this far
TEAM_ROLES = ('member', 'trainer', 'lead')
TRAINER_ROLES = ('trainer',)
LEADER_ROLES = ('lead', 'director')
LEADS_UP = ('lead', 'director', 'manager', 'admin')
SETUPS_PATH = 'leaderboards/setups'     # {date: {'foh-am': {seen, roster, ready, readyBy, placers: {name: n}}}}
HALVES = ('am', 'pm')
PM_FROM = '14:00'       # a daypart starting at 2 PM or later is the PM set up
AM_DUE = '20:00'        # the night before
PM_DUE = '10:00'        # the same day
TABS = ('team', 'trainers', 'leaders')
# Which tabs each tier sees (Tim, Dec 11 2026).
TABS_FOR = {'member': ('team',), 'trainer': ('team', 'trainers'),
            'lead': TABS, 'director': TABS, 'manager': TABS, 'admin': TABS}
# The boards each tab shows (Tim, Dec 12 2026: "simply what items are
# tracked at the moment to just 1 or 2 really important things for each
# tier for the time being"). Every other board is still worked out and kept
# in build(); add its id here to bring it back.
SHOWN = {'team': ('zones', 'shouts'), 'trainers': ('peas', 'rate'), 'leaders': ('zonelc', 'timers')}
_ISO = re.compile(r'^\d{4}-\d{2}-\d{2}$')
# The team's zones: Final Check is the Lead Captain's.
TEAM_ZONES = [z for z in huddle_api.ZONE_ITEMS if z != 'Final Check']


# ----- time -----------------------------------------------------------------------------

def period_range(period, today):
    """(first day, last day) of a period that ends today: this week (Monday
    on), this month, or this quarter."""
    if period == 'month':
        return today.replace(day=1), today
    if period == 'quarter':
        return date(today.year, 3 * ((today.month - 1) // 3) + 1, 1), today
    return today - timedelta(days=today.weekday()), today


def _iso_of_ms(ms, tz):
    try:
        return datetime.fromtimestamp(int(ms) / 1000, tz).date().isoformat()
    except (TypeError, ValueError, OverflowError, OSError):
        return ''


def _local_of_ms(ms, tz):
    """'YYYY-MM-DDTHH:MM' in the store's time, the shape Levelset's times have."""
    try:
        return datetime.fromtimestamp(int(ms) / 1000, tz).strftime('%Y-%m-%dT%H:%M')
    except (TypeError, ValueError, OverflowError, OSError):
        return ''


def _ms_at(iso, hhmm, tz):
    d = date.fromisoformat(iso)
    h, m = (int(x) for x in hhmm.split(':'))
    return int(datetime(d.year, d.month, d.day, h, m, tzinfo=tz).timestamp() * 1000)


def _mins(hhmm):
    h, m = str(hhmm).split(':')
    return int(h) * 60 + int(m)


def dayparts(side):
    return trainee_hours.DAYPARTS['boh' if side == 'boh' else 'foh']


def daypart_start(side, name):
    return next((t for n, t in dayparts(side) if n == name), None)


def half_of(side, daypart):
    """'am' or 'pm' for a Set Ups daypart, None if it isn't one."""
    t = daypart_start(side, daypart)
    if t is None:
        return None
    return 'pm' if _mins(t) >= _mins(PM_FROM) else 'am'


def daypart_at(side, hhmm):
    """The side's daypart a time of day falls in ('' before the first)."""
    found = ''
    for n, t in dayparts(side):
        if _mins(t) <= _mins(hhmm):
            found = n
    return found


def due_of(day_iso, half, tz):
    """When a half-day's Set Ups are due, in ms."""
    if half == 'am':
        return _ms_at((date.fromisoformat(day_iso) - timedelta(days=1)).isoformat(), AM_DUE, tz)
    return _ms_at(day_iso, PM_DUE, tz)


# ----- who is who -----------------------------------------------------------------------

def key(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


class Team:
    """The team today (the PIN list and the Directors, _pass_people), and a
    name from anywhere (Set Ups, a tick, a huddle, Levelset) matched to one
    of them the hub's one way: the same name, else the one spelling rule
    only where it points to one person. Anyone who isn't matched isn't on a
    board (Tim, Dec 7 2026: only the team today)."""

    def __init__(self, people, pea_names=(), aliases=None):
        self.people = [p for p in people or () if isinstance(p, dict) and p.get('name')]
        self.by_key = {key(p['name']): p for p in self.people}
        self._memo = {}
        # Levelset's spelling of each person, through Name Matching's links.
        self.ls = {}
        names = [n for n in pea_names or () if isinstance(n, str) and n]
        for p in self.people:
            got = pea_mine.match_name(p['name'], names, aliases or {}) if names else None
            if got and got != pea_mine.NOT_IN_LEVELSET:
                self.ls.setdefault(got, p)

    def who(self, name):
        k = key(name)
        if not k:
            return None
        if k in self._memo:
            return self._memo[k]
        p = self.by_key.get(k)
        if p is None:
            hit = [x for x in self.people if celebrate_api.same_person(x['name'], name)]
            p = hit[0] if len(hit) == 1 else None
        self._memo[k] = p
        return p

    def from_levelset(self, name):
        return self.ls.get(name) or self.who(name)


# ----- Set Ups, day by day --------------------------------------------------------------

def spots_by_day(posa, history, first, last):
    """{date: [(side, daypart, slot, name)]} from the live Set Ups where they
    hold the day, else the set-up history (the end of each day)."""
    out = {}
    for k, v in (posa or {}).items():
        parts = str(k).split('||')
        if len(parts) != 4 or parts[0] not in ('foh', 'boh') or not _ISO.match(parts[1]) or not first <= parts[1] <= last:
            continue
        for n in huddle_api._names(v):
            out.setdefault(parts[1], []).append((parts[0], parts[2], parts[3], n))
    h = history if isinstance(history, dict) else {}
    slots, names = h.get('slots') or [], h.get('names') or []
    for day, pairs in (h.get('days') or {}).items() if isinstance(h.get('days'), dict) else ():
        if day in out or not isinstance(day, str) or not first <= day <= last:
            continue
        for pair in pairs if isinstance(pairs, list) else ():
            try:
                slot, name = str(slots[pair[0]]), names[pair[1]]
            except (IndexError, TypeError, KeyError):
                continue
            parts = slot.split('||')
            if len(parts) == 3 and parts[0] in ('foh', 'boh') and isinstance(name, str):
                for n in timers_api.split_names(name):
                    out.setdefault(day, []).append((parts[0], parts[1], parts[2], n))
    return out


def leaders_by_daypart(spots, team):
    """{(date, side, daypart): [people]} who led it: the front's Lead Captain;
    on the kitchen, the Team Leads and directors placed that daypart."""
    out = {}
    for day, rows in spots.items():
        for side, dp, slot, name in rows:
            p = team.who(name)
            if not p:
                continue
            if side == 'foh' and slot == timers_api.LEAD_CAPTAIN or side == 'boh' and p.get('role') in LEADER_ROLES:
                lst = out.setdefault((day, side, dp), [])
                if p not in lst:
                    lst.append(p)
    return out


# ----- boards ---------------------------------------------------------------------------

def _board(bid, title, about, unit, counts, roles, team, note=None, rate=False):
    """A board's rows from {person name: (n, d)}: the value is n (a count) or
    n / d (a rate, only once d reaches RATE_MIN), best first."""
    rows = []
    for name, (n, d) in counts.items():
        p = team.by_key.get(key(name))
        if not p or p.get('role') not in roles:
            continue
        if rate:
            if d < RATE_MIN:
                continue
            value = round(100 * n / d) if d else 0
        else:
            if n <= 0:
                continue
            value = n
        rows.append({'name': p['name'], 'value': value, 'n': n, 'd': d, 'note': (note(p['name'], n, d) if note else '')})
    rows.sort(key=lambda r: (-r['value'], -r['d'], r['name'].lower()))
    rank = 0
    for i, r in enumerate(rows):
        if i == 0 or r['value'] != rows[i - 1]['value']:
            rank = i + 1
        r['rank'] = rank
    return {'id': bid, 'title': title, 'about': about, 'unit': 'pct' if rate else 'count', 'rows': rows}


def _add(counts, name, n=0, d=0):
    c = counts.setdefault(name, [0, 0])
    c[0] += n
    c[1] += d


def _tally_days(tally, first, last):
    for day in sorted(tally or {}):
        rec = tally[day]
        if isinstance(day, str) and first <= day <= last and isinstance(rec, dict):
            yield day, rec


def team_boards(src, team, first, last):
    tally = src.get('tally') or {}
    zones, kinds = {}, {}
    for day, rec in _tally_days(tally, first, last):
        for h in rec.values():
            if not isinstance(h, dict):
                continue
            for pair in h.get('closers') or ():
                if isinstance(pair, (list, tuple)) and len(pair) == 2:
                    p = team.who(pair[0])
                    if p:
                        try:
                            _add(zones, p['name'], int(pair[1]))
                        except (TypeError, ValueError):
                            pass
            for z in h.get('zoneClosers') or ():
                if isinstance(z, (list, tuple)) and len(z) == 2 and isinstance(z[1], list):
                    for n in z[1]:
                        p = team.who(n)
                        if p:
                            kinds.setdefault(p['name'], set()).add(str(z[0]))
    zone_note = lambda name, n, d: (f'{len(kinds[name])} different zone{"" if len(kinds[name]) == 1 else "s"}' if kinds.get(name) else '')

    wins = {}
    for h in huddle_api.fold(list(src.get('huddle_events') or ()))['huddles'].values():
        pre, post = h.get('pre') or {}, h.get('post') or {}
        rec = post.get('recognition') if isinstance(post.get('recognition'), dict) else None
        if rec and first <= str(pre.get('date') or '') <= last:
            p = team.who(rec.get('who'))
            if p:
                _add(wins, p['name'], 1)

    got = {}
    for s in celebrate_api.fold(list(src.get('celebrate_events') or ()))['shouts'].values():
        if first <= _iso_of_ms(s.get('at'), src['tz']) <= last:
            p = team.who(s.get('to'))
            if p:
                _add(got, p['name'], 1)

    return [
        _board('zones', 'Zones finished', 'A zone counts once every item in it is ticked, for each person who ticked in it.',
               'count', zones, TEAM_ROLES, team, zone_note),
        _board('wins', 'Shift wins', 'Named who won the shift on the post-huddle.', 'count', wins, TEAM_ROLES, team),
        _board('shouts', 'Shout-outs', 'Shout-outs received on Celebrate.', 'count', got, TEAM_ROLES, team),
    ]


def specialists(src, team, first, last, today):
    """Each zone's pro (most of that zone finished), the utility player (most
    different zones) and streaks (days in a row they worked the front and
    finished a zone)."""
    tally = src.get('tally') or {}
    by_zone, variety = {}, {}
    for day, rec in _tally_days(tally, first, last):
        for h in rec.values():
            for z in (h.get('zoneClosers') or ()) if isinstance(h, dict) else ():
                if isinstance(z, (list, tuple)) and len(z) == 2 and isinstance(z[1], list):
                    for n in z[1]:
                        p = team.who(n)
                        if p and p.get('role') in TEAM_ROLES and z[0] in TEAM_ZONES:
                            cell = by_zone.setdefault(str(z[0]), {})
                            cell[p['name']] = cell.get(p['name'], 0) + 1
                            variety.setdefault(p['name'], set()).add(str(z[0]))
    pros = []
    for zone in TEAM_ZONES:
        cell = by_zone.get(zone) or {}
        if not cell:
            continue
        best = sorted(cell.items(), key=lambda x: (-x[1], x[0].lower()))
        pros.append({'zone': zone, 'name': best[0][0], 'value': best[0][1], 'next': [{'name': n, 'value': v} for n, v in best[1:3]]})
    utility = _board('utility', 'Utility player', 'Different zones finished at least once.', 'count',
                     {n: (len(z), 0) for n, z in variety.items()}, TEAM_ROLES, team,
                     lambda name, n, d: f'{n} of {len(TEAM_ZONES)} zones')
    for r in utility['rows']:
        r['missing'] = [z for z in TEAM_ZONES if z not in variety.get(r['name'], set())]

    # Streaks: the days they were on the front's Set Ups, newest first; each
    # one counts while they finished a zone that day. Today counts only once
    # they have (it isn't over).
    since = (today - timedelta(days=STREAK_DAYS)).isoformat()
    worked, closed = {}, {}
    for day, rows in (src.get('spots') or {}).items():
        if since <= day <= today.isoformat():
            for side, dp, slot, n in rows:
                p = team.who(n)
                if side == 'foh' and p:
                    worked.setdefault(p['name'], set()).add(day)
    for day, rec in _tally_days(tally, since, today.isoformat()):
        for h in rec.values():
            for pair in (h.get('closers') or ()) if isinstance(h, dict) else ():
                if isinstance(pair, (list, tuple)) and len(pair) == 2:
                    p = team.who(pair[0])
                    if p:
                        closed.setdefault(p['name'], set()).add(day)
    streak = {}
    for name, days in worked.items():
        n = 0
        for day in sorted(days, reverse=True):
            if day in closed.get(name, ()):
                n += 1
            elif day == today.isoformat():
                continue
            else:
                break
        if n >= 2:
            streak[name] = (n, 0)
    streaks = _board('streak', 'On a streak', 'Shifts in a row on the front with a zone finished.', 'count', streak, TEAM_ROLES, team,
                     lambda name, n, d: f'{n} shifts in a row')
    return {'pros': pros, 'utility': utility, 'streaks': streaks}


def pea_ratings_in(src, first, last):
    for r in src.get('ratings') or ():
        if isinstance(r, dict) and first <= str(r.get('at') or '')[:10] <= last:
            yield r


def trainer_boards(src, team, first, last):
    given, rated = {}, {}
    for r in pea_ratings_in(src, first, last):
        rater, who = team.from_levelset(r.get('leader')), team.from_levelset(r.get('employee'))
        if rater and (not who or who is not rater):
            _add(given, rater['name'], 1)
            rated.setdefault(rater['name'], set()).add(key(r.get('employee')))
    rate = {}
    rate_of = src.get('trainer_rate')
    if callable(rate_of):
        for p in team.people:
            if p.get('role') in TRAINER_ROLES:
                got = rate_of(p['name'])
                if got and got.get('shifts'):
                    rate[p['name']] = (got['done'], got['shifts'])
    note = lambda name, n, d: (f'New hire shifts with a PEA: {rate[name][0]} of {rate[name][1]}' if name in rate else
                               (lambda k: f'{k} {"person" if k == 1 else "people"} rated')(len(rated.get(name, ()))))
    return [
        _board('peas', 'PEAs completed', 'Every PEA you gave in Levelset, any position, any person. Self-ratings never count.',
               'count', given, TRAINER_ROLES, team, note),
        _board('rate', 'New hire PEA rate', 'Of the new hires’ shifts you trained in the last 30 days, the share with a PEA that day.',
               'pct', rate, TRAINER_ROLES, team, lambda name, n, d: f'{n} of {d} shifts', rate=True),
        _board('rated', 'People rated', 'Different people you gave a PEA.', 'count',
               {n: (len(s), 0) for n, s in rated.items()}, TRAINER_ROLES, team),
    ]


def pea_shift_credit(src, team, leads, first, last):
    """{leader name: (shifts that got their PEA, shifts)} for the shifts in
    the dayparts they led, from first to last (finished days only)."""
    spots = src.get('spots') or {}
    shifts = {}      # (person, position, date) -> {'start', 'leaders', 'covered'}
    for day, rows in spots.items():
        for side, dp, slot, n in rows:
            start = daypart_start(side, dp)
            p = team.who(n)
            if not start or not p or slot == timers_api.LEAD_CAPTAIN:
                continue
            for pos in trainee_hours.positions_of(side, slot):
                if pos not in trainee_hours.ORDER:
                    continue
                s = shifts.setdefault((p['name'], pos, day), {'start': f'{day}T{_mins(start) // 60:02d}:{_mins(start) % 60:02d}',
                                                             'leaders': [], 'covered': False})
                s['start'] = min(s['start'], f'{day}T{_mins(start) // 60:02d}:{_mins(start) % 60:02d}')
                for lp in leads.get((day, side, dp), ()):
                    if lp is not p and lp not in s['leaders']:
                        s['leaders'].append(lp)
    by_person = {}
    for (name, pos, day), s in shifts.items():
        by_person.setdefault((name, pos), []).append(s)
    for xs in by_person.values():
        xs.sort(key=lambda s: s['start'])
    for r in src.get('ratings') or ():
        if not isinstance(r, dict):
            continue
        p = team.from_levelset(r.get('employee'))
        at = str(r.get('at') or '')[:16]
        xs = by_person.get((p['name'], r.get('position'))) if p else None
        if not xs or not at:
            continue
        floor = (datetime.strptime(at[:10], '%Y-%m-%d').date() - timedelta(days=PEA_BACK_DAYS)).isoformat()
        before = [s for s in xs if s['start'] < at and s['start'][:10] >= floor]
        if before:
            before[-1]['covered'] = True
    out = {}
    for (name, pos, day), s in shifts.items():
        if first <= day <= last:
            for lp in s['leaders']:
                _add(out, lp['name'], 1 if s['covered'] else 0, 1)
    return out


def leader_boards(src, team, first, last, now_ms):
    tz = src['tz']
    spots = src.get('spots') or {}
    leads = leaders_by_daypart(spots, team)
    today = _iso_of_ms(now_ms, tz)
    done_last = min(last, (date.fromisoformat(today) - timedelta(days=1)).isoformat()) if today else last

    # Timers: each cycle the person owned (the Lead Captain, or whoever they
    # handed the timer to) that came due in the period; on time is reset
    # before it was due.
    # A cycle counts once: the server writes a miss when the grace runs out,
    # and a reset after it carries the same cycle (status missed).
    cycles = {}
    for e in src.get('timer_events') or ():
        if not isinstance(e, dict) or e.get('type') not in ('reset', 'miss'):
            continue
        d = e.get('data') or {}
        status = 'missed' if e['type'] == 'miss' else d.get('status')
        if status not in ('ontime', 'late', 'missed') or not first <= _iso_of_ms(d.get('due'), tz) <= last:
            continue
        k = (d.get('timerId'), d.get('due'))
        if k not in cycles or cycles[k][0] == 'missed' and e['type'] == 'miss':
            cycles[k] = (status, d.get('owner'))
    timers = {}
    for status, owner in cycles.values():
        for n in timers_api.split_names(owner):
            p = team.who(n)
            if p:
                _add(timers, p['name'], 1 if status == 'ontime' else 0, 1)

    # Zone resets as Lead Captain: items ticked of items in all, each handoff they captained.
    zones = {}
    for day, rec in _tally_days(src.get('tally') or {}, first, last):
        for h in rec.values():
            if isinstance(h, dict) and int(h.get('total') or 0):
                for n in timers_api.split_names(h.get('lead')):
                    p = team.who(n)
                    if p:
                        _add(zones, p['name'], int(h.get('checked') or 0), int(h.get('total') or 0))

    peas = pea_shift_credit(src, team, leads, first, done_last)

    given = {}
    for r in pea_ratings_in(src, first, last):
        rater, who = team.from_levelset(r.get('leader')), team.from_levelset(r.get('employee'))
        if rater and who is not rater:
            _add(given, rater['name'], 1)

    # Huddles: each huddle daypart they led on the front (Lead Captain of a
    # Set Ups daypart inside it), or one they set on either side; closed is
    # a post-huddle written, by anyone.
    folded = huddle_api.fold(list(src.get('huddle_events') or ()))['huddles']
    cells, priorities = {}, {}
    for day in sorted(spots):
        if not first <= day <= done_last:
            continue
        for name, _ in huddle_api.DAYPARTS:
            for sub in huddle_api.set_up_dayparts(name, 'foh'):
                for lp in leads.get((day, 'foh', sub), ()):
                    if lp.get('role') in LEADER_ROLES:
                        cells.setdefault(lp['name'], set()).add(f'{day}|foh|{name}')
    for k, h in folded.items():
        pre = h.get('pre') or {}
        if first <= str(pre.get('date') or '') <= done_last:
            p = team.who(pre.get('by'))
            if p:
                cells.setdefault(p['name'], set()).add(k)
                sc = huddle_api.score(h)
                if sc and sc['goals']:
                    _add(priorities, p['name'], sc['hit'], sc['goals'])
    huddles = {n: (sum(1 for k in ks if (folded.get(k) or {}).get('post')), len(ks)) for n, ks in cells.items()}

    # Waste: each deadline (2 PM, close) in a daypart they led, on its side;
    # on time is logged (or Nothing to log) by the deadline.
    waste = {}
    for day in src.get('waste_days') or ():
        if not first <= day.get('date', '') <= last:
            continue
        for c in day.get('checks') or ():
            if c.get('status') not in ('ok', 'late', 'miss'):
                continue
            hhmm = datetime.fromtimestamp((c['due'] - 60000) / 1000, tz).strftime('%H:%M')
            for lp in leads.get((day['date'], c['side'], daypart_at(c['side'], hhmm)), ()):
                if lp.get('role') in LEADER_ROLES:
                    _add(waste, lp['name'], 1 if c['status'] == 'ok' else 0, 1)

    setups = {}
    for day, recs in (src.get('setups_ready') or {}).items():
        if not isinstance(recs, dict) or not first <= str(day) <= last:
            continue
        for k, rec in recs.items():
            got = setups_outcome(day, k, rec, tz, now_ms)
            if got:
                p = team.who(got['by'])
                if p:
                    _add(setups, p['name'], 1 if got['onTime'] else 0, 1)

    food = {}
    for day, rec in (src.get('food_safety') or {}).items():
        if not isinstance(rec, dict) or not first <= str(day) <= last:
            continue
        for r in [rec] + [x for x in (rec.get('more') or {}).values() if isinstance(x, dict)]:
            if isinstance(r.get('completedAt'), (int, float)):
                p = team.who(r.get('by') or _most_answered(r))
                if p:
                    _add(food, p['name'], 1)

    gave = {}
    for s in celebrate_api.fold(list(src.get('celebrate_events') or ()))['shouts'].values():
        if first <= _iso_of_ms(s.get('at'), tz) <= last:
            p = team.who(s.get('by'))
            if p:
                _add(gave, p['name'], 1)

    of = lambda what: (lambda name, n, d: f'{n} of {d} {what}')
    R = LEADER_ROLES
    return [
        _board('timers', 'Timers on time', 'Timer cycles you owned that were reset on time.', 'pct', timers, R, team, of('on time'), rate=True),
        _board('zonelc', 'Zone resets as Lead Captain', 'Items ticked at the handoffs you captained.', 'pct', zones, R, team, of('items'), rate=True),
        _board('peashifts', 'PEAs on your shifts', 'People on a position in a daypart you led who got a PEA for it before their next shift there.',
               'pct', peas, R, team, of('shifts covered'), rate=True),
        _board('given', 'PEAs given', 'PEAs you gave in Levelset.', 'count', given, R, team),
        _board('huddles', 'Huddles closed', 'Dayparts you led (or huddles you set) with a post-huddle written.', 'pct', huddles, R, team, of('huddles'), rate=True),
        _board('priorities', 'Priorities hit', 'From your post-huddles: the priority hit.', 'pct', priorities, R, team, of('hit'), rate=True),
        _board('waste', 'Waste logged on time', 'The 2 PM and close deadlines in dayparts you led.', 'pct', waste, R, team, of('deadlines'), rate=True),
        _board('setups', 'Set Ups ready on time', 'AM by 8 PM the night before, PM by 10 AM: the half-days you filled most of.', 'pct', setups, R, team, of('on time'), rate=True),
        _board('food', 'Food safety walkthroughs', 'Walkthroughs you finished.', 'count', food, R, team),
        _board('shoutsgiven', 'Shout-outs given', 'Shout-outs you gave on Celebrate.', 'count', gave, R, team),
    ]


def _most_answered(rec):
    """Whose initials are on most of a walkthrough's answers (its first round has no `by`)."""
    count = {}
    for part in ('answers', 'temps'):
        for v in (rec.get(part) or {}).values() if isinstance(rec.get(part), dict) else ():
            who = v.get('i') if isinstance(v, dict) else None
            if who:
                count[who] = count.get(who, 0) + 1
    return max(count, key=lambda k: count[k]) if count else ''


def leader_of_week(boards):
    """The leader with the most top-three places across the leaders' boards
    (two at least): {name, places}, or None."""
    places = {}
    for b in boards:
        for r in b['rows']:
            if r['rank'] <= 3:
                places[r['name']] = places.get(r['name'], 0) + 1
    if not places:
        return None
    name, n = sorted(places.items(), key=lambda x: (-x[1], x[0].lower()))[0]
    return {'name': name, 'places': n} if n >= 2 else None


def build(src, period, today, now_ms):
    """Every board for a period ending today: {'period', 'from', 'to', 'team',
    'specialists', 'trainers', 'leaders', 'leaderOfWeek'}."""
    first, last = (d.isoformat() for d in period_range(period, today))
    team = Team(src.get('people'), [r.get('employee') for r in src.get('ratings') or () if isinstance(r, dict)] +
                [r.get('leader') for r in src.get('ratings') or () if isinstance(r, dict)], src.get('aliases'))
    leaders = leader_boards(src, team, first, last, now_ms)
    return {'period': period, 'from': first, 'to': last,
            'team': team_boards(src, team, first, last),
            'specialists': specialists(src, team, first, last, today),
            'trainers': trainer_boards(src, team, first, last),
            'leaders': leaders, 'leaderOfWeek': leader_of_week(leaders)}


# ----- who sees what --------------------------------------------------------------------

def tier_of(role):
    return role if role in TABS_FOR else 'member'


def _cut(board, me_name):
    """The team's view of a board: the top five and their own row."""
    rows = board['rows']
    mine = next((r for r in rows if key(r['name']) == key(me_name)), None) if me_name else None
    top = rows[:TOP]
    out = dict(board, rows=top, more=max(0, len(rows) - TOP))
    if mine and mine not in top:
        out['me'] = dict(mine)
        ahead = next((r for r in reversed(rows) if r['value'] > mine['value']), None)
        if ahead:
            out['me']['behind'] = {'name': ahead['name'].split(' ')[0], 'by': ahead['value'] - mine['value']}
    return out


def view_for(built, role, me_name):
    """What one person is sent: only their tier's tabs (Tim, Dec 11 2026),
    and on Team and Trainers the top five and their own row unless they
    are a Team Lead or up. A rate board's rows never carry who was last."""
    tier = tier_of(role)
    tabs = TABS_FOR[tier]
    full = tier in LEADS_UP
    cut = (lambda b: b) if full else (lambda b: _cut(b, me_name))
    out = {'period': built['period'], 'from': built['from'], 'to': built['to'], 'tabs': list(tabs), 'full': full}
    for tab in tabs:
        boards = {b['id']: b for b in built[tab]}
        out[tab] = [(b if tab == 'leaders' else cut(b)) for b in (boards.get(i) for i in SHOWN[tab]) if b]
    return out


# ----- Set Ups ready --------------------------------------------------------------------

def setups_key(side, half):
    return f'{side}-{half}'


def clean_ready(d, today):
    """A page's note on a half-day's Set Ups: {date, side, half, open,
    filled, gained, roster}; raises ValueError when it isn't one."""
    day = str(d.get('date') or '')
    if not _ISO.match(day):
        raise ValueError('date')
    delta = (date.fromisoformat(day) - today).days
    if not -1 <= delta <= 14:
        raise ValueError('date')
    side, half = d.get('side'), d.get('half')
    if side not in ('foh', 'boh') or half not in HALVES:
        raise ValueError('side')
    num = lambda k, cap: max(0, min(cap, int(d.get(k) or 0)))
    try:
        return {'date': day, 'side': side, 'half': half, 'open': num('open', 200), 'filled': num('filled', 200),
                'gained': num('gained', 200), 'roster': num('roster', 400)}
    except (TypeError, ValueError):
        raise ValueError('numbers')


def note_ready(rec, note, by, at):
    """A half-day's record with a page's note added: when it was first seen
    with spots, when its schedule was first seen, the first moment it was
    ready and who made it so, and how many spots each person filled before
    it was. Returns the new record (the old one is never changed)."""
    rec = dict(rec or {})
    placers = dict(rec.get('placers') or {})
    if note['filled'] and not rec.get('seen'):
        rec['seen'] = at
    if note['roster'] and not rec.get('roster'):
        rec['roster'] = at
    if not rec.get('ready'):
        if by and note['gained']:
            placers[by] = placers.get(by, 0) + note['gained']
        if note['filled'] and not note['open']:
            rec['ready'], rec['readyBy'] = at, by or ''
    if placers:
        rec['placers'] = placers
    return rec


def setups_outcome(day, k, rec, tz, now_ms):
    """{'by', 'onTime'} for a half-day whose deadline has passed, or None
    when it doesn't count: not due yet, its schedule wasn't seen before the
    deadline and it wasn't ready by then, or nobody to credit."""
    side, _, half = str(k).partition('-')
    if half not in HALVES or not isinstance(rec, dict) or not _ISO.match(str(day)):
        return None
    due = due_of(day, half, tz)
    if now_ms < due:
        return None
    ready = rec.get('ready')
    on_time = bool(ready) and ready <= due
    if not on_time and not (rec.get('roster') and rec['roster'] <= due):
        return None
    placers = rec.get('placers') or {}
    by = sorted(placers.items(), key=lambda x: (-x[1], x[0]))[0][0] if placers else rec.get('readyBy') or ''
    return {'by': by, 'onTime': on_time} if by else None
