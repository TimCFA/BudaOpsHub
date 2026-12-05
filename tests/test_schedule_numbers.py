"""The numbers a week is built from (Tim, Dec 4 2026: "Build the numbers
first"): schedule_numbers.py and schedule-numbers.js, phase 3 of the
scheduler, part 1: each day's sales forecast, how the sales fall through the
day, the people that calls for and the productivity the schedule comes to.

Run: python3 -m unittest discover tests
Firebase is a tree in memory (FakeRef). Every name and every dollar here is
made up.
"""
import json
import os
import re
import subprocess
import sys
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import huddle_api as HA  # noqa: E402
import schedule_api as SB  # noqa: E402
import schedule_numbers as SN  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tree = {}
reads = []


class FakeRef:
    """Firebase's get / set / update on a nested dict; every read is noted by its path."""

    def __init__(self, path):
        self.path = path.strip('/')
        self.parts = [p for p in self.path.split('/') if p]

    def _node(self, parts, make=False):
        node = tree
        for p in parts:
            if not isinstance(node.get(p), dict):
                if not make:
                    return None
                node[p] = {}
            node = node[p]
        return node

    def get(self):
        reads.append(self.path)
        if not self.parts:
            return tree or None
        parent = self._node(self.parts[:-1])
        got = parent.get(self.parts[-1]) if parent is not None else None
        return json.loads(json.dumps(got)) if got not in (None, {}) else None

    def set(self, value):
        parent = self._node(self.parts[:-1], make=True)
        if value is None:
            parent.pop(self.parts[-1], None)
        else:
            parent[self.parts[-1]] = json.loads(json.dumps(value))

    def update(self, values):
        assert values and isinstance(values, dict)
        for path, value in values.items():
            FakeRef('/'.join(self.parts + [path])).set(value)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


MON = '2026-12-07'
DAYS = SB.week_days(MON)


def h(n):
    return int(n * 60)


def sh(sid, name, day, start, end, side='foh', **more):
    return dict({'id': sid, 'name': name, 'date': DAYS[day], 'side': side, 'start': h(start), 'end': h(end)}, **more)


def rules(**stored):
    return SB.rules_now(stored)


# Floors of one, so a handful of made-up shifts stand on a floor that is met.
ONE = {f'floor_{side}': {'vals': {v['k']: 1 for v in SB.RULE_OF[f'floor_{side}']['vals'] if v['k'] not in ('trainees', 'most')}} for side in SB.FLOOR}


def day15(first, slots):
    return {'first': h(first), 'slots': slots, 'total': sum(slots), 'catering': 0}


def numbers(shifts, saved=None, days15=None, **stored):
    return SN.work(shifts, MON, rules(**stored), {'days': saved or {}}, days15 or {})


