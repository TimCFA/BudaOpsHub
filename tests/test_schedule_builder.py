"""Schedule Builder (Tim, Dec 3 2026): schedule_api.py and
schedule-builder.js, the week's schedule built, checked against the rules and
published in the hub in place of HotSchedules.

Run: python3 -m unittest discover tests
Firebase is a tree in memory (FakeRef). Every name here is made up.
"""
import json
import re
import os
import subprocess
import sys
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import schedule_api as SB  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tree = {}


class FakeRef:
    """Firebase's get / set / update on a nested dict: update takes paths as
    keys ("draft/abc") and None deletes, as the real one does."""

    def __init__(self, path):
        self.parts = [p for p in path.strip('/').split('/') if p]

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


MON = '2026-12-07'                 # a school week
DAYS = SB.week_days(MON)
SUMMER = '2026-07-06'              # school out, and the summer's later evening


def h(n):
    return int(n * 60)


def sh(sid, name, day, start, end, side='foh', monday=MON, **more):
    return dict({'id': sid, 'name': name, 'date': SB.week_days(monday)[day], 'side': side, 'start': h(start), 'end': h(end)}, **more)


def team(birthdays=None, permits=None, left=None, people=None):
    people = people if people is not None else [{'name': n, 'role': 'member'} for n in ('Maya Bennett', 'Leo Park', 'Jonah Reyes', 'Sofia Marin', 'Ana Ruiz')]
    profiles = {}
    for name, b in (birthdays or {}).items():
        profiles.setdefault(SB.key(name), {'name': name})['birthday'] = b
    for name, p in (permits or {}).items():
        profiles.setdefault(SB.key(name), {'name': name})['permitExpires'] = p
    departed = {SB.key(n): {'name': n, 'lastDay': d} for n, d in (left or {}).items()}
    return SB.Team(people, profiles, departed)


def flags(shifts, monday=MON, stored=None, **who):
    return SB.check(shifts, monday, SB.rules_now(stored or {}), team(**who))


def of(found, rule):
    return [f for f in found if f['rule'] == rule]


