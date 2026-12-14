"""One way around the hub for everyone (Tim, Dec 8 2026: "I do think we want
the bottom bar to be the same for all levels"; "analyze every view and the
entire website to try to unify the navigation and accessibility of items";
"Scoreboards should all be moved and housed only in a scoreboards
category"). On Dec 9 he picked the bar: Home, Set Ups, Lists, Waste, Hub.

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

from navcats import cats

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class OneWayAround(unittest.TestCase):
    def setUp(self):
        self.js = read('static', 'js', 'bottom-nav.js')
        self.page = read('cfa-buda-ops-hub-complete.html')

    def test_every_page_in_one_category_or_the_bar(self):
        c = cats()
        placed = [v for vs in c.values() for v in vs]
        self.assertEqual(len(placed), len(set(placed)))
        start = self.js.index('const PAGES = {')
        pages = re.findall(r"^    (\w+): \{label: '", self.js[start:self.js.index('\n  };', start)], re.M)
        foot = ['home', 'positions', 'wastelog', 'hub', 'talent', 'manage', 'needsyou']   # Needs you: its way in is the row atop Hub (needs-you.js)
        self.assertEqual(sorted(set(pages) - set(foot)), sorted(placed))

    def test_the_computer_has_the_same_categories(self):
        row = self.page[self.page.index('<div class="tabs" role="tablist">'):self.page.index('id="positionsView"')]
        self.assertEqual(re.findall(r'<div class="tab-group" data-cat="(\w+)">', row), list(cats()))
        # Filled from the Hub's list with only what the person can open; an empty menu hides.
        self.assertIn('function menus(){', self.js)
        self.assertIn('g.hidden = !all[i];', self.js)
        self.assertIn('.tabs .tab-group[hidden]{display:none !important;}', read('static', 'css', 'theme-cfa.css'))
        # Nothing on the row depends on the site or the role any more.
        for gone in ('full-only', 'launch-only', 'manager-only', 'pf-only', 'hc-only'):
            self.assertNotIn(gone, row)

    def test_every_board_in_scoreboards(self):
        self.assertIn("{key: 'zones', label: 'Zones'", self.js)
        self.assertEqual(re.findall(r"\{key: '(\w+)', label: '[^']+', es: '[^']+', about: '[^']+'(?:, full: true|, lead: true)?\}",
                                    self.js[self.js.index('const BOARDS = ['):self.js.index('];', self.js.index('const BOARDS = ['))]),
                         ['week', 'quarter', 'waste', 'systems', 'gx', 'zones'])
        # The zone reset leaderboard and Zones this quarter live on Scoreboards → Zones.
        zp = read('static', 'js', 'zone-page.js')
        self.assertIn("document.getElementById('sbZonesRoot')", zp)
        # The page's address is /scoreboards; the old one still opens it.
        self.assertIn("scoreboard: '/scoreboards'", read('static', 'js', 'page-links.js'))
        self.assertIn("OLD_PAGE_PATHS = ('/scoreboard',)", read('app.py'))

    def test_lists_opens_the_last_list(self):
        self.assertIn("if(LISTS.includes(now)) try{ localStorage.setItem(LAST_LIST_KEY, now); }", self.js)
        self.assertIn("const LISTS = ['zonereset', 'timers', 'huddle', 'foodsafety', 'safecount', 'prepboard'];", self.js)
        self.assertEqual(cats()['lists'], ['zonereset', 'timers', 'huddle', 'foodsafety', 'safecount', 'prepboard'])


if __name__ == '__main__':
    unittest.main()
