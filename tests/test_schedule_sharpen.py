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
    """Outlined in place on your week, not a banner (Tim, Dec 13 2026)."""
    def test_outlined_on_your_week(self):
        js = read('static', 'js', 'team-schedule.js')
        rows = js[js.index('function tsWeekRows'):js.index('function tsWeekTotals')]
        self.assertIn('tsNextShift(days, key)', rows)
        self.assertIn("' is-next'", rows)
        self.assertNotIn('tsNextHtml', js)

    def test_today_only_while_it_has_not_ended(self):
        js = read('static', 'js', 'team-schedule.js')
        fn = js[js.index('function tsNextShift'):js.index('function tsMyWeekHtml')]
        self.assertIn("d.iso < today", fn)
        self.assertIn('z > now', fn)

    def test_the_look(self):
        css = read('static', 'css', 'theme-cfa.css')
        self.assertIn('.ts-day.is-next{', css)
        self.assertNotIn('.ts-next{', css)
        self.assertIn('.ts-day.is-off{padding:6px 0;}', css)


class DrawnAsThem(unittest.TestCase):
    def test_schedule_redrawn_once_the_sign_in_is_known(self):
        js = read('static', 'js', 'accounts.js')
        fn = js[js.index('function acApplyStatus'):js.index('function acInitials')]
        self.assertIn("getElementById('scheduleView')", fn)
        self.assertIn('renderTeamSchedule()', fn)


class StartFromSetUps(unittest.TestCase):
    def test_empty_week_offers_the_roster_in_one_tap(self):
        # Since Dec 15 2026 the offer sits in the empty schedule itself, not a banner over it.
        js = read('static', 'js', 'schedule-builder.js')
        empty = js[js.index('function sdEmptyHtml'):]
        empty = empty[:empty.index('\n}\n')]
        self.assertIn('sdFromRosters().length', empty)
        self.assertIn('data-sd-from-setups', empty)
        self.assertIn("d.status === 'none'", empty)
        self.assertIn('sdWeekPast()', empty)
        self.assertIn('sdEmptyHtml()', js[js.index('function sdWeekScreen'):])

    def test_says_what_the_team_sees(self):
        js = read('static', 'js', 'schedule-builder.js')
        line = js[js.index('function sdStatusLine'):]
        line = line[:line.index('\n}')]
        self.assertIn('The team sees the roster in Set Ups until you publish.', line)
        self.assertNotIn('HotSchedules roster in Set Ups', js)


if __name__ == '__main__':
    unittest.main()
