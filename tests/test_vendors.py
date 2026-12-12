"""Approved vendors on a repair ticket (Tim, Dec 11 2026: the store called
out the wrong vendors and paid far more than it should; the suggestion shows
on the ticket for whoever picks it up, no page of its own). vendors_api.py,
static/js/vendors.js.

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef). Every vendor and name here is made up.
"""
import json
import os
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import vendors_api as V  # noqa: E402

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


def ev(i, typ, data, by='Aliyah Test'):
    return {'id': f'{i:013d}-aaaaaa', 'at': i, 'type': typ, 'byName': by, 'data': data}


class Rules(unittest.TestCase):
    def test_the_starting_list_names_kinds_of_need_and_no_vendor(self):
        st = V.fold([])
        self.assertIn('Ice machine', [n['name'] for n in st['needs']])
        for n in st['needs']:
            self.assertIsNone(n['first'])          # never a made-up vendor: the Admin Team adds the store's own
            self.assertTrue(n['words'])
        self.assertEqual(st['picks'], {})

    def test_a_need_changed_then_dropped_then_a_pick(self):
        n = V.clean_need({'id': 'ice', 'name': 'Ice machine', 'words': 'ice, Hielo, ice',
                          'first': {'name': 'Frosty Co', 'phone': '(512) 555-0100', 'rate': '$90 trip'},
                          'avoid': [{'name': 'Pricey Ice', 'why': '$300 fee'}, {'name': ''}]}, set())
        self.assertEqual(n['words'], ['ice', 'hielo'])
        self.assertEqual(n['avoid'], [{'name': 'Pricey Ice', 'why': '$300 fee'}])
        st = V.fold([ev(1, 'need', {'need': n}), ev(2, 'drop', {'id': 'pests'}),
                     ev(3, 'pick', {'ticket': 'repair_request/abcdef12', 'need': 'ice'})])
        ice = [x for x in st['needs'] if x['id'] == 'ice'][0]
        self.assertEqual((ice['first']['name'], ice['by'], ice['at']), ('Frosty Co', 'Aliyah Test', 1))
        self.assertNotIn('pests', [x['id'] for x in st['needs']])
        self.assertEqual(st['picks']['repair_request/abcdef12']['need'], 'ice')
        st = V.fold([ev(3, 'pick', {'ticket': 'repair_request/abcdef12', 'need': 'ice'}),
                     ev(4, 'pick', {'ticket': 'repair_request/abcdef12', 'need': ''})])
        self.assertEqual(st['picks'], {})       # back to the ticket's words

    def test_a_backup_with_no_first_moves_up_and_a_phone_is_only_a_phone(self):
        n = V.clean_need({'name': 'Signs', 'backup': {'name': 'Sign Guys', 'phone': 'javascript:alert(1)'}}, set())
        self.assertEqual(n['first']['name'], 'Sign Guys')
        self.assertEqual(n['first']['phone'], '')
        self.assertIsNone(n['backup'])
        with self.assertRaises(V.Refused):
            V.clean_need({'name': 'x'}, set())


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        appmod.app.extensions['vendors_store'].reset()
        self.c = appmod.app.test_client()

    def tearDown(self):
        appmod.db.reference = self.was
        appmod.app.extensions['vendors_store'].reset()

    def as_(self, name=None, role=None, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def send(self, typ, data, cid=''):
        return self.c.post('/api/vendors/events', json={'type': typ, 'cid': cid, 'data': data})

    def test_team_leads_read_the_list_and_only_the_keepers_change_it(self):
        for who in [(None, None), ('Ava Brooks', 'member'), ('Maya Chen', 'trainer')]:
            self.as_(*who)
            self.assertIn(self.c.get('/api/vendors').status_code, (401, 403), who)
            self.assertIn(self.send('drop', {'id': 'ice'}).status_code, (401, 403), who)
        self.as_('Aliyah Test', 'admin')
        self.assertEqual(self.send('pick', {'ticket': 'repair_request/0123abcd', 'need': 'ice'}).status_code, 200)
        d = self.c.get('/api/vendors').get_json()
        self.assertTrue(d['keeper'])
        self.assertIn('repair_request/0123abcd', d['picks'])
        self.as_('Luis Ortega', 'lead')
        d = self.c.get('/api/vendors').get_json()
        self.assertFalse(d['keeper'])
        self.assertEqual(d['picks'], {})                     # the tickets stay with the inbox's readers
        self.assertIn('Ice machine', [n['name'] for n in d['needs']])
        self.assertEqual(self.send('drop', {'id': 'ice'}).status_code, 403)
        self.as_(manager=True)
        self.assertTrue(self.c.get('/api/vendors').get_json()['keeper'])

    def test_the_admin_team_adds_a_vendor_and_picks_for_a_ticket(self):
        self.as_('Aliyah Test', 'admin')
        r = self.send('need', {'id': 'cold', 'name': 'Walk-in, freezer and reach-ins', 'words': 'walk-in, cooler',
                               'first': {'name': 'Cold Creek Service', 'phone': '512-555-0142', 'rate': '$95 trip'}}, cid='c1')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.send('need', {'id': 'cold', 'name': 'whatever'}, cid='c1').get_json()['again'], True)
        self.assertEqual(self.send('pick', {'ticket': 'repair_request/0123abcd', 'need': 'cold'}).status_code, 200)
        self.assertEqual(self.send('pick', {'ticket': '../etc', 'need': 'cold'}).status_code, 400)
        self.assertEqual(self.send('pick', {'ticket': 'repair_request/0123abcd', 'need': 'nope'}).status_code, 404)
        self.assertEqual(self.send('need', {'name': 'Ice machine'}).status_code, 409)
        appmod.app.extensions['vendors_store'].reset()      # another server reads what was written
        d = self.c.get('/api/vendors').get_json()
        cold = [n for n in d['needs'] if n['id'] == 'cold'][0]
        self.assertEqual((cold['first']['name'], cold['by']), ('Cold Creek Service', 'Aliyah Test'))
        self.assertEqual(d['picks']['repair_request/0123abcd']['need'], 'cold')
        self.assertTrue(all(k.startswith('vendors/events/') for k in store))   # never a saved-state section