class Productivity(unittest.TestCase):
    def test_a_day_is_its_sales_over_paid_hours_and_a_sixth_of_the_senior_hours(self):
        # 8 h on the clock is 7.5 paid (the Break rule); 160 senior hours a week are 26.67 a day.
        shifts = [sh(f's{i}', f'Person {i}', 0, 6, 14) for i in range(20)]
        got = numbers(shifts, {DAYS[0]: {'forecast': 17000, 'lastYear': 17500}})
        day = got['view']['days'][DAYS[0]]
        self.assertEqual(day['paid'], 20 * 450)
        self.assertEqual(day['posted'], round(17000 / 150, 2))
        self.assertEqual(day['prod'], round(17000 / (150 + 160 / 6), 2))            # 96.23: over the floor, under the goal
        self.assertEqual(day['tone'], 'warn')
        self.assertEqual(day['lastYear'], 17500)
        self.assertEqual([f for f in got['flags'] if f['rule'] == 'prod'], [])
        week = got['view']['week']
        self.assertEqual((week['sales'], week['days'], week['built'], week['prod']), (17000, 1, 1, day['prod']))
        self.assertEqual(week['lastYear'], 17500)
        self.assertEqual(got['view']['goal'], 98)
        self.assertEqual(got['view']['floor'], 92)

    def test_a_day_under_the_floor_is_flagged_and_says_by_how_much(self):
        shifts = [sh(f's{i}', f'Person {i}', 0, 6, 14) for i in range(20)]
        got = numbers(shifts, {DAYS[0]: {'forecast': 16000}})
        day = got['view']['days'][DAYS[0]]
        self.assertEqual(day['tone'], 'bad')
        self.assertEqual(day['prod'], 90.57)
        flag, = [f for f in got['flags'] if f['rule'] == 'prod']
        self.assertEqual((flag['date'], flag['side'], flag['title'], flag['tag']), (DAYS[0], '', 'Mon · the day', 'Under $92'))
        self.assertIn('$90.57 a labour hour', flag['text'])
        self.assertIn('2.8 h more than the $92 floor allows', flag['text'])       # 176.67 h against 173.91
        self.assertEqual(day['room'], round(16000 / 92 * 60 - 9000 - 1600))        # minutes, under zero when over

    def test_the_goal_the_floor_and_the_senior_hours_are_the_rules(self):
        shifts = [sh(f's{i}', f'Person {i}', 0, 6, 14) for i in range(20)]
        got = numbers(shifts, {DAYS[0]: {'forecast': 16000}}, prod={'vals': {'floor': 85, 'goal': 90, 'senior': 0}})
        day = got['view']['days'][DAYS[0]]
        self.assertEqual((day['prod'], day['tone']), (round(16000 / 150, 2), 'good'))
        self.assertEqual(got['flags'], [])
        self.assertEqual(got['view']['week']['hoursFloor'], round(16000 / 85, 1))

    def test_the_break_rule_decides_what_is_paid(self):
        shifts = [sh('a', 'Ana Ruiz', 0, 6, 12), sh('b', 'Leo Park', 0, 6, 11.5)]
        self.assertEqual(numbers(shifts)['view']['days'][DAYS[0]]['paid'], 330 + 330)       # 6 h has its break off, 5.5 h has none
        off = numbers(shifts, **{'break': {'on': False}})
        self.assertEqual(off['view']['days'][DAYS[0]]['paid'], 360 + 330)

    def test_a_day_with_no_forecast_has_no_figures_and_no_flags(self):
        got = numbers([sh('a', 'Ana Ruiz', 0, 6, 14)])
        day = got['view']['days'][DAYS[0]]
        self.assertEqual((day['sales'], day['prod'], day['tone'], day['parts']), (None, None, None, None))
        self.assertEqual(got['flags'], [])
        self.assertEqual((got['view']['week']['sales'], got['view']['week']['prod']), (None, None))

    def test_a_figure_typed_for_the_week_stands_over_the_forecast(self):
        got = numbers([], {DAYS[1]: {'forecast': 30000, 'hand': 33000}})
        day = got['view']['days'][DAYS[1]]
        self.assertEqual((day['sales'], day['forecast'], day['hand']), (33000, 30000, 33000))

    def test_the_week_says_the_hours_its_sales_pay_for(self):
        saved = {d: {'forecast': 30000, 'lastYear': 31000} for d in DAYS}
        week = numbers([], saved)['view']['week']
        self.assertEqual((week['sales'], week['lastYear'], week['days']), (180000, 186000, 6))
        self.assertEqual(week['hoursGoal'], round(180000 / 98 - 160, 1))
        self.assertEqual(week['hoursFloor'], round(180000 / 92 - 160, 1))


