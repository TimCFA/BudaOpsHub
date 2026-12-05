"""PEAs → Insights (Tim, Dec 4 2026): the story the ratings tell, in place of
the hub's own board. pea_insights.py writes it; pea-board.js draws it."""
import os
import random
import re
import unittest
from datetime import date, timedelta

import pea_insights

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TODAY = date(2026, 12, 5)
FOH = ['iPOS', 'Bagging', 'Drinks 1/3', 'Drinks 2', 'OMD']
BOH = ['Breader', 'Primary', 'Secondary', 'Machines', 'Fries']
RATERS = ['Lead Alpha', 'Lead Bravo', 'Lead Charlie', 'Lead Delta', 'Trainer Echo']


def made_up(seed=3):
    """90 days of made-up ratings: Drinks 2 slipping, the last four people
    unrated for a month, Lead Delta scoring high."""
    rnd = random.Random(seed)
    people = [f'Person {i:02d}' for i in range(24)]
    out = []
    for d in range(90):
        day = TODAY - timedelta(days=89 - d)
        if day.weekday() == 6:
            continue
        for _ in range(6 + (3 if d > 60 else 0)):
            who = rnd.choice(people[:-4] if d > 55 else people)
            side = FOH if int(who[-2:]) % 2 == 0 else BOH
            pos = rnd.choice(side)
            rater = rnd.choices(RATERS, weights=[5, 4, 3, 2, 2])[0]
            base = 2.2 + (-0.5 * d / 90 if pos == 'Drinks 2' else 0.2 * d / 90) + (0.5 if rater == 'Lead Delta' else 0)
            crit = [min(3, max(1, round(base + rnd.gauss(0, 0.3) - (0.6 if i == 2 else 0)))) for i in range(5)]
            out.append({'at': f'{day.isoformat()}T{rnd.choice([8, 12, 13, 19]):02d}:15', 'employee': who,
                        'leader': rater, 'position': pos, 'criteria': crit, 'overall': round(sum(crit) / 5, 2),
                        'area': 'FOH' if pos in FOH else 'BOH'})
    return out


def card(story, key, scope='all'):
    return next((c for c in story[scope]['cards'] if c['key'] == key), None)


