"""Waste by period on the Scoreboard (static/js/waste-period.js; Tim, Dec 3
2026: "specify the day, week, month, trends, different views"): the period
helpers run in Node, the cut-down log a team device reads (/api/waste/rows),
and the wiring.

Run: python3 -m unittest discover tests
Firebase is a dict. Names and numbers are made up.
"""
import json
import os
import shutil
import subprocess
import sys
import unittest
from datetime import datetime, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import levelset_sync  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..')
NODE = shutil.which('node')
def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const ctx = {
  today: '2026-12-03', entries: [], products: [], wasteTarget: 100, launchManager: false,
  localStorage: {getItem(){ return null; }, setItem(){}},
  fohDayparts: [{name: 'Early Breakfast (6:00-8:00)', time: '6:00'}, {name: 'Breakfast (8:00-10:30)', time: '8:00'}, {name: 'Lunch (10:30-1:00)', time: '10:30'},
    {name: 'Transition (1:00-2:00)', time: '13:00'}, {name: 'Mid (2:00-5:00)', time: '14:00'}, {name: 'Dinner (5:00-8:00)', time: '17:00'}, {name: 'Close (8:00-10:00)', time: '20:00'}],
  document: {getElementById(){ return null; }},
  escapeHtml(s){ return String(s); },
  toLocalISODate(d){ return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); },
  isoAddDays(iso, n){ const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return ctx.toLocalISODate(d); },
  wasteEntryDay(e){ return e.day || ctx.toLocalISODate(new Date(e.ts)); },
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), ctx);
const input = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(input.map(c => vm.runInContext(`(${c})()`, ctx))));
"""


def run(*snippets):
    done = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js', 'waste-dash.js'), os.path.join(ROOT, 'static', 'js', 'waste-period.js')],
                          input=json.dumps(list(snippets)), capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


@unittest.skipUnless(NODE, 'Node.js not installed')
class Periods(unittest.TestCase):
    def test_ranges_are_store_weeks_and_calendar_months(self):
        [r] = run("""function(){ return [wpRange('day', '2026-12-03'), wpRange('week', '2026-12-03'), wpRange('week', '2026-11-29'),
          wpRange('month', '2026-12-03'), wpRange('month', '2026-02-10')]; }""")
        self.assertEqual(r, [['2026-12-03', '2026-12-03'], ['2026-11-30', '2026-12-06'], ['2026-11-23', '2026-11-29'],
                             ['2026-12-01', '2026-12-31'], ['2026-02-01', '2026-02-28']])

    def test_steps(self):
        [r] = run("""function(){ return [wpShift('day', '2026-12-01', -1), wpShift('week', '2026-12-03', -1), wpShift('month', '2026-12-31', -1), wpShift('month', '2026-01-15', -1)]; }""")
        self.assertEqual(r, ['2026-11-30', '2026-11-23', '2026-11-01', '2025-12-01'])

    def test_labels(self):
        [r] = run("""function(){ const t = '2026-12-03'; return [wpLabel('day', t, t), wpLabel('day', '2026-12-02', t), wpLabel('day', '2026-11-26', t),
          wpLabel('week', t, t), wpLabel('week', '2026-11-25', t), wpLabel('week', '2026-11-12', t), wpLabel('week', '2026-10-28', t),
          wpLabel('month', t, t), wpLabel('month', '2026-11-03', t)]; }""")
        self.assertEqual(r, ['Today', 'Yesterday', 'Thu, Nov 26', 'This week', 'Last week', 'Week of Nov 9 – 15', 'Week of Oct 26 – Nov 1', 'This month', 'November 2026'])

    def test_a_running_period_is_compared_at_the_same_point(self):
        [r] = run("""function(){ const t = '2026-12-03'; return [wpPrevRange('week', t, t), wpPrevRange('month', t, t), wpPrevRange('week', '2026-11-20', t), wpPrevRange('day', t, t)]; }""")
        self.assertEqual(r, [{'range': ['2026-11-23', '2026-11-26'], 'partial': True}, {'range': ['2026-11-01', '2026-11-03'], 'partial': True},
                             {'range': ['2026-11-09', '2026-11-15'], 'partial': False}, {'range': ['2026-12-02', '2026-12-02'], 'partial': False}])

    def test_rows_and_sums(self):
        [r] = run("""function(){
          const ts = s => new Date(s).getTime();
          const rows = wpRowsFromEntries([
            {ts: ts('2026-12-03T09:05:00'), day: '2026-12-03', prodId: 'nug', name: 'Nugget', unit: 'pc', qty: 2, cost: 1.5, who: 'JT', section: 'foh'},
            {ts: ts('2026-12-03T09:10:00'), day: '2026-12-03', prodId: 'nug', name: 'Nugget', unit: 'pc', qty: 1, cost: 0.75, who: 'AM', section: 'foh'},
            {ts: ts('2026-12-02T12:00:00'), day: '2026-12-02', prodId: 'fil', name: 'Filet', unit: 'pc', qty: 1, cost: 2, section: 'boh'},
            {ts: ts('2026-12-02T12:00:00'), prodId: 'x', name: 'Bad', cost: 'x', section: 'boh'},
          ]);
          const wk = wpSum(rows, '2026-11-30', '2026-12-06', 'all'), boh = wpSum(rows, '2026-11-30', '2026-12-06', 'boh');
          return {rows: rows.length, total: wk.total, foh: wk.foh, boh: wk.boh, nug: wk.items.nug.qty, onlyBoh: boh.total, quarters: wk.quarters, part: wpPartOf(36), who: JSON.stringify(rows).includes('JT')};
        }""")
        self.assertEqual(r['rows'], 2)                     # the two taps in one quarter hour are one row
        self.assertEqual([r['total'], r['foh'], r['boh'], r['nug'], r['onlyBoh']], [4.25, 2.25, 2, 3, 2])
        self.assertEqual(r['quarters'], {'36': 2.25, '48': 2})
        self.assertEqual(r['part'], 'Breakfast')
        self.assertFalse(r['who'])

    def test_trend_bars(self):
        [r] = run("""function(){
          const rows = [['2026-12-03', 'foh', 'a', 'A', 'pc', 1, 10, 40], ['2026-11-25', 'boh', 'a', 'A', 'pc', 1, 5, 40], ['2026-11-29', 'foh', 'a', 'A', 'pc', 1, 1, 40]];
          const day = wpTrend('day', '2026-12-03', rows, 'all', '2026-12-03', '2026-09-04');
          const week = wpTrend('week', '2026-11-25', rows, 'all', '2026-12-03', '2026-09-04');
          const month = wpTrend('month', '2026-12-03', rows, 'all', '2026-12-03', '2026-09-04');
          return {dayN: day.length, dayLast: day[day.length - 1], sundays: day.filter(b => new Date(b.from + 'T00:00:00').getDay() === 0).map(b => b.from),
            weekN: week.length, weekOn: week.filter(b => b.on).map(b => [b.from, b.total]), months: month.map(b => [b.label, b.partial])};
        }""")
        self.assertEqual(r['dayLast']['from'], '2026-12-03')   # no bars for days to come
        self.assertTrue(r['dayLast']['on'])
        self.assertEqual(r['sundays'], ['2026-11-29'])          # a closed Sunday only when something was logged
        self.assertEqual(r['dayN'], 13)
        self.assertEqual(r['weekN'], 13)
        self.assertEqual(r['weekOn'], [['2026-11-23', 6]])
        self.assertEqual(r['months'], [['Sep', True], ['Oct', False], ['Nov', False], ['Dec', True]])


    def test_streaks_and_patterns(self):
        # Tim, Dec 6 2026: the foot of Waste in the card's language. An
        # average for each weekday from finished logged days, on the side
        # picked; today and closed Sundays left out; the highest named.
        [r] = run("""function(){
          const rows = [['2026-11-30', 'foh', 'a', 'A', 'pc', 1, 20, 40], ['2026-11-23', 'boh', 'a', 'A', 'pc', 1, 40, 40],
                        ['2026-11-28', 'foh', 'a', 'A', 'pc', 1, 60, 40], ['2026-11-29', 'foh', 'a', 'A', 'pc', 1, 9, 40],
                        ['2026-12-03', 'foh', 'a', 'A', 'pc', 1, 500, 40]];
          const all = wpWeekdays(rows, 'all', '2026-12-03', '2026-09-04');
          const front = wpWeekdays(rows, 'foh', '2026-12-03', '2026-09-04');
          wasteStreak = 4; foodSafetyStreak = 0;
          const html = wpPatternsHtml(rows, '2026-09-04');
          return {all: all.map(w => [w.dow, w.n, w.avg]), monFront: front[0].avg, html};
        }""")
        self.assertEqual(r['all'][0], [1, 2, 30])        # Mondays: (20 + 40) / 2
        self.assertEqual(r['all'][5], [6, 1, 60])        # Saturday
        self.assertEqual(r['all'][3], [4, 0, 0])         # Thursday: today left out
        self.assertEqual(r['monFront'], 20)
        self.assertIn('<b>Saturdays</b> run highest', r['html'])
        self.assertIn('<b>4</b><span>days in a row', r['html'])
        self.assertIn("class=\"wp-streak sb-not-waste\"", r['html'])   # Food safety: hidden on the simplified site
        self.assertIn('Daily limit $100', r['html'])
        self.assertNotIn('OE', r['html'])

    def test_custom_ranges(self):
        # Tim, Dec 6 2026: "i need a custom option". In order, inside the
        # kept days, never past today; nothing picked is the last 30 days.
        [r] = run("""function(){ const t = '2026-12-03', o = '2026-09-04'; return [
          wpCustomRange('2026-11-20', '2026-11-10', o, t), wpCustomRange('2026-08-01', '2026-12-25', o, t), wpCustomRange('', '', o, t),
          wpLastDays(7, t, o), wpLastDays(90, t, o), wpDaysIn(['2026-11-04', '2026-12-03']),
          wpCustomLabel(['2026-11-04', '2026-12-03']), wpCustomLabel(['2026-12-01', '2026-12-01']), wpCustomLabel(['2025-12-20', '2026-01-05']),
          wpPrevCustom(['2026-11-24', '2026-12-03'])]; }""")
        self.assertEqual(r[0], ['2026-11-10', '2026-11-20'])
        self.assertEqual(r[1], ['2026-09-04', '2026-12-03'])
        self.assertEqual(r[2], ['2026-11-04', '2026-12-03'])
        self.assertEqual(r[3], ['2026-11-27', '2026-12-03'])
        self.assertEqual(r[4], ['2026-09-05', '2026-12-03'])
        self.assertEqual(r[5], 30)
        self.assertEqual(r[6:9], ['Nov 4 – Dec 3', 'Tue, Dec 1', 'Dec 20, 2025 – Jan 5'])
        self.assertEqual(r[9], {'range': ['2026-11-14', '2026-11-23'], 'partial': False})   # the 10 days just before

    def test_custom_trend_by_day_then_by_week(self):
        [r] = run("""function(){
          const rows = [['2026-11-29', 'foh', 'a', 'A', 'pc', 1, 4, 40], ['2026-11-25', 'boh', 'a', 'A', 'pc', 1, 5, 40], ['2026-11-26', 'foh', 'a', 'A', 'pc', 1, 7, 40]];
          const days = wpCustomTrend(['2026-11-22', '2026-11-30'], rows, 'all');
          const weeks = wpCustomTrend(['2026-10-01', '2026-11-30'], rows, 'all');
          return {days: days.map(b => [b.from, b.total]), first: weeks[0], last: weeks[weeks.length - 1], n: weeks.length};
        }""")
        # Nov 22 (a Sunday, nothing logged) left out; Nov 29 (a Sunday, logged) kept.
        self.assertEqual(r['days'], [['2026-11-23', 0], ['2026-11-24', 0], ['2026-11-25', 5], ['2026-11-26', 7], ['2026-11-27', 0], ['2026-11-28', 0], ['2026-11-29', 4], ['2026-11-30', 0]])
        self.assertEqual([r['first']['from'], r['first']['to'], r['first']['partial'], r['first']['week']], ['2026-10-01', '2026-10-04', True, '2026-09-28'])
        self.assertEqual([r['last']['from'], r['last']['to'], r['last']['partial']], ['2026-11-30', '2026-11-30', True])
        self.assertEqual(r['n'], 10)

    def test_custom_drives_the_waste_summary(self):
        [r] = run("""function(){ wpMode = 'custom'; wpFrom = '2026-11-10'; wpTo = '2026-11-20'; const a = wpCurrentRange();
          wpFrom = '2026-01-01'; wpTo = '2027-01-01'; const b = wpCurrentRange(); wpMode = 'day'; return [a, b]; }""")
        self.assertEqual(r[0], ['2026-11-10', '2026-11-20'])
        self.assertEqual(r[1], ['2026-09-04', '2026-12-03'])   # only the 90 days kept, never past today

    def test_patterns_spanish_in_the_glossary(self):
        es = read('static', 'js', 'spanish.js')
        for en in ('Streaks and patterns', 'Under the limit', 'day in a row', 'days in a row', 'An average day',
                   'Custom', 'From', 'To', 'Last 7 days', 'Last 30 days', 'Last 90 days', 'By day', 'By week'):
            self.assertIn(f"'{en}':", es)

class WasteRowsRoute(unittest.TestCase):
    def setUp(self):
        now = datetime.now(levelset_sync.STORE_TZ)
        at = lambda n, h, m: int((now - timedelta(days=n)).replace(hour=h, minute=m, second=0, microsecond=0).timestamp() * 1000)
        self.today = now.date().isoformat()
        self.waste = {'entries': [
            {'ts': at(0, 9, 2), 'section': 'foh', 'prodId': 'nug', 'name': 'Nugget', 'unit': 'pc', 'qty': 2, 'cost': 1.5, 'who': 'JT', 'id': 'w1'},
            {'ts': at(0, 9, 14), 'section': 'foh', 'prodId': 'nug', 'name': 'Nugget', 'unit': 'pc', 'qty': 1, 'cost': 0.75, 'who': 'AM', 'id': 'w2'},
            {'ts': at(0, 13, 0), 'section': 'boh', 'prodId': 'fil', 'name': 'Filet', 'unit': 'pc', 'qty': 1, 'cost': 2.25},
            {'ts': at(appmod.WASTE_DAYS_KEPT + 1, 11, 0), 'section': 'foh', 'name': 'Old', 'cost': 99},
            {'ts': at(0, 10, 0), 'section': 'foh', 'name': 'Bad', 'cost': 'x'},
            'not an entry',
        ]}
        # Read straight from here: other tests swap _read_sections too.
        appmod._read_sections = lambda: {'waste': self.waste}

    def test_rows_without_initials(self):
        r = appmod.app.test_client().get('/api/waste/rows')
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertEqual(body['kept'], appmod.WASTE_DAYS_KEPT)
        self.assertEqual(body['rows'], [[self.today, 'foh', 'nug', 'Nugget', 'pc', 3, 2.25, 36], [self.today, 'boh', 'fil', 'Filet', 'pc', 1, 2.25, 52]])
        text = json.dumps(body)
        for gone in ('JT', 'AM', 'w1', 'Old', 'Bad'):
            self.assertNotIn(gone, text)

    def test_zipped(self):
        r = appmod.app.test_client().get('/api/waste/rows', headers={'Accept-Encoding': 'gzip'})
        self.assertEqual(r.status_code, 200)   # small replies go as they are; big ones zip like the saved data


class Wiring(unittest.TestCase):
    def test_on_the_waste_panel(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('<div id="wastePeriodRoot"></div>', page)
        self.assertLess(page.index('id="wastePeriodRoot"'), page.index('id="wastePatternsRoot"'))
        self.assertLess(page.index('/static/js/waste-dash.js'), page.index('/static/js/waste-period.js'))
        self.assertIn('<link rel="stylesheet" href="/static/css/waste-period.css">', page)
        self.assertIn("renderWastePeriod()", read('static', 'js', 'waste-log.js'))

    def test_one_date_picker_for_waste(self):
        dash = read('static', 'js', 'waste-dash.js')
        self.assertNotIn('data-wd-preset', dash)
        self.assertIn('wpCurrentRange()', dash)
        self.assertIn('Export CSV', dash)

    def test_kept_days_match(self):
        js = read('static', 'js', 'waste-period.js')
        self.assertIn(f'const WASTE_DAYS_KEPT_CLIENT = {appmod.WASTE_DAYS_KEPT};', js)
        self.assertIn(f'const WASTE_KEEP_DAYS = {appmod.WASTE_DAYS_KEPT};', read('static', 'js', 'waste-dash.js'))

    def test_kitchen_spanish_follows_the_waste_side(self):
        self.assertIn('body.es-off-waste .wp-card .es{display:none;}', read('static', 'css', 'waste-period.css'))

    def test_colours_are_tokens(self):
        css = read('static', 'css', 'waste-period.css')
        import re
        self.assertEqual(re.findall(r'#[0-9a-fA-F]{3,6}\b(?![^{]*rgba)', css.replace('#FFFFFF', '')), [])


if __name__ == '__main__':
    unittest.main()
