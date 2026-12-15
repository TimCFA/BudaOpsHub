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


class Completion(unittest.TestCase):
    """Systems completion (Tim, Dec 14 2026): waste, timers and zone resets,
    each on time over what came due, the number their plain average."""
    TODAY = date(2026, 12, 14)

    def zone(self, day, at, n):
        return {f'item {i}': {'initials': 'AR', 'ts': ms(day, at)} for i in range(n)}

    def test_handoff_ends_follow_the_zone_page(self):
        import re
        import huddle_api
        js = read('static', 'js', 'zone-reset.js')
        js = js[js.index('const zoneResetDayparts = ['):]
        js = js[:js.index('];')]
        self.assertEqual([h for h, _ in huddle_api.HANDOFFS], list(SY.HANDOFF_ENDS))
        found = re.findall(r"\{name: '([^']+)', time: '(\d\d:\d\d)'", js)
        self.assertEqual(len(found), 5)
        for name, at in found:
            end = SY.HANDOFF_ENDS[name]
            if end is None:
                self.assertEqual(name, 'Close')
                continue
            h, m = map(int, at.split(':'))
            self.assertEqual(end, f'{h + 1:02d}:{m:02d}', name)

    def test_late_is_not_done(self):
        days = SY.waste_checks([entry(TUE, '13:00'), entry(TUE, '23:00'), entry(TUE, '15:00', 'boh'), entry(TUE, '21:00', 'boh')],
                               {}, CFG, TZ, TUE, TUE, ms(TUE + timedelta(days=1), '04:00'))
        self.assertEqual(SY.waste_day(days[0]['checks']), {'n': 2, 'd': 4})

    def test_timers_by_the_day_they_came_due(self):
        ev = [{'type': 'reset', 'data': {'timerId': 'a', 'due': ms(TUE, '10:00'), 'status': 'ontime'}},
              {'type': 'reset', 'data': {'timerId': 'a', 'due': ms(TUE, '11:00'), 'status': 'late'}},
              {'type': 'miss', 'data': {'timerId': 'b', 'due': ms(TUE, '12:00')}},
              {'type': 'reset', 'data': {'timerId': 'b', 'due': ms(TUE, '12:00'), 'status': 'missed'}},
              {'type': 'reset', 'data': {'timerId': 'c', 'due': ms(TUE + timedelta(days=1), '01:00'), 'status': 'ontime'}}]
        self.assertEqual(SY.timers_by_day(ev, TZ), {TUE.isoformat(): {'n': 2, 'd': 4}})

    def test_a_zone_counts_when_every_item_is_ticked_by_its_handoff(self):
        ticks = {'Lunch to Mid (1:00pm - 2:00pm)': {'Outside': self.zone(TUE, '13:50', 8), 'The Spot': self.zone(TUE, '14:10', 3),
                                                    'Restrooms': self.zone(TUE, '13:30', 7)},
                 'Close': {'Final Check': self.zone(TUE, '22:20', 5), 'Outside': self.zone(TUE, '22:40', 8)}}
        self.assertEqual(SY.zones_day(TUE, ticks, CFG, TZ), {'n': 2, 'd': 45})
        fri = {'Close': {'Outside': self.zone(FRI, '23:20', 8)}}
        self.assertEqual(SY.zones_day(FRI, fri, CFG, TZ)['n'], 1)          # 11:30 PM on a Friday
        self.assertIsNone(SY.zones_day(SUN, {}, CFG, TZ))

    def test_each_night_reworks_what_is_held_and_keeps_the_rest(self):
        kept = {'2026-09-01': {'waste': {'n': 4, 'd': 4}, 'zones': {'n': 9, 'd': 45}},
                '2026-12-01': {'waste': {'n': 1, 'd': 4}, 'zones': {'n': 3, 'd': 45}}}
        ticks = {TUE.isoformat(): {'Close': {'Outside': self.zone(TUE, '22:00', 8)}}}
        plan = SY.daily_plan(self.TODAY, kept, [entry(TUE, '13:00')], {}, CFG, TZ, [], ticks)
        self.assertNotIn('2026-09-01', plan)                     # past what the hub holds: as it was
        self.assertEqual(plan['2026-12-01']['zones'], {'n': 3, 'd': 45})   # ticks gone: zones kept
        self.assertEqual(plan['2026-12-01']['waste'], {'n': 0, 'd': 4})    # the log still holds it
        self.assertEqual(plan[TUE.isoformat()], {'waste': {'n': 1, 'd': 4}, 'zones': {'n': 1, 'd': 45}})
        self.assertEqual(plan['2026-12-12']['zones'], {'n': 0, 'd': 45})   # open, nothing ticked
        self.assertNotIn(SUN.isoformat(), plan)                            # closed
        self.assertNotIn(self.TODAY.isoformat(), plan)                     # not finished
        self.assertNotIn('2026-12-01', SY.daily_plan(self.TODAY, dict(kept, **plan), [entry(TUE, '13:00')], {}, CFG, TZ, [], ticks))

    def test_the_number_is_the_average_of_the_three(self):
        daily = {'2026-12-01': {'waste': {'n': 4, 'd': 4}, 'timers': {'n': 40, 'd': 50}, 'zones': {'n': 27, 'd': 45}},
                 '2026-12-02': {'waste': {'n': 2, 'd': 4}},
                 '2026-11-30': {'waste': {'n': 3, 'd': 4}},
                 '2026-12-14': {'waste': {'n': 0, 'd': 4}}}
        c = SY.completion(daily, self.TODAY)
        m = c['month']
        self.assertEqual((m['waste']['rate'], m['timers']['rate'], m['zones']['rate']), (0.75, 0.8, 0.6))
        self.assertEqual(m['rate'], round((0.75 + 0.8 + 0.6) / 3, 4))
        self.assertEqual(m['days'], 2)                                     # today isn't finished
        self.assertEqual([x['month'] for x in c['months']], ['2026-11', '2026-12'])
        self.assertEqual(c['months'][0]['rate'], 0.75)                     # only waste came due
        self.assertEqual(c['year']['waste'], {'n': 9, 'd': 12, 'rate': 0.75})
        self.assertEqual((c['goal'], c['store'], c['since']), (0.9, 'buda', '2026-11-30'))
        self.assertIsNone(SY.completion({}, self.TODAY)['month']['rate'])


