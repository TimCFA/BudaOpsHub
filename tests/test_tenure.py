"""Tenure (Tim, Dec 9 2026: "a way to analyze our tenure of our team, who is
within their first 90 days, 180 days, 2 years, etc"): a view of Profiles
(static/js/tenure.js, drawn by profiles.js), Team Leads and up by Profiles'
own list (/api/profiles). Runs tenure.js in node. Names are made up.

Run: python3 -m unittest discover tests
"""
import json
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def node(expr):
    js = ("const t = require(%s);\n"
          "process.stdout.write(JSON.stringify((() => { %s })()));") % (json.dumps(os.path.join(ROOT, 'static/js/tenure.js')), expr)
    out = subprocess.run(['node', '-e', 'global.document = {addEventListener(){}};\n' + js],
                         capture_output=True, text=True, timeout=30)
    if out.returncode:
        raise AssertionError(out.stderr)
    return json.loads(out.stdout)


NOW = '2026-12-09'
PEOPLE = [
    {'name': 'Ana Ruiz', 'role': 'member', 'hireDate': '2026-11-30', 'side': 'foh'},      # day 10
    {'name': 'Ben Cole', 'role': 'trainer', 'hireDate': '2026-09-11', 'side': 'boh'},     # day 90: still in the first 90
    {'name': 'Cam Diaz', 'role': 'member', 'hireDate': '2026-09-10', 'side': 'foh'},      # day 91: 90 to 180
    {'name': 'Dee Fox', 'role': 'lead', 'hireDate': '2025-12-09', 'side': 'foh'},         # one year today
    {'name': 'Eli Gray', 'role': 'member', 'hireDate': '2024-12-10', 'side': 'boh'},      # 2 years tomorrow
    {'name': 'Fay Hall', 'role': 'director', 'director': True, 'hireDate': '2019-01-01', 'side': ''},
    {'name': 'Gus Ives', 'role': 'member', 'hireDate': '', 'side': 'foh'},
    {'name': 'Hal Jay', 'role': 'member', 'hireDate': '2027-01-04', 'side': 'foh'},       # starts later: no band
]


@unittest.skipUnless(shutil.which('node'), 'node not installed')
class TheBands(unittest.TestCase):
    def test_the_starting_bands(self):
        bands = node('return t.TN_BANDS.map(b => [b.label, b.under || ""])')
        self.assertEqual(bands, [['First 90 days', '90d'], ['90 to 180 days', '180d'], ['180 days to 1 year', '1y'],
                                 ['1 to 2 years', '2y'], ['2 to 5 years', '5y'], ['5 years and up', '']])

    def test_each_hire_date_falls_in_one_band(self):
        got = node('return %s.map(p => t.tnBandOf(p.hireDate, %s))' % (json.dumps(PEOPLE), json.dumps(NOW)))
        self.assertEqual(got, ['d90', 'd90', 'd180', 'y2', 'y2', 'y5p', '', ''])

    def test_dates_add_by_the_calendar(self):
        self.assertEqual(node('return [t.tnAdd("2024-02-29", "1y"), t.tnAdd("2026-01-31", "1m"), t.tnAdd("2026-12-01", "90d")]'),
                         ['2025-02-28', '2026-02-28', '2027-03-01'])

    def test_how_long_reads_like_profiles(self):
        got = node('return ["2026-11-30", "2026-03-15", "2024-12-10", "2019-01-01"].map(h => t.tnLength(h, %s))' % json.dumps(NOW))
        self.assertEqual(got, ['Day 10', '8 mo', '1 yr 11 mo', '7 yrs 11 mo'])


@unittest.skipUnless(shutil.which('node'), 'node not installed')
class TheSummary(unittest.TestCase):
    def summary(self, side='all', role='all'):
        return node('const s = t.tnSummary(t.tnPick(%s, %s, %s), %s); return {bands: s.bands.map(b => b.people.map(p => p.name)), '
                    'soon: s.soon.map(x => [x.p.name, x.next.under, x.next.days]), missing: s.missing.map(p => p.name), dated: s.dated, median: s.median}'
                    % (json.dumps(PEOPLE), json.dumps(side), json.dumps(role), json.dumps(NOW)))

    def test_counts_names_and_who_has_no_date(self):
        s = self.summary()
        self.assertEqual(s['bands'], [['Ana Ruiz', 'Ben Cole'], ['Cam Diaz'], [], ['Dee Fox', 'Eli Gray'], [], ['Fay Hall']])
        self.assertEqual(s['missing'], ['Gus Ives', 'Hal Jay'])
        self.assertEqual(s['dated'], 6)

    def test_coming_up_is_the_next_line_within_30_days(self):
        self.assertEqual(self.summary()['soon'], [['Ben Cole', '90d', 1], ['Eli Gray', '2y', 1]])

    def test_side_and_role_filters(self):
        self.assertEqual(self.summary(side='boh')['bands'][0], ['Ben Cole'])
        self.assertEqual(self.summary(role='leader')['bands'], [[], [], [], ['Dee Fox'], [], ['Fay Hall']])
        self.assertEqual(self.summary(role='trainer')['missing'], [])

    def test_a_team_lead_gets_no_leaders_chip_and_no_import(self):
        lead = node('return t.tnHtml(%s, {now: %s, full: false})' % (json.dumps(PEOPLE), json.dumps(NOW)))
        full = node('return t.tnHtml(%s, {now: %s, full: true})' % (json.dumps(PEOPLE), json.dumps(NOW)))
        self.assertNotIn('data-tn-role="leader"', lead)
        self.assertNotIn('Import hire dates', lead)
        self.assertIn('data-tn-role="leader"', full)
        self.assertIn('data-pf-view="team"', full)
        self.assertIn('data-pf-open="Ana Ruiz"', full)   # a name opens their profile


class TheWiring(unittest.TestCase):
    def test_loaded_after_profiles(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertLess(html.index('/static/js/profiles.js'), html.index('/static/js/tenure.js'))
        self.assertIn('/static/css/tenure.css', html)

    def test_a_view_of_profiles_with_its_own_address(self):
        js = read('static/js', 'profiles.js')
        self.assertIn("const PF_TENURE_HASH = 'tenure'", js)
        self.assertIn("['tenure', 'Tenure']", js)
        self.assertIn('tnHtml(pfPeople()', js)       # Profiles' list: the PIN list and the Directors, leavers out
        self.assertIn('function pfTenureShown(){ return pfMayList()', js)   # Team Leads and up

    def test_a_row_on_talent_and_found_by_hub_search(self):
        nav = read('static/js', 'bottom-nav.js')
        self.assertRegex(nav, r"\{key: 'tenure', label: 'Tenure'.*\n\s*shown: \(\) => typeof pfTenureShown")
        self.assertRegex(nav, r"headcount: \{[^\n]*find: '[^']*tenure")

    def test_bands_are_one_list_to_change(self):
        js = read('static/js', 'tenure.js')
        self.assertEqual(len(re.findall(r'^const TN_BANDS = \[', js, re.M)), 1)


if __name__ == '__main__':
    unittest.main()
