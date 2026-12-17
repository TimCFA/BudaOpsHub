"""The roster review in Manage → Uploads (Tim, Dec 17 2026: "fix the UI on how
it displays the shifts" and "flag any differences or updates on schedules so
that I can quickly see which ones are being updated"). Each day of the file is
set against the roster the hub holds: added, new hours and off are marked;
a day with nothing held is the week's first and nothing is marked; hand-added
people are kept and never counted. Names are made up."""
import json
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNNER = os.path.join(ROOT, 'tests', 'truck_runner.js')
JS = os.path.join(ROOT, 'static', 'js', 'weekly-roster-import.js')
CSS = os.path.join(ROOT, 'static', 'css', 'theme-cfa.css')


def run(op, **kw):
    case = {'op': op, **kw}
    out = subprocess.run(['node', RUNNER], input=json.dumps({'cases': [case]}),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)[0]


def diff(held, file):
    return run('c => wriDiff(c.held, c.file)', held=held, file=file)


def P(name, start, end, **kw):
    return {'name': name, 'start': start, 'end': end, **kw}


class Diff(unittest.TestCase):
    def test_first_roster_marks_nothing(self):
        d = diff([], [P('Rita Lane', '6:00a', '2:00p'), P('Nia Fox', '5:00a', '1:00p')])
        self.assertTrue(d['fresh'])
        self.assertEqual([r['kind'] for r in d['rows']], ['same', 'same'])
        self.assertEqual([r['name'] for r in d['rows']], ['Nia Fox', 'Rita Lane'])   # start order

    def test_added_new_hours_and_off(self):
        held = [P('Rita Lane', '6:00a', '2:00p', source='import'),
                P('Nia Fox', '5:00p', '10:00p', source='import'),
                P('Omar Hale', '10:00a', '4:00p', source='import')]
        file = [P('Rita Lane', '6:00a', '2:00p'),
                P('Nia Fox', '4:00p', '10:00p'),
                P('Jo Park', '11:00a', '3:00p')]
        d = diff(held, file)
        kinds = {r['name']: r['kind'] for r in d['rows']}
        self.assertEqual(kinds, {'Rita Lane': 'same', 'Nia Fox': 'time', 'Jo Park': 'new', 'Omar Hale': 'off'})
        self.assertEqual(d['counts'], {'new': 1, 'time': 1, 'off': 1})
        nia = next(r for r in d['rows'] if r['name'] == 'Nia Fox')
        self.assertEqual((nia['span'], nia['was']), ('4p–10p', '5p–10p'))

    def test_same_hours_written_another_way_is_no_change(self):
        d = diff([P('Rita Lane', '6:00 AM', '2:30 PM')], [P('rita lane', '6:00a', '2:30p')])
        self.assertEqual(d['counts'], {'new': 0, 'time': 0, 'off': 0})
        self.assertEqual(d['rows'][0]['span'], '6a–2:30p')
        self.assertEqual(d['rows'][0]['hours'], '8.5h')

    def test_hand_added_people_are_never_counted(self):
        held = [P('Rita Lane', '6:00a', '2:00p', source='import'), P('Kai Moss', '9:00a', '1:00p', source='manual')]
        d = diff(held, [P('Rita Lane', '6:00a', '2:00p'), P('Kai Moss', '7:00a', '3:00p')])
        self.assertEqual([r['name'] for r in d['rows']], ['Rita Lane'])
        self.assertEqual(d['counts'], {'new': 0, 'time': 0, 'off': 0})

    def test_split_shift_and_past_midnight(self):
        split = P('Rita Lane', '5:30a', '3:30p', blocks=[{'start': '5:30a', 'end': '8:00a'}, {'start': '10:00a', 'end': '3:30p'}])
        d = diff([], [split, P('Nia Fox', '4:00p', '12:00a')])
        rows = {r['name']: r for r in d['rows']}
        self.assertEqual(rows['Rita Lane']['span'], '5:30a–8a, 10a–3:30p')
        self.assertEqual(rows['Rita Lane']['hours'], '8h')
        self.assertEqual(rows['Nia Fox']['hours'], '8h')
        self.assertEqual(rows['Nia Fox']['mins'], [{'s': 960, 'e': 1440}])


class TheLook(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with open(JS, encoding='utf-8') as f:
            cls.js = f.read()
        with open(CSS, encoding='utf-8') as f:
            cls.css = f.read()

    def test_review_draws_from_the_diff(self):
        for name in ('function wriWeekReview', 'function wriSummaryHtml', 'function wriDayHtml', 'function wriSideHtml'):
            self.assertIn(name, self.js)
        self.assertIn('wriSummaryHtml(review)', self.js)
        self.assertIn("data-rv-only", self.js)                 # Everyone / Changes
        self.assertNotIn('#FFF3CD', self.js)                   # status colours come from the tokens
        self.assertNotIn('⚠️', self.js)

    def test_opens_on_the_first_changed_day(self):
        self.assertIn("review.find(r => r.changes && !r.fresh)", self.js)

    def test_styles_use_the_status_tokens(self):
        start = self.css.index('/* ===== Roster review =====')
        block = self.css[start:]
        for tok in ('--info-fill', '--warn-fill', '--bad-fill', '--good-fill'):
            self.assertIn(tok, block)
        self.assertIn('@media (min-width:760px)', block)       # the time line is the computer's
        self.assertIn('.rv-line{display:none;}', block)


if __name__ == '__main__':
    unittest.main()
