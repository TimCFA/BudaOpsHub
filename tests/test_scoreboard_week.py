"""The Scoreboard and Our Why (Tim, Dec 4 2026: "Build the Scoreboard and Our
Why pages as mocked up"): scoreboard_api.py, scoreboard-week.js and our-why.js.

The Scoreboard is This week (the WIG, six lead measures the hub keeps by
itself, the guest numbers), Quarter (the measures week by week, LX's
business metrics, the hub's other cards) and Waste (the team's only panel on
the simplified site). Our Why is for everyone.

Run: python3 -m unittest discover tests. Every name here is made up.
"""
import json
import os
import re
import subprocess
import sys
import unittest
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from flask import Flask, session

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import scoreboard_api as S  # noqa: E402
import timers_api  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = ZoneInfo('America/Chicago')
HOURS = timers_api.DEFAULT_CONFIG['hours']
TODAY = date(2026, 12, 3)          # a Thursday


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def ms(day, hhmm):
    return timers_api._at(day, hhmm, TZ)


def ticks(n):
    """A day's Zone Reset ticks: n items in the first handoff's first zone."""
    import huddle_api
    handoff, zone = huddle_api.HANDOFFS[0][0], next(iter(huddle_api.ZONE_ITEMS))
    return {handoff: {zone: {f'i{i}': {'initials': 'AB'} for i in range(n)}}}


