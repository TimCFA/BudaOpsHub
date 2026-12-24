"""Growth plans that get followed up (Tim, Dec 23 2026: he picked A, "Inside
Talent and Needs you"): growth_api.py, app.py /api/growth, growth.js.

Run: python3 -m unittest discover tests
Firebase is a dict of paths. Every name here is made up.
"""
import os
import re
import sys
import unittest
from datetime import date, timedelta
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import forms_api  # noqa: E402
import growth_api as G  # noqa: E402
import talent_api as T  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NOW = date(2026, 12, 23)                      # a Wednesday
TODAY = NOW.isoformat()


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def on(n):
    return (NOW + timedelta(days=n)).isoformat()


def same(a, b):
    return T.key(a) == T.key(b)


def goal(name='Sam Ortiz', coach='Eli Brooks', nxt=14, set_=0, id='g1', by='Tess Lane', what='Lead a rush on iPOS'):
    return {'id': id, 'type': 'goal', 'byName': by, 'data': {'name': name, 'what': what, 'know': 'Twice with no help', 'coach': coach, 'next': on(nxt), 'date': on(set_)}}


def follow(how, nxt=None, day=0, of='g1', by='Eli Brooks', note='', id='h1'):
    return {'id': id, 'type': 'follow', 'byName': by, 'data': {'goal': of, 'how': how, 'note': note, 'date': on(day), **({'next': on(nxt)} if nxt else {})}}


def fold(*events):
    return list(G.fold(list(events)).values())


class TheRules(unittest.TestCase):
    def test_got_there_closes_it_and_the_others_set_the_next_day(self):
        g = fold(goal(), follow('stuck', 7, note='No iPOS shifts'))[0]
        self.assertEqual((g['status'], g['stuck'], g['next']), ('open', True, on(7)))
        g = fold(goal(), follow('stuck', 7), follow('getting', 14, id='h2'))[0]
        self.assertFalse(g['stuck'])
        g = fold(goal(), follow('there'))[0]
        self.assertEqual((g['status'], g['reached']), ('reached', TODAY))
        self.assertEqual(fold(goal(), {'id': 'z', 'type': 'remove', 'byName': 'x', 'data': {'goal': 'g1'}}), [])

    def test_the_person_never_sees_how_it_went(self):
        g = fold(goal(), follow('stuck', 7, note='Freezes when it is busy'))[0]
        self.assertEqual(set(G.own_view(g)), {'id', 'what', 'know', 'coach', 'next', 'status', 'reached', 'position'})
        self.assertNotIn('Freezes', str(G.own_view(g)))

    def test_the_coach_is_asked_when_it_is_due(self):
        ask = lambda *ev: G.waiting(fold(*ev), 'Eli Brooks', NOW, same)
        self.assertEqual(ask(goal(nxt=-2, set_=-16))[0]['late'], 2)
        self.assertEqual(ask(goal(nxt=3))[0]['late'], -3)
        self.assertTrue(ask(goal(nxt=14))[0]['new'])                       # someone gave it to them
        self.assertEqual(ask(goal(nxt=14, by='Eli Brooks')), [])           # they set it themselves
        self.assertEqual(ask(goal(nxt=14), {'id': 's', 'type': 'seen', 'data': {'goal': 'g1'}}), [])
        self.assertEqual(ask(goal(nxt=-2), follow('there')), [])

    def test_talent_asks_the_coach_and_shows_who_is_stuck(self):
        draw = lambda viewer, *ev: G.talent(fold(*ev), [], ['Sam Ortiz'], viewer, NOW, same)
        got = draw('Eli Brooks', goal(nxt=-2))
        self.assertEqual([(r['do'], r['tag'], r['tone']) for r in got['needs']], [('follow', '2 days late', 'bad')])
        self.assertEqual([r['tag'] for r in draw('Eli Brooks', goal(nxt=2))['week']], ['Fri'])
        self.assertEqual(draw('Tess Lane', goal(nxt=-2))['needs'], [])                     # another coach's, not a week late
        self.assertEqual(draw('Tess Lane', goal(nxt=-7))['needs'][0]['tag'], '7 days late')
        self.assertEqual(draw('Tess Lane', goal(), follow('stuck', 7))['needs'][0]['do'], 'stuck')
        self.assertEqual(draw('', goal(), follow('there'))['card']['reached'], 1)
        self.assertEqual(draw('', goal(name='Someone Gone', nxt=-9))['card']['goals'], [])

    def test_a_decision_with_no_goal_since_is_asked_about(self):
        t = [{'name': 'Sam Ortiz', 'kind': 'Trainer', 'outcome': 'no', 'idp': 'Slow down when training', 'date': on(-3)}]
        r = [{'name': 'Sam Ortiz', 'passed': False, 'level': '', 'idp': 'older', 'date': on(-9)}, {'name': 'Ana Cruz', 'passed': True, 'level': '', 'idp': 'Lead a zone', 'date': on(-31)}]
        got = G.ideas(t, r, [], same, NOW)
        self.assertEqual([(i['name'], i['text']) for i in got], [('Sam Ortiz', 'Slow down when training')])
        self.assertEqual(G.ideas(t, r, fold(goal(set_=-1)), same, NOW), [])
        self.assertEqual(len(G.ideas(t, r, fold(goal(set_=-9), follow('there', day=-5)), same, NOW)), 1)

    def test_a_goal_names_a_position(self):
        self.assertEqual(G.position_of('Lead a lunch rush on iPOS'), 'iPOS')
        self.assertEqual(G.position_of('Hosting events'), '')
        g = fold(goal(set_=-10))[0]
        got = G.facts(g, [(on(-20) + 'T10:00', 'iPOS', 2.1, 'Eli'), (on(-2) + 'T10:00', 'iPOS', 2.6, 'Eli')], {on(-3): {'iPOS'}, on(-12): {'iPOS'}})
        self.assertEqual(got, {'position': 'iPOS', 'now': 2.6, 'was': 2.1, 'shifts': 1})


