"""Points for the team and notes to the Admin Team (Tim, Dec 12 2026:
Points "will be an exclusively admin tool"; on the mock-up he approved the
team's side is a quiet "Add a note", never a dispute). points_api.py,
static/js/my-points.js, the Admin page in bottom-nav.js.

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef). Every name here is made up.
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import points_api as P  # noqa: E402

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
                out[p[len(self.path) + 1:]] = v
        return out or None

    def set(self, value):
        store[self.path] = value


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def section():
    return {
        'pointsSettings': {'quarter': '2026-Q4'},
        'pointsRecords': {
            '2026-Q4': {
                'torres-maya': {'tm': 'torres-maya', 'tmName': 'Torres, Maya', 'events': [
                    {'id': 'm1', 'date': '2026-12-05', 'type': 'tardy', 'status': 'confirmed', 'detail': '8 min late', 'memoNote': 'private'},
                    {'id': 'm2', 'date': '2026-12-06', 'type': 'absence', 'status': 'needs_review'},
                    {'id': 'm3', 'date': '2026-12-07', 'type': 'ncns', 'status': 'removed'}]},
                'ruiz-ana': {'tm': 'ruiz-ana', 'tmName': 'Ruiz, Ana', 'events': [
                    {'id': 'a1', 'date': '2026-12-02', 'type': 'ncns', 'status': 'confirmed'}],
                    'assign': {'20': {'leader': 'Kianna Ramos', 'at': '2026-12-03T10:00'}, '30': {'leader': 'Kianna Ramos'},
                               '50': {'leader': 'Leo Park'}},
                    'acks': {'30': True}},
            },
            'TEST': {'torres-maya': {'events': [{'id': 't1', 'status': 'confirmed'}]}},
        },
        'pointsTeam': {},
    }


class Rules(unittest.TestCase):
    def test_own_confirmed_events_only(self):
        got = P.mine(section(), 'Maya Torres', 'member')
        self.assertEqual(got['tm'], 'torres-maya')
        self.assertEqual([e['id'] for e in got['events']], ['m1'])      # no call still to make, nothing removed
        self.assertNotIn('memoNote', got['events'][0])                   # nothing a leader wrote about them

    def test_leaders_and_strangers_get_nothing(self):
        self.assertEqual(P.mine(section(), 'Maya Torres', 'lead')['events'], [])
        self.assertEqual(P.mine(section(), 'Nobody Here', 'member')['events'], [])
        s = section()
        s['pointsTeam']['torres-maya'] = {'excluded': False}
        self.assertEqual(len(P.mine(s, 'Maya Torres', 'lead')['events']), 1)   # a leader marked scored is

    def test_conversations_owed(self):
        got = P.owed_by(section(), 'Kianna Ramos')
        self.assertEqual([(o['tm'], o['at']) for o in got], [('ruiz-ana', 20)])   # 30 has its memo
        self.assertEqual(got[0]['name'], 'Ana Ruiz')
        self.assertEqual(P.owed_by(section(), 'Maya Torres'), [])

    def test_fold(self):
        ev = lambda i, t, d, by='Ana Ruiz': {'id': f'{i:013d}-aaaaaa', 'at': i, 'type': t, 'byName': by, 'data': d}
        st = P.fold([ev(1, 'note', {'tm': 'ruiz-ana', 'event': 'a1', 'text': 'I was in the ER', 'quarter': '2026-Q4'}),
                     ev(2, 'reply', {'note': '0000000000001-aaaaaa', 'text': 'Got it, thanks'}, 'Paige Holloway'),
                     ev(3, 'talked', {'tm': 'ruiz-ana', 'at': 20, 'quarter': '2026-Q4'}, 'Kianna Ramos')])
        self.assertEqual(st['notes'][0]['reply']['by'], 'Paige Holloway')
        self.assertEqual(st['notes'][0]['seen']['by'], 'Paige Holloway')
        self.assertEqual(st['talked'][0]['by'], 'Kianna Ramos')


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.was = (appmod.db.reference, appmod._points_section)
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._points_section = section
        appmod.app.extensions['points_notes_store'].reset()
        self.c = appmod.app.test_client()

    def tearDown(self):
        appmod.db.reference, appmod._points_section = self.was
        appmod.app.extensions['points_notes_store'].reset()

    def as_(self, name=None, role=None, manager=False, owner=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True
            if owner:
                s['owner'] = True

    def send(self, typ, data, cid=''):
        return self.c.post('/api/points/notes', json={'type': typ, 'cid': cid, 'data': data})

    def test_your_own_points(self):
        self.as_()
        self.assertEqual(self.c.get('/api/me/points').status_code, 401)
        self.as_(manager=True)                                    # the shared PIN has no "me"
        self.assertEqual(self.c.get('/api/me/points').status_code, 401)
        self.as_('Maya Torres', 'member')
        d = self.c.get('/api/me/points').get_json()
        self.assertEqual((d['quarter'], [e['id'] for e in d['events']], d['owed']), ('2026-Q4', ['m1'], []))
        self.as_('Kianna Ramos', 'lead')
        d = self.c.get('/api/me/points').get_json()
        self.assertEqual(d['events'], [])
        self.assertEqual([o['at'] for o in d['owed']], [20])

    def test_a_note_on_your_own_point_and_the_reply(self):
        self.as_('Maya Torres', 'member')
        self.assertEqual(self.send('note', {'event': 'a1', 'text': 'not mine'}).status_code, 404)   # someone else's
        self.assertEqual(self.send('note', {'event': 'm2', 'text': 'still a call'}).status_code, 404)
        self.assertEqual(self.send('note', {'event': 'm1', 'text': ' '}).status_code, 400)
        r = self.send('note', {'event': 'm1', 'text': 'My bus was late, I texted Casey', 'label': 'Tardy'}, cid='n1')
        self.assertEqual(r.status_code, 200)
        self.assertTrue(self.send('note', {'event': 'm1', 'text': 'again'}, cid='n1').get_json()['again'])
        nid = r.get_json()['id']
        self.assertEqual(self.send('reply', {'note': nid, 'text': 'ok'}).status_code, 403)
        self.assertEqual(self.c.get('/api/points/notes').status_code, 403)
        self.as_('Timothy Lane', 'director', manager=True)                       # directors read, never answer
        d = self.c.get('/api/points/notes').get_json()
        self.assertFalse(d['keeper'])
        self.assertEqual(d['notes'][0]['text'], 'My bus was late, I texted Casey')
        self.assertEqual(self.send('reply', {'note': nid, 'text': 'ok'}).status_code, 403)
        self.as_('Paige Holloway', 'admin', manager=True)
        self.assertTrue(self.c.get('/api/points/notes').get_json()['keeper'])
        self.assertEqual(self.send('reply', {'note': nid, 'text': 'Thanks, we took it off.'}).status_code, 200)
        appmod.app.extensions['points_notes_store'].reset()                       # another server reads what was written
        self.as_('Maya Torres', 'member')
        d = self.c.get('/api/me/points').get_json()
        self.assertEqual(d['notes'][0]['reply']['text'], 'Thanks, we took it off.')
        self.assertTrue(all(k.startswith('points/notes/') for k in store))      # never a saved-state section

    def test_the_talk_is_done(self):
        self.as_('Leo Park', 'lead')
        self.assertEqual(self.send('talked', {'tm': 'ruiz-ana', 'at': 20}).status_code, 403)   # Kianna's, not his
        self.assertEqual(self.send('talked', {'tm': 'ruiz-ana', 'at': 50}).status_code, 200)
        self.as_('Kianna Ramos', 'lead')
        self.assertEqual(self.send('talked', {'tm': 'ruiz-ana', 'at': 20}).status_code, 200)
        self.assertEqual(self.c.get('/api/me/points').get_json()['owed'], [])
        self.assertEqual(self.send('talked', {'tm': 'nobody', 'at': 20}).status_code, 404)

    def test_view_as_reads_never_writes(self):
        self.as_('Paige Holloway', 'admin', manager=True)
        self.assertEqual(self.c.post('/api/points/notes?as=Maya+Torres&role=member',
                                     json={'type': 'note', 'data': {'event': 'm1', 'text': 'hi there'}}).status_code, 404)


class Wiring(unittest.TestCase):
    def test_admin_category_and_pages(self):
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("{key: 'admin', label: 'Admin'", nav)
        self.assertIn("views: ['admin', 'points', 'onboarding', 'changefund', 'payscale']", nav)
        links = read('static', 'js', 'page-links.js')
        self.assertIn("admin: '/admin'", links)
        self.assertIn("points: '/admin/points'", links)
        self.assertIn("'/admin/points'", read('app.py'))

    def test_points_not_on_directors(self):
        self.assertNotIn('data-dir-view="points"', read('static', 'js', 'directors.js'))

    def test_my_points_on_the_page(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('/static/js/my-points.js', page)
        self.assertIn('/static/css/my-points.css', page)
        js = read('static', 'js', 'my-points.js')
        self.assertIn('vaUrl', js)                   # View as reads as the person
        self.assertNotIn('Looks right', js)          # a note, not a dispute (Tim, Dec 12 2026)
        self.assertNotIn("That's not right", js)


if __name__ == '__main__':
    unittest.main()
