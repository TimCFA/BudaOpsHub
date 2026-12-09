"""The team's waste scoreboard (Tim, Oct 18 2026): on the simplified site the
Waste tab has a Scoreboard pill that opens the Scoreboard's Waste panel with
its waste cards only. A team device is sent two days of waste entries, so
the trend cards read each day's totals from /api/waste/days.

Run: python3 -m unittest discover tests
Firebase is a dict. Names are made up.
"""
import json
import os
import re
import sys
import time
import unittest
from datetime import datetime, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import levelset_sync  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..')
store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        if self.path in store:
            return store[self.path]
        prefix = self.path + '/'
        kids = {k[len(prefix):]: v for k, v in store.items() if k.startswith(prefix)}
        return kids or None

    def set(self, value):
        store[self.path] = value


appmod.app.config['SESSION_COOKIE_SECURE'] = False


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class WasteDaysRoute(unittest.TestCase):
    def setUp(self):
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._cache.clear()
        appmod._cache_ready = False
        store.clear()
        now = datetime.now(levelset_sync.STORE_TZ)
        day = lambda n: (now - timedelta(days=n)).date().isoformat()
        ts = lambda n, h: int((now - timedelta(days=n)).replace(hour=h, minute=0, second=0, microsecond=0).timestamp() * 1000)
        self.today, self.yesterday, self.old = day(0), day(1), day(appmod.WASTE_DAYS_KEPT + 1)
        store['state/waste'] = json.dumps({'entries': [
            {'ts': ts(0, 9), 'section': 'foh', 'name': 'Nugget', 'cost': 1.5, 'who': 'JT'},
            {'ts': ts(0, 13), 'section': 'boh', 'name': 'Filet', 'cost': 2.25},
            {'ts': ts(1, 11), 'day': self.yesterday, 'section': 'foh', 'name': 'Strips', 'cost': 4},
            {'ts': ts(appmod.WASTE_DAYS_KEPT + 1, 11), 'section': 'foh', 'name': 'Old', 'cost': 99},
            {'ts': ts(0, 10), 'section': 'foh', 'name': 'Bad', 'cost': 'x'},
            'not an entry',
        ], 'wasteDays': []})

    def test_totals_per_day_without_a_session(self):
        r = appmod.app.test_client().get('/api/waste/days')
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertEqual(body['days'][self.today], {'total': 3.75, 'foh': 1.5, 'boh': 2.25, 'entries': 2})
        self.assertEqual(body['days'][self.yesterday], {'total': 4, 'foh': 4, 'boh': 0, 'entries': 1})
        self.assertNotIn(self.old, body['days'])
        self.assertNotIn('Nugget', json.dumps(body))         # totals only: no items, no initials
        self.assertNotIn('JT', json.dumps(body))

    def test_empty_log(self):
        store['state/waste'] = json.dumps({'entries': []})
        self.assertEqual(appmod.app.test_client().get('/api/waste/days').get_json()['days'], {})


