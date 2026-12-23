"""Hours at each position in a new hire's first 60 days (Tim, Dec 2 2026:
"a way to track the number of hours each trainee works in each position
during their first 60 days. It will help me track their development and how
much experience they have in each position").

Nobody types anything in. The hours come from what the hub already keeps:

- Set Ups says where someone stood: each daypart's spots (posAssignments,
  "side||date||daypart||slot" -> "Name" or "Ana/Ben" for a handoff).
- The schedule says when they were there: the day's roster from HotSchedules
  (fohRoster / bohRoster, each shift's start and end, or its blocks).

A spot's time is the part of the person's shift that falls inside that
daypart; two spots in one daypart share it, and a slot that covers two
positions ("Primary/Machines") splits it again. The first daypart starts
whenever the shift does and the last one runs to its end, so opening and
closing time counts at those spots. Shift time inside a daypart with no spot
on Set Ups is "Not on Set Ups".

Set Ups and the rosters only hold two weeks. So once a day (app.py, off the
lists upkeep) each finished day still held is written down for good under
training/hours/<date>, one row per person and position. Days older than any
record (before this was built) come from the set-up history, which kept the
spots but not the shifts: those count the daypart's full length and are
marked estimated.

What the numbers are: scheduled time on the spot Set Ups shows at the end of
the day, breaks included. Not clocked time; a swap nobody put on Set Ups
isn't seen.
"""
import math
import re
from datetime import date as _date, datetime, timedelta

TRAINEE_DAYS = 60
LIVE_DAYS = 14                 # Set Ups and the rosters keep two weeks (pruneOldDateData)
# A hire date in Our Team is often typed in the day someone is added, after
# their first shifts (Tim, Dec 2 2026: two new hires worked Nov 30 and Dec 1
# with Dec 2 as the hire date, and the page said 0). Day 1 is the earlier of
# the hire date and their first shift on the schedule up to this many days
# before it.
EARLY_DAYS = 14
# Day 1 is the first day in the restaurant, not the hire date (Tim, Dec 17
# 2026: "hire date could be when they're first onboarded, a week before they
# actually start in the restaurant, and that influences our training
# schedule"). Their first shift up to this many days after the hire date is
# Day 1; until it comes they are "Starting soon", listed with no hours.
START_DAYS = 30
# The training plan: one position a week, each new hire with their own
# rotation (Tim, Dec 2 2026, the New Hire Journey page: "every week each new
# hire is on a different position"; directors and the Admin Team set it on
# the person's card, kept under PLANS_PATH). Weeks are the store's calendar
# weeks, Monday to Sunday, Week 1 the one their first shift falls in (plan_start; the Journey page:
# Week 1 Dec 1-5, Week 2 Dec 7-12; a new hire who starts on a Wednesday is
# still in Week 1 with the class). What's tracked is true shifts worked on the
# week's position, not hours (Tim: "we are tracking true shifts worked"): a
# week that has ended is done with at least one, else missed. Behind on a
# position? A director extends it a week by adding it again.
WEAKEST = 'Strengthen weakest'   # the flex week, picked at the Week 5 touchpoint
# What a plan week can name, and the positions each counts toward.
PLAN_CHOICES = {
    # Drinks 1/3 and Drinks 2 are separate positions with their own weeks
    # (Tim, Dec 2 2026: "drinks should specify whether it's referring to
    # drinks 1/3 or drinks 2").
    'foh': {p: [p] for p in ('OMD', 'Bagging', 'iPOS', 'Drinks 1/3', 'Drinks 2', 'Host', 'Runner')},
    'boh': {p: [p] for p in ('Primary', 'Secondary', 'Machines', 'Breader', 'Prep', 'Fries')},
}
# Until a director sets someone's own: the Journey page's positions (Front:
# OMD, Bagging, iPOS, Drinks 1/3, Drinks 2, Host and the flex week, so seven
# weeks; nobody starts on iPOS),
# and the kitchen in the order Tim gave.
DEFAULT_PLAN = {
    'foh': ['OMD', 'Bagging', 'iPOS', 'Drinks 1/3', 'Drinks 2', 'Host', WEAKEST],
    'boh': ['Primary', 'Secondary', 'Machines', 'Breader', 'Prep', 'Fries'],
}
TRAINING_PLAN = DEFAULT_PLAN     # the name the page and older tests know
PLAN_WEEKS = 6                   # the kitchen's; Front's default is seven
MAX_WEEKS = 10                   # six, and room to extend
PLANS_PATH = 'training/plans'    # {key: {name, side, weeks: [choice], by, at}}
HOURS_PATH = 'training/hours'  # {date: [[name, side, position, minutes, estimated], ...]}
NOT_PLACED = ''                # the position of shift time with no spot on Set Ups
# Who was training each new hire on a finished day (Tim, Dec 6 2026: "which
# trainer missed submitting a pea"), kept for good beside the hours because
# Set Ups' day picks go after two weeks: {date: {day, pairs: [[trainee,
# side, trainer]]}}; trainer '' = Set Ups said nobody that day.
TRAINERS_PATH = 'training/trainers'

# Must match fohDayparts / bohDayparts in static/js/zone-reset.js (tests check).
DAYPARTS = {
    'foh': [
        ('Early Breakfast (6:00-8:00)', '6:00'),
        ('Breakfast (8:00-10:30)', '8:00'),
        ('Lunch (10:30-1:00)', '10:30'),
        ('Transition (1:00-2:00)', '13:00'),
        ('Mid (2:00-5:00)', '14:00'),
        ('Dinner (5:00-8:00)', '17:00'),
        ('Close (8:00-10:00)', '20:00'),
    ],
    'boh': [
        ('Early Breakfast (6:00-8:00)', '6:00'),
        ('Breakfast (8:00-10:30)', '8:00'),
        ('Lunch (10:30-2:00)', '10:30'),
        ('Afternoon (2:00-5:00)', '14:00'),
        ('Dinner (5:00-8:00)', '17:00'),
        ('Close (8:00-10:00)', '20:00'),
    ],
}

