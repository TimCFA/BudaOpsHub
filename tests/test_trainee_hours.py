"""Hours at each position in a new hire's first 60 days (Tim, Dec 2 2026:
"a way to track the number of hours each trainee works in each position
during their first 60 days"; trainee_hours.py, app.py /api/newhires/hours,
static/js/trainee-hours.js). Where from Set Ups, when from the schedule;
finished days kept for good under training/hours, days older than that
estimated from the set-up history.

Names are made up.
"""
import os
import re
import sys
import unittest

from navcats import cat_of, menu_on_computer
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import trainee_hours as TH  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()

DAY = '2026-11-30'
LUNCH, TRANS, MID = 'Lunch (10:30-1:00)', 'Transition (1:00-2:00)', 'Mid (2:00-5:00)'
EB, CLOSE = 'Early Breakfast (6:00-8:00)', 'Close (8:00-10:00)'


def k(dp, slot, side='foh', day=DAY):
    return '||'.join([side, day, dp, slot])


def rows_by(rows):
    return {(r[0], r[1], r[2]): (r[3], r[4]) for r in rows}


class DayRows(unittest.TestCase):
    def test_a_spot_gets_the_part_of_the_shift_inside_its_daypart(self):
        set_ups = {k(LUNCH, 'iPOS 2 LANE 1'): 'Ana Ruiz', k(TRANS, 'Drinks 1'): 'Ana Ruiz', k(MID, 'Host 2'): 'Ana Ruiz'}
        rosters = {'foh': {DAY: [{'name': 'Ana Ruiz', 'start': '11:00a', 'end': '3:30p'}]}}
        r = rows_by(TH.day_rows(set_ups, rosters, DAY))
        self.assertEqual(r[('Ana Ruiz', 'foh', 'iPOS')], (120, 0))       # 11:00 to 1:00
        self.assertEqual(r[('Ana Ruiz', 'foh', 'Drinks 1/3')], (60, 0))
        self.assertEqual(r[('Ana Ruiz', 'foh', 'Host')], (90, 0))        # 2:00 to 3:30
        self.assertEqual(len(r), 3)

    def test_opening_and_closing_time_counts_at_the_first_and_last_spot(self):
        set_ups = {k(EB, 'OMD 1'): 'Ben Cole', k(CLOSE, 'Runner'): 'Cara Diaz'}
        rosters = {'foh': {DAY: [{'name': 'Ben Cole', 'start': '5:00a', 'end': '8:00a'},
                                 {'name': 'Cara Diaz', 'start': '8:00p', 'end': '11:30p'}]}}
        r = rows_by(TH.day_rows(set_ups, rosters, DAY))
        self.assertEqual(r[('Ben Cole', 'foh', 'OMD')][0], 180)
        self.assertEqual(r[('Cara Diaz', 'foh', 'Runner')][0], 210)

    def test_shift_time_with_no_spot_is_not_on_set_ups(self):
        set_ups = {k(LUNCH, 'Host 1 (Captain)'): 'Ana Ruiz'}
        rosters = {'foh': {DAY: [{'name': 'Ana Ruiz', 'start': '10:30a', 'end': '2:00p'}]}}
        r = rows_by(TH.day_rows(set_ups, rosters, DAY))
        self.assertEqual(r[('Ana Ruiz', 'foh', 'Host')][0], 150)
        self.assertEqual(r[('Ana Ruiz', 'foh', TH.NOT_PLACED)][0], 60)    # Transition, no spot

    def test_two_spots_share_a_daypart_and_a_two_position_slot_splits(self):
        set_ups = {k('Breakfast (8:00-10:30)', 'Primary/Machines', 'boh'): 'Dev Patel',
                   k('Breakfast (8:00-10:30)', 'Prep', 'boh'): 'Dev Patel'}
        rosters = {'boh': {DAY: [{'name': 'Dev Patel', 'start': '8:00a', 'end': '10:30a'}]}}
        r = rows_by(TH.day_rows(set_ups, rosters, DAY))
        self.assertEqual((r[('Dev Patel', 'boh', 'Primary')][0], r[('Dev Patel', 'boh', 'Machines')][0], r[('Dev Patel', 'boh', 'Prep')][0]), (38, 38, 75))

    def test_a_handoff_credits_each_by_their_own_shift_and_a_split_shift_counts_its_blocks(self):
        set_ups = {k(LUNCH, 'Runner'): 'Ana Ruiz/Ben Cole'}
        rosters = {'foh': {DAY: [{'name': 'Ana Ruiz', 'start': '10:30a', 'end': '12:00p'},
                                 {'name': 'Ben Cole', 'start': '10:00a', 'end': '1:00p',
                                  'blocks': [{'start': '10:00a', 'end': '10:45a'}, {'start': '12:00p', 'end': '1:00p'}]}]}}
        r = rows_by(TH.day_rows(set_ups, rosters, DAY))
        self.assertEqual(r[('Ana Ruiz', 'foh', 'Runner')][0], 90)
        self.assertEqual(r[('Ben Cole', 'foh', 'Runner')][0], 75)

    def test_no_shift_on_the_schedule_counts_the_daypart_marked_estimated(self):
        r = rows_by(TH.day_rows({k(LUNCH, 'Traffic Lane 1'): 'Eli Brooks'}, {}, DAY))
        self.assertEqual(r[('Eli Brooks', 'foh', 'Traffic Lane')], (150, 1))

    def test_slot_rules_match_pea_ratings_js(self):
        js = read('static', 'js', 'pea-ratings.js')
        block = js[js.index('const PEA_SLOT_RULES'):js.index('];', js.index('const PEA_SLOT_RULES'))]
        found = [(s, rx.replace('\\\\', '\\'), p) for s, rx, p in re.findall(r"\['(\w+)', /(.+?)/i, '([^']+)'\]", block)]
        self.assertEqual(found, TH.SLOT_RULES)

    def test_dayparts_match_zone_reset_js(self):
        js = read('static', 'js', 'zone-reset.js')
        for side in ('foh', 'boh'):
            start = js.index(f'const {side}Dayparts')
            block = js[start:js.index('];', start)]
            self.assertEqual(re.findall(r"name: '([^']+)', time: '([^']+)'", block), TH.DAYPARTS[side])


class Kept(unittest.TestCase):
    def test_plan_writes_finished_days_set_ups_holds_and_rewrites_a_late_edit(self):
        today = '2026-12-02'
        set_ups = {k(LUNCH, 'Runner', day='2026-12-01'): 'Ana Ruiz', k(LUNCH, 'Runner', day='2026-12-02'): 'Ana Ruiz',
                   k(LUNCH, 'Host 1', day='2026-11-10'): 'Ana Ruiz'}
        rosters = {'foh': {'2026-12-01': [{'name': 'Ana Ruiz', 'start': '11:00a', 'end': '1:00p'}]}}
        todo = TH.plan(set_ups, rosters, today, {})
        self.assertEqual(list(todo), ['2026-12-01'])                    # not today, not past the two weeks
        self.assertEqual(TH.plan(set_ups, rosters, today, dict(todo)), {})
        rosters['foh']['2026-12-01'][0]['end'] = '12:00p'
        self.assertEqual(TH.plan(set_ups, rosters, today, dict(todo))['2026-12-01'][0][3], 60)


