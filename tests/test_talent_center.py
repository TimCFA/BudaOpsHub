"""The Talent command center (Tim, Dec 23 2026: he picked A, "Who needs you"):
talent_api.py, app.py /api/talent, talent-center.js.

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef). Every name here is made up.
"""
import os
import re
import shutil
import subprocess
import sys
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import talent_api as T  # noqa: E402
import trials_api  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TODAY = '2026-12-23'                      # a Wednesday
NOW = date(2026, 12, 23)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def ago(n):
    return (NOW - timedelta(days=n)).isoformat()


def held(name, days_ago, rung='', how='well', note=''):
    return {'id': f'{days_ago}-{name}', 'at': 1, 'date': ago(days_ago), 'by': 'Tess Lane', 'byId': 'tess', 'name': name,
            'rung': rung, 'how': how, 'note': note}


def new(name, day, shifts=(), plan=()):
    """A new hire on New Hires' report; shifts as days ago."""
    return {'name': name, 'side': 'foh', 'day': day, 'days': [{'date': ago(n)} for n in sorted(shifts)], 'plan': list(plan)}


def greens(n, score=3):
    return {'name': 'x', 'ratings': [('2026-12-10T12:00', p, score, 'Eli') for p in T.FOH[:n]]}


def trial(name, status, **kw):
    return dict({'id': 't1', 'kind': 'trainer', 'name': name, 'coach': 'Eli Brooks', 'day': 27, 'length': 30, 'start': ago(26),
                 'ends': '2026-12-26', 'status': status, 'done': 20, 'total': 23, 'ready': None, 'behind': []}, **kw)


def page(people, report=None, checkins=(), trials=(), profiles=None, levels=None, peas=None, **kw):
    people = [{'name': n, 'role': r} for n, r in people]
    kw.setdefault('may', {'start': True, 'decide': True})
    return T.build(TODAY, people, profiles or {}, T.key, levels or {}, report or {}, lambda n, h: None, list(trials),
                   trials_api.KINDS, lambda n: (peas or {}).get(n), list(checkins), **kw)


class TheLadder(unittest.TestCase):
    def ask(self, start_ago, shifts=(), checkins=()):
        days = sorted(ago(n) for n in shifts)
        return T.open_checkin(T.rungs(NOW - timedelta(days=start_ago), days), list(checkins), NOW)

    def test_shifts_then_days(self):
        got = T.rungs(date(2026, 12, 1), [f'2026-12-{d:02d}' for d in range(1, 16)])
        self.assertEqual([(r['id'], r['due'].isoformat()) for r in got],
                         [('shifts5', '2026-12-05'), ('shifts15', '2026-12-15'), ('day30', '2026-12-30'),
                          ('day90', '2027-02-28'), ('day180', '2027-05-29')])

    def test_only_the_latest_one_reached_is_asked_for(self):
        got = self.ask(31, shifts=range(1, 32, 2))      # past 5 and 15 shifts and day 30
        self.assertEqual((got['id'], got['late']), ('day30', 2))

    def test_one_held_a_week_early_covers_it_and_an_older_one_does_not(self):
        self.assertIsNone(self.ask(30, checkins=[held('A', 6)]))
        self.assertEqual(self.ask(30, checkins=[held('A', 12)])['id'], 'day30')

    def test_one_nobody_held_leaves_after_two_weeks(self):
        self.assertEqual(self.ask(29 + T.LATE_DAYS)['id'], 'day30')
        self.assertIsNone(self.ask(30 + T.LATE_DAYS))

    def test_coming_up_this_week(self):
        got = self.ask(26)
        self.assertEqual((got['id'], got['late']), ('day30', -3))
        self.assertIsNone(self.ask(15))

    def test_needs_support_comes_back_in_a_week(self):
        self.assertEqual(self.ask(50, checkins=[held('A', 9, how='support', note='x')])['id'], 'back')
        self.assertIsNone(self.ask(50, checkins=[held('A', 9, how='support', note='x'), held('A', 2)]))

    def test_a_check_in_taken_off_no_longer_counts(self):
        ev = [{'id': '1', 'type': 'checkin', 'data': {'name': 'A', 'date': TODAY, 'how': 'well'}}, {'id': '2', 'type': 'undo', 'data': {'of': '1'}}]
        self.assertEqual(T.fold(ev), [])
        self.assertEqual(len(T.fold(ev[:1])), 1)


