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
import re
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


# ----- The checklist (Tim, Dec 21 2026) -------------------------------------
# "Onboarding checklist: confirm availability, uniform sizes, uniform was
# given to the team member, ensuring all apps are downloaded (Hotschedules,
# pathway, Buda Ops Hub, Connectteams), first week schedule assigned already,
# all paperwork is acquired (I-9 form, copy of government issued I.D. from the
# front and back, social security number that will not be stored on the
# website, food handlers license)".
#
# Ticks only: who ticked and when. No document, number or copy is ever kept
# here: the paperwork stays where the store keeps it. The one thing typed is
# the uniform sizes, and a line that looks like a number someone shouldn't
# type (seven digits or more) is refused. One record a person under
# secure/onboardingChecklist/<profile key>, never a saved-state section.

CHECKLIST = [
    {'id': 'availability', 'label': 'Availability confirmed'},
    {'id': 'sizes', 'label': 'Uniform sizes', 'sizes': True},
    {'id': 'uniform', 'label': 'Uniform given'},
    {'id': 'apps', 'label': 'Apps downloaded', 'parts': [
        {'id': 'hotschedules', 'label': 'HotSchedules'},
        {'id': 'pathway', 'label': 'Pathway'},
        {'id': 'opshub', 'label': 'Ops Hub'},
        {'id': 'connecteam', 'label': 'Connecteam'}]},
    {'id': 'schedule', 'label': 'First week on the schedule'},
    {'id': 'paperwork', 'label': 'Paperwork in', 'parts': [
        {'id': 'i9', 'label': 'I-9 form'},
        {'id': 'photoid', 'label': 'Photo ID copied, front and back'},
        {'id': 'ssn', 'label': 'Social Security number', 'note': 'Seen only, never typed or kept here'},
        {'id': 'foodhandler', 'label': 'Food handler’s license'}]},
    # Tim, Dec 3 2026 (an action item) and Dec 23 ("Yeah we can add that"):
    # a question about their future career goals. Done once they have written
    # them on their profile (secure/teamGoals, team_extras), or ticked by the
    # leader who asked them in person. Never typed here.
    {'id': 'goals', 'label': 'Career goals asked', 'goals': True},
]
CHECK_DAYS = 30            # on the checklist: hired or set up this recently
DONE_SHOWN_DAYS = 14       # an all-done person stays (folded) this long
SIZES_MAX = 60


def _tick_ids():
    out = []
    for it in CHECKLIST:
        if it.get('parts'):
            out += [f"{it['id']}_{p['id']}" for p in it['parts']]
        elif not it.get('sizes'):
            out.append(it['id'])
    return out


TICKS = tuple(_tick_ids())


def check_state(rec, goals=False):
    """{items: [{id, done, parts: [{id, done}]}], done, of, complete} from a
    checklist record {ticks: {id: {by, at}}, sizes}. `goals`: they have
    written their career goals on their profile."""
    rec = rec if isinstance(rec, dict) else {}
    ticks = rec.get('ticks') if isinstance(rec.get('ticks'), dict) else {}
    sizes = str(rec.get('sizes') or '').strip()
    items, done = [], 0
    for it in CHECKLIST:
        if it.get('sizes'):
            ok = bool(sizes)
            items.append({'id': it['id'], 'done': ok, 'sizes': sizes})
        elif it.get('parts'):
            parts = [{'id': p['id'], 'done': bool(ticks.get(f"{it['id']}_{p['id']}"))} for p in it['parts']]
            ok = all(p['done'] for p in parts)
            items.append({'id': it['id'], 'done': ok, 'parts': parts})
        elif it.get('goals'):
            ok = bool(goals) or bool(ticks.get(it['id']))
            items.append({'id': it['id'], 'done': ok, 'written': bool(goals)})
        else:
            ok = bool(ticks.get(it['id']))
            items.append({'id': it['id'], 'done': ok})
        done += ok
    return {'items': items, 'done': done, 'of': len(CHECKLIST), 'complete': done == len(CHECKLIST)}