class Rules(unittest.TestCase):
    def test_the_list_has_a_switch_a_level_and_numbers_that_can_change(self):
        ids = [r['id'] for r in SB.RULES]
        self.assertEqual(len(ids), len(set(ids)))
        for r in SB.RULES:
            self.assertIn(r['level'], SB.LEVELS)
            self.assertTrue(r['label'] and r['group'])
        now = {r['id']: r for r in SB.rules_now({'overtime': {'vals': {'over': 44}}, 'truck': {'on': False}, 'rest': {'vals': {'hours': 'soon'}}})}
        self.assertEqual(now['overtime']['vals'][0]['v'], 44)
        self.assertEqual(now['overtime']['vals'][0]['default'], 45)
        self.assertFalse(now['truck']['on'])
        self.assertEqual(now['rest']['vals'][0]['v'], 9)               # a number that can't be read falls back
        self.assertFalse(now['minor16']['on'])                         # no legal limit at 16 and 17: off until Tim sets one

    def test_times_are_written_the_schedules_way(self):
        self.assertEqual([SB.clock(m) for m in (330, 720, 13 * 60, 1440, 1470)], ['5:30a', '12:00p', '1:00p', '12:00a', '12:30a'])
        self.assertEqual(SB.hours_text(450), '7.5 h')

    def test_double_booked_is_a_must_fix(self):
        found = of(flags([sh('aaaaaa', 'Jonah Reyes', 4, 10, 16), sh('bbbbbb', 'Jonah Reyes', 4, 14, 22)]), 'double')
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]['level'], 'fix')
        self.assertEqual(found[0]['shifts'], ['aaaaaa', 'bbbbbb'])
        self.assertIn('10:00a–4:00p and 2:00p–10:00p', found[0]['text'])
        # back to back is a split shift, not a clash
        self.assertEqual(of(flags([sh('aaaaaa', 'Jonah Reyes', 4, 6, 10), sh('bbbbbb', 'Jonah Reyes', 4, 10, 14)]), 'double'), [])

    def test_hours_in_the_week_are_paid_hours_and_the_heads_up_before_the_limit(self):
        long_week = [sh(f'aaaaa{i}', 'Leo Park', i, 6, 15.5) for i in range(5)] + [sh('aaaaa9', 'Leo Park', 5, 6, 9)]   # 50.5 h on the schedule, 48 paid
        over = of(flags(long_week), 'overtime')[0]
        self.assertEqual((over['level'], over['tag']), ('look', 'Over 45 h'))
        self.assertIn('48 h after breaks, 3 h over 45', over['text'])
        # with the Break rule off there is no break to take away
        self.assertIn('50.5 h scheduled, 5.5 h over 45', of(flags(long_week, stored={'break': {'on': False}}), 'overtime')[0]['text'])
        # the store's own full week, five 9.5 h days, is 45 h paid: a heads-up, nothing to look at
        full = of(flags(long_week[:5]), 'overtime')[0]
        self.assertEqual((full['level'], full['tag'], full['text']), ('note', 'Near 45 h', '45 h after breaks, close to 45.'))
        self.assertEqual(of(flags(long_week[:4]), 'overtime'), [])
        # the break comes off each shift, so the Truck then a short floor shift loses none
        truck_day = [sh('aaaaa1', 'Leo Park', 0, 5.5, 8.5, side='truck'), sh('aaaaa2', 'Leo Park', 0, 8.5, 13.25)]
        tight = {'overtime': {'vals': {'over': 7.5, 'near': 7.5}}}
        self.assertIn('7.75 h after breaks', of(flags(truck_day, stored=tight), 'overtime')[0]['text'])
        # two shifts that overlap aren't counted twice
        twice = [sh('aaaaa1', 'Leo Park', 0, 6, 14), sh('aaaaa2', 'Leo Park', 0, 6, 14)]
        self.assertEqual(SB.minutes_of(twice), 480)

    def test_a_sixth_day(self):
        week = [sh(f'aaaaa{i}', 'Leo Park', i, 6, 12) for i in range(6)]
        found = of(flags(week), 'days')
        self.assertEqual([(f['level'], f['tag'], f['text']) for f in found], [('look', '6 days', '6 days this week. More than 5.')])
        self.assertEqual(of(flags(week[:5]), 'days'), [])
        self.assertEqual(of(flags(week, stored={'days': {'vals': {'days': 6}}}), 'days'), [])

    def test_long_shift_counts_a_stretch_not_a_split(self):
        self.assertEqual(len(of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 6, 12), sh('bbbbbb', 'Ana Ruiz', 0, 12, 17)]), 'long_shift')), 1)
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 6, 11), sh('bbbbbb', 'Ana Ruiz', 0, 13, 19)]), 'long_shift'), [])
        # the store's 9.5 h shift is fine; 10 h is long unless the Truck came first
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 6, 15.5)]), 'long_shift'), [])
        self.assertIn('Longer than 9.5 h.', of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 10, 20)]), 'long_shift')[0]['text'])
        trucked = lambda end: of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 5.5, 8.5, side='truck'), sh('bbbbbb', 'Ana Ruiz', 0, 8.5, end)]), 'long_shift')
        self.assertEqual(trucked(15.5), [])
        self.assertIn('Longer than 10 h with the Truck.', trucked(16)[0]['text'])

    def test_a_short_shift_and_a_split_shift(self):
        self.assertEqual([f['tag'] for f in of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 17, 19.5)]), 'short_shift')], ['2.5 h'])
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 5.5, 8.5, side='truck')]), 'short_shift'), [])     # the Truck's three hours
        split = flags([sh('aaaaaa', 'Ana Ruiz', 0, 6, 11), sh('bbbbbb', 'Ana Ruiz', 0, 14, 19)])
        self.assertEqual([f['text'] for f in of(split, 'split')], ['Two stretches in one day: 6:00a–11:00a and 2:00p–7:00p.'])
        # the Truck straight into the floor is one stretch
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 5.5, 8.5, side='truck'), sh('bbbbbb', 'Ana Ruiz', 0, 8.5, 15)]), 'split'), [])

    def test_the_shapes_of_a_floor_shift(self):
        one = lambda rule, *a, **k: [f['text'] for f in of(flags([sh('aaaaaa', 'Ana Ruiz', *a, **k)]), rule)]
        # in early and gone before lunch
        self.assertEqual(one('early_short', 0, 6, 10.5), ['Starts before 9:00a and runs 4.5 h: 4.5 h or less.'])
        self.assertEqual(one('early_short', 0, 6, 11), [])
        self.assertEqual(one('early_short', 0, 9, 13.25), [])
        self.assertEqual(one('early_short', 0, 5.5, 8.5, side='truck'), [])              # the Truck keeps its own hours
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 5.5, 8.5, side='truck'), sh('bbbbbb', 'Ana Ruiz', 0, 8.5, 13.25)]), 'early_short'), [])
        # nobody leaves while lunch builds
        self.assertEqual(one('lunch_out', 0, 6, 11.5), ['Off at 11:30a, between 11:30a and 1:00p.'])
        self.assertEqual(one('lunch_out', 0, 6, 12.75), ['Off at 12:45p, between 11:30a and 1:00p.'])
        self.assertEqual(one('lunch_out', 0, 6, 11) + one('lunch_out', 0, 6, 13), [])
        # in before dinner
        self.assertEqual(one('late_in', 0, 18, 22.5), ['In at 6:00p, after 5:00p.'])
        self.assertEqual(one('late_in', 0, 17, 22.5), [])
        # out at close or after the whole cleanup, an hour later on Friday and Saturday
        self.assertEqual(one('close_out', 0, 16, 22.25), ['Off at 10:15p: after the 10:00p close and before cleanup ends at 10:30p.'])
        self.assertEqual(one('close_out', 0, 16, 22) + one('close_out', 0, 16, 22.5) + one('close_out', 4, 16, 22.25), [])
        self.assertEqual(len(one('close_out', 4, 16, 23.25)), 1)
        # each is a rule of its own
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 0, 18, 22.5)], stored={'late_in': {'on': False}}), 'late_in'), [])

    def test_close_then_open(self):
        found = of(flags([sh('aaaaaa', 'Sofia Marin', 4, 16, 22), sh('bbbbbb', 'Sofia Marin', 5, 6, 14)]), 'rest')
        self.assertEqual(len(found), 1)
        self.assertIn('8 h between', found[0]['text'])
        self.assertEqual(found[0]['shifts'], ['aaaaaa', 'bbbbbb'])
        self.assertEqual(of(flags([sh('aaaaaa', 'Sofia Marin', 4, 14, 20), sh('bbbbbb', 'Sofia Marin', 5, 6, 14)]), 'rest'), [])

    def test_store_hours_run_later_on_friday_and_saturday(self):
        late = lambda day: of(flags([sh('aaaaaa', 'Ana Ruiz', day, 16, 23)]), 'store_hours')            # cleanup ends 10:30p, 11:30p Friday and Saturday
        self.assertEqual(len(late(1)), 1)
        self.assertEqual(late(4), [])
        self.assertEqual(len(of(flags([sh('aaaaaa', 'Ana Ruiz', 1, 4.5, 12)]), 'store_hours')), 1)

    def test_a_side_with_no_leader_for_part_of_the_day(self):
        day = [sh('aaaaaa', 'Leo Park', 3, 6, 14, leader=True), sh('bbbbbb', 'Ana Ruiz', 3, 6, 22), sh('cccccc', 'Sofia Marin', 3, 16, 22, leader=True)]
        found = of(flags(day), 'leader')
        self.assertEqual(len(found), 1)
        self.assertEqual((found[0]['date'], found[0]['side']), (DAYS[3], 'foh'))
        self.assertIn('from 2:00p to 4:00p', found[0]['text'])
        # a side with nobody on it isn't flagged, and a covered day isn't either
        self.assertEqual(of(flags(day + [sh('dddddd', 'Jonah Reyes', 3, 14, 16, leader=True)]), 'leader'), [])
        # through cleanup: a closer on to 10:30p with the leader gone at 10:00p, an hour later on Friday and Saturday
        late = lambda d: of(flags([sh('aaaaaa', 'Leo Park', d, 14, 22, leader=True), sh('bbbbbb', 'Ana Ruiz', d, 14, 23.5)]), 'leader')[0]['text']
        self.assertEqual(late(3), 'No Team Leader on from 10:00p to 10:30p.')
        self.assertEqual(late(4), 'No Team Leader on from 10:00p to 11:30p.')

    def test_the_floors_are_the_stores_own_by_the_quarter_hour(self):
        v = lambda side: {x['k']: x['v'] for x in SB.RULE_OF[f'floor_{side}']['vals']}
        need = lambda side, wd, t: SB.floor_need(side, v(side), wd, h(t), h(23 if wd in (4, 5) else 22), 30)
        self.assertEqual([need('foh', 0, t) for t in (5.5, 6, 7, 8, 10.5, 12, 13, 17, 20, 22, 22.5)], [2, 4, 6, 7, 7, 15, 10, 15, 10, 6, 0])
        # Friday and Saturday mornings take one more, Friday's dinner one more again, and the close is an hour later
        self.assertEqual((need('foh', 4, 8), need('foh', 5, 8), need('foh', 4, 17), need('foh', 5, 17), need('foh', 4, 22.5), need('foh', 4, 23)), (8, 8, 16, 15, 10, 6))
        self.assertEqual([need('boh', 0, t) for t in (5.5, 6, 7, 11.5, 13.5, 17, 20, 22)], [3, 5, 7, 8, 7, 8, 7, 6])
        self.assertEqual((need('boh', 5, 8), need('boh', 5, 13)), (9, 8))

    def kitchen(self, late=None, training=0):
        """A Monday kitchen that meets every floor: 3 from 5:30a, 5 from 6:00a, 7 from 7:00a, an 8th for lunch and dinner."""
        crew = [sh(f'open{i}', f'Opener {i}', 0, 5.5, 15, side='boh') for i in range(3)] + [sh(f'six{i}', f'Six {i}', 0, 6, 15, side='boh') for i in range(2)]
        crew += [sh('seven0', 'Seven 0', 0, 7, 15, side='boh'), sh('seven1', 'Seven 1', 0, late or 7, 15, side='boh'), sh('mid', 'Mid', 0, 11.5, 20, side='boh')]
        return crew + [sh(f'close{i}', f'Closer {i}', 0, 15, 22.5, side='boh', training=i < training) for i in range(7)]

    def test_a_side_under_its_floor(self):
        self.assertEqual(of(flags(self.kitchen()), 'floor_boh'), [])
        found = of(flags(self.kitchen(late=8.5)), 'floor_boh')
        self.assertEqual([(f['level'], f['date'], f['side'], f['tag'], f['text']) for f in found],
                         [('look', DAYS[0], 'boh', '1.5 h short', 'Short by 1.5 person-hours: 7:00a–8:30a 6 of 7.')])
        self.assertEqual((found[0]['short'], found[0]['missing']), ([[420, 510, 6, 7]], 90))
        # a side nobody is on yet isn't a floor to miss, and each side has its own switch
        self.assertEqual(of(flags(self.kitchen(late=8.5)), 'floor_foh'), [])
        self.assertEqual(of(flags(self.kitchen(late=8.5), stored={'floor_boh': {'on': False}}), 'floor_boh'), [])
        self.assertEqual(of(flags(self.kitchen(late=8.5), stored={'floor_boh': {'vals': {'day': 6}}}), 'floor_boh'), [])
        # one person is one body, however many shifts overlap
        twice = self.kitchen(late=8.5) + [sh('again', 'Opener 0', 0, 7, 9, side='boh')]
        self.assertEqual(len(of(flags(twice), 'floor_boh')), 1)

    def test_people_in_training_count_up_to_two_and_the_kitchen_holds_ten(self):
        found = of(flags(self.kitchen(training=3)), 'floor_boh')
        self.assertEqual(found[0]['text'], 'Short by 5 person-hours: 5:00p–8:00p 7 of 8; 8:00p–10:00p 6 of 7.')
        self.assertEqual(of(flags(self.kitchen(training=2)), 'floor_boh'), [])
        packed = self.kitchen() + [sh(f'extra{i}', f'Extra {i}', 0, 12, 15, side='boh') for i in range(3)]
        over = of(flags(packed), 'floor_boh')
        self.assertEqual((over[0]['tag'], over[0]['text']), ('Over 10', 'More than 10 on: 12:00p–3:00p 11.'))

    def test_a_day_with_shifts_and_no_truck(self):
        # on from the start: the store's own roster has a Truck shift every open day (Dec 3 2026)
        found = of(flags([sh('aaaaaa', 'Ana Ruiz', 2, 6, 14)]), 'truck')
        self.assertEqual([f['date'] for f in found], [DAYS[2]])
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 2, 6, 14), sh('bbbbbb', 'Leo Park', 2, 6, 9, side='truck')]), 'truck'), [])
        self.assertEqual(of(flags([sh('aaaaaa', 'Ana Ruiz', 2, 6, 14)], stored={'truck': {'on': False}}), 'truck'), [])

    def test_someone_who_left_and_a_name_nobody_knows(self):
        found = flags([sh('aaaaaa', 'Noah Kim', 1, 6, 14), sh('bbbbbb', 'Noah Kim', 3, 6, 14), sh('cccccc', 'Zed Unknown', 1, 6, 14)],
                      left={'Noah Kim': DAYS[1]})
        gone = of(found, 'left')
        self.assertEqual((gone[0]['level'], gone[0]['shifts']), ('fix', ['bbbbbb']))     # the shift on their last day stands
        self.assertEqual([f['name'] for f in of(found, 'team')], ['Zed Unknown'])
        # someone still on the list who gave notice: only what's after their last day
        notice = flags([sh('aaaaaa', 'Ana Ruiz', 0, 6, 14), sh('bbbbbb', 'Ana Ruiz', 5, 6, 14)], left={'Ana Ruiz': DAYS[2]})
        self.assertEqual(of(notice, 'left')[0]['shifts'], ['bbbbbb'])
        # a team list that couldn't be read flags nobody
        self.assertEqual(of(flags([sh('aaaaaa', 'Zed Unknown', 1, 6, 14)], people=[]), 'team'), [])

    def test_a_name_matches_the_hubs_one_way(self):
        t = team(birthdays={'Alexander Hart': '2011-03-02'}, people=[{'name': 'Alexander Hart', 'role': 'lead'}])
        self.assertTrue(t.info('alexander hart')['known'])
        self.assertEqual(t.info('Alexander Hart')['role'], 'lead')
        self.assertFalse(t.info('Alexandra Stone')['known'])

    def test_a_food_handler_permit_is_never_flagged(self):
        # Tim, Dec 6 2026: "i dont want to see flags or notifications about expired food handlers permits"
        week = [sh('aaaaaa', 'Ana Ruiz', 0, 6, 14), sh('bbbbbb', 'Ana Ruiz', 4, 6, 14)]
        with_one, without = flags(week, permits={'Ana Ruiz': DAYS[2]}), flags(week)
        self.assertEqual(with_one, without)
        self.assertFalse([f for f in with_one if 'permit' in (f['rule'] + f['text'] + f.get('tag', '')).lower()])
        self.assertNotIn('permit', [r['id'] for r in SB.RULES])
        self.assertFalse([r for r in SB.RULES if 'permit' in (r['label'] + r['about']).lower()])
        # a switch saved for it before is ignored, and the person's permit date isn't carried at all
        self.assertNotIn('permit', [r['id'] for r in SB.rules_now({'permit': {'on': True}})])
        self.assertEqual(flags(week, stored={'permit': {'on': True}}, permits={'Ana Ruiz': DAYS[2]}), without)
        self.assertNotIn('permit', team(permits={'Ana Ruiz': DAYS[2]}).info('Ana Ruiz'))

    def test_fifteen_on_a_school_night(self):
        maya = {'Maya Bennett': '2011-06-15'}                                             # 15 that week
        found = flags([sh('aaaaaa', 'Maya Bennett', 1, 16, 20)], birthdays=maya)
        f = of(found, 'minor_school')
        self.assertEqual({x['tag'] for x in f}, {'Past 7:00p', 'Over 3 h'})
        self.assertTrue(all(x['level'] == 'fix' for x in f))
        self.assertIn('Maya is 15.', f[0]['text'])
        ok = flags([sh('aaaaaa', 'Maya Bennett', 1, 16, 19)], birthdays=maya)
        self.assertEqual(of(ok, 'minor_school'), [])
        # Saturday in a school week: 8 h, still off by 7:00p
        sat = flags([sh('aaaaaa', 'Maya Bennett', 5, 10, 17)], birthdays=maya)
        self.assertEqual(of(sat, 'minor_school') + of(sat, 'minor_out'), [])
        # 18 h in a school week
        week = [sh(f'aaaaa{i}', 'Maya Bennett', i, 16, 19) for i in range(5)] + [sh('aaaaa9', 'Maya Bennett', 5, 10, 16)]
        over = [x for x in of(flags(week, birthdays=maya), 'minor_school') if x['tag'] == 'Over the week']
        self.assertEqual(len(over), 1)
        self.assertIn('21 h scheduled', over[0]['text'])
        # sixteen has no limit by law, so nothing unless the store limit is switched on
        self.assertEqual([x for x in flags([sh('aaaaaa', 'Maya Bennett', 1, 16, 23)], birthdays={'Maya Bennett': '2010-06-15'}) if x['rule'].startswith('minor')], [])
        on = flags([sh('aaaaaa', 'Maya Bennett', 1, 16, 23)], birthdays={'Maya Bennett': '2010-06-15'}, stored={'minor16': {'on': True}})
        self.assertEqual(len(of(on, 'minor16')), 1)

    def test_fifteen_in_the_summer(self):
        maya = {'Maya Bennett': '2011-08-20'}                                             # 14 in July 2026
        ok = flags([sh('aaaaaa', 'Maya Bennett', 1, 13, 21, monday=SUMMER)], SUMMER, birthdays=maya)
        self.assertEqual([x for x in ok if x['rule'].startswith('minor')], [])
        late = of(flags([sh('aaaaaa', 'Maya Bennett', 1, 14, 21.5, monday=SUMMER)], SUMMER, birthdays=maya), 'minor_out')
        self.assertEqual([x['tag'] for x in late], ['Past 9:00p'])
        long = of(flags([sh('aaaaaa', 'Maya Bennett', 1, 9, 18, monday=SUMMER)], SUMMER, birthdays=maya), 'minor_out')
        self.assertEqual([x['tag'] for x in long], ['Over 8 h'])

    def test_under_fourteen_cannot_be_scheduled_and_a_birthday_mid_week_counts(self):
        found = flags([sh('aaaaaa', 'Maya Bennett', 1, 16, 18)], birthdays={'Maya Bennett': '2013-01-01'})
        self.assertIn('Under 14', [x['tag'] for x in found])
        # turns 16 on Wednesday: Tuesday's late shift is flagged, Thursday's isn't
        b = {'Maya Bennett': '2010-12-09'}
        found = flags([sh('aaaaaa', 'Maya Bennett', 1, 16, 21), sh('bbbbbb', 'Maya Bennett', 3, 16, 21)], birthdays=b)
        self.assertEqual({s for x in found if x['rule'].startswith('minor') for s in x['shifts']}, {'aaaaaa'})

    def test_a_rule_switched_off_or_changed_is_what_the_check_uses(self):
        week = [sh(f'aaaaa{i}', 'Leo Park', i, 6, 15.5) for i in range(5)]
        self.assertEqual(len(of(flags(week), 'overtime')), 1)
        self.assertEqual(of(flags(week, stored={'overtime': {'on': False}}), 'overtime'), [])
        self.assertEqual(of(flags(week, stored={'overtime': {'vals': {'over': 50, 'near': 48}}}), 'overtime'), [])

    def test_what_must_be_fixed_comes_first(self):
        found = flags([sh('aaaaaa', 'Jonah Reyes', 4, 10, 16), sh('bbbbbb', 'Jonah Reyes', 4, 14, 22), sh('cccccc', 'Ana Ruiz', 0, 6, 17)])
        levels = [f['level'] for f in found]
        self.assertEqual(levels, sorted(levels, key=SB.LEVELS.index))
        self.assertEqual(len({f['id'] for f in found}), len(found))