class Calendar(unittest.TestCase):
    def test_the_quarter_runs_from_the_week_its_first_day_is_in(self):
        weeks = S.quarter_weeks(TODAY)
        self.assertEqual(weeks[0], date(2026, 9, 28))          # Oct 1 is a Thursday
        self.assertEqual(weeks[-1], date(2026, 11, 30))
        self.assertEqual(len(weeks), 10)
        self.assertEqual(S.quarter_weeks(date(2027, 1, 4))[0], date(2026, 12, 28))

    def test_open_days_stop_at_today_and_skip_sunday(self):
        days = S.week_days(date(2026, 11, 30), TODAY, HOURS)
        self.assertEqual([d.isoformat() for d in days], ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03'])
        self.assertEqual(len(S.week_days(date(2026, 11, 23), TODAY, HOURS)), 6)


class Measures(unittest.TestCase):
    def test_peas_a_day_count_the_week_so_far(self):
        days = S.week_days(date(2026, 11, 30), TODAY, HOURS)
        ratings = [{'at': '2026-11-30T10:00'}] * 20 + [{'at': '2026-12-03T09:00'}] * 10 + [{'at': '2026-11-29T09:00'}] * 5
        m = S.pea_week(ratings, days)
        self.assertEqual(m, {'n': 30, 'd': 4})
        self.assertEqual(S.rate(m, 'pea'), 7.5)
        self.assertIsNone(S.pea_week(None, days))              # Levelset didn't answer

    def test_zone_resets_count_finished_days_from_ticks_else_the_tally(self):
        import huddle_api
        days = S.week_days(date(2026, 11, 30), TODAY, HOURS)
        tally = {'2026-11-30': {huddle_api.HANDOFFS[0][0]: {'lead': 'Ana', 'checked': 10, 'total': 40}}}
        m = S.zones_week(days, TODAY, {'2026-12-01': ticks(5), '2026-12-03': ticks(3)}, tally)
        self.assertEqual(m['n'], 15)                           # today's 3 wait until the day is done
        self.assertEqual(m['d'], 2 * S.DAY_ITEMS)              # Dec 2 has no record: not counted as zero

    def test_timers_on_time_out_of_every_cycle_due(self):
        start, end = ms(date(2026, 11, 30), '00:00'), ms(TODAY, '23:00')
        ev = [{'type': 'reset', 'data': {'timerId': 'a', 'due': start + 1e6, 'status': 'ontime'}},
              {'type': 'reset', 'data': {'timerId': 'a', 'due': start + 2e6, 'status': 'late'}},
              {'type': 'miss', 'data': {'timerId': 'a', 'due': start + 3e6}},
              {'type': 'reset', 'data': {'timerId': 'a', 'due': start - 1, 'status': 'ontime'}}]
        self.assertEqual(S.timers_week(ev, start, end), {'n': 1, 'd': 3, 'late': 1, 'missed': 1})

    def test_huddles_held_out_of_the_dayparts_started_both_sides(self):
        days = [TODAY]
        now = ms(TODAY, '11:00')        # Breakfast and Lunch have started (6:00, 10:30)
        h = {'2026-12-03|foh|Breakfast (6:00-10:30)': {'pre': {'by': 'Ana'}}, '2026-12-03|boh|Lunch (10:30-2:00)': {'pre': {'by': 'Luis'}, 'post': {}},
             '2026-12-03|foh|Dinner (5:00-10:00)': {'pre': {'by': 'Ana'}}}     # not started: not counted
        m = S.huddles_week(h, days, HOURS, TZ, now)
        self.assertEqual(m['n'], 2)
        self.assertEqual(m['d'], 4)

    def test_food_safety_today_counts_once_it_has_one(self):
        days = S.week_days(date(2026, 11, 30), TODAY, HOURS)
        walks = {'2026-11-30': {'completedAt': 1}, '2026-12-01': {'more': {'r2': {'completedAt': 2}}}, '2026-12-02': {'answers': {}}}
        self.assertEqual(S.food_safety_week(days, TODAY, walks), {'n': 2, 'd': 3})
        walks['2026-12-03'] = {'completedAt': 3}
        self.assertEqual(S.food_safety_week(days, TODAY, walks), {'n': 3, 'd': 4})

    def test_waste_days_under_the_limit_finished_days_only(self):
        days = S.week_days(date(2026, 11, 30), TODAY, HOURS)
        totals = {'2026-11-30': 80.0, '2026-12-01': 140.0, '2026-12-03': 500.0}
        self.assertEqual(S.waste_week(days, TODAY, totals, 100), {'n': 2, 'd': 3})     # a day with nothing logged is under
        self.assertIsNone(S.waste_week(days, TODAY, totals, None))

    def test_tone(self):
        self.assertEqual(S.tone(15, 15), 'good')
        self.assertEqual(S.tone(12, 15), 'mid')
        self.assertEqual(S.tone(11, 15), 'bad')
        self.assertEqual(S.tone(None, 15), 'none')
        self.assertEqual(S.GOALS['pea'], 15)            # pillar 2: 15 daily PEA submissions


def board_app(role='lead', manager=False):
    app = Flask(__name__)
    app.secret_key = 'test'
    entries = [{'cost': 30.0, 'day': '2026-12-01'}, {'cost': 300.0, 'day': '2026-12-02'}]
    S.register(app, me=lambda: {'name': 'Ana Diaz', 'role': role} if role else None, manager=lambda: manager, tz=TZ,
               hours=lambda: None, sections=lambda: {'ops': {'zoneChecklistState': {'2026-12-01': ticks(4)}, 'foodSafetyWalkthroughs': {}},
                                                     'waste': {'entries': entries}},
               timer_events=lambda: [], huddle_events=lambda: [], ratings=lambda: [{'at': '2026-12-01T10:00'}],
               tally=lambda: {}, waste_limit=lambda: 100.0, day_of=lambda e: e.get('day'))
    return app


class ZonesThisQuarter(unittest.TestCase):
    """Which zones keep getting missed (Tim, Dec 7 2026: a card on Quarter)."""

    def setUp(self):
        import huddle_api, list_tally
        self.H = [h for h, _ in huddle_api.HANDOFFS]
        self.Z = list(huddle_api.ZONE_ITEMS)
        self.lt = list_tally

    def test_weakest_first_from_ticks_and_the_tally(self):
        import huddle_api
        z0, n0 = self.Z[0], huddle_api.ZONE_ITEMS[self.Z[0]]
        full = {h: {z: {f'i{i}': True for i in range(n)} for z, n in huddle_api.ZONE_ITEMS.items()} for h in self.H}
        held = {'2026-12-01': full, '2026-12-03': {}}                         # today's never counts
        rec = {h: {'lead': 'Ana', 'checked': 0, 'total': 74, 'zones': self.lt.zones_in(full[h])} for h in self.H}
        rec[self.H[-1]]['zones'] = [[z, 0 if z == z0 else n, n] for z, n in huddle_api.ZONE_ITEMS.items()]   # the first zone missed at Close
        zb = S.zone_board(TODAY, HOURS, held, {'2026-12-02': rec})
        self.assertEqual(zb['days'], 2)
        self.assertEqual(zb['from'], '2026-12-01')
        first = zb['zones'][0]
        self.assertEqual(first['zone'], z0)
        self.assertEqual((first['n'], first['d']), (n0 * (2 * len(self.H) - 1), n0 * 2 * len(self.H)))
        self.assertEqual(first['handoffs'][0]['handoff'], self.H[-1])          # its weakest handoff first
        self.assertEqual(first['handoffs'][0]['value'], 0.5)
        self.assertTrue(all(z['value'] == 1.0 for z in zb['zones'][1:]))

    def test_a_day_without_zones_is_left_out_not_counted_as_zero(self):
        old = {'2026-11-20': {self.H[0]: {'lead': 'Ana', 'checked': 30, 'total': 74}}}
        self.assertEqual(S.zone_board(TODAY, HOURS, {}, old), {'days': 0, 'from': None, 'zones': []})

    def test_a_handoff_the_record_leaves_out_is_every_zone_at_none(self):
        rec = {self.H[0]: {'lead': 'Ana', 'checked': 3, 'total': 74, 'zones': self.lt.zones_in(ticks(3)[self.H[0]])}}
        got = S.zones_of_day('2026-11-20', {}, {'2026-11-20': rec})
        self.assertEqual(set(got), set(self.H))
        self.assertEqual(got[self.H[1]], self.lt.zones_in(None))

    def test_on_the_answer_and_drawn_on_quarter(self):
        d = board_app('director').test_client().get('/api/scoreboard').get_json()
        self.assertEqual(set(d['zoneBoard']), {'days', 'from', 'zones'})
        js = read('static', 'js', 'scoreboard-week.js')
        # Its own tab since Dec 8 2026 (Scoreboards → Zones, beside Zone reset leaders), not under Quarter.
        self.assertNotIn('sbwZonesHtml()', js.split('function sbwRenderQuarter(){')[1].split('\n}')[0])
        self.assertIn('sbwZonesHtml()', read('static', 'js', 'zone-page.js').split('function sbRenderZones(')[1].split('\n}')[0])


class Api(unittest.TestCase):
    def test_team_leads_and_up_only(self):
        self.assertEqual(board_app('member').test_client().get('/api/scoreboard').status_code, 403)
        self.assertEqual(board_app('trainer').test_client().get('/api/scoreboard').status_code, 403)
        self.assertEqual(board_app(None).test_client().get('/api/scoreboard').status_code, 403)
        self.assertEqual(board_app(None, manager=True).test_client().get('/api/scoreboard').status_code, 200)
        r = board_app('lead').test_client().get('/api/scoreboard')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers['Cache-Control'], 'no-store')

    def test_the_answer_is_the_quarters_weeks(self):
        d = board_app('director').test_client().get('/api/scoreboard').get_json()
        self.assertEqual(d['measures'], ['pea', 'zones', 'timers', 'huddles', 'foodSafety', 'waste'])
        self.assertTrue(d['weeks'][-1]['current'])
        self.assertTrue(d['peaRead'])
        self.assertEqual(d['wasteLimit'], 100.0)
        for w in d['weeks']:
            self.assertEqual(set(w['measures']), set(d['measures']))

    def test_a_source_that_fails_counts_for_nothing(self):
        app = Flask(__name__)
        def boom():
            raise RuntimeError('down')
        S.register(app, me=lambda: {'name': 'Ana', 'role': 'director'}, manager=lambda: False, tz=TZ, hours=boom,
                   sections=boom, timer_events=boom, huddle_events=boom, ratings=boom, tally=boom, waste_limit=boom, day_of=lambda e: None)
        d = app.test_client().get('/api/scoreboard').get_json()
        self.assertFalse(d['peaRead'])
        self.assertIsNone(d['weeks'][-1]['measures']['waste'])

    def test_registered_in_the_app(self):
        src = read('app.py')
        self.assertIn('scoreboard_api.register(app,', src)
        self.assertIn("'/our-why'", src)


