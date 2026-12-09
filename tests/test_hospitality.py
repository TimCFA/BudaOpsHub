"""Hospitality Supplies (Tim, Dec 5-6 2026): hospitality_api.py and
hospitality.js. The Admin Team's ordering document as a page: the monthly
kits' order (due on the order day, for next month's kits), the leaders'
asks for "as needed" items, what arrived, and the list itself.

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef). Every name here is made up.
"""
import os
import re
import sys
import unittest

from navcats import cat_of, menu_on_computer
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import hospitality_api as H  # noqa: E402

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


class Rules(unittest.TestCase):
    def test_the_starting_list_is_the_admin_teams_document(self):
        st = H.fold([])
        names = {i['id']: i for i in st['items']}
        monthly = [i for i in st['items'] if i['group'] == 'monthly']
        self.assertEqual([i['name'] for i in monthly], ['Assorted magnets', 'Stadium cups', 'Sunglasses', 'Cow bells', 'Cow plushies', 'Big Cow'])
        self.assertEqual((names['cups']['qty'], names['cups']['price']), (60, 0.95))
        self.assertEqual((names['cowbells']['qty'], names['cowbells']['price']), (60, 2.35))
        self.assertEqual(names['plushies']['unit'], 'case of 125')
        self.assertIn('1st and the 15th', names['stickers']['note'])
        self.assertEqual(st['settings'], {'budget': 1000, 'kits': 60, 'orderDay': 15, 'remindDays': 5})
        for i in st['items']:
            for link in i['links']:
                self.assertTrue(link.startswith('https://'), link)

    def test_the_order_is_for_next_months_kits_due_on_the_order_day(self):
        st = H.fold([])
        early = H.cycle(st, date(2026, 12, 6))
        self.assertEqual((early['kits'], early['kitsLabel'], early['due'], early['status'], early['daysLeft']), ('2027-01', 'January', '2026-12-15', 'early', 9))
        self.assertEqual(H.cycle(st, date(2026, 12, 10))['status'], 'due')       # five days before
        self.assertEqual(H.cycle(st, date(2026, 12, 15))['status'], 'due')
        self.assertEqual(H.cycle(st, date(2026, 12, 16))['status'], 'late')

    def test_an_ask_waits_then_is_ordered_then_arrives(self):
        ev = [
            {'id': '001', 'at': 1, 'type': 'ask', 'by': 'p1', 'byName': 'Luis Ortega', 'data': {'item': 'balloons', 'name': 'Cow balloons', 'qty': 2, 'unit': 'x', 'note': '', 'needBy': ''}},
        ]
        self.assertEqual(H.fold(ev)['asks']['001']['status'], 'waiting')
        ev.append({'id': '002', 'at': 2, 'type': 'place', 'by': 'a', 'byName': 'Sam Rivera', 'data': {'kind': 'monthly', 'kits': '2027-01', 'note': '',
                   'lines': [{'item': 'cups', 'name': 'Stadium cups', 'qty': 60, 'price': 0.95, 'total': 57.0},
                             {'item': 'balloons', 'name': 'Cow balloons', 'qty': 2, 'price': 25, 'total': 50.0, 'ask': '001'}]}})
        st = H.fold(ev)
        self.assertEqual(st['asks']['001']['status'], 'ordered')
        self.assertEqual(st['orders']['002']['total'], 107.0)
        ev.append({'id': '003', 'at': 3, 'type': 'arrive', 'by': 'p1', 'byName': 'Luis Ortega', 'data': {'order': '002', 'lines': [1]}})
        st = H.fold(ev)
        self.assertEqual(st['asks']['001']['status'], 'arrived')
        self.assertEqual(H.order_view(st['orders']['002'])['linesLeft'], 1)
        self.assertEqual(H.cycle(st, date(2026, 12, 20))['status'], 'placed')

    def test_taking_an_order_off_puts_its_asks_back(self):
        ev = [
            {'id': '001', 'at': 1, 'type': 'ask', 'by': 'p1', 'byName': 'L', 'data': {'item': 'crayons', 'name': 'Crayons', 'qty': 1}},
            {'id': '002', 'at': 2, 'type': 'place', 'by': 'a', 'byName': 'S', 'data': {'kind': 'extra', 'kits': '', 'lines': [{'name': 'Crayons', 'qty': 1, 'price': 40, 'total': 40.0, 'ask': '001'}]}},
            {'id': '003', 'at': 3, 'type': 'unplace', 'by': 'a', 'byName': 'S', 'data': {'of': '002'}},
        ]
        st = H.fold(ev)
        self.assertEqual(st['orders'], {})
        self.assertEqual(st['asks']['001']['status'], 'waiting')

    def test_the_list_is_checked_never_quietly_dropped(self):
        with self.assertRaises(H.Refused):
            H.clean_items([{'name': ''}])
        with self.assertRaises(H.Refused):
            H.clean_items([{'name': 'Cups', 'qty': 1.5}])
        out = H.clean_items([{'name': 'Cups', 'qty': 60, 'price': '0.95', 'links': ['www.example.com/cups', 'javascript:alert(1)']},
                             {'name': 'Cups', 'group': 'monthly'}])
        self.assertEqual(out[0]['links'], ['https://www.example.com/cups'])
        self.assertNotEqual(out[0]['id'], out[1]['id'])
        self.assertEqual(out[0]['group'], 'asneeded')
        with self.assertRaises(H.Refused):
            H.clean_settings({'orderDay': 31})


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.saved = {k: getattr(appmod, k) for k in ('_badges_today',)}
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._badges_today = lambda: '2026-12-12'
        appmod.app.extensions['hospitality_store'].reset()
        self.c = appmod.app.test_client()

    def tearDown(self):
        appmod.db.reference = self.was
        for k, v in self.saved.items():
            setattr(appmod, k, v)
        appmod.app.extensions['hospitality_store'].reset()

    def as_(self, name=None, role=None, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def send(self, typ, data, cid=''):
        return self.c.post('/api/hospitality/events', json={'type': typ, 'cid': cid, 'data': data})

    def test_team_members_and_signed_out_devices_see_nothing(self):
        self.as_()
        self.assertEqual(self.c.get('/api/hospitality').status_code, 401)
        self.as_('Ava Brooks', 'member')
        self.assertEqual(self.c.get('/api/hospitality').status_code, 403)
        self.as_('Maya Chen', 'trainer')
        self.assertEqual(self.send('ask', {'item': 'crayons', 'qty': 1}).status_code, 403)

    def test_a_lead_asks_and_the_admin_team_sees_it_waiting(self):
        self.as_('Luis Ortega', 'lead')
        d = self.c.get('/api/hospitality').get_json()
        self.assertFalse(d['orderer'])
        self.assertNotIn('waiting', d)                       # the order is the Admin Team's
        r = self.send('ask', {'item': 'balloons', 'qty': 3, 'note': 'Cow night', 'needBy': '2026-12-18'}, 'a1')
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue(self.send('ask', {'item': 'balloons', 'qty': 3}, 'a1').get_json()['again'])   # sent twice: kept once
        mine = self.c.get('/api/hospitality').get_json()['mine']
        self.assertEqual([(a['name'], a['qty'], a['status']) for a in mine], [('Cow balloons', 3, 'waiting')])
        self.as_('Pat Admin', 'admin')
        d = self.c.get('/api/hospitality').get_json()
        self.assertTrue(d['orderer'])
        self.assertEqual([(a['name'], a['by'], a['note'], a['needBy']) for a in d['waiting']], [('Cow balloons', 'Luis Ortega', 'Cow night', '2026-12-18')])
        self.assertEqual(d['cycle']['status'], 'due')         # Dec 12: three days before the 15th

    def test_something_else_needs_words_and_a_number(self):
        self.as_('Luis Ortega', 'lead')
        self.assertEqual(self.send('ask', {'item': '', 'what': '', 'qty': 1}).status_code, 400)
        self.assertEqual(self.send('ask', {'item': 'crayons', 'qty': 0}).status_code, 400)
        self.assertEqual(self.send('ask', {'item': '', 'what': 'Cow costume fan', 'qty': 1}).status_code, 200)

    def test_only_orderers_place_and_keep_the_list(self):
        self.as_('Luis Ortega', 'lead')
        self.assertEqual(self.send('place', {'kind': 'monthly', 'kits': '2027-01', 'lines': [{'name': 'Cups', 'qty': 60, 'price': 0.95}]}).status_code, 403)
        self.assertEqual(self.send('list', {'items': [{'name': 'Cups'}]}).status_code, 403)

    def test_placing_the_monthly_order_and_marking_it_arrived(self):
        self.as_('Luis Ortega', 'lead')
        ask = self.send('ask', {'item': 'crayons', 'qty': 1}).get_json()['id']
        self.as_('Sam Rivera', 'director', manager=True)
        r = self.send('place', {'kind': 'monthly', 'kits': '2027-01', 'note': 'Plushies skipped',
                                'lines': [{'item': 'cups', 'name': 'Stadium cups', 'qty': 60, 'price': 0.95},
                                          {'item': 'crayons', 'name': 'Crayons', 'qty': 1, 'price': 40, 'ask': ask}]})
        self.assertEqual(r.status_code, 200, r.get_json())
        d = self.c.get('/api/hospitality').get_json()
        self.assertEqual(d['cycle']['status'], 'placed')
        self.assertEqual(d['current']['total'], 97.0)
        self.assertEqual(d['waiting'], [])
        # the same ask can't go on a second order
        self.assertEqual(self.send('place', {'kind': 'extra', 'lines': [{'name': 'Crayons', 'qty': 1, 'price': 40, 'ask': ask}]}).status_code, 409)
        self.as_('Luis Ortega', 'lead')                     # a lead at the restaurant marks it in
        self.assertEqual(self.send('arrive', {'order': d['current']['id'], 'lines': 'all'}).status_code, 200)
        d = self.c.get('/api/hospitality').get_json()
        self.assertEqual(d['current']['linesLeft'], 0)
        self.assertEqual([(n['name'], n['status']) for n in d['news']], [('Crayons', 'arrived')])
        self.as_('Sam Rivera', 'director', manager=True)
        self.assertEqual(self.send('unplace', {'of': d['current']['id']}).status_code, 409)   # it arrived: it stays

    def test_the_asker_or_an_orderer_withdraws_a_waiting_ask(self):
        self.as_('Luis Ortega', 'lead')
        ask = self.send('ask', {'item': 'filler', 'qty': 1}).get_json()['id']
        self.as_('Kim Lee', 'lead')
        self.assertEqual(self.send('unask', {'of': ask}).status_code, 403)
        self.as_('Luis Ortega', 'lead')
        self.assertEqual(self.send('unask', {'of': ask}).status_code, 200)
        self.assertEqual(self.c.get('/api/hospitality').get_json()['mine'][0]['status'], 'withdrawn')

    def test_changing_the_list_and_the_settings(self):
        self.as_('Pat Admin', 'admin')
        d = self.c.get('/api/hospitality').get_json()
        items = d['items']
        items[0]['price'] = 2.75
        items.append({'name': 'Cow tattoos', 'group': 'asneeded', 'price': 9, 'links': ['https://example.com/t']})
        r = self.send('list', {'items': items, 'settings': dict(d['settings'], budget=1200, orderDay=12)})
        self.assertEqual(r.status_code, 200, r.get_json())
        d = self.c.get('/api/hospitality').get_json()
        self.assertEqual(d['items'][0]['price'], 2.75)
        self.assertEqual(d['items'][-1]['name'], 'Cow tattoos')
        self.assertEqual((d['settings']['budget'], d['cycle']['due']), (1200, '2026-12-12'))
        self.assertEqual(d['listed']['by'], 'Pat Admin')

    def test_events_are_one_record_each_never_saved_state(self):
        self.as_('Luis Ortega', 'lead')
        self.send('ask', {'item': 'crayons', 'qty': 1})
        self.assertEqual(len([k for k in store if k.startswith('hospitality/events/')]), 1)
        self.assertFalse(any(k.startswith('state') for k in store))


class Page(unittest.TestCase):
    def test_the_page_is_wired_like_every_other(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="hospitalityView"', html)
        self.assertIn('/static/js/hospitality.js', html)
        self.assertIn('/static/css/hospitality.css', html)
        self.assertEqual(cat_of('hospitality'), 'plan')                                     # an order, not a shift list (Dec 8 2026)
        self.assertIn("hospitality: '/lists/hospitality'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/lists/hospitality'", read('app.py'))
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("hospitality: {label: 'Hospitality Supplies'", nav)
        self.assertIn("case 'hospitality': return lead();", nav)
        lm = read('static', 'js', 'launch-mode.js')
        self.assertIn("'hospitality'", re.search(r'const LAUNCH_VIEWS = \[[^\]]*\]', lm).group(0))
        self.assertNotIn("{view: 'hospitality'", lm)          # not a Lists pill: it is in Plan and order (Dec 8 2026)
        navjs = read('static', 'js', 'navigation.js')
        self.assertIn("view === 'hospitality' && !(typeof hsShown === 'function' && hsShown())", navjs)
        self.assertIn("view === 'hospitality' && typeof hsActivate", navjs)

    def test_team_leads_and_up_like_the_safe_count(self):
        self.assertIn("function hsShown(){ return !(typeof scHidden === 'function' && scHidden()); }", read('static', 'js', 'hospitality.js'))

    def test_home_has_a_section_for_its_line(self):
        rn = read('static', 'js', 'right-now.js')
        self.assertIn("if(g === 'hospitality') return 'hospitality';", rn)
        for layout in ('lead', 'admin', 'director'):
            self.assertRegex(rn, r"\n  %s: \[[^\]]*'hospitality'" % layout)
        self.assertIn("else if(what === 'hospitality'){ launchShowTab('hospitality');", rn)

    def test_forms_points_leaders_here(self):
        defs = read('static', 'forms', 'form-definitions.js')
        self.assertIn("go: 'hospitality'", defs)
        self.assertIn("if (f.leaderOnly && !isLeader) return null;", read('static', 'forms', 'forms-engine.js'))

    def test_line_icons_never_emoji(self):
        js = read('static', 'js', 'hospitality.js') + read('static', 'css', 'hospitality.css')
        self.assertIsNone(re.search('[\U0001F300-\U0001FAFF☀-➿]', js))


if __name__ == '__main__':
    unittest.main()
