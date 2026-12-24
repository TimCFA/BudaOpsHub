"""The PEA scores board on the PEAs page (Tim, Dec 23 2026: "Build it as
mocked up"; pea_scores.py, app.py /api/pea/scores,
static/js/pea-scores-board.js). People / Position / Leaders as Levelset's
own board; a score is the latest 4 PEAs at a position; 90 days / This month
changes only the counts; Leaders for Team Leads and up, a director's PEAs
given for directors only; notes through /api/pea/history, My PEAs' rule.

Names are made up.
"""
import json
import os
import re
import subprocess
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import pea_scores  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
read = lambda *p: open(os.path.join(ROOT, *p), encoding='utf-8').read()
TODAY = date(2026, 12, 24)


def pea(at, emp, pos, lead, steps, area='FOH', role='Team Member'):
    return {'at': at, 'employee': emp, 'role': role, 'leader': lead, 'position': pos,
            'criteria': steps, 'overall': round(sum(steps) / 5, 2), 'area': area}


LIVE = [
    pea('2026-12-22T12:00', 'Maya Reyes', 'Bagging', 'Jordan Ellis', [3, 3, 3, 3, 3]),
    pea('2026-12-10T12:00', 'Maya Reyes', 'Bagging', 'Jordan Ellis', [2, 2, 2, 2, 2]),
    pea('2026-11-30T12:00', 'Maya Reyes', 'Bagging', 'Sam Patel', [2, 2, 2, 2, 2]),
    pea('2026-11-02T12:00', 'Maya Reyes', 'Bagging', 'Sam Patel', [3, 3, 3, 3, 3]),
    pea('2026-08-01T12:00', 'Maya Reyes', 'Bagging', 'Sam Patel', [1, 1, 1, 1, 1]),   # fifth: not in the score
    pea('2026-12-20T15:00', 'Lena Brooks', 'Drinks 1/3', 'Dana Cole', [1, 2, 2, 2, 1]),
    pea('2026-12-18T09:00', 'Diego Ramos', 'Breader', 'Jordan Ellis', [3, 3, 2, 3, 3], area='BOH'),
    pea('2026-12-01T09:00', 'Old Hand', 'Bagging', 'Jordan Ellis', [3, 3, 3, 3, 3]),
]
SAVED = {'peaRatings': {'names': ['Maya Reyes', 'Jordan Ellis'], 'roles': ['Team Member'], 'positions': ['Bagging'],
                        'rows': [['2026-12-22T12:00', 0, 0, 1, 0, 3, 3, 3, 3, 3, 3.0]],   # also live: once
                        'labels': {'Bagging': ['A', 'B', 'C', 'D', 'E']}}}


class Board(unittest.TestCase):
    def test_latest_four_and_counts(self):
        b = pea_scores.board(SAVED, LIVE, today=TODAY)
        maya = next(p for p in b['sides']['foh']['people'] if p['name'] == 'Maya Reyes')
        s = maya['scores']['Bagging']
        self.assertEqual(s['score'], 2.5)
        self.assertEqual(s['ticks'], [3.0, 2.0, 2.0, 3.0])
        self.assertEqual(s['n90'], 4)          # Aug is past 90 days
        self.assertEqual(s['nMonth'], 2)
        self.assertEqual(b['labels'], {'Bagging': ['A', 'B', 'C', 'D', 'E']})
        self.assertEqual(b['recent'], 4)

    def test_sides(self):
        b = pea_scores.board({}, LIVE, today=TODAY)
        self.assertEqual([p['name'] for p in b['sides']['boh']['people']], ['Diego Ramos'])
        self.assertNotIn('Breader', b['sides']['foh']['positions'])
        self.assertEqual(b['sides']['foh']['positions'][:2], ['Drinks 1/3', 'Bagging'])

    def test_only_the_team_and_hidden_raters(self):
        team = {'Maya Reyes', 'Lena Brooks', 'Diego Ramos', 'Jordan Ellis', 'Sam Patel', 'Dana Cole'}
        b = pea_scores.board({}, LIVE, today=TODAY, team=team, hidden_raters={'Dana Cole'})
        foh = b['sides']['foh']
        self.assertNotIn('Old Hand', [p['name'] for p in foh['people']])
        leads = {l['name']: l for l in foh['leaders']}
        self.assertNotIn('Dana Cole', leads)
        self.assertEqual(leads['Jordan Ellis']['n90'], 2)
        self.assertLessEqual(len(leads['Jordan Ellis']['latest']), pea_scores.LEADER_LATEST)

    def test_no_leaders_without_raters(self):
        b = pea_scores.board({}, LIVE, today=TODAY, raters=False)
        self.assertEqual(b['sides']['foh']['leaders'], [])
        self.assertFalse(b['raters'])

    def test_no_notes_and_keeps_nothing(self):
        live = [dict(LIVE[0], note='private')]
        self.assertNotIn('private', json.dumps(pea_scores.board({}, live, today=TODAY)))
        self.assertNotIn('db.reference', read('pea_scores.py'))