class Report(unittest.TestCase):
    PROFILES = {'ana': {'name': 'Ana Ruiz', 'hireDate': '2026-11-01', 'birthday': '2008-01-01'},
                'old': {'name': 'Gus Hale', 'hireDate': '2026-09-01'},
                'ben': {'name': 'Ben Cole'}}

    def test_hours_through_yesterday_from_live_kept_and_history(self):
        today = '2026-12-02'
        set_ups = {k(LUNCH, 'iPOS 1 (Captain)', day='2026-12-01'): 'Ana Ruiz', k(LUNCH, 'Drinks 2', day=today): 'Ana Ruiz'}
        rosters = {'foh': {'2026-12-01': [{'name': 'Ana Ruiz', 'start': '10:30a', 'end': '1:00p'}],
                           today: [{'name': 'Ana Ruiz', 'start': '10:30a', 'end': '1:00p'},
                                   {'name': 'Ivy Moss', 'start': '9:00a', 'end': '1:00p', 'training': True}]}}
        kept = {'2026-11-20': [['ana ruiz', 'foh', 'Host', 240, 0], ['Gus Hale', 'foh', 'iPOS', 300, 0]]}
        history = {'slots': ['foh||' + MID + '||Host 2'], 'names': ['Ana Ruiz'], 'days': {'2026-11-05': [[0, 0]]}}
        out = TH.report(self.PROFILES, set_ups, rosters, history, kept, today)
        # Ivy is In training with no hire date: Day 1 is her first shift (today).
        self.assertEqual([(p['name'], p['noHireDate']) for p in out['people']], [('Ivy Moss', True), ('Ana Ruiz', False)])
        ana = out['people'][1]
        self.assertEqual(ana['day'], 28)                                # Day 1 her first shift (Nov 5), not the hire date
        self.assertEqual(ana['shifts'], 3)
        self.assertEqual({p['position']: p['minutes'] for p in ana['positions']}, {'iPOS': 150, 'Host': 420})
        self.assertEqual(ana['estMinutes'], 180)                        # the history day's Mid
        self.assertEqual(ana['minutes'], 570)                           # today's Drinks 2 not yet
        self.assertEqual([d['source'] for d in ana['days']], ['live', 'kept', 'history'])
        self.assertEqual(out['untracked'], [])
        self.assertNotIn('2026-11-01', str(out))                        # day numbers, not the hire date
        self.assertNotIn('birthday', str(out))


    def test_day_one_is_their_first_shift_when_it_came_before_the_hire_date(self):
        # Tim, Dec 2 2026: hired in Our Team as Dec 2, but on the schedule
        # Nov 30 and Dec 1; the page said 0 hours.
        today = '2026-12-02'
        prof = {'w': {'name': 'Wren Hale', 'hireDate': today}}
        set_ups = {k(LUNCH, 'Host 1', day='2026-12-01'): 'Wren Hale'}
        shift = [{'name': 'Wren Hale', 'start': '10:30a', 'end': '1:00p', 'training': True}, {'start': '9:00a'}]
        rosters = {'foh': {'2026-11-30': shift, '2026-12-01': shift, today: shift}}
        out = TH.report(prof, set_ups, rosters, {}, {}, today)
        wren = out['people'][0]
        self.assertEqual(wren['day'], 3)
        self.assertEqual(wren['beforeHire'], 2)
        self.assertEqual(wren['shifts'], 1)                             # Nov 30 had no set up
        self.assertEqual({p['position']: p['minutes'] for p in wren['positions']}, {'Host': 150})
        # Earlier than two weeks before the hire date doesn't count.
        far = {'foh': {'2026-11-10': shift, today: shift}}
        self.assertEqual(TH.report(prof, {}, far, {}, {}, today)['people'][0]['day'], 1)