class FakeRef:
    def __init__(self, db, path):
        self.db, self.path = db, path

    def get(self, *a, **kw):
        kids = {k[len(self.path) + 1:]: v for k, v in self.db.items() if k.startswith(self.path + '/')}
        return kids or None

    def order_by_key(self):
        return self

    def start_at(self, k):
        return self

    def limit_to_last(self, n):
        return self

    def set(self, v):
        self.db[self.path] = v


class Endpoints(unittest.TestCase):
    TEAM = [{'name': 'Sam Ortiz', 'role': 'member'}, {'name': 'Ana Cruz', 'role': 'trainer'}, {'name': 'Eli Brooks', 'role': 'lead'},
            {'name': 'Tess Lane', 'role': 'director'}, {'name': 'Ada Hill', 'role': 'admin'}]

    def setUp(self):
        self.db, self.who = {}, 'Tess Lane'
        self.store = appmod.app.extensions['growth_store']
        me = lambda: next((dict(p, id=T.key(p['name'])) for p in self.TEAM if p['name'] == self.who), None)
        for p in (mock.patch.object(self.store, 'ref', lambda path: FakeRef(self.db, path)),
                  mock.patch.object(appmod, '_seen_me', me), mock.patch.object(appmod, '_pass_me', me), mock.patch.object(appmod, '_pass_people', lambda: self.TEAM),
                  mock.patch.object(appmod, '_growth_keeper', lambda p: p['role'] in ('director', 'admin')),
                  mock.patch.object(appmod, '_growth_finished', lambda p: ([], [])), mock.patch.object(appmod, '_growth_known', lambda n: ([], {})),
                  mock.patch.object(appmod, '_badges_today', lambda: TODAY)):
            p.start()
            self.addCleanup(p.stop)
        self.store.reset()
        self.addCleanup(self.store.reset)
        self.c = appmod.app.test_client()

    def post(self, typ, cid='c1', **data):
        return self.c.post('/api/growth/events', json={'type': typ, 'cid': cid, 'data': data})

    def set_goal(self, cid='c1', **kw):
        return self.post('goal', cid, **dict({'name': 'Sam Ortiz', 'what': 'iPOS', 'know': 'Twice', 'coach': 'Ana Cruz', 'next': on(14)}, **kw))

    def test_set_followed_up_and_seen_by_the_right_people(self):
        r = self.set_goal()
        self.assertEqual(r.status_code, 200, r.get_json())
        gid = r.get_json()['id']
        self.assertTrue(self.set_goal().get_json()['again'])                         # sent twice, kept once
        self.who = 'Ana Cruz'                                                       # the coach
        self.assertEqual(self.c.get(f'/api/growth/goal?id={gid}').status_code, 200)
        self.assertEqual(self.post('follow', 'f1', goal=gid, how='stuck', next=on(7)).status_code, 400)      # say what is in the way
        self.assertEqual(self.post('follow', 'f1', goal=gid, how='stuck', note='No shifts', next=on(7)).status_code, 200)
        self.assertEqual(self.post('remove', 'r1', goal=gid).status_code, 403)
        self.who = 'Sam Ortiz'                                                      # their own
        mine = self.c.get('/api/growth/person').get_json()
        self.assertEqual((mine['own'], len(mine['goals'])), (True, 1))
        self.assertNotIn('No shifts', str(mine))
        self.assertNotIn('stuck', mine['goals'][0])
        self.assertEqual(self.c.get(f'/api/growth/goal?id={gid}').status_code, 404)
        self.assertEqual(self.post('follow', 'f2', goal=gid, how='there').status_code, 403)
        self.who = 'Eli Brooks'                                                     # a leader who doesn't coach it
        self.assertEqual(self.c.get('/api/growth/person?name=Sam%20Ortiz').get_json()['goals'], [])
        self.assertEqual(self.c.get(f'/api/growth/goal?id={gid}').status_code, 404)
        self.assertEqual(self.post('follow', 'f3', goal=gid, how='there').status_code, 403)
        self.who = ''
        self.assertEqual(self.c.get('/api/growth/person').status_code, 401)

    def test_what_is_refused(self):
        self.assertEqual(self.set_goal(coach='Sam Ortiz').status_code, 400)
        self.assertEqual(self.set_goal(coach='Ada Hill').status_code, 400)          # the Admin Team isn't on the floor
        self.assertEqual(self.set_goal(next=TODAY).status_code, 400)
        self.assertEqual(self.set_goal(name='Tess Lane').status_code, 400)
        self.who = 'Eli Brooks'
        self.assertEqual(self.set_goal().status_code, 403)
        self.who = 'Tess Lane'
        self.assertEqual([self.set_goal(c).status_code for c in 'abc'], [200, 200, 409])

    def test_never_a_sunday(self):
        self.set_goal(next='2027-01-03')
        self.assertEqual([e['data']['next'] for e in self.store.events.values()], ['2027-01-04'])

    def test_kept_apart_from_talent_and_the_saved_state(self):
        self.set_goal()
        self.assertTrue(all(k.startswith('secure/growth/events/') for k in self.db))
        self.assertEqual((T.Store.path, T.Store.types), (T.PATH, T.EVENT_TYPES))