class Route(unittest.TestCase):
    def setUp(self):
        self.c = appmod.app.test_client()
        self.saved = (appmod._read_sections, appmod._pea_on_team, appmod.levelset_sync.configured_token,
                      appmod._pea_board_ratings, appmod._director_names)
        appmod._read_sections = lambda: {'pea': {}}
        appmod._pea_on_team = lambda ratings, aliases: None
        appmod.levelset_sync.configured_token = lambda: 'tok'
        appmod._pea_board_ratings = lambda token, now=None: (LIVE, 0, None)
        appmod._director_names = lambda: {'dana cole'}

    def tearDown(self):
        (appmod._read_sections, appmod._pea_on_team, appmod.levelset_sync.configured_token,
         appmod._pea_board_ratings, appmod._director_names) = self.saved

    def as_(self, **sess):
        with self.c.session_transaction() as s:
            s.clear()
            s.update(sess)

    def leaders(self):
        r = self.c.get('/api/pea/scores')
        self.assertEqual(r.status_code, 200)
        return r.get_json()

    def test_team_members_and_signed_out_get_nothing(self):
        for sess in ({}, {'user': {'name': 'Lena Brooks', 'role': 'member', 'via': 'pin'}}, {'device': {'id': 'd1'}}):
            self.as_(**sess)
            r = self.c.get('/api/pea/scores')
            self.assertEqual(r.status_code, 403, sess)
            self.assertNotIn('Maya', r.get_data(as_text=True))

    def test_trainer_has_scores_but_no_leaders(self):
        self.as_(user={'name': 'Jordan Ellis', 'role': 'trainer', 'via': 'pin'})
        d = self.leaders()
        self.assertFalse(d['raters'])
        self.assertEqual(d['sides']['foh']['leaders'], [])
        self.assertTrue(d['sides']['foh']['people'])
        self.assertIn('levelsetUrl', d)

    def test_a_lead_sees_leaders_but_never_a_directors(self):
        self.as_(user={'name': 'Sam Patel', 'role': 'lead', 'via': 'pin'})
        d = self.leaders()
        self.assertTrue(d['raters'])
        names = [l['name'] for l in d['sides']['foh']['leaders']]
        self.assertIn('Jordan Ellis', names)
        self.assertNotIn('Dana Cole', names)
        self.as_(manager=True)                      # the shared manager PIN is not a director
        self.assertNotIn('Dana Cole', [l['name'] for l in self.leaders()['sides']['foh']['leaders']])

    def test_a_director_sees_directors(self):
        self.as_(manager=True, user={'name': 'Dana Cole', 'role': 'director', 'via': 'pin'})
        self.assertIn('Dana Cole', [l['name'] for l in self.leaders()['sides']['foh']['leaders']])


