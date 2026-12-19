"""Pay rate on a profile's HR file (Tim, Dec 19 2026: "Let's do just
directors and up for now until we finalize who is at what pay rate. I don't
want them to see an inaccurate number"). A dated history, each with its
effective date and reason; directors and the owner only, never the Admin
Team, the shared manager PIN or the person. Names are made up."""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_headcount as th  # noqa: E402

store, appmod = th.store, th.appmod
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def client(**sess):
    c = appmod.app.test_client()
    with c.session_transaction() as s:
        s.update(sess)
    return c


class PayRate(unittest.TestCase):
    def setUp(self):
        th.HeadcountTest.setUp(self)
        store['secure/payRates'] = {}
        self.director = client(manager=True, director=True, user={'name': 'Dana Director', 'role': 'director'})

    def save(self, c=None, **kw):
        body = dict({'name': 'Sam Rivera', 'rate': '15.50', 'effective': '2026-11-02', 'reason': 'Hired'}, **kw)
        return (c or self.director).post('/api/team/pay', json=body)

    def test_history_and_the_rate_in_force(self):
        r = self.save()
        self.assertEqual(r.status_code, 200, r.get_json())
        self.save(rate='16.50', effective='2026-12-07', reason='Certified', note='Certified Team Member')
        self.save(rate='17', effective='2099-01-04', reason='Raise')
        got = self.owner.get('/api/team/pay?name=Sam%20Rivera').get_json()
        self.assertEqual([e['cents'] for e in got['entries']], [1700, 1650, 1550])
        self.assertEqual(got['current']['cents'], 1650)
        self.assertEqual(got['current']['note'], 'Certified Team Member')
        self.assertEqual(got['next']['cents'], 1700)
        self.assertEqual(got['entries'][0]['by'], 'Dana Director')
        # Kept apart from the profiles the Admin Team reads.
        self.assertFalse(any('cents' in (v or {}) for v in store.get('secure/teamProfiles', {}).values()))
        # A mistake comes off.
        rid = got['entries'][0]['id']
        got = self.director.post('/api/team/pay', json={'name': 'Sam Rivera', 'id': rid, 'remove': True}).get_json()
        self.assertEqual(len(got['entries']), 2)
        self.assertIsNone(got['next'])

    def test_checks_what_is_typed(self):
        self.assertEqual(self.save(rate='abc').status_code, 400)
        self.assertEqual(self.save(rate='0').status_code, 400)
        self.assertEqual(self.save(rate='1500').status_code, 400)        # a typo, not $1,500 an hour
        self.assertEqual(self.save(effective='12/7').status_code, 400)
        self.assertEqual(self.save(reason='Because').status_code, 400)
        self.assertEqual(self.save(reason='Other').status_code, 400)     # Other needs a note
        self.assertEqual(self.save(reason='Other', note='Market adjustment').status_code, 200)

    def test_directors_and_up_only(self):
        self.assertEqual(self.save(c=self.owner).status_code, 200)
        admin = client(manager=True, director=True, user={'name': 'Ari Admin', 'role': 'admin'})
        shared = client(manager=True, user={'name': 'Manager', 'role': 'manager'})
        lead = client(user={'name': 'Lee Lead', 'role': 'lead'})
        member = client(user={'name': 'Sam Rivera', 'role': 'member'})
        for c in (admin, shared, lead, member, appmod.app.test_client()):
            self.assertEqual(c.get('/api/team/pay?name=Sam%20Rivera').status_code, 403)
            self.assertEqual(self.save(c=c).status_code, 403)

    def test_page(self):
        js = open(os.path.join(ROOT, 'static/js/pay-rate.js')).read()
        prof = open(os.path.join(ROOT, 'static/js/profiles.js')).read()
        html = open(os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html')).read()
        self.assertIn('payCardHtml(d.name)', prof)
        self.assertIn("acUser.role === 'director'", js)
        self.assertIn('vaActive()', js)                 # never under View as
        self.assertIn('hubConfirm', js)
        self.assertNotIn('confirm(', js.replace('hubConfirm(', ''))
        self.assertLess(html.index('/static/js/profiles.js'), html.index('/static/js/pay-rate.js'))
        self.assertIn('/static/css/pay-rate.css', html)


if __name__ == '__main__':
    unittest.main()