# Which position a Set Ups slot is, as Levelset rates it. Must match
# PEA_SLOT_RULES in static/js/pea-ratings.js (tests check). A slot can cover
# two ("Primary/Machines"). A slot that matches none keeps its own name, its
# number dropped ("Traffic Lane 1" -> "Traffic Lane").
SLOT_RULES = [
    ('foh', r'ipos', 'iPOS'),
    ('foh', r'bagger', 'Bagging'),
    ('foh', r'drinks?\s*2\b', 'Drinks 2'),
    ('foh', r'drinks?\s*[13]\b', 'Drinks 1/3'),
    ('foh', r'\bomd\b', 'OMD'),
    ('foh', r'\bhost\b', 'Host'),
    ('foh', r'runner', 'Runner'),
    ('boh', r'breader', 'Breader'),
    ('boh', r'primar', 'Primary'),
    ('boh', r'machines', 'Machines'),
    ('boh', r'secondar', 'Secondary'),
    ('boh', r'fries', 'Fries'),
    ('boh', r'\bprep\b', 'Prep'),
]
_RULES = [(side, re.compile(rx, re.I), pos) for side, rx, pos in SLOT_RULES]
# The order positions are listed in: pea_board.POSITION_GROUPS'.
ORDER = ['iPOS', 'Bagging', 'Drinks 1/3', 'Drinks 2', 'OMD', 'Host', 'Runner',
         'Breader', 'Primary', 'Secondary', 'Machines', 'Fries', 'Prep']


def positions_of(side, slot):
    """The positions a slot counts toward: one or two from SLOT_RULES, else
    the slot's own name."""
    found = [pos for s, rx, pos in _RULES if s == side and rx.search(str(slot))]
    found = [p for i, p in enumerate(found) if p not in found[:i]]
    if found:
        return found
    own = re.sub(r'\s*\d+\s*$', '', str(slot)).strip() or str(slot).strip()
    return [own] if own else []


