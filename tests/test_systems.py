"""Systems: waste logged by its deadlines (Tim, Dec 9 2026), systems_api.py
and systems.js. Two checks a day a side (by 2:00 PM, by close: 10:30 PM,
11:30 PM Friday and Saturday), on time, late or missed from the waste log's
own times; "Nothing to log" counts; directors change the deadlines.

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef). Every name here is made up.
"""
import os
import sys
import unittest
from datetime import date, datetime, timedelta
from unittest import mock
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import systems_api as SY  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = ZoneInfo('America/Chicago')
CFG = dict(SY.DEFAULT_CONFIG)
store = {}


def ms(day, hhmm):
    h, m = map(int, hhmm.split(':'))
    return int(datetime(day.year, day.month, day.day, h, m, tzinfo=TZ).timestamp() * 1000)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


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


TUE = date(2026, 12, 8)      # a Tuesday: close 10:30 PM
FRI = date(2026, 12, 11)     # a Friday: close 11:30 PM
SUN = date(2026, 12, 13)


def entry(day, hhmm, side='foh', who='Ana Ruiz'):
    return {'ts': ms(day, hhmm), 'day': day.isoformat(), 'section': side, 'who': who, 'cost': 1.0, 'qty': 1}


def checks(entries, day, now, nones=None, cfg=CFG):
    days = SY.waste_checks(entries, nones or {}, cfg, TZ, day, day, now)
    return {(c['side'], c['window']): c for c in days[0]['checks']} if days else {}