class TrainingPlan(unittest.TestCase):
    # Tim, Dec 2 2026: one position a week; each new hire their own rotation
    # (the New Hire Journey page), the store's calendar weeks.
    START = TH.datetime(2026, 12, 1).date()          # a Tuesday: Week 1 is Nov 30 - Dec 6
    WHITNEY = ['OMD', 'Host', 'Bagging', 'Drinks 1/3', 'iPOS', 'Drinks 2', 'Strengthen weakest']

    def on(self, n, *pos):
        d = (self.START + TH.timedelta(days=n - 1)).isoformat()
        return {'day': n, 'date': d, 'positions': [{'side': 'foh', 'position': p, 'minutes': m} for p, m in pos]}

    def at(self, n):
        return self.START + TH.timedelta(days=n - 1)

    def test_the_default_plan_and_what_a_week_can_name(self):
        self.assertEqual(TH.DEFAULT_PLAN['foh'], ['OMD', 'Bagging', 'iPOS', 'Drinks 1/3', 'Drinks 2', 'Host', TH.WEAKEST])
        self.assertEqual(TH.DEFAULT_PLAN['boh'], ['Primary', 'Secondary', 'Machines', 'Breader', 'Prep', 'Fries'])
        self.assertNotIn('Drinks', TH.PLAN_CHOICES['foh'])     # Tim: say which Drinks
        self.assertIsNone(TH.clean_plan('foh', ['Drinks']))
        for side, choices in TH.PLAN_CHOICES.items():
            for pos in sum(choices.values(), []):   # every one is a position the hours count toward
                self.assertTrue(any(s == side and p == pos for s, _, p in TH.SLOT_RULES), pos)
        self.assertEqual(TH.clean_plan('foh', self.WHITNEY), self.WHITNEY)
        self.assertIsNone(TH.clean_plan('foh', ['OMD', 'Primary']))            # a kitchen spot on Front
        self.assertIsNone(TH.clean_plan('foh', []))
        self.assertIsNone(TH.clean_plan('foh', ['OMD'] * (TH.MAX_WEEKS + 1)))
        self.assertEqual(TH.plan_key('Alexander  Hernandez.'), 'alexander-hernandez')

    def test_calendar_weeks_count_true_shifts_not_hours(self):
        # Tim, Dec 2 2026: "we are tracking true shifts worked instead of an
        # hour requirement ... A true calendar week".
        days = [self.on(2, ('OMD', 90)), self.on(4, ('OMD', 240), ('Host', 60)),
                self.on(9, ('Bagging', 300)), self.on(16, ('Drinks 2', 30))]
        weeks = TH.week_plan('foh', self.WHITNEY, self.at(17), self.START, days)
        self.assertEqual([w['status'] for w in weeks], ['done', 'behind', 'now', 'next', 'next', 'next', 'next'])
        self.assertEqual([w['shifts'] for w in weeks[:3]], [2, 0, 0])   # Week 2 was Host: none
        self.assertEqual(weeks[0]['minutes'], 330)
        self.assertEqual((weeks[0]['from'], weeks[0]['to']), ('2026-11-30', '2026-12-05'))
        self.assertEqual(weeks[3]['from'], '2026-12-21')
        # Drinks 1/3 and Drinks 2 are their own weeks.
        self.assertEqual(TH.week_plan('foh', ['Drinks 1/3'], self.at(4), self.START, [self.on(2, ('Drinks 2', 60))])[0]['shifts'], 0)
        # Week 2 starts on the Monday, however little they worked.
        self.assertEqual([w['status'] for w in TH.week_plan('foh', self.WHITNEY, self.at(7), self.START, days[:2])][:2],
                         ['done', 'now'])

    def test_the_flex_week_counts_any_shift_until_it_is_picked(self):
        days = [self.on(44, ('Host', 120))]
        wk = TH.week_plan('foh', self.WHITNEY, self.at(47), self.START, days)[6]
        self.assertEqual((wk['position'], wk['flex'], wk['status'], wk['shifts'], wk['pea']), (TH.WEAKEST, True, 'now', 1, None))

    def test_shifts_on_other_positions_show_but_dont_count(self):
        # Tim, Dec 2 2026: a new hire who worked Host in their OMD week showed
        # "0 shifts", which read as not having worked.
        days = [self.on(2, ('Host', 180), ('', 30)), self.on(3, ('Host', 60), ('iPOS', 60))]
        wk = TH.week_plan('foh', self.WHITNEY, self.at(4), self.START, days)[0]
        self.assertEqual((wk['status'], wk['shifts']), ('now', 0))
        self.assertEqual(wk['elsewhere'], [['Host', 2], ['iPOS', 1]])    # "Not on Set Ups" left out
        self.assertEqual(TH.week_plan('foh', self.WHITNEY, self.at(9), self.START, days)[0]['status'], 'behind')
        # Alexander's plan starts on Host: the same shifts count.
        alex = ['Host', 'OMD', 'Drinks 1/3', 'iPOS', 'Bagging', 'Drinks 2', TH.WEAKEST]
        self.assertEqual(TH.week_plan('foh', alex, self.at(4), self.START, days)[0]['shifts'], 2)
        js = read('static', 'js', 'trainee-hours.js')
        self.assertIn('function thElsewhere(w)', js)

    def test_the_pea_under_a_week_is_the_last_one_by_its_end(self):
        # Tim, Dec 2 2026: "where they ended up ... at the end of their week".
        ratings = [('2026-12-02T10:00', 'OMD', 1.6), ('2026-12-06T10:00', 'OMD', 2.9),   # Week 1 ends Dec 6
                   ('2026-12-09T10:00', 'OMD', 2.1), ('2026-12-08T10:00', 'Host', 2.0)]
        days = [self.on(3, ('OMD', 400))]
        weeks = TH.week_plan('foh', self.WHITNEY, self.at(10), self.START, days, ratings)
        self.assertEqual(weeks[0]['pea'], {'score': 2.9, 'tier': 'crushing', 'label': 'Crushing It', 'day': 6})
        self.assertEqual(weeks[1]['pea']['tier'], 'rise')                # Host, this week so far
        self.assertIsNone(weeks[2]['pea'])                                # not started
        self.assertEqual(TH.PEA_TIERS, appmod.pea_mine.TIERS)

    def test_report_carries_the_plan_and_the_side(self):
        today = '2026-12-02'
        prof = {'b': {'name': 'Bo Lin', 'hireDate': '2026-11-20'}}     # a Friday, but no shift until Nov 30
        set_ups = {k(LUNCH, 'Primary', side='boh', day='2026-11-30'): 'Bo Lin'}
        rosters = {'boh': {'2026-11-30': [{'name': 'Bo Lin', 'start': '10:30a', 'end': '2:00p'}]}}
        ratings = {'Bo Lin': [('2026-12-01T12:00', 'Primary', 1.5)]}
        out = TH.report(prof, set_ups, rosters, {}, {}, today, ratings_of=lambda n: ratings.get(n, []))
        bo = out['people'][0]
        # Week 1 is the week of the first shift (Nov 30), not the hire date's.
        self.assertEqual((bo['side'], bo['week'], bo['behind'], bo['ownPlan']), ('boh', 1, 0, False))
        self.assertEqual((bo['plan'][0]['position'], bo['plan'][0]['from'], bo['plan'][0]['shifts']),
                         ('Primary', '2026-11-30', 1))
        self.assertEqual(bo['plan'][0]['pea']['score'], 1.5)
        self.assertEqual(bo['plan'][0]['pea']['day'], 2)                    # by Day 1, the first shift
        self.assertEqual(out['plan']['positions'], TH.DEFAULT_PLAN)

    def test_week_one_is_the_week_of_the_first_shift(self):
        # Dec 4 2026: the December class was hired Tue Nov 24 (orientation, no
        # shifts) and first worked Mon Nov 30. Week 1 counted from Nov 23 came
        # up empty and missed, and Dec 1-4 was judged against Week 2's position
        # while each of them worked Week 1's (Whitney on OMD).
        today = '2026-12-04'
        prof = {'w': {'name': 'Whitney Hendrix', 'hireDate': '2026-11-24'}}
        days = ['2026-12-01', '2026-12-02']
        set_ups = {k(LUNCH, 'OMD 2', day=d): 'Whitney Hendrix' for d in days}
        rosters = {'foh': {d: [{'name': 'Whitney Hendrix', 'start': '10:30a', 'end': '1:00p'}]
                           for d in ['2026-11-30'] + days + ['2026-12-04']}}
        plans = {'w': {'name': 'Whitney Hendrix', 'side': 'foh', 'weeks': self.WHITNEY}}
        w = TH.report(prof, set_ups, rosters, {}, {}, today, plans=plans)['people'][0]
        self.assertEqual((w['day'], w['afterHire']), (5, 6))                 # Day 1 is the first shift (Dec 17 2026)
        self.assertEqual((w['week'], w['behind']), (1, 0))
        wk1 = w['plan'][0]
        self.assertEqual((wk1['position'], wk1['from'], wk1['status'], wk1['shifts']), ('OMD', '2026-11-30', 'now', 2))
        ahead = TH.plans_ahead([w], today)[0]['weeks'][0]                   # Set Ups says the same
        self.assertEqual((ahead['position'], ahead['from']), ('OMD', '2026-11-30'))
        # Nothing on the schedule yet: Week 1 is the hire date's week.
        self.assertEqual(TH.plan_start(TH.datetime(2026, 11, 24).date(), [], [], []).isoformat(), '2026-11-24')
        # A shift swap off the roster isn't a shift; a call-in is.
        hired = TH.datetime(2026, 11, 24).date()
        self.assertEqual(TH.plan_start(hired, [], ['2026-12-07'], [('2026-11-25', 'swap')]).isoformat(), '2026-12-07')
        self.assertEqual(TH.plan_start(hired, [], ['2026-12-07'], [('2026-11-25', 'callin')]).isoformat(), '2026-11-25')

    def test_a_persons_own_plan_wins(self):
        # The New Hire Journey page: Alexander H. starts on Host.
        today = '2026-12-03'
        prof = {'a': {'name': 'Alex Hernandez', 'hireDate': '2026-12-01'}}
        set_ups = {k(LUNCH, 'Host 1', day='2026-12-01'): 'Alexander Hernandez'}
        rosters = {'foh': {'2026-12-01': [{'name': 'Alexander Hernandez', 'start': '10:30a', 'end': '2:00p'}]}}
        plans = {'alexander-hernandez': {'name': 'Alexander Hernandez', 'side': 'foh',
                                         'weeks': ['Host', 'OMD', 'Drinks 1/3', 'iPOS', 'Bagging', 'Drinks 2', TH.WEAKEST]},
                 'bad': {'name': 'Alex Hernandez', 'side': 'foh', 'weeks': ['Primary']}}   # not a Front choice
        alex = TH.report(prof, set_ups, rosters, {}, {}, today, plans=plans)['people'][0]
        self.assertTrue(alex['ownPlan'])
        self.assertEqual([w['position'] for w in alex['plan']][:2], ['Host', 'OMD'])
        self.assertEqual(alex['plan'][0]['shifts'], 1)

    def test_a_week_counts_the_shifts_they_were_scheduled_for(self):
        # Tim, Dec 2 2026: "utilize the hotschedules roster to better determine
        # the number of shifts they should work ... If they're ever marked as a
        # call-in ... or if they aren't put on a set up".
        today = '2026-12-03'                                   # Day 3 of Week 1
        prof = {'a': {'name': 'Ana Ruiz', 'hireDate': '2026-12-01'}}
        shift = [{'name': 'Ana Ruiz', 'start': '10:30a', 'end': '1:00p'}]
        set_ups = {k(LUNCH, 'OMD', day='2026-12-01'): 'Ana Ruiz',
                   k(LUNCH, 'OMD', day='2026-12-02'): 'Ben Cole'}    # Dec 2: Ana on the schedule, no spot
        rosters = {'foh': {'2026-12-01': shift, '2026-12-02': shift, today: shift,
                           '2026-12-05': shift, '2026-12-09': shift}}   # Dec 9 is Week 2
        off = [{'date': '2026-12-04', 'name': 'ana ruiz', 'reason': 'callin'},
               {'date': '2026-12-06', 'name': 'Ana Ruiz', 'reason': 'swap'},        # not held against her
               {'date': '2026-12-07', 'name': 'Ben Cole', 'reason': 'noshow'}]      # someone else
        wk1, wk2 = TH.report(prof, set_ups, rosters, {}, {}, today, off=off)['people'][0]['plan'][:2]
        self.assertEqual((wk1['shifts'], wk1['notPlaced'], wk1['toCome']), (1, 1, 2))   # today and Dec 5
        self.assertEqual(wk1['missed'], [['called in', 1]])
        self.assertEqual(wk1['scheduled'], 5)                  # 2 worked + 1 called in + 2 to come
        self.assertEqual((wk2['scheduled'], wk2['toCome']), (1, 1))
        # Without the Off the roster records the board still draws.
        self.assertEqual(TH.report(prof, set_ups, rosters, {}, {}, today)['people'][0]['plan'][0]['scheduled'], 4)
        self.assertIn("app.extensions.get('roster_off_store')", read('app.py'))

    def test_pea_mine_gives_one_persons_ratings_oldest_first(self):
        pea = {'peaRatings': {'names': ['Ana Ruiz', 'Gus Hale'], 'positions': ['OMD', 'Host'],
                              'rows': [['2026-11-09T10:00', 0, 1, 0, 1, 0, 0, 0, 0, 0, 2.5],
                                       ['2026-11-03T10:00', 0, 1, 0, 0, 0, 0, 0, 0, 0, 2.0],
                                       ['2026-11-04T10:00', 1, 0, 0, 0, 0, 0, 0, 0, 0, 3.0]]}}
        self.assertEqual(appmod.pea_mine.ratings_for(pea, 'Ana Ruiz'),
                         [('2026-11-03T10:00', 'OMD', 2.0), ('2026-11-09T10:00', 'Host', 2.5)])


    def test_a_short_first_name_in_our_team_finds_the_schedules_full_one(self):
        # Tim, Dec 2 2026: still 0 after the first-shift fix.
        today = '2026-12-02'
        prof = {'a': {'name': 'Alex Hernandez', 'hireDate': today}, 'z': {'name': 'Zed Quill', 'hireDate': today}}
        set_ups = {k(LUNCH, 'Host 1', day='2026-12-01'): 'Alexander Hernandez'}
        shift = [{'name': 'Alexander Hernandez', 'start': '10:30a', 'end': '1:00p', 'training': True}]
        rosters = {'foh': {'2026-12-01': shift, today: shift}}
        out = TH.report(prof, set_ups, rosters, {}, {}, today)
        alex, = out['people']
        self.assertEqual((alex['name'], alex['day'], alex['minutes'], alex['unseen']), ('Alex Hernandez', 2, 150, False))
        # Zed isn't on the schedule under that name: Starting soon, no shift yet.
        self.assertEqual(out['starting'], [{'name': 'Zed Quill', 'firstShift': None}])
        self.assertEqual(out['untracked'], [])
        self.assertFalse(TH._same('Al Hernandez', 'Alexander Hernandez'))   # three letters at least
        self.assertFalse(TH._same('Alex Ruiz', 'Alexander Hernandez'))


    def test_in_training_with_no_hire_date_starts_from_their_first_shift(self):
        # Tim, Dec 2 2026: four new hires had no hire date and showed 0.
        today = '2026-12-02'
        set_ups = {k(LUNCH, 'Host 1', day='2026-12-01'): 'Jo Park'}
        shift = [{'name': 'Jo Park', 'start': '10:30a', 'end': '1:00p', 'training': True}]
        rosters = {'foh': {'2026-11-30': shift, '2026-12-01': shift, today: shift}}
        out = TH.report({}, set_ups, rosters, {}, {}, today)
        jo = out['people'][0]
        self.assertEqual((jo['name'], jo['day'], jo['minutes'], jo['noHireDate']), ('Jo Park', 3, 150, True))
        self.assertEqual(out['untracked'], [])
        # With a hire date in Our Team Day 1 is still their first shift.
        prof = {'j': {'name': 'Jo Park', 'hireDate': '2026-11-01'}}
        jo = TH.report(prof, set_ups, rosters, {}, {}, today)['people'][0]
        self.assertEqual((jo['day'], jo['noHireDate'], jo['afterHire']), (3, False, 29))


