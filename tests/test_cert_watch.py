"""Certification at the month's cutoff (Tim, Dec 23 2026: he picked A, "Inside
Talent and Needs you"): cert_watch.py, app.py /api/certwatch, cert-watch.js.

Run: python3 -m unittest discover tests
Firebase is a dict of paths. Every name here is made up.
"""
import os
import re
import sys
import unittest
from datetime import date
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import cert_watch as C  # noqa: E402
import talent_api as T  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEC, JAN, FEB = date(2026, 12, 31), date(2027, 1, 28), date(2027, 2, 25)
NONE = {'told': [], 'book': [], 'talk': []}


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def pea(day, position, score):
    return (f'{day}T12:00', position, score, 'Eli Brooks')


def peas(day='2026-12-20', **scores):
    return [pea(day, p, s) for p, s in dict({'OMD': 2.9, 'Host': 2.8, 'Bagging': 3.0}, **scores).items()]


def stand(today, ratings, certified=False, since=None, did=NONE, **kw):
    s = C.stand(date.fromisoformat(today), ratings, certified, since, did, **kw)
    return s and s['state']


def talk(outcome, day, steps=None):
    return dict(NONE, talk=[{'id': 't1', 'by': 'Tess Lane', 'date': day, 'outcome': outcome, 'note': 'x', 'steps': steps or {}}])


class TheCutoffs(unittest.TestCase):
    def test_the_last_thursday_of_each_month_from_december(self):
        self.assertEqual(C.cutoffs(date(2026, 12, 24)), ([], DEC))
        self.assertEqual(C.cutoffs(DEC), ([], DEC))                         # its own day still counts
        self.assertEqual(C.cutoffs(date(2027, 1, 1)), ([DEC], JAN))
        self.assertEqual(C.cutoffs(date(2027, 2, 26))[0], [DEC, JAN, FEB])
        for y in (2027, 2028):
            for m in range(1, 13):
                d = C.last_thursday(y, m)
                self.assertEqual((d.weekday(), d.month), (3, m))
                self.assertGreater(d.day, 21)

    def test_a_pea_after_the_cutoff_never_changes_it(self):
        got = peas() + [pea('2027-01-02', 'Host', 1.0)]
        self.assertEqual(C.mark(got, DEC)['state'], 'green')
        self.assertEqual(C.mark(got, JAN)['state'], 'under')
        close = peas() + [('2027-01-01T01:30', 'Host', 1.0, 'x')]           # typed after midnight: Thursday's close
        self.assertEqual(C.mark(close, DEC)['state'], 'under')

    def test_green_is_every_rated_position_three_at_least(self):
        self.assertEqual(C.mark(peas()[:2], DEC)['state'], 'few')
        self.assertEqual(C.mark([], DEC)['state'], 'none')
        self.assertEqual(C.mark(peas(Host=2.74), DEC)['under'], [{'position': 'Host', 'score': 2.74}])
        self.assertEqual(C.mark(peas(Host=2.75), DEC)['state'], 'green')


class NotCertifiedYet(unittest.TestCase):
    def test_green_then_still_green_makes_the_evaluation_due(self):
        self.assertEqual(stand('2026-12-31', peas()), 'track')
        self.assertEqual(stand('2027-01-01', peas()), 'green')
        self.assertEqual(stand('2027-01-28', peas()), 'green')              # the cutoff's day isn't over
        self.assertEqual(stand('2027-01-29', peas()), 'evaluate')

    def test_a_slip_starts_over(self):
        got = peas() + peas('2027-01-10', Host=1.5) + [pea(f'2027-02-0{i}', 'Host', 3.0) for i in range(1, 5)]
        self.assertIsNone(stand('2027-01-29', [r for r in got if r[0] < '2027-01-29']))
        self.assertEqual(stand('2027-02-26', got), 'green')
        self.assertEqual(stand('2027-03-26', got), 'evaluate')

    def test_an_evaluation_already_handled_is_not_asked_for(self):
        self.assertIsNone(stand('2027-02-01', peas(), waiting=True))
        self.assertIsNone(stand('2027-02-01', peas(), trial=True))
        self.assertIsNone(stand('2027-02-03', peas(), held=date(2027, 2, 2)))
        self.assertEqual(stand('2027-02-26', peas(), held=date(2027, 2, 2)), 'evaluate')     # still green next month: asked again

    def test_a_booking_belongs_to_its_run(self):
        did = dict(NONE, book=[{'name': 'x', 'date': '2027-02-03', 'at_day': '2027-01-30', 'by': 'Tess Lane'}])
        s = lambda day, **kw: C.stand(date.fromisoformat(day), peas(), False, None, did, **kw)
        self.assertEqual(s('2027-02-01')['book']['date'], '2027-02-03')
        self.assertIsNone(s('2027-02-26', held=date(2027, 2, 3))['book'])


