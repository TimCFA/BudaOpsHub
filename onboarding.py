"""Onboarding a new team member: one mark (Tim, Dec 17 2026).

"We also might want to just address the disunity between profiles, new
hires, pin reports ... if we add a pin report, there should be some kind of
addressing of a variance of new people on the pin list, and then some way
to assign them in training". He picked "Build it as proposed" on the
proposal (project files, onboarding/).

One record a person, Profiles' own (secure/teamProfiles), with three
answers on it:
  - scheduleName: the name the schedule has for them, when it isn't the
    PIN list's ("Samuel Ortiz" on the PIN list, "Sam Ortiz" on the roster);
  - hireDate: the day they were hired (paperwork, orientation). Day 1 of
    training is their first shift, found on the schedule (trainee_hours);
  - training: True or False (a rehire or a transfer who doesn't need the
    plan). trainingDone (a date) ends it early; day 60 ends it anyway.
plus `onboarded` {by, at}, so a person is asked once.

Who is waiting to be set up: someone new on the PIN list (the turnover log's
`hires`) in the last WAITING_DAYS days, still on it, whose profile has no
hire date and was never set up. Nothing here guesses a hire date: the page
offers the day the report first had them and saves what is confirmed.

Everything here is pure: app.py reads and writes Firebase and calls these.
"""
from datetime import datetime, timedelta

import trainee_hours

WAITING_DAYS = 45          # new on the PIN list this recently, and never set up
WAITING_ROLES = ('member', 'trainer', 'lead')   # the Admin Team and directors don't train on the floor
DEFAULT_TRAINING = ('member',)                  # In training starts on for these
ROSTER_BACK_DAYS = 14                            # the schedule names offered: the rosters held


def _key(name):
    return ' '.join(str(name or '').lower().split())


def _date(s):
    try:
        return datetime.strptime(str(s or ''), '%Y-%m-%d').date()
    except ValueError:
        return None


def schedule_people(rosters, today):
    """[{name, side}] for everyone on the rosters from two weeks back on,
    each once, under the side they are on most."""
    t = _date(today)
    lo = (t - timedelta(days=ROSTER_BACK_DAYS)).isoformat() if t else ''
    count = {}
    for side in ('foh', 'boh'):
        for d, entries in ((rosters or {}).get(side) or {}).items():
            if str(d) < lo:
                continue
            for e in entries or []:
                n = str((e or {}).get('name') or '').strip() if isinstance(e, dict) else ''
                if n:
                    count.setdefault(n, {'foh': 0, 'boh': 0})[side] += 1
    return sorted(({'name': n, 'side': 'boh' if c['boh'] > c['foh'] else 'foh'} for n, c in count.items()),
                  key=lambda p: _key(p['name']))


def _loose(a, b):
    """Two spellings that may be one person: the hub's one way
    (trainee_hours._same: "Sam Ortiz" / "Samuel Ortiz"), or the same last
    name and the same first letter ("Ray Lee" / "Raymond Lee", "Ray Leal"
    is not)."""
    if trainee_hours._same(a, b):
        return True
    x, y = _key(a).split(), _key(b).split()
    return len(x) >= 2 and len(y) >= 2 and x[-1] == y[-1] and x[0][:1] == y[0][:1]


def matches(name, people, taken=()):
    """The schedule names that could be `name`, the exact one first. A name
    someone else on the team already is (`taken`) isn't offered."""
    exact = [p for p in people if _key(p['name']) == _key(name)]
    if exact:
        return exact[:1]
    return [p for p in people if _loose(name, p['name']) and _key(p['name']) not in taken][:4]


def first_shift(name, rosters, today):
    """Their first day on the rosters from two weeks back on, else None."""
    t = _date(today)
    lo = (t - timedelta(days=ROSTER_BACK_DAYS)).isoformat() if t else ''
    days = []
    for side in ('foh', 'boh'):
        for d, entries in ((rosters or {}).get(side) or {}).items():
            if str(d) >= lo and any(isinstance(e, dict) and _key(e.get('name')) == _key(name) for e in entries or []):
                days.append((str(d), side, next((e for e in entries if isinstance(e, dict) and _key(e.get('name')) == _key(name)), {})))
    if not days:
        return None
    d, side, e = min(days, key=lambda x: x[0])
    blocks = e.get('blocks') if isinstance(e.get('blocks'), list) and e.get('blocks') else [e]
    return {'date': d, 'side': side, 'start': str((blocks[0] or {}).get('start') or '')}


def set_up(prof):
    """Answered already: set up here, or a hire date typed before."""
    return isinstance(prof, dict) and bool(prof.get('onboarded') or prof.get('hireDate'))


