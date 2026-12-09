"""Tools (Tim, Oct 23 2026) was a tab of the pages that work the numbers for
us. Gone since Dec 8 2026: each of its pages lives in its category (Lists,
Scoreboards, Plan and order), the same for everyone.

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

from navcats import cat_of

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


PAGE = read('cfa-buda-ops-hub-complete.html')
LAUNCH = read('static', 'js', 'launch-mode.js')


class Tools(unittest.TestCase):
    def test_no_tools_tab_every_tool_in_its_category(self):
        # Dec 8 2026 (Tim: unify how every role reaches things): no Tools tab or pill row. The
        # Prep Board is a list, Know the Numbers a scoreboard, the Forecast planning.
        self.assertNotIn('>Tools <', PAGE)
        self.assertNotIn('aria-label="Tools"', PAGE)
        self.assertNotIn('LAUNCH_TOOLS', LAUNCH)
        self.assertEqual((cat_of('prepboard'), cat_of('knownumbers'), cat_of('cem'), cat_of('forecast')), ('lists', 'scoreboards', 'scoreboards', 'plan'))
        self.assertIn("const LAUNCH_FULL_ONLY_VIEWS = ['knownumbers', 'forecast', 'cem'];", LAUNCH)
        self.assertIn("'prepboard'", LAUNCH.split('const LAUNCH_VIEWS')[1].split(';')[0])
        self.assertIn("if(typeof launchIsOn === 'function' && launchIsOn() && LAUNCH_FULL_ONLY_VIEWS.includes(view)) view = 'home';", read('static', 'js', 'navigation.js'))

    def test_the_prep_board_is_a_list_for_everyone(self):
        """Tim, Oct 28 2026: "Can we add prep board to the lists tab?" Since
        Dec 8 2026 the same pill on every site, and the first list a kitchen
        iPad's Lists opens."""
        lists = LAUNCH[LAUNCH.index('const LAUNCH_LISTS'):LAUNCH.index('];', LAUNCH.index('const LAUNCH_LISTS'))]
        self.assertIn("{view: 'prepboard', label: 'Prep Board', sub: 'Preparación'}", lists)
        self.assertIn("const LAUNCH_SUBNAVS = [LAUNCH_LISTS];", LAUNCH)
        for view in ('zonereset', 'timers', 'foodsafety', 'safecount', 'prepboard'):
            body = PAGE[PAGE.index(f'id="{view}View"'):]
            self.assertIn('<nav class="launch-subnav" aria-label="Lists" data-launch-subnav></nav>', body[:400], view)

    def test_cem_insights_has_its_own_page(self):
        cem = PAGE[PAGE.index('id="cemView"'):PAGE.index('id="forecastView"')]
        self.assertIn('id="cemTrendsRoot"', cem)
        self.assertEqual(PAGE.count('id="cemTrendsRoot"'), 1)
        self.assertIn('data-launch-go="cem"', PAGE)                      # Guest Obsession links to it
        self.assertIn("if(view === 'cem' && typeof renderCemTrends === 'function') renderCemTrends();", read('static', 'js', 'navigation.js'))


if __name__ == '__main__':
    unittest.main()