class ThePage(unittest.TestCase):
    def test_needs_you_and_this_week(self):
        out = page([('Maya Flores', 'member'), ('Theo Grant', 'member'), ('Jordan Wells', 'member'), ('Ana Cruz', 'member')],
                   report={'people': [new('Maya Flores', 32, shifts=(20, 10, 3)),
                                      new('Theo Grant', 12, plan=[{'week': 1, 'position': 'Host', 'status': 'behind', 'from': '2026-12-14', 'scheduled': 3}])],
                           'starting': [{'name': 'Ana Cruz', 'firstShift': '2026-12-28'}]},
                   trials=[trial('Jordan Wells', 'decide')])
        self.assertEqual([(r['name'], r['do'], r['tag']) for r in out['needs']],
                         [('Maya Flores', 'checkin', '2 days late'), ('Jordan Wells', 'decide', 'Decision due'), ('Theo Grant', 'plan', 'Missed week')])
        self.assertEqual([(r['name'], r['do'], r['tag']) for r in out['week']], [('Ana Cruz', 'ready', 'Starts Mon')])

    def test_a_week_missed_earlier_is_not_asked_about_again(self):
        plan = [{'week': 1, 'position': 'Host', 'status': 'behind', 'from': '2026-12-07', 'scheduled': 3}]
        self.assertEqual(page([('Theo Grant', 'member')], report={'people': [new('Theo Grant', 12, plan=plan)]})['needs'], [])

    def test_everyone_is_in_one_stage(self):
        out = page([('A A', 'member'), ('B B', 'member'), ('C C', 'member'), ('D D', 'member'), ('E E', 'trainer'), ('F F', 'lead'),
                    ('G G', 'director'), ('H H', 'admin')],
                   report={'people': [new('B B', 20)], 'starting': [{'name': 'A A', 'firstShift': ''}]},
                   levels={'d d': {'level': 'cert_member'}}, trials=[trial('F F', 'ontrack', kind='lead')])
        self.assertEqual({s['key']: s['people'] for s in out['stages']},
                         {'soon': ['A A'], 'new': ['B B'], 'toward': ['C C'], 'certified': ['D D'], 'trial': ['F F'], 'leaders': ['E E']})
        self.assertEqual(out['numbers']['team'], 6)          # directors and the Admin Team aren't on it

    def test_ready_to_certify_then_for_a_trial(self):
        peas = {'L L': greens(4), 'C C': greens(4), 'P P': greens(4, 2.5), 'N N': greens(2)}
        who = [(n, 'member') for n in peas]
        ready = lambda out: {p['name']: p['ready'] for p in out['people'] if p['ready']}
        # All green is ready to certify only once the month's cutoffs say so (cert_watch.py).
        out = page(who, levels={'c c': {'level': 'cert_member'}}, peas=peas)
        self.assertEqual([(r['name'], r['do']) for r in out['week']], [('C C', 'start')])
        self.assertEqual(ready(out), {'C C': 'trainer'})
        due = lambda: {'needs': [], 'week': [], 'due': ['L L', 'P P'], 'card': {}}
        self.assertEqual(ready(page(who, peas=peas, watch=due)), {'L L': 'certify'})
        out = page(who, levels={'c c': {'level': 'cert_member'}}, peas=peas, certs=['L L'], may={}, watch=due)
        self.assertEqual((out['week'], ready(out)), ([], {}))       # with the Admin Team already; this person starts no trials

    def test_a_schedule_name_and_a_pin_name_are_one_person(self):
        out = page([('Samuel Ortiz', 'member')], profiles={'samuel ortiz': {'name': 'Samuel Ortiz', 'scheduleName': 'Sam Ortiz'}},
                   report={'people': [new('Sam Ortiz', 30)]})
        self.assertEqual([p['name'] for p in out['people']], ['Samuel Ortiz'])
        self.assertEqual(out['needs'][0]['what'], 'Day 30 check-in')

    def test_nobody_sees_themselves(self):
        out = page([('Tess Lane', 'lead')], trials=[trial('Tess Lane', 'decide')], viewer='Tess Lane')
        self.assertEqual((out['needs'], out['people']), ([], []))
        self.assertFalse([t for c in out['trials'] for t in c['trials']])

    def test_check_ins_held_this_month(self):
        people = [('A A', 'member'), ('B B', 'member')]
        rep = {'people': [new('A A', 33), new('B B', 33)]}
        self.assertEqual(page(people, report=rep, checkins=[held('A A', 1, 'day30')])['numbers']['checkins'], {'held': 1, 'due': 2})

    def test_a_trial_waiting_for_its_evaluation_or_its_day_one_needs_someone(self):
        def rows(**kw):
            out = page([('A A', 'member')], trials=[trial('A A', kw.pop('status', 'ontrack'), **kw)])
            return [(r['tag'], r['do']) for r in out['needs'] if r['kind'] == 'trial'], [r['tag'] for r in out['week'] if r['kind'] == 'trial']
        self.assertEqual(rows(status='decide', stage='evaluation', evaluation=None, needsEval=True, begun=True), ([('Not booked', 'trial')], []))
        self.assertEqual(rows(status='decide', stage='evaluation', evaluation=None, needsEval=False, begun=True)[0][0][0], 'Decision due')
        late = dict(status='prep', stage='ready', begun=False, start=TODAY, prep=[{}, {}], prepDone=1, behind=['x'])
        self.assertEqual(rows(**late), ([('Day 1 waiting', 'trial')], []))
        ahead = (date.fromisoformat(TODAY) + timedelta(days=3)).isoformat()
        self.assertEqual(rows(**dict(late, start=ahead)), ([], ['Pre-work']))

    def test_trials_say_their_own_stage_once_they_have_one(self):
        cols = lambda *t: [c['key'] for c in page([('A A', 'member')], trials=t)['trials']]
        self.assertEqual(cols(trial('A A', 'ontrack')), ['ready', 'trial', 'decision'])
        t = trial('A A', 'ontrack', stage='evaluation', evaluation={'date': '2026-12-28', 'time': '14:00'})
        out = page([('A A', 'member')], trials=[t])
        self.assertEqual(out['trials'][2]['trials'][0]['sub'], 'Mon, Dec 28 · 2:00 PM')
        self.assertEqual((out['week'][0]['what'], out['week'][0]['tag']), ('Trainer evaluation', 'Mon'))

    def test_hires_here_at_90_days_is_turnovers_rule(self):
        data = {'hires': {'1': {'name': 'A', 'date': ago(200)}, '2': {'name': 'B', 'date': ago(200)}, '3': {'name': 'C', 'date': ago(200)},
                          '4': {'name': 'D', 'date': ago(30)}, '5': {'name': 'E', 'date': ago(500)}},
                'departures': {'1': {'name': 'A', 'lastDay': ago(150), 'status': 'logged'}, '2': {'name': 'B', 'lastDay': ago(50), 'status': 'logged'},
                               '3': {'name': 'C', 'noticed': ago(150), 'status': 'dismissed'}}}
        self.assertEqual(T.kept_90(data, NOW), {'pct': 67, 'of': 3})
        self.assertIsNone(T.kept_90({}, NOW))