class FirstDayInTheRestaurant(unittest.TestCase):
    """Day 1 is the first shift, not the hire date (Tim, Dec 17 2026: "hire
    date could be when they're first onboarded, a week before they actually
    start in the restaurant, and that influences our training schedule").
    Names are made up."""
    TODAY = '2026-12-17'

    def test_hired_a_week_early_counts_from_the_first_shift(self):
        prof = {'s': {'name': 'Sam Reyes', 'hireDate': '2026-12-08'}}
        shift = [{'name': 'Sam Reyes', 'start': '10:30a', 'end': '1:00p'}]
        rosters = {'foh': {'2026-12-15': shift, '2026-12-16': shift, self.TODAY: shift}}
        sam = TH.report(prof, {}, rosters, {}, {}, self.TODAY)['people'][0]
        self.assertEqual((sam['day'], sam['afterHire'], sam['beforeHire']), (3, 7, 0))
        self.assertEqual(sam['plan'][0]['from'], '2026-12-14')            # Week 1 is the first shift's week

    def test_starting_soon_until_the_first_shift(self):
        prof = {'m': {'name': 'Mia Lowe', 'hireDate': '2026-12-15'},
                'r': {'name': 'Ray Dunn', 'hireDate': '2026-12-16'},
                'g': {'name': 'Gus Hale', 'hireDate': '2025-03-01'},      # long with us
                'f': {'name': 'Fay Orr', 'hireDate': '2026-10-20'}}       # hired two months ago, never on
        rosters = {'boh': {'2026-12-19': [{'name': 'Mia Lowe', 'start': '6:00a', 'end': '2:00p'}]}}
        out = TH.report(prof, {}, rosters, {}, {}, self.TODAY)
        self.assertEqual(out['people'], [])
        self.assertEqual(out['starting'], [{'name': 'Mia Lowe', 'firstShift': '2026-12-19'},
                                           {'name': 'Ray Dunn', 'firstShift': None}])
        self.assertNotIn('2026-12-15', str(out))                          # never the hire date
        self.assertEqual(out['untracked'], [])

    def test_the_page_lists_starting_soon(self):
        js = read('static', 'js', 'trainee-hours.js')
        self.assertIn('thData.starting', js)
        self.assertIn('Starting soon', js)


