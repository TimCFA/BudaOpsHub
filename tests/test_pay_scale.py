"""The pay scale (Tim, Dec 23 2026: "automatically input instead of manually
inputting all those"; he picked "Fill everyone once, then suggest"; "track
one when they officially pass their evaluation and are cleared for next
steps, and then secondarily when their pay rate will or did take effect").
Names and every figure are made up: the store's own never go in a test."""
import json
import os
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import test_headcount as th  # noqa: E402
from test_pay_rate import client  # noqa: E402
import pay_scale  # noqa: E402

store, appmod = th.store, th.appmod
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RATES = {k: {'start': str(5 + i), 'cert': str(5.5 + i)} for i, k in enumerate(pay_scale.LINE_IDS)}
CENTS = pay_scale.clean_scale(RATES, 20000)


def shift(name, start, end):
    return {'name': name, 'start': start, 'end': end}


class Ref(th.FakeRef):
    """The database takes 'person/entry' keys in one update."""
    def update(self, changes):
        kids = {k: v for k, v in changes.items() if '/' not in k}
        for k, v in changes.items():
            if '/' in k:
                top, kid = k.split('/')
                store.setdefault(self.path, {}).setdefault(top, {})[kid] = v
        if kids:
            super().update(kids)


class Rules(unittest.TestCase):
    def test_a_scale_needs_every_figure(self):
        self.assertEqual(CENTS['member_foh_limited'], {'start': 500, 'cert': 550})
        for bad in ({}, dict(RATES, lead={'start': '9'}), dict(RATES, lead={'start': '9', 'cert': '8'}), dict(RATES, lead={'start': 'x', 'cert': '8'})):
            with self.assertRaises(ValueError):
                pay_scale.clean_scale(bad, 20000)

    def test_lines(self):
        self.assertEqual(pay_scale.line_of('member', 'boh', 'limited'), 'member_boh_limited')
        self.assertEqual(pay_scale.line_of('member', '', 'open'), '')
        self.assertEqual(pay_scale.line_of('trainer', '', ''), '')
        self.assertEqual(pay_scale.line_of('lead', '', ''), 'lead')
        for k in pay_scale.LINE_IDS:
            self.assertEqual(pay_scale.line_of(*pay_scale.split_line(k).values()), k)

    def test_availability_from_the_rosters(self):
        week = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19']
        full = {d: [shift('Opal Open', '5:30a', '2:00p')] for d in week[:3]}
        eve = {d: [shift('Evie Evening', '4:00p', '10:30p')] for d in week}
        two = {d: [shift('Tia Two', '8:00a', '4:00p')] for d in week[:2]}
        seen = lambda n, r, side='foh': pay_scale.on_rosters(n, '', {side: r})
        self.assertEqual(seen('Opal Open', full), {'side': 'foh', 'full': 3, 'avail': 'open'})
        self.assertEqual(seen('Evie Evening', eve, 'boh'), {'side': 'boh', 'full': 0, 'avail': 'limited'})
        self.assertEqual(seen('Tia Two', two)['avail'], '')              # asked, never guessed
        self.assertEqual(seen('Nobody Here', two), {'side': '', 'full': None, 'avail': ''})

    def test_the_next_pay_period(self):
        p = {'start': '2026-12-06', 'days': 14}
        self.assertEqual(pay_scale.next_period(p, '2026-12-09'), '2026-12-20')
        self.assertEqual(pay_scale.next_period(p, '2026-12-20'), '2027-01-03')     # its first day is in it
        self.assertEqual(pay_scale.next_period(p, '2026-12-01'), '2026-12-06')
        self.assertEqual(pay_scale.next_period(None, '2026-12-01'), '')

    def test_when_a_new_rate_is_due(self):
        seen = {'side': 'foh', 'avail': 'open', 'full': 4}
        entry = {'id': 'a', 'cents': 600, 'line': 'member_foh', 'step': 'start', 'scale': 600, 'at': 10, 'effective': '2026-01-01'}
        due = lambda level, e, scale=CENTS, **kw: (lambda p: (p['due'], p['reason']))(pay_scale.person('A B', level, e, seen, scale, **kw))
        self.assertEqual(due('member', []), ('new', 'Pay scale'))
        self.assertEqual(due('member', [entry]), ('', 'Pay scale'))
        self.assertEqual(due('cert_member', [entry]), ('level', 'Certified'))
        self.assertEqual(due('trainer', [entry]), ('level', 'Promotion'))
        self.assertEqual(due('member', [dict(entry, step='cert', scale=650)]), ('level', 'Certification removed'))
        up = dict(CENTS, member_foh={'start': 700, 'cert': 800})
        self.assertEqual(due('member', [entry], up), ('scale', 'Pay scale'))
        # Typed by hand, off the scale: left alone until their level moves.
        typed = {'id': 'b', 'cents': 900, 'at': 10}
        self.assertEqual(due('member', [typed]), ('', 'Pay scale'))
        self.assertEqual(due('cert_member', [typed], level_at=20), ('level', 'Certified'))
        # The certified rate goes in before the approval that sets the level.
        self.assertEqual(due('cert_member', [dict(typed, reason='Certified')], level_at=20)[0], '')
        # What a director settled stands over the rosters.
        self.assertEqual(pay_scale.person('A B', 'member', [dict(entry, line='member_boh_limited')], seen, CENTS)['side'], 'boh')
        self.assertIsNone(pay_scale.person('A B', None, [], seen, CENTS))