class CompletionApi(Api):
    def test_the_nightly_run_keeps_a_day_per_store_and_the_board_reads_it(self):
        appmod.app.extensions['systems_daily'].reset()
        with self.at(ms(date(2026, 12, 9), '09:00')):
            done = appmod.app.extensions['systems_upkeep']({'waste': {'entries': [entry(TUE, '13:00')]}, 'ops': {}}, [])
            self.assertIn(TUE.isoformat(), done)
            self.assertEqual(store[f'systems/daily/buda/{TUE.isoformat()}'], {'waste': {'n': 1, 'd': 4}})
            self.assertEqual(appmod.app.extensions['systems_upkeep']({'waste': {'entries': [entry(TUE, '13:00')]}, 'ops': {}}, []), [])
            self.as_('Lee Park', 'lead')
            body = self.c.get('/api/systems?from=2026-12-07&to=2026-12-09').get_json()
        self.assertEqual(body['completion']['month']['waste']['n'], 1)
        self.assertEqual(body['completion']['goal'], 0.9)
        appmod.app.extensions['systems_daily'].reset()

    def test_directors_change_the_goal(self):
        self.as_('Maya Torres', 'lead')
        self.assertEqual(self.c.post('/api/systems/events', json={'type': 'goal', 'data': {'pct': 30}}).status_code, 403)
        self.as_('Dana Reyes', 'director')
        for bad in (0, 101, 'lots', True, 85.5):
            self.assertEqual(self.c.post('/api/systems/events', json={'type': 'goal', 'data': {'pct': bad}}).status_code, 400, bad)
        with self.at(ms(TUE, '15:00')):
            before = self.c.get(f'/api/systems?from={TUE.isoformat()}&to={TUE.isoformat()}').get_json()['completion']
            self.assertEqual((before['goal'], before['goalSet']), (0.9, None))
            self.assertEqual(self.c.post('/api/systems/events', json={'type': 'goal', 'data': {'pct': 30}}).status_code, 200)
            after = self.c.get(f'/api/systems?from={TUE.isoformat()}&to={TUE.isoformat()}').get_json()
        self.assertEqual(after['completion']['goal'], 0.3)
        self.assertEqual(after['completion']['goalSet']['who'], 'Dana Reyes')
        self.assertEqual(after['config']['lunch'], '14:00')      # the deadlines are untouched
        self.as_(manager=True)
        self.assertEqual(self.c.post('/api/systems/events', json={'type': 'goal', 'data': {'pct': '95'}}).status_code, 200)
        self.assertEqual(SY.goal_of(appmod.app.extensions['systems_store'].events.values())[0], 0.95)

    def test_the_goal_link_is_on_the_board(self):
        js = read('static', 'js', 'systems.js')
        for s in ('data-sy-goal-edit', "type: 'goal'", 'Change the goal', 'syToneTo(m.rate, goal)'):
            self.assertIn(s, js)

    def test_the_board_draws_the_number_on_top(self):
        js = read('static', 'js', 'systems.js')
        self.assertIn('root.innerHTML = syCompletionHtml(syData.completion)', js)
        self.assertIn('Systems completion · ', js)
        self.assertIn('data-sy-month', js)
        app_src = read('app.py')
        self.assertIn('_systems_daily_upkeep()', app_src)


if __name__ == '__main__':
    unittest.main()
