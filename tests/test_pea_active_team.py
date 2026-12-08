"""Levelset and PEAs list only the team today (Tim, Dec 7 2026: "our Levelset
and PEAs tab includes team members that have long since left ... We can pair
it from our profile list, that should be an exhaustive list").

A Levelset name is listed only when it pairs with someone on Profiles' list
(the clock-in PIN list and the Directors): pea_mine.on_team on the server
(the PEAs page's Insights), peaOnTeam / peaListed in pea-ratings.js (Manage →
Levelset, Team and Raters). Nothing is deleted, and nobody is hidden when the
list isn't in.

Run: python3 -m unittest discover tests   (the page's part needs Node.js)
"""
import json
import os
import shutil
import subprocess
import unittest
from datetime import date, timedelta

import pea_insights
import pea_mine

ROOT = os.path.join(os.path.dirname(__file__), '..')
NODE = shutil.which('node')
JS = os.path.join(ROOT, 'static', 'js', 'pea-ratings.js')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


LEVELSET = ['Jeniree (Jenny) Vasquez', 'Alexander Ovalle Amado', 'Long Gone', 'Casey Example',
            'Makenzie Stone', 'Old Leader']
TEAM = ['Jenny Vasquez', 'Alexander Ovalle', 'Casey Example', 'Makenzi Stone', 'Timothy Lane']


class OnTeam(unittest.TestCase):
    def test_pairs_with_the_profiles_list(self):
        got = pea_mine.on_team(LEVELSET, TEAM, {})
        self.assertEqual(got, {'Jeniree (Jenny) Vasquez', 'Alexander Ovalle Amado', 'Casey Example', 'Makenzie Stone'})

    def test_no_list_hides_nobody(self):
        self.assertIsNone(pea_mine.on_team(LEVELSET, [], {}))
        self.assertIsNone(pea_mine.on_team(LEVELSET, None, {}))

    def test_a_link_made_by_hand(self):
        aliases = {'timothy lane': 'Old Leader'}
        self.assertIn('Old Leader', pea_mine.on_team(LEVELSET, TEAM, aliases))
        aliases = {'casey example': pea_mine.NOT_IN_LEVELSET}
        self.assertNotIn('Casey Example', pea_mine.on_team(LEVELSET, TEAM, aliases))

    def test_a_name_that_could_be_two_keeps_both(self):
        got = pea_mine.on_team(['Ana Ruiz Lopez', 'Ana Ruiz'], ['Ana Ruiz'], {})
        self.assertEqual(got, {'Ana Ruiz Lopez', 'Ana Ruiz'})


def _r(day, employee, leader, position='OMD', overall=2.0, area='FOH'):
    return {'at': f'{day.isoformat()}T12:00', 'date': day.isoformat(), 'employee': employee, 'leader': leader,
            'position': position, 'overall': overall, 'area': area, 'criteria': [overall] * 5}


class Insights(unittest.TestCase):
    def setUp(self):
        self.today = date(2026, 12, 7)
        old = self.today - timedelta(days=60)
        self.ratings = [_r(old, 'Long Gone', 'Old Leader'), _r(old, 'Casey Example', 'Old Leader'),
                        _r(self.today - timedelta(days=2), 'Casey Example', 'Timothy Lane')]

    def _card(self, story, key):
        return next((c for c in story['all']['cards'] if c['key'] == key), None)

    def test_whos_waiting_is_the_team_only(self):
        team = {'Casey Example', 'Timothy Lane'}
        everyone = pea_insights.story(self.ratings, today=self.today, level='lead')
        ours = pea_insights.story(self.ratings, today=self.today, level='lead', team=team)
        self.assertEqual(self._card(everyone, 'reach')['names'][0]['name'], 'Long Gone')
        self.assertEqual(self._card(ours, 'reach')['people'], 1)
        self.assertNotIn('names', self._card(ours, 'reach'))

    def test_pace_still_counts_every_pea(self):
        team = {'Casey Example', 'Timothy Lane'}
        a = self._card(pea_insights.story(self.ratings, today=self.today, team=team), 'pace')
        b = self._card(pea_insights.story(self.ratings, today=self.today), 'pace')
        self.assertEqual(a, b)

    def test_raters_who_left_arent_listed(self):
        recent = [_r(self.today - timedelta(days=d), 'Casey Example', who) for d in range(1, 4)
                  for who in ('Old Leader', 'Timothy Lane')]
        story = pea_insights.story(recent, today=self.today, level='lead', team={'Casey Example', 'Timothy Lane'})
        givers = self._card(story, 'givers')
        self.assertEqual([x['name'] for x in givers['raters']], ['Timothy Lane'])