class Roster(unittest.TestCase):
    def test_the_week_in_the_roster_imports_shape(self):
        shifts = [sh('aaaaaa', 'Leo Park', 0, 5.5, 8, leader=True), sh('bbbbbb', 'Leo Park', 0, 10, 15.5, leader=True),
                  sh('cccccc', 'Ana Ruiz', 0, 6, 10), sh('dddddd', 'Ana Ruiz', 0, 10, 14),
                  sh('eeeeee', 'Kai Mercer', 0, 9, 13, side='boh', training=True),
                  sh('ffffff', 'Sofia Marin', 0, 6, 9, side='truck'), sh('gggggg', 'Dana Price', 0, 8, 16, side='office')]
        day = SB.roster_days(shifts, DAYS)[DAYS[0]]
        self.assertEqual(day['foh'], [
            {'name': 'Leo Park', 'start': '5:30a', 'end': '3:30p', 'blocks': [{'start': '5:30a', 'end': '8:00a'}, {'start': '10:00a', 'end': '3:30p'}], 'leader': True},
            {'name': 'Ana Ruiz', 'start': '6:00a', 'end': '2:00p'}])                     # back to back is one stretch
        self.assertEqual(day['boh'], [{'name': 'Kai Mercer', 'start': '9:00a', 'end': '1:00p', 'training': True}])
        self.assertEqual(day['truck'], [{'name': 'Sofia Marin', 'start': '6:00a', 'end': '9:00a'}])
        self.assertEqual(day['admin'], [{'name': 'Dana Price', 'start': '8:00a', 'end': '4:00p'}])
        self.assertEqual(SB.roster_days(shifts, DAYS)[DAYS[1]], {'foh': [], 'boh': [], 'truck': [], 'admin': []})

    def test_the_roster_reads_back_as_the_hubs_shift_times(self):
        # Set Ups reads these with parseShiftTimeToMinutes: the same spelling as an import's.
        for m in range(0, 26 * 60, 15):
            self.assertRegex(SB.clock(m), r'^(1[0-2]|[1-9]):[0-5]\d[ap]$')

    def test_what_changed_since_it_was_published(self):
        live = {'aaaaaa': sh('aaaaaa', 'Ana Ruiz', 0, 6, 14), 'bbbbbb': sh('bbbbbb', 'Leo Park', 0, 6, 14), 'cccccc': sh('cccccc', 'Sofia Marin', 1, 6, 14)}
        draft = {'aaaaaa': sh('aaaaaa', 'Ana Ruiz', 0, 7, 14), 'bbbbbb': sh('bbbbbb', 'Leo Park', 0, 6, 14), 'dddddd': sh('dddddd', 'Jonah Reyes', 2, 6, 14)}
        diff = SB.changes(draft, live)
        self.assertEqual([(c['kind'], c['name']) for c in diff], [('change', 'Ana Ruiz'), ('remove', 'Sofia Marin'), ('add', 'Jonah Reyes')])
        self.assertEqual(diff[0]['was'], '6:00a–2:00p')
        self.assertEqual(SB.changes(live, live), [])


