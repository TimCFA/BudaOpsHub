"""Leaderboards (Tim, Dec 11 2026): its own category, Team / Trainers /
Leaders by tier, boards worked out from what the hub keeps, Set Ups ready on
time (AM by 8 PM the night before, PM by 10 AM)."""
import os
import re
import unittest
from datetime import date, datetime
from zoneinfo import ZoneInfo

import leaderboards as lb

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = ZoneInfo('America/Chicago')
LUNCH = 'Lunch (10:30-1:00)'
DINNER = 'Dinner (5:00-8:00)'
TODAY = date(2026, 12, 11)     # a Friday


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


def ms(iso, hhmm):
    return lb._ms_at(iso, hhmm, TZ)


PEOPLE = [
    {'name': 'Ana Ruiz', 'role': 'member'},
    {'name': 'Ben Cole', 'role': 'member'},
    {'name': 'Cara Diaz', 'role': 'trainer'},
    {'name': 'Dan Ford', 'role': 'lead'},
    {'name': 'Eve Gray', 'role': 'director'},
]


def src(**kw):
    s = {'tz': TZ, 'people': PEOPLE, 'ratings': [], 'tally': {}, 'spots': {}}
    s.update(kw)
    return s


class TheTime(unittest.TestCase):
    def test_periods(self):
        self.assertEqual(lb.period_range('week', TODAY), (date(2026, 12, 7), TODAY))
        self.assertEqual(lb.period_range('month', TODAY), (date(2026, 12, 1), TODAY))
        self.assertEqual(lb.period_range('quarter', TODAY), (date(2026, 10, 1), TODAY))

    def test_halves(self):
        self.assertEqual(lb.half_of('foh', LUNCH), 'am')
        self.assertEqual(lb.half_of('foh', 'Transition (1:00-2:00)'), 'am')
        self.assertEqual(lb.half_of('foh', 'Mid (2:00-5:00)'), 'pm')
        self.assertEqual(lb.half_of('boh', 'Afternoon (2:00-5:00)'), 'pm')
        self.assertIsNone(lb.half_of('foh', 'Nope'))

    def test_deadlines(self):
        # AM by 8 PM the night before; PM by 10 AM that day (Tim, Dec 11 2026).
        self.assertEqual(lb.due_of('2026-12-11', 'am', TZ), ms('2026-12-10', '20:00'))
        self.assertEqual(lb.due_of('2026-12-11', 'pm', TZ), ms('2026-12-11', '10:00'))


class TeamBoards(unittest.TestCase):
    def test_zones_and_variety(self):
        tally = {'2026-12-08': {'h1': {'closers': [['Ana Ruiz', 2], ['Ben Cole', 1]],
                                       'zoneClosers': [['Dining Room', ['Ana Ruiz']], ['Drinks Zone', ['Ana Ruiz', 'Ben Cole']]]}},
                 '2026-11-01': {'h1': {'closers': [['Ben Cole', 9]]}}}      # before the week
        b = lb.build(src(tally=tally), 'week', TODAY, ms('2026-12-11', '12:00'))
        zones = next(x for x in b['team'] if x['id'] == 'zones')
        self.assertEqual([(r['name'], r['value']) for r in zones['rows']], [('Ana Ruiz', 2), ('Ben Cole', 1)])
        self.assertEqual(zones['rows'][0]['note'], '2 different zones')
        pros = {p['zone']: p['name'] for p in b['specialists']['pros']}
        self.assertEqual(pros['Dining Room'], 'Ana Ruiz')

    def test_not_on_the_team_never_shows(self):
        tally = {'2026-12-08': {'h1': {'closers': [['Somebody Gone', 5]]}}}
        b = lb.build(src(tally=tally), 'week', TODAY, ms('2026-12-11', '12:00'))
        self.assertEqual(b['team'][0]['rows'], [])


class TrainerBoards(unittest.TestCase):
    def test_peas_given_no_self(self):
        ratings = [{'at': '2026-12-08T12:00', 'employee': 'Ana Ruiz', 'leader': 'Cara Diaz', 'position': 'OMD'},
                   {'at': '2026-12-09T12:00', 'employee': 'Ben Cole', 'leader': 'Cara Diaz', 'position': 'OMD'},
                   {'at': '2026-12-09T12:00', 'employee': 'Cara Diaz', 'leader': 'Cara Diaz', 'position': 'OMD'}]
        b = lb.build(src(ratings=ratings), 'week', TODAY, ms('2026-12-11', '12:00'))
        peas = next(x for x in b['trainers'] if x['id'] == 'peas')
        self.assertEqual([(r['name'], r['value']) for r in peas['rows']], [('Cara Diaz', 2)])


