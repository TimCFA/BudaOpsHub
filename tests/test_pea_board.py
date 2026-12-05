"""PEA Scores (Tim, Dec 1 2026): the live PEA scoreboard on its own page,
easier to reach than the Levelset frame inside Scoreboard → TX, for Team
Leads and up. The server reads Levelset (pea_board.py, app.py
/api/pea/board); a Team Lead gets the cut Set Ups gives them (no leader's
scores); nobody gets a rater or a note.

Names are made up.
"""
import json
import os
import re
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import levelset_sync  # noqa: E402
import pea_board  # noqa: E402
import pea_mine  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


def r(at, who, role, pos, overall, area='FOH', rater='Dana Reyes'):
    return {'at': at, 'employee': who, 'role': role, 'leader': rater, 'position': pos,
            'criteria': [3, 3, 3, 3, 3], 'overall': overall, 'area': area}


RATINGS = [
    r('2026-11-02T10:00', 'Ana Ruiz', 'Team Member', 'iPOS', 2.0),
    r('2026-11-20T10:00', 'Ana Ruiz', 'Team Member', 'iPOS', 3.0),
    r('2026-11-29T10:00', 'Ana Ruiz', 'Team Member', 'Bagging', 1.5),
    r('2026-11-28T10:00', 'Ben Cole', 'Trainer', 'Breader', 2.9, 'BOH'),
    r('2026-11-28T11:00', 'Ben Cole', 'Trainer', 'Trainer', 2.6, 'BOH'),
    r('2026-11-10T10:00', 'Lee Park', 'Team Lead', 'iPOS', 3.0),
    # A position the hub doesn't know goes by the side Levelset sent it on.
    r('2026-11-30T10:00', 'Cruz Vega', 'Team Member', 'Dish Pit', 2.2, 'BOH'),
]
TODAY = date(2026, 12, 1)


class Board(unittest.TestCase):
    def test_groups_match_the_page(self):
        js = read('static', 'js', 'pea-ratings.js')
        groups = re.search(r'const PEA_POSITION_GROUPS = \[([\s\S]*?)\n\];', js).group(1)
        got = [(k, tuple(p.strip().strip("'") for p in ps.split(',')))
               for k, ps in re.findall(r"key: '(\w+)'.*?positions: \[([^\]]*)\]", groups)]
        got = [(k, ps if ps != ('PEA_3H_WEEK',) else ('3H Week',)) for k, ps in got]
        self.assertEqual(got, [(k, ps) for k, ps in pea_board.POSITION_GROUPS])

    def test_a_team_lead_sees_no_leader(self):
        b = pea_board.board(RATINGS, full=False, today=TODAY)
        names = {p['name'] for s in b['sides'].values() for p in s['people']}
        self.assertEqual(names, {'Ana Ruiz', 'Ben Cole', 'Cruz Vega'})
        self.assertFalse(b['full'])

    def test_a_director_sees_everyone(self):
        b = pea_board.board(RATINGS, full=True, today=TODAY)
        self.assertIn('Lee Park', [p['name'] for p in b['sides']['foh']['people']])

    def test_never_a_rater(self):
        for full in (True, False):
            self.assertNotIn('Dana Reyes', json.dumps(pea_board.board(RATINGS, full=full, today=TODAY)))

    def test_scores_sides_and_counts(self):
        s = pea_board.board(RATINGS, full=False, today=TODAY)['sides']
        ana = s['foh']['people'][0]
        self.assertEqual(ana['name'], 'Ana Ruiz')
        # The hub's order of positions; a position's score is its latest five averaged.
        self.assertEqual([(c['position'], c['avg'], c['tier'], c['total']) for c in ana['positions']],
                         [('iPOS', 2.5, 'rise', 2), ('Bagging', 1.5, 'notyet', 1)])
        self.assertEqual(s['foh']['counts'], {'crushing': 0, 'rise': 1, 'notyet': 1})
        self.assertEqual([p['name'] for p in s['boh']['people']], ['Ben Cole', 'Cruz Vega'])
        self.assertEqual([p['position'] for p in s['boh']['positions']], ['Breader', 'Dish Pit'])
        self.assertEqual([(p['position'], p['counts']) for p in s['more']['positions']],
                         [('Trainer', {'crushing': 0, 'rise': 1, 'notyet': 0})])
        # PEAs in the last seven days (Nov 25 to Dec 1).
        self.assertEqual((s['foh']['week'], s['boh']['week'], s['more']['week']), (1, 2, 1))

    def test_a_positions_trend_by_week(self):
        # Compare (Tim, Dec 3 2026): every rating a position got, by the
        # store's week, the last 13 weeks, oldest first; a week with none is None.
        t = pea_board.board(RATINGS, full=True, today=TODAY)['sides']['foh']['positions'][0]
        self.assertEqual(t['position'], 'iPOS')
        self.assertEqual(len(t['trend']), pea_board.TREND_WEEKS)
        self.assertEqual(t['trend'][-1]['from'], '2026-11-30')
        got = [(w['from'], w['avg'], w['n']) for w in t['trend'] if w['n']]
        self.assertEqual(got, [('2026-11-02', 2.0, 1), ('2026-11-09', 3.0, 1), ('2026-11-16', 3.0, 1)])
        self.assertIsNone(t['trend'][0]['avg'])

    def test_the_latest_five_only(self):
        rows = [r(f'2026-11-{d:02d}T10:00', 'Ana Ruiz', 'Team Member', 'Host', v) for d, v in
                [(1, 1.0), (2, 3.0), (3, 3.0), (4, 3.0), (5, 3.0), (6, 3.0)]]
        cell = pea_board.board(rows, full=False, today=TODAY)['sides']['foh']['people'][0]['positions'][0]
        self.assertEqual((cell['avg'], cell['tier'], cell['n'], cell['total'], cell['last']), (3.0, 'crushing', 5, 6, '2026-11-06'))

    def test_bad_rows_and_nothing(self):
        b = pea_board.board([None, {'employee': 'X'}, r('2026-11-01T10:00', 'Y', '', 'iPOS', 'x')], full=True, today=TODAY)
        self.assertEqual([s['people'] for s in b['sides'].values()], [[], [], []])
        self.assertEqual(pea_board.board(None, full=True)['sides']['foh']['counts'], {'crushing': 0, 'rise': 0, 'notyet': 0})