class Endpoint(unittest.TestCase):
    def setUp(self):
        th.HeadcountTest.setUp(self)
        appmod.db.reference = lambda path: Ref(path)
        self.saved = {k: getattr(appmod, k) for k in ('_pass_people', '_trainee_hours_live', '_left_team', '_ensure_cache')}
        self.reviews, self.waiting = appmod.forms_api.cleared_reviews, appmod.forms_api.certs_waiting
        week = {d: [shift('Jordan Testcase', '6:00a', '2:00p')] for d in ('2026-12-14', '2026-12-15', '2026-12-16')}
        appmod._pass_people = lambda: [{'name': n, 'role': r} for n, r in (
            ('Jordan Testcase', 'member'), ('Riley Sample', 'trainer'), ('Casey Example', 'lead'), ('Avery Office', 'admin'), ('Gone Already', 'member'))]
        appmod._trainee_hours_live = lambda: ({}, {'foh': week, 'boh': {}}, {})
        appmod._left_team = lambda *a: ['Gone Already']
        appmod._ensure_cache = lambda: True
        appmod.forms_api.cleared_reviews = lambda: []
        appmod.forms_api.certs_waiting = lambda who=None: []
        self.director = client(manager=True, director=True, user={'name': 'Dana Director', 'role': 'director'})

    def tearDown(self):
        for k, v in self.saved.items():
            setattr(appmod, k, v)
        appmod.forms_api.cleared_reviews, appmod.forms_api.certs_waiting = self.reviews, self.waiting

    def post(self, body, c=None):
        r = (c or self.director).post('/api/team/pay-scale', json=body)
        return r.status_code, r.get_json()

    def pay(self, name):
        return self.director.get('/api/team/pay?name=' + name.replace(' ', '%20')).get_json()

    def fill(self, *rows, **kw):
        return self.post({'fill': [dict({'last': ''}, **r) for r in rows], 'effective': kw.get('effective', '2026-12-20')})

    def test_fill_once_then_nothing_is_due(self):
        code, got = self.post({'rates': RATES})
        self.assertEqual(code, 200, got)
        self.assertEqual([p['name'] for p in got['people']], ['Casey Example', 'Jordan Testcase', 'Riley Sample'])   # nobody who left
        self.assertEqual(got['offScale'], ['Avery Office'])
        self.assertEqual(got['people'][1]['avail'], 'open')
        self.assertEqual(got['people'][2]['avail'], '')
        self.assertNotIn('secure/payRates', store)                      # nothing until it is saved
        code, got = self.fill({'name': 'Jordan Testcase', 'line': 'member_foh', 'rate': '6'}, {'name': 'Casey Example', 'line': 'lead', 'rate': '99.5'})
        self.assertEqual((code, got['saved'], got['skipped']), (200, 2, []))
        e = self.pay('Jordan Testcase')['entries'][0]
        self.assertEqual((e['cents'], e['reason'], e['effective'], e['by'], e['line']), (600, 'Pay scale', '2026-12-20', 'Dana Director', 'member_foh'))
        due = {p['name']: (p['due'], p['off']) for p in got['people']}
        self.assertEqual(due, {'Jordan Testcase': ('', False), 'Casey Example': ('', True), 'Riley Sample': ('new', False)})
        # The same list sent twice adds nothing.
        code, got = self.fill({'name': 'Jordan Testcase', 'line': 'member_foh', 'rate': '6'})
        self.assertEqual((got['saved'], got['skipped']), (0, ['Jordan Testcase']))

    def test_all_or_nothing(self):
        self.post({'rates': RATES})
        good = {'name': 'Jordan Testcase', 'line': 'member_foh', 'rate': '6'}
        for bad in ({'name': 'Riley Sample', 'line': '', 'rate': '6'}, {'name': 'Riley Sample', 'line': 'lead', 'rate': '6'},
                    {'name': 'Riley Sample', 'line': 'trainer', 'rate': '600'}, {'name': 'No Body', 'line': 'lead', 'rate': '6'}):
            self.assertEqual(self.fill(good, bad)[0], 400)
        self.assertEqual(self.fill(good, effective='')[0], 400)
        self.assertNotIn('secure/payRates', store)

    def test_passed_and_when_the_pay_takes_effect(self):
        day = appmod._turnover_today()
        self.post({'rates': RATES})
        self.assertEqual(self.post({'periods': {'start': 'x', 'days': 14}})[0], 400)
        self.assertEqual(self.post({'periods': {'start': '2026-12-06', 'days': 14}})[0], 200)
        self.post({'rates': RATES})
        appmod.forms_api.cleared_reviews = lambda: [{'id': 'rev1', 'name': 'Jordan Testcase', 'level': 'cert_member', 'clearedOn': day, 'at': 1}]
        appmod.forms_api.certs_waiting = lambda who=None: [{'id': 'rev1', 'name': 'Jordan Testcase', 'level': 'cert_member'}]
        got = self.director.get('/api/team/pay-scale').get_json()
        p = next(x for x in got['people'] if x['name'] == 'Jordan Testcase')
        starts = pay_scale.next_period({'start': '2026-12-06', 'days': 14}, day)      # a saved scale keeps the pay periods
        self.assertEqual((p['step'], p['reason'], p['cleared'], p['starts']), ('cert', 'Certified', day, starts))
        self.assertEqual(got['certified'], [{'name': 'Jordan Testcase', 'levelLabel': 'Certified Team Member', 'cleared': day, 'effective': ''}])
        code, got = self.fill({'name': 'Jordan Testcase', 'line': 'member_foh', 'rate': '6.5', 'effective': starts}, effective=day)
        self.assertEqual((code, got['certified'][0]['effective']), (200, starts))
        e = self.pay('Jordan Testcase')['entries'][0]
        self.assertEqual((e['review'], e['cleared'], e['effective']), ('rev1', day, starts))
        kept = next(iter(next(iter(store['secure/payRates'].values())).values()))
        self.assertNotIn('cleared', kept)                               # the day they passed is kept once, on the review
        self.assertNotIn('passed', kept)
        self.assertEqual(appmod._cert_pay_starts('Jordan Testcase', day), starts)

    def test_the_stores_pay_periods_need_no_typing(self):
        got = self.post({'rates': RATES})[1]
        self.assertEqual(got['periods'], {'start': '2026-11-22', 'days': 14})
        self.assertEqual(pay_scale.next_period(got['periods'], '2026-12-23'), '2027-01-03')
        self.assertNotIn('periods', store['secure/payScale'])
        got = self.post({'periods': {'start': '2026-12-07', 'days': 7}})[1]
        self.assertEqual(got['periods'], {'start': '2026-12-07', 'days': 7})

    def test_passed_outside_the_hub(self):
        self.director.post('/api/team/pay', json={'name': 'Riley Sample', 'rate': '9', 'effective': '2026-11-01', 'reason': 'Certified', 'passed': '2026-10-20'})
        self.assertEqual(self.pay('Riley Sample')['entries'][0]['cleared'], '2026-10-20')

    def test_directors_only(self):
        admin = client(manager=True, director=True, user={'name': 'Ari Admin', 'role': 'admin'})
        shared = client(manager=True, user={'name': 'Manager', 'role': 'manager'})
        lead = client(user={'name': 'Lee Lead', 'role': 'lead'})
        for c in (admin, shared, lead, appmod.app.test_client()):
            self.assertEqual(c.get('/api/team/pay-scale').status_code, 403)
            self.assertEqual(self.post({'rates': RATES}, c)[0], 403)
        self.assertNotIn('secure/payScale', store)