class Api(unittest.TestCase):
    def setUp(self):
        tree.clear()
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        appmod.app.extensions['schedule_store'].reset()
        appmod.app.extensions['schedule_team_reset']()
        self.c = appmod.app.test_client()
        today = date.fromisoformat(appmod._badges_today())
        self.week = (today - timedelta(days=today.weekday()) + timedelta(days=7)).isoformat()
        self.days = SB.week_days(self.week)

    def tearDown(self):
        appmod.db.reference = self.was
        appmod.app.extensions['schedule_store'].reset()
        appmod.app.extensions['schedule_team_reset']()

    def as_(self, name=None, role=None, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def shift(self, name, day, start, end, side='foh', **more):
        return dict({'name': name, 'date': self.days[day], 'side': side, 'start': h(start), 'end': h(end)}, **more)

    def put(self, *shifts, **more):
        return self.c.post('/api/schedule/shifts', json=dict({'week': self.week, 'ops': [{'op': 'set', 'shift': s} for s in shifts]}, **more))

    def get(self):
        return self.c.get(f'/api/schedule/week?week={self.week}').get_json()

    def test_who_opens_the_builder(self):
        self.as_()
        self.assertEqual(self.c.get('/api/schedule/week').status_code, 401)
        for role in ('member', 'trainer', 'lead'):
            self.as_('Jordan Ellis', role)
            self.assertEqual(self.c.get('/api/schedule/week').status_code, 403, role)
            self.assertEqual(self.put(self.shift('Ana Ruiz', 0, 6, 14)).status_code, 403, role)
            self.assertEqual(self.c.get('/api/schedule/rules').status_code, 403, role)
        for role in ('director', 'admin'):
            self.as_('Dana Price', role)
            self.assertEqual(self.c.get('/api/schedule/week').status_code, 200, role)
        self.as_(manager=True)
        r = self.c.get('/api/schedule/week')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers['Cache-Control'], 'no-store')
        self.assertEqual(r.get_json()['status'], 'none')
        self.assertEqual(len(r.get_json()['days']), 6)                                  # Monday to Saturday

    def test_a_change_writes_only_the_shifts_it_names(self):
        self.as_('Casey Doyle', 'director')
        r = self.put(self.shift('Ana Ruiz', 0, 6, 14), self.shift('Leo Park', 0, 6, 14, leader=True))
        self.assertEqual(r.status_code, 200, r.get_json())
        body = r.get_json()
        self.assertEqual((body['status'], len(body['shifts'])), ('draft', 2))
        ana = next(s for s in body['shifts'] if s['name'] == 'Ana Ruiz')
        # someone else's change in between, straight into the database
        tree['sched']['weeks'][self.week]['draft']['zzzzzz'] = self.shift('Sofia Marin', 1, 10, 16)
        r = self.put(dict(self.shift('Ana Ruiz', 0, 7, 15), id=ana['id']))
        got = {s['name']: s for s in r.get_json()['shifts']}
        self.assertEqual(set(got), {'Ana Ruiz', 'Leo Park', 'Sofia Marin'})
        self.assertEqual(got['Ana Ruiz']['start'], 420)
        self.assertEqual(got['Ana Ruiz']['by'], 'Casey Doyle')
        r = self.c.post('/api/schedule/shifts', json={'week': self.week, 'ops': [{'op': 'del', 'id': ana['id']}]})
        self.assertEqual({s['name'] for s in r.get_json()['shifts']}, {'Leo Park', 'Sofia Marin'})
        self.assertEqual(r.get_json()['meta']['changedBy'], 'Casey Doyle')

    def test_a_shift_that_cannot_be_read_changes_nothing(self):
        self.as_('Casey Doyle', 'director')
        self.put(self.shift('Ana Ruiz', 0, 6, 14))
        bad = [self.shift('', 0, 6, 14), self.shift('Leo Park', 0, 14, 6), dict(self.shift('Leo Park', 0, 6, 14), date='2026-01-04'),
               dict(self.shift('Leo Park', 0, 6, 14), side='lobby'), dict(self.shift('Leo Park', 0, 6, 14), start='6:00a')]
        for s in bad:
            r = self.put(self.shift('Sofia Marin', 1, 6, 14), s)
            self.assertEqual(r.status_code, 400, s)
            self.assertTrue(r.get_json()['error'])
        self.assertEqual([s['name'] for s in self.get()['shifts']], ['Ana Ruiz'])
        sunday = (date.fromisoformat(self.week) - timedelta(days=1)).isoformat()
        self.assertEqual(self.c.get(f'/api/schedule/week?week={sunday}').status_code, 400)
        far = (date.fromisoformat(self.week) + timedelta(days=7 * 40)).isoformat()
        self.assertEqual(self.c.get(f'/api/schedule/week?week={far}').status_code, 400)

    def test_bringing_one_in_replaces_the_draft_and_remembers_the_names(self):
        self.as_('Casey Doyle', 'director')
        self.put(self.shift('Old Shift', 0, 6, 14))
        r = self.put(self.shift('Alexander Hart', 0, 6, 14), self.shift('Grace Okafor', 1, 6, 14, side='boh'),
                     replace=True, names={'Alex H.': 'Alexander Hart', 'Same': 'same'}, source='Schedule Dec 7-12.xlsx')
        body = r.get_json()
        self.assertEqual({s['name'] for s in body['shifts']}, {'Alexander Hart', 'Grace Okafor'})
        self.assertEqual(body['names'], {'alex-h': 'Alexander Hart'})
        self.assertEqual(body['meta']['source'], 'Schedule Dec 7-12.xlsx')
        self.assertEqual(body['totals']['minutes'], 960)
        self.assertEqual((body['totals']['foh'], body['totals']['boh'], body['totals']['people']), (480, 480, 2))

    def test_publish_asks_twice_when_something_must_be_fixed(self):
        self.as_('Casey Doyle', 'director')
        self.assertEqual(self.c.post('/api/schedule/publish', json={'week': self.week}).status_code, 400)    # nothing to publish
        self.put(self.shift('Jonah Reyes', 4, 10, 16), self.shift('Jonah Reyes', 4, 14, 22), self.shift('Leo Park', 4, 6, 9, side='truck'))
        body = self.get()
        self.assertEqual(body['counts']['fix'], 1)
        self.assertIsNone(body['roster'])                                                # nothing reaches Set Ups from a draft
        r = self.c.post('/api/schedule/publish', json={'week': self.week})
        self.assertEqual(r.status_code, 409)
        self.assertIn('1 still to fix', r.get_json()['error'])
        self.assertEqual(self.get()['status'], 'draft')
        r = self.c.post('/api/schedule/publish', json={'week': self.week, 'anyway': True})
        body = r.get_json()
        self.assertEqual((r.status_code, body['status'], body['published']), (200, 'published', True))
        self.assertEqual(body['meta']['publishedBy'], 'Casey Doyle')
        day = body['roster']['days'][self.days[4]]
        self.assertEqual(day['foh'], [{'name': 'Jonah Reyes', 'start': '10:00a', 'end': '10:00p'}])
        self.assertEqual(day['truck'], [{'name': 'Leo Park', 'start': '6:00a', 'end': '9:00a'}])
        self.assertEqual(len(tree['sched']['log']), 1)

    def test_a_change_after_publishing_waits_to_be_published_again(self):
        self.as_('Casey Doyle', 'director')
        got = self.put(self.shift('Ana Ruiz', 0, 6, 14), self.shift('Leo Park', 0, 6, 9, side='truck')).get_json()['shifts']
        ana = next(s for s in got if s['name'] == 'Ana Ruiz')
        self.c.post('/api/schedule/publish', json={'week': self.week})
        body = self.put(dict(self.shift('Ana Ruiz', 0, 8, 14), id=ana['id'])).get_json()
        self.assertEqual(body['status'], 'changed')
        self.assertEqual([(c['kind'], c['name'], c['was']) for c in body['changes']], [('change', 'Ana Ruiz', '6:00a–2:00p')])
        # what the team and Set Ups have is still the published copy
        self.assertEqual(body['roster']['days'][self.days[0]]['foh'][0]['start'], '6:00a')
        body = self.c.post('/api/schedule/publish', json={'week': self.week}).get_json()
        self.assertEqual((body['status'], body['changes']), ('published', []))
        self.assertEqual(body['roster']['days'][self.days[0]]['foh'][0]['start'], '8:00a')

    def test_copying_a_week_lands_each_shift_on_the_same_weekday(self):
        self.as_('Casey Doyle', 'director')
        self.put(self.shift('Ana Ruiz', 2, 6, 14, training=True, note='Front counter'))
        nxt = (date.fromisoformat(self.week) + timedelta(days=7)).isoformat()
        r = self.c.post('/api/schedule/copy', json={'week': nxt, 'from': self.week})
        self.assertEqual(r.status_code, 200, r.get_json())
        got = r.get_json()['shifts']
        self.assertEqual([(s['name'], s['date'], s.get('training'), s.get('note')) for s in got], [('Ana Ruiz', SB.week_days(nxt)[2], True, 'Front counter')])
        self.assertEqual(r.get_json()['totals']['lastWeek'], 480)
        empty = (date.fromisoformat(nxt) + timedelta(days=7)).isoformat()
        self.assertEqual(self.c.post('/api/schedule/copy', json={'week': self.week, 'from': empty}).status_code, 400)
        self.assertEqual(self.c.post('/api/schedule/copy', json={'week': nxt, 'from': nxt}).status_code, 400)

    def test_the_rules_are_a_list_that_can_be_changed_and_every_change_is_kept(self):
        self.as_('Casey Doyle', 'director')
        self.put(*[self.shift('Leo Park', i, 6, 15.5) for i in range(5)])
        self.assertEqual(len([f for f in self.get()['flags'] if f['rule'] == 'overtime']), 1)
        body = self.c.get('/api/schedule/rules').get_json()
        self.assertEqual([r['id'] for r in body['rules']], [r['id'] for r in SB.RULES])
        self.assertTrue(body['may']['rules'])
        self.assertEqual(self.c.post('/api/schedule/rules', json={'rule': 'overtime', 'vals': {'over': 'lots'}}).status_code, 400)
        self.assertEqual(self.c.post('/api/schedule/rules', json={'rule': 'nope', 'on': False}).status_code, 400)
        r = self.c.post('/api/schedule/rules', json={'rule': 'overtime', 'vals': {'over': 50, 'near': 48}})
        body = r.get_json()
        self.assertEqual([(e['label'], e['what'], e['from'], e['to'], e['by']) for e in body['log']],
                         [('Hours in the week', 'Heads-up from', '44 h', '48 h', 'Casey Doyle'), ('Hours in the week', 'Over', '45 h', '50 h', 'Casey Doyle')])
        self.assertEqual([f for f in self.get()['flags'] if f['rule'] == 'overtime'], [])
        body = self.c.post('/api/schedule/rules', json={'rule': 'rest', 'on': False}).get_json()
        self.assertEqual((body['log'][0]['label'], body['log'][0]['to']), ('Close then open', 'off'))
        self.assertFalse(next(r for r in body['rules'] if r['id'] == 'rest')['on'])
        # nothing changed, nothing logged
        self.assertEqual(len(self.c.post('/api/schedule/rules', json={'rule': 'rest', 'on': False}).get_json()['log']), 3)

    def test_ages_come_from_profiles_and_only_leave_inside_a_flag(self):
        tree.setdefault('secure', {})['teamProfiles'] = {'maya': {'name': 'Maya Bennett', 'birthday': '2011-06-15'}}
        appmod.app.extensions['schedule_team_reset']()
        self.as_('Casey Doyle', 'admin')
        body = self.put(self.shift('Maya Bennett', 1, 16, 22)).get_json()
        self.assertTrue([f for f in body['flags'] if f['rule'].startswith('minor') and f['level'] == 'fix'])
        self.assertNotIn('2011-06-15', json.dumps(body))
        self.assertNotIn('birthday', json.dumps(body))

    def test_nothing_here_is_a_saved_state_section(self):
        self.assertFalse([k for keys in appmod.STATE_SECTIONS.values() for k in keys if k.lower().startswith('sched')])
        src = read('schedule_api.py')
        self.assertNotIn('_write_sections', src)
        self.assertNotIn('fohRoster[', src)