class PeasOnShifts(unittest.TestCase):
    def test_late_pea_credits_the_shift_it_was_for(self):
        # Ana on OMD at Tuesday lunch, Dan Lead Captain; the PEA comes the next
        # morning, before her next OMD shift: Tuesday's lunch gets it.
        spots = {'2026-12-08': [('foh', LUNCH, 'Lead Captain', 'Dan Ford'), ('foh', LUNCH, 'OMD 1', 'Ana Ruiz')],
                 '2026-12-09': [('foh', DINNER, 'Lead Captain', 'Eve Gray'), ('foh', DINNER, 'OMD 1', 'Ana Ruiz')]}
        ratings = [{'at': '2026-12-09T09:15', 'employee': 'Ana Ruiz', 'leader': 'Cara Diaz', 'position': 'OMD'}]
        b = lb.build(src(spots=spots, ratings=ratings), 'week', TODAY, ms('2026-12-11', '12:00'))
        rows = {r['name']: (r['n'], r['d']) for r in next(x for x in b['leaders'] if x['id'] == 'peashifts')['rows']}
        self.assertNotIn('Dan Ford', rows)        # 1 shift is under RATE_MIN
        credit = lb.pea_shift_credit(src(spots=spots, ratings=ratings), lb.Team(PEOPLE),
                                     lb.leaders_by_daypart(spots, lb.Team(PEOPLE)), '2026-12-07', '2026-12-10')
        self.assertEqual(credit['Dan Ford'], [1, 1])
        self.assertEqual(credit['Eve Gray'], [0, 1])

    def test_kitchen_leads_share(self):
        spots = {'2026-12-08': [('boh', DINNER, 'Primary 1', 'Dan Ford'), ('boh', DINNER, 'Breader 1', 'Ana Ruiz')]}
        leads = lb.leaders_by_daypart(spots, lb.Team(PEOPLE))
        self.assertEqual([p['name'] for p in leads[('2026-12-08', 'boh', DINNER)]], ['Dan Ford'])


class LeaderRates(unittest.TestCase):
    def test_rate_needs_three(self):
        tally = {f'2026-12-0{d}': {'h1': {'lead': 'Dan Ford', 'checked': 8, 'total': 10}} for d in (7, 8)}
        b = lb.build(src(tally=tally), 'week', TODAY, ms('2026-12-11', '12:00'))
        zl = next(x for x in b['leaders'] if x['id'] == 'zonelc')
        self.assertEqual([(r['name'], r['value']) for r in zl['rows']], [('Dan Ford', 80)])
        self.assertEqual(zl['unit'], 'pct')

    def test_timers_on_time(self):
        ev = [{'type': 'reset', 'data': {'timerId': 't', 'status': 'ontime', 'owner': 'Dan Ford', 'due': ms('2026-12-08', '12:00')}},
              {'type': 'reset', 'data': {'timerId': 't', 'status': 'late', 'owner': 'Dan Ford', 'due': ms('2026-12-08', '13:00')}},
              {'type': 'miss', 'data': {'timerId': 't', 'owner': 'Dan Ford', 'due': ms('2026-12-08', '14:00')}},
              {'type': 'reset', 'data': {'timerId': 't', 'status': 'missed', 'owner': 'Dan Ford', 'due': ms('2026-12-08', '14:00')}},
              {'type': 'reset', 'data': {'timerId': 't', 'status': 'ontime', 'owner': 'Dan Ford', 'due': ms('2026-12-08', '15:00')}}]
        b = lb.build(src(timer_events=ev), 'week', TODAY, ms('2026-12-11', '12:00'))
        t = next(x for x in b['leaders'] if x['id'] == 'timers')
        self.assertEqual((t['rows'][0]['n'], t['rows'][0]['d'], t['rows'][0]['value']), (2, 4, 50))

    def test_team_member_never_on_leader_board(self):
        ev = [{'type': 'reset', 'data': {'timerId': 't', 'status': 'ontime', 'owner': 'Ana Ruiz', 'due': ms('2026-12-08', f'1{h}:00')}} for h in range(4)]
        b = lb.build(src(timer_events=ev), 'week', TODAY, ms('2026-12-11', '12:00'))
        self.assertEqual(next(x for x in b['leaders'] if x['id'] == 'timers')['rows'], [])