class WhoReadsReviews(unittest.TestCase):
    def test_only_those_who_read_certification_reviews(self):
        subs = {'certification': {'a': {'createdAt': 5, 'values': {'employee': 'Sam Ortiz', 'idp': 'Lead'}}, 'b': {'from': 'trial', 'values': {}}}}
        with mock.patch.object(forms_api, '_all_subs', lambda: subs), mock.patch.object(forms_api, '_access_all', lambda: {}):
            self.assertEqual([r['name'] for r in forms_api.cert_reviews('director')], ['Sam Ortiz'])
            self.assertEqual(forms_api.cert_reviews('manager'), [])
        with mock.patch.object(forms_api, '_inbox_reader', lambda: None):
            self.assertEqual(forms_api.cert_reviews(), [])
        self.assertIn("if role == 'lead' else forms_api.cert_reviews(role)", read('app.py'))


class ThePage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.js, cls.css = read('static', 'js', 'growth.js'), read('static', 'css', 'growth.css')

    def test_wired_where_he_picked(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertLess(page.index('js/growth.js'), page.index('js/needs-you.js'))
        self.assertIn('css/growth.css', page)
        self.assertIn('grNeedsYou().forEach(add)', read('static', 'js', 'needs-you.js'))
        self.assertIn('grTalentCard(tcData.growth)', read('static', 'js', 'talent-center.js'))
        self.assertIn('grCardHtml(d.name, pfEs)', read('static', 'js', 'profiles.js'))
        self.assertNotIn('grNeedsYou', read('static', 'js', 'right-now.js'))         # never on Home

    def test_view_as_changes_nothing(self):
        for fn in ('async function grSave(){', 'async function grStep(', "if(q('[data-gr-remove]')){"):
            at = self.js.index(fn)
            self.assertIn('grLooking()', self.js[at:at + 200])
        self.assertIn('if(fresh && !grLooking())', self.js)

    def test_the_rules_every_page_keeps(self):
        self.assertNotRegex(self.js, r'<select|[^\w]confirm\(|—')
        self.assertNotRegex(self.css, r'#[0-9a-fA-F]{3,6}\b')

    def test_their_own_card_has_its_spanish(self):
        words = read('static', 'js', 'spanish.js')
        for en in ('What you are working on', 'You will know when', 'Your coach', 'You talk again', 'Goals reached', 'Open the guide'):
            self.assertIn(f"'{en}':", words)


if __name__ == '__main__':
    unittest.main()