class Route(unittest.TestCase):
    def setUp(self):
        self.c = appmod.app.test_client()
        self.calls = []
        self._fetch, self._token = levelset_sync.fetch_area, levelset_sync.configured_token

        def fetch(token, area, get=None):
            self.calls.append(area)
            if self.fail:
                raise levelset_sync.LevelsetError('down')
            return [{'employee_name': x['employee'], 'recent_ratings': [{
                'created_at': x['at'] + ':00-06:00', 'employee_name': x['employee'], 'position': x['position'],
                'rater_name': 'Dana Reyes', 'notes': 'a private note', 'employee': {'role': x['role']},
                **{f'rating_{i}': 3 for i in range(1, 6)}, 'rating_avg': x['overall']}]}
                for x in RATINGS if x['area'] == area]
        self.fail = False
        levelset_sync.fetch_area = fetch
        levelset_sync.configured_token = lambda: 'TOKEN123'
        appmod._pea_board_cache.update(at=0.0, ratings=None)

    def tearDown(self):
        levelset_sync.fetch_area, levelset_sync.configured_token = self._fetch, self._token
        appmod._pea_board_cache.update(at=0.0, ratings=None)

    def as_(self, **sess):
        with self.c.session_transaction() as s:
            s.clear()
            s.update(sess)

    def test_signed_in_only(self):
        # Tim, Dec 2 2026: "accessible by all team members"; a signed-out device isn't one.
        for sess in ({}, {'device': {'id': 'd1', 'name': 'Counter tablet'}}):
            self.as_(**sess)
            res = self.c.get('/api/pea/board')
            self.assertEqual(res.status_code, 403, sess)
            self.assertNotIn('Ana Ruiz', res.get_data(as_text=True))
            self.assertNotIn('TOKEN123', res.get_data(as_text=True))
        self.assertEqual(self.calls, [])

    def test_team_members_and_trainers_see_it_all(self):
        for user in ({'name': 'Ana Ruiz', 'role': 'member', 'via': 'pin'}, {'name': 'Ben Cole', 'role': 'trainer', 'via': 'pin'}):
            self.as_(user=user)
            body = self.c.get('/api/pea/board').get_json()
            self.assertIn('Lee Park', json.dumps(body))
            self.assertTrue(body['levelsetUrl'].endswith('/public/positional-excellence/TOKEN123'))

    def test_a_lead_sees_every_score_and_levelsets_board(self):
        # Tim, Dec 1 2026: "Everything Levelset shows", leaders' scores included.
        self.as_(user={'name': 'Lee Park', 'role': 'lead', 'via': 'pin'})
        res = self.c.get('/api/pea/board')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers['Cache-Control'], 'no-store')
        text = res.get_data(as_text=True)
        # The hub's board names no rater; Levelset's own board is a link.
        for gone in ('Dana Reyes', 'a private note'):
            self.assertNotIn(gone, text)
        self.assertIn('Lee Park', text)
        body = res.get_json()
        self.assertIn('TOKEN123', body['levelsetUrl'])
        self.assertTrue(body['full'])
        self.assertEqual(body['windowDays'], 90)
        self.assertIn('Ana Ruiz', text)

    def test_a_director_sees_leaders_and_phones_share_one_call(self):
        self.as_(manager=True, director=True, user={'name': 'Dana Reyes', 'role': 'director', 'via': 'pin'})
        body = self.c.get('/api/pea/board').get_json()
        self.assertTrue(body['full'])
        self.assertIn('Lee Park', json.dumps(body))
        self.assertTrue(body['levelsetUrl'].endswith('/public/positional-excellence/TOKEN123'))
        self.c.get('/api/pea/board')
        self.assertEqual(self.calls, ['FOH', 'BOH'])

    def test_levelset_down(self):
        self.as_(manager=True)
        self.fail = True
        res = self.c.get('/api/pea/board')
        self.assertEqual(res.status_code, 502)
        # An answer from a while ago is shown, and said so.
        self.fail = False
        self.c.get('/api/pea/board')
        appmod._pea_board_cache['at'] -= appmod.PEA_BOARD_FRESH + 1
        self.fail = True
        body = self.c.get('/api/pea/board').get_json()
        self.assertTrue(body['stale'])
        self.assertIn('Ana Ruiz', json.dumps(body))

    def test_not_connected(self):
        levelset_sync.configured_token = lambda: ''
        self.as_(manager=True)
        self.assertEqual(self.c.get('/api/pea/board').status_code, 503)