class SetUpsReady(unittest.TestCase):
    def note(self, **kw):
        n = {'date': '2026-12-12', 'side': 'foh', 'half': 'am', 'open': 0, 'filled': 10, 'gained': 0, 'roster': 12}
        n.update(kw)
        return n

    def test_ready_moment_and_placers(self):
        rec = lb.note_ready({}, self.note(open=4, filled=6, gained=6), 'Dan Ford', 100)
        self.assertNotIn('ready', rec)
        rec = lb.note_ready(rec, self.note(open=0, filled=10, gained=4), 'Eve Gray', 200)
        self.assertEqual((rec['ready'], rec['readyBy']), (200, 'Eve Gray'))
        self.assertEqual(rec['placers'], {'Dan Ford': 6, 'Eve Gray': 4})
        # A call-in afterwards doesn't undo it.
        rec2 = lb.note_ready(rec, self.note(open=1, filled=9, gained=0), 'Dan Ford', 300)
        self.assertEqual(rec2['ready'], 200)

    def test_on_time_and_credit(self):
        due = lb.due_of('2026-12-12', 'am', TZ)
        rec = {'roster': due - 5000, 'ready': due - 1000, 'placers': {'Dan Ford': 6, 'Eve Gray': 4}}
        self.assertIsNone(lb.setups_outcome('2026-12-12', 'foh-am', rec, TZ, due - 1))     # not due yet
        self.assertEqual(lb.setups_outcome('2026-12-12', 'foh-am', rec, TZ, due + 1), {'by': 'Dan Ford', 'onTime': True})
        late = dict(rec, ready=due + 1000)
        self.assertEqual(lb.setups_outcome('2026-12-12', 'foh-am', late, TZ, due + 2000)['onTime'], False)

    def test_no_schedule_before_the_deadline_doesnt_count(self):
        due = lb.due_of('2026-12-12', 'pm', TZ)
        rec = {'roster': due + 60000, 'ready': due + 90000, 'placers': {'Dan Ford': 3}}
        self.assertIsNone(lb.setups_outcome('2026-12-12', 'foh-pm', rec, TZ, due + 100000))

    def test_clean_note(self):
        with self.assertRaises(ValueError):
            lb.clean_ready(self.note(date='2027-02-01'), TODAY)
        with self.assertRaises(ValueError):
            lb.clean_ready(self.note(side='x'), TODAY)
        self.assertEqual(lb.clean_ready(self.note(open=999), TODAY)['open'], 200)


class WhoSeesWhat(unittest.TestCase):
    def built(self):
        tally = {'2026-12-08': {'h1': {'closers': [[p, i + 1] for i, p in enumerate(
            ['A One', 'B Two', 'C Three', 'D Four', 'E Five', 'F Six', 'G Seven'])]}}}
        people = [{'name': n, 'role': 'member'} for n in ['A One', 'B Two', 'C Three', 'D Four', 'E Five', 'F Six', 'G Seven']]
        return lb.build(src(tally=tally, people=people), 'week', TODAY, ms('2026-12-11', '12:00'))

    def test_tabs_by_tier(self):
        b = self.built()
        self.assertEqual(lb.view_for(b, 'member', 'A One')['tabs'], ['team'])
        self.assertEqual(lb.view_for(b, 'trainer', 'A One')['tabs'], ['team', 'trainers'])
        for role in ('lead', 'director', 'admin', 'manager'):
            self.assertEqual(lb.view_for(b, role, '')['tabs'], ['team', 'trainers', 'leaders'])
        self.assertNotIn('leaders', lb.view_for(b, 'member', 'A One'))
        self.assertNotIn('trainers', lb.view_for(b, 'member', 'A One'))

    def test_team_sees_top_five_and_own_row(self):
        v = lb.view_for(self.built(), 'member', 'A One')
        zones = v['team'][0]
        self.assertEqual(len(zones['rows']), 5)
        self.assertEqual(zones['me']['name'], 'A One')
        self.assertEqual(zones['me']['behind'], {'name': 'B', 'by': 1})

    def test_leaders_see_everyone(self):
        v = lb.view_for(self.built(), 'lead', 'Dan Ford')
        self.assertEqual(len(v['team'][0]['rows']), 7)


class OneOrTwoATier(unittest.TestCase):
    """Tim, Dec 12 2026: "just 1 or 2 really important things for each tier"."""
    def test_shown(self):
        for tab, ids in lb.SHOWN.items():
            self.assertTrue(1 <= len(ids) <= 2, tab)
        b = lb.build(src(), 'week', TODAY, ms('2026-12-11', '12:00'))
        v = lb.view_for(b, 'director', 'Eve Gray')
        for tab in ('team', 'trainers', 'leaders'):
            self.assertEqual([x['id'] for x in v[tab]], list(lb.SHOWN[tab]))
        self.assertNotIn('specialists', v)

    def test_page_has_no_board_chips(self):
        js = read('static', 'js', 'leaderboards.js')
        self.assertNotIn('lb-chip', js)
        self.assertNotIn("'quarter'", js)


class ThePage(unittest.TestCase):
    def test_own_category_after_scoreboards(self):
        nav = read('static', 'js', 'bottom-nav.js')
        cats = re.findall(r"\{\s*key:\s*'(\w+)'", nav[nav.index('CATS'):])
        self.assertIn('leaderboards', cats)
        self.assertEqual(cats[cats.index('scoreboards') + 1], 'leaderboards')

    def test_address(self):
        self.assertIn("leaderboards: '/leaderboards'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/leaderboards'", read('app.py'))

    def test_page_wired(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="leaderboardsView"', html)
        self.assertIn('/static/js/leaderboards.js', html)
        self.assertIn('/static/css/leaderboards.css', html)

    def test_no_medal_colours(self):
        css = read('static', 'css', 'leaderboards.css').lower()
        for hexes in ('#cd7f32', '#ffd700', '#c0c0c0'):
            self.assertNotIn(hexes, css)

    def test_reads_go_through_view_as(self):
        js = read('static', 'js', 'leaderboards.js')
        self.assertIn('vaUrl', js)


if __name__ == '__main__':
    unittest.main()