class Wiring(unittest.TestCase):
    def test_the_board_pairs_with_the_team(self):
        app = read('app.py')
        self.assertIn('team=_pea_on_team(ratings, aliases)', app)
        self.assertIn("if not (_auth_lists().get('pins') or {}):", app)     # no PIN list: nobody hidden

    def test_every_list_uses_one_test(self):
        js = read('static', 'js', 'pea-ratings.js')
        self.assertIn('const people = peaStrengthListed();', js)
        self.assertIn('peaListed(n)).sort', js)                          # By person
        self.assertIn('data-pea-team-link', js)                           # the hidden names, and a way to link one
        tp = read('static', 'js', 'team-pea.js')
        self.assertIn('Object.keys(now).filter(tpListed)', tp)            # Team
        self.assertIn('tpListed(n)) names.set', tp)                       # Raters
        self.assertIn('!peaListed(peaName)', read('static', 'js', 'all-green.js'))


RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const js = fs.readFileSync(process.argv[1], 'utf8');
const from = js.indexOf('function peaNameTokens'), to = js.indexOf('// ----- Name Matching card (Manage)');
const ctx = JSON.parse(fs.readFileSync(0, 'utf8'));
vm.createContext(ctx);
vm.runInContext(js.slice(from, to), ctx);
vm.runInContext('peaAliasesShown = () => peaNameAliases; peaNameAliases = ALIASES || {}; teamHasLeft = n => (LEFT || []).includes(n);', ctx);
process.stdout.write(JSON.stringify(vm.runInContext('NAMES.filter(peaListed)', ctx)));
"""


def listed(names, pins, directors=(), aliases=None, left=()):
    ctx = {'NAMES': names, 'ALIASES': aliases or {}, 'LEFT': list(left),
           'tmPinNames': [{'name': n} for n in pins] if pins is not None else None}
    script = RUNNER.replace("vm.runInContext('peaAliasesShown",
                            f"vm.runInContext('dirList = () => {json.dumps([{'name': d} for d in directors])};', ctx);\n"
                            "vm.runInContext('peaAliasesShown")
    done = subprocess.run([NODE, '-e', script, JS], input=json.dumps(ctx), capture_output=True, text=True, check=True)
    return json.loads(done.stdout)


@unittest.skipUnless(NODE, 'Node.js not installed')
class Page(unittest.TestCase):
    def test_pairs_like_the_server(self):
        self.assertEqual(listed(LEVELSET, TEAM), ['Jeniree (Jenny) Vasquez', 'Alexander Ovalle Amado', 'Casey Example', 'Makenzie Stone'])

    def test_directors_count(self):
        self.assertIn('Old Leader', listed(LEVELSET, TEAM, directors=['Old Leader']))

    def test_no_pin_list_yet_hides_nobody(self):
        self.assertEqual(listed(LEVELSET, None), LEVELSET)

    def test_linked_by_hand_and_logged_as_left(self):
        self.assertIn('Old Leader', listed(LEVELSET, TEAM, aliases={'timothy lane': 'Old Leader'}))
        self.assertNotIn('Casey Example', listed(LEVELSET, TEAM, left=['Casey Example']))


if __name__ == '__main__':
    unittest.main()
