"""Schedule Builder (Tim, Dec 3 2026: "creating a hotschedules substitute for
creating schedules, allowing for releasing and picking up shifts"; phase 1 of
the plan he was shown that day: the schedule lives in the hub).

Casey builds the week as a spreadsheet and used to type every shift into
HotSchedules. Here the week is brought in (or built) as a draft, checked
against a list of rules Tim can see and change, and published. Publishing is
what the team sees on Schedule and what Set Ups gets as each day's roster.

Who (enforced here): directors, the manager PIN and the Admin Team open the
builder, change the draft and publish (the people who approve shift changes
today, and the ones who already see birthdays in Profiles, which the minor
rules read). The same people change the rules, and every change is kept
with who made it and when.

Storage, never a saved-state section, so it never touches /api/state/sync:
  sched/weeks/<monday>/draft/<shift id>   one record a shift, as it is being built
  sched/weeks/<monday>/live/<shift id>    the published copy
  sched/weeks/<monday>/meta               who changed and published it, and when
  sched/rules/<rule id>                   a rule's switch and numbers, where changed
  sched/rulesLog/<id>                     every change to a rule: who, when, from, to
  sched/names/<key>                       a spreadsheet's spelling matched to a person, once
  sched/log/<id>                          each publish
  sched/requests/...                      the team's requests (schedule_requests.py)
  sched/weeks/<monday>/numbers            the week's sales forecast (schedule_numbers.py)
  sched/sales15/...                       days of 15-minute sales (schedule_numbers.py)
A change writes only the shifts it names, so two people building the same
week never write over each other's shifts.

The rosters Set Ups, Schedule, New Hires and the PEA for every shift read
(the saved fohRoster / bohRoster / truckShifts / adminShifts) are not written
here. /api/schedule/week sends the published week in that roster's shape
(`roster_days`), and the page puts it in through the same path as the
HotSchedules roster import (weekly-roster-import.js wriApplyWeek), so hand
added people, someone taken off a day and someone who has left are kept
exactly as they are for an import.

The rules live here only; the page (static/js/schedule-builder.js) draws what
these routes send. Ages never leave the server except inside a flag's words,
which only the builder's people read.

  GET  /api/schedule/week?week=YYYY-MM-DD     the week: draft, flags, totals, the published roster
  POST /api/schedule/shifts   {week, ops: [{op: set, shift} | {op: del, id}], replace?, names?, source?}
  POST /api/schedule/copy     {week, from}    this week's draft becomes that week's shifts
  POST /api/schedule/publish  {week}
  GET  /api/schedule/rules                    the rules, their numbers and every change
  POST /api/schedule/discard  {week}      the draft goes back to the published week
  POST /api/schedule/rules    {rule, on?, vals?}
  /api/schedule/numbers, /api/schedule/sales15   the week's sales and their shape (schedule_numbers.py),
                                              whose two rules (`prod`, `sales_need`) are on the list here
"""
import re
import secrets
import threading
import time
from datetime import date as _date, timedelta

from flask import jsonify, request

import pea_mine

ROOT = 'sched'
BUILDERS = ('director', 'manager', 'admin')
RULE_OWNERS = ('director', 'manager', 'admin')   # the Admin Team is the same as a director (Tim, Oct 25 2026)
SIDES = ('foh', 'boh', 'truck', 'office')
FLOOR = ('foh', 'boh')
SIDE_LABEL = {'foh': 'Front', 'boh': 'Kitchen', 'truck': 'Truck', 'office': 'Office'}
DAY_NAMES = ('Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat')          # the store is closed on Sunday
LATEST_END = 26 * 60             # a close can run past midnight: an end up to 2:00a
MIN_SHIFT = 15
MAX_SHIFT = 16 * 60
NAME_MAX = 60
NOTE_MAX = 200
MAX_BODY = 600_000
MAX_OPS = 1500
WEEKS_BACK = 9                   # how far the builder opens a week, either way
WEEKS_AHEAD = 16
LOG_SHOWN = 30
ID_RE = re.compile(r'^[a-z0-9]{6,24}$')
LEVELS = ('fix', 'look', 'note')
DAY_KEYS = ('mon', 'tue', 'wed', 'thu', 'fri', 'sat')         # a person's availability, a day of the week each
AVAIL_OPEN = 5 * 60              # "from the open": a start this early is no limit
AVAIL_CLOSE = 23 * 60 + 30       # "to the close": an end this late is no limit


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _text(v, cap):
    return re.sub(r'\s+', ' ', str(v)).strip()[:cap] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ''


def _iso(v):
    v = str(v or '')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v):
        return ''
    try:
        _date.fromisoformat(v)
    except ValueError:
        return ''
    return v


