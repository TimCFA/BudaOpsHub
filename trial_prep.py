"""A trial as one path (Tim, Dec 23 2026: "a button a director can push to
open up a checklist of pre-work to get the trial started and ensure they have
all the resources and touchpoints they need to be successful in the trial",
and "completing the actual evaluation in operations hub"; of two mock-ups he
picked A, "One path on the trial page").

The lists and the evaluation's areas, and the plain rules over them; the
events, who may do what and the routes are trials_api.py's.

The pre-work lists are the build's draft (Passwords and keys are Tim's: "access
to passwords and keys if they ... are entering the a team lead trial"); the
talent director changes them on the Trials page. The areas are the playbooks'
own: the Trainer's five pillars (Trainer Playbook p.8-9), the Team Lead's five
core responsibilities (Leadership Playbook p.13) and, for a Team Member, the
3H values (Trainer Playbook p.7), until Tim's paper evaluations are in.
"""
import hashlib
import re

GROUPS = ('resources', 'touch')
PASS_SCORE = 2.5                 # out of 3, the Certification Review's own bar (forms_api.CERT_PASS)
MAX_ITEMS = 20

# how: tick (done or not), book (a date and a time), coach (done once there is
# one), eval (done once the evaluation is booked). who: 'admin' is the Admin
# Team's (or a director's) to tick. day: the day of the trial to offer.
_COACH = {'id': 'coach', 'group': 'touch', 'how': 'coach', 'label': 'Coach picked and told', 'about': 'Who signs most of it off'}
_KICKOFF = {'id': 'kickoff', 'group': 'touch', 'how': 'book', 'day': 1, 'label': 'Kickoff sit-down', 'about': 'What the trial looks like, and why them'}
_EVAL = {'id': 'eval', 'group': 'touch', 'how': 'eval', 'label': 'Evaluation booked', 'about': 'The date they are working toward'}
PREP = {
    'member': [
        {'id': 'plan', 'group': 'resources', 'how': 'tick', 'label': 'Training plan set', 'about': 'Their positions, week by week, on New Hires'},
        {'id': 'pathway', 'group': 'resources', 'how': 'tick', 'label': 'Pathway assigned', 'about': 'New Hire and Certified Team Member'},
        _COACH, _KICKOFF,
        {'id': 'pairing', 'group': 'touch', 'how': 'tick', 'label': 'Trainer paired', 'about': 'For their first week on each position'},
        _EVAL],
    'trainer': [
        {'id': 'playbook', 'group': 'resources', 'how': 'tick', 'label': 'Trainer Playbook in hand', 'about': 'Theirs to keep'},
        {'id': 'pathway', 'group': 'resources', 'how': 'tick', 'label': 'Trainer path assigned in Pathway', 'about': 'So the modules are open on Day 1'},
        {'id': 'levelset', 'group': 'resources', 'how': 'tick', 'label': 'Can submit PEAs in Levelset', 'about': 'Trainer access turned on'},
        _COACH, _KICKOFF,
        {'id': 'mentee', 'group': 'touch', 'how': 'tick', 'label': 'Paired with a new hire', 'about': 'Their first mentee'},
        {'id': 'checkpoint', 'group': 'touch', 'how': 'book', 'day': 21, 'label': 'Day 21 checkpoint booked', 'about': 'With a director'},
        _EVAL],
    'lead': [
        {'id': 'passwords', 'group': 'resources', 'how': 'tick', 'who': 'admin', 'label': 'Passwords shared', 'about': 'The Admin Team. A tick only, never type one here'},
        {'id': 'keys', 'group': 'resources', 'how': 'tick', 'who': 'admin', 'label': 'Keys handed over', 'about': 'The Admin Team'},
        {'id': 'playbook', 'group': 'resources', 'how': 'tick', 'label': 'Leadership Playbook in hand', 'about': 'Theirs to keep'},
        {'id': 'pathway', 'group': 'resources', 'how': 'tick', 'label': 'Team Leader path assigned in Pathway', 'about': 'So the modules are open on Day 1'},
        {'id': 'genius', 'group': 'resources', 'how': 'tick', 'label': 'Working Genius assessment sent', 'about': 'The playbook has it in Weeks 1–2'},
        _COACH, _KICKOFF, _EVAL],
}
KEEP = ('coach', 'eval')         # never taken off a list: the trial can't run without them

AREAS = {
    'member': [
        {'id': 'hospitality', 'title': 'Hospitality', 'about': 'Makes every guest and teammate feel cared for'},
        {'id': 'hustle', 'title': 'Hustle', 'about': 'Moves with urgency and keeps the position right'},
        {'id': 'humility', 'title': 'Humility', 'about': 'Takes coaching well and puts the team first'},
    ],
    'trainer': [
        {'id': 'engage', 'title': 'Engage with Energy', 'about': 'Sets the tone, and is a new hire’s first friend'},
        {'id': 'model', 'title': 'Model Excellence', 'about': 'Works each position the way its card says'},
        {'id': 'train', 'title': 'Train with Clarity', 'about': 'Demonstrate, Imitate, Repeat, with the why'},
        {'id': 'celebrate', 'title': 'Celebrate & Challenge', 'about': 'Praise and correction in the moment'},
        {'id': 'grow', 'title': 'Grow the Future', 'about': 'Honest PEAs, and spots who is next'},
    ],
    'lead': [
        {'id': 'zone', 'title': 'Lead the Zone', 'about': 'Runs any part of the day, not only their favorite'},
        {'id': 'team', 'title': 'Engage the Team', 'about': 'People do better work on their shifts'},
        {'id': 'guest', 'title': 'Champion Guest Experience', 'about': 'Sees the guest first, and recovers quickly'},
        {'id': 'standards', 'title': 'Hold the Standards', 'about': 'Coaches with facts, and follows through'},
        {'id': 'self', 'title': 'Lead Yourself First', 'about': 'Asks for feedback and acts on it'},
    ],
}


def text(v, cap):
    return re.sub(r'\s+', ' ', v).strip()[:cap] if isinstance(v, str) else ''


def list_for(kind, saved):
    """The kind's pre-work: the talent director's list where there is one."""
    return [dict(i) for i in (saved.get(kind) or PREP[kind])]


def clean_list(kind, items):
    """A changed list as it's kept, or None. An item of the hub's own keeps
    how it is done; one typed in is a tick."""
    if not isinstance(items, list) or len(items) > MAX_ITEMS:
        return None
    base, out, seen = {i['id']: i for i in PREP[kind]}, [], set()
    for it in items:
        if not isinstance(it, dict):
            return None
        label = text(it.get('label'), 80)
        known = base.get(it.get('id'))
        if known:
            row = dict(known)
        elif label:
            row = {'id': 'x' + hashlib.sha256(label.lower().encode()).hexdigest()[:8], 'how': 'tick', 'label': label, 'about': '',
                   'group': it.get('group') if it.get('group') in GROUPS else 'resources'}
        else:
            return None
        if row['id'] not in seen:
            seen.add(row['id'])
            out.append(row)
    return out if all(k in seen for k in KEEP) else None


def average(scores, kind):
    """The mean of every area's score to two places, or None until all are in."""
    got = [scores.get(a['id']) for a in AREAS[kind]]
    return round(sum(got) / len(got), 2) if all(got) else None


def clean_scores(kind, d):
    ids = {a['id'] for a in AREAS[kind]}
    if not isinstance(d, dict) or not d:
        return None
    out = {}
    for k, v in d.items():
        if k not in ids or isinstance(v, bool) or v not in (1, 2, 3):
            return None
        out[k] = int(v)
    return out
