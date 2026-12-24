"""The store's pay scale (Tim, Dec 23 2026: "our pay scales so we can have
those automatically input instead of manually inputting all those"; of three
ways he picked A, "Fill everyone once, then suggest"). Pure rules; app.py
/api/team/pay-scale reads and writes, static/js/pay-scale.js draws.

A line is where someone sits on the scale, a step is starting or certified.
A Team Member's line goes by floor and availability, a Trainer's by
availability; from Team Lead up a level is one line. The figures live in
Firebase only (secure/payScale), never here, in a test or in a picture.

The hub knows a level (Profiles) and a floor (the rosters). Availability it
only suggests, from the shifts on the rosters, and asks when they don't say.
"""
from datetime import timedelta

import onboarding
import trainee_hours

LINES = (
    ('member_foh_limited', 'Front, limited'), ('member_foh', 'Front'),
    ('member_boh_limited', 'Kitchen, limited'), ('member_boh', 'Kitchen'),
    ('trainer_limited', 'Trainer, limited'), ('trainer', 'Trainer'),
    ('lead', 'Team Lead'), ('director', 'Director'), ('executive', 'Executive'),
)
LINE_IDS = tuple(k for k, _ in LINES)
STEPS = ('start', 'cert')
RANK = ('member', 'trainer', 'lead', 'director', 'executive')

# Open availability is "scheduled for 3 full weekday shifts" on the store's
# scale. What counts as full is the build's reading: six hours or more,
# started before 2 PM (an after-school shift says nothing about a free day).
OPEN_SHIFTS = 3
FULL_MIN = 6 * 60
FULL_START = 14 * 60


def clean_scale(raw, max_cents):
    """{line: {start, cert}} in cents, every figure there, or ValueError."""
    raw = raw if isinstance(raw, dict) else {}
    out = {}
    for k, label in LINES:
        row = raw.get(k) if isinstance(raw.get(k), dict) else {}
        out[k] = {}
        for s, word in (('start', 'starting'), ('cert', 'certified')):
            c = cents(row.get(s), max_cents)
            if c is None:
                raise ValueError(f'{label}: the {word} wage as dollars an hour, like 15.50.')
            out[k][s] = c
        if out[k]['cert'] < out[k]['start']:
            raise ValueError(f'{label}: the certified wage is under the starting one.')
    return out


def cents(v, max_cents):
    try:
        c = int(round(float(str(v if v is not None else '').replace('$', '').strip()) * 100))
    except (ValueError, OverflowError):
        return None
    return c if 0 < c <= max_cents else None


PERIOD_DAYS = (7, 14)


# The store's own (Tim, Dec 23 2026): two weeks, Sunday to Saturday. What a
# director saves on the page goes over it.
PAY_PERIODS = {'start': '2026-11-22', 'days': 14}


def clean_periods(raw):
    """{start, days}: the day a pay period starts and how long one is."""
    raw = raw if isinstance(raw, dict) else {}
    start = onboarding._date(raw.get('start'))
    if not start or raw.get('days') not in PERIOD_DAYS:
        raise ValueError('The day a pay period starts, and how long one is.')
    return {'start': start.isoformat(), 'days': raw['days']}


def next_period(periods, day):
    """The first pay period starting after `day` ('' with no periods kept):
    someone who passes in the middle of one is paid the new rate from the next."""
    start, d = onboarding._date((periods or {}).get('start')), onboarding._date(day)
    if not start or not d or (periods or {}).get('days') not in PERIOD_DAYS:
        return ''
    n = (d - start).days // periods['days'] + 1
    return (start + timedelta(days=n * periods['days'])).isoformat()


def split_level(level):
    """('member', 'cert') for 'cert_member'; (None, None) off the scale."""
    level = str(level or '')
    kind, step = (level[5:], 'cert') if level.startswith('cert_') else (level, 'start')
    return (kind, step) if kind in RANK else (None, None)


def split_line(line):
    """{kind, side, avail} of a line's id."""
    parts = str(line or '').split('_')
    return {'kind': parts[0], 'side': next((p for p in parts if p in ('foh', 'boh')), ''),
            'avail': 'limited' if 'limited' in parts else 'open' if parts[0] in ('member', 'trainer') else ''}