class Shape(unittest.TestCase):
    def test_a_day_is_spread_on_the_last_four_of_its_weekday(self):
        mondays = [(date(2026, 12, 7) - timedelta(days=7 * k)).isoformat() for k in range(1, 7)]
        on_file = {d: day15(6, [100, 300]) for d in mondays[:4]}
        on_file[mondays[4]] = day15(6, [900, 100])            # a fifth Monday back: not used
        on_file['2026-12-01'] = day15(6, [900, 100])          # a Tuesday
        on_file[DAYS[0]] = day15(6, [900, 100])               # the day itself is never its own shape
        shares, used = SN.shape_of(on_file, DAYS[0])
        self.assertEqual(used, sorted(mondays[:4]))
        self.assertEqual(shares, {360: 0.25, 375: 0.75})
        self.assertEqual(SN.shape_of(on_file, DAYS[2]), (None, []))            # no Wednesday on file: nothing is made up

    def test_a_day_is_split_into_know_the_numbers_dayparts(self):
        # 6:00a to 10:00p, a dollar every quarter hour, a week before: an even day
        on_file = {'2026-11-30': day15(6, [1] * 64)}
        shifts = [sh('a', 'Ana Ruiz', 0, 6, 14), sh('b', 'Leo Park', 0, 14, 22)]
        got = numbers(shifts, {DAYS[0]: {'forecast': 6400}}, on_file)
        parts = got['view']['days'][DAYS[0]]['parts']
        self.assertEqual([p['name'] for p in parts], ['Breakfast', 'Lunch', 'Afternoon', 'Dinner'])
        self.assertEqual([p['sales'] for p in parts], [1800, 1400, 1200, 2000])
        self.assertEqual(sum(p['minutes'] for p in parts), 900)                # both shifts' paid minutes, 7.5 h each
        self.assertEqual(parts[0]['minutes'], round(270 * 450 / 480))          # the break comes off every part alike
        self.assertEqual(parts[3]['prod'], round(2000 / (300 * 450 / 480 / 60), 2))
        self.assertEqual(got['view']['days'][DAYS[0]]['shape'], ['2026-11-30'])
        slots = got['view']['slots'][DAYS[0]]
        self.assertEqual(slots['from'], SB.FLOOR_FROM)
        self.assertEqual(slots['sales'][:3], [0, 0, 100])                     # 5:30a, 5:45a, then 6:00a

    def test_dayparts_are_know_the_numbers(self):
        self.assertEqual([f'{n} ' for n, _ in SN.DAYPARTS], [n.split('(')[0] for n, _ in HA.DAYPARTS])
        self.assertEqual([t for _, t in SN.DAYPARTS], [int(t.split(':')[0]) * 60 + int(t.split(':')[1]) for _, t in HA.DAYPARTS])


class PeopleForTheSales(unittest.TestCase):
    def need(self, shifts, sales, slots, **stored):
        on_file = {'2026-11-30': day15(6, slots)}
        return numbers(shifts, {DAYS[0]: {'forecast': sales}}, on_file, **dict(ONE, **stored))

    def test_one_more_person_for_each_of_the_rules_dollars_an_hour(self):
        # 11:00a to 12:00p holds all of the day's $4,000: $1,000 a quarter hour, $4,000 an hour
        shifts = [sh(f's{i}', f'Person {i}', 0, 10, 14) for i in range(8)]
        got = self.need(shifts, 4000, [0] * 20 + [1] * 4)
        front = got['view']['slots'][DAYS[0]]['foh']
        at = (h(11) - SB.FLOOR_FROM) // 15
        self.assertEqual(front['fewest'][at], 1)
        self.assertEqual(front['need'][at], 11)                                  # ceil(4000 / 375)
        self.assertEqual(front['on'][at], 8)
        self.assertEqual(front['need'][at - 1], 1)                               # no sales, so the floor's own fewest
        flag, = [f for f in got['flags'] if f['rule'] == 'sales_need']
        self.assertEqual((flag['side'], flag['title'], flag['tag']), ('foh', 'Mon · Front', '3 h under'))
        self.assertEqual(flag['text'], 'The forecast calls for 3 more person-hours than are on: 11:00a–12:00p 8 of 11.')
        self.assertEqual(flag['under'], [[h(11), h(12), 8, 11]])

    def test_the_kitchen_never_needs_more_than_it_holds(self):
        shifts = [sh(f's{i}', f'Person {i}', 0, 10, 14, side='boh') for i in range(3)]
        got = self.need(shifts, 40000, [0] * 20 + [1] * 4)
        kitchen = got['view']['slots'][DAYS[0]]['boh']
        most = next(v['v'] for v in SB.RULE_OF['floor_boh']['vals'] if v['k'] == 'most')
        self.assertEqual(max(kitchen['need']), most)

    def test_under_the_floor_is_the_floor_rules_to_flag(self):
        # nobody on at 11: under the fewest, which the floor rule flags, never this one
        got = self.need([sh('a', 'Ana Ruiz', 0, 6, 10)], 4000, [0] * 20 + [1] * 4)
        self.assertEqual([f for f in got['flags'] if f['rule'] == 'sales_need'], [])

    def test_switched_off_it_asks_for_the_fewest_and_flags_nothing(self):
        shifts = [sh(f's{i}', f'Person {i}', 0, 10, 14) for i in range(8)]
        got = self.need(shifts, 4000, [0] * 20 + [1] * 4, sales_need={'on': False})
        front = got['view']['slots'][DAYS[0]]['foh']
        self.assertEqual(front['need'], front['fewest'])
        self.assertEqual([f for f in got['flags'] if f['rule'] == 'sales_need'], [])
        self.assertIsNone(got['view']['per'])

    def test_one_person_hour_is_said_as_one(self):
        shifts = [sh(f's{i}', f'Person {i}', 0, 10, 14) for i in range(10)]
        got = self.need(shifts, 4000, [0] * 20 + [1] * 4)
        flag, = [f for f in got['flags'] if f['rule'] == 'sales_need']
        self.assertIn('1 more person-hour than is on', flag['text'])