class StoryTests(unittest.TestCase):
    def setUp(self):
        self.rows = made_up()

    def test_three_scopes_and_two_chapters(self):
        s = pea_insights.story(self.rows, today=TODAY, level='director')
        self.assertEqual(set(s), {'all', 'foh', 'boh'})
        for scope in s.values():
            self.assertTrue(scope['cards'])
            self.assertLessEqual(len(scope['summary']), 3)
            for c in scope['cards']:
                self.assertIn(c['chapter'], ('completions', 'scores'))
                self.assertIn(c['tone'], ('good', 'bad', 'info'))
                self.assertTrue(c['headline'] and c['detail'])
        # The kitchen's story is only the kitchen's.
        where = card(s, 'where', 'boh')
        self.assertTrue(all(p['side'] == 'boh' for p in where['positions']))

    def test_team_sees_no_names(self):
        s = pea_insights.story(self.rows, today=TODAY, level='team')
        keys = {c['key'] for c in s['all']['cards']}
        self.assertNotIn('givers', keys)
        self.assertNotIn('calibration', keys)
        self.assertNotIn('names', card(s, 'reach'))
        self.assertNotIn('upNames', card(s, 'people'))
        text = repr(s)
        for name in RATERS + ['Person 2', 'Person 1']:
            self.assertNotIn(name, text)

    def test_leads_get_names_and_calibration(self):
        # Tim, Dec 4 2026: rater variance "potentially only seen by team leads and directors".
        s = pea_insights.story(self.rows, today=TODAY, level='lead')
        self.assertTrue(card(s, 'reach')['names'])
        self.assertIsNotNone(card(s, 'givers'))
        self.assertIn('upNames', card(s, 'people'))
        self.assertIsNotNone(card(s, 'calibration'))

    def test_calibration(self):
        s = pea_insights.story(self.rows, today=TODAY, level='director')
        cal = card(s, 'calibration')
        top = cal['raters'][0]
        self.assertEqual(top['name'], 'Lead Delta')
        self.assertGreater(top['gap'], 0.35)
        self.assertGreater(top['sameGap'], 0.3)       # same person, same position, within two weeks
        self.assertEqual(top['lean'], 'generous')
        self.assertEqual(cal['tone'], 'bad')
        self.assertIn('Lead D.', cal['headline'])
        self.assertIn('more generous', cal['headline'])
        # Most generous first; the others in step.
        self.assertTrue(all(r['lean'] == 'even' for r in cal['raters'][1:]))
        # One to one is symmetric and needs PAIR_N comparisons.
        vs = {(r['name'], v['name']): v for r in cal['raters'] for v in r['vs']}
        for (a, b), v in vs.items():
            self.assertGreaterEqual(v['n'], pea_insights.PAIR_N)
            if (b, a) in vs:
                self.assertAlmostEqual(v['gap'], -vs[(b, a)]['gap'], places=2)
                self.assertEqual(v['n'], vs[(b, a)]['n'])
        self.assertTrue(all(v['gap'] > 0 for k, v in vs.items() if k[0] == 'Lead Delta'))
        # Each pair once, the higher rater first.
        self.assertTrue(all(p['gap'] >= 0 for p in cal['pairs']))
        self.assertEqual(cal['pairs'][0]['a'], 'Lead Delta')

    def test_calibration_compares_the_same_person_only_close_in_time(self):
        base = {'employee': 'P', 'position': 'OMD', 'area': 'FOH', 'criteria': [2] * 5}
        rows = []
        for i in range(10):
            rows.append(dict(base, at=f'2026-11-{10 + i:02d}T12:00', leader='Rater A', overall=3))
            rows.append(dict(base, at=f'2026-11-{10 + i:02d}T13:00', leader='Rater B', overall=2))
        # Rater C rated P on OMD, but months earlier: no one to one.
        rows += [dict(base, at=f'2026-09-{10 + i:02d}T12:00', leader='Rater C', overall=1) for i in range(10)]
        cal = card(pea_insights.story(rows, today=TODAY, level='lead'), 'calibration')
        by = {r['name']: r for r in cal['raters']}
        self.assertEqual(by['Rater A']['sameGap'], 1.0)
        self.assertEqual(by['Rater B']['sameGap'], -1.0)
        self.assertIsNone(by['Rater C']['sameGap'])
        self.assertEqual([v['name'] for v in by['Rater A']['vs']], ['Rater B'])
        self.assertEqual(by['Rater A']['vs'][0]['gap'], 1.0)

    def test_unknown_level_is_team(self):
        s = pea_insights.story(self.rows, today=TODAY, level='owner')
        self.assertIsNone(card(s, 'givers'))

    def test_the_story_it_tells(self):
        s = pea_insights.story(self.rows, today=TODAY, level='lead',
                               labels={'Drinks 2': ['Set up', 'Ice', 'Lids', 'Hand-off', 'Stock']})
        d2 = next(m for m in card(s, 'movers')['positions'] if m['position'] == 'Drinks 2')
        self.assertLess(d2['move'], -0.15)
        movers = card(s, 'movers', 'foh')
        self.assertIn('Drinks 2 is slipping', movers['headline'])
        self.assertEqual(movers['tone'], 'bad')
        reach = card(s, 'reach')
        self.assertEqual(reach['waiting'], 4)
        self.assertEqual(len(reach['names']), 4)
        pace = card(s, 'pace')
        self.assertEqual(len(pace['weeks']), 13)
        self.assertEqual(pace['tone'], 'good')   # more PEAs a day lately
        # The third step is scored lowest everywhere; its name comes from the labels.
        hold = card(s, 'holding')
        d2 = next(p for p in hold['positions'] if p['position'] == 'Drinks 2')
        self.assertEqual(d2['step'], 'Lids')
        # Two that need someone at most lead the summary.
        tones = [x['tone'] for x in s['all']['summary']]
        self.assertLessEqual(tones.count('bad'), 2)

    def test_self_ratings_dont_count_as_giving(self):
        rows = [dict(r, leader=r['employee']) for r in self.rows]
        s = pea_insights.story(rows, today=TODAY, level='director')
        self.assertIsNone(card(s, 'givers'))
        self.assertIsNone(card(s, 'calibration'))

    def test_nothing_rated(self):
        s = pea_insights.story([], today=TODAY, level='director')
        self.assertEqual(s['all'], {'cards': [], 'summary': [], 'ratings': 0})
        # Bad rows are dropped, not a crash.
        s = pea_insights.story([{'employee': 'X'}, None, 'x'], today=TODAY)
        self.assertEqual(s['all']['ratings'], 0)

    def test_dayparts(self):
        self.assertEqual(pea_insights.daypart_of({'at': '2026-12-01T05:30'}), 'Dinner')
        self.assertEqual(pea_insights.daypart_of({'at': '2026-12-01T10:29'}), 'Breakfast')
        self.assertEqual(pea_insights.daypart_of({'at': '2026-12-01T10:30'}), 'Lunch')
        self.assertEqual(pea_insights.daypart_of({'at': '2026-12-01T17:00'}), 'Dinner')
        import huddle_api
        # Know the Numbers' four dayparts, by name and start.
        def mins(t):
            h, m = t.split(':')
            return int(h) * 60 + int(m)
        self.assertEqual([(n, m) for n, m in pea_insights.DAYPARTS],
                         [(n.split(' (')[0], mins(t)) for n, t in huddle_api.DAYPARTS])