class PeaEachShift(unittest.TestCase):
    """A PEA for every shift (Tim, Dec 3 2026: "verify if a pea was completed
    for their corresponding shifts and track which days are missing PEA
    submissions"). Names are made up."""
    TODAY = '2026-12-04'

    def setup(self):
        prof = {'m': {'name': 'Mara Ortiz', 'hireDate': '2026-12-01'}}
        set_ups = {k(LUNCH, 'OMD', day='2026-12-01'): 'Mara Ortiz',
                   k(LUNCH, 'Host 1', day='2026-12-02'): 'Mara Ortiz',
                   k(CLOSE, 'Drinks 1', day='2026-12-03'): 'Mara Ortiz',
                   k(LUNCH, 'Host 1', day=self.TODAY): 'Mara Ortiz'}
        shift = lambda a, b: [{'name': 'Mara Ortiz', 'start': a, 'end': b}]
        rosters = {'foh': {'2026-12-01': shift('10:30a', '1:00p'), '2026-12-02': shift('10:30a', '1:00p'),
                           '2026-12-03': shift('8:00p', '10:30p'), self.TODAY: shift('10:30a', '1:00p')}}
        return prof, set_ups, rosters

    def test_a_shift_day_has_its_pea_when_one_is_dated_that_day(self):
        prof, set_ups, rosters = self.setup()
        ratings = [('2026-12-01T12:15', 'OMD', 1.8, 'Rae Lund'),
                   ('2026-12-04T00:40', 'Drinks 1/3', 2.0, 'Kit Moss'),    # the close the night before
                   ('2026-12-04T11:00', 'Host', 2.2, 'Rae Lund')]          # today: not over yet
        seen = []
        def pea_of(name):
            seen.append(name)
            return {'name': 'Mara Ortiz', 'ratings': ratings}
        out = TH.report(prof, set_ups, rosters, {}, {}, self.TODAY, pea_of=pea_of, pea_source='levelset')
        mara = out['people'][0]
        self.assertEqual(seen, ['Mara Ortiz'])
        self.assertEqual(out['peaSource'], 'levelset')
        self.assertEqual([(x['day'], x['date'], x['worked'], [p['position'] for p in x['peas']]) for x in mara['peaShifts']],
                         [(3, '2026-12-03', ['Drinks 1/3'], ['Drinks 1/3']),
                          (2, '2026-12-02', ['Host'], []),
                          (1, '2026-12-01', ['OMD'], ['OMD'])])
        self.assertEqual(mara['peaShifts'][2]['peas'][0], {'position': 'OMD', 'by': 'Rae Lund', 'at': '12:15',
                                                         'score': 1.8, 'tier': 'rise', 'label': 'On the Rise'})
        self.assertEqual(mara['peaMissing'], 1)
        self.assertEqual(mara['plan'][0]['pea']['score'], 1.8)      # the plan's PEA reads the same ratings

    def test_every_pea_received_since_day_one_is_counted(self):
        # Tim, Dec 18 2026: "track how many PEAs total they have received".
        prof, set_ups, rosters = self.setup()
        ratings = [('2026-11-20T12:00', 'OMD', 1.5, 'Rae Lund'),           # before Day 1: not theirs as a new hire
                   ('2026-12-01T12:15', 'OMD', 1.8, 'Rae Lund'),
                   ('2026-12-01T12:40', 'OMD', 2.0, 'Kit Moss'),           # two on one shift count twice
                   ('2026-12-04T00:40', 'Drinks 1/3', 2.0, 'Kit Moss'),
                   ('2026-12-04T11:00', 'Host', 2.2, 'Rae Lund')]          # today's counts too
        out = TH.report(prof, set_ups, rosters, {}, {}, self.TODAY,
                        pea_of=lambda n: {'name': 'Mara Ortiz', 'ratings': ratings}, pea_source='levelset')
        mara = out['people'][0]
        self.assertEqual(mara['peaReceived'], {'total': 4, 'positions': [['OMD', 2], ['Drinks 1/3', 1], ['Host', 1]]})
        self.assertEqual(TH.pea_received([], '2026-12-01'), {'total': 0, 'positions': []})

    def test_any_position_counts_and_a_rating_before_4am_is_the_night_before(self):
        self.assertEqual(TH.pea_day('2026-12-04T03:59'), '2026-12-03')
        self.assertEqual(TH.pea_day('2026-12-04T04:00'), '2026-12-04')
        self.assertEqual(TH.pea_day('2026-12-04'), '2026-12-04')
        self.assertIsNone(TH.pea_day('soon'))
        days = [{'day': 1, 'date': '2026-12-01', 'positions': [{'position': 'OMD', 'side': 'foh'}]}]
        got = TH.pea_shifts(days, [('2026-12-01T15:00', 'Host', 2.0)])       # no rater on an old row
        self.assertEqual(got[0]['peas'], [{'position': 'Host', 'by': '', 'at': '15:00',
                                            'score': 2.0, 'tier': 'rise', 'label': 'On the Rise'}])

    def test_each_pea_carries_its_score_tier_and_note_when_handed_one(self):
        # Tim, Dec 17 2026: "attach the score and notes from the PEA".
        days = [{'day': 1, 'date': '2026-12-01', 'positions': [{'position': 'OMD', 'side': 'foh'}]}]
        got = TH.pea_shifts(days, [('2026-12-01T12:00', 'OMD', 2.75, 'Rae Lund', 'Greeted every car.'),
                                   ('2026-12-01T15:00', 'Host', 1.2, 'Kit Moss', '')])
        omd, host = got[0]['peas']
        self.assertEqual((omd['score'], omd['tier'], omd['note']), (2.75, 'crushing', 'Greeted every car.'))
        self.assertEqual((host['tier'], 'note' in host), ('notyet', False))      # no note, no key

    def test_no_levelset_name_shows_every_shift_without_one(self):
        prof, set_ups, rosters = self.setup()
        out = TH.report(prof, set_ups, rosters, {}, {}, self.TODAY,
                        pea_of=lambda n: {'name': None, 'ratings': []}, pea_source='saved')
        mara = out['people'][0]
        self.assertEqual((mara['peaMissing'], mara['peaName'], out['peaSource']), (3, None, 'saved'))
        self.assertEqual(mara['peaSkipped'], [])

    def test_without_pea_of_nothing_is_claimed(self):
        prof, set_ups, rosters = self.setup()
        out = TH.report(prof, set_ups, rosters, {}, {}, self.TODAY)
        self.assertNotIn('peaShifts', out['people'][0])
        self.assertIsNone(out['peaSource'])

    def test_a_day_only_on_the_schedule_or_off_the_roster_is_not_counted(self):
        # Tim, Dec 3 2026: "its considering monday and tuesday as missing
        # PEAs, but he didnt work those days". The class's first Monday was on
        # the roster with no spot on Set Ups. Names are made up.
        today = '2026-12-04'
        prof = {'d': {'name': 'Dev Arden', 'hireDate': '2026-12-01'}}
        shift = [{'name': 'Dev Arden', 'start': '5:00p', 'end': '8:00p', 'training': True}]
        dinner = 'Dinner (5:00-8:00)'
        rosters = {'foh': {'2026-11-30': shift, '2026-12-01': shift, '2026-12-02': shift, '2026-12-03': shift}}
        set_ups = {k(dinner, 'Host 1', day='2026-11-30'): 'Kit Moss',     # someone else that Monday
                   k(dinner, 'Host 1', day='2026-12-01'): 'Dev Arden',
                   k(dinner, 'Host 1', day='2026-12-02'): 'Dev Arden',
                   k(dinner, 'Host 1', day='2026-12-03'): 'Dev Arden'}
        off = [{'name': 'Dev Arden', 'date': '2026-12-01', 'reason': 'noshow'}]
        ratings = [('2026-12-03T19:00', 'Host', 2.0, 'Rae Lund')]
        out = TH.report(prof, set_ups, rosters, {}, {}, today, off=off,
                        pea_of=lambda n: {'name': n, 'ratings': ratings}, pea_source='levelset')
        dev = out['people'][0]
        self.assertEqual([(x['date'], bool(x['peas'])) for x in dev['peaShifts']],
                         [('2026-12-03', True), ('2026-12-02', False)])
        self.assertEqual(dev['peaMissing'], 1)
        self.assertEqual([(x['date'], x['skip']) for x in dev['peaSkipped']],
                         [('2026-12-01', 'off'), ('2026-11-30', 'nospot')])
        # A PEA that day says they were there: it counts.
        ratings.append(('2026-11-30T18:00', 'Host', 1.9, 'Rae Lund'))
        dev = TH.report(prof, set_ups, rosters, {}, {}, today, off=off,
                        pea_of=lambda n: {'name': n, 'ratings': ratings}, pea_source='levelset')['people'][0]
        self.assertEqual([x['date'] for x in dev['peaShifts']], ['2026-12-03', '2026-12-02', '2026-11-30'])

    def test_pea_mine_gives_the_rater_when_asked(self):
        pea = {'peaRatings': {'names': ['Ana Ruiz', 'Gus Hale'], 'positions': ['OMD'],
                              'rows': [['2026-11-03T10:00', 0, 0, 1, 0, 0, 0, 0, 0, 0, 2.0]]}}
        self.assertEqual(appmod.pea_mine.ratings_for(pea, 'Ana Ruiz', with_rater=True),
                         [('2026-11-03T10:00', 'OMD', 2.0, 'Gus Hale')])

    def test_the_server_reads_levelset_and_matches_one_person_only(self):
        live = [{'at': '2026-12-01T12:00', 'employee': 'Mara Ortiz', 'leader': 'Rae Lund', 'position': 'OMD', 'overall': 2.0},
                {'at': '2026-12-01T12:00', 'employee': 'Mara Ortiz-Vega', 'leader': 'Rae Lund', 'position': 'Host', 'overall': 2.0},
                {'at': '2026-12-02T12:00', 'employee': 'Lena Brooks', 'leader': 'Mara Ortiz', 'position': 'OMD', 'overall': 3.0}]
        with mock.patch.object(appmod.levelset_sync, 'configured_token', return_value='t'), \
             mock.patch.object(appmod, '_pea_board_ratings', return_value=(live, 0, None)):
            pea_of, source = appmod._new_hire_peas({})
        self.assertEqual(source, 'levelset')
        # The exact name wins over a close one; a PEA Mara gave is never hers.
        self.assertEqual(pea_of('Mara Ortiz'), {'name': 'Mara Ortiz', 'ratings': [('2026-12-01T12:00', 'OMD', 2.0, 'Rae Lund')]})
        # Two close matches and no exact one: nobody, rather than a guess.
        self.assertEqual(pea_of('Mara O'), {'name': None, 'ratings': []})
        # A link made in Name Matching wins.
        with mock.patch.object(appmod.levelset_sync, 'configured_token', return_value='t'), \
             mock.patch.object(appmod, '_pea_board_ratings', return_value=(live, 0, None)):
            pea_of, _ = appmod._new_hire_peas({'peaNameAliases': {'mara o': 'Mara Ortiz-Vega'}})
        self.assertEqual(pea_of('Mara O')['name'], 'Mara Ortiz-Vega')

    def test_the_raters_note_goes_on_its_pea_for_a_reader_never_their_own(self):
        # Tim, Dec 17 2026: "attach the score and notes from the PEA".
        live = [{'at': '2026-12-01T12:00', 'employee': 'Mara Ortiz', 'leader': 'Rae Lund', 'position': 'OMD',
                 'overall': 2.0, 'criteria': [2, 2, 2, 2, 2]},
                {'at': '2026-12-02T12:00', 'employee': 'Mara Ortiz', 'leader': 'Kit Moss', 'position': 'Host',
                 'overall': 3.0, 'criteria': [3, 3, 3, 3, 3]}]
        notes = [{'at': '2026-12-01T12:00', 'employee': 'Mara Ortiz', 'position': 'OMD', 'leader': 'Rae Lund',
                  'text': 'Read the screen before every car.'}]
        with mock.patch.object(appmod.levelset_sync, 'configured_token', return_value='t'), \
             mock.patch.object(appmod, '_pea_board_ratings', return_value=(live, 0, None)):
            got = appmod._new_hire_peas({}, notes=notes, reader='Rae Lund')[0]('Mara Ortiz')['ratings']
            self.assertEqual(got, [('2026-12-01T12:00', 'OMD', 2.0, 'Rae Lund', 'Read the screen before every car.'),
                                   ('2026-12-02T12:00', 'Host', 3.0, 'Kit Moss', '')])
            # Never the notes about the one reading.
            own = appmod._new_hire_peas({}, notes=notes, reader='Mara Ortiz')[0]('Mara Ortiz')['ratings']
            self.assertEqual([len(r) for r in own], [4, 4])
            # No notes handed in (not a reader): as before.
            self.assertEqual(len(appmod._new_hire_peas({})[0]('Mara Ortiz')['ratings'][0]), 4)

    def test_the_route_hands_notes_only_to_those_who_read_them(self):
        src = read('app.py')
        route = src[src.index("def new_hire_hours"):src.index("@app.route('/api/newhires/plan'")]
        self.assertIn('reads = _pea_reads_notes(me)', route)
        self.assertIn("out['peaNotes'] = bool(reads)", route)
        js = read('static', 'js', 'trainee-hours.js')
        for bit in ('thPeaNoteHtml(e.note)', 'th-pea is-${thEsc(e.tier)}', 'TH_NOTE_FOLD'):
            self.assertIn(bit, js)

    def test_a_row_a_new_hire_and_a_find_box(self):
        # Tim, Dec 17 2026: "make each team member a dropdown ... a search for team member".
        js = read('static', 'js', 'trainee-hours.js')
        for bit in ('data-th-toggle', 'aria-expanded="${open}"', 'data-th-find', 'thApplyFind()', "'No new hire named", 'thRowLine(p)'):
            self.assertIn(bit.strip("'"), js)
        self.assertIn('=== 1', js[js.index('const thIsOpen'):js.index('const thFold')])   # one new hire opens by itself

    def test_levelset_down_falls_back_to_the_last_sync(self):
        pea = {'peaRatings': {'names': ['Mara Ortiz', 'Rae Lund'], 'positions': ['OMD'],
                              'rows': [['2026-12-01T12:00', 0, 0, 1, 0, 0, 0, 0, 0, 0, 2.0]]}}
        with mock.patch.object(appmod.levelset_sync, 'configured_token', return_value='t'), \
             mock.patch.object(appmod, '_pea_board_ratings', return_value=(None, 0, 'down')):
            pea_of, source = appmod._new_hire_peas(pea)
            self.assertEqual(source, 'saved')
            self.assertEqual(pea_of('Mara Ortiz')['ratings'], [('2026-12-01T12:00', 'OMD', 2.0, 'Rae Lund')])
            self.assertEqual(appmod._new_hire_peas({})[1], None)

    def test_the_page_draws_it(self):
        js = read('static', 'js', 'trainee-hours.js')
        for bit in ('thPeaShiftsHtml(p)', 'thPeaMissLine(p)', 'thPeaSkippedHtml(p)', 'without a PEA', 'Name matching', "peaSource === 'saved'"):
            self.assertIn(bit, js)
        pf = read('static', 'js', 'profiles.js')
        self.assertIn('pfFull() || pfTalent() ? pfNewHirePeaHtml(d)', pf)


