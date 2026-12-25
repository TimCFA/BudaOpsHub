"""Change fund (Tim, Dec 14 2026): "simplify the team lead facing one and
move the ordering piece to the admin tab. Team leads should still see a card
notifying them on that page when change fund has been ordered and is en
route to the restaurant, and also should have a small request button if we
are short on change fund and need an emergency order."

The ordering is Admin → Change Fund (/admin/change-fund); the Safe Count
keeps one card at its top (the order on its way, the ask); an ask reaches
those who order the change fund on Needs you, never Home.

Run: python3 -m unittest discover tests. Names are made up.
"""
import os
import re
import sys
import unittest

from flask import Flask

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import change_fund_api  # noqa: E402


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class FakeRef:
    def __init__(self, db, path):
        self.db, self.path = db, path

    def get(self):
        pre = self.path + '/'
        return {k[len(pre):]: v for k, v in self.db.items() if k.startswith(pre)} or None

    def set(self, value):
        self.db[self.path] = value


class Api(unittest.TestCase):
    def setUp(self):
        self.db, self.who = {}, {'p': None, 'keeper': False}
        app = Flask(__name__)
        change_fund_api.register(app, me=lambda: self.who['p'], keeper=lambda: self.who['keeper'],
                                 ref=lambda path: FakeRef(self.db, path))
        self.c = app.test_client()

    def as_(self, name, role, keeper=False):
        self.who['p'] = {'id': name.lower().replace(' ', '-'), 'name': name, 'role': role}
        self.who['keeper'] = keeper

    def post(self, typ, data, cid=''):
        return self.c.post('/api/change-fund/events', json={'type': typ, 'cid': cid, 'data': data})

    def test_a_lead_asks_and_the_orderer_answers(self):
        self.as_('Avery Example', 'lead')
        r = self.post('ask', {'short': ['Quarters', '1'], 'note': 'Out of ones by lunch'}, cid='c1')
        self.assertEqual(r.status_code, 200)
        ask = r.get_json()['asks'][0]
        self.assertEqual((ask['status'], ask['by'], ask['short']), ('open', 'Avery Example', ['1', 'Quarters']))
        # Sent again after losing signal: kept once.
        self.assertTrue(self.post('ask', {'short': []}, cid='c1').get_json()['again'])
        # A second leader sees the first one's ask and can't send another.
        self.as_('Blake Example', 'lead')
        r = self.post('ask', {'short': []}, cid='c2')
        self.assertEqual(r.status_code, 409)
        self.assertIn('Avery Example already asked', r.get_json()['error'])
        # Nor answer it, nor take it back.
        self.assertEqual(self.post('close', {'of': ask['id'], 'how': 'ordered'}).status_code, 403)
        self.assertEqual(self.post('withdraw', {'of': ask['id']}).status_code, 403)
        # The Admin Team answers it.
        self.as_('Casey Example', 'admin', keeper=True)
        got = self.c.get('/api/change-fund/asks').get_json()
        self.assertTrue(got['keeper'])
        r = self.post('close', {'of': ask['id'], 'how': 'handled', 'note': 'Brought ones from the bank'})
        a = r.get_json()['asks'][0]
        self.assertEqual((a['status'], a['closedBy'], a['closeNote']), ('handled', 'Casey Example', 'Brought ones from the bank'))
        self.assertEqual(self.post('close', {'of': ask['id'], 'how': 'ordered'}).status_code, 409)
        # Now another ask may go in.
        self.as_('Blake Example', 'lead')
        self.assertEqual(self.post('ask', {'short': ['5']}, cid='c3').status_code, 200)

    def test_the_one_who_asked_takes_it_back(self):
        self.as_('Avery Example', 'lead')
        aid = self.post('ask', {'short': []}).get_json()['id']
        r = self.post('withdraw', {'of': aid})
        self.assertEqual(r.get_json()['asks'][0]['status'], 'withdrawn')

    def test_who_may_ask(self):
        self.assertEqual(self.c.get('/api/change-fund/asks').status_code, 401)
        for role in ('member', 'trainer'):
            self.as_('Dana Example', role)
            self.assertEqual(self.c.get('/api/change-fund/asks').status_code, 403)
            self.assertEqual(self.post('ask', {'short': []}).status_code, 403)
        self.as_('Avery Example', 'lead')
        self.assertEqual(self.post('ask', {'short': ['Pennies']}).status_code, 400)
        self.assertEqual(self.post('nope', {}).status_code, 400)

    def test_events_are_written_once_each_under_their_own_root(self):
        self.as_('Avery Example', 'lead')
        self.post('ask', {'short': []})
        self.assertTrue(all(k.startswith('changeFund/events/') for k in self.db))
        self.assertEqual(len(self.db), 1)

    def test_answered_asks_leave_after_two_days(self):
        asks = change_fund_api.fold([
            {'id': '1', 'at': 1000, 'type': 'ask', 'byName': 'A', 'data': {'short': []}},
            {'id': '2', 'at': 2000, 'type': 'close', 'byName': 'B', 'data': {'of': '1', 'how': 'ordered'}},
        ])
        self.assertEqual(len(change_fund_api.shown(asks, 2000 + 86400000)), 1)
        self.assertEqual(change_fund_api.shown(asks, 2000 + 3 * 86400000), [])