def key(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


def clock(minutes):
    """Minutes from midnight as the schedule writes a time: 6:00a, 12:00p, and
    12:00a for a close that runs to midnight."""
    h, m = (int(minutes) // 60) % 24, int(minutes) % 60
    return f"{(h + 11) % 12 + 1}:{m:02d}{'a' if h < 12 else 'p'}"


def span(s):
    return f"{clock(s['start'])}–{clock(s['end'])}"


def hours_text(minutes):
    h = round(minutes / 60, 2)
    return f'{h:g} h'


def monday_of(iso):
    d = _date.fromisoformat(iso)
    return (d - timedelta(days=d.weekday())).isoformat()


def week_days(monday):
    d = _date.fromisoformat(monday)
    return [(d + timedelta(days=i)).isoformat() for i in range(6)]


def day_name(iso):
    return DAY_NAMES[_date.fromisoformat(iso).weekday()]


def _short(iso):
    d = _date.fromisoformat(iso)
    return f"{d.strftime('%b')} {d.day}"


# ----- The rules Tim can see and change -----
# Each rule: a switch (`on`), how loud it is (`level`: fix asks twice before a
# publish, look is listed, note only shows on the shift), and its numbers.
# The starting numbers are the store's own where its schedule builds state one
# (Tim, Dec 3 2026: "all the information that we are feeding claude when
# creating the schedule each time": the hours, days, rest, shift shapes, the
# close and the leader on the floor are the laws its weekly audit checks) and
# the build's assumptions elsewhere (Tim: "go with your assumptions for now
# but then keep a list record of rules that i can see and change"). Hours for
# 14 and 15 year olds are federal law, which Texas follows (Texas Workforce
# Commission, Texas Child Labor Law); 16 and 17 have no limit on hours or
# times. The break is his own policy (break-planner.js).

def _v(k, label, typ, v, top=None):
    spec = {'k': k, 'label': label, 'type': typ, 'v': v}
    if top is not None:
        spec['top'] = top               # the most this number can be, where the type's own isn't it
    return spec


RULES = (
    {'id': 'minor_school', 'group': 'Minors', 'label': 'Ages 14 and 15, school in session', 'level': 'fix', 'on': True,
     'about': 'Federal law, which Texas follows. Ages come from the birthdays in Profiles.',
     'vals': (_v('dayHours', 'School day', 'hours', 3), _v('weekHours', 'School week', 'hours', 18),
              _v('earliest', 'Not before', 'time', 7 * 60), _v('latest', 'Off by', 'time', 19 * 60),
              _v('schoolStart', 'School starts', 'monthday', '08-12'), _v('schoolEnd', 'School ends', 'monthday', '05-28'))},
    {'id': 'minor_out', 'group': 'Minors', 'label': 'Ages 14 and 15, school out', 'level': 'fix', 'on': True,
     'about': 'Weekends, and weeks with no school.',
     'vals': (_v('dayHours', 'A day', 'hours', 8), _v('weekHours', 'A week', 'hours', 40),
              _v('summerLatest', 'Off by, June 1 to Labor Day', 'time', 21 * 60))},
    {'id': 'minor16', 'group': 'Minors', 'label': 'Ages 16 and 17, school nights', 'level': 'look', 'on': False,
     'about': 'No limit by law in Texas. Switch on for a store limit.',
     'vals': (_v('latest', 'Off by', 'time', 22 * 60),)},
    {'id': 'overtime', 'group': 'Hours', 'label': 'Hours in the week', 'level': 'look', 'on': True,
     'about': 'Paid hours, Monday to Saturday: each shift’s unpaid break comes off (the Break rule). Overtime pay starts at 40; the store’s own builds flag anyone over 45.',
     'vals': (_v('over', 'Over', 'hours', 45), _v('near', 'Heads-up from', 'hours', 44))},
    {'id': 'days', 'group': 'Hours', 'label': 'Days in the week', 'level': 'look', 'on': True,
     'about': 'A sixth day is one the builder names, never one that slips in.',
     'vals': (_v('days', 'More than', 'count', 5),)},
    {'id': 'long_shift', 'group': 'Hours', 'label': 'Long shift', 'level': 'look', 'on': True,
     'about': 'One stretch on the clock. A Truck shift that runs straight into the floor has its own number.',
     'vals': (_v('hours', 'Longer than', 'hours', 9.5), _v('truck', 'With the Truck first', 'hours', 10))},
    {'id': 'short_shift', 'group': 'Hours', 'label': 'Short shift', 'level': 'look', 'on': True, 'about': '',
     'vals': (_v('hours', 'Shorter than', 'hours', 3),)},
    {'id': 'rest', 'group': 'Hours', 'label': 'Close then open', 'level': 'look', 'on': True,
     'about': 'Time off between one day’s last shift and the next day’s first.',
     'vals': (_v('hours', 'At least', 'hours', 9),)},
    {'id': 'break', 'group': 'Hours', 'label': 'Break', 'level': 'note', 'on': True,
     'about': 'A note on the shift. Set Ups places the break on the day. Hours in the week counts hours after it; every other number here is scheduled hours, break included.',
     'vals': (_v('from', 'Shifts from', 'hours', 6), _v('minutes', 'Unpaid break', 'minutes', 30))},
    {'id': 'double', 'group': 'Hours', 'label': 'Double booked', 'level': 'fix', 'on': True,
     'about': 'Two shifts for one person that overlap.', 'vals': ()},
    {'id': 'split', 'group': 'Shift shapes', 'label': 'Split shift', 'level': 'look', 'on': True,
     'about': 'Two stretches in one day with time off between. The Truck straight into the floor is one stretch.', 'vals': ()},
    {'id': 'early_short', 'group': 'Shift shapes', 'label': 'Short morning shift', 'level': 'look', 'on': True,
     'about': 'On the floor early and gone before lunch.',
     'vals': (_v('before', 'Starts before', 'time', 9 * 60), _v('hours', 'And runs no more than', 'hours', 4.5))},
    {'id': 'lunch_out', 'group': 'Shift shapes', 'label': 'Leaving in the lunch rush', 'level': 'look', 'on': True,
     'about': 'Nobody clocks out of the floor while lunch is building.',
     'vals': (_v('from', 'From', 'time', 11 * 60 + 30), _v('to', 'Until', 'time', 13 * 60))},
    {'id': 'late_in', 'group': 'Shift shapes', 'label': 'Late clock-in', 'level': 'look', 'on': True,
     'about': 'Everyone on the floor for dinner is in before it starts.',
     'vals': (_v('after', 'Starts after', 'time', 17 * 60),)},
    {'id': 'close_out', 'group': 'Shift shapes', 'label': 'Out at close or after cleanup', 'level': 'look', 'on': True,
     'about': 'A closer leaves at close or stays for the whole cleanup, never part of it.',
     'vals': (_v('close', 'Close', 'time', 22 * 60), _v('lateClose', 'Friday and Saturday', 'time', 23 * 60),
              _v('cleanup', 'Cleanup', 'minutes', 30))},
    {'id': 'leader', 'group': 'The floor', 'label': 'Leader on the floor', 'level': 'look', 'on': True,
     'about': 'A Team Leader on each side while anyone is on it, from the open through cleanup.',
     'vals': (_v('open', 'From', 'time', 5 * 60 + 30), _v('close', 'Until', 'time', 22 * 60 + 30),
              _v('lateClose', 'Friday and Saturday', 'time', 23 * 60 + 30))},
    {'id': 'floor_foh', 'group': 'The floor', 'label': 'People on the floor: Front', 'level': 'look', 'on': True,
     'about': 'The fewest people the Front needs, every 15 minutes of the day. The Truck is not counted. The close is the one under Shift shapes.',
     'vals': (_v('open', '5:30a to 6:00a', 'count', 2), _v('six', '6:00a to 7:00a', 'count', 4), _v('seven', '7:00a to 8:00a', 'count', 6),
              _v('morning', '8:00a to 10:30a', 'count', 7), _v('morningLate', '8:00a to 10:30a, Friday and Saturday', 'count', 8),
              _v('build', '10:30a to 12:00p', 'count', 7), _v('lunch', '12:00p to 1:00p', 'count', 15), _v('afternoon', '1:00p to 5:00p', 'count', 10),
              _v('dinner', '5:00p to 8:00p', 'count', 15), _v('dinnerFri', '5:00p to 8:00p, Friday', 'count', 16),
              _v('night', '8:00p to close', 'count', 10), _v('cleanup', 'Cleanup', 'count', 6),
              _v('trainees', 'In training, counted at most', 'count', 2))},
    {'id': 'floor_boh', 'group': 'The floor', 'label': 'People on the floor: Kitchen', 'level': 'look', 'on': True,
     'about': 'The fewest people the Kitchen needs, every 15 minutes of the day, and the most it holds.',
     'vals': (_v('open', '5:30a to 6:00a', 'count', 3), _v('six', '6:00a to 7:00a', 'count', 5), _v('day', '7:00a to close', 'count', 7),
              _v('lunch', '11:30a to 1:30p', 'count', 8), _v('dinner', '5:00p to 8:00p', 'count', 8),
              _v('satMorning', '8:00a to 1:00p, Saturday', 'count', 9), _v('cleanup', 'Cleanup', 'count', 6),
              _v('most', 'Never more than', 'count', 10), _v('trainees', 'In training, counted at most', 'count', 2))},
    {'id': 'truck', 'group': 'The floor', 'label': 'Truck', 'level': 'look', 'on': True,
     'about': 'Every open day has a Truck shift.', 'vals': ()},
    {'id': 'store_hours', 'group': 'The floor', 'label': 'Store hours', 'level': 'look', 'on': True,
     'about': 'A shift that starts before the Truck or ends after cleanup.',
     'vals': (_v('earliest', 'Not before', 'time', 5 * 60), _v('latest', 'Not after', 'time', 22 * 60 + 30),
              _v('lateLatest', 'Friday and Saturday', 'time', 23 * 60 + 30))},
    {'id': 'permit', 'group': 'The floor', 'label': 'Food handler permit', 'level': 'look', 'on': True,
     'about': 'Nobody scheduled after their permit runs out. Dates come from Profiles.', 'vals': ()},
    # What a week is built from (schedule_numbers.py; Tim, Dec 4 2026: "Build the numbers first"). The store's
    # own builds hold every day to $92 of forecast sales a labour hour and aim the week at $98, counting the
    # hours set aside for senior leaders (Casey, Dec 2 2026: 160 to 180 a week, and it varies).
    {'id': 'prod', 'group': 'The numbers', 'label': 'Productivity', 'level': 'look', 'on': True,
     'about': 'Forecast sales for each labour hour: the paid hours on the schedule plus the hours set aside for senior leaders, '
              'a sixth of them a day. A day under the floor is flagged; the goal is what the week aims for.',
     'vals': (_v('goal', 'Goal, a labour hour', 'money', 98), _v('floor', 'Floor, a labour hour', 'money', 92),
              _v('senior', 'Senior leaders, a week', 'hours', 160, top=400))},
    {'id': 'sales_need', 'group': 'The numbers', 'label': 'People for the sales', 'level': 'note', 'on': True,
     'about': 'Where the forecast calls for more people than the fewest the floor allows: one more person for each '
              'of these in sales an hour. Needs the 15-minute sales on file. The starting numbers sit just over the '
              'busiest quarter hour of the store’s own build, so lower them to have sales ask for more people.',
     'vals': (_v('foh', 'Front, sales an hour for each person', 'money', 375), _v('boh', 'Kitchen, sales an hour for each person', 'money', 700))},
    {'id': 'left', 'group': 'The team', 'label': 'Someone who has left', 'level': 'fix', 'on': True,
     'about': 'No shift after a person’s last day.', 'vals': ()},
    {'id': 'team', 'group': 'The team', 'label': 'Not on the team list', 'level': 'look', 'on': True,
     'about': 'A name the hub does not know. Check the spelling.', 'vals': ()},
    # The team's requests (schedule_requests.py): what was approved in the hub is checked like any other rule.
    {'id': 'timeoff', 'group': 'Requests', 'label': 'Scheduled on approved time off', 'level': 'fix', 'on': True,
     'about': 'A shift on a day the person has time off that was approved in the hub.', 'vals': ()},
    {'id': 'avail', 'group': 'Requests', 'label': 'Outside their availability', 'level': 'look', 'on': True,
     'about': 'A shift outside the hours a person gave as their availability, once it is approved in the hub.', 'vals': ()},
    {'id': 'notice', 'group': 'Requests', 'label': 'Time off notice', 'level': 'note', 'on': True,
     'about': 'A request for time off with less notice than this is marked for whoever answers it. It is never refused.',
     'vals': (_v('days', 'Days ahead, at least', 'count', 14),)},
)
RULE_OF = {r['id']: r for r in RULES}


def clean_val(spec, raw):
    """A rule's number as typed, or Refused."""
    typ = spec['type']
    if typ == 'monthday':
        v = str(raw or '')
        if not re.fullmatch(r'\d{2}-\d{2}', v):
            raise Refused('That date isn’t one the hub can read.')
        try:
            _date(2024, int(v[:2]), int(v[3:]))
        except ValueError:
            raise Refused('That date isn’t one the hub can read.')
        return v
    if isinstance(raw, bool) or not isinstance(raw, (int, float)):
        raise Refused('That number isn’t one the hub can read.')
    if typ == 'time':
        if not 0 <= raw <= LATEST_END or int(raw) != raw:
            raise Refused('That time isn’t one the hub can read.')
        return int(raw)
    top = spec.get('top') or (120 if typ == 'minutes' else 60 if typ == 'count' else 2000 if typ == 'money' else 80)
    if not 0 <= raw <= top or (typ == 'count' and int(raw) != raw):
        raise Refused(f'Between 0 and {top}.')
    return int(raw) if int(raw) == raw else round(float(raw), 2)


def rules_now(stored):
    """The rules as they stand: the defaults with what was changed."""
    stored = stored if isinstance(stored, dict) else {}
    out = []
    for r in RULES:
        mine = stored.get(r['id']) if isinstance(stored.get(r['id']), dict) else {}
        vals = []
        for spec in r['vals']:
            v = (mine.get('vals') or {}).get(spec['k'], spec['v']) if isinstance(mine.get('vals'), dict) else spec['v']
            try:
                v = clean_val(spec, v)
            except Refused:
                v = spec['v']
            vals.append(dict(spec, v=v, default=spec['v']))
        out.append({'id': r['id'], 'group': r['group'], 'label': r['label'], 'level': r['level'], 'about': r['about'],
                    'on': bool(mine['on']) if isinstance(mine.get('on'), bool) else r['on'], 'default': r['on'], 'vals': vals})
    return out


def val_text(spec, v=None):
    v = spec['v'] if v is None else v
    if spec['type'] == 'time':
        return clock(v)
    if spec['type'] == 'hours':
        return f'{v:g} h'
    if spec['type'] == 'minutes':
        return f'{v:g} min'
    if spec['type'] == 'count':
        return f'{v:g}'
    if spec['type'] == 'money':
        return f'${v:g}'
    return f"{_date(2024, int(v[:2]), int(v[3:])).strftime('%b')} {int(v[3:])}"


# ----- The calendar the minor rules read -----

def school_day(d, vals):
    """A weekday inside the school year (holidays and breaks count as school
    until Tim gives the calendar: the stricter reading)."""
    if d.weekday() > 4:
        return False
    start, end, md = vals['schoolStart'], vals['schoolEnd'], d.strftime('%m-%d')
    return (md >= start or md <= end) if start > end else start <= md <= end


def labor_day(year):
    d = _date(year, 9, 1)
    return d + timedelta(days=(7 - d.weekday()) % 7)


def summer(d):
    return _date(d.year, 6, 1) <= d <= labor_day(d.year)


def age_on(birthday, d):
    try:
        b = _date.fromisoformat(str(birthday or ''))
    except ValueError:
        return None
    return d.year - b.year - ((d.month, d.day) < (b.month, b.day))


# ----- A shift -----

def clean_shift(d, days):
    """A shift as the page sent it, or Refused saying what's wrong."""
    if not isinstance(d, dict):
        raise Refused('That shift didn’t come through.')
    name = _text(d.get('name'), NAME_MAX)
    if not name:
        raise Refused('A shift needs a name.')
    date = _iso(d.get('date'))
    if date not in days:
        raise Refused(f'{name}: that day isn’t in this week (the store is closed on Sunday).')
    side = d.get('side')
    if side not in SIDES:
        raise Refused(f'{name}: Front, Kitchen, Truck or Office?')
    start, end = d.get('start'), d.get('end')
    if any(isinstance(x, bool) or not isinstance(x, int) for x in (start, end)):
        raise Refused(f'{name}: the times didn’t come through.')
    if not 0 <= start < 24 * 60 or not start < end <= LATEST_END:
        raise Refused(f'{name}: the shift ends before it starts.')
    if not MIN_SHIFT <= end - start <= MAX_SHIFT:
        raise Refused(f'{name}: a shift is 15 minutes to 16 hours.')
    out = {'date': date, 'name': name, 'side': side, 'start': start, 'end': end}
    if d.get('leader') is True and side in FLOOR:
        out['leader'] = True
    if d.get('training') is True and side in FLOOR:
        out['training'] = True
    note = _text(d.get('note'), NOTE_MAX)
    if note:
        out['note'] = note
    return out


def _valid(sid, s, days):
    return (isinstance(s, dict) and isinstance(s.get('name'), str) and s.get('date') in days and s.get('side') in SIDES
            and isinstance(s.get('start'), int) and isinstance(s.get('end'), int) and s['start'] < s['end'])


def shifts_of(tree, days):
    """{id: shift} from what's stored, anything unreadable left out."""
    out = {}
    for sid, s in (tree or {}).items() if isinstance(tree, dict) else ():
        if _valid(sid, s, days):
            out[sid] = dict(s, id=sid)
    return out


def _order(s):
    return (s['date'], s['start'], s['end'], key(s['name']), s['id'])


def _union(spans):
    """Overlapping or touching (start, end) pairs merged, in order."""
    out = []
    for a, b in sorted(spans):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return out


def minutes_of(shifts):
    return sum(b - a for a, b in _union((s['start'], s['end']) for s in shifts))


def paid_minutes(shifts, brk):
    """One person's hours in a week as Hours in the week counts them: a
    stretch two shifts share counted once, and each shift's unpaid break
    off (`brk` is the Break rule's numbers, None while it is switched off)."""
    by_day = {}
    for s in shifts:
        by_day.setdefault(s['date'], []).append(s)
    total = sum(minutes_of(ss) for ss in by_day.values())
    return total - sum(brk['minutes'] for s in shifts if s['end'] - s['start'] >= brk['from'] * 60) if brk else total


def avail_words(d):
    """A day of someone's availability in a flag's words."""
    if not isinstance(d, dict) or d.get('kind') == 'any':
        return 'any time'
    if d.get('kind') == 'none':
        return 'not available'
    a, b = d.get('from') or 0, d.get('to') or LATEST_END
    if a <= AVAIL_OPEN:
        return f'until {clock(b)}'
    return f'from {clock(a)}' if b >= AVAIL_CLOSE else f'{clock(a)} to {clock(b)}'


# ----- The team as the rules see it -----

class Team:
    """Who each scheduled name is: their role, birthday, permit and last day,
    matched the hub's one way (pea_mine.match_name), never a guess."""

    def __init__(self, people=None, profiles=None, departed=None):
        self.people = [p for p in (people or []) if isinstance(p, dict) and p.get('name')]
        self.names = [p['name'] for p in self.people]
        self.role = {key(p['name']): p.get('role') or '' for p in self.people}
        self.profiles = {}
        for rec in (profiles or {}).values() if isinstance(profiles, dict) else ():
            if isinstance(rec, dict) and rec.get('name'):
                self.profiles[key(rec['name'])] = rec
        self.left = {}
        for rec in (departed or {}).values() if isinstance(departed, dict) else ():
            if isinstance(rec, dict) and rec.get('name'):
                self.left[key(rec['name'])] = rec.get('lastDay') or ''
        self._memo = {}

    def _find(self, name, pool):
        k = key(name)
        if k in pool:
            return k
        hit = pea_mine.match_name(name, [n for n in pool.values()], {}) if pool else None
        return key(hit) if hit else None

    def info(self, name):
        k = key(name)
        if k not in self._memo:
            on_team = self._find(name, {key(n): n for n in self.names})
            prof = self._find(name, {pk: rec['name'] for pk, rec in self.profiles.items()})
            gone = self._find(name, {lk: lk for lk in self.left})
            rec = self.profiles.get(prof) or {}
            self._memo[k] = {'known': bool(on_team), 'key': on_team or k, 'role': self.role.get(on_team, ''),
                             'birthday': rec.get('birthday') or '', 'permit': rec.get('permitExpires') or '',
                             'left': gone is not None and bool(self.left.get(gone) or not on_team),
                             'lastDay': self.left.get(gone, '') if gone is not None else ''}
        return self._memo[k]


# ----- The floors -----
FLOOR_FROM = 5 * 60 + 30           # the first slot the floors count
SLOT = 15


def floor_need(side, v, weekday, t, close, cleanup):
    """The fewest people a side needs in the 15 minutes from `t` (the store's
    own floors, Dec 2026: the numbers are the rule's, the windows are here)."""
    if t >= close:
        return v['cleanup'] if t < close + cleanup else 0
    if t < 6 * 60:
        return v['open']
    if t < 7 * 60:
        return v['six']
    if side == 'foh':
        if t < 8 * 60:
            return v['seven']
        if t < 10 * 60 + 30:
            return v['morningLate'] if weekday in (4, 5) else v['morning']
        if t < 12 * 60:
            return v['build']
        if t < 13 * 60:
            return v['lunch']
        if t < 17 * 60:
            return v['afternoon']
        if t < 20 * 60:
            return v['dinnerFri'] if weekday == 4 else v['dinner']
        return v['night']
    need = v['day']
    if 11 * 60 + 30 <= t < 13 * 60 + 30:
        need = max(need, v['lunch'])
    if 17 * 60 <= t < 20 * 60:
        need = max(need, v['dinner'])
    if weekday == 5 and 8 * 60 <= t < 13 * 60:
        need = max(need, v['satMorning'])
    return need


def on_count(on_side, t, trainees):
    """The people a side has on for the whole 15 minutes from `t`. A person
    is one body however many shifts overlap; people in training count up to
    `trainees`."""
    here = [s for s in on_side if s['start'] <= t and s['end'] >= t + SLOT]
    staff = len({key(s['name']) for s in here if not s.get('training')})
    new = len({key(s['name']) for s in here if s.get('training')})
    return staff + min(new, trainees)


def floor_gaps(on_side, v, weekday, close, cleanup, side):
    """Where a side's day sits under its floor, and over its most:
    ([[from, to, on, needed]], [[from, to, on, most]]), stretches of 15-minute
    slots with the same count."""
    short, over = [], []
    for t in range(FLOOR_FROM, close + cleanup, SLOT):
        n, need = on_count(on_side, t, v['trainees']), floor_need(side, v, weekday, t, close, cleanup)
        for out, limit, off in ((short, need, n < need), (over, v.get('most'), 'most' in v and t < close and n > v['most'])):
            if off:
                if out and out[-1][1] == t and out[-1][2:] == [n, limit]:
                    out[-1][1] = t + SLOT
                else:
                    out.append([t, t + SLOT, n, limit])
    return short, over


# ----- The rules check -----

def check(shifts, monday, rules, team, asks=None, numbers=None):
    """What the rules flag in a week's shifts: [{id, rule, label, level, name,
    date, side, shifts: [ids], tag, title, text}], what must be fixed first.
    A side with no leader also carries `gaps`, the stretches as minutes.
    `asks` is what the team asked for and had approved (schedule_requests.py):
    {'off': {team name's key: [(first day, last day)]}, 'avail': {key: {mon: {kind, from, to}}}}.
    `numbers` is the week worked out against its sales (schedule_numbers.work):
    what it flags is listed with the rest."""
    asks = asks or {}
    days = week_days(monday)
    on = {r['id']: {v['k']: v['v'] for v in r['vals']} for r in rules if r['on']}
    every_rule = {r['id']: {v['k']: v['v'] for v in r['vals']} for r in rules}
    label = {r['id']: r['label'] for r in rules}
    level = {r['id']: r['level'] for r in rules}
    flags = []

    def flag(rule, name, date, title, text, ids=(), tag='', side='', lvl=None, **more):
        flags.append(dict({'id': f"{rule}|{key(name)}|{date}|{side}", 'rule': rule, 'label': label[rule], 'level': lvl or level[rule],
                           'name': name, 'date': date, 'side': side, 'shifts': list(ids), 'tag': tag, 'title': title, 'text': text}, **more))

    people = {}
    for s in sorted(shifts, key=_order):
        people.setdefault(key(s['name']), {'name': s['name'], 'days': {}})['days'].setdefault(s['date'], []).append(s)

    school_vals = dict({v['k']: v['v'] for v in RULE_OF['minor_school']['vals']}, **on.get('minor_school', {}))
    dates = {d: _date.fromisoformat(d) for d in days}
    school_week = any(school_day(dates[d], school_vals) for d in days)

    for k, p in people.items():
        name, first = p['name'], p['name'].split(' ')[0]
        info = team.info(name)
        every = [s for d in days for s in p['days'].get(d, [])]

        if 'double' in on:
            for d, ss in p['days'].items():
                clash = [(a, b) for i, a in enumerate(ss) for b in ss[i + 1:] if a['start'] < b['end'] and b['start'] < a['end']]
                if clash:
                    a, b = clash[0]
                    flag('double', name, d, f"{name} · {day_name(d)}", f"Two shifts overlap: {span(a)} and {span(b)}.",
                         sorted({x['id'] for pair in clash for x in pair}), 'Overlaps')

        # One stretch on the clock: shifts that touch or overlap, so the Truck straight into the floor is one.
        stretches = {d: [(a, b, [s for s in ss if a <= s['start'] and s['end'] <= b]) for a, b in _union((s['start'], s['end']) for s in ss)]
                     for d, ss in p['days'].items()}
        on_floor = lambda hit: any(s['side'] in FLOOR for s in hit)

        if 'overtime' in on:
            # Paid hours, so each shift's unpaid break comes off first (Dec 3 2026: the store's
            # 9.5 h shifts are 9 h paid, and every one of them read as half an hour over).
            over, near = on['overtime']['over'] * 60, on['overtime']['near'] * 60
            brk = on.get('break')
            worked = paid_minutes(every, brk)
            said = f"{hours_text(worked)} after breaks" if brk else f"{hours_text(worked)} scheduled"
            if worked > over:
                flag('overtime', name, '', f"{name} · the week", f"{said}, {hours_text(worked - over)} over {on['overtime']['over']:g}.",
                     tag=f"Over {on['overtime']['over']:g} h")
            elif worked >= near and near <= over:
                flag('overtime', name, '', f"{name} · the week", f"{said}, close to {on['overtime']['over']:g}.",
                     tag=f"Near {on['overtime']['over']:g} h", lvl='note')

        if 'days' in on and len(p['days']) > on['days']['days']:
            flag('days', name, '', f"{name} · the week", f"{len(p['days'])} days this week. More than {on['days']['days']:g}.",
                 [s['id'] for s in every], f"{len(p['days'])} days")

        if 'long_shift' in on:
            for d, runs in stretches.items():
                for a, b, hit in runs:
                    trucked = any(s['side'] == 'truck' for s in hit) and on_floor(hit)
                    cap = on['long_shift']['truck' if trucked else 'hours']
                    if b - a > cap * 60:
                        flag('long_shift', name, d, f"{name} · {day_name(d)} {clock(a)}–{clock(b)}",
                             f"{hours_text(b - a)} in one stretch. Longer than {cap:g} h{' with the Truck' if trucked else ''}.",
                             [s['id'] for s in hit], hours_text(b - a))

        if 'short_shift' in on:
            for d, runs in stretches.items():
                for a, b, hit in runs:
                    if b - a < on['short_shift']['hours'] * 60:
                        flag('short_shift', name, d, f"{name} · {day_name(d)} {clock(a)}–{clock(b)}",
                             f"{hours_text(b - a)}. Shorter than {on['short_shift']['hours']:g} h.", [s['id'] for s in hit], hours_text(b - a))

        if 'split' in on:
            for d, runs in stretches.items():
                if len(runs) > 1:
                    flag('split', name, d, f"{name} · {day_name(d)}",
                         'Two stretches in one day: ' + ' and '.join(f'{clock(a)}–{clock(b)}' for a, b, _ in runs) + '.',
                         [s['id'] for s in p['days'][d]], 'Split')

        # The shapes of a floor shift (the Truck and the office keep their own hours).
        for d, runs in stretches.items():
            late_day = dates[d].weekday() in (4, 5)
            for a, b, hit in runs:
                if not on_floor(hit):
                    continue
                ids, what = [s['id'] for s in hit], f"{name} · {day_name(d)} {clock(a)}–{clock(b)}"
                if 'early_short' in on and a < on['early_short']['before'] and b - a <= on['early_short']['hours'] * 60:
                    flag('early_short', name, d, what, f"Starts before {clock(on['early_short']['before'])} and runs {hours_text(b - a)}: "
                         f"{on['early_short']['hours']:g} h or less.", ids, 'Short morning')
                if 'lunch_out' in on and on['lunch_out']['from'] <= b < on['lunch_out']['to']:
                    flag('lunch_out', name, d, what, f"Off at {clock(b)}, between {clock(on['lunch_out']['from'])} and {clock(on['lunch_out']['to'])}.",
                         ids, f'Off at {clock(b)}')
                if 'late_in' in on and a > on['late_in']['after']:
                    flag('late_in', name, d, what, f"In at {clock(a)}, after {clock(on['late_in']['after'])}.", ids, f'In at {clock(a)}')
                if 'close_out' in on:
                    close = on['close_out']['lateClose' if late_day else 'close']
                    if close < b < close + on['close_out']['cleanup']:
                        flag('close_out', name, d, what, f"Off at {clock(b)}: after the {clock(close)} close and before cleanup ends at "
                             f"{clock(close + on['close_out']['cleanup'])}.", ids, f'Off at {clock(b)}')

        if 'rest' in on:
            need = on['rest']['hours'] * 60
            for d, nxt in zip(days, days[1:]):
                if d in p['days'] and nxt in p['days']:
                    last, first_next = max(p['days'][d], key=lambda s: s['end']), min(p['days'][nxt], key=lambda s: s['start'])
                    gap = 24 * 60 - last['end'] + first_next['start']
                    if gap < need:
                        flag('rest', name, d, f"{name} · {day_name(d)} into {day_name(nxt)}",
                             f"Off at {clock(last['end'])}, back at {clock(first_next['start'])}: {hours_text(gap)} between.",
                             [last['id'], first_next['id']], f'{hours_text(gap)} between')

        if 'store_hours' in on:
            v = on['store_hours']
            for s in every:
                late = v['lateLatest'] if dates[s['date']].weekday() in (4, 5) else v['latest']
                if s['start'] < v['earliest']:
                    flag('store_hours', name, s['date'], f"{name} · {day_name(s['date'])} {span(s)}",
                         f"Starts before {clock(v['earliest'])}.", [s['id']], f"Before {clock(v['earliest'])}")
                elif s['end'] > late:
                    flag('store_hours', name, s['date'], f"{name} · {day_name(s['date'])} {span(s)}",
                         f"Ends after {clock(late)}.", [s['id']], f'After {clock(late)}')

        if 'left' in on and info['left']:
            after = [s for s in every if not info['lastDay'] or s['date'] > info['lastDay']]
            if after:
                when = f"Their last day was {_short(info['lastDay'])}." if info['lastDay'] else 'They are logged as having left.'
                flag('left', name, after[0]['date'], f"{name} · {day_name(after[0]['date'])}", f"{when} {len(after)} {'shift' if len(after) == 1 else 'shifts'} after it.",
                     [s['id'] for s in after], 'Has left')
        elif 'team' in on and team.names and not info['known'] and every:      # an unread team list flags nobody
            flag('team', name, '', f"{name} · the week", 'Not on the team list. Check the spelling, or add them to the team first.',
                 [s['id'] for s in every], 'Not on the team')

        if 'timeoff' in on:
            for a, b in (asks.get('off') or {}).get(info['key'], ()):
                for d, ss in p['days'].items():
                    if a <= d <= b:
                        flag('timeoff', name, d, f"{name} · {day_name(d)} {span(ss[0])}",
                             f"{first} has approved time off {_short(a)}{'' if a == b else ' to ' + _short(b)}.", [s['id'] for s in ss], 'Time off')
        if 'avail' in on:
            mine = (asks.get('avail') or {}).get(info['key'])
            for d, ss in p['days'].items() if mine else ():
                day = mine.get(DAY_KEYS[dates[d].weekday()])
                if not isinstance(day, dict) or day.get('kind') == 'any':
                    continue
                lo, hi = (day.get('from') or 0, day.get('to') or LATEST_END) if day.get('kind') == 'part' else (0, 0)
                lo, hi = (0 if lo <= AVAIL_OPEN else lo), (LATEST_END if hi >= AVAIL_CLOSE else hi)
                out = [s for s in ss if s['side'] != 'office' and (s['start'] < lo or s['end'] > hi)]
                if out:
                    flag('avail', name, d, f"{name} · {day_name(d)} {span(out[0])}",
                         f"{first}’s availability on {_date.fromisoformat(d).strftime('%A')}s: {avail_words(day)}.", [s['id'] for s in out], 'Availability')

        if 'permit' in on and info['permit']:
            after = [s for s in every if s['date'] > info['permit']]
            if after:
                flag('permit', name, after[0]['date'], f"{name} · {day_name(after[0]['date'])}",
                     f"Food handler permit ran out {_short(info['permit'])}.", [s['id'] for s in after], 'Permit')

        # Minors, by their age on the day of each shift.
        ages = {d: age_on(info['birthday'], dates[d]) for d in p['days']} if info['birthday'] else {}
        young = {d: a for d, a in ages.items() if a is not None and a < 16}
        if young and ('minor_school' in on or 'minor_out' in on):
            age = max(young.values())
            who = f"{first} is {age}."
            out_vals = dict({v['k']: v['v'] for v in RULE_OF['minor_out']['vals']}, **on.get('minor_out', {}))
            if min(young.values()) < 14:
                d = min(young)
                flag('minor_school' if 'minor_school' in on else 'minor_out', name, d, f"{name} · {day_name(d)}",
                     f"{first} is under 14 on this day and can’t be scheduled.", [s['id'] for s in p['days'][d]], 'Under 14', lvl='fix')
            for d in young:
                ss, day = p['days'][d], dates[d]
                in_school_week = school_week and 'minor_school' in on
                rule = 'minor_school' if in_school_week else 'minor_out'
                if rule not in on:
                    continue
                latest = out_vals['summerLatest'] if summer(day) else school_vals['latest']
                for s in ss:
                    when = 'from June 1 to Labor Day' if summer(day) else 'while school is in session' if in_school_week else 'outside the summer'
                    if s['end'] > latest:
                        flag(rule, name, d, f"{name} · {day_name(d)} {span(s)}", f"{who} Ages 14 and 15 are off by {clock(latest)} {when}.",
                             [s['id']], f'Past {clock(latest)}')
                    elif s['start'] < school_vals['earliest']:
                        flag(rule, name, d, f"{name} · {day_name(d)} {span(s)}", f"{who} Ages 14 and 15 start no earlier than {clock(school_vals['earliest'])}.",
                             [s['id']], f"Before {clock(school_vals['earliest'])}")
                is_school_day = in_school_week and school_day(day, school_vals)
                cap = (school_vals['dayHours'] if is_school_day else out_vals['dayHours']) * 60
                if (is_school_day or 'minor_out' in on) and minutes_of(ss) > cap:
                    flag('minor_school' if is_school_day else 'minor_out', name, d, f"{name} · {day_name(d)}",
                         f"{who} {hours_text(minutes_of(ss))} on {'a school day' if is_school_day else 'this day'}. The limit is {hours_text(cap)}.",
                         [s['id'] for s in ss], f'Over {hours_text(cap)}')
            minor_min = sum(minutes_of(p['days'][d]) for d in young)
            if school_week and 'minor_school' in on:
                if minor_min > school_vals['weekHours'] * 60:
                    flag('minor_school', name, '', f"{name} · the week",
                         f"{who} {hours_text(minor_min)} scheduled. The limit in a school week is {school_vals['weekHours']:g} h.", tag='Over the week')
            elif 'minor_out' in on and minor_min > out_vals['weekHours'] * 60:
                flag('minor_out', name, '', f"{name} · the week",
                     f"{who} {hours_text(minor_min)} scheduled. The limit in a week is {out_vals['weekHours']:g} h.", tag='Over the week')
        if 'minor16' in on:
            for d, a in ages.items():
                nxt = dates[d] + timedelta(days=1)
                if a in (16, 17) and school_day(nxt, school_vals):
                    for s in p['days'][d]:
                        if s['end'] > on['minor16']['latest']:
                            flag('minor16', name, d, f"{name} · {day_name(d)} {span(s)}",
                                 f"{first} is {a}. Ends after {clock(on['minor16']['latest'])} before a school day.", [s['id']], f"Past {clock(on['minor16']['latest'])}")

    by_day = {d: [s for s in shifts if s['date'] == d] for d in days}
    if 'leader' in on:
        for d in days:
            opens, closes = on['leader']['open'], on['leader']['lateClose' if dates[d].weekday() in (4, 5) else 'close']
            for side in FLOOR:
                on_side = [s for s in by_day[d] if s['side'] == side]
                if not on_side:
                    continue
                # only while the side has someone on: a kitchen that starts at 6:00a has no gap at 5:30a
                lo, hi = max(opens, min(s['start'] for s in on_side)), min(closes, max(s['end'] for s in on_side))
                gaps, at = [], lo
                for a, b in _union((max(s['start'], lo), min(s['end'], hi)) for s in on_side if s.get('leader') and s['end'] > lo and s['start'] < hi):
                    if a - at >= MIN_SHIFT:
                        gaps.append((at, a))
                    at = max(at, b)
                if hi - at >= MIN_SHIFT:
                    gaps.append((at, hi))
                if gaps:
                    text = ' and '.join(f'from {clock(a)} to {clock(b)}' for a, b in gaps)
                    flag('leader', '', d, f"{day_name(d)} · {SIDE_LABEL[side]}", f"No Team Leader on {text}.", side=side, tag='No leader',
                         gaps=[list(g) for g in gaps])
    closing = dict({v['k']: v['v'] for v in RULE_OF['close_out']['vals']}, **every_rule.get('close_out', {}))
    for side in FLOOR:
        rule = f'floor_{side}'
        if rule not in on:
            continue
        for d in days:
            on_side = [s for s in by_day[d] if s['side'] == side]
            if not on_side:
                continue                                    # a side nobody is on yet isn't a floor to miss
            close = closing['lateClose' if dates[d].weekday() in (4, 5) else 'close']
            short, over = floor_gaps(on_side, on[rule], dates[d].weekday(), close, closing['cleanup'], side)
            if not short and not over:
                continue
            said = lambda rows: '; '.join(f'{clock(a)}–{clock(b)} {n} of {need}' for a, b, n, need in rows[:6]) + \
                (f'; and {len(rows) - 6} more' if len(rows) > 6 else '')
            missing = sum((b - a) * (need - n) for a, b, n, need in short)
            parts = []
            if short:
                parts.append(f"Short by {missing / 60:g} person-hours: {said(short)}.")
            if over:
                parts.append(f"More than {on[rule]['most']:g} on: {'; '.join(f'{clock(a)}–{clock(b)} {n}' for a, b, n, _ in over[:6])}.")
            flag(rule, '', d, f"{day_name(d)} · {SIDE_LABEL[side]}", ' '.join(parts), side=side,
                 tag=f'{hours_text(missing)} short' if short else f"Over {on[rule]['most']:g}", short=short, over=over, missing=missing)
    if 'truck' in on:
        for d in days:
            if by_day[d] and not any(s['side'] == 'truck' for s in by_day[d]):
                flag('truck', '', d, day_name(d), 'No Truck shift on the schedule.', tag='No truck')

    for f in (numbers or {}).get('flags') or ():
        if f['rule'] in on:
            flag(**f)

    rank = {lv: i for i, lv in enumerate(LEVELS)}
    flags.sort(key=lambda f: (rank[f['level']], f['date'] or days[0], f['name'], f['rule']))
    return flags


# ----- The roster Set Ups reads -----

def roster_days(shifts, days):
    """The week as the roster import hands it to Set Ups: for each day, the
    people on each side with their hours, split-shift blocks kept apart, and
    who has the Truck and the office shifts."""
    out = {d: {'foh': [], 'boh': [], 'truck': [], 'admin': []} for d in days}
    groups = {}
    for s in sorted(shifts, key=_order):
        groups.setdefault((s['date'], s['side'], key(s['name'])), []).append(s)
    for (d, side, _k), ss in groups.items():
        blocks = _union((s['start'], s['end']) for s in ss)
        entry = {'name': ss[0]['name'], 'start': clock(blocks[0][0]), 'end': clock(blocks[-1][1])}
        if side in FLOOR:
            if len(blocks) > 1:
                entry['blocks'] = [{'start': clock(a), 'end': clock(b)} for a, b in blocks]
            if any(s.get('leader') for s in ss):
                entry['leader'] = True
            if any(s.get('training') for s in ss):
                entry['training'] = True
        out[d]['admin' if side == 'office' else side].append((blocks[0][0], key(entry['name']), entry))
    return {d: {side: [e for _a, _n, e in sorted(rows, key=lambda r: r[:2])] for side, rows in sides.items()} for d, sides in out.items()}


def changes(draft, live):
    """What differs between the draft and what's published."""
    out = []
    same = ('date', 'name', 'side', 'start', 'end', 'leader', 'training')
    for sid, s in draft.items():
        was = live.get(sid)
        if not was:
            out.append({'kind': 'add', 'name': s['name'], 'date': s['date'], 'now': span(s)})
        elif any(s.get(f) != was.get(f) for f in same):
            c = {'kind': 'change', 'name': s['name'], 'date': s['date'], 'now': span(s),
                 'was': span(was) if (was['date'], was['start'], was['end']) != (s['date'], s['start'], s['end']) else ''}
            if was['date'] != s['date']:
                c['wasDate'] = was['date']                  # moved to another day
            if key(was['name']) != key(s['name']):
                c['wasName'] = was['name']                  # handed to someone else
            out.append(c)
    for sid, s in live.items():
        if sid not in draft:
            out.append({'kind': 'remove', 'name': s['name'], 'date': s['date'], 'was': span(s)})
    out.sort(key=lambda c: (c['date'], key(c['name'])))
    return out


def totals(shifts):
    by_side = {side: 0 for side in SIDES}
    for s in shifts:
        by_side[s['side']] += s['end'] - s['start']
    return {'minutes': sum(by_side.values()), 'foh': by_side['foh'], 'boh': by_side['boh'], 'other': by_side['truck'] + by_side['office'],
            'people': len({key(s['name']) for s in shifts}), 'shifts': len(shifts),
            'training': len({key(s['name']) for s in shifts if s.get('training')})}


# ----- Keeping it -----

def _put(tree, path, value):
    """Firebase's multi-path update, on the copy kept in memory."""
    parts = path.split('/')
    node = tree
    for part in parts[:-1]:
        nxt = node.get(part)
        if not isinstance(nxt, dict):
            nxt = node[part] = {}
        node = nxt
    if value is None:
        node.pop(parts[-1], None)
    else:
        node[parts[-1]] = value


class Store:
    """Weeks, rules and matched names, read from Firebase when asked for and
    kept in memory; another server's writes are picked up every SYNC_SECONDS."""
    SYNC_SECONDS = 45

    def __init__(self, ref):
        self.ref = ref
        self.lock = threading.RLock()
        self.reset()

    def reset(self):
        self.weeks, self.read_at, self.small, self.small_at, self.last_at = {}, {}, None, 0, 0

    def _get(self, path):
        try:
            return self.ref(f'{ROOT}/{path}').get()
        except Exception as e:
            print(f'[SCHEDULE] {path.split("/")[0]} not read: {type(e).__name__}')
            raise Unavailable()

    def week(self, monday, force=False):
        """A week's draft, live copy and meta. Once it is in memory a look
        every SYNC_SECONDS reads only its meta, and the whole week again only
        when that says another server changed it (every change stamps it):
        the team's Schedule page asks for four weeks at a time."""
        with self.lock:
            have = monday in self.weeks
            if not force and have and time.time() - self.read_at.get(monday, 0) <= self.SYNC_SECONDS:
                return self.weeks[monday]
            mark = lambda m: tuple((m or {}).get(k) for k in ('changedAt', 'publishedAt', 'numbersAt')) if isinstance(m, dict) or m is None else None
            try:
                if have and not force and mark(self._get(f'weeks/{monday}/meta')) == mark(self.weeks[monday].get('meta')):
                    self.read_at[monday] = time.time()
                    return self.weeks[monday]
                raw = self._get(f'weeks/{monday}')
            except Unavailable:
                if not have:
                    raise
                return self.weeks[monday]
            self.weeks[monday] = raw if isinstance(raw, dict) else {}
            self.read_at[monday] = time.time()
            return self.weeks[monday]

    def write(self, monday, updates):
        """Only the keys named, so shifts someone else is changing stay."""
        if not updates:
            return
        with self.lock:
            try:
                self.ref(f'{ROOT}/weeks/{monday}').update(updates)
            except Exception as e:
                print(f'[SCHEDULE] week not written: {type(e).__name__}')
                raise Unavailable()
            tree = self.weeks.setdefault(monday, {})
            for path, value in updates.items():
                _put(tree, path, value)

    def rest(self, force=False):
        """{rules, rulesLog, names, log}: small, and read together."""
        with self.lock:
            if force or self.small is None or time.time() - self.small_at > self.SYNC_SECONDS:
                try:
                    got = {k: self._get(k) for k in ('rules', 'rulesLog', 'names')}
                except Unavailable:
                    if self.small is None:
                        raise
                    return self.small
                self.small = {k: v if isinstance(v, dict) else {} for k, v in got.items()}
                self.small_at = time.time()
            return self.small

    def put(self, path, value):
        with self.lock:
            try:
                self.ref(f'{ROOT}/{path}').set(value)
            except Exception as e:
                print(f'[SCHEDULE] {path.split("/")[0]} not written: {type(e).__name__}')
                raise Unavailable()
            if self.small is not None and path.split('/')[0] in self.small:
                _put(self.small, path, value)

    def next_id(self):
        at = max(int(time.time() * 1000), self.last_at + 1)
        self.last_at = at
        return at, f'{at:013d}-{secrets.token_hex(3)}'


def new_shift_id():
    return 's' + secrets.token_hex(6)


def register(app, me, ref, today, people=None, profiles=None, departed=None):
    """Add /api/schedule to the app. `me()` is the signed-in person ({id,
    name, role}) or None; `ref(path)` a Firebase reference; `today()` the
    store's date; `people()` the team ([{name, role}]); `profiles()` the
    Profiles records ({key: {name, birthday, permitExpires}}); `departed()`
    who has left ({key: {name, lastDay}})."""
    store = Store(ref)
    app.extensions['schedule_store'] = store
    team_memo = {'at': 0, 'team': None}
    hooks = {'asks': None, 'waiting': None,       # the team's requests, once schedule_requests.py is registered
             'numbers': None}                     # the week against its sales, once schedule_numbers.py is

    def who():
        p = me()
        if not p:
            raise Refused('Sign in to open the Schedule Builder.', 401)
        if p['role'] not in BUILDERS:
            raise Refused('The Schedule Builder is for directors and the Admin Team.', 403)
        return p

    def the_team(force=False):
        """The team list, birthdays, permits and who has left: read together
        and kept two minutes, so a tap on a shift doesn't read them again."""
        if force or team_memo['team'] is None or time.time() - team_memo['at'] > 120:
            def got(fn, kind):
                try:
                    return fn() if fn else None
                except Exception as e:
                    print(f'[SCHEDULE] {kind} not read: {type(e).__name__}')
                    return None
            team_memo['team'] = Team(got(people, 'team'), got(profiles, 'profiles'), got(departed, 'departures'))
            team_memo['at'] = time.time()
        return team_memo['team']
    app.extensions['schedule_team_reset'] = lambda: team_memo.update(at=0, team=None)

    def the_week(raw):
        monday = _iso(raw)
        if not monday or monday_of(monday) != monday:
            raise Refused('That week isn’t one the hub can read.')
        now = _date.fromisoformat(monday_of(today()))
        off = (_date.fromisoformat(monday) - now).days // 7
        if not -WEEKS_BACK <= off <= WEEKS_AHEAD:
            raise Refused('That week is too far from this one.')
        return monday

    def view(monday, p, force=False):
        days = week_days(monday)
        tree = store.week(monday, force)
        draft, live = shifts_of(tree.get('draft'), days), shifts_of(tree.get('live'), days)
        meta = tree.get('meta') if isinstance(tree.get('meta'), dict) else {}
        small = store.rest()
        rules = rules_now(small['rules'])
        team = the_team()
        shifts = sorted(draft.values(), key=_order)
        nums = numbers(shifts, monday, rules, tree)
        flags = check(shifts, monday, rules, team, asked(), nums)
        diff = changes(draft, live) if meta.get('publishedAt') else []
        status = 'none' if not draft and not meta.get('publishedAt') else 'draft' if not meta.get('publishedAt') else 'changed' if diff else 'published'
        prior = (_date.fromisoformat(monday) - timedelta(days=7)).isoformat()
        try:
            before = store.week(prior)
            last = shifts_of(before.get('live') or before.get('draft'), week_days(prior))
        except Unavailable:
            last = {}
        tot = totals(shifts)
        tot['lastWeek'] = sum(s['end'] - s['start'] for s in last.values()) if last else None
        brk = next(r for r in rules if r['id'] == 'break')
        return {
            'week': monday, 'today': today(), 'status': status,
            'days': [{'iso': d, 'name': DAY_NAMES[i], 'label': _short(d)} for i, d in enumerate(days)],
            'shifts': shifts, 'flags': flags,
            'counts': {lv: sum(1 for f in flags if f['level'] == lv) for lv in LEVELS},
            'changes': diff, 'totals': tot,
            'meta': {k: meta.get(k) for k in ('publishedAt', 'publishedBy', 'changedAt', 'changedBy', 'source') if meta.get(k)},
            'people': [{'name': x['name'], 'role': x.get('role') or ''} for x in team.people],
            'roles': {key(s['name']): team.info(s['name'])['role'] for s in shifts},
            'names': {k: v.get('to') for k, v in small['names'].items() if isinstance(v, dict) and v.get('to')},
            'roster': {'days': roster_days(live.values(), days)} if meta.get('publishedAt') else None,
            'breakRule': {'from': brk['vals'][0]['v'], 'minutes': brk['vals'][1]['v']} if brk['on'] else None,
            'may': {'rules': p['role'] in RULE_OWNERS},
            'requests': waiting(),
            'numbers': nums['view'] if nums else None,
        }

    def asked():
        """Approved time off and availability, for the rules; nothing while they can't be read."""
        try:
            return hooks['asks']() if hooks['asks'] else None
        except Unavailable:
            return None

    def waiting():
        try:
            return hooks['waiting']() if hooks['waiting'] else None
        except Unavailable:
            return None

    def numbers(shifts, monday, rules, tree):
        """The week against its sales (schedule_numbers.py); nothing while the sales can't be read."""
        try:
            return hooks['numbers'](shifts, monday, rules, tree) if hooks['numbers'] else None
        except Unavailable:
            return None

    def stamp(p):
        return {'meta/changedAt': int(time.time() * 1000), 'meta/changedBy': p['name']}

    @app.after_request
    def _schedule_never_cached(resp):
        if request.path.startswith('/api/schedule'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _schedule_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _schedule_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Nothing was changed; try again.'}), 503

    def body():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        return request.get_json(silent=True) or {}

    @app.route('/api/schedule/week')
    def schedule_week():
        p = who()
        monday = the_week(request.args.get('week') or monday_of(today()))
        return jsonify(view(monday, p, force=request.args.get('fresh') == '1'))

    @app.route('/api/schedule/shifts', methods=['POST'])
    def schedule_shifts():
        p = who()
        b = body()
        monday = the_week(b.get('week'))
        days = week_days(monday)
        ops = b.get('ops')
        if not isinstance(ops, list) or len(ops) > MAX_OPS or not (ops or b.get('replace') is True):
            raise Refused('No changes came through.')
        with store.lock:
            tree = store.week(monday, force=True)
            draft = shifts_of(tree.get('draft'), days)
            updates = {}
            if b.get('replace') is True:
                for sid in draft:
                    updates[f'draft/{sid}'] = None
            for op in ops:
                if not isinstance(op, dict):
                    raise Refused('A change didn’t come through.')
                if op.get('op') == 'del':
                    sid = str(op.get('id') or '')
                    if ID_RE.match(sid):
                        updates[f'draft/{sid}'] = None
                    continue
                if op.get('op') != 'set':
                    raise Refused('Unknown change.')
                shift = clean_shift(op.get('shift'), days)
                sid = str((op.get('shift') or {}).get('id') or '')
                if not ID_RE.match(sid):
                    sid = new_shift_id()
                shift.update(by=p['name'], at=int(time.time() * 1000))
                updates[f'draft/{sid}'] = shift
            updates.update(stamp(p))
            source = _text(b.get('source'), 120)
            if source:
                updates['meta/source'] = source
            store.write(monday, updates)
            names = b.get('names')
            if isinstance(names, dict):
                for frm, to in list(names.items())[:200]:
                    frm, to = _text(frm, NAME_MAX), _text(to, NAME_MAX)
                    if frm and to and key(frm) != key(to):
                        nk = re.sub(r'[^a-z0-9]+', '-', key(frm)).strip('-')[:60]
                        if nk:
                            store.put(f'names/{nk}', {'from': frm, 'to': to, 'by': p['name'], 'at': int(time.time() * 1000)})
            return jsonify(dict(view(monday, p), ok=True))

    @app.route('/api/schedule/copy', methods=['POST'])
    def schedule_copy():
        p = who()
        b = body()
        monday, source = the_week(b.get('week')), the_week(b.get('from'))
        if monday == source:
            raise Refused('That is the same week.')
        with store.lock:
            src = store.week(source, force=True)
            from_days, days = week_days(source), week_days(monday)
            shifts = shifts_of(src.get('live') or src.get('draft'), from_days)
            if not shifts:
                raise Refused(f'The week of {_short(source)} has no schedule in the hub to copy.')
            updates = {f'draft/{sid}': None for sid in shifts_of(store.week(monday, force=True).get('draft'), days)}
            for s in shifts.values():
                copy = {k: s[k] for k in ('name', 'side', 'start', 'end', 'leader', 'training', 'note') if k in s}
                copy.update(date=days[from_days.index(s['date'])], by=p['name'], at=int(time.time() * 1000))
                updates[f'draft/{new_shift_id()}'] = copy
            updates.update(stamp(p))
            updates['meta/source'] = f'Copied from the week of {_short(source)}'
            store.write(monday, updates)
            return jsonify(dict(view(monday, p), ok=True))

    @app.route('/api/schedule/publish', methods=['POST'])
    def schedule_publish():
        p = who()
        b = body()
        monday = the_week(b.get('week'))
        days = week_days(monday)
        with store.lock:
            tree = store.week(monday, force=True)
            draft = shifts_of(tree.get('draft'), days)
            if not draft:
                raise Refused('There are no shifts in this week to publish.')
            rules = rules_now(store.rest()['rules'])
            flags = check(list(draft.values()), monday, rules, the_team(force=True), asked(), numbers(list(draft.values()), monday, rules, tree))
            fix = sum(1 for f in flags if f['level'] == 'fix')
            if fix and b.get('anyway') is not True:
                raise Refused(f"{fix} still to fix. Publish anyway?", 409)
            at, eid = store.next_id()
            live = {sid: {k: v for k, v in s.items() if k != 'id'} for sid, s in draft.items()}
            store.write(monday, {'live': live, 'meta/publishedAt': at, 'meta/publishedBy': p['name']})
            tot = totals(list(draft.values()))
            try:
                store.put(f'log/{eid}', {'at': at, 'by': p['name'], 'week': monday, 'shifts': tot['shifts'], 'people': tot['people'],
                                         'minutes': tot['minutes'], 'fix': fix, 'look': sum(1 for f in flags if f['level'] == 'look')})
            except Unavailable:
                pass                                    # the week is published; only the log line is missing
            print(f"[SCHEDULE] {monday} published: {tot['shifts']} shifts, {tot['people']} people")
            return jsonify(dict(view(monday, p), ok=True, published=True))

    @app.route('/api/schedule/discard', methods=['POST'])
    def schedule_discard():
        """The draft goes back to the published week: every change since it was
        published is dropped. The team's week and Set Ups are not touched."""
        p = who()
        b = body()
        monday = the_week(b.get('week'))
        days = week_days(monday)
        with store.lock:
            tree = store.week(monday, force=True)
            if not (tree.get('meta') if isinstance(tree.get('meta'), dict) else {}).get('publishedAt'):
                raise Refused('This week hasn’t been published, so there is nothing to go back to.')
            draft, live = tree.get('draft') if isinstance(tree.get('draft'), dict) else {}, shifts_of(tree.get('live'), days)
            updates = {f'draft/{sid}': None for sid in draft if sid not in live}
            for sid, s in live.items():
                kept = {k: v for k, v in s.items() if k != 'id'}
                if draft.get(sid) != kept:
                    updates[f'draft/{sid}'] = kept
            if updates:
                updates.update(stamp(p))
                store.write(monday, updates)
                print(f"[SCHEDULE] {monday} changes discarded: back to the published week")
            return jsonify(dict(view(monday, p), ok=True, discarded=True))

    def rules_view(p):
        small = store.rest(force=True)
        log = sorted((v for v in small['rulesLog'].values() if isinstance(v, dict)), key=lambda v: v.get('at') or 0, reverse=True)
        out = rules_now(small['rules'])
        for r in out:
            for v in r['vals']:
                v['text'] = val_text(v)
        return {'rules': out, 'log': log[:LOG_SHOWN], 'may': {'rules': p['role'] in RULE_OWNERS}}

    @app.route('/api/schedule/rules', methods=['GET', 'POST'])
    def schedule_rules():
        p = who()
        if request.method == 'GET':
            return jsonify(rules_view(p))
        if p['role'] not in RULE_OWNERS:
            raise Refused('A director changes the rules.', 403)
        b = body()
        spec = RULE_OF.get(b.get('rule'))
        if not spec:
            raise Refused('Unknown rule.')
        with store.lock:
            small = store.rest(force=True)
            now = next(r for r in rules_now(small['rules']) if r['id'] == spec['id'])
            mine = dict(small['rules'].get(spec['id']) or {}) if isinstance(small['rules'].get(spec['id']), dict) else {}
            entries = []
            if isinstance(b.get('on'), bool) and b['on'] != now['on']:
                mine['on'] = b['on']
                entries.append({'what': '', 'from': 'on' if now['on'] else 'off', 'to': 'on' if b['on'] else 'off'})
            if isinstance(b.get('vals'), dict):
                vals = dict(mine.get('vals') or {}) if isinstance(mine.get('vals'), dict) else {}
                for v in now['vals']:
                    if v['k'] in b['vals']:
                        new = clean_val(v, b['vals'][v['k']])
                        if new != v['v']:
                            vals[v['k']] = new
                            entries.append({'what': v['label'], 'from': val_text(v), 'to': val_text(v, new)})
                mine['vals'] = vals
            if entries:
                mine.update(by=p['name'], at=int(time.time() * 1000))
                store.put(f"rules/{spec['id']}", mine)
                for e in entries:
                    at, eid = store.next_id()
                    store.put(f'rulesLog/{eid}', dict(e, at=at, by=p['name'], rule=spec['id'], label=spec['label']))
            return jsonify(dict(rules_view(p), ok=True))

    return {'store': store, 'hooks': hooks, 'team': the_team, 'body': body, 'stamp': stamp, 'who': who, 'the_week': the_week, 'view': view}