class Page(unittest.TestCase):
    def test_every_board_and_the_team_keeps_waste_and_zones(self):
        # Every scoreboard in one place (Tim, Dec 8 2026: "Scoreboards should all be moved and housed
        # only in a scoreboards category"); the simplified site keeps Waste and Zones.
        page = read('cfa-buda-ops-hub-complete.html')
        nav_html = page.split('<nav class="sb-subtabs" aria-label="Scoreboards">')[1].split('</nav>')[0]
        tabs = re.findall(r'class="([^"]+)" data-sb-subtab="(\w+)">([^<]+)<', nav_html)
        self.assertEqual([(k, n) for c, k, n in tabs], [('week', 'This week'), ('quarter', 'Quarter'), ('waste', 'Waste'), ('gx', 'Guest'), ('zones', 'Zones')])
        self.assertEqual([k for c, k, n in tabs if 'sb-not-waste' not in c], ['waste', 'zones'])
        self.assertIn('id="sbZonesRoot"', page)
        for gone in ('sbPanelTx', 'sbPanelLx'):
            self.assertNotIn(f'id="{gone}"', page)
        # LX's business metrics moved to Quarter with their ids (lx-quarters.js, management-views.js).
        quarter = page.split('id="sbPanelQuarter"')[1].split('id="sbPanelWaste"')[0]
        for el in ('lxQuarterBar', 'metricsTable', 'lxUpdateTime', 'lxQuarterRoot', 'customScoreboardContainer'):
            self.assertIn(f'id="{el}"', quarter)
        self.assertNotIn('data-sbw-back>', page.split('id="sbPanelGx"')[1][:200])   # a tab of its own now
        nav = read('static', 'js', 'navigation.js')
        self.assertIn("if(typeof sbwActivate === 'function') sbwActivate(opened);", nav)
        self.assertIn("else if(!ok.includes(cur)) sbShowPanel(ok.includes('waste') ? 'waste' : ok[0]);", nav)
        js = read('static', 'js', 'scoreboard-week.js')
        self.assertIn("if(typeof launchIsOn === 'function' && launchIsOn()){ sbwHead(); return; }", js)
        self.assertIn('fetch(`${API_BASE}/api/scoreboard`', js)

    def test_tx_has_no_connecteam_form_links(self):
        # Tim, Dec 4 2026: the forms live in the hub's Forms now.
        tx = read('cfa-buda-ops-hub-complete.html').split('id="txView"')[1].split('<div class="view"')[0]
        self.assertNotIn('connecteam.com', tx)
        self.assertIn('id="growthTrack"', tx)

    def test_wig_reads_the_uploads(self):
        js = read('static', 'js', 'scoreboard-week.js')
        self.assertIn("goal: 12000000", js)
        self.assertIn("rpWigPeriods()", js)
        self.assertIn('upload the sales report to see the pace', js)

    def test_our_why_is_a_page_for_everyone(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('<div class="view" id="ourwhyView">', page)
        self.assertIn('<script src="/static/js/our-why.js" defer></script>', page)
        self.assertIn('<link rel="stylesheet" href="/static/css/our-why.css">', page)
        self.assertIn('data-view="ourwhy">Our Why', page)
        self.assertIn("ourwhy: '/our-why'", read('static', 'js', 'page-links.js'))
        self.assertIn("'ourwhy'", read('static', 'js', 'launch-mode.js').split('const LAUNCH_VIEWS')[1].split(';')[0])
        bn = read('static', 'js', 'bottom-nav.js')
        self.assertIn("ourwhy: {label: 'Our Why'", bn)
        self.assertNotIn("case 'ourwhy'", bn)              # no rule: everyone
        self.assertIn("if(view === 'ourwhy' && typeof owActivate === 'function') owActivate();", read('static', 'js', 'navigation.js'))

    def test_our_why_reads_the_words_where_they_are_kept(self):
        runner = r"""
const fs = require('fs'), vm = require('vm');
const ctx = {document: {addEventListener(){}}, console};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const out = {
  vision: ctx.owSplit("***To be the most caring brand in Buda!***\n\nTo give back more, we grow."),
  mission: ctx.owSplit("***WINNING HEARTS EVERY DAY***\n\nWe want to create."),
  plain: ctx.owSplit("Just a line\nand more"),
  values: ctx.owValues("• ***Hospitality*** — Serving with warmth, care. Making everyone feel seen.\n• ***Hustle*** — Working with urgency."),
};
process.stdout.write(JSON.stringify(out));
"""
        got = json.loads(subprocess.run(['node', '-e', runner, os.path.join(ROOT, 'static', 'js', 'our-why.js')],
                                        capture_output=True, text=True, check=True).stdout)
        self.assertEqual(got['vision'], {'head': 'To be the most caring brand in Buda', 'body': 'To give back more, we grow.'})
        self.assertEqual(got['mission']['head'], 'Winning hearts every day')
        self.assertEqual(got['plain'], {'head': 'Just a line', 'body': 'and more'})
        self.assertEqual(got['values'], [{'name': 'Hospitality', 'line': 'Serving with warmth, care.'}, {'name': 'Hustle', 'line': 'Working with urgency.'}])

    def test_our_why_in_more_color(self):
        # Tim, Dec 25 2026: "C. White with color"
        runner = r'''
const fs = require('fs'), vm = require('vm');
const ctx = {document: {addEventListener(){}}, console};
vm.createContext(ctx);
vm.runInContext("var homeData = {vision: '***Most caring***\\n\\nBy <caring>', mission: '', values: '• ***Hustle*** — Fast.\\n• ***Grit*** — Stay.'};", ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const full = ctx.owVmvHtml();
vm.runInContext('homeData = {};', ctx);
process.stdout.write(JSON.stringify({full, none: ctx.owVmvHtml()}));
'''
        got = json.loads(subprocess.run(['node', '-e', runner, os.path.join(ROOT, 'static', 'js', 'our-why.js')],
                                        capture_output=True, text=True, check=True).stdout)
        self.assertEqual(got['none'], '')
        self.assertIn('Our vision', got['full'])
        self.assertIn('By &lt;caring&gt;', got['full'])
        self.assertNotIn('Our mission', got['full'])       # nothing written, no empty card
        self.assertEqual(got['full'].count('class="ow-ic"'), 2)   # a value the store adds still gets a mark
        css = read('static', 'css', 'our-why.css')
        self.assertIn('html[data-theme="dark"] .ow-mission{background:', css)   # its words turn light there


if __name__ == '__main__':
    unittest.main()