class Wiring(unittest.TestCase):
    """The page's place in the hub: its address, its name, who it shows to, and
    the one road a published week takes into Set Ups."""

    def test_the_day_view_marks_an_hour_under_its_floor(self):
        js = read('static', 'js', 'schedule-builder.js')
        cover = js[js.index('function sdCover('):js.index('function sdSpark(')]
        self.assertIn("f.rule.startsWith('floor_')", cover)          # the server's own gaps, never counted again on the page
        self.assertIn('f.short', cover)
        self.assertIn("v.type === 'count'", js)                       # a whole number has its own input

    def test_the_page_has_one_address_in_both_lists(self):
        self.assertIn("builder: '/schedule/build'", read('static', 'js', 'page-links.js'))
        self.assertIn('/schedule/build', appmod.PAGE_PATHS)

    def test_it_has_one_name_and_shows_only_to_those_who_build(self):
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertRegex(nav, r"builder: \{label: 'Schedule Builder'")
        self.assertRegex(nav, r"case 'builder': return typeof sdShown === 'function' && sdShown\(\);")
        go = read('static', 'js', 'navigation.js')
        self.assertIn("if(view === 'builder' && !(typeof sdShown === 'function' && sdShown())) view = 'schedule';", go)
        self.assertIn("if(view === 'builder' && typeof sdActivate === 'function') sdActivate();", go)
        page = read('static', 'js', 'schedule-builder.js')
        self.assertIn("function sdShown(){ return typeof hcAllowed === 'function' && hcAllowed(); }", page)
        # the server keeps the same door: a director, the manager PIN, the Admin Team
        self.assertEqual(SB.BUILDERS, ('director', 'manager', 'admin'))

    def test_the_shell_loads_it_late_and_from_the_root(self):
        shell = read('cfa-buda-ops-hub-complete.html')
        self.assertRegex(shell, r'<div class="view" id="builderView">\s*<div class="sd-page" id="builderRoot"></div>\s*</div>')
        self.assertIn('href="/static/css/schedule-builder.css', shell)
        reader, page = shell.index('/static/js/schedule-import.js'), shell.index('/static/js/schedule-builder.js')
        self.assertLess(shell.index('/static/js/weekly-roster-import.js'), reader)
        self.assertLess(reader, page)                       # the page uses the reader
        for src in ('/static/js/schedule-import.js', '/static/js/schedule-builder.js'):
            self.assertRegex(shell, r'<script src="%s[^"]*" defer></script>' % re.escape(src))
        self.assertNotIn('schedule-builder', read('static', 'js', 'right-now.js'))     # nothing of it in Home's first seconds

    def test_a_published_week_goes_to_set_ups_the_way_the_hotschedules_import_does(self):
        imp = read('static', 'js', 'weekly-roster-import.js')
        self.assertIn('function wriDayRosters(dateISO, day)', imp)
        self.assertIn('function wriApplyDay(dateISO, day)', imp)
        self.assertRegex(imp, r'wriApplyDay\(wd\.date, \{')            # the import's own confirm uses it
        page = read('static', 'js', 'schedule-builder.js')
        self.assertIn('wriApplyDay(', page)
        self.assertIn('await saveState()', page)
        for key in ('fohRoster[', 'bohRoster[', 'truckShifts[', 'adminShifts['):
            self.assertNotIn(key + 'iso] =', page)                       # never written here by hand
        self.assertIn('filter(iso => iso >= sdToday() && sdData.roster.days[iso])', page)   # a day that has passed is left as it was

    def test_the_team_page_carries_the_way_in_for_builders_only(self):
        self.assertIn("typeof sdScheduleRow === 'function' ? sdScheduleRow() : ''", read('static', 'js', 'team-schedule.js'))
        page = read('static', 'js', 'schedule-builder.js')
        self.assertRegex(page, r"function sdScheduleRow\(\)\{\s*if\(!sdShown\(\)\) return '';")

    def test_the_look_is_the_themes(self):
        css = read('static', 'css', 'schedule-builder.css')
        self.assertEqual(set(re.findall(r'#[0-9a-fA-F]{3,8}\b', css)), {'#fff'})    # every other colour is a token
        self.assertNotRegex(css, r'rgba?\((?!221, ?0, ?49|0, ?0, ?0|255, ?255, ?255)')
        for token in ('--bad-fill', '--warn-fill', '--good', '--card-shadow', '--eyebrow', '--inset'):
            self.assertIn(token, css)
        page = read('static', 'js', 'schedule-builder.js')
        self.assertNotRegex(page, r'[\U0001F300-\U0001FAFF\u2600-\u27BF]')      # line icons, never emoji


if __name__ == '__main__':
    unittest.main()