class TrainerOnTheDay(unittest.TestCase):
    """Who was training a new hire on a day with no PEA (Tim, Dec 6 2026:
    "which trainer missed submitting a pea"): Set Ups' pairing, the day's
    pick first, else the standing trainer when both worked that side. Kept
    for good, since Set Ups' day picks go after two weeks. Names made up."""
    TODAY = '2026-12-04'

    def setUp(self):
        # The standing trainer is off for now (Dec 17 2026); checked here as it comes back.
        p = mock.patch.object(TH, 'STANDING_TRAINER', True)
        p.start(); self.addCleanup(p.stop)

    def rows(self, *names, side='foh'):
        return [[n, side, 'OMD', 120, 0] for n in names]

    def test_the_days_pick_wins_over_the_standing_trainer(self):
        pairs = {'std||mara ortiz': 'Rae Lund', 'foh||2026-12-02||mara ortiz': 'Kit Moss'}
        self.assertEqual(TH.day_trainers(pairs, self.rows('Mara Ortiz', 'Rae Lund', 'Kit Moss'), '2026-12-02'),
                         [['Mara Ortiz', 'foh', 'Kit Moss']])

    def test_the_standing_trainer_only_when_they_worked_that_side_that_day(self):
        pairs = {'std||mara ortiz': 'Rae Lund'}
        self.assertEqual(TH.day_trainers(pairs, self.rows('Mara Ortiz', 'Rae Lund'), '2026-12-01'),
                         [['Mara Ortiz', 'foh', 'Rae Lund']])
        self.assertEqual(TH.day_trainers(pairs, self.rows('Mara Ortiz'), '2026-12-01'), [])
        self.assertEqual(TH.day_trainers(pairs, self.rows('Mara Ortiz') + self.rows('Rae Lund', side='boh'), '2026-12-01'), [])

    def test_nobody_that_day_is_kept_as_nobody(self):
        pairs = {'std||mara ortiz': 'Rae Lund', 'foh||2026-12-02||mara ortiz': ''}
        got = TH.day_trainers(pairs, self.rows('Mara Ortiz', 'Rae Lund'), '2026-12-02')
        self.assertEqual(got, [['Mara Ortiz', 'foh', '']])
        self.assertEqual(TH.trainers_on('Mara Ortiz', '2026-12-02', [], {}, {'2026-12-02': {'day': '2026-12-02', 'pairs': got}}), [])

    def test_a_kept_day_wins_over_todays_pairing(self):
        kept = {'2026-11-20': {'day': '2026-11-20', 'pairs': [['Mara Ortiz', 'foh', 'Kit Moss']]}}
        pairs = {'std||mara ortiz': 'Rae Lund'}
        self.assertEqual(TH.trainers_on('Mara Ortiz', '2026-11-20', self.rows('Mara Ortiz', 'Rae Lund'), pairs, kept), ['Kit Moss'])
        self.assertEqual(TH.trainers_on('Mara Ortiz', '2026-11-21', self.rows('Mara Ortiz', 'Rae Lund'), pairs, kept), ['Rae Lund'])

    def test_finished_held_days_are_written_once_and_again_when_they_change(self):
        set_ups = {k(LUNCH, 'OMD', day='2026-12-02'): 'Mara Ortiz', k(LUNCH, 'Host 1', day='2026-12-02'): 'Rae Lund',
                   k(LUNCH, 'OMD', day=self.TODAY): 'Mara Ortiz'}
        pairs = {'std||mara ortiz': 'Rae Lund'}
        todo = TH.trainers_plan(pairs, set_ups, {}, self.TODAY, {})
        self.assertEqual(todo, {'2026-12-02': {'day': '2026-12-02', 'pairs': [['Mara Ortiz', 'foh', 'Rae Lund']]}})
        self.assertEqual(TH.trainers_plan(pairs, set_ups, {}, self.TODAY, todo), {})
        self.assertIn('2026-12-02', TH.trainers_plan({}, set_ups, {}, self.TODAY, todo))

    def test_each_shift_in_the_report_says_who_was_training(self):
        prof = {'m': {'name': 'Mara Ortiz', 'hireDate': '2026-12-01'}}
        set_ups = {k(LUNCH, 'OMD', day='2026-12-01'): 'Mara Ortiz', k(LUNCH, 'Host 1', day='2026-12-01'): 'Rae Lund',
                   k(LUNCH, 'OMD', day='2026-12-02'): 'Mara Ortiz'}
        pairs = {'std||mara ortiz': 'Rae Lund'}
        out = TH.report(prof, set_ups, {}, {}, {}, self.TODAY, pea_of=lambda n: {'name': n, 'ratings': []},
                        pea_source='levelset', pairs=pairs, kept_trainers={})
        got = {x['date']: x['trainers'] for x in out['people'][0]['peaShifts']}
        self.assertEqual(got, {'2026-12-01': ['Rae Lund'], '2026-12-02': []})

    def test_upkeep_keeps_the_trainers_beside_the_hours(self):
        src = read('app.py')
        up = src[src.index('def _trainee_hours_upkeep'):src.index('def _new_hire_peas')]
        self.assertIn('trainee_hours.trainers_plan(_train_pairs()', up)
        self.assertIn("db.reference(f'{trainee_hours.TRAINERS_PATH}/{day}').set(rec)", up)
        self.assertIn('pairs=_train_pairs(), kept_trainers=kept_trainers', src)


