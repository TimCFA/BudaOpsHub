"""Profiles → Team: Turnover over time (Tim, Dec 9 2026: "a way to analyze
not just the most recent turnover and retention stats"; he picked the hub's
own record, by month). turnover-trend.js reads only what /api/team/headcount
already sends directors and the Admin Team: the headcount each day the PIN
list changed, the departures and who joined. Nothing new is kept.

Runs the page's logic in node (tests/turnover_trend_runner.js). Names are
made up. Run: python3 -m unittest discover tests
"""
import json
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


def run(data, today='2026-12-09', **kw):
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'turnover_trend_runner.js')],
                         input=json.dumps(dict(data=data, today=today, **kw)), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def dep(name, day, kind='quit', status='logged', rehire='unsure'):
    return {'id': name, 'name': name, 'lastDay': day, 'type': kind, 'status': status, 'rehire': rehire}


DATA = {
    'counts': [{'date': '2026-08-20', 'total': 70}, {'date': '2026-09-15', 'total': 74},
               {'date': '2026-10-10', 'total': 72}, {'date': '2026-11-20', 'total': 80}],
    'departures': [
        dep('Ana Diaz', '2026-08-25'), dep('Ben Ito', '2026-09-03', 'let-go', rehire='no'),
        dep('Cara Moss', '2026-09-20', rehire='yes'), dep('Dee Park', '2026-10-05', 'moved', rehire='yes'),
        dep('Eli Ross', '2026-11-02'),
        {'id': 'p', 'name': 'Finn Lowe', 'noticed': '2026-12-03', 'status': 'pending'},
        dep('Gus Hale', '2026-12-20'),                           # gave notice: not gone yet
        dep('Hal Ames', '2026-10-01', status='dismissed'),        # a false alarm
        dep('Old Timer', '2026-06-10'),                            # logged by hand, before the counts
    ],
    'hires': [{'name': 'Cara Moss', 'date': '2026-08-28'}, {'name': 'Ivy Nash', 'date': '2026-08-30'},
              {'name': 'Jo Kent', 'date': '2026-09-15'}, {'name': 'Kai Lin', 'date': '2026-11-20'}],
}


class Months(unittest.TestCase):
    def setUp(self):
        self.out = run(DATA)
        self.t = self.out['trend']
        self.rows = {r['ym']: r for r in self.t['rows']}

    def test_months_run_from_the_first_record_to_now(self):
        self.assertEqual(self.t['rows'][0]['ym'], '2026-06')      # the hand-logged departure
        self.assertEqual(self.t['rows'][-1]['ym'], '2026-12')
        self.assertEqual(len(self.t['rows']), 7)

    def test_who_left_each_month(self):
        self.assertEqual([len(self.rows[m]['left']) for m in ('2026-08', '2026-09', '2026-10', '2026-11', '2026-12')], [1, 2, 1, 1, 1])
        self.assertEqual(self.rows['2026-09']['types'], {'let-go': 1, 'quit': 1})
        self.assertEqual(self.rows['2026-12']['types'], {'unexplained': 1})   # waiting to be explained still counts

    def test_notice_and_false_alarms_dont_count(self):
        names = [d['name'] for r in self.t['rows'] for d in r['left']]
        self.assertNotIn('Gus Hale', names)
        self.assertNotIn('Hal Ames', names)

    def test_team_size_and_percent(self):
        # Sept: 70 the day before it starts, 74 at its end -> 72; 2 left -> 2.8%.
        self.assertEqual(self.rows['2026-09']['size'], 72)
        self.assertEqual(self.rows['2026-09']['pct'], 2.8)
        # Aug: the record starts on the 20th, its first count stands in for the 1st.
        self.assertEqual(self.rows['2026-08']['size'], 70)
        self.assertTrue(self.rows['2026-08']['startsHere'])
        # Before the record: no size, no %.
        self.assertIsNone(self.rows['2026-06']['pct'])
        self.assertTrue(self.rows['2026-12']['partial'])

    def test_the_year_counts_only_since_the_record(self):
        y = self.t['year']
        self.assertFalse(y['full'])
        self.assertEqual(y['left'], 6)                 # Old Timer left before the counts
        self.assertEqual((y['quit'], y['letGo']), (3, 1))
        self.assertEqual(y['rehire'], 2)
        self.assertIsNone(y['prior'])

    def test_still_here_at_90_days(self):
        hm = {m['ym']: m for m in self.t['hireMonths']}
        self.assertEqual((hm['2026-08']['hired'], hm['2026-08']['stayed']), (2, 1))   # Cara left within 90 days
        self.assertTrue(hm['2026-08']['done'])
        self.assertEqual(hm['2026-08']['pct'], 50)
        self.assertFalse(hm['2026-11']['done'])                                        # Kai's day 90 is in February
        self.assertEqual(self.t['year']['hires90'], 2)       # Jo's day 90 is Dec 14
        self.assertEqual(self.t['year']['kept90'], 50)

    def test_draws(self):
        html = self.out['html']
        for words in ('Turnover over time', 'Turnover · since Aug 20', 'By month', 'Each month', 'Still here at 90 days',
                      'Why they left', 'Eligible for rehire', 'Not explained yet', 'This month so far'):
            self.assertIn(words, html)
        self.assertNotIn('Old Timer', html)            # rows are closed until tapped

    def test_a_tapped_month_lists_who(self):
        html = run(DATA, open='2026-09')['html']
        self.assertIn('Ben Ito', html)
        self.assertIn('Let go · Sep 3', html)
        self.assertIn('Jo Kent', html)

    def test_two_years_compare(self):
        data = {'counts': [{'date': '2024-11-01', 'total': 60}, {'date': '2025-12-01', 'total': 60}],
                'departures': [dep('A', '2025-03-01'), dep('B', '2025-04-01'), dep('C', '2026-05-01')], 'hires': []}
        t = run(data)['trend']
        self.assertTrue(t['year']['full'])
        self.assertEqual(t['year']['left'], 1)
        self.assertIsNotNone(t['year']['prior'])
        self.assertGreater(len(t['rows']), 13)

    def test_nothing_kept_draws_nothing(self):
        self.assertEqual(run({'counts': [], 'departures': [], 'hires': []})['html'], '')


class Wiring(unittest.TestCase):
    def test_on_profiles_team_after_the_scripts_it_reads(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertLess(page.index('/static/js/headcount.js'), page.index('/static/js/turnover-trend.js'))
        self.assertIn('<link rel="stylesheet" href="/static/css/turnover-trend.css">', page)
        self.assertIn('ttHtml()', read('static', 'js', 'headcount.js'))

    def test_colours_are_tokens(self):
        css = read('static', 'css', 'turnover-trend.css')
        import re
        self.assertEqual(re.findall(r'#[0-9A-Fa-f]{3,6}\b', css), ['#F4F7FA'])   # banner ink on navy, as .fc-summary


if __name__ == '__main__':
    unittest.main()