class Certified(unittest.TestCase):
    LOW = peas(Host=2.6)

    def test_under_green_then_still_under_makes_the_conversation_due(self):
        self.assertEqual(stand('2026-12-31', self.LOW, True), 'slip')
        self.assertEqual(stand('2027-01-01', self.LOW, True), 'yellow')
        self.assertEqual(stand('2027-01-29', self.LOW, True), 'talk')
        self.assertIsNone(stand('2027-01-29', peas(), True))

    def test_red_counts_the_same_and_so_does_another_position(self):
        got = peas(Host=1.0) + [pea(f'2027-01-0{i}', 'Host', 3.0) for i in range(1, 5)] + [pea('2027-01-09', 'OMD', 1.0)]
        self.assertEqual(stand('2027-01-29', got, True), 'talk')

    def test_back_to_green_ends_it(self):
        got = self.LOW + [pea(f'2027-01-0{i}', 'Host', 3.0) for i in range(1, 5)]
        self.assertIsNone(stand('2027-01-29', got, True))

    def test_a_new_certification_starts_clean(self):
        self.assertEqual(stand('2027-02-26', self.LOW, True, since=date(2027, 2, 3)), 'yellow')
        self.assertEqual(stand('2027-02-05', self.LOW, True, since=date(2027, 2, 3)), 'slip')

    def test_kept_starts_the_count_over(self):
        self.assertEqual(stand('2027-02-01', self.LOW, True, did=talk('keep', '2027-01-29')), 'slip')
        self.assertEqual(stand('2027-02-26', self.LOW, True, did=talk('keep', '2027-01-29')), 'yellow')

    def test_off_waits_for_its_steps_then_the_path_starts_again(self):
        steps = {k: {'by': 'Ada Hill', 'date': '2027-02-01'} for k in C.STEPS}
        self.assertEqual(stand('2027-02-01', self.LOW, True, did=talk('off', '2027-01-29')), 'off')
        self.assertEqual(stand('2027-02-01', self.LOW, False, since=date(2027, 2, 1), did=talk('off', '2027-01-29')), 'off')      # pay still to do
        s = lambda day, got: stand(day, got, False, since=date(2027, 2, 1), did=talk('off', '2027-01-29', steps))
        self.assertIsNone(s('2027-02-02', self.LOW))
        green = self.LOW + [pea(f'2027-02-0{i}', 'Host', 3.0) for i in range(2, 6)]
        self.assertEqual((s('2027-02-26', green), s('2027-03-26', green)), ('green', 'evaluate'))
        self.assertEqual(stand('2027-05-01', self.LOW, True, since=date(2027, 4, 1), did=talk('off', '2027-01-29')), 'yellow')      # certified again


class TheRows(unittest.TestCase):
    def flag(self, day, ratings, certified=False, did=NONE):
        s = C.stand(date.fromisoformat(day), ratings, certified, None, did)
        f = C.flag(dict(s, name='Cole Bennett'), date.fromisoformat(day))
        return f and (f['list'], f['tag'], f['do'])

    def test_what_each_asks_for(self):
        low = peas(Host=2.6)
        told = dict(NONE, told=[{'name': 'x', 'date': '2027-01-04', 'by': 'Tess Lane'}])
        self.assertEqual(self.flag('2027-01-04', low, True), ('week', 'Let them know', 'cert'))
        self.assertIsNone(self.flag('2027-01-05', low, True, told))
        self.assertEqual(self.flag('2027-01-21', low, True, told), ('week', 'Needs a PEA', 'cert'))
        self.assertIsNone(self.flag('2027-01-21', low + [pea('2027-01-15', 'Host', 2.7)], True, told))
        self.assertEqual(self.flag('2027-01-29', low, True), ('needs', 'Talk due', 'cert'))
        self.assertEqual(self.flag('2027-01-29', peas()), ('needs', 'Not booked', 'certbook'))
        book = lambda d: dict(NONE, book=[{'name': 'x', 'date': d, 'at_day': '2027-01-29', 'by': 'x'}])
        self.assertEqual(self.flag('2027-02-01', peas(), did=book('2027-02-03'))[:2], ('week', 'Wed'))
        self.assertEqual(self.flag('2027-02-03', peas(), did=book('2027-02-03'))[:2], ('needs', 'Today'))
        self.assertEqual(self.flag('2027-02-04', peas(), did=book('2027-02-03'))[:2], ('needs', 'Review to send'))
        self.assertIsNone(self.flag('2026-12-26', peas()))                  # before the first cutoff: only on See all