class PageWiring(unittest.TestCase):
    def test_waste_page_has_one_line_to_its_board(self):
        # Tim, Dec 8 2026: a director reached the Waste scoreboard through Hub, a team member through
        # Waste → Scoreboard. Now it lives in Scoreboards for everyone, and the Waste page has one line
        # to it (the same for every role), not a pill row.
        launch = read('static', 'js', 'launch-mode.js')
        self.assertRegex(launch, r"const LAUNCH_VIEWS = \[[^\]]*'scoreboard'")
        self.assertNotIn('LAUNCH_WASTE', launch)
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertNotIn('aria-label="Waste" data-launch-subnav', page)
        self.assertIn('data-view="wastelog">Waste <span class="sub">', page)
        log = page.split('id="wastelogView"')[1].split('<div class="view"')[0]
        self.assertIn('<button type="button" class="waste-sb-link" data-sb-open="waste">', log)
        self.assertIn('data-es="Waste scoreboard"', log)
        self.assertIn("if(open){ sbOpenBoard(open.dataset.sbOpen); return; }", read('static', 'js', 'scoreboard-week.js'))

    def test_only_the_waste_cards_on_the_simplified_site(self):
        page = read('cfa-buda-ops-hub-complete.html')
        panel = page.split('id="sbPanelWaste"')[1].split('id="sbPanelGx"')[0]
        # The cards that aren't about waste moved to the Quarter tab (Dec 4
        # 2026), which the simplified site never shows: the Waste panel is
        # waste only, for everyone.
        self.assertEqual(re.findall(r'class="standup-card sb-not-waste">\s*<h3>([^<]+)</h3>', panel), [])
        quarter = page.split('id="sbPanelQuarter"')[1].split('id="sbPanelWaste"')[0]
        hidden = re.findall(r'class="standup-card sb-not-waste">\s*<h3>([^<]+)</h3>', quarter)
        self.assertEqual(hidden, ['Safe Count Variance', 'Zone Reset Completion', 'Food Safety Compliance', 'Food Safety: Coached &amp; Corrected'])
        self.assertIn('<div class="sb-panel sb-not-waste" id="sbPanelQuarter">', page)
        self.assertIn('<div class="sb-panel active sb-not-waste" id="sbPanelWeek">', page)
        # The old cards at its foot gave way to Streaks and patterns (Tim,
        # Dec 6 2026), drawn by waste-period.js under Waste by period.
        self.assertEqual(re.findall(r'class="standup-card">\s*<h3>([^<]+)</h3>', panel), [])
        self.assertIn('<div id="wastePeriodRoot"></div>\n\n    <div id="wastePatternsRoot"></div>\n\n    <div id="wasteDashRoot"></div>', panel)
        self.assertIn('<nav class="sb-subtabs" aria-label="Scoreboards">', page)
        wp = read('static', 'js', 'waste-period.js')
        self.assertIn("tile('Food safety', fs, inRow(fs), 'sb-not-waste'", wp)     # Under the limit stays for everyone
        self.assertNotIn('OE Walkthrough', panel)
        self.assertIn('<div id="customScoreboardContainer" class="sb-not-waste"></div>', page)
        self.assertIn('body.launch-mode .sb-not-waste{display:none !important;}', read('static', 'css', 'theme-cfa.css'))
        nav = read('static', 'js', 'navigation.js')
        self.assertIn("else if(!ok.includes(cur)) sbShowPanel(ok.includes('waste') ? 'waste' : ok[0]);", nav)

    def test_old_trend_cards_are_gone(self):
        oi = read('static', 'js', 'operational-intelligence.js')
        for gone in ('renderWasteTrendCard', 'renderDayOfWeekCard', '/api/waste/days'):
            self.assertNotIn(gone, oi)
        page = read('cfa-buda-ops-hub-complete.html')
        for gone in ('oiWasteTrend', 'oiDayOfWeek', 'sbStreakGrid', '>Insights<'):
            self.assertNotIn(gone, page)
        # The dashboard with its delete buttons and export stays a manager's.
        self.assertIn("if(typeof launchManager === 'undefined' || !launchManager){ root.innerHTML = ''; return; }", read('static', 'js', 'waste-dash.js'))


class TopItemsBars(unittest.TestCase):
    """Tim, Oct 19 2026: a full bar read as an alarm. Each bar is now the
    item's share of today's waste, with the percent beside the dollars."""
    def test_bars_are_shares_of_the_day(self):
        js = read('static', 'js', 'waste-log.js')
        self.assertNotIn('maxVal', js)
        self.assertIn('const dayTotal = Object.values(byProduct).reduce((a, b) => a + b, 0);', js)
        self.assertIn('<div class="bar-fill" style="width:${share(cost).toFixed(1)}%"></div>', js)
        self.assertIn('<span class="bv-share">· ${shareText(cost)}</span>', js)
        self.assertIn('· share of today’s waste', read('cfa-buda-ops-hub-complete.html'))


if __name__ == '__main__':
    unittest.main()