class TheCheck(unittest.TestCase):
    def test_what_the_numbers_flag_goes_through_the_check_with_the_rules_own_level(self):
        shifts = [sh(f's{i}', f'Person {i}', 0, 6, 14) for i in range(20)]
        r = rules(**ONE)
        nums = SN.work(shifts, MON, r, {'days': {DAYS[0]: {'forecast': 16000}}}, {})
        found = SB.check(shifts, MON, r, SB.Team([], {}, {}), None, nums)
        flag, = [f for f in found if f['rule'] == 'prod']
        self.assertEqual((flag['level'], flag['label'], flag['shifts']), ('look', 'Productivity', []))
        off = rules(prod={'on': False}, **ONE)
        self.assertEqual([f for f in SB.check(shifts, MON, off, SB.Team([], {}, {}), None, nums) if f['rule'] == 'prod'], [])

    def test_a_week_with_no_sales_is_checked_as_it_always_was(self):
        shifts = [sh('a', 'Ana Ruiz', 0, 6, 14), sh('b', 'Leo Park', 1, 6, 14, leader=True)]
        r = rules()
        nums = SN.work(shifts, MON, r, None, {})
        self.assertEqual(SB.check(shifts, MON, r, SB.Team([], {}, {}), None, nums), SB.check(shifts, MON, r, SB.Team([], {}, {})))

    def test_the_two_rules_are_on_the_list_tim_can_change(self):
        now = {r['id']: r for r in SB.rules_now({})}
        prod, need = now['prod'], now['sales_need']
        self.assertEqual((prod['group'], prod['level'], prod['on']), ('The numbers', 'look', True))
        self.assertEqual({v['k']: (v['type'], v['v']) for v in prod['vals']}, {'goal': ('money', 98), 'floor': ('money', 92), 'senior': ('hours', 160)})
        self.assertEqual((need['level'], need['on']), ('note', True))
        self.assertEqual({v['k']: v['v'] for v in need['vals']}, {'foh': 375, 'boh': 700})
        senior = next(v for v in prod['vals'] if v['k'] == 'senior')
        self.assertEqual(SB.clean_val(senior, 240), 240)                         # past the 80 an hours number usually stops at
        with self.assertRaises(SB.Refused):
            SB.clean_val(senior, 401)
        goal = prod['vals'][0]
        self.assertEqual(SB.val_text(goal), '$98')
        with self.assertRaises(SB.Refused):
            SB.clean_val(goal, 2001)


