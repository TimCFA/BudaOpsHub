"""Trials (Tim, Dec 3 2026): trials_api.py and trials.js, the Trainer and
Team Lead trial trackers rebuilt from scratch on the playbooks; and trial_prep.py
and trial-path.js, each trial as one path (Dec 23 2026).

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef). Every name here is made up.
"""
import os
import re
import sys
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import forms_api  # noqa: E402
import trial_prep as PATH  # noqa: E402
import trials_api as TR  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        if self.path in store:
            return store[self.path]
        out = {}
        for p, v in store.items():
            if p.startswith(self.path + '/'):
                rest = p[len(self.path) + 1:]
                if '/' not in rest:
                    out[rest] = v
        return out or None

    def set(self, value):
        store[self.path] = value


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def start_ev(eid, kind, name, start, coach=''):
    return {'id': eid, 'at': 1, 'type': 'start', 'byName': 'Dana Price', 'data': {'kind': kind, 'name': name, 'coach': coach, 'start': start}}


def ev(eid, typ, **data):
    return {'id': eid, 'at': 2, 'type': typ, 'byName': data.pop('by', 'Jordan Ellis'), 'data': data}


def iso(d):
    return d.isoformat()


class Rules(unittest.TestCase):
    def test_playbooks_keep_every_item_from_the_old_trackers(self):
        self.assertEqual(len(TR.KINDS['trainer']['items']), 23)
        self.assertEqual(len(TR.KINDS['lead']['items']), 32)
        for kind in TR.KINDS.values():                     # a Team Member's has none: their plan is on New Hires
            ids = [i['id'] for i in kind['items']]
            self.assertEqual(len(ids), len(set(ids)))
            periods = {p['id'] for p in kind['periods']}
            for it in kind['items']:
                self.assertIn(it['period'], periods, it['id'])
            # the periods cover every day of the trial, in order, with no gap
            days = [d for p in kind['periods'] for d in range(p['first'], p['last'] + 1)]
            self.assertEqual(days, list(range(1, kind['days'] + 1)))

    def test_a_week_that_ended_with_items_open_is_behind(self):
        t = TR.fold([start_ev('001', 'trainer', 'Maya Torres', '2026-11-21')])['001']
        v = TR.view(t, '2026-12-03')                     # day 13, week 2
        self.assertEqual(v['day'], 13)
        self.assertEqual(v['period'], 2)
        wk1 = [i['id'] for i in TR.KINDS['trainer']['items'] if i['period'] == 1]
        self.assertEqual(sorted(v['behind']), sorted(wk1))
        self.assertEqual(v['status'], 'behind')
        self.assertIn(v['next'], wk1)                    # what's late comes first

    def test_on_the_rise_signs_off_and_not_yet_keeps_it_open(self):
        wk1 = [i['id'] for i in TR.KINDS['trainer']['items'] if i['period'] == 1]
        evs = [start_ev('001', 'trainer', 'Maya Torres', '2026-11-21')]
        for n, it in enumerate(wk1):
            evs.append(ev(f'01{n:02d}', 'mark', trial='001', item=it, grade=2, note=''))
        evs.append(ev('0200', 'mark', trial='001', item=wk1[0], grade=1, note='Again on Friday'))
        v = TR.view(TR.fold(evs)['001'], '2026-12-03')
        self.assertEqual(v['behind'], [wk1[0]])
        row = next(i for i in v['items'] if i['id'] == wk1[0])
        self.assertEqual(row['state'], 'notyet')
        self.assertEqual(len(row['history']), 1)         # the earlier sign-off is kept
        self.assertEqual(v['done'], len(wk1) - 1)

    def test_the_last_days_need_a_decision_and_extend_adds_two_weeks(self):
        evs = [start_ev('001', 'lead', 'Luis Romero', '2026-09-08')]
        v = TR.view(TR.fold(evs)['001'], '2026-12-03')
        self.assertEqual(v['day'], 87)
        self.assertEqual(v['status'], 'decide')
        self.assertEqual(v['ends'], '2026-12-06')
        evs.append(ev('002', 'decide', trial='001', outcome='extend', note='Cash handling', by='Dana Price'))
        v = TR.view(TR.fold(evs)['001'], '2026-12-03')
        self.assertEqual(v['length'], 104)
        self.assertEqual(v['ends'], '2026-12-20')
        self.assertIsNone(v['decision'])
        evs.append(ev('003', 'decide', trial='001', outcome='certify', note='', by='Dana Price'))
        v = TR.view(TR.fold(evs)['001'], '2026-12-03')
        self.assertEqual(v['status'], 'certified')
        self.assertEqual(len(v['decisions']), 2)

    def test_board_puts_what_needs_someone_first_and_leaves_out_removed(self):
        evs = [start_ev('001', 'trainer', 'Sam Okafor', '2026-11-28'),
               start_ev('002', 'lead', 'Luis Romero', '2026-09-08'),
               start_ev('003', 'trainer', 'Ana Ruiz', '2026-11-28'),
               ev('004', 'remove', trial='003')]
        open_, finished = TR.board(TR.fold(evs), '2026-12-03')
        self.assertEqual([v['name'] for v in open_], ['Luis Romero', 'Sam Okafor'])
        self.assertEqual(finished, [])

    def test_a_mark_clears_ready(self):
        evs = [start_ev('001', 'trainer', 'Sam Okafor', '2026-11-28'), ev('002', 'ready', trial='001', by='Sam Okafor')]
        self.assertTrue(TR.fold(evs)['001']['ready'])
        evs.append(ev('003', 'mark', trial='001', item=TR.KINDS['trainer']['items'][0]['id'], grade=3, note=''))
        self.assertIsNone(TR.fold(evs)['001']['ready'])