class Page(unittest.TestCase):
    def test_wired_on_the_peas_page(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('/static/js/pea-scores-board.js', page)
        self.assertIn('/static/css/pea-scores-board.css', page)
        self.assertLess(page.index('pea-scores-board.js'), page.index('/static/js/pea-board.js'))
        board = read('static', 'js', 'pea-board.js')
        self.assertIn('const PSC_LEVELSET_EMBED = false', board)
        self.assertIn('psbHtml()', board)

    def test_reads_as_view_as_and_keeps_nothing(self):
        src = read('static', 'js', 'pea-scores-board.js')
        self.assertIn('vaUrl', src)
        self.assertIn('/api/pea/history?name=', src)
        self.assertNotIn('localStorage', src)
        self.assertNotRegex(src, r'(?<![\w.])confirm\(')

    def test_tiers_match_the_hub(self):
        src = read('static', 'js', 'pea-scores-board.js')
        self.assertIn('PSB_CRUSHING = 2.75, PSB_RISE = 1.75', src)
        tiers = read('pea_mine.py')
        self.assertIn('2.75', tiers)
        self.assertIn('1.75', tiers)

    def test_draws_every_tab_on_phone_and_computer(self):
        board = pea_scores.board(SAVED, LIVE, today=TODAY)
        hist = {'name': 'Maya Reyes', 'notes': True, 'ratings': [
            {'at': '2026-12-22T12:00', 'position': 'Bagging', 'overall': 3.0, 'steps': [3, 3, 3, 3, 3], 'rater': 'Jordan Ellis', 'note': 'Kept <b>bags</b> staged.'}]}
        runner = r"""
const fs = require('fs'), vm = require('vm');
const ctx = {console, window: {innerWidth: 0, addEventListener(){}}, document: {addEventListener(){}, getElementById(){ return null; }, querySelector(){ return null; }},
  fetch: () => new Promise(() => {}), setTimeout, URL};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const d = JSON.parse(process.argv[2]), h = JSON.parse(process.argv[3]);
vm.runInContext('psbData = ' + JSON.stringify(d) + '; psbAt = Date.now(); psbHist["Maya Reyes"] = {data: ' + JSON.stringify(h) + '};', ctx);
const out = {};
for(const w of [393, 1280]){
  ctx.window.innerWidth = w;
  for(const tab of ['people', 'position', 'leaders']){
    vm.runInContext(`psbTab = '${tab}'; psbOpen = ''; psbPos.foh = 'Bagging';`, ctx);
    out[w + tab] = vm.runInContext('psbHtml()', ctx);
    vm.runInContext(`psbOpen = '${tab === 'leaders' ? 'Jordan Ellis' : 'Maya Reyes'}'; psbOpenPea = 0;`, ctx);
    out[w + tab + 'open'] = vm.runInContext('psbHtml()', ctx);
  }
}
console.log(JSON.stringify(out));
"""
        res = subprocess.run(['node', '-e', runner, os.path.join(ROOT, 'static', 'js', 'pea-scores-board.js'),
                              json.dumps(board), json.dumps(hist)], capture_output=True, text=True, timeout=60)
        self.assertEqual(res.returncode, 0, res.stderr)
        out = json.loads(res.stdout)
        self.assertIn('2.50', out['1280people'])                 # Maya's Bagging, latest 4
        self.assertIn('Find a name', out['1280people'])
        self.assertNotIn('Find a name', out['393people'])
        self.assertIn('Maya R.', out['393people'])
        self.assertIn('Kept &lt;b&gt;bags&lt;/b&gt; staged.', out['1280peopleopen'])   # the note, escaped
        self.assertIn('psb-sheet', out['393peopleopen'])
        self.assertIn('psb-navy', out['393positionopen'])
        self.assertIn('Team average', out['1280position'])
        self.assertIn('Last ', out['1280leadersopen'])
        self.assertIn('No PEAs yet', out['393position'])        # Lena has none at Bagging


if __name__ == '__main__':
    unittest.main()