def waiting(hires, pins, profiles, rosters, today, profile_key, left=()):
    """Everyone new on the PIN list waiting to be set up, newest first:
    [{name, role, joined, matches: [{name, side}], match, firstShift,
    hireDate (offered), training (offered)}]."""
    t = _date(today)
    if not t:
        return []
    since = (t - timedelta(days=WAITING_DAYS)).isoformat()
    on_list = {}
    for v in (pins or {}).values() if isinstance(pins, dict) else ():
        if isinstance(v, dict) and v.get('name'):
            on_list[_key(v['name'])] = v
    gone = {_key(n) for n in left}
    people = schedule_people(rosters, today)
    # A schedule name already someone else's (their own name, or the one
    # picked for them) isn't offered to the next person.
    taken = {_key(p.get('scheduleName') or p.get('name')) for p in ((profiles or {}).values() if isinstance(profiles, dict) else ())
             if isinstance(p, dict) and p.get('name')}
    taken |= set(on_list)
    out, seen = [], set()
    for h in sorted((h for h in ((hires or {}).values() if isinstance(hires, dict) else hires or ()) if isinstance(h, dict)),
                    key=lambda h: str(h.get('date') or ''), reverse=True):
        k = _key(h.get('name'))
        if not k or k in seen or str(h.get('date') or '') < since or k not in on_list or k in gone:
            continue
        seen.add(k)
        rec = on_list[k]
        role = str(rec.get('role') or 'member')
        if role not in WAITING_ROLES:
            continue
        prof = (profiles or {}).get(profile_key(rec['name'])) if isinstance(profiles, dict) else None
        if set_up(prof):
            continue
        found = matches(rec['name'], people, taken - {k})
        match = found[0]['name'] if len(found) == 1 else ''
        out.append({'name': rec['name'], 'role': role, 'joined': str(h.get('date') or ''),
                    'matches': found, 'match': match,
                    'firstShift': first_shift(match, rosters, today) if match else None,
                    'hireDate': str(h.get('date') or '') or today,
                    'training': role in DEFAULT_TRAINING})
    return out


def apply(prof, name, answer, today, by, now):
    """A profile record with the three answers on it, everything else as it
    was. answer: {scheduleName, hireDate, training}. Raises ValueError with
    the words to show."""
    rec = dict(prof) if isinstance(prof, dict) else {}
    rec['name'] = name
    hire = str(answer.get('hireDate') or '').strip()
    h = _date(hire)
    if not h:
        raise ValueError('Their hire date, please.')
    t = _date(today)
    if t and h > t + timedelta(days=60):
        raise ValueError('That hire date is more than two months away.')
    rec['hireDate'] = hire
    sched = ' '.join(str(answer.get('scheduleName') or '').split())[:80]
    if sched and _key(sched) != _key(name):
        rec['scheduleName'] = sched
    else:
        rec.pop('scheduleName', None)
    rec['training'] = bool(answer.get('training'))
    rec.pop('trainingDone', None)
    rec['onboarded'] = {'by': by, 'at': now}
    rec['by'], rec['at'] = by, now
    return rec


def not_new(prof, name, by, now):
    """Already on the team, only new to the PIN list (Tim, Dec 18 2026:
    Katherine Gomez, who doesn't serve positionally, was listed the day a PIN
    was set for her): set up, not in training, no hire date guessed."""
    rec = dict(prof) if isinstance(prof, dict) else {}
    rec['name'] = name
    rec['training'] = False
    rec.pop('trainingDone', None)
    rec['onboarded'] = {'by': by, 'at': now, 'notNew': True}
    rec['by'], rec['at'] = by, now
    return rec


def done(prof, today, by, now):
    """Done training, from their New Hires card: off New Hires and Set Ups'
    New tag from today, the profile otherwise as it was."""
    rec = dict(prof)
    rec['trainingDone'] = today
    rec['by'], rec['at'] = by, now
    return rec


def find(profiles, name):
    """(key, profile) whose name or schedule name is `name`, exact first,
    then the hub's one way when only one fits."""
    items = [(k, p) for k, p in ((profiles or {}).items() if isinstance(profiles, dict) else ()) if isinstance(p, dict) and p.get('name')]
    for k, p in items:
        if _key(name) in (_key(p.get('name')), _key(p.get('scheduleName'))):
            return k, p
    loose = [(k, p) for k, p in items if trainee_hours._same(name, p.get('scheduleName') or p.get('name'))]
    return loose[0] if len(loose) == 1 else (None, None)


def training_view(people, off, today):
    """What a page needs to say who is in training: [{name, day}] from the
    New Hires report's people (Day 1 their first shift), and the names marked
    not in training, so a roster tag doesn't bring them back."""
    return {'today': today,
            'people': [{'name': p['name'], 'day': p['day']} for p in people or () if p.get('name') and p.get('day')],
            'off': sorted(set(off or ()), key=_key)}