class CarryOver(unittest.TestCase):
    PEOPLE = {
        'trainerTrainees': [{'id': 't1', 'name': 'Maya Torres', 'coach': 'Jordan Ellis', 'startDate': '2026-11-21'},
                            {'id': 't2', 'name': '', 'startDate': '2026-11-21'}],
        'trainerProgress': {'t1': {'w1-heart': {'status': 'mastered'},
                                   'w1-3h': {'status': 'in_progress'},
                                   'w2-oreo': {'status': 'struggled', 'notes': 'Softened the middle'},
                                   'gone': {'status': 'mastered'}}},
        'teamLeadTrainees': [{'id': 'l1', 'name': 'Luis Romero', 'startDate': '2026-09-08'}],
        'teamLeadProgress': {},
    }

    def setUp(self):
        store.clear()

    def test_old_trials_carry_over_once_with_the_same_ids(self):
        ids = [i['id'] for i in TR.KINDS['trainer']['items']]
        people = dict(self.PEOPLE)
        people['trainerProgress'] = {'t1': {ids[0]: {'status': 'mastered'}, ids[1]: {'status': 'in_progress'},
                                            ids[2]: {'status': 'struggled', 'notes': 'Softened the middle'},
                                            'gone': {'status': 'mastered'}}}
        evs = TR.legacy_events(people)
        self.assertEqual([e['id'] for e in evs], [e['id'] for e in TR.legacy_events(people)])
        starts = [e for e in evs if e['type'] == 'start']
        marks = [e for e in evs if e['type'] == 'mark']
        self.assertEqual(sorted(e['data']['name'] for e in starts), ['Luis Romero', 'Maya Torres'])
        self.assertEqual(sorted((e['data']['item'], e['data']['grade']) for e in marks), sorted([(ids[0], 3), (ids[2], 1)]))
        self.assertTrue(all(s['id'] < m['id'] for s in starts for m in marks))   # a start folds before its marks
        t = TR.fold(evs)
        maya = next(v for v in t.values() if v['name'] == 'Maya Torres')
        self.assertEqual(len(maya['marks']), 2)

        s = TR.Store(FakeRef)
        s.ensure()
        s.carry_over(lambda: people)
        n = len([k for k in store if k.startswith('trials/events/')])
        self.assertEqual(n, len(evs))
        self.assertTrue(store.get('trials/imported'))
        s2 = TR.Store(FakeRef)                            # another server, or a restart
        s2.ensure()
        s2.carry_over(lambda: (_ for _ in ()).throw(AssertionError('read again')))
        self.assertEqual(len([k for k in store if k.startswith('trials/events/')]), n)

    def test_a_failed_read_does_not_mark_it_done(self):
        s = TR.Store(FakeRef)
        s.ensure()

        def broken():
            raise RuntimeError('sections not loaded')
        s.carry_over(broken)
        self.assertNotIn('trials/imported', store)
        self.assertFalse(s.imported)


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        store['trials/imported'] = {'at': 1, 'events': 0}
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        appmod.app.extensions['trials_store'].reset()
        self.c = appmod.app.test_client()
        self.today = date.fromisoformat(appmod._badges_today())

    def tearDown(self):
        appmod.db.reference = self.was
        appmod.app.extensions['trials_store'].reset()

    def as_(self, name=None, role=None, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def send(self, typ, data, cid=''):
        return self.c.post('/api/trials/events', json={'type': typ, 'cid': cid, 'data': data})

    def start(self, name='Sam Okafor', kind='trainer', days_ago=5):
        self.as_('Dana Price', 'director')
        r = self.send('start', {'kind': kind, 'name': name, 'coach': 'Jordan Ellis', 'start': iso(self.today - timedelta(days=days_ago))})
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()['id']

    def score(self, tid, kind, grade, notes=None):
        return self.send('score', {'trial': tid, 'scores': {a['id']: grade for a in PATH.AREAS[kind]}, 'notes': notes or {}})

    def next_day(self, n):
        d = self.today + timedelta(days=n)
        return iso(d + timedelta(days=1) if d.weekday() == 6 else d)          # closed Sundays

    # ----- One path: pre-work, evaluation, decision (Tim, Dec 23 2026) -----

    def test_day_one_waits_for_the_pre_work(self):
        self.as_('Dana Price', 'director')
        r = self.send('start', {'kind': 'lead', 'name': 'Luis Romero', 'coach': '', 'start': self.next_day(3)})
        t = r.get_json()['trial']
        tid = t['id']
        self.assertEqual((t['stage'], t['status'], t['begun'], t['prepDone']), ('ready', 'prep', False, 0))
        item = TR.KINDS['lead']['items'][0]['id']
        self.assertEqual(self.send('mark', {'trial': tid, 'item': item, 'grade': 3}).status_code, 409)
        self.assertEqual(self.send('begin', {'trial': tid}).status_code, 409)
        # passwords and keys are the Admin Team's (or a director's), a tick and nothing typed
        self.as_('Jordan Ellis', 'lead')
        self.assertEqual(self.send('prep', {'trial': tid, 'item': 'keys', 'done': True}).status_code, 403)
        self.as_('Ashley Reed', 'admin', manager=True)
        for it in ('passwords', 'keys'):
            r = self.send('prep', {'trial': tid, 'item': it, 'done': True})
            self.assertEqual(r.status_code, 200, r.get_json())
        self.as_('Jordan Ellis', 'lead')
        for p in t['prep']:
            if p['how'] == 'tick' and p['who'] != 'admin':
                self.assertEqual(self.send('prep', {'trial': tid, 'item': p['id'], 'done': True}).status_code, 200, p['id'])
        self.assertEqual(self.send('prep', {'trial': tid, 'item': 'kickoff', 'done': True}).status_code, 400)          # which day?
        self.assertEqual(self.send('prep', {'trial': tid, 'item': 'kickoff', 'done': True, 'date': self.next_day(3), 'time': '10:00'}).status_code, 200)
        self.assertEqual(self.send('book', {'trial': tid, 'date': self.next_day(80), 'time': '14:30', 'with': 'Dana Price'}).status_code, 200)
        self.assertEqual(self.send('begin', {'trial': tid}).status_code, 403)
        self.as_('Dana Price', 'director')
        self.assertIn('Coach', self.send('begin', {'trial': tid}).get_json()['error'])
        self.send('coach', {'trial': tid, 'coach': 'Jordan Ellis'})
        r = self.send('begin', {'trial': tid})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(r.get_json()['trial']['begun'])

    def test_one_talent_director_once_one_is_picked(self):
        self.as_('Jordan Ellis', 'lead')
        self.assertEqual(self.send('director', {'name': 'Jordan Ellis'}).status_code, 403)
        self.as_('Dana Price', 'director')
        self.assertTrue(self.c.get('/api/trials').get_json()['may']['start'])
        self.assertEqual(self.send('director', {'name': 'Robin Vale'}).status_code, 200)
        body = self.c.get('/api/trials').get_json()
        self.assertEqual((body['may']['start'], body['may']['decide'], body['director']), (False, True, 'Robin Vale'))
        r = self.send('start', {'kind': 'member', 'name': 'Ana Ruiz'})
        self.assertEqual((r.status_code, r.get_json()['error']), (403, 'Robin Vale starts trials.'))
        self.as_('Robin Vale', 'director')
        for kind in ('member', 'trainer', 'lead'):
            self.assertEqual(self.send('start', {'kind': kind, 'name': 'Ana Ruiz'}).status_code, 200)
        self.assertEqual(self.send('director', {'name': ''}).status_code, 200)
        self.as_('Dana Price', 'director')
        self.assertTrue(self.c.get('/api/trials').get_json()['may']['start'])

    def test_a_changed_list_is_for_trials_started_after_it(self):
        self.as_('Dana Price', 'director')
        first = self.send('start', {'kind': 'member', 'name': 'Ana Ruiz'}).get_json()['trial']
        self.assertEqual(self.send('preplist', {'kind': 'member', 'items': [{'label': 'Shoes ordered'}]}).status_code, 400)   # coach and evaluation stay
        r = self.send('preplist', {'kind': 'member', 'items': [{'id': '', 'label': 'Shoes ordered', 'group': 'resources'}, {'id': 'coach', 'label': 'x'}, {'id': 'eval', 'label': 'x'}]})
        self.assertEqual(r.status_code, 200, r.get_json())
        second = self.send('start', {'kind': 'member', 'name': 'Ben Cole'}).get_json()['trial']
        self.assertEqual([p['label'] for p in second['prep']], ['Shoes ordered', 'Coach picked and told', 'Evaluation booked'])
        again = next(t for t in self.c.get('/api/trials').get_json()['trials'] if t['id'] == first['id'])
        self.assertEqual(len(again['prep']), len(PATH.PREP['member']))

    def test_the_person_never_sees_their_scores_before_the_decision(self):
        tid = self.start(days_ago=26)
        self.as_('Sam Okafor', 'trainer')
        self.assertEqual(self.send('self', {'trial': tid, 'scores': {'engage': 2}}).status_code, 400)            # every area
        r = self.send('self', {'trial': tid, 'scores': {a['id']: 2 for a in PATH.AREAS['trainer']}, 'note': 'More examples'})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(self.score(tid, 'trainer', 3).status_code, 403)
        self.as_('Jordan Ellis', 'lead')
        self.assertEqual(self.score(tid, 'trainer', 1).status_code, 400)                                         # Not yet needs a note
        self.assertEqual(self.send('coachnote', {'trial': tid, 'note': 'Private words'}).status_code, 200)
        r = self.score(tid, 'trainer', 3, {'engage': 'Private too'})
        t = r.get_json()['trial']
        self.assertEqual((t['stage'], t['eval']['score'], t['eval']['self']['score']), ('decision', 3.0, 2.0))
        self.as_('Sam Okafor', 'trainer')
        raw = self.c.get('/api/trials').get_data(as_text=True)
        self.assertNotIn('Private', raw)
        own = self.c.get('/api/trials').get_json()['trials'][0]
        self.assertEqual((own['stage'], own['eval']['scores'], own['eval']['score']), ('evaluation', {}, None))
        self.assertEqual(self.send('self', {'trial': tid, 'scores': {a['id']: 3 for a in PATH.AREAS['trainer']}}).status_code, 409)

        # Certify sends the Certification Review, once, as the form would
        self.as_('Dana Price', 'director')
        go = {'trial': tid, 'outcome': 'certify', 'note': 'Leaders only', 'pathway': True, 'peas': True}
        self.assertEqual(self.send('decide', go).status_code, 400)                                               # next steps first
        r = self.send('decide', dict(go, idp='Say the why'))
        self.assertEqual(r.status_code, 200, r.get_json())
        review = r.get_json()['trial']['decision']['review']
        subs = [k for k in store if k.startswith('forms/') and '/certification/' in k]
        self.assertEqual(len(subs), 1)
        rec = store[subs[0]]
        self.assertRegex(review, forms_api.SUB_ID_RE)
        self.assertEqual((rec['id'], rec['passed'], rec['values']['level'], rec['values']['eval_score']), (review, True, 'cert_trainer', 3.0))
        self.as_('Sam Okafor', 'trainer')
        raw = self.c.get('/api/trials').get_data(as_text=True)
        self.assertIn('Say the why', raw)                                                                        # theirs to read now
        self.assertNotIn('Leaders only', raw)
        self.assertNotIn('Private', raw)

    def test_under_two_and_a_half_does_not_certify_and_extend_evaluates_again(self):
        tid = self.start(days_ago=26)
        self.score(tid, 'trainer', 2)
        r = self.send('decide', {'trial': tid, 'outcome': 'certify', 'pathway': True, 'peas': True, 'idp': 'x'})
        self.assertEqual(r.status_code, 409)
        self.assertIn('2.5', r.get_json()['error'])
        self.assertFalse([k for k in store if '/certification/' in k])
        t = self.send('decide', {'trial': tid, 'outcome': 'extend', 'note': 'Two more weeks'}).get_json()['trial']
        self.assertEqual((t['length'], t['eval']['scores'], t['evals'][0]['score'], t['decision']), (44, {}, 2.0, None))

    def test_a_review_that_did_not_send_keeps_no_decision(self):
        tid = self.start(days_ago=26)
        self.score(tid, 'trainer', 3)
        was, forms_api.send_certification = forms_api.send_certification, lambda review: 1 / 0
        try:
            r = self.send('decide', {'trial': tid, 'outcome': 'certify', 'pathway': True, 'peas': True, 'idp': 'x'}, 'c1')
        finally:
            forms_api.send_certification = was
        self.assertEqual(r.status_code, 503)                                       # the phone keeps it and sends it again
        self.assertIsNone(self.c.get('/api/trials').get_json()['trials'][0]['decision'])

    def test_what_waits_on_whom(self):
        day = iso(self.today)
        evs = [start_ev('001', 'lead', 'Luis Romero', self.next_day(5))]
        evs[0]['data'].update(path=True, prep=PATH.list_for('lead', {}))
        evs += [start_ev('002', 'trainer', 'Sam Okafor', iso(self.today - timedelta(days=26))),
                ev('003', 'book', trial='002', date=day, time='14:30', **{'with': 'Jordan Ellis, Robin Vale'})]
        t = TR.fold(evs)
        ask = lambda name, role: [(w['what'], w['id']) for w in TR.waiting(t, day, {'id': name.lower(), 'name': name}, role, TR.settings([]))]
        self.assertEqual(ask('Ashley Reed', 'admin'), [('access', '001')])
        self.assertEqual(ask('Jordan Ellis', 'lead'), [('score', '002')])
        self.assertEqual(ask('Sam Okafor', 'trainer'), [('self', '002')])
        self.assertEqual(ask('Ana Ruiz', 'member'), [])
        t = TR.fold(evs + [ev('004', 'score', trial='002', scores={a['id']: 3 for a in PATH.AREAS['trainer']})])
        self.assertEqual(ask('Jordan Ellis', 'lead'), [])
        self.assertEqual(ask('Dana Price', 'director'), [('decide', '002')])

    def test_only_directors_start_and_not_twice(self):
        self.as_('Jordan Ellis', 'lead')
        self.assertEqual(self.send('start', {'kind': 'trainer', 'name': 'Sam Okafor'}).status_code, 403)
        self.start()
        r = self.send('start', {'kind': 'trainer', 'name': 'sam okafor'})
        self.assertEqual(r.status_code, 409)

    def test_a_lead_signs_off_but_never_their_own(self):
        tid = self.start()
        item = TR.KINDS['trainer']['items'][0]['id']
        self.as_('Jordan Ellis', 'lead')
        r = self.send('mark', {'trial': tid, 'item': item, 'grade': 1, 'note': ''})
        self.assertEqual(r.status_code, 400)               # Not yet needs a note
        r = self.send('mark', {'trial': tid, 'item': item, 'grade': 3, 'note': 'Owned it'}, 'm1')
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.get_json()['trial']['done'], 1)
        again = self.send('mark', {'trial': tid, 'item': item, 'grade': 3, 'note': 'Owned it'}, 'm1')
        self.assertTrue(again.get_json().get('again'))
        self.assertEqual(len([k for k in store if k.startswith('trials/events/')]), 2)
        self.as_('Sam Okafor', 'lead')
        self.assertEqual(self.send('mark', {'trial': tid, 'item': item, 'grade': 3, 'note': ''}).status_code, 403)
        self.as_('Ana Ruiz', 'member')
        self.assertEqual(self.send('mark', {'trial': tid, 'item': item, 'grade': 3, 'note': ''}).status_code, 403)

    def test_who_sees_what(self):
        tid = self.start()
        self.as_('Jordan Ellis', 'lead')
        body = self.c.get('/api/trials').get_json()
        self.assertEqual([t['id'] for t in body['trials']], [tid])
        self.assertFalse(body['may']['start'])
        self.as_('Sam Okafor', 'trainer')
        body = self.c.get('/api/trials').get_json()
        self.assertEqual([t['name'] for t in body['trials']], ['Sam Okafor'])
        mine = self.c.get('/api/trials/mine').get_json()['trial']
        self.assertEqual(mine['day'], 6)
        self.assertEqual(mine['label'], TR.KINDS['trainer']['label'])
        self.assertEqual(self.send('ready', {'trial': tid}).status_code, 200)
        self.as_('Ana Ruiz', 'member')
        self.assertEqual(self.c.get('/api/trials').status_code, 403)
        self.assertIsNone(self.c.get('/api/trials/mine').get_json()['trial'])
        self.as_()
        self.assertEqual(self.c.get('/api/trials').status_code, 401)

    def test_decide_needs_a_reason_unless_certified_and_is_directors_only(self):
        tid = self.start(kind='lead', name='Luis Romero', days_ago=86)
        self.as_('Jordan Ellis', 'lead')
        self.assertEqual(self.send('decide', {'trial': tid, 'outcome': 'certify'}).status_code, 403)
        self.as_('Dana Price', 'director')
        self.assertEqual(self.send('decide', {'trial': tid, 'outcome': 'notyet', 'note': ''}).status_code, 400)
        self.assertEqual(self.send('decide', {'trial': tid, 'outcome': 'certify', 'note': ''}).status_code, 409)   # its evaluation first
        self.assertEqual(self.score(tid, 'lead', 3).status_code, 200)
        r = self.send('decide', {'trial': tid, 'outcome': 'certify', 'pathway': True, 'peas': True, 'idp': 'Teach the close'})
        self.assertEqual(r.get_json()['trial']['status'], 'certified')
        self.assertEqual(self.send('decide', {'trial': tid, 'outcome': 'certify'}).status_code, 409)
        body = self.c.get('/api/trials').get_json()
        self.assertEqual(body['trials'], [])
        self.assertEqual([t['id'] for t in body['finished']], [tid])


