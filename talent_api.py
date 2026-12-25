"""The Talent command center (Tim, Dec 23 2026: "build out our talent hub for
the sake of the talent director to have a clean infrastructure and command
center for all things talent"; of three mock-ups he picked A, "Who needs you";
project files, talent-command-center/).

/talent, for whoever keeps talent (app.py `_talent_access`: directors, the
manager PIN, the Admin Team and Talent Leaders). It answers one question,
"who needs me?": the people waiting (Needs you), what is coming (This week),
where everyone is (the stages), the trials, and this month's numbers. The
page is static/js/talent-center.js; everyone else's Talent stays the list of
pages it was.

Almost nothing here is new data. New hires, their weeks and shifts are New
Hires' own report; PEAs are Levelset's; levels, trials and departures are
where they always were. The one thing recorded is a check-in: a leader sat
down with someone, how they are doing, and what they heard.

The check-in ladder is the Talent Director page's (Nov 23 2026): 5, 15 and 30
shifts, then day 30, 90 and 180.
  - Shifts and days count from the first shift, New Hires' Day 1.
  - Only the latest rung reached is asked for, so nobody is asked twice.
  - A check-in up to a week before a rung covers it.
  - A rung nobody held leaves the list after LATE_DAYS and counts as missed,
    so the list is always people to see now.
  - "Needs support" asks for a check back a week later, until one is held.

Check-ins are events, one Firebase record each under secure/talent/events/<id>,
never a saved-state section, read only by those the page opens for, and never
the person they are about.

  GET  /api/talent          the page
  (growth goals: growth_api.py, and certification month by month:
  cert_watch.py; their rows join these lists)
  POST /api/talent/events   {type, cid, data}
        checkin  {name, rung, how: well | support, note}
        undo     {of}       the one who held it, a director or the Admin Team
"""
import re
import secrets
import threading
import time
from datetime import date as _date, timedelta

from flask import jsonify, request

import pea_mine
import trainee_hours

PATH = 'secure/talent/events'
EVENT_TYPES = ('checkin', 'undo')
HOWS = ('well', 'support')
NOTE_MAX = 600
MAX_BODY = 8_000

SHIFT_RUNGS = (5, 15, 30)
DAY_RUNGS = (30, 90, 180)
EARLY_DAYS = 7              # a check-in this many days before a rung covers it
LATE_DAYS = 14              # a rung nobody held is asked for this long
FOLLOW_DAYS = 7             # "Needs support": check back after this many days
AHEAD_DAYS = 6              # This week: today and the six days after it
READY_MIN = 3               # positions rated before "green on all of them" means ready
LADDER_DAYS = DAY_RUNGS[-1] + LATE_DAYS

ROLES = ('member', 'trainer', 'lead')     # the Admin Team and directors aren't on this page
FOH = ('iPOS', 'Bagging', 'Drinks 1/3', 'Drinks 2', 'OMD', 'Host', 'Runner')
BOH = ('Breader', 'Primary', 'Secondary', 'Machines', 'Fries', 'Prep')
STAGES = (('soon', 'Starting soon'), ('new', 'First 60 days'), ('toward', 'Toward certified'),
          ('certified', 'Certified'), ('trial', 'In a trial'), ('leaders', 'Trainers & leads'))