def tick(rec, tick_id, on, by, now, goals=False):
    """The record with one tick set or taken off. Raises ValueError."""
    if tick_id not in TICKS:
        raise ValueError('That isn’t on the checklist.')
    rec = dict(rec) if isinstance(rec, dict) else {}
    ticks = dict(rec.get('ticks') or {}) if isinstance(rec.get('ticks'), dict) else {}
    if on:
        ticks[tick_id] = {'by': by, 'at': now}
    else:
        ticks.pop(tick_id, None)
    rec['ticks'] = ticks
    return _stamp_complete(rec, now, goals)


def set_sizes(rec, sizes, by, now, goals=False):
    """The record with its uniform sizes. Never a long number (Tim: the
    Social Security number "will not be stored on the website")."""
    text = ' '.join(str(sizes or '').split())[:SIZES_MAX]
    if re.search(r'\d(?:[\s-]?\d){6,}', text):
        raise ValueError('Just the sizes, please: no long numbers here.')
    rec = dict(rec) if isinstance(rec, dict) else {}
    if text:
        rec['sizes'] = text
        rec['sizesBy'] = {'by': by, 'at': now}
    else:
        rec.pop('sizes', None)
        rec.pop('sizesBy', None)
    return _stamp_complete(rec, now, goals)


def _stamp_complete(rec, now, goals=False):
    if check_state(rec, goals)['complete']:
        rec.setdefault('completeAt', now)
    else:
        rec.pop('completeAt', None)
    return rec


def checklist_people(pins, profiles, records, today, profile_key, outside=(), now=None, goals=None):
    """Who is on the checklist, newest hire first: on the PIN list as a Team
    Member, Trainer or Team Lead, not off-site, never marked "Not a new hire",
    and hired (or set up here) in the last CHECK_DAYS days or hired for a day
    still to come. An all-done person stays DONE_SHOWN_DAYS, marked done.
    [{name, role, hireDate, state, sizes}]."""
    t = _date(today)
    if not t:
        return []
    since = t - timedelta(days=CHECK_DAYS)
    gone = {_key(n) for n in outside}
    now = now if now is not None else int(datetime.combine(t, datetime.min.time()).timestamp())
    out = []
    for v in (pins or {}).values() if isinstance(pins, dict) else ():
        if not (isinstance(v, dict) and v.get('name')):
            continue
        role = str(v.get('role') or 'member')
        if role not in WAITING_ROLES or _key(v['name']) in gone:
            continue
        key = profile_key(v['name'])
        prof = (profiles or {}).get(key) if isinstance(profiles, dict) else None
        if not isinstance(prof, dict) or (prof.get('onboarded') or {}).get('notNew'):
            continue
        hire = _date(prof.get('hireDate'))
        at = (prof.get('onboarded') or {}).get('at')
        set_on = datetime.fromtimestamp(at).date() if isinstance(at, (int, float)) and at > 0 else None
        if not ((hire and hire >= since) or (set_on and set_on >= since)):
            continue
        rec = (records or {}).get(key) if isinstance(records, dict) else None
        state = check_state(rec, isinstance(goals, dict) and bool(goals.get(key)))
        done_at = (rec or {}).get('completeAt') if isinstance(rec, dict) else None
        if state['complete'] and isinstance(done_at, (int, float)) and now - done_at > DONE_SHOWN_DAYS * 86400:
            continue
        out.append({'name': v['name'], 'role': role, 'hireDate': str(prof.get('hireDate') or ''),
                    'state': state})
    # Newest hire first, the ones still going before the ones done.
    going = sorted((p for p in out if not p['state']['complete']), key=lambda p: p['hireDate'], reverse=True)
    finished = sorted((p for p in out if p['state']['complete']), key=lambda p: p['hireDate'], reverse=True)
    return going + finished