def name_key(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


def split_names(value):
    return [n.strip() for n in str(value or '').split('/') if n.strip()]


def _mins_24(t):
    h, _, m = str(t).partition(':')
    return int(h) * 60 + int(m or 0)


def shift_minutes(t):
    """'5:30a' / '12:00p' -> minutes after midnight, or None."""
    m = re.match(r'^\s*(\d{1,2}):(\d{2})\s*([ap])', str(t or ''), re.I)
    if not m:
        return None
    h, mi, ap = int(m.group(1)), int(m.group(2)), m.group(3).lower()
    if ap == 'a':
        h = 0 if h == 12 else h
    elif h != 12:
        h += 12
    return h * 60 + mi


def _named_window(dp_name):
    """A daypart the hub no longer has, from its name: "Lunch (10:30-2:00)"."""
    m = re.search(r'\((\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\)', str(dp_name))
    if not m:
        return None
    def clock(h, mi):
        h = int(h)
        return (h + 12 if h < 6 else h) * 60 + int(mi)
    a, b = clock(m.group(1), m.group(2)), clock(m.group(3), m.group(4))
    return (a, b) if b > a else None


def windows(side):
    """{daypart: (start, end, nominal length)}: the first daypart starts at
    midnight and the last runs past it, so a shift's opening and closing time
    lands on those spots; the nominal length is the daypart's own (the last
    one two hours, as Set Ups has it)."""
    dps = DAYPARTS.get(side) or []
    out = {}
    for i, (name, start) in enumerate(dps):
        a = _mins_24(start)
        b = _mins_24(dps[i + 1][1]) if i + 1 < len(dps) else a + 120
        out[name] = (0 if i == 0 else a, 2880 if i + 1 == len(dps) else b, b - a)
    return out


def _blocks(entry):
    """[(start, end)] in minutes for a roster entry's time on the floor."""
    raw = entry.get('blocks') if isinstance(entry.get('blocks'), list) and entry.get('blocks') else [entry]
    out = []
    for b in raw:
        if not isinstance(b, dict):
            continue
        s, e = shift_minutes(b.get('start')), shift_minutes(b.get('end'))
        if s is None or e is None:
            continue
        if e <= s:
            e += 1440
        out.append((s, e))
    return out


def _overlap(blocks, a, b):
    return sum(max(0, min(e, b) - max(s, a)) for s, e in blocks)


def _window_of(side, dp):
    w = windows(side).get(dp)
    if w:
        return w
    named = _named_window(dp)
    if named:
        return named[0], named[1], named[1] - named[0]
    return None


def day_rows(set_ups, rosters, day):
    """One finished day, from the live sections: [[name, side, position,
    minutes, estimated]] for everyone on the schedule or on a spot.
    set_ups: posAssignments. rosters: {'foh': fohRoster, 'boh': bohRoster}."""
    roster_of = {}
    for side in ('foh', 'boh'):
        for e in ((rosters.get(side) or {}).get(day) or []):
            if isinstance(e, dict) and str(e.get('name') or '').strip():
                roster_of.setdefault((side, name_key(e['name'])), e)

    # (side, name key, daypart) -> [slots], and the name as Set Ups wrote it.
    spots, shown = {}, {}
    for key, value in (set_ups or {}).items():
        parts = str(key).split('||')
        if len(parts) != 4 or parts[1] != day or parts[0] not in ('foh', 'boh'):
            continue
        side, _, dp, slot = parts
        for n in split_names(value):
            k = name_key(n)
            shown.setdefault(k, n)
            spots.setdefault((side, k, dp), []).append(slot)

    acc = {}   # (name key, side, position) -> [minutes, estimated minutes]
    def add(k, side, pos, mins, est):
        cell = acc.setdefault((k, side, pos), [0.0, 0.0])
        cell[0] += mins
        if est:
            cell[1] += mins

    placed = set()   # (name key, side, daypart) with a spot
    for (side, k, dp), slots in spots.items():
        w = _window_of(side, dp)
        if not w:
            continue
        entry = roster_of.get((side, k)) or roster_of.get(('boh' if side == 'foh' else 'foh', k))
        blocks = _blocks(entry) if entry else []
        if blocks:
            mins, est = _overlap(blocks, w[0], w[1]), False
        else:
            mins, est = w[2], True
        placed.add((k, side, dp))
        if mins <= 0:
            continue
        for slot in slots:
            pos = positions_of(side, slot)
            for p in pos:
                add(k, side, p, mins / len(slots) / len(pos), est)

    # Shift time in a daypart where they had no spot on either side.
    for (side, k), entry in roster_of.items():
        shown.setdefault(k, str(entry['name']).strip())
        blocks = _blocks(entry)
        for dp, (a, b, _) in windows(side).items():
            if (k, 'foh', dp) in placed or (k, 'boh', dp) in placed:
                continue
            mins = _overlap(blocks, a, b)
            if mins > 0:
                add(k, side, NOT_PLACED, mins, False)

    rows = []
    for (k, side, pos), (mins, est) in acc.items():
        m = int(round(mins))
        if m > 0:
            rows.append([shown.get(k, k), side, pos, m, 1 if est >= mins / 2 else 0])
    return sorted(rows, key=lambda r: (name_key(r[0]), r[1], r[2]))


def history_rows(history, day):
    """A day only the set-up history has (spots, no shifts): each spot counts
    its daypart's full length, marked estimated."""
    h = history if isinstance(history, dict) else {}
    slots, names = h.get('slots') or [], h.get('names') or []
    set_ups = {}
    for pair in ((h.get('days') or {}).get(day) or []):
        try:
            slot, name = slots[pair[0]], names[pair[1]]
        except (IndexError, TypeError, KeyError):
            continue
        side, _, rest = str(slot).partition('||')
        k = f'{side}||{day}||{rest}'
        set_ups[k] = f'{set_ups[k]}/{name}' if k in set_ups else name
    return day_rows(set_ups, {}, day)


def held_days(set_ups):
    return {str(k).split('||')[1] for k in (set_ups or {}) if len(str(k).split('||')) == 4}


def plan(set_ups, rosters, today, kept):
    """{date: rows} to write: each finished day Set Ups still holds whose
    record is missing or differs (a late edit). Older days are left alone."""
    try:
        t = datetime.strptime(today, '%Y-%m-%d').date()
    except (TypeError, ValueError):
        return {}
    first = (t - timedelta(days=LIVE_DAYS)).isoformat()
    out = {}
    for day in sorted(held_days(set_ups)):
        if not re.match(r'^\d{4}-\d{2}-\d{2}$', day) or day >= today or day < first:
            continue
        rows = day_rows(set_ups, rosters, day)
        if rows and rows != (kept or {}).get(day):
            out[day] = rows
    return out


def _same(a, b):
    """The same person under two spellings (app.py _same_person)."""
    x, y = name_key(a).split(), name_key(b).split()
    if not x or not y:
        return False
    if x == y:
        return True
    if len(x) < 2 or len(y) < 2:
        return False
    # The first name, or a short form of it ("Alex" for "Alexander", "Chris"
    # for "Christopher": Our Team is often typed with the name someone goes by,
    # HotSchedules carries the legal one; Tim, Dec 2 2026).
    a, b = sorted((x[0], y[0]), key=len)
    if not (a == b or (len(a) >= 3 and b.startswith(a))):
        return False
    short, long_ = (x, y) if len(x) <= len(y) else (y, x)
    return short[-1] in long_[1:]


def _rows_for(day, set_ups, rosters, history, kept, held):
    if day in held:
        return day_rows(set_ups, rosters, day), 'live'
    if isinstance((kept or {}).get(day), list):
        return [r for r in kept[day] if isinstance(r, list) and len(r) == 5], 'kept'
    return history_rows(history, day), 'history'


def _pos_key(side, pos):
    if pos == NOT_PLACED:
        return (2, 0, '')
    return (0 if side == 'foh' else 1, ORDER.index(pos) if pos in ORDER else len(ORDER), pos.lower())


def first_shift(name, rosters, kept, hired, history=None, after=0, set_ups=None):
    """Their first day on the schedule (the rosters, Set Ups, a kept day or the
    set-up history) from EARLY_DAYS before the hire date to `after` days past it,
    else None. The rosters hold shifts still to come, so this can be a day
    after today."""
    lo = (hired - timedelta(days=EARLY_DAYS)).isoformat()
    hi = (hired + timedelta(days=after)).isoformat()
    inside = lambda d: lo <= str(d) < hi if not after else lo <= str(d) <= hi
    seen = []
    for side in ('foh', 'boh'):
        for d, entries in ((rosters or {}).get(side) or {}).items():
            if inside(d) and any(isinstance(e, dict) and _same(e.get('name'), name) for e in entries or []):
                seen.append(str(d))
    for d, rows in (kept or {}).items():
        if inside(d) and any(isinstance(r, list) and r and _same(r[0], name) for r in rows or []):
            seen.append(str(d))
    for key, who in (set_ups or {}).items():
        parts = str(key).split('||')
        if len(parts) == 4 and inside(parts[1]) and any(_same(n, name) for n in split_names(who)):
            seen.append(parts[1])
    h = history if isinstance(history, dict) else {}
    names = h.get('names') or []
    for d, pairs in (h.get('days') or {}).items():
        if not inside(d):
            continue
        for pair in pairs or []:
            try:
                if _same(names[pair[1]], name):
                    seen.append(str(d))
                    break
            except (IndexError, TypeError, KeyError):
                continue
    return min(seen) if seen else None


def side_of(positions, name, rosters):
    """Front or Kitchen for the plan: where most of their hours are, else the
    roster they're on, else Front."""
    mins = {'foh': 0, 'boh': 0}
    for x in positions:
        if x['side'] in mins and x['position'] != NOT_PLACED:
            mins[x['side']] += x['minutes']
    if mins['foh'] or mins['boh']:
        return 'boh' if mins['boh'] > mins['foh'] else 'foh'
    for side in ('boh', 'foh'):
        for entries in ((rosters or {}).get(side) or {}).values():
            if any(isinstance(e, dict) and _same(e.get('name'), name) for e in entries or []):
                return side
    return 'foh'


# Levelset's tiers (pea_mine.TIERS, pea-ratings.js peaTierFor).
PEA_TIERS = (('crushing', 'Crushing It', 2.75), ('rise', 'On the Rise', 1.75), ('notyet', 'Not Yet', 0))


def week_pea(ratings, pos, start, end_day):
    # pos: one position, or the positions a plan week counts toward.
    """Where they stood on a position at the end of its week (Tim, Dec 2 2026:
    "specifically where they ended up in terms of competence in that position
    at the end of their week in training there"): the last PEA on it from
    Day 1 through the week's last day, else None. A week still running takes
    the latest so far."""
    lo, hi = start.isoformat(), end_day.isoformat()
    want = {pos} if isinstance(pos, str) else set(pos)
    hits = [r for r in ratings or () if r[1] in want and lo <= r[0][:10] <= hi]
    if not hits:
        return None
    at, score = hits[-1][0], hits[-1][2]
    day = (datetime.strptime(at[:10], '%Y-%m-%d').date() - start).days + 1
    return dict(pea_score(score), day=day)


def pea_score(score):
    """{score, tier, label}: one PEA's overall and Levelset's tier for it."""
    try:
        score = float(score)
    except (TypeError, ValueError):
        return {}
    rounded = math.floor(score * 100 + 0.5) / 100
    key, label, _ = next(t for t in PEA_TIERS if rounded >= t[2])
    return {'score': round(score, 2), 'tier': key, 'label': label}


# Off the roster reasons that mean a scheduled shift wasn't worked (roster_off_api
# ATTENDANCE). A swap or a mistake was never their shift to work.
MISSED_REASONS = {'callin': 'called in', 'noshow': 'no call, no show',
                  'senthome': 'sent home', 'leftearly': 'left early'}


def monday_of(d):
    return d - timedelta(days=d.weekday())


def plan_key(name):
    """A person's record under PLANS_PATH (Firebase keys can't hold . # $ [ ] /)."""
    return re.sub(r'[^a-z0-9]+', '-', name_key(name)).strip('-')


def clean_plan(side, weeks):
    """A plan as typed, kept only if every week is a choice for its side."""
    if side not in PLAN_CHOICES or not isinstance(weeks, list) or not 1 <= len(weeks) <= MAX_WEEKS:
        return None
    out = [str(w or '').strip() for w in weeks]
    if any(w not in PLAN_CHOICES[side] and w != WEAKEST for w in out):
        return None
    return out


def plan_start(hired, days, coming=(), off=()):
    """Week 1 of the plan: the week of their first shift on or after Day 1
    (a day worked, a day they came off the roster, or one still to come), else
    Day 1's week. A hire date in an orientation week with no shifts no longer
    makes Week 1 an empty, missed week and pushes every position a week late
    (Dec 4 2026: the December class, hired Nov 24, first shift Nov 30, were
    marked missed on Week 1 and judged on Week 2's position while working
    Week 1's, the New Hire Journey's Dec 1-5)."""
    lo = hired.isoformat()
    seen = [str(d.get('date') or '') for d in days or ()]
    seen += [str(c) for c in coming or ()]
    seen += [str(d) for d, reason in off or () if reason in MISSED_REASONS]
    seen = [d for d in seen if re.match(r'^\d{4}-\d{2}-\d{2}$', d) and d >= lo]
    return datetime.strptime(min(seen), '%Y-%m-%d').date() if seen else hired


def week_plan(side, weeks, today, start, days, ratings=None, off=None, coming=None, first=None):
    """A new hire's weeks: [{week, position, from, to, status, shifts,
    minutes, elsewhere, pea, scheduled, missed, notPlaced, toCome}]. weeks:
    the plan's choices; start: Day 1; today: a date. status: done (the week
    ended, the position worked in it), behind (ended without it), now, next.
    shifts and minutes are that position inside that week; elsewhere the
    shifts that week on other positions, [[position, shifts]] most first
    (Tim, Dec 2 2026: a new hire who worked Host in their OMD week showed only
    "0 shifts"); pea where they stood on it at the end of the week (week_pea).
    The flex week before anyone picks its position counts any shift.

    The shifts they were scheduled for that week (Tim, Dec 2 2026: "utilize
    the hotschedules roster to better determine the number of shifts they
    should work"): scheduled = days they worked + days they came off the
    roster as a call-in, no-show, sent home or left early (off: [(date,
    reason)]) + days still to come on the roster (coming: [date], today on).
    notPlaced counts days worked with no spot on Set Ups. first: the day
    Week 1 counts from (plan_start), else start; PEA day numbers stay Day 1's."""
    out = []
    worked_dates = {d.get('date') for d in days}
    first_monday = monday_of(first or start)
    for i, choice in enumerate(weeks):
        mon = first_monday + timedelta(days=7 * i)
        lo, hi = mon.isoformat(), (mon + timedelta(days=6)).isoformat()
        flex = choice == WEAKEST
        want = set(PLAN_CHOICES.get(side, {}).get(choice) or [choice])
        mine = [d for d in days if lo <= (d.get('date') or '') <= hi]
        counts = lambda x: x['side'] == side and x['position'] != NOT_PLACED and (flex or x['position'] in want)
        on = [x['minutes'] for d in mine for x in d['positions'] if counts(x)]
        shifts = sum(1 for d in mine if any(counts(x) for x in d['positions']))
        other = {}
        if not flex:
            for d in mine:
                for p_ in {x['position'] for x in d['positions']
                           if x['side'] == side and x['position'] not in want and x['position'] != NOT_PLACED}:
                    other[p_] = other.get(p_, 0) + 1
        elsewhere = sorted(([k, v] for k, v in other.items()), key=lambda kv: (-kv[1], kv[0]))
        not_placed = sum(1 for d in mine if all(x['position'] == NOT_PLACED for x in d['positions']))
        missed, seen = {}, set()
        for date, reason in off or ():
            if lo <= date <= hi and reason in MISSED_REASONS and date not in worked_dates and date not in seen:
                seen.add(date)
                missed[reason] = missed.get(reason, 0) + 1
        to_come = len({c for c in coming or () if lo <= c <= hi and c not in seen and c not in worked_dates})
        if today > mon + timedelta(days=6):
            status = 'done' if shifts else 'behind'
        elif today >= mon:
            status = 'now'
        else:
            status = 'next'
        pea = None
        if status != 'next' and not flex:
            pea = week_pea(ratings, want, start, mon + timedelta(days=6))
        out.append({'week': i + 1, 'position': choice, 'flex': flex,
                    'from': mon.isoformat(), 'to': (mon + timedelta(days=5)).isoformat(),
                    'status': status, 'shifts': shifts,
                    'minutes': sum(on), 'elsewhere': elsewhere, 'pea': pea,
                    'scheduled': len(mine) + sum(missed.values()) + to_come,
                    'missed': [[MISSED_REASONS[k], missed[k]] for k in MISSED_REASONS if k in missed],
                    'notPlaced': not_placed, 'toCome': to_come})
    return out


def first_weeks(side, days, weeks):
    """When each position's first week of training ends (Tim, Dec 18 2026:
    "once an in training team member moves past their first week of training
    in a position they no longer need to be assigned a trainer for that
    position"): [{side, position, until}], until the Sunday that ends it.
    The first week is the calendar week of their first shift on it; when the
    plan gives the position a week that ends later (a shift on it before its
    week, or a week added again because they were behind), that week, so the
    week on the plan is always trained. Only positions they have worked: one
    still to come needs a trainer. days: report()'s, any order; weeks:
    week_plan()'s."""
    first = {}
    for d in days or ():
        for x in d.get('positions') or ():
            if x.get('position') == NOT_PLACED:
                continue
            k = (x['side'], x['position'])
            if k not in first or d['date'] < first[k]:
                first[k] = d['date']
    out = []
    for (side_, pos), day in sorted(first.items(), key=lambda kv: _pos_key(*kv[0])):
        until = monday_of(datetime.strptime(day, '%Y-%m-%d').date()) + timedelta(days=6)
        for w in weeks or ():
            if w.get('flex') or side_ != side:
                continue
            if pos in set(PLAN_CHOICES.get(side, {}).get(w.get('position')) or [w.get('position')]):
                until = max(until, datetime.strptime(w['from'], '%Y-%m-%d').date() + timedelta(days=6))
        out.append({'side': side_, 'position': pos, 'until': until.isoformat()})
    return out


# ----- A PEA for every shift (Tim, Dec 3 2026: "verify if a pea was completed
# for their corresponding shifts and track which days are missing PEA
# submissions") -----
#
# The rule: a shift day has its PEA when Levelset holds a rating OF that new
# hire (never one they gave) dated that day in store time. A close runs past
# 10 PM, so a rating typed before PEA_LATE_HOUR the next morning counts for the
# night before. Any position counts: the rating says which, beside what Set
# Ups had them on. A shift day is a finished day they were on Set Ups or on
# the schedule (the same days the hours count), never today, which isn't over.
PEA_LATE_HOUR = 4


def pea_day(at):
    """The shift day a rating made at `at` ('2026-12-02T23:40') belongs to."""
    try:
        when = datetime.strptime(str(at)[:16], '%Y-%m-%dT%H:%M')
    except ValueError:
        try:
            return datetime.strptime(str(at)[:10], '%Y-%m-%d').date().isoformat()
        except ValueError:
            return None
    if when.hour < PEA_LATE_HOUR:
        when -= timedelta(days=1)
    return when.date().isoformat()


# The standing trainer is off for now (Tim, Dec 17 2026); NH_STANDING_SHOWN
# in new-hires.js says the same. Off, a "std||" pairing is never read.
STANDING_TRAINER = False


def without_standing(pairs):
    pairs = pairs if isinstance(pairs, dict) else {}
    return pairs if STANDING_TRAINER else {k: v for k, v in pairs.items() if not str(k).startswith('std||')}


def day_trainers(pairs, rows, day):
    """Who trained whom on one day, from Set Ups' pairing (trainPairs,
    new-hires.js: "std||<trainee>" the standing trainer, "<side>||<date>||
    <trainee>" the day's pick, '' for nobody that day) and that day's rows
    (day_rows: everyone on the schedule or on a spot). [[trainee, side,
    trainer]] for each side the trainee worked. The day's pick wins; else
    the standing trainer, when they worked that side that day too (Set Ups
    asks the same of the daypart). Names as Set Ups and the schedule wrote
    them."""
    pairs = without_standing(pairs)
    rows = rows or []
    trainees = []
    for k in pairs:
        parts = str(k).split('||')
        t = parts[1] if len(parts) == 2 and parts[0] == 'std' else parts[2] if len(parts) == 3 and parts[1] == day else ''
        if t and not any(_same(t, x) for x in trainees):
            trainees.append(t)
    out = []
    for t in trainees:
        std = str(pairs.get('std||' + t) or '').strip()
        for side in ('foh', 'boh'):
            mine = [r for r in rows if r[1] == side and _same(r[0], t)]
            if not mine:
                continue
            pick = pairs.get(f'{side}||{day}||{t}')
            if isinstance(pick, str):
                out.append([mine[0][0], side, pick.strip()])
            elif std and any(r[1] == side and _same(r[0], std) for r in rows):
                out.append([mine[0][0], side, std])
    return sorted(out, key=lambda x: (name_key(x[0]), x[1]))


def trainers_plan(pairs, set_ups, rosters, today, kept):
    """{date: record} to write under TRAINERS_PATH: each finished day Set
    Ups still holds whose record is missing or differs."""
    try:
        t = datetime.strptime(today, '%Y-%m-%d').date()
    except (TypeError, ValueError):
        return {}
    first = (t - timedelta(days=LIVE_DAYS)).isoformat()
    out = {}
    for day in sorted(held_days(set_ups)):
        if not re.match(r'^\d{4}-\d{2}-\d{2}$', day) or day >= today or day < first:
            continue
        got = day_trainers(pairs, day_rows(set_ups, rosters, day), day)
        old = (kept or {}).get(day)
        if not isinstance(old, dict) or (old.get('pairs') or []) != got:
            out[day] = {'day': day, 'pairs': got}
    return out


def trainers_on(name, day, rows, pairs, kept):
    """The trainer(s) Set Ups had with `name` on `day`: the kept record
    once written, else worked out from today's pairing. [] = none paired."""
    rec = (kept or {}).get(day)
    got = (rec.get('pairs') or []) if isinstance(rec, dict) else day_trainers(pairs, rows, day)
    out = []
    for p in got:
        if isinstance(p, (list, tuple)) and len(p) >= 3 and _same(p[0], name) and str(p[2] or '').strip():
            if not any(_same(p[2], x) for x in out):
                out.append(str(p[2]).strip())
    return out


def pea_shifts(days, ratings, missed=()):
    """Each shift day, newest first: {day, date, worked: [positions on Set
    Ups], peas: [{position, by, at, score, tier, label, note?}], skip: '' or
    why it isn't counted}. days: report's days (each with its positions);
    ratings: [(at, position, overall, rater?, note?)] of this person (Tim,
    Dec 17 2026: "attach the score and notes from the PEA"); missed: dates they came off the roster
    as a call-in, no-show, sent home or left early.

    A day only counts when Set Ups had them on a spot (Tim, Dec 3 2026: the
    check said a new hire missed PEAs on two days he didn't work). A day that
    was only on the HotSchedules roster, with no spot on Set Ups, is
    'nospot': the schedule isn't proof they came in (the class's first
    Monday was on the roster for all four, on Set Ups for none). A day they
    came off the roster is 'off'. Either still counts if a PEA was given
    that day: the PEA says they were there."""
    by_day = {}
    for r in ratings or ():
        d = pea_day(r[0])
        if d:
            e = {'position': r[1], 'by': str(r[3]) if len(r) > 3 and r[3] else '', 'at': str(r[0])[11:16]}
            e.update(pea_score(r[2]))
            if len(r) > 4 and r[4]:
                e['note'] = str(r[4])          # only when the reader may see notes (app.py _new_hire_peas)
            by_day.setdefault(d, []).append(e)
    missed = set(missed or ())
    out = []
    for d in sorted(days, key=lambda x: x.get('date') or '', reverse=True):
        worked = []
        for x in d.get('positions') or ():
            if x.get('position') != NOT_PLACED and x['position'] not in worked:
                worked.append(x['position'])
        peas = sorted(by_day.get(d['date']) or [], key=lambda x: x['at'])
        skip = '' if peas else ('off' if d['date'] in missed else '' if worked else 'nospot')
        out.append({'day': d['day'], 'date': d['date'], 'worked': worked, 'peas': peas, 'skip': skip})
    return out


def pea_received(ratings, first):
    """Every PEA this person has received since Day 1 (`first`, an ISO
    date), today's included (Tim, Dec 18 2026: "track how many PEAs total
    they have received"): {total, positions: [[position, n], ...]}, most
    first. A shift can have more than one, so it isn't the shifts count."""
    n, by = 0, {}
    for r in ratings or ():
        d = pea_day(r[0])
        if not d or d < first:
            continue
        n += 1
        p = str(r[1] or '').strip() or 'Other'
        by[p] = by.get(p, 0) + 1
    return {'total': n, 'positions': [[p, c] for p, c in sorted(by.items(), key=lambda kv: (-kv[1], kv[0]))]}


def schedule_trainees(rosters):
    """{name: first day on the rosters} for everyone tagged In training on
    any day the rosters hold."""
    seen, first = [], {}
    for side in ('foh', 'boh'):
        for d, entries in ((rosters or {}).get(side) or {}).items():
            for e in entries or []:
                if isinstance(e, dict) and e.get('training') and str(e.get('name') or '').strip():
                    n = str(e['name']).strip()
                    if not any(_same(n, x) for x in seen):
                        seen.append(n)
    for n in seen:
        for side in ('foh', 'boh'):
            for d, entries in ((rosters or {}).get(side) or {}).items():
                if any(isinstance(e, dict) and _same(e.get('name'), n) for e in entries or []):
                    if n not in first or str(d) < first[n]:
                        first[n] = str(d)
    return first


def schedule_name(prof):
    """The name the schedule has for this profile: the one picked when they
    were set up (onboarding.py), else their own."""
    return str(prof.get('scheduleName') or prof.get('name') or '').strip()


def in_training(prof):
    """The one mark (Tim, Dec 17 2026): In training switched off (a rehire,
    a transfer) or Done training takes someone off New Hires, Set Ups' New
    tag and Home's new hire card. A profile never answered counts as before,
    by its hire date."""
    return prof.get('training') is not False and not prof.get('trainingDone')


def training_off(profiles):
    """Every spelling of those marked not in training or done, so the
    roster's "In training" tag doesn't bring them back."""
    out = []
    for p in (profiles or {}).values() if isinstance(profiles, dict) else ():
        if isinstance(p, dict) and p.get('name') and not in_training(p):
            out += [str(p['name']).strip()] + ([str(p['scheduleName']).strip()] if p.get('scheduleName') else [])
    return out


def left_names(gone, profiles, rosters, on_list):
    """Of everyone New Hires could show (Profiles, and the rosters' "In
    training" tag), those who have left, each as it is spelled there. gone:
    the departures' names; on_list: the PIN list's, so someone on it whose
    name is only close to a leaver's is never taken for them."""
    keys = {name_key(n) for n in gone}
    here = {name_key(n) for n in on_list if n}
    def is_gone(n):
        k = name_key(n)
        return k in keys or (k not in here and any(_same(n, g) for g in gone))
    out = []
    for p in (profiles or {}).values() if isinstance(profiles, dict) else ():
        if isinstance(p, dict) and str(p.get('name') or '').strip() and is_gone(p['name']):
            out += [str(p['name']).strip()] + ([str(p['scheduleName']).strip()] if p.get('scheduleName') else [])
    out += [n for n in schedule_trainees(rosters) if is_gone(n)]
    return sorted(set(out), key=name_key)


def report(profiles, set_ups, rosters, history, kept, today, ratings_of=None, off=None, plans=None,
           pea_of=None, pea_source=None, pairs=None, kept_trainers=None, left=()):
    """Everyone in their first TRAINEE_DAYS days, by Our Team hire date, with
    their hours at each position through yesterday. Day numbers only, never
    the hire date. off: Off the roster records (roster_off_api.fold), for the
    shifts they were scheduled for and didn't work. plans: each person's own
    rotation ({key: {name, side, weeks}}, PLANS_PATH); else DEFAULT_PLAN.
    pea_of(name) -> {name: their Levelset name or None, ratings: [(at,
    position, overall, rater)]}, for the plan's PEAs and a PEA for every
    shift; pea_source says where those came from ('levelset' live, 'saved'
    the last sync, None not read). ratings_of(name) -> ratings is the older
    form, for the plan's PEAs only. pairs: Set Ups' trainPairs;
    kept_trainers: TRAINERS_PATH's days. With them each shift says who was
    training them that day. left: those who have left the team, as
    left_names spells them: not listed, whatever their hire date or tag."""
    try:
        t = datetime.strptime(today, '%Y-%m-%d').date()
    except (TypeError, ValueError):
        return {'people': [], 'untracked': []}
    held = held_days(set_ups)
    cache = {}
    people = []
    starts = []      # (name, day 1, days on the schedule before the hire date, no hire date, days after it)
    starting = []    # hired, first shift still to come
    not_training = training_off(profiles)
    gone = {name_key(n) for n in left or ()}
    for prof in (profiles or {}).values() if isinstance(profiles, dict) else ():
        if not isinstance(prof, dict) or not str(prof.get('name') or '').strip():
            continue
        if not in_training(prof):
            continue            # marked not in training, or done (onboarding.py)
        if name_key(prof['name']) in gone:
            continue            # left the team
        try:
            hired = datetime.strptime(str(prof.get('hireDate') or ''), '%Y-%m-%d').date()
        except ValueError:
            continue
        # The name the schedule has for them, when it isn't the PIN list's
        # (Dec 17 2026: "Samuel" on the PIN list, "Sam" on the schedule).
        name = schedule_name(prof)
        if hired < t - timedelta(days=TRAINEE_DAYS + START_DAYS) or hired > t + timedelta(days=START_DAYS):
            continue            # long with us, or hired well ahead
        first = first_shift(name, rosters, kept, hired, history, after=START_DAYS, set_ups=set_ups)
        if not first or first > today:
            # Hired, not in the restaurant yet: Starting soon, with their
            # first shift if the schedule has it. Never the hire date.
            if t - timedelta(days=START_DAYS) <= hired:
                starting.append({'name': name, 'firstShift': first})
            continue
        start = datetime.strptime(first, '%Y-%m-%d').date()
        starts.append((name, start, max(0, (hired - start).days), False, max(0, (start - hired).days)))
    # "In training" on the schedule with no hire date in Our Team (Tim, Dec 2
    # 2026: four new hires showed nothing until a date was typed in): Day 1
    # is their first shift on the schedule the hub holds.
    dated = [n for n, *_ in starts] + [x["name"] for x in starting]
    for n, first in schedule_trainees(rosters).items():
        if name_key(n) not in gone and not any(_same(n, x) for x in dated + not_training):
            starts.append((n, datetime.strptime(first, '%Y-%m-%d').date(), 0, True, 0))
            dated.append(n)
    for name, hired, before, no_date, after in starts:
        day_no = (t - hired).days + 1
        if not 1 <= day_no <= TRAINEE_DAYS:
            continue
        pos = {}     # (side, position) -> {minutes, est, days}
        days = []
        for i in range(day_no - 1):          # through yesterday
            d = (hired + timedelta(days=i)).isoformat()
            if d not in cache:
                cache[d] = _rows_for(d, set_ups, rosters, history, kept, held)
            rows, source = cache[d]
            mine = [r for r in rows if _same(r[0], name)]
            if not mine:
                continue
            day_pos = []
            for _, side, p, m, est in mine:
                cell = pos.setdefault((side, p), {'minutes': 0, 'est': 0, 'days': set()})
                cell['minutes'] += m
                cell['est'] += m if est else 0
                cell['days'].add(d)
                day_pos.append({'side': side, 'position': p, 'minutes': m, 'est': bool(est)})
            day_pos.sort(key=lambda x: _pos_key(x['side'], x['position']))
            days.append({'day': i + 1, 'date': d, 'source': source, 'positions': day_pos})
        positions = [{'side': side, 'position': p, 'minutes': c['minutes'], 'estMinutes': c['est'], 'days': len(c['days'])}
                     for (side, p), c in sorted(pos.items(), key=lambda kv: _pos_key(*kv[0]))]
        placed = [x for x in positions if x['position'] != NOT_PLACED]
        side = side_of(placed, name, rosters)
        own = next((v for v in ((plans or {}).values() if isinstance(plans, dict) else ())
                    if isinstance(v, dict) and _same(v.get('name'), name)
                    and clean_plan(v.get('side'), v.get('weeks'))), None)
        if own:
            side = own['side']
        plan_weeks = clean_plan(side, own['weeks']) if own else DEFAULT_PLAN[side]
        found = pea_of(name) if pea_of else None
        ratings = found['ratings'] if found else (ratings_of(name) if ratings_of else None)
        mine_off = [(str(r.get('date') or ''), r.get('reason')) for r in off or ()
                    if isinstance(r, dict) and _same(r.get('name'), name)]
        coming = sorted({str(d) for s_ in ('foh', 'boh') for d, entries in ((rosters or {}).get(s_) or {}).items()
                         if str(d) >= today and any(isinstance(e, dict) and _same(e.get('name'), name)
                                                    for e in entries or [])})
        weeks = week_plan(side, plan_weeks, t, hired, days, ratings, mine_off, coming,
                          first=plan_start(hired, days, coming, mine_off))
        current = next((w['week'] for w in weeks if w['status'] == 'now'),
                       len(weeks) + 1 if weeks and weeks[-1]['status'] != 'next' else 1)
        people.append({
            'side': side,
            'week': current,           # past the plan once it's longer than it
            'plan': weeks,
            'ownPlan': bool(own),      # set on their card, not the default
            'behind': sum(1 for w in weeks if w['status'] == 'behind'),
            'name': name, 'day': day_no, 'of': TRAINEE_DAYS,
            'beforeHire': before,      # days on the schedule before the hire date in Our Team
            'afterHire': after,        # days from the hire date to their first shift
            'noHireDate': no_date,     # Day 1 is their first shift on the schedule
            'minutes': sum(x['minutes'] for x in placed),
            'estMinutes': sum(x['estMinutes'] for x in placed),
            'notPlaced': sum(x['minutes'] for x in positions if x['position'] == NOT_PLACED),
            'shifts': len(days),
            # Not on the schedule anywhere the hub can see: most often the name
            # in Our Team isn't the one HotSchedules has.
            'unseen': not days and not any(_same((e or {}).get('name'), name)
                                           for side_ in ('foh', 'boh')
                                           for entries in ((rosters or {}).get(side_) or {}).values()
                                           for e in entries or [] if isinstance(e, dict)),
            'positions': placed,
            'days': list(reversed(days)),   # newest first
            'firstWeeks': first_weeks(side, days, weeks),   # a trainer only in a position's first week
        })
        if found is not None:
            missed = {d for d, reason in mine_off if reason in MISSED_REASONS}
            every = pea_shifts(days, found['ratings'], missed)
            for x in every:
                x['trainers'] = trainers_on(name, x['date'], cache.get(x['date'], ([], ''))[0], pairs, kept_trainers)
            shifts = [x for x in every if not x['skip']]
            people[-1].update({
                'peaShifts': shifts,
                # Days not counted, said on the card so nothing is hidden.
                'peaSkipped': [x for x in every if x['skip']],
                'peaMissing': sum(1 for x in shifts if not x['peas']),
                'peaReceived': pea_received(found['ratings'], hired.isoformat()),
                # Not in Levelset under this name: no PEA yet, or Levelset
                # spells them differently (Manage -> Levelset -> Name Matching).
                'peaName': found['name'],
            })
    people.sort(key=lambda p: (p['day'], name_key(p['name'])))

    # On the schedule as "In training" but with no hire date to count from.
    tracked = [p['name'] for p in people] + dated + [x['name'] for x in starting]
    known = [schedule_name(p) for p in ((profiles or {}).values() if isinstance(profiles, dict) else ())
             if isinstance(p, dict) and p.get('hireDate')] + not_training
    untracked = []
    for side in ('foh', 'boh'):
        for d, entries in sorted(((rosters or {}).get(side) or {}).items()):
            for e in entries or []:
                n = str((e or {}).get('name') or '').strip() if isinstance(e, dict) else ''
                if n and e.get('training') and name_key(n) not in gone and not any(_same(n, x) for x in tracked + known + untracked):
                    untracked.append(n)
    starting.sort(key=lambda x: (x['firstShift'] or '9999', name_key(x['name'])))
    return {'people': people, 'untracked': sorted(untracked, key=name_key), 'starting': starting,
            'through': (t - timedelta(days=1)).isoformat(),
            'peaSource': pea_source if pea_of else None,
            'plan': {'weeks': PLAN_WEEKS, 'positions': DEFAULT_PLAN, 'max': MAX_WEEKS, 'weakest': WEAKEST,
                     'choices': {k: list(v) for k, v in PLAN_CHOICES.items()}}}


def plans_ahead(people, today):
    """For Set Ups (Team Leads and up; Tim, Dec 3 2026: directors plan every
    new hire's positions): each new hire's position for this week and the
    weeks still to come, from report()'s people. [{name, side, weeks:
    [{week, position, from}]}], from = that week's Monday. Names, weeks and
    positions only: no hours, PEAs or dates of hire."""
    out = []
    for p in people or ():
        weeks = [{'week': w['week'], 'position': w['position'], 'from': w['from']}
                 for w in p.get('plan') or ()
                 if (datetime.strptime(w['from'], '%Y-%m-%d').date() + timedelta(days=6)).isoformat() >= today]
        if weeks:
            out.append({'name': p['name'], 'side': p['side'], 'weeks': weeks})
    return out