class FakeRef:
    def __init__(self, db, path):
        self.db, self.path = db, path

    def get(self):
        return {k[len(self.path) + 1:]: v for k, v in self.db.items() if k.startswith(self.path + '/')} or None

    def set(self, v):
        self.db[self.path] = v


class Endpoints(unittest.TestCase):
    PEOPLE = [{'name': 'Tess Lane', 'role': 'director'}, {'name': 'Ada Hill', 'role': 'admin'}, {'name': 'Eli Brooks', 'role': 'lead'},
              {'name': 'Ana Cruz', 'role': 'trainer'}]

    def setUp(self):
        self.db, self.who, self.day, self.levels = {}, 'Tess Lane', '2027-01-29', []
        self.team = [{'name': 'Cole Bennett', 'ratings': peas(Host=2.6), 'certified': True, 'since': None},
                     {'name': 'Luis Ortega', 'ratings': peas(), 'certified': False, 'since': None}]
        self.store = appmod.app.extensions['certwatch_store']
        me = lambda: next((dict(p, id=T.key(p['name'])) for p in self.PEOPLE if p['name'] == self.who), None)
        for p in (mock.patch.object(self.store, 'ref', lambda path: FakeRef(self.db, path)), mock.patch.object(appmod, '_pass_me', me),
                  mock.patch.object(appmod, '_seen_me', me), mock.patch.object(appmod, '_growth_keeper', lambda p: p['role'] in ('director', 'admin', 'lead')),
                  mock.patch.object(appmod, '_growth_same', lambda a, b: T.key(a) == T.key(b)), mock.patch.object(appmod, '_certwatch_team', lambda: self.team),
                  mock.patch.object(appmod, '_cert_set_level', self.set_level),
                  mock.patch.object(appmod, '_pay_entries', lambda n: [{'cents': 1, 'effective': '2027-02-08', 'reason': 'Certification removed'}]),
                  mock.patch.object(appmod, '_badges_today', lambda: self.day)):
            p.start()
            self.addCleanup(p.stop)
        for f in (self.store.reset, self.store.forget):
            f()
            self.addCleanup(f)
        self.c = appmod.app.test_client()

    def set_level(self, name, level):
        self.levels.append((name, level))
        for p in self.team:
            if p['name'] == name:
                p.update(certified=level == 'cert_member', since=date.fromisoformat(self.day))

    def post(self, typ, cid='', **data):
        return self.c.post('/api/certwatch/events', json={'type': typ, 'cid': cid, 'data': data}).status_code

    def people(self):
        return {p['name']: p for p in self.c.get('/api/certwatch').get_json()['people']}

    def waits(self, name, role):
        return [(w['name'], w['state']) for w in self.store.waiting_on({'name': name, 'role': role})]

    def test_who_sees_it_and_who_decides(self):
        self.who = 'Ana Cruz'
        self.assertEqual(self.c.get('/api/certwatch').status_code, 403)
        self.assertEqual(self.post('talk', name='Cole Bennett', outcome='off', note='x'), 403)
        self.who = 'Eli Brooks'                                             # a Talent Leader sees it, a director decides
        self.assertEqual({n: p['state'] for n, p in self.people().items()}, {'Cole Bennett': 'talk', 'Luis Ortega': 'evaluate'})
        self.assertEqual(self.post('talk', name='Cole Bennett', outcome='off', note='x'), 403)
        self.assertEqual(self.post('book', name='Luis Ortega', date='2027-02-03'), 200)
        self.who = 'Ada Hill'
        self.assertEqual(self.post('talk', name='Cole Bennett', outcome='off', note='x'), 403)
        self.assertEqual(self.waits('Eli Brooks', 'lead'), [])
        self.assertEqual(self.waits('Tess Lane', 'director'), [('Cole Bennett', 'talk')])

    def test_the_talk_then_the_steps_then_the_level(self):
        self.assertEqual(self.post('talk', name='Cole Bennett', outcome='off', note=' '), 400)
        self.assertEqual(self.levels, [])
        self.assertEqual(self.post('talk', 'k1', name='Cole Bennett', outcome='off', note='Slows down at dinner'), 200)
        self.assertEqual(self.post('talk', 'k1', name='Cole Bennett', outcome='off', note='Slows down at dinner'), 200)     # sent twice, kept once
        self.assertEqual(sum(1 for e in self.db.values() if e['type'] == 'talk'), 1)
        self.assertEqual(self.levels, [])                                   # no level changes by itself
        off = self.people()['Cole Bennett']['off']
        self.assertEqual((off['date'], off['payOn'], off['by']), ('2027-01-29', '2027-02-08', 'Tess Lane'))
        self.who = 'Eli Brooks'
        self.assertNotIn('Cole Bennett', self.people())                     # pay and levels aren't a Talent Leader's
        self.assertEqual(self.post('step', of=off['id'], key='pay', done=True), 403)
        self.who = 'Ada Hill'
        self.assertEqual(self.waits('Ada Hill', 'admin'), [('Cole Bennett', 'off'), ('Luis Ortega', 'evaluate')])
        self.assertEqual(self.post('step', of=off['id'], key='level', done=True), 409)       # the pay first
        self.assertEqual(self.post('step', of=off['id'], key='pay', done=True), 200)
        self.assertEqual(self.post('undo', of=off['id']), 403)
        self.assertEqual(self.post('step', of=off['id'], key='level', done=True), 200)
        self.assertEqual(self.levels, [('Cole Bennett', 'member')])
        self.assertEqual(self.post('step', of=off['id'], key='tell', done=True), 200)
        self.assertNotIn('Cole Bennett', self.people())

    def test_taken_back_the_conversation_is_due_again(self):
        self.post('talk', name='Cole Bennett', outcome='off', note='x')
        self.assertEqual(self.post('undo', of=self.people()['Cole Bennett']['off']['id']), 200)
        self.assertEqual(self.people()['Cole Bennett']['state'], 'talk')

    def test_what_is_refused(self):
        self.assertEqual(self.post('told', name='Cole Bennett'), 409)
        self.assertEqual(self.post('book', name='Cole Bennett', date='2027-02-03'), 409)
        for d in ('2027-01-28', '2027-01-31', '2027-06-01', 'soon'):        # past, a Sunday, too far, not a day
            self.assertEqual(self.post('book', name='Luis Ortega', date=d), 400, d)
        self.assertEqual(self.post('talk', name='Luis Ortega', outcome='off', note='x'), 409)
        self.assertEqual(self.post('bogus'), 400)

    def test_told_leaves_the_week(self):
        self.day = '2027-01-04'
        rows = lambda: [r['name'] for r in self.store.for_talent({'role': 'director'})['week']]
        self.assertEqual(rows(), ['Cole Bennett', 'Luis Ortega'])
        self.assertEqual(self.post('told', name='Cole Bennett'), 200)
        self.assertEqual(rows(), ['Luis Ortega'])
        self.assertEqual(self.store.for_talent({'role': 'director'})['card'], {'next': '2027-01-28', 'green': 1, 'evaluate': 0, 'yellow': 1, 'talk': 0})


class ThePage(unittest.TestCase):
    def test_wired_in_and_in_the_hubs_language(self):
        page, js, css = read('cfa-buda-ops-hub-complete.html'), read('static', 'js', 'cert-watch.js'), read('static', 'css', 'cert-watch.css')
        self.assertLess(page.index('js/growth.js'), page.index('js/cert-watch.js'))
        self.assertLess(page.index('js/cert-watch.js'), page.index('js/needs-you.js'))
        self.assertIn('css/cert-watch.css', page)
        self.assertIn('cwNeedsYou()', read('static', 'js', 'needs-you.js'))
        self.assertIn('cwTalentCard(tcData.cert)', read('static', 'js', 'talent-center.js'))
        self.assertIsNone(re.search(r'[^A-Za-z]confirm\(', js))
        self.assertIsNone(re.search(r'#[0-9a-fA-F]{3,6}\b', css))
        for typ in C.EVENT_TYPES:
            self.assertIn(f"cwSave('{typ}'", js)


if __name__ == '__main__':
    unittest.main()