class Api(unittest.TestCase):
    def setUp(self):
        tree.clear()
        del reads[:]
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        appmod.app.extensions['schedule_store'].reset()
        appmod.app.extensions['schedule_shapes'].reset()
        appmod.app.extensions['schedule_team_reset']()
        self.c = appmod.app.test_client()
        self.today = date.fromisoformat(appmod._badges_today())
        self.week = (self.today - timedelta(days=self.today.weekday()) + timedelta(days=7)).isoformat()
        self.days = SB.week_days(self.week)
        self.last = (date.fromisoformat(self.week) - timedelta(days=14)).isoformat()
        self.as_('Dana Whitfield', 'director')

    def tearDown(self):
        appmod.db.reference = self.was
        appmod.app.extensions['schedule_store'].reset()
        appmod.app.extensions['schedule_shapes'].reset()
        appmod.app.extensions['schedule_team_reset']()

    def as_(self, name=None, role=None):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}

    def view(self, week=None):
        return self.c.get(f'/api/schedule/week?week={week or self.week}').get_json()

    def a_day(self, back=1, **more):
        """A made-up day of 15-minute sales, `back` days ago (never a Sunday)."""
        d = self.today - timedelta(days=back)
        if d.weekday() == 6:
            d -= timedelta(days=1)
        return dict({'date': d.isoformat(), 'first': 360, 'slots': [10.5] * 64, 'total': 700, 'catering': 28, 'file': 'made-up.csv'}, **more)

    def test_only_those_who_build_the_schedule(self):
        for who, code in ((None, 401), (('Maya Bennett', 'member'), 403), (('Leo Park', 'lead'), 403)):
            self.as_(*(who or ()))
            self.assertEqual(self.c.get('/api/schedule/numbers').status_code, code)
            self.assertEqual(self.c.post('/api/schedule/numbers', json={'week': self.week, 'days': {}}).status_code, code)
            self.assertEqual(self.c.post('/api/schedule/sales15', json={'days': [self.a_day()]}).status_code, code)
        self.assertNotIn('sched', tree)

    def test_the_forecast_pages_figures_are_kept_with_the_week(self):
        r = self.c.post('/api/schedule/numbers', json={'week': self.week, 'days': {self.days[0]: {'forecast': 30100, 'lastYear': 30800.55},
                                                                                   self.days[5]: {'forecast': 35200}, '2020-01-01': {'forecast': 1}}})
        self.assertEqual(r.status_code, 200)
        got = r.get_json()
        self.assertTrue(got['ok'])
        self.assertEqual(got['numbers']['days'][self.days[0]]['sales'], 30100)
        self.assertEqual(got['numbers']['week']['sales'], 65300)
        kept = tree['sched']['weeks'][self.week]['numbers']
        self.assertEqual(kept['days'], {self.days[0]: {'forecast': 30100, 'lastYear': 30800.55}, self.days[5]: {'forecast': 35200}})
        self.assertEqual(kept['by'], 'Dana Whitfield')
        self.assertEqual(tree['sched']['weeks'][self.week]['meta']['numbersAt'], kept['at'])     # another server reads the week again
        self.assertEqual(self.view()['numbers']['by'], 'Dana Whitfield')
        # a figure nobody could mean is left out, never kept
        self.c.post('/api/schedule/numbers', json={'week': self.week, 'days': {self.days[1]: {'forecast': -5}, self.days[2]: {'forecast': 'lots'}}})
        self.assertEqual(set(tree['sched']['weeks'][self.week]['numbers']['days']), {self.days[0], self.days[5]})

    def test_a_day_that_has_passed_keeps_the_forecast_it_was_built_on(self):
        days = SB.week_days(self.last)
        self.c.post('/api/schedule/numbers', json={'week': self.last, 'days': {days[0]: {'forecast': 29000}}})        # none on file yet: taken
        self.c.post('/api/schedule/numbers', json={'week': self.last, 'days': {days[0]: {'forecast': 31000}}})
        self.assertEqual(tree['sched']['weeks'][self.last]['numbers']['days'][days[0]]['forecast'], 29000)
        r = self.c.post('/api/schedule/numbers', json={'week': self.last, 'hand': {days[0]: 32000}})
        self.assertEqual(r.status_code, 400)
        self.assertIn('has passed', r.get_json()['error'])

    def test_a_figure_typed_for_this_week_only(self):
        self.c.post('/api/schedule/numbers', json={'week': self.week, 'days': {self.days[4]: {'forecast': 38000}}})
        got = self.c.post('/api/schedule/numbers', json={'week': self.week, 'hand': {self.days[4]: 41250}}).get_json()
        day = got['numbers']['days'][self.days[4]]
        self.assertEqual((day['sales'], day['forecast'], day['hand']), (41250, 38000, 41250))
        self.assertEqual(tree['sched']['weeks'][self.week]['numbers']['days'][self.days[4]]['handBy'], 'Dana Whitfield')
        got = self.c.post('/api/schedule/numbers', json={'week': self.week, 'hand': {self.days[4]: None}}).get_json()
        self.assertEqual(got['numbers']['days'][self.days[4]]['sales'], 38000)
        self.assertNotIn('hand', tree['sched']['weeks'][self.week]['numbers']['days'][self.days[4]])
        for bad in ('a lot', -1, 10 ** 7):
            self.assertEqual(self.c.post('/api/schedule/numbers', json={'week': self.week, 'hand': {self.days[4]: bad}}).status_code, 400)
        self.assertEqual(self.c.post('/api/schedule/numbers', json={'week': self.week, 'hand': {'2020-01-01': 5}}).status_code, 400)

    def test_days_of_15_minute_sales_are_kept_and_shape_the_week(self):
        # the same weekday as next Monday, a week and two weeks back
        mondays = [(date.fromisoformat(self.week) - timedelta(days=7 * k)).isoformat() for k in (1, 2)]
        days = [{'date': d, 'first': 360, 'slots': [0] * 20 + [50] * 4 + [0] * 40, 'total': 240, 'catering': 40, 'file': 'made-up.csv'} for d in mondays]
        r = self.c.post('/api/schedule/sales15', json={'days': days})
        self.assertEqual(r.status_code, 200)
        self.assertEqual([f['date'] for f in r.get_json()['files']], mondays)                       # newest first
        kept = tree['sched']['sales15']['days'][mondays[0]]
        self.assertEqual((kept['first'], kept['total'], kept['catering'], kept['by'], len(kept['slots'])), (360, 240, 40, 'Dana Whitfield', 64))
        self.assertNotIn('date', kept)
        self.c.post('/api/schedule/numbers', json={'week': self.week, 'days': {self.days[0]: {'forecast': 4000}}})
        got = self.view()['numbers']
        self.assertEqual(got['days'][self.days[0]]['shape'], sorted(mondays))
        at = (h(11) - SB.FLOOR_FROM) // 15
        self.assertEqual(got['slots'][self.days[0]]['sales'][at], 1000)
        info = self.c.get(f'/api/schedule/numbers?week={self.week}').get_json()
        self.assertEqual(len(info['files']), 2)
        self.assertEqual(len(info['past']), SN.PAST_WEEKS)
        # taken off again
        r = self.c.post('/api/schedule/sales15', json={'remove': mondays[0]})
        self.assertEqual([f['date'] for f in r.get_json()['files']], [mondays[1]])
        self.assertEqual(self.c.post('/api/schedule/sales15', json={'remove': mondays[0]}).status_code, 400)

    def test_a_file_that_is_not_a_day_of_sales_keeps_nothing(self):
        tomorrow = (self.today + timedelta(days=1)).isoformat()
        sunday = (self.today - timedelta(days=(self.today.weekday() + 1) % 7 or 7)).isoformat()
        for bad in (self.a_day(date=tomorrow), self.a_day(date=sunday), self.a_day(date='soon'), self.a_day(first=365), self.a_day(slots=[1, 2]),
                    self.a_day(slots=['x'] * 20), self.a_day(slots=[0] * 20), self.a_day(slots=[-1] * 20), 'a file'):
            r = self.c.post('/api/schedule/sales15', json={'days': [self.a_day(back=2), bad]})
            self.assertEqual(r.status_code, 400, bad)
        self.assertEqual(self.c.post('/api/schedule/sales15', json={'days': []}).status_code, 400)
        self.assertEqual(self.c.post('/api/schedule/sales15', json={'days': [self.a_day()] * (SN.MAX_FILES + 1)}).status_code, 400)
        self.assertNotIn('sched', tree)

    def test_days_older_than_twelve_weeks_fall_away_as_new_ones_come_in(self):
        old = (self.today - timedelta(days=SN.KEEP_DAYS + 3)).isoformat()
        tree['sched'] = {'sales15': {'days': {old: {'first': 360, 'slots': [5] * 20, 'total': 100}}, 'at': 1}}
        self.c.post('/api/schedule/sales15', json={'days': [self.a_day()]})
        self.assertEqual(list(tree['sched']['sales15']['days']), [self.a_day()['date']])

    def test_the_days_on_file_are_read_once_then_only_their_stamp(self):
        self.c.post('/api/schedule/sales15', json={'days': [self.a_day()]})
        shapes = appmod.app.extensions['schedule_shapes']
        shapes.reset()
        del reads[:]
        self.view()
        self.assertEqual(reads.count('sched/sales15/days'), 1)
        shapes.read_at = 0                                         # a minute later
        self.view()
        self.view()
        self.assertEqual(reads.count('sched/sales15/days'), 1)     # the stamp said nothing changed
        self.assertEqual(reads.count('sched/sales15/at'), 2)
        tree['sched']['sales15']['at'] = 5                         # another server kept a file
        shapes.read_at = 0
        self.view()
        self.assertEqual(reads.count('sched/sales15/days'), 2)

    def test_publishing_checks_against_the_numbers_too(self):
        shifts = [{'op': 'set', 'shift': {'name': f'Person {i}', 'date': self.days[0], 'side': 'foh', 'start': h(6), 'end': h(14)}} for i in range(20)]
        self.c.post('/api/schedule/shifts', json={'week': self.week, 'ops': shifts})
        self.c.post('/api/schedule/numbers', json={'week': self.week, 'days': {self.days[0]: {'forecast': 16000}}})
        flags = [f for f in self.view()['flags'] if f['rule'] == 'prod']
        self.assertEqual([(f['level'], f['date']) for f in flags], [('look', self.days[0])])

    def test_nothing_here_is_a_saved_state_section(self):
        for keys in appmod.STATE_SECTIONS.values():
            self.assertFalse({'sales15', 'numbers', 'sched'} & set(keys))
        src = read('schedule_numbers.py')
        self.assertNotIn('/api/state', src.split('"""', 2)[2])