class Wiring(unittest.TestCase):
    def test_page_has_an_address_a_tab_and_a_home_line(self):
        self.assertIn("trials: '/talent/trials'", read('static', 'js', 'page-links.js'))
        self.assertIn('/talent/trials', appmod.PAGE_PATHS)
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("trials: {label: 'Trials'", nav)
        self.assertIn("case 'trials': return typeof trShown === 'function' && trShown()", nav)
        self.assertIn("view === 'trials' && !(typeof trShown === 'function' && trShown())", read('static', 'js', 'navigation.js'))
        rn = read('static', 'js', 'right-now.js')
        self.assertIn("if(g === 'trial') return 'trial';", rn)
        self.assertRegex(rn, r"team:\s*\[[^\]]*'trial'")
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="trialsView"', html)
        self.assertIn('/static/js/trials.js', html)
        self.assertNotIn('trainer-trial.js', html)
        self.assertNotIn('team-lead-trial.js', html)

    def test_kitchen_home_line_has_its_spanish_and_no_emoji(self):
        es = read('static', 'js', 'spanish.js')
        js = read('static', 'js', 'trials.js')
        for phrase in re.findall(r"esText\('([^']+)'", js):
            self.assertIn(f"'{phrase}'", es, phrase)
        self.assertFalse(re.search('[\U0001F300-\U0001FAFF☀-➿]', js))

    def test_one_path_on_the_page(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('/static/css/trial-path.css', html)
        self.assertLess(html.index('/static/js/trials.js'), html.index('/static/js/trial-path.js'))
        js, es = read('static', 'js', 'trial-path.js'), read('static', 'js', 'spanish.js')
        for phrase in re.findall(r"trpEs\('([^']+)'", js + read('static', 'js', 'trials.js')):
            self.assertIn(f"'{phrase}'", es, phrase)
        for a in PATH.AREAS['member']:                      # the kitchen's own trial
            self.assertIn(f"'{a['title']}'", es)
            self.assertIn(f"'{a['about']}'", es)
        for g in TR.GRADES.values():
            self.assertIn(f"'{g}':", es)
        self.assertFalse(re.search('[\U0001F300-\U0001FAFF☀-➿]', js))
        self.assertIn('window.trStartOpen = trStartOpen;', js)            # Talent's Start a trial opens it
        self.assertIn('trNeedsYou().forEach(add)', read('static', 'js', 'needs-you.js'))
        # nothing on the pre-work takes a password: ticks and dates only
        self.assertTrue(all(i['how'] == 'tick' and i['who'] == 'admin' for i in PATH.PREP['lead'] if i['id'] in ('passwords', 'keys')))

    def test_every_sheet_has_a_way_out(self):
        # Pre-work lists filled Tim's phone with nothing to tap but Save (Dec 23 2026)
        js, css = read('static', 'js', 'trials.js'), read('static', 'css', 'trials.css')
        self.assertEqual(js.count('sheet.innerHTML ='), 1)
        self.assertRegex(js, r'sheet\.innerHTML = `<button type="button" class="tr-x" data-tr-close aria-label="Close">')
        self.assertRegex(css, r'\.tr-x\{position:sticky;top:0;[^}]*width:44px;height:44px')
        self.assertIn('#trialsModal .tr-sheet{max-height:calc(100% - 64px);}', css)
        self.assertIn("'overlay tr-overlay has-close'", js)

    def test_old_saved_keys_are_still_declared(self):
        self.assertIn('trainerTrainees', read('static', 'js', 'storage.js'))
        self.assertIn('teamLeadProgress', read('static', 'js', 'storage.js'))


if __name__ == '__main__':
    unittest.main()