class FakeRef:
    data = {}

    def __init__(self, path):
        self.path = path.strip('/')

    def get(self, *a, **k):
        if self.path in self.data:
            return self.data[self.path]
        pre = self.path + '/'
        return {p[len(pre):]: v for p, v in self.data.items() if p.startswith(pre)} or None

    def set(self, value):
        self.data[self.path] = value


class Server(unittest.TestCase):
    def setUp(self):
        FakeRef.data = {}
        self.keep = {n: getattr(appmod, n) for n in ('_ensure_cache', '_pass_people', '_profiles_all', '_trainee_hours_live', '_trainee_hours_kept',
                                                     '_left_team', '_new_hire_peas', '_trainee_plans', '_talent_trials', '_badges_today', '_area_lead',
                                                     '_turnover_all', '_scoreboard_ratings', '_read_sections')}
        self.ref, appmod.db.reference = appmod.db.reference, lambda p='/': FakeRef(p)
        prof = {appmod._profile_key('Maya Flores'): {'name': 'Maya Flores', 'hireDate': ago(29)}}
        fakes = {'_ensure_cache': lambda *a, **k: True, '_profiles_all': lambda: prof, '_trainee_hours_live': lambda: ({}, {'foh': {}, 'boh': {}}, {}),
                 '_pass_people': lambda: [{'id': 'm', 'name': 'Maya Flores', 'role': 'member'}, {'id': 'l', 'name': 'Lia Park', 'role': 'lead'}],
                 '_trainee_hours_kept': lambda since=None: {ago(29): [['Maya Flores', 'foh', 'OMD', 300, 0]]}, '_left_team': lambda *a: [],
                 '_new_hire_peas': lambda pea, **k: (lambda n: {'name': None, 'ratings': []}, None), '_trainee_plans': lambda: {},
                 '_talent_trials': lambda: ([], None), '_badges_today': lambda: TODAY, '_area_lead': lambda a: self.talent,
                 '_turnover_all': lambda: {'hires': {'1': {'name': 'A', 'date': ago(200)}}}, '_scoreboard_ratings': lambda: None, '_read_sections': lambda: {}}
        for n, f in fakes.items():
            setattr(appmod, n, f)
        # register() was handed _badges_today itself, so the check-in's own date is the real day.
        self.talent = False
        self.store = appmod.app.extensions['talent_store']
        self.store.reset()
        self.c = appmod.app.test_client()

    def tearDown(self):
        for n, f in self.keep.items():
            setattr(appmod, n, f)
        appmod.db.reference = self.ref
        self.store.reset()

    def as_(self, name, role, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            s['user'] = {'name': name, 'role': role}
            if manager:
                s['manager'] = s['director'] = True

    def send(self, typ, data, cid='c1'):
        return self.c.post('/api/talent/events', json={'type': typ, 'cid': cid, 'data': data})

    def test_who_opens_it(self):
        self.assertEqual(self.c.get('/api/talent').status_code, 403)
        for role in ('member', 'trainer', 'lead'):
            self.as_('Lia Park', role)
            self.assertEqual(self.c.get('/api/talent').status_code, 403)
            self.assertEqual(self.send('checkin', {'name': 'Maya Flores', 'how': 'well'}).status_code, 403)
        self.as_('Alex Morgan', 'director', manager=True)
        r = self.c.get('/api/talent')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers['Cache-Control'], 'no-store')
        self.assertIn('kept', r.get_json()['numbers'])

    def test_a_talent_leader_sees_it_without_retention(self):
        self.talent = True
        self.as_('Lia Park', 'lead')
        got = self.c.get('/api/talent').get_json()
        self.assertNotIn('kept', got['numbers'])
        self.assertEqual(got['may'], {'start': True, 'decide': False})
        self.assertEqual([p['name'] for p in got['people']], ['Maya Flores'])       # never themselves

    def test_a_check_in_is_kept_once_and_taken_off(self):
        self.talent = True
        self.as_('Lia Park', 'lead')
        self.assertEqual(self.send('checkin', {'name': 'Maya Flores', 'how': 'support'}).status_code, 400)      # says what they need
        self.assertEqual(self.send('checkin', {'name': 'Lia Park', 'how': 'well'}).status_code, 400)            # never their own
        self.assertEqual(self.send('checkin', {'name': 'Not Here', 'how': 'well'}).status_code, 400)
        got = self.send('checkin', {'name': 'maya flores', 'how': 'well', 'rung': 'day30', 'note': ' Loves  OMD '}).get_json()
        self.assertTrue(self.send('checkin', {'name': 'Maya Flores', 'how': 'well'}).get_json()['again'])
        self.assertEqual(len([p for p in FakeRef.data if p.startswith(T.PATH)]), 1)
        c = self.c.get('/api/talent').get_json()['people'][0]['checkins'][0]
        self.assertEqual((c['by'], c['note'], c['rung'], c['mine']), ('Lia Park', 'Loves OMD', 'day30', True))
        self.assertNotIn('byId', c)
        self.as_('Tess Lane', 'lead')
        self.assertEqual(self.send('undo', {'of': got['id']}, 'c2').status_code, 403)
        self.as_('Alex Morgan', 'director', manager=True)
        self.assertEqual(self.send('undo', {'of': got['id']}, 'c3').status_code, 200)
        self.assertEqual(self.c.get('/api/talent').get_json()['people'][-1]['checkins'], [])

    def test_a_failed_write_is_said(self):
        self.as_('Alex Morgan', 'director', manager=True)
        self.c.get('/api/talent')
        self.store.ref, was = (lambda p: (_ for _ in ()).throw(RuntimeError())), self.store.ref
        try:
            self.assertEqual(self.send('checkin', {'name': 'Maya Flores', 'how': 'well'}).status_code, 503)
        finally:
            self.store.ref = was
        self.assertEqual(self.send('checkin', {'name': 'Maya Flores', 'how': 'well'}).status_code, 200)