class Reader(unittest.TestCase):
    """The 15-minute sales export and what a builder's page sends, run in node."""

    HEAD = '\t\tTotal\tTotal\tDine In\tDine In\tDrive Thru\tDrive Thru\tCatering\tCatering\r\n' \
           '\t\tSales Metric (Export)\tSecondary Metric\tSales Metric (Export)\tSecondary Metric\tSales Metric (Export)\tSecondary Metric\tSales Metric (Export)\tSecondary Metric\r\n'

    def run_js(self, payload):
        out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'schedule_numbers_runner.js')], input=json.dumps(payload),
                             capture_output=True, text=True, timeout=60)
        self.assertEqual(out.returncode, 0, out.stderr)
        return json.loads(out.stdout)

    def test_the_export_reads_as_quarter_hours_with_catering_left_out(self):
        text = self.HEAD + 'Total\tTotal\t1,450.50\t-0.02\t100.00\t0.1\t950.50\t0.1\t400.00\t7.4\r\n' \
            '600\t6:00 AM\t100.25\t0.01\t10.00\t0\t90.25\t0\t0.00\t0\r\n' \
            '615\t6:15 AM\t150.00\t0.01\t10.00\t0\t140.00\t0\t0.00\t0\r\n' \
            '645\t6:45 AM\t700.25\t0.01\t40.00\t0\t260.25\t0\t400.00\t0\r\n' \
            '1200\t12:00 PM\t500.00\t0.01\t40.00\t0\t460.00\t0\t0.00\t0\r\n'
        got, = self.run_js({'files': [text]})['files']
        self.assertEqual(got['first'], 360)
        self.assertEqual(got['slots'][:4], [100.25, 150, 0, 300.25])           # 6:30 has no row: nothing sold; the $400 order is out
        self.assertEqual(len(got['slots']), 25)                                # through 12:00p
        self.assertEqual(got['slots'][24], 500)
        self.assertEqual((got['total'], got['catering']), (1450.5, 400))

    def test_a_file_with_no_catering_column_or_no_rows(self):
        text = '\t\tTotal\tTotal\r\n\t\tSales Metric (Export)\tSecondary Metric\r\n' + ''.join(f'{600 + 15 * i if i < 4 else 700}\t{6 + i // 4}:{i % 4 * 15:02d} AM\t20.00\t0\r\n' for i in range(5))
        got, bad = self.run_js({'files': [text, 'Name\tPIN\r\nLeo Park\t1234\r\n']})['files']
        self.assertEqual((got['first'], got['slots'], got['catering'], got['total']), (360, [20] * 5, 0, 100))
        self.assertIn('No 15-minute rows', bad['error'])

    def test_only_the_days_still_to_come_and_only_a_figure_that_changed(self):
        days = SB.week_days(MON)
        data = {'week': MON, 'today': days[1], 'days': [{'iso': d} for d in days],
                'numbers': {'days': {days[0]: {}, days[1]: {'forecast': 30000, 'lastYear': 31000}, days[2]: {'forecast': 30000}, days[3]: {}, days[4]: {}, days[5]: {}}}}
        plan = [{'date': days[0], 'sales': 29000}, {'date': days[1], 'sales': 30000.4}, {'date': days[2], 'sales': 31250.6}, {'date': days[3], 'sales': 33000}]
        last = {'2025-12-09': 31000.2, '2025-12-11': 33500.126}          # 364 days before the Tuesday and the Thursday
        got = self.run_js({'send': {'data': data, 'plan': plan, 'lastYear': last, 'history': {'2026-12-01': {'sales': 1}}, 'today': days[1]}})
        self.assertEqual(got['send'], {days[2]: {'forecast': 31251}, days[3]: {'forecast': 33000, 'lastYear': 33500.13}})
        self.assertIsNone(got['sendWithoutSales'])                         # a device that holds no sales sends nothing


