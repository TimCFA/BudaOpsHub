"""Schedule while HotSchedules was down (Dec 13 2026): the team's next shift
first on their week, and the builder offering the roster Set Ups already holds
in one tap. Every name here is made up.

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class NextShift(unittest.TestCase):
    def test_on_top_of_your_week(self):
        js = read('static', 'js', 'team-schedule.js')
        mine = js[js.index('function tsMyWeekHtml'):]
        mine = mine[:mine.index('</section>')]
        self.assertIn('tsNextHtml(days, me.person.key)', mine)
        self.assertLess(mine.index('tsNextHtml'), mine.index('tsWeekRows'))

    def test_today_only_while_it_has_not_ended(self):
        js = read('static', 'js', 'team-schedule.js')
        fn = js[js.index('function tsNextShift'):js.index('function tsNextHtml')]
        self.assertIn("d.iso < today", fn)
        self.assertIn('z > now', fn)

    def test_carries_its_spanish(self):
        es = read('static', 'js', 'spanish.js')
        for phrase in ('Next shift', 'Today', 'Tomorrow'):
            self.assertRegex(es, r"\n  '" + re.escape(phrase) + r"': '", phrase)

    def test_off_days_are_quiet_rows(self):
        css = read('static', 'css', 'theme-cfa.css')
        self.assertIn('.ts-next{', css)
        self.assertIn('.ts-day.is-off{padding:6px 0;}', css)


class DrawnAsThem(unittest.TestCase):
    def test_schedule_redrawn_once_the_sign_in_is_known(self):
        js = read('static', 'js', 'accounts.js')
        fn = js[js.index('function acApplyStatus'):js.index('function acInitials')]
        self.assertIn("getElementById('scheduleView')", fn)
        self.assertIn('renderTeamSchedule()', fn)


class StartFromSetUps(unittest.TestCase):
    def test_banner_offers_the_roster_in_one_tap(self):
        js = read('static', 'js', 'schedule-builder.js')
        rail = js[js.index('const held = !d.shifts.length'):]
        rail = rail[:rail.index('else if(!d.shifts.length)')]
        self.assertIn('sdFromRosters().length', rail)
        self.assertIn('data-sd-from-setups', rail)
        self.assertIn("d.status === 'none'", rail)
        self.assertIn('!sdWeekPast()', rail)

    def test_says_what_the_team_sees(self):
        js = read('static', 'js', 'schedule-builder.js')
        line = js[js.index('function sdStatusLine'):]
        line = line[:line.index('\n}')]
        self.assertIn('The team sees the roster in Set Ups until you publish.', line)
        self.assertNotIn('HotSchedules roster in Set Ups', js)


if __name__ == '__main__':
    unittest.main()