class Wired(unittest.TestCase):
    js = read('static', 'js', 'talent-center.js')

    def test_the_page_loads_it_and_talent_opens_it(self):
        html, nav = read('cfa-buda-ops-hub-complete.html'), read('static', 'js', 'bottom-nav.js')
        self.assertIn('/static/js/talent-center.js" defer', html)
        self.assertIn('/static/css/talent-center.css', html)
        self.assertIn("if(typeof tcShown === 'function' && tcShown()){\n      tcActivate(", nav)
        # A way in: the first row of its own group in Hub and the sidebar.
        self.assertIn("const own = g.key === 'talent' && typeof tcShown === 'function' && tcShown() ? ['talent'] : [];", nav)

    def test_every_row_has_its_button(self):
        does = set(re.findall(r"'(checkin|plan|decide|trial|ready|start|follow|stuck|goal|cert|certbook)'", read('talent_api.py') + read('cert_watch.py') + ' '.join(re.findall(r"'(?:bad|warn)', '\w+'", read('growth_api.py')))))
        labels = set(re.findall(r"(\w+): '", re.search(r'const TC_DO = \{(.*?)\};', self.js).group(1)))
        self.assertEqual(does, labels)

    def test_view_as_changes_nothing(self):
        for fn in ('async function tcSave(){', 'function tcStartTrial(name, kind){', "if((b = q('[data-tc-undo]'))){"):
            at = self.js.index(fn)
            self.assertIn('tcLooking()', self.js[at:at + 400])

    def test_the_rules_every_page_keeps(self):
        self.assertNotRegex(self.js, r'(?<!hub)\bconfirm\(')
        self.assertNotIn('<select', self.js)
        self.assertNotIn('—', self.js)

    @unittest.skipUnless(shutil.which('node'), 'node')
    def test_it_parses(self):
        self.assertEqual(subprocess.run(['node', '--check', os.path.join(ROOT, 'static', 'js', 'talent-center.js')]).returncode, 0)


if __name__ == '__main__':
    unittest.main()