class TheRule(unittest.TestCase):
    def test_deadlines_follow_the_night(self):
        self.assertEqual(SY.deadlines(TUE, CFG, TZ)['close'], ms(TUE, '22:30'))
        self.assertEqual(SY.deadlines(FRI, CFG, TZ)['close'], ms(FRI, '23:30'))
        self.assertEqual(SY.deadlines(FRI + timedelta(days=1), CFG, TZ)['close'], ms(FRI + timedelta(days=1), '23:30'))
        self.assertEqual(SY.deadlines(TUE, CFG, TZ)['lunch'], ms(TUE, '14:00'))
        self.assertIsNone(SY.deadlines(SUN, CFG, TZ))
        self.assertEqual(SY.waste_checks([], {}, CFG, TZ, SUN, SUN, ms(SUN, '23:59')), [])

    def test_on_time_late_and_missed(self):
        end = ms(TUE + timedelta(days=1), '12:00')
        got = checks([entry(TUE, '13:42'), entry(TUE, '22:12'), entry(TUE, '14:26', 'boh', 'Mia Sol')], TUE, end)
        self.assertEqual((got['foh', 'lunch']['status'], got['foh', 'lunch']['at']), ('ok', ms(TUE, '13:42')))
        self.assertEqual(got['foh', 'close']['status'], 'ok')
        self.assertEqual((got['boh', 'lunch']['status'], got['boh', 'lunch']['who']), ('late', 'Mia Sol'))
        # One late lunch log isn't also the close log.
        self.assertEqual(got['boh', 'close']['status'], 'miss')

    def test_more_than_two_hours_late_is_missed(self):
        got = checks([entry(TUE, '16:30', 'boh')], TUE, ms(TUE, '23:00'))
        self.assertEqual(got['boh', 'lunch']['status'], 'miss')
        self.assertEqual(got['boh', 'close']['status'], 'ok')       # it was the afternoon's

    def test_a_close_log_after_midnight_is_late_for_the_night_before(self):
        got = checks([entry(FRI, '13:00'), {'ts': ms(FRI + timedelta(days=1), '00:20'), 'section': 'foh', 'who': 'Bo'}], FRI,
                     ms(FRI + timedelta(days=1), '09:00'))
        self.assertEqual(got['foh', 'close']['status'], 'late')

    def test_still_to_come_is_due_then_overdue(self):
        self.assertEqual(checks([], TUE, ms(TUE, '13:00'))['foh', 'lunch']['status'], 'due')
        self.assertEqual(checks([], TUE, ms(TUE, '13:00'))['foh', 'close']['status'], 'later')
        self.assertEqual(checks([], TUE, ms(TUE, '14:30'))['foh', 'lunch']['status'], 'overdue')
        self.assertEqual(checks([], TUE, ms(TUE, '14:30'))['foh', 'close']['status'], 'due')

    def test_nothing_to_log_counts_as_logged(self):
        nones = {(TUE.isoformat(), 'boh', 'lunch'): {'at': ms(TUE, '13:50'), 'who': 'Leo Park'}}
        got = checks([], TUE, ms(TUE, '15:00'), nones)
        self.assertEqual((got['boh', 'lunch']['status'], got['boh', 'lunch']['nothing'], got['boh', 'lunch']['who']), ('ok', True, 'Leo Park'))
        self.assertEqual(got['foh', 'lunch']['status'], 'overdue')

    def test_summary_counts_only_what_has_passed(self):
        days = SY.waste_checks([entry(TUE, '13:00')], {}, CFG, TZ, TUE, TUE, ms(TUE, '15:00'))
        s = SY.summary(days)
        self.assertEqual((s['all']['ok'], s['all']['miss'], s['all']['checks']), (1, 0, 1))
        self.assertEqual(s['lunch']['rate'], 1.0)
        self.assertIsNone(s['close']['rate'])

    def test_config_is_checked(self):
        self.assertEqual(SY.clean_config({'lunch': '13:30', 'close': '22:00', 'closeLate': '23:00', 'lateDays': [5], 'closedDays': [6]}),
                         {'lunch': '13:30', 'close': '22:00', 'closeLate': '23:00', 'lateDays': [5], 'closedDays': [6]})
        with self.assertRaises(SY.Refused):
            SY.clean_config({'lunch': '23:00', 'close': '22:00'})
        self.assertEqual(SY.clean_config({'lunch': 'soon', 'lateDays': [9, 'x', 4]})['lateDays'], [4])

    def test_the_starting_deadlines_are_tims(self):
        self.assertEqual((CFG['lunch'], CFG['close'], CFG['closeLate'], CFG['lateDays'], CFG['closedDays']),
                         ('14:00', '22:30', '23:30', [4, 5], [6]))


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        self.sections = mock.patch.object(appmod, '_read_sections', lambda *a, **k: {'waste': {'entries': [entry(TUE, '13:42')]}})
        self.sections.start()
        appmod.app.extensions['systems_store'].reset()
        self.c = appmod.app.test_client()

    def tearDown(self):
        self.sections.stop()
        appmod.db.reference = self.was
        appmod.app.extensions['systems_store'].reset()

    def as_(self, name=None, role=None, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def at(self, when):
        return mock.patch.object(SY, '_now_ms', lambda: when)

    def test_the_board_is_for_team_leads_and_up(self):
        q = f'/api/systems?from={TUE.isoformat()}&to={TUE.isoformat()}'
        self.as_()
        self.assertEqual(self.c.get(q).status_code, 401)
        self.as_('Ana Ruiz', 'member')
        self.assertEqual(self.c.get(q).status_code, 403)
        self.as_('Ana Ruiz', 'trainer')
        self.assertEqual(self.c.get(q).status_code, 403)
        self.as_('Maya Torres', 'lead')
        with self.at(ms(TUE, '15:00')):
            r = self.c.get(q)
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        w = body['systems']['waste']
        self.assertEqual(w['summary']['lunch']['ok'], 1)
        self.assertEqual({c['who'] for c in w['days'][0]['checks'] if c['status'] == 'ok'}, {'Ana Ruiz'})
        self.assertFalse(body['canSet'])
        self.assertEqual(r.headers['Cache-Control'], 'no-store')

    def test_today_has_no_names(self):
        with self.at(ms(TUE, '15:00')):
            body = self.c.get('/api/systems/today').get_json()
        self.assertTrue(body['open'])
        self.assertTrue(all('who' not in c for c in body['checks']))

    def test_directors_set_the_deadlines(self):
        cfg = {'lunch': '13:30', 'close': '22:00', 'closeLate': '23:00', 'lateDays': [5], 'closedDays': [6]}
        self.as_('Maya Torres', 'lead')
        self.assertEqual(self.c.post('/api/systems/events', json={'type': 'config', 'data': cfg}).status_code, 403)
        self.as_('Dana Reyes', 'director')
        self.assertEqual(self.c.post('/api/systems/events', json={'type': 'config', 'data': cfg}).status_code, 200)
        with self.at(ms(TUE, '15:00')):
            body = self.c.get(f'/api/systems?from={TUE.isoformat()}&to={TUE.isoformat()}').get_json()
        self.assertEqual(body['config']['lunch'], '13:30')
        self.assertTrue(body['canSet'])
        self.assertTrue(any(p.startswith('systems/events/') for p in store))

    def test_nothing_to_log_only_near_its_deadline(self):
        self.as_()
        data = {'side': 'boh', 'window': 'close', 'who': 'LP'}
        with self.at(ms(TUE, '15:00')):
            self.assertEqual(self.c.post('/api/systems/events', json={'type': 'none', 'data': data}).status_code, 400)
        with self.at(ms(TUE, '21:30')):
            self.assertEqual(self.c.post('/api/systems/events', json={'type': 'none', 'data': data}).status_code, 200)
            self.assertEqual(self.c.post('/api/systems/events', json={'type': 'none', 'data': data}).get_json().get('again'), True)
            today = self.c.get('/api/systems/today').get_json()
        close = next(c for c in today['checks'] if c['side'] == 'boh' and c['window'] == 'close')
        self.assertEqual((close['status'], close['nothing']), ('ok', True))
        with self.at(ms(TUE, '21:30')):
            self.assertEqual(self.c.post('/api/systems/events', json={'type': 'none', 'data': {'side': 'boh', 'window': 'close'}}).status_code, 400)
        with self.at(ms(SUN, '13:30')):
            self.assertEqual(self.c.post('/api/systems/events', json={'type': 'none', 'data': data}).status_code, 400)


class Wiring(unittest.TestCase):
    def test_a_board_on_scoreboards_for_leads(self):
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("{key: 'systems', label: 'Systems'", nav)
        self.assertIn("(!b.lead || (typeof siLeadOrUp === 'function' && siLeadOrUp()))", nav)
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('data-sb-subtab="systems" hidden', page)
        self.assertIn('id="sbPanelSystems"', page)
        self.assertIn('id="wasteDueLine"', page)
        self.assertIn('/static/js/systems.js', page)
        self.assertIn('/static/css/systems.css', page)
        js = read('static', 'js', 'systems.js')
        self.assertIn("function syShown(){ return typeof siLeadOrUp === 'function' && siLeadOrUp(); }", js)

    def test_colours_are_tokens(self):
        css = read('static', 'css', 'systems.css')
        import re
        self.assertEqual(re.findall(r'#(?!fff\b)[0-9A-Fa-f]{3,6}\b', css), [])


if __name__ == '__main__':
    unittest.main()