class Route(unittest.TestCase):
    def setUp(self):
        appmod.app.config['TESTING'] = True
        self.client = appmod.app.test_client()

    def test_directors_and_the_admin_team_only(self):
        r = self.client.get('/api/newhires/hours')
        self.assertEqual(r.status_code, 403)
        with self.client.session_transaction() as s:
            s['user'] = {'name': 'Lia Park', 'role': 'lead'}
        self.assertEqual(self.client.get('/api/newhires/hours').status_code, 403)

    def test_a_director_gets_the_report(self):
        with self.client.session_transaction() as s:
            s['manager'] = True
        ref = mock.MagicMock()
        ref.get.return_value = {'ana': {'name': 'Ana Ruiz', 'hireDate': appmod._turnover_today()}}
        with mock.patch.object(appmod, '_ensure_cache', return_value=True), \
             mock.patch.object(appmod, '_trainee_hours_kept', return_value={}), \
             mock.patch.object(appmod, '_trainee_plans', return_value={}), \
             mock.patch.object(appmod, '_trainee_trainers_kept', return_value={}), \
             mock.patch.object(appmod.db, 'reference', return_value=ref):
            r = self.client.get('/api/newhires/hours')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()['people'], [])                       # hired today, no shift yet
        self.assertEqual(r.get_json()['starting'], [{'name': 'Ana Ruiz', 'firstShift': None}])

    def test_a_plan_is_set_by_those_who_see_the_page(self):
        body = {'name': 'Whitney Hall', 'side': 'foh', 'weeks': ['OMD', 'Host', 'Bagging', 'Drinks 1/3', 'iPOS', 'Drinks 2', TH.WEAKEST]}
        self.assertEqual(self.client.post('/api/newhires/plan', json=body).status_code, 403)
        with self.client.session_transaction() as s:
            s['manager'] = True
        ref, plans = mock.MagicMock(), {}
        with mock.patch.object(appmod, '_trainee_plans', return_value=plans), \
             mock.patch.object(appmod.db, 'reference', return_value=ref) as at:
            self.assertEqual(self.client.post('/api/newhires/plan', json=body).status_code, 200)
            at.assert_called_with('training/plans/whitney-hall')
            self.assertEqual(plans['whitney-hall']['weeks'][1], 'Host')
            bad = dict(body, weeks=['OMD', 'Fries'])
            self.assertEqual(self.client.post('/api/newhires/plan', json=bad).status_code, 400)
            self.assertEqual(self.client.post('/api/newhires/plan', json={'name': 'Whitney Hall', 'reset': True}).status_code, 200)
            ref.delete.assert_called_once()
            self.assertNotIn('whitney-hall', plans)

    def test_upkeep_runs_beside_the_lists_and_never_holds_them_up(self):
        src = read('app.py')
        run = src[src.index('def _lists_upkeep_if_due'):src.index("@app.route('/api/lists/tally')")]
        self.assertIn('_trainee_hours_upkeep(today)', run)
        self.assertLess(run.index('_lists_upkeep(today)'), run.index('_trainee_hours_upkeep(today)'))