class ClearedOn(unittest.TestCase):
    def test_one_date_on_the_review(self):
        f = appmod.forms_api
        self.assertEqual(f.cleared_on({'passed': True, 'clearedOn': '2026-12-09', 'createdAt': 1}), '2026-12-09')
        self.assertEqual(f.cleared_on({'passed': True, 'createdAt': 1797998400000}), '2026-12-22')     # late evening in the store
        self.assertEqual(f.cleared_on({'passed': False, 'createdAt': 1797998400000}), '')


class Page(unittest.TestCase):
    def read(self, *p):
        with open(os.path.join(ROOT, *p), encoding='utf-8') as fh:
            return fh.read()

    def test_a_scale_from_a_file(self):
        src = self.read('static', 'js', 'pay-scale.js')
        text = 'Level,Starting,Certified\n' + '\n'.join(f'{l},{RATES[k]["start"]},${RATES[k]["cert"]}' for k, l in pay_scale.LINES)
        out = subprocess.run(['node', '-e', f'{src}\nconsole.log(JSON.stringify([pslParse({json.dumps(text)}), pslParse("hello"), '
                              'pslLine("member","foh","limited"), pslLine("member","","open"), pslLine("lead","","")]))'],
                             capture_output=True, text=True, check=True).stdout
        got = json.loads(out)
        self.assertEqual(got[0], RATES)
        self.assertEqual(got[1:], [{}, 'member_foh_limited', '', 'lead'])

    def test_wired(self):
        nav, page = self.read('static', 'js', 'bottom-nav.js'), self.read('cfa-buda-ops-hub-complete.html')
        self.assertIn("case 'payscale': return typeof payShown === 'function' && payShown();", nav)
        self.assertIn("if(view === 'payscale' && !(typeof payShown === 'function' && payShown())) view = 'home';", self.read('static', 'js', 'navigation.js'))
        self.assertLess(page.index('/static/js/pay-rate.js'), page.index('/static/js/pay-scale.js'))
        self.assertIn('hubConfirm', self.read('static', 'js', 'pay-scale.js'))


if __name__ == '__main__':
    unittest.main()
