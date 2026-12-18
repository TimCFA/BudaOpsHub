"""Not in restaurant (Tim, Dec 18 2026): "we should probably have a label for
people that are not in restaurants", like Katherine Gomez, the marketing
consultant on payroll. They keep their PIN and sign-in; every team list and
count, Onboarding included, leaves them out; the Admin Team keeps its own
role. The mark sits apart from the PIN list, so a PIN report never wipes it."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_headcount as th  # noqa: E402

TEAM, store, appmod = th.TEAM, th.store, th.appmod
OUTSIDE = TEAM + [{'name': 'Kit Consultant', 'pin': '616161', 'role': 'Team Member'}]


class NotInRestaurant(unittest.TestCase):
    upload, login = th.HeadcountTest.upload, th.HeadcountTest.login

    def setUp(self):
        th.HeadcountTest.setUp(self)
        store['secure/notInRestaurant'] = {}      # the fake keeps a child only under a parent it holds

    def mark(self, on=True, c=None, name='Kit Consultant'):
        return (c or self.owner).post('/api/team/outside', json={'name': name, 'on': on})

    def test_off_every_team_list_and_back(self):
        self.upload(TEAM)
        self.upload(OUTSIDE)                         # joined: would wait on Onboarding
        waiting = lambda: [w['name'] for w in self.owner.get('/api/team/onboarding').get_json().get('waiting', [])]
        before = self.owner.get('/api/team/headcount').get_json()
        r = self.mark()
        self.assertEqual(r.status_code, 200, r.get_json())
        got = r.get_json()
        self.assertEqual(got['now']['team'], before['now']['team'] - 1)
        self.assertNotIn('Kit Consultant', got['names'])
        self.assertTrue(next(p for p in got['team'] if p['name'] == 'Kit Consultant')['outside'])
        names = [p['name'] for p in self.owner.get('/api/team/names').get_json()['names']]
        self.assertNotIn('Kit Consultant', names)
        self.assertNotIn('Kit Consultant', [p['name'] for p in appmod._pass_people()])
        self.assertNotIn('Kit Consultant', waiting())
        # A PIN report keeps the mark, and never logs them as leaving.
        self.upload(OUTSIDE)
        got = self.owner.get('/api/team/headcount').get_json()
        self.assertNotIn('Kit Consultant', got['names'])
        self.assertFalse(any(d.get('name') == 'Kit Consultant' for d in got['departures']))
        # They still sign in.
        self.assertEqual(self.login('616161').get('/api/manager/status').status_code, 200)
        # Back on the team.
        got = self.mark(False).get_json()
        self.assertIn('Kit Consultant', got['names'])

    def test_who_may(self):
        self.upload(OUTSIDE)
        self.assertEqual(self.mark(c=self.login('345678')).status_code, 403)     # a Team Lead
        self.assertEqual(self.mark(name='Nobody Here').status_code, 404)

    def test_page(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        js = open(os.path.join(root, 'static/js/team-list.js')).read()
        self.assertIn("outside: 'Not in restaurant'", js)
        self.assertIn('data-tl-outside', js)
        self.assertIn('/api/team/outside', js)
        self.assertIn('hubConfirm', js)


if __name__ == '__main__':
    unittest.main()