class Wiring(unittest.TestCase):
    def test_the_shell_loads_it_after_the_builder_and_from_the_root(self):
        shell = read('cfa-buda-ops-hub-complete.html')
        self.assertRegex(shell, r'<script src="/static/js/schedule-numbers\.js[^"]*" defer></script>')
        self.assertLess(shell.index('/static/js/schedule-builder.js'), shell.index('/static/js/schedule-numbers.js'))
        self.assertNotIn('schedule-numbers', read('static', 'js', 'right-now.js'))     # nothing of it in Home's first seconds

    def test_the_builder_hands_its_week_its_day_and_its_sheets_to_the_numbers(self):
        page = read('static', 'js', 'schedule-builder.js')
        for hook in ("typeof snTilesHtml === 'function' ? snTilesHtml() : ''", "typeof snGridHead === 'function' ? snGridHead(day.iso) : ''",
                     "typeof snDayTop === 'function' ? snDayTop(day.iso, hours) : ''", "sdScreen === 'numbers' && typeof snScreen === 'function' ? snScreen()",
                     "h === 'numbers' && typeof snScreen === 'function' ? 'numbers'", "if(sdData && typeof snAfterLoad === 'function') snAfterLoad();",
                     "if(String(s.type).startsWith('sn')) return typeof snSheetHtml === 'function' ? snSheetHtml() : '';", 'data-sn-open'):
            self.assertIn(hook, page)
        self.assertIn("if(v.type === 'money') return `$${sdNum(x)}`;", page)
        self.assertIn('const top = v.top ||', page)                                 # a number's own most, as the server keeps it
        js = read('static', 'js', 'schedule-numbers.js')
        for fn in ('function snTilesHtml()', 'function snGridHead(iso)', 'function snDayTop(iso, hours)', 'function snScreen()', 'function snAfterLoad()',
                   'function snSheetHtml()', 'function snSheetInput()', 'async function snLoadInfo()'):
            self.assertIn(fn, js)

    def test_the_forecast_is_the_forecast_pages_own(self):
        js = read('static', 'js', 'schedule-numbers.js')
        self.assertIn('fcNumbersPlan(days)', js)
        self.assertIn("sdData.days.map(d => d.iso).filter(iso => iso >= sdToday())", js)       # a day that has passed is left alone
        self.assertIn('function fcNumbersPlan(dates)', read('static', 'js', 'forecast.js'))
        self.assertIn('function fcLastYearMap(', read('static', 'js', 'forecast.js'))

    def test_uploads_15_minute_files_feed_the_schedule_too(self):
        an = read('static', 'js', 'analytics-reports.js')
        file_quarter = an[an.index('async function anFileQuarter('):an.index('// ----- Productivity, Labor Cost and Sales Curve')]
        self.assertLess(file_quarter.index('await saveState();'), file_quarter.index('snKeepQuarter(iso, text, file.name)'))    # Know the Numbers is saved first
        self.assertIn("typeof snKeepQuarter === 'function'", file_quarter)
        js = read('static', 'js', 'schedule-numbers.js')
        keep = js[js.index('async function snKeepQuarter('):js.index('async function snKeepDays(')]
        self.assertIn('if(!sdShown()) return false;', keep)                           # only for those who build the schedule
        self.assertIn('catch(e){ return false; }', keep)                              # an upload never fails on it

    def test_the_pages_limits_are_the_servers(self):
        js = read('static', 'js', 'schedule-numbers.js')
        self.assertIn(f'const SN_FILES_AT_ONCE = {SN.MAX_FILES};', js)
        self.assertIn(f'const SN_DAY_MOST = {SN.MAX_SALES};', js)

    def test_the_look_is_the_themes_and_english_only(self):
        js = read('static', 'js', 'schedule-numbers.js')
        self.assertNotRegex(js, r'[\U0001F300-\U0001FAFF☀-➿]')            # line icons, never emoji
        self.assertNotRegex(js, r'#[0-9a-fA-F]{6}\b')
        self.assertNotRegex(js, r'\bes(Html|Line)\(')                             # the builder is the leadership team's
        css = read('static', 'css', 'schedule-builder.css')
        block = css[css.index('The numbers (schedule-numbers.js'):]
        self.assertEqual(re.findall(r'#[0-9a-fA-F]{3,8}\b', block), [])            # tokens only, so dark follows
        for token in ('--bad', '--warn', '--good-fill', '--inset-track', '--cfa-navy'):
            self.assertIn(token, block)


if __name__ == '__main__':
    unittest.main()