class WiringTests(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(ROOT, 'app.py'), encoding='utf-8') as f:
            self.app = f.read()
        with open(os.path.join(ROOT, 'static', 'js', 'pea-board.js'), encoding='utf-8') as f:
            self.js = f.read()

    def test_server_sends_the_story_by_level(self):
        body = self.app[self.app.index('def pea_board_get'):]
        body = body[:body.index('\ndef ')]
        self.assertIn("pea_insights.story(ratings, today=today, level=level", body)
        self.assertIn("'director' if session.get('manager') else 'lead' if _lead_or_up() else 'team'", body)

    def test_board_off_and_kept(self):
        self.assertIn('const PSC_BOARD_SHOWN = false;', self.js)
        for kept in ('function pscPeopleHtml', 'function pscPositionsHtml', 'function pscCompareHtml'):
            self.assertIn(kept, self.js)
        self.assertIn('if(!PSC_BOARD_SHOWN){', self.js)
        self.assertIn('pscInsightsHtml(d)', self.js)

    def test_every_card_has_a_label_and_a_chart(self):
        keys = set(re.findall(r"_card\('(\w+)'", open(os.path.join(ROOT, 'pea_insights.py'), encoding='utf-8').read()))
        self.assertEqual(len(keys), 10)
        for k in keys:
            self.assertRegex(self.js, rf"\b{k}: '")
            self.assertIn(f"case '{k}':", self.js)

    def test_shorter_by_choice(self):
        # Tim, Dec 5 2026: "a way to minimize it per the preference of whoever is using it".
        for bit in ("{key: 'overview', label: 'Overview'}", "label: 'Who rates'", 'data-psi-toggle', 'data-psi-go',
                    'data-psi-all', "PSC_INS_TAB_KEY = 'cfaBudaPeaInsTab'", "PSC_INS_OPEN_KEY = 'cfaBudaPeaInsOpen'",
                    "const PSC_RATER_CARDS = ['givers', 'calibration'];"):
            self.assertIn(bit, self.js)
        # A folded card draws no chart; an open one does.
        card = self.js[self.js.index('function pscInsightCard'):]
        card = card[:card.index('\n}\n')]
        self.assertIn("${open ? `<div class=\"psi-ev\">${pscEvidence(c)}</div>", card)

    def test_home_line_still_reads_the_month(self):
        self.assertIn('const m = pscData.month;', self.js)


if __name__ == '__main__':
    unittest.main()