class Matching(unittest.TestCase):
    def run_js(self, script):
        out = subprocess.run(['node', '-e', script], cwd=ROOT, capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    def test_the_ticket_words_find_the_kind_of_need(self):
        needs = json.dumps(V.fold([])['needs'])
        got = self.run_js(f"""
const {{avMatch, avWants, avFind}} = require('./static/js/vendors.js'); const N = {needs};
const m = (v) => {{ const r = avMatch(N, v, ['what']); return r ? r.need.id : null; }};
console.log(JSON.stringify([
  m({{what: 'Walk-in cooler', details: 'Not cold, 48 degrees'}}),
  m({{what: 'Fryer 3', details: 'oil not heating'}}),
  m({{what: 'Back door', details: 'the lock sticks'}}),
  m({{what: 'Máquina de hielo', details: ''}}),
  m({{what: 'Toilet', details: 'leaking in the men\\'s room'}}),
  m({{what: 'Something', details: 'it makes a noise'}}),
  m({{what: 'AC', details: ''}}),
  avWants({{vendorHint: {{skipIf: {{field: 'kind', eq: 'supplies'}}}}}}, {{kind: 'supplies'}}),
  avWants({{vendorHint: {{skipIf: {{field: 'kind', eq: 'supplies'}}}}}}, {{kind: 'repair'}}),
  avWants({{}}, {{}}),
  avFind(N, 'ice').map(n => n.id),
  avFind(N, 'walk in').map(n => n.id)
]));""")
        self.assertEqual(got, ['cold', 'fryers', 'doors', 'ice', 'plumbing', None, 'hvac', False, True, False, ['ice'], ['cold']])


class Wiring(unittest.TestCase):
    def test_the_repair_ticket_carries_the_card(self):
        defs = read('static', 'forms', 'form-definitions.js')
        self.assertIn("vendorHint: { skipIf: { field: 'kind', eq: 'supplies' }, strong: ['what'] }", defs)
        self.assertIn('opts.ticketExtra', read('static', 'forms', 'forms-engine.js'))
        self.assertIn('avTicketCard', read('static', 'js', 'forms.js'))
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('/static/js/vendors.js', page)
        self.assertIn('/static/css/vendors.css', page)

    def test_its_page_under_requests(self):
        # Tim, Dec 11 2026: "Honestly we should have a page with our list of approved vendors".
        from navcats import cat_of
        self.assertEqual(cat_of('vendors'), 'requests')
        self.assertIn("vendors: '/vendors'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/vendors'", read('app.py'))
        self.assertIn('id="vendorsView"', read('cfa-buda-ops-hub-complete.html'))
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("vendors: {label: 'Approved Vendors'", nav)
        self.assertIn("case 'vendors': return lead();", nav)
        navjs = read('static', 'js', 'navigation.js')
        self.assertIn("view === 'vendors' && !(typeof avShown === 'function' && avShown())", navjs)
        self.assertIn("view === 'vendors' && typeof avActivate === 'function'", navjs)

    def test_the_starting_list_is_grouped(self):
        self.assertEqual({n['group'] for n in V.fold([])['needs']}, {'kitchen', 'building', 'other'})
        self.assertEqual(V.clean_need({'name': 'Signs', 'group': 'nope'}, set())['group'], 'other')


if __name__ == '__main__':
    unittest.main()