class Page(unittest.TestCase):
    def test_the_peas_tile_opens_the_days(self):
        # Tim, Dec 6 2026: "click on that little card and see a visual".
        js, css = read('static', 'js', 'trainee-hours.js'), read('static', 'css', 'trainee-hours.css')
        self.assertIn('class="th-stat is-tap', js)
        self.assertIn('data-th-peas="${thEsc(p.name)}"', js)
        self.assertIn("el.className = 'overlay ro-overlay th-ps-overlay';", js)       # the hub's sheet
        self.assertIn("'No trainer paired on Set Ups'", js)
        for c in ('.th-cal-d.is-pea', '.th-cal-d.is-miss', '.th-cal-d.is-skip', '.th-ps-trainers'):
            self.assertIn(c, css)
        self.assertNotRegex(css[css.index('The PEAs tile opens'):], r'#[0-9a-fA-F]{3,6}\b')   # tokens only

    def test_a_missed_pea_keeps_the_tile_in_the_others_shade(self):
        # Tim, Dec 9 2026: "I don't like it being red if we miss a single submission".
        js = read('static', 'js', 'trainee-hours.js')
        tile = js[js.index('tiles.push(`<button type="button" class="th-stat is-tap'):]
        tile = tile[:tile.index('</button>')]
        self.assertNotIn('is-bad', tile)
        self.assertIn("${p.peaMissing ? '' : ' is-good'}", tile)

    def test_the_tile_leads_with_every_pea_received(self):
        js = read('static', 'js', 'trainee-hours.js')
        tile = js[js.index('tiles.push(`<button type="button" class="th-stat is-tap'):]
        tile = tile[:tile.index('</button>')]
        self.assertIn('<span class="th-stat-k">PEAs</span><b>${got}<small> received</small></b>', tile)
        self.assertIn('${thPeaGotHtml(p)}', js)                       # by position on the sheet
        self.assertIn("${thPlural(thPeaGot(p), 'PEA')} received`", js)  # and on the shut row

    def test_wired_like_our_team(self):
        nav, bn = read('static', 'js', 'navigation.js'), read('static', 'js', 'bottom-nav.js')
        self.assertIn("if(view === 'newhires' && !(typeof hcTalentFull === 'function' && hcTalentFull())) view = 'home';", nav)
        self.assertIn("case 'newhires': return typeof hcTalentFull === 'function' && hcTalentFull();", bn)
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="newhiresView"', html)
        self.assertIn('/static/js/trainee-hours.js', html)

    def test_it_lives_under_talent(self):
        # Tim, Dec 2 2026: "an entire category dedicated to it".
        bn = read('static', 'js', 'bottom-nav.js')
        self.assertIn("{key: 'talent', label: 'Talent', es: 'Talento'}", bn)
        self.assertIn("newhires: {label: 'New Hires', es: 'Nuevos', group: 'talent'", bn)
        self.assertIn("pea: {label: 'PEAs', es: 'Evaluaciones PEA', group: 'talent'", bn)
        self.assertIn("case 'talent': return Object.keys(PAGES).some(v => v !== 'talent' && PAGES[v].group === 'talent' && can(v));", bn)
        self.assertIn("if(view === 'talent' && typeof window.bnavCan === 'function' && !window.bnavCan('talent')) view = 'home';", read('static', 'js', 'navigation.js'))
        pl = read('static', 'js', 'page-links.js')
        self.assertIn("talent: '/talent',", pl)
        self.assertIn("newhires: '/talent/newhires',", pl)
        # "Everything listed" (Tim, Dec 2 2026): each opens where it lives, for whoever may open it.
        # The training guides got a page of their own, a page a position (position-guides.js; Dec 3 2026).
        for line in ("{key: 'guides', about: 'What good looks like at every position: its card and its guide'}",
                     "{key: 'trials', about: 'Trainers and Team Leads on their way to certified'}",
                     "trials: {label: 'Trials', es: 'Pruebas', group: 'talent'",
                     "shown: () => leadUp() && typeof roLogOpen === 'function', open: () => roLogOpen()}",
                     "shown: () => leadUp() && named() && typeof pfOpenMine === 'function', open: () => pfOpenMine('growth-badges')}",
                     "headcount: {label: 'Profiles', es: 'Perfiles', group: 'talent'", "tx: {label: 'TX', es: 'Talento', group: 'talent'"):
            self.assertIn(line, bn)
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="talentRoot"', html)
        self.assertEqual([cat_of(v) for v in ('newhires', 'trials', 'guides')], ['talent'] * 3)

    def test_the_card_reads_top_to_bottom(self):
        # Tim, Dec 4 2026: "easy for the human eye to decipher quickly": who
        # and how the plan is going, this week, three numbers, the shifts
        # without a PEA, the plan, then hours; the rest folded.
        js = read('static', 'js', 'trainee-hours.js')
        body = js[js.index('function thPersonHtml(p){'):js.index('function thRender(){')]
        order = ['thPill(p)', 'thNowHtml(p)', 'thStatsHtml(p)', 'thPeaShiftsHtml(p)', 'thPlanHtml(p)', 'thPositionRows(p)', 'thDaysHtml(p)']
        self.assertEqual([body.index(x) for x in order], sorted(body.index(x) for x in order))
        self.assertIn('const TH_MISS_SHOWN = 3;', js)
        # The week's shifts add up: on it, elsewhere, no spot, off the roster, to come.
        self.assertIn('const other = Math.max(0, (w.scheduled || 0) - on - nospot - missed - toCome);', js)

    def test_no_hire_dates_and_no_new_colours(self):
        js = read('static', 'js', 'trainee-hours.js')
        self.assertNotIn('hireDate', js)
        css = read('static', 'css', 'trainee-hours.css')
        self.assertFalse(re.findall(r'#(?!FFFFFF\b)[0-9A-Fa-f]{3,6}\b', css))


if __name__ == '__main__':
    unittest.main()