class Wiring(unittest.TestCase):
    def test_its_own_address(self):
        self.assertIn("pea: '/pea',", read('static', 'js', 'page-links.js'))
        self.assertIn('/pea', appmod.PAGE_PATHS)
        self.assertEqual(appmod.app.test_client().get('/pea').status_code, 200)

    def test_everyone_signed_in_everywhere_it_opens(self):
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("pea: {label: 'PEA Scores', es: 'Puntajes PEA', group: 'talent'", nav)
        self.assertIn("case 'pea': return !(typeof scSignedOut === 'function' && scSignedOut());", nav)
        self.assertIn("if(view === 'pea' && typeof scSignedOut === 'function' && scSignedOut()) view = 'home';", read('static', 'js', 'navigation.js'))
        self.assertIn("'pea'", read('static', 'js', 'launch-mode.js').split('const LAUNCH_VIEWS')[1].split(';')[0])
        self.assertIn('body.sc-signed-out .tab[data-view="pea"]{display:none !important;}', read('static', 'css', 'theme-cfa.css'))
        self.assertIn("function pscShown(){ return !(typeof scSignedOut === 'function' && scSignedOut()); }", read('static', 'js', 'pea-board.js'))
        self.assertIn("document.body.classList.toggle('sc-signed-out', scSignedOut());", read('static', 'js', 'fohoe-and-safecount.js'))

    def test_the_page_and_its_files(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('<div class="view" id="peaView">', page)
        self.assertIn('<script src="/static/js/pea-board.js" defer></script>', page)
        self.assertIn('<link rel="stylesheet" href="/static/css/pea-board.css">', page)
        # The old place points to the new one, and Levelset's share code is
        # never in the page (Dec 2 2026): the server gives it to whoever signs in.
        # The Scoreboard's TX tab, which only pointed here and to Trials, is
        # gone (Dec 4 2026: This week, Quarter, Waste); PEA Scores is in Hub.
        self.assertNotIn('id="sbPanelTx"', page)
        self.assertNotIn('levelset.io/public', page)
        self.assertIn('d.levelsetUrl ? pscLevelsetHtml(d.levelsetUrl)', read('static', 'js', 'pea-board.js'))

    def test_levelset_first_and_open(self):
        # Tim, Dec 3 2026: Levelset's board is the first thing on the page,
        # open from the start, and the hub's own board is under it. It has its
        # own slot, so a tap below never reloads it.
        js = read('static', 'js', 'pea-board.js')
        self.assertIn('let pscLevelsetOpen = true;', js)
        render = js[js.index('function pscRender()'):]
        self.assertLess(render.index('.psc-head-slot'), render.index('.psc-ls-slot'))
        self.assertLess(render.index('.psc-ls-slot'), render.index('.psc-main'))
        self.assertIn('if(slot.dataset.drawn === key && pscLevelsetDrawn === key) return;', js)

    def test_compare_picks_rank_and_trend(self):
        js = read('static', 'js', 'pea-board.js')
        self.assertIn('data-psc-mode="compare"', js)
        self.assertIn("localStorage.setItem(PSC_PICKS_KEY, JSON.stringify(pscPicks))", js)
        self.assertIn('const PSC_CRUSHING = 2.75, PSC_RISE = 1.75;', js)
        self.assertEqual([t[2] for t in pea_mine.TIERS], [2.75, 1.75, 0])

    def test_peas_per_day_this_month(self):
        # Tim, Dec 3 2026: "PEAs completed per day will be our metric". Every
        # PEA dated this month, both sides and leaders', over the days the
        # store has been open this month, today included; closed Sundays.
        rows = RATINGS + [
            r('2026-12-01T09:00', 'Ana Ruiz', 'Team Member', 'iPOS', 3.0),
            r('2026-12-03T09:00', 'Ben Cole', 'Trainer', 'Breader', 3.0, 'BOH'),
            r('2026-12-03T12:00', 'Lee Park', 'Team Lead', 'Team Lead', 2.8),
            r('2026-12-06T12:00', 'Lee Park', 'Team Lead', 'iPOS', 2.8),   # a Sunday
            r('2026-12-08T12:00', 'Lee Park', 'Team Lead', 'iPOS', 2.8),   # after today
        ]
        m = pea_board.board(rows, full=True, today=date(2026, 12, 7))['month']
        # Dec 1 to 7 is seven days, Sunday the 6th closed: six open.
        self.assertEqual(m, {'from': '2026-12-01', 'given': 4, 'days': 6, 'perDay': 0.7})
        self.assertEqual(pea_board.open_days(date(2026, 11, 1), date(2026, 11, 30)), 25)
        # The first of a month on a Sunday: no open day yet, no number.
        self.assertIsNone(pea_board.board(rows, full=True, today=date(2026, 11, 1))['month']['perDay'])

    def test_home_line_is_peas_a_day(self):
        import subprocess
        js = read('static', 'js', 'pea-board.js')
        fn = re.search(r'function pscHomeRow\(boh\)\{[\s\S]*?\n\}', js).group(0)
        script = '''
const pscShown = () => true, pscLoad = () => {};
let pscLoading = false, pscAt = Date.now(), pscHomeAsked = 0;
const PSC_HOME_EVERY_MS = 600000;
function rnRow(n, text, es, go, tone){ return {n, text, es, go, tone}; }
let pscData = {month: {given: 13, days: 3}};
''' + fn + '''
const out = [pscHomeRow(false)];
pscData = {month: {given: 0, days: 0}}; out.push(pscHomeRow(false));
pscData = {month: {given: 250, days: 20}}; out.push(pscHomeRow(false));
console.log(JSON.stringify(out));'''
        out = json.loads(subprocess.run(['node', '-e', script], capture_output=True, text=True, check=True).stdout)
        self.assertEqual(out[0]['n'], '4.3')
        self.assertEqual(out[0]['text'], 'PEAs a day this month · 13 given in 3 days open')
        self.assertEqual(out[0]['go'], 'pea')
        self.assertIsNone(out[1])
        self.assertEqual(out[2]['n'], '13')
        self.assertNotIn('Crushing It ·', js)

    def test_home_line_for_leaders(self):
        rn = read('static', 'js', 'right-now.js')
        self.assertIn("const pea = typeof pscHomeRow === 'function'", rn)
        self.assertIn("else if(what === 'pea'){ launchShowTab('pea');", rn)

    def test_the_kitchen_side_has_its_spanish(self):
        js = read('static', 'js', 'pea-board.js')
        glossary = read('static', 'js', 'spanish.js')
        phrases = set(re.findall(r"pscL\('([^']+)'", js)) | set(re.findall(r"esText\('([^']+)'", js)) | {'Kitchen', 'Crushing It', 'On the Rise', 'Not Yet'}
        for p in phrases:
            self.assertRegex(glossary, r"\n  '" + re.escape(p) + r"':", p)

    def test_colours_are_tokens(self):
        css = read('static', 'css', 'pea-board.css')
        self.assertFalse(re.findall(r'#(?!FFFFFF\b)[0-9A-Fa-f]{3,6}\b', css))


if __name__ == '__main__':
    unittest.main()