def line_of(kind, side, avail):
    """The line, or '' while a floor or an availability is still to pick."""
    if kind not in RANK:
        return ''
    if kind == 'member' and side not in ('foh', 'boh'):
        return ''
    if kind in ('member', 'trainer') and avail not in ('open', 'limited'):
        return ''
    return '_'.join([kind] + ([side] if kind == 'member' else []) + (['limited'] if avail == 'limited' and kind in ('member', 'trainer') else []))


def on_rosters(name, schedule_name, rosters):
    """{side, avail, full}: the floor they are on most, and the most full
    weekday shifts in any one week the rosters hold. avail is '' when that
    doesn't say, full None when they are on no roster."""
    names = {e.get('name') for s in ('foh', 'boh') for es in ((rosters or {}).get(s) or {}).values()
             for e in es or [] if isinstance(e, dict) and e.get('name')}
    want = {trainee_hours.name_key(n) for n in (name, schedule_name) if n}
    hit = {n for n in names if trainee_hours.name_key(n) in want}
    if not hit:
        loose = {n for n in names if trainee_hours._same(schedule_name or name, n)}
        hit = loose if len({trainee_hours.name_key(n) for n in loose}) == 1 else set()
    count, weeks = {'foh': 0, 'boh': 0}, {}
    for s in ('foh', 'boh'):
        for d, es in ((rosters or {}).get(s) or {}).items():
            day = onboarding._date(d)
            if not day:
                continue
            for e in es or []:
                if not isinstance(e, dict) or e.get('name') not in hit:
                    continue
                count[s] += 1
                wk = weeks.setdefault((day - timedelta(days=day.weekday())).isoformat(), set())
                blocks = trainee_hours._blocks(e)
                if day.weekday() < 5 and blocks and min(b[0] for b in blocks) < FULL_START and sum(b[1] - b[0] for b in blocks) >= FULL_MIN:
                    wk.add(d)
    if not weeks:
        return {'side': '', 'avail': '', 'full': None}
    full = max(len(w) for w in weeks.values())
    return {'side': 'boh' if count['boh'] > count['foh'] else 'foh', 'full': full,
            'avail': 'open' if full >= OPEN_SHIFTS else 'limited' if not full else ''}


def person(name, level, entries, seen, scale, level_at=0, cert=False):
    """Where someone stands against the scale. `entries` are their pay
    entries, newest first; `seen` is on_rosters'; `cert` a passed
    Certification Review waiting on its pay rate.

    due: 'new' (no rate on file), 'level' (their level moved since), 'scale'
    (the scale changed under their rate), '' (nothing to do). What a director
    settled on the last entry (floor, availability) stands over the rosters."""
    kind, step = split_level(level)
    if not kind:
        return None
    last = entries[0] if entries else None
    was = split_line(last['line']) if last and last.get('line') in LINE_IDS else None
    # Floor and availability matter only where the scale splits by them.
    side = ((was or {}).get('side') or seen.get('side') or '') if kind == 'member' else ''
    avail = ((was or {}).get('avail') or seen.get('avail') or '') if kind in ('member', 'trainer') else ''
    line = line_of(kind, side, avail)
    due = ''
    if not last:
        due = 'new'
    elif was:
        if (was['kind'], last.get('step')) != (kind, step):
            due = 'level'
        elif scale and line and last.get('scale') != (scale.get(line) or {}).get(step):
            due = 'scale'
    elif last.get('reason') == 'Certified' and step == 'cert':
        pass                    # the pay step comes before the approval that sets the level
    elif cert or (level_at or 0) > int(last.get('at') or 0):
        due = 'level'
    reason = 'Pay scale'
    if cert or (due == 'level' and step == 'cert' and (not was or was['kind'] == kind)):
        reason = 'Certified'
    elif due == 'level' and was and was['kind'] == kind and step == 'start':
        reason = 'Certification removed'
    elif due == 'level' and was and RANK.index(kind) > RANK.index(was['kind']):
        reason = 'Promotion'
    return {'name': name, 'level': level, 'kind': kind, 'step': step, 'side': side, 'avail': avail,
            'full': seen.get('full'), 'due': due, 'reason': reason, 'last': (last or {}).get('id') or '',
            'have': (last or {}).get('cents'), 'from': (last or {}).get('effective') or '',
            # Paid something other than the scale's figure on purpose: never moved to it unasked.
            'off': bool(last and last.get('scale') and last.get('scale') != last.get('cents'))}