TRIAL_STAGES = (('ready', 'Getting ready'), ('trial', 'Trial'), ('evaluation', 'Evaluation'), ('decision', 'Decision'))
LEVEL_LABEL = {'member': 'Team Member', 'cert_member': 'Certified Team Member', 'trainer': 'Trainer',
               'cert_trainer': 'Certified Trainer', 'lead': 'Team Lead', 'cert_lead': 'Certified Team Lead'}


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def key(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


def _day(iso):
    try:
        return _date.fromisoformat(str(iso or '')[:10])
    except ValueError:
        return None


def _words(d):
    """'Mon, Dec 28'"""
    return f'{d.strftime("%a, %b")} {d.day}'


def _plural(n, one, many=None):
    return f'{n} {one if n == 1 else many or one + "s"}'


# ----- The check-in ladder -----

def fold(events):
    """Every check-in that stands, oldest first."""
    out, gone = {}, set()
    for e in sorted(events, key=lambda e: e['id']):
        d = e.get('data') or {}
        if e.get('type') == 'checkin':
            out[e['id']] = {'id': e['id'], 'at': e.get('at') or 0, 'date': d.get('date') or '', 'byId': e.get('by') or '',
                            'by': e.get('byName') or '', 'name': d.get('name') or '', 'rung': d.get('rung') or '',
                            'how': d.get('how') or '', 'note': d.get('note') or ''}
        elif e.get('type') == 'undo':
            gone.add(d.get('of'))
    return [c for i, c in out.items() if i not in gone]


def rungs(start, shift_days):
    """[{id, label, due}] in the order they fall: start is Day 1, shift_days
    the dates worked, oldest first. A shift rung not reached yet isn't there."""
    out = [{'id': f'shifts{n}', 'label': f'{n}-shift', 'due': _day(shift_days[n - 1])}
           for n in SHIFT_RUNGS if len(shift_days) >= n]
    out += [{'id': f'day{n}', 'label': f'Day {n}', 'due': start + timedelta(days=n - 1)} for n in DAY_RUNGS]
    return sorted((r for r in out if r['due']), key=lambda r: r['due'])


def covered(rung, held):
    """Someone checked in for this rung, or close enough to it."""
    lo, hi = rung['due'] - timedelta(days=EARLY_DAYS), rung['due'] + timedelta(days=LATE_DAYS)
    return any(c['rung'] == rung['id'] or (_day(c['date']) and lo <= _day(c['date']) <= hi) for c in held)


def open_checkin(ladder, held, today):
    """The one check-in to ask for now or this week: {id, label, due, late},
    or None. held: their check-ins, oldest first."""
    last = held[-1] if held else None
    if last and last['how'] == 'support' and _day(last['date']):
        due = _day(last['date']) + timedelta(days=FOLLOW_DAYS)
        if due <= today + timedelta(days=AHEAD_DAYS):
            return {'id': 'back', 'label': 'Check back', 'due': due, 'late': (today - due).days}
        return None
    reached = [r for r in ladder if r['due'] <= today]
    if reached:
        r = reached[-1]
        late = (today - r['due']).days
        if late <= LATE_DAYS and not covered(r, held):
            return dict(r, late=late)
    ahead = next((r for r in ladder if r['due'] > today), None)
    if ahead and ahead['due'] <= today + timedelta(days=AHEAD_DAYS) and not covered(ahead, held):
        return dict(ahead, late=(today - ahead['due']).days)
    return None


# ----- PEAs -----

def scores(ratings, by=None):
    """(side, [{position, score, tier}]) from one person's ratings [(at,
    position, overall, ...)], on the side they are rated on most: each position
    rated, as it stood at the end of `by` (a date; None is now)."""
    got = {}
    for r in ratings or ():
        if by is None or str(trainee_hours.pea_day(r[0]) or '9') <= by.isoformat():
            got.setdefault(r[1], []).append((str(r[0]), r[2]))
    counts = {s: sum(len(got.get(p, ())) for p in ps) for s, ps in (('foh', FOH), ('boh', BOH))}
    side = 'boh' if counts['boh'] > counts['foh'] else 'foh'
    out = []
    for p in BOH if side == 'boh' else FOH:
        latest = sorted(got.get(p, ()), reverse=True)[:pea_mine.RECENT]
        if latest:
            avg = sum(o for _, o in latest) / len(latest)
            out.append({'position': p, 'score': round(avg, 2), 'tier': pea_mine.tier_for(avg)[0]})
    return side, out


def green(ratings):
    """{side, green, rated, of, all}: Set Ups' own rule (suCertification:
    Crushing It at every position they've been rated on)."""
    side, got = scores(ratings)
    ok = sum(1 for g in got if g['tier'] == 'crushing')
    return {'side': side, 'green': ok, 'rated': len(got), 'of': len(BOH if side == 'boh' else FOH), 'all': len(got) >= READY_MIN and ok == len(got)}


def last_pea(ratings):
    got = max(ratings or (), key=lambda r: str(r[0]), default=None)
    return {'position': got[1], 'score': round(float(got[2]), 2), 'date': str(got[0])[:10]} if got else None


# ----- This month -----

def kept_90(turnover, today):
    """{pct, of}: of the hires of the last 12 months past day 90, how many
    were still here then. Turnover over time's own rule (turnover-trend.js)."""
    t = turnover if isinstance(turnover, dict) else {}
    iso, frm = today.isoformat(), (today - timedelta(days=365)).isoformat()
    vals = lambda x: [v for v in (x.values() if isinstance(x, dict) else x or ()) if isinstance(v, dict)]
    gone = {}
    for d in vals(t.get('departures')):
        when = str(d.get('lastDay') or d.get('noticed') or '')
        if d.get('status') == 'dismissed' or not when or (d.get('status') == 'logged' and str(d.get('lastDay') or '') >= iso):
            continue
        gone.setdefault(key(d.get('name')), []).append(when)
    past = left = 0
    for h in vals(t.get('hires')):
        joined = _day(h.get('date'))
        if not joined or not frm <= joined.isoformat() or joined + timedelta(days=90) > today:
            continue
        past += 1
        end = (joined + timedelta(days=90)).isoformat()
        left += any(joined.isoformat() <= w < end for w in gone.get(key(h.get('name')), ()))
    return {'pct': round(100 * (past - left) / past), 'of': past} if past else None


# ----- Trials (trials_api.py; the page is trials.js) -----

def trial_stage(t):
    """The trial's stage. Trials says it itself once it has all four; until
    then it is read from how the trial stands."""
    if t.get('stage') in dict(TRIAL_STAGES):
        # One with no evaluation to wait for (begun before Trials had them)
        # is decided at its end as it always was.
        if t['stage'] == 'evaluation' and t.get('status') == 'decide' and t.get('needsEval') is False:
            return 'decision'
        return t['stage']
    return {'soon': 'ready', 'decide': 'decision'}.get(t.get('status'), 'trial')


def prep_words(t):
    """How far the pre-work is, while a trial waits for its Day 1."""
    return f'{t.get("prepDone") or 0} of {_plural(len(t["prep"]), "step")} of pre-work done' if t.get('prep') else 'Not started yet'


def _clock(hhmm):
    m = re.fullmatch(r'(\d{1,2}):(\d{2})', str(hhmm or ''))
    if not m:
        return ''
    h = int(m.group(1))
    return f'{h % 12 or 12}:{m.group(2)} {"PM" if h >= 12 else "AM"}'


def evaluation_words(t):
    e = t.get('evaluation') if isinstance(t.get('evaluation'), dict) else {}
    d = _day(e.get('date'))
    return ' · '.join(x for x in (_words(d), _clock(e.get('time'))) if x) if d else ''


# ----- The page -----

def build(today, people, profiles, profile_key, levels, report, start_of, trials, kinds, pea_of, checkins,
          certs=(), viewer='', may=None, numbers=None, growth=None, watch=None):
    """Everything the page draws.

    people: the team today [{name, role}]; report: New Hires' (trainee_hours.
    report); start_of(schedule name, hire date) -> the first shift or None;
    trials: the open ones as trials_api.view; pea_of(name) -> {name, ratings};
    certs: names whose passed Certification Review is with the Admin Team;
    viewer: who is looking, left out of their own page; may: {start, decide};
    growth(names) -> growth_api.talent(), the growth goals to follow up;
    watch() -> cert_watch.talent(), the month-end certification flags."""
    t = _day(today)
    may = may or {}
    held_by = {}
    for c in checkins:
        held_by.setdefault(key(c['name']), []).append(c)
    news, soon = {}, {}
    for src, out in ((report.get('people') or (), news), (report.get('starting') or (), soon)):
        for p in src:
            out[key(p['name'])] = p
    waiting = {key(n) for n in certs}
    cert = watch() if watch else None
    due = {key(n) for n in cert['due']} if cert else set()

    # The team, each with the schedule's name for them; then anyone New Hires
    # follows who isn't on the PIN list yet.
    crew, used = [], set()
    for p in people:
        if p.get('role') not in ROLES:
            continue
        prof = profiles.get(profile_key(p['name'])) or {}
        sched = key(trainee_hours.schedule_name(prof)) or key(p['name'])
        crew.append((p['name'], p['role'], prof, sched))
        used.add(sched)
    for k, p in list(news.items()) + list(soon.items()):
        if k not in used:
            fits = [i for i, c in enumerate(crew) if c[3] not in news and c[3] not in soon and trainee_hours._same(c[0], p['name'])]
            if len(fits) == 1:
                crew[fits[0]] = crew[fits[0]][:3] + (k,)
            else:
                crew.append((p['name'], 'member', {}, k))
            used.add(k)

    # Whose trial it is: the name as typed, else the hub's one loose match.
    in_trial = {}
    for tr in trials:
        k = key(tr['name'])
        fits = [c[0] for c in crew if key(c[0]) == k] or [c[0] for c in crew if trainee_hours._same(c[0], tr['name'])]
        if len(fits) == 1:
            in_trial.setdefault(key(fits[0]), tr)

    on_team = {key(p['name']) for p in people}
    since = min((_day(c['date']) for c in checkins if _day(c['date'])), default=t)
    month = t.replace(day=1)
    stages = {k: [] for k, _ in STAGES}
    needs, week, everyone = [], [], []
    held_n = due_n = 0
    for name, role, prof, sched in crew:
        if viewer and key(name) == key(viewer):
            continue
        new, start_soon, trial = news.get(sched), soon.get(sched), in_trial.get(key(name))
        rec = levels.get(profile_key(name)) if isinstance(levels, dict) else None
        level = (rec or {}).get('level') if isinstance(rec, dict) else None
        level = level if level in LEVEL_LABEL else role
        ratings = (pea_of(name) or {}).get('ratings') or []
        g = green(ratings)
        held = held_by.get(key(name), [])

        # Day 1, and the shifts since.
        shifts = sorted(d['date'] for d in (new or {}).get('days') or ())
        start = t - timedelta(days=new['day'] - 1) if new else None
        hired = _day(prof.get('hireDate'))
        if not start and not start_soon and hired and prof.get('training') is not False and (t - hired).days <= LADDER_DAYS:
            start = _day(start_of(trainee_hours.schedule_name(prof), hired)) or hired
        day = (t - start).days + 1 if start and start <= t else None

        row = lambda kind, what, meta, tag, tone, do, arg='', order=0: {
            'kind': kind, 'name': name, 'what': what, 'meta': meta, 'tag': tag, 'tone': tone, 'do': do, 'arg': arg, 'order': order}
        said = f'Day {day}' + (f' · {_plural(len(shifts), "shift")} so far' if new else '') if day else ''

        # Check-ins.
        ladder = rungs(start, shifts) if day else []
        ask = open_checkin(ladder, held, t)
        for r in ladder:
            if month <= r['due'] <= t and (covered(r, held) or r['due'] >= since or (ask and ask['id'] == r['id'])):
                due_n += 1
                held_n += covered(r, held)
        if ask:
            what = 'Check back in' if ask['id'] == 'back' else f'{ask["label"]} check-in'
            back = f'Needed support on {_words(_day(held[-1]["date"]))}' if ask['id'] == 'back' else ''
            meta = ' · '.join(x for x in (back or ('Was due ' if ask['late'] > 0 else 'Due ') + _words(ask['due']), said) if x)
            if ask['late'] >= 0:
                needs.append(row('checkin', what, meta, f'{_plural(ask["late"], "day")} late' if ask['late'] else 'Today', 'bad', 'checkin', ask['id'], -ask['late']))
            else:
                week.append(row('checkin', what, meta, ask['due'].strftime('%a'), 'warn', 'checkin', ask['id'], -ask['late']))

        # The plan: last week's position, not worked.
        if new:
            missed = next((w for w in new.get('plan') or () if w['status'] == 'behind' and _day(w['from'])
                           and 0 < (t - _day(w['from']) - timedelta(days=6)).days <= 7), None)
            if missed:
                why = 'Not on the schedule that week' if not missed['scheduled'] else f'{missed["position"]} was on their plan'
                needs.append(row('plan', f'No shift on {missed["position"]} last week', f'Day {day} · {why}', 'Missed week', 'bad', 'plan', new['name'], 1))

        # Starting soon.
        if start_soon:
            first = _day(start_soon.get('firstShift'))
            if first and first <= t + timedelta(days=AHEAD_DAYS):
                week.append(row('soon', f'First shift is {_words(first)}', 'Orientation, uniform and first week', f'Starts {first.strftime("%a")}', 'warn', 'ready', '', (first - t).days))
            elif not first:
                week.append(row('soon', 'No first shift on the schedule yet', 'Hired, waiting on a schedule', 'Not scheduled', 'warn', 'ready', '', AHEAD_DAYS))

        # Trials.
        if trial:
            lb = (kinds.get(trial['kind']) or {}).get('label', 'Trial')
            st, evaluation, ends = trial_stage(trial), evaluation_words(trial), _day(trial.get('ends'))
            signed = f'{trial["done"]} of {trial["total"]} signed off' + (f' · coach {trial["coach"]}' if trial.get('coach') else '')
            if st == 'decision':
                ended = bool(ends and ends < t)
                needs.append(row('trial', f'{lb} trial {"ended" if ended else "ends"}' + (f' {_words(ends)}' if ends else ''), signed, 'Decision due', 'bad',
                                 'decide' if may.get('decide') else 'trial', trial['id'], 0))
            elif st == 'evaluation' and not evaluation:
                needs.append(row('trial', f'{lb} evaluation isn’t booked' + (f' · trial ends {_words(ends)}' if ends else ''), signed, 'Not booked', 'bad', 'trial', trial['id'], 0))
            elif st == 'ready' and trial.get('begun') is False:
                first = _day(trial.get('start'))
                if first and first <= t + timedelta(days=AHEAD_DAYS):
                    (needs if first <= t else week).append(row('trial', f'{lb} trial hasn’t begun' if first <= t else f'{lb} trial starts {_words(first)}', prep_words(trial),
                                                               'Day 1 waiting' if first <= t else 'Pre-work', 'bad' if first <= t else 'warn', 'trial', trial['id'], (first - t).days))
            elif st == 'evaluation':
                e = _day(trial['evaluation']['date'])
                if e <= t + timedelta(days=AHEAD_DAYS):
                    (needs if e <= t else week).append(row('trial', f'{lb} evaluation', evaluation, 'Today' if e == t else 'Was due' if e < t else e.strftime('%a'),
                                                           'bad' if e <= t else 'warn', 'trial', trial['id'], (e - t).days))
            elif trial.get('ready'):
                week.append(row('trial', f'{lb} trial: ready to be watched', signed, 'Ready', 'warn', 'trial', trial['id'], 1))
            elif trial.get('behind'):
                week.append(row('trial', f'{lb} trial: {_plural(len(trial["behind"]), "item")} behind', signed, 'Behind', 'bad', 'trial', trial['id'], 2))

        # Ready for what's next.
        ready = ''
        if not trial and not start_soon and g['all']:
            on = f'Crushing It on all {g["rated"]} positions rated'
            if level == 'member' and key(name) not in waiting and key(name) in due:
                ready = 'certify'       # all green at two cutoffs in a row (cert_watch.py has the row)
            elif level == 'cert_member' and may.get('start'):
                ready = 'trainer'
                week.append(row('trainer', 'Ready for a Trainer trial', f'Certified · {on}', 'Ready', 'warn', 'start', '', 9))

        # Where they are, once each.
        side = (new or {}).get('side') or g['side']
        floor = 'Kitchen' if side == 'boh' else 'Front'
        if trial:
            waits = trial.get('begun') is False
            stage, sub = 'trial', f'{(kinds.get(trial["kind"]) or {}).get("label", "")} trial · ' + ('getting ready' if waits else f'day {max(1, trial["day"])} of {trial["length"]}')
        elif start_soon:
            stage, sub = 'soon', f'First shift {_words(_day(start_soon["firstShift"]))}' if _day(start_soon.get('firstShift')) else 'Not on the schedule yet'
        elif new:
            stage, sub = 'new', f'Day {day} · {floor}'
        elif level in ('trainer', 'cert_trainer', 'lead', 'cert_lead'):
            stage, sub = 'leaders', LEVEL_LABEL[level]
        else:
            stage = 'certified' if level == 'cert_member' else 'toward'
            sub = f'{floor} · {g["green"]} of {g["rated"]} positions green' if g['rated'] else 'No PEAs yet'
        who = {'name': name, 'stage': stage, 'sub': sub, 'ready': ready, 'side': side if (new or g['rated']) else '',
               'day': day, 'start': str(start or _day((start_soon or {}).get('firstShift')) or ''), 'shifts': len(shifts) if new else None, 'team': key(name) in on_team, 'lastPea': last_pea(ratings),
               'green': [g['green'], g['rated']], 'rung': ask['id'] if ask else '', 'rungLabel': ask['label'] if ask else '',
               'checkins': [{k: c[k] for k in ('id', 'date', 'by', 'byId', 'rung', 'how', 'note')} for c in reversed(held)][:6]}
        if new:
            plan = [w for w in new.get('plan') or () if w['status'] != 'next']
            who['weeks'] = [sum(1 for w in plan if w['status'] == 'done'), len(new.get('plan') or ())]
        stages[stage].append(who)
        everyone.append(who)

    plans = growth([p['name'] for p in everyone]) if growth else None
    for more in (plans, cert):
        if more:
            needs += more['needs']
            week += more['week']
    needs.sort(key=lambda r: (r['order'], key(r['name'])))
    week.sort(key=lambda r: (r['order'], key(r['name'])))
    for r in needs + week:
        r.pop('order')
    needy = {}
    for r in needs:
        needy.setdefault(key(r['name']), r)
    tag = lambda n, words, tone: {'text': f'{n} {words}', 'tone': tone} if n else None
    stage_rows = []
    for k, label in STAGES:
        who = stages[k]
        bad = sum(1 for p in who if key(p['name']) in needy)
        if k == 'soon':
            note = tag(sum(1 for r in week if r['kind'] == 'soon' and r['tag'] != 'Not scheduled'), 'this week', 'warn')
        elif k == 'trial':
            note = tag(sum(1 for r in needs if r['kind'] == 'trial'), 'to act on', 'bad')
        elif k == 'toward':
            note = tag(sum(1 for p in who if p['ready']), 'ready', 'warn')
        elif k == 'certified':
            note = tag(sum(1 for p in who if p['ready']), 'ready for a trial', 'warn')
        else:
            note = None
        if bad and k != 'trial':
            note = {'text': f'{bad} {"needs" if bad == 1 else "need"} you', 'tone': 'bad'}
        stage_rows.append({'key': k, 'label': label, 'n': len(who), 'note': note, 'people': [p['name'] for p in who]})

    has_eval = any(t_.get('stage') for t_ in trials)
    strip = []
    for k, label in TRIAL_STAGES:
        if k == 'evaluation' and not has_eval:
            continue            # Trials doesn't book evaluations yet
        rows = []
        for tr in trials:
            if trial_stage(tr) != k or (viewer and key(tr['name']) == key(viewer)):
                continue
            lb, ends = (kinds.get(tr['kind']) or {}).get('label', ''), _day(tr.get('ends'))
            sub = {'ready': f'{lb} · starts {_words(_day(tr["start"]))}' if _day(tr.get('start')) else lb,
                   'trial': f'{lb} · day {tr["day"]} of {tr["length"]}',
                   'evaluation': evaluation_words(tr) or f'{lb} · not booked yet',
                   'decision': f'Due by {_words(ends)}' if ends else lb}[k]
            rows.append({'id': tr['id'], 'name': tr['name'], 'sub': sub})
        strip.append({'key': k, 'label': label, 'trials': rows})

    return {'today': today, 'needs': needs, 'week': week, 'stages': stage_rows,
            'people': sorted(everyone, key=lambda p: key(p['name'])), 'trials': strip,
            'growth': plans and plans['card'], 'cert': cert and cert['card'],
            'numbers': dict(numbers or {}, checkins={'held': held_n, 'due': due_n}, team=len(everyone)),
            'may': {'start': bool(may.get('start')), 'decide': bool(may.get('decide'))}}


def clean(typ, d, me, director, today, names, checkins):
    """The event's data as it's kept, or Refused."""
    d = d if isinstance(d, dict) else {}
    text = lambda v, cap: re.sub(r'\s+', ' ', str(v or '')).strip()[:cap]
    if typ == 'undo':
        c = next((c for c in checkins if c['id'] == text(d.get('of'), 40)), None)
        if not c:
            raise Refused('That check-in isn’t here any more.', 404)
        if not director and c['byId'] != me['id']:
            raise Refused('Only the one who held it, a director or the Admin Team takes it off.', 403)
        return {'of': c['id']}
    name = next((n for n in names if key(n) == key(d.get('name'))), '')
    if not name:
        raise Refused('Pick someone on the team.')
    if key(name) == key(me['name']):
        raise Refused('Someone else holds your check-in.', 403)
    how, note = d.get('how'), text(d.get('note'), NOTE_MAX)
    if how not in HOWS:
        raise Refused('How are they doing?')
    if how == 'support' and not note:
        raise Refused('Say what they need, so the next leader knows.')
    rung = text(d.get('rung'), 12)
    known = {f'shifts{n}' for n in SHIFT_RUNGS} | {f'day{n}' for n in DAY_RUNGS}
    return {'name': name, 'date': today, 'rung': rung if rung in known else '', 'how': how, 'note': note}


class Store:
    """Every event in memory, read once from Firebase and written through;
    another server's events are picked up every SYNC_SECONDS, reading only
    what's new (ids start with their time)."""
    path, types, tag = PATH, EVENT_TYPES, 'TALENT'      # growth_api.Store has its own
    SYNC_SECONDS = 60
    OVERLAP_MS = 10 * 60 * 1000

    def __init__(self, ref):
        self.ref = ref
        self.lock = threading.RLock()
        self.reset()

    def reset(self):
        self.events, self.loaded, self.synced, self.last_at = {}, False, 0, 0

    def ensure(self, force=False):
        fresh = lambda: self.loaded and not force and time.time() - self.synced < self.SYNC_SECONDS
        if fresh():
            return
        with self.lock:
            if fresh():
                return
            try:
                ref = self.ref(self.path)
                if self.loaded and hasattr(ref, 'order_by_key'):
                    raw = ref.order_by_key().start_at(f'{max(0, self.last_at - self.OVERLAP_MS):013d}').get()
                else:
                    raw = ref.get()
            except Exception as e:
                print(f'[{self.tag}] not read: {type(e).__name__}')
                if self.loaded:
                    return
                raise Unavailable()
            for k, v in (raw or {}).items():
                if isinstance(v, dict) and v.get('id') == k and v.get('type') in self.types and isinstance(v.get('data'), dict):
                    self.events.setdefault(k, v)
                    self.last_at = max(self.last_at, v.get('at') or 0)
            self.loaded, self.synced = True, time.time()

    def by_cid(self, cid):
        return next((e for e in self.events.values() if cid and e.get('cid') == cid), None)

    def append(self, typ, me, data, cid):
        at = max(int(time.time() * 1000), self.last_at + 1)
        self.last_at = at
        ev = {'id': f'{at:013d}-{secrets.token_hex(3)}', 'at': at, 'type': typ, 'by': me['id'], 'byName': me['name'], 'data': data}
        if cid:
            ev['cid'] = cid
        try:
            self.ref(f'{self.path}/{ev["id"]}').set(ev)
        except Exception as e:
            print(f'[{self.tag}] event not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev
        return ev


def register(app, me, seen, access, director, sources, today, ref):
    """Add /api/talent to the app. `me()` the signed-in person ({id, name,
    role}) or None; `seen()` the same, or the person viewed under View as (the
    look alone); `access()` who keeps talent; `director()` a director,
    the manager PIN or the Admin Team; `sources(viewer)` build()'s arguments but the check-ins;
    `today()` the store's date (ISO); `ref(path)` a Firebase reference."""
    store = Store(ref)
    app.extensions['talent_store'] = store

    def who():
        p = me()
        if not p or not access():
            raise Refused('Directors, the admin team and Talent Leaders only.', 403)
        return p

    def held():
        with store.lock:
            return fold(list(store.events.values()))

    @app.after_request
    def _talent_never_cached(resp):
        if request.path.startswith('/api/talent'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _talent_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _talent_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. Try again in a moment.'}), 503

    def page(p):
        got = sources(p)
        out = build(today(), checkins=held(), viewer=p['name'], **got)
        for x in out['people']:
            for c in x['checkins']:
                c['mine'] = director() or c.pop('byId') == p['id']
                c.pop('byId', None)
        return out

    @app.route('/api/talent')
    def talent_get():
        p = who()
        store.ensure()
        return jsonify(page(seen() or p))

    @app.route('/api/talent/events', methods=['POST'])
    def talent_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = who()
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), re.sub(r'[^\w-]', '', str(body.get('cid') or ''))[:40]
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        store.ensure()
        names = [x['name'] for x in page(p)['people']] if typ == 'checkin' else []
        with store.lock:
            same = store.by_cid(cid)
            if same:                                    # sent again after losing signal: already kept
                return jsonify({'ok': True, 'id': same['id'], 'again': True})
            data = clean(typ, body.get('data'), p, director(), today(), names, held())
            ev = store.append(typ, p, data, cid)
        return jsonify({'ok': True, 'id': ev['id']})