class Wiring(unittest.TestCase):
    def test_ordering_is_on_admin(self):
        page = read('cfa-buda-ops-hub-complete.html')
        safe = page.split('id="safecountView"')[1].split('id="prepboardView"')[0]
        self.assertNotIn('safeOrderRoot', safe)                        # the order for the bank left the Safe Count
        self.assertIn('<div id="safeOrderStatusRoot"></div>', safe.split('id="safeCountCard"')[1].split('id="safeCountLogCard"')[0])   # its row is under the counts (Tim, Dec 24 2026)
        fund = page.split('id="changefundView"')[1].split('</div></div>')[0]
        self.assertIn('<div id="safeOrderRoot"></div>', fund)
        self.assertIn('<div id="chfAsksRoot"></div>', fund)
        self.assertIn('<script src="/static/js/safe-order.js" defer></script>\n<script src="/static/js/change-fund.js" defer></script>', page)
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("views: ['admin', 'points', 'onboarding', 'changefund', 'payscale']", nav)
        self.assertIn("case 'changefund': return typeof launchManager !== 'undefined' && !!launchManager;", nav)
        self.assertIn("{key: 'changefund', group: 'Requests and orders'", nav)
        self.assertIn('a.ny !== false', nav)                          # not a second Needs you row
        self.assertIn("changefund: '/admin/change-fund'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/admin/change-fund'", read('app.py'))
        self.assertIn("if(view === 'changefund' && !(typeof launchManager !== 'undefined' && launchManager)) view = 'home';", read('static', 'js', 'navigation.js'))

    def test_the_ask_reaches_needs_you_not_home(self):
        self.assertIn("if(typeof chfNeedsYou === 'function') chfNeedsYou().forEach(add);", read('static', 'js', 'needs-you.js'))
        for f in ('right-now.js', 'home-lines.js'):
            self.assertNotIn('chf', read('static', 'js', f))
        js = read('static', 'js', 'change-fund.js')
        self.assertIn('now: true', js)                                # red, right now, for the orderers
        self.assertNotRegex(js, r'(?<![\w.])confirm\(')                # the hub's own sheet only
        self.assertIn('hubConfirm', js)
        self.assertFalse(re.search(r'[\U0001F300-\U0001FAFF✓]', js))
        # Placing an order answers the ask that's waiting.
        self.assertIn("if(typeof chfAnswerOpen === 'function') chfAnswerOpen();", read('static', 'js', 'safe-order.js'))


if __name__ == '__main__':
    unittest.main()
