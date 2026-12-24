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

from navcats import cat_of, menu_on_computer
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
        # The hub's order of positions; a position's score is its latest four averaged.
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

    def test_the_latest_four_only(self):
        rows = [r(f'2026-11-{d:02d}T10:00', 'Ana Ruiz', 'Team Member', 'Host', v) for d, v in
                [(1, 1.0), (2, 3.0), (3, 3.0), (4, 3.0), (5, 3.0), (6, 3.0)]]
        cell = pea_board.board(rows, full=False, today=TODAY)['sides']['foh']['people'][0]['positions'][0]
        self.assertEqual((cell['avg'], cell['tier'], cell['n'], cell['total'], cell['last']), (3.0, 'crushing', 4, 6, '2026-11-06'))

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
        appmod._pea_board_cache.update(at=0.0, ratings=None, error=None, tried=0.0, refreshing=False)
        # A refresh in the background is held here and run when the test says.
        self._bg, self.later = appmod._pea_board_in_background, []
        appmod._pea_board_in_background = self.later.append

    def tearDown(self):
        levelset_sync.fetch_area, levelset_sync.configured_token = self._fetch, self._token
        appmod._pea_board_in_background = self._bg
        appmod._pea_board_cache.update(at=0.0, ratings=None, error=None, tried=0.0, refreshing=False)

    def age(self, seconds):
        appmod._pea_board_cache['at'] -= seconds
        appmod._pea_board_cache['tried'] -= seconds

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

    def test_a_team_member_is_refused(self):
        # Tim, Dec 13 2026: "restrict this information for trainer and above".
        self.as_(user={'name': 'Ana Ruiz', 'role': 'member', 'via': 'pin'})
        res = self.c.get('/api/pea/board')
        self.assertEqual(res.status_code, 403)
        text = res.get_data(as_text=True)
        for secret in ('Lee Park', 'Dana Reyes', 'TOKEN123', 'insights'):
            self.assertNotIn(secret, text)
        self.assertEqual(self.calls, [])   # Levelset never asked

    def test_trainers_see_it_all(self):
        self.as_(user={'name': 'Ben Cole', 'role': 'trainer', 'via': 'pin'})
        body = self.c.get('/api/pea/board').get_json()
        self.assertIn('Lee Park', json.dumps(body))
        # Insights: the team's level, no rater named (pea_insights).
        self.assertEqual(body['insightsLevel'], 'team')
        self.assertNotIn('Dana Reyes', json.dumps(body))
        self.assertTrue(body['levelsetUrl'].endswith('/public/positional-excellence/TOKEN123'))

    def test_a_lead_sees_every_score_and_levelsets_board(self):
        # Tim, Dec 1 2026: "Everything Levelset shows", leaders' scores included.
        self.as_(user={'name': 'Lee Park', 'role': 'lead', 'via': 'pin'})
        res = self.c.get('/api/pea/board')
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.headers['Cache-Control'], 'no-store')
        text = res.get_data(as_text=True)
        # The hub's board names no rater and no note; Levelset's own board is
        # a link. Insights name raters to Team Leads and up (as Raters does;
        # pea_insights), never a note.
        self.assertNotIn('a private note', text)
        body = res.get_json()
        self.assertEqual(body['insightsLevel'], 'lead')
        rest = dict(body); rest.pop('insights')
        self.assertNotIn('Dana Reyes', json.dumps(rest))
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
        self.age(appmod.PEA_BOARD_FRESH + 1)
        self.fail = True
        self.c.get('/api/pea/board')
        for fn in self.later:
            fn()                   # Levelset doesn't answer the refresh
        body = self.c.get('/api/pea/board').get_json()
        self.assertTrue(body['stale'])
        self.assertIn('Ana Ruiz', json.dumps(body))

    def test_an_older_answer_is_sent_at_once_and_read_again_behind(self):
        # Tim, Dec 15 2026 (a video): Home, Scoreboards and PEAs were slow
        # "each and every open", waiting on Levelset whenever its answer was
        # over 90 seconds old. Now only a server with no answer waits.
        self.as_(manager=True)
        self.c.get('/api/pea/board')
        self.assertEqual(self.calls, ['FOH', 'BOH'])     # a fresh start waits, once
        self.age(appmod.PEA_BOARD_FRESH + 1)
        at = appmod._pea_board_cache['at']
        body = self.c.get('/api/pea/board').get_json()
        self.assertIn('Ana Ruiz', json.dumps(body))
        self.assertFalse(body['stale'])
        self.assertEqual(self.calls, ['FOH', 'BOH'])     # sent without asking Levelset
        self.assertEqual(len(self.later), 1)
        self.c.get('/api/pea/board')
        self.assertEqual(len(self.later), 1)             # one refresh at a time
        self.later.pop()()
        self.assertEqual(self.calls, ['FOH', 'BOH', 'FOH', 'BOH'])
        self.assertGreater(appmod._pea_board_cache['at'], at)
        self.c.get('/api/pea/board')
        self.assertEqual(self.later, [])                 # fresh again

    def test_a_refused_refresh_waits_before_asking_again(self):
        self.as_(manager=True)
        self.c.get('/api/pea/board')
        self.age(appmod.PEA_BOARD_FRESH + 1)
        self.fail = True
        self.c.get('/api/pea/board')
        self.later.pop()()
        self.c.get('/api/pea/board')
        self.assertEqual(self.later, [])                 # not again within PEA_BOARD_RETRY
        self.age(appmod.PEA_BOARD_RETRY)
        self.c.get('/api/pea/board')
        self.assertEqual(len(self.later), 1)

    def test_too_old_an_answer_waits_for_levelset(self):
        self.as_(manager=True)
        self.c.get('/api/pea/board')
        self.age(appmod.PEA_BOARD_STALE_OK + 1)
        self.fail = True
        self.assertEqual(self.c.get('/api/pea/board').status_code, 502)
        self.assertEqual(self.later, [])

    def test_not_connected(self):
        levelset_sync.configured_token = lambda: ''
        self.as_(manager=True)
        self.assertEqual(self.c.get('/api/pea/board').status_code, 503)


class TeamRoute(unittest.TestCase):
    """/api/pea/team (Tim, Dec 4 2026: Team and Raters for "Team Leads and
    up"): the saved ratings with their raters, never a note, Team Leads and up."""
    PEA = {'peaRatings': {'names': ['Ana Ruiz', 'Lee Park'], 'positions': ['iPOS'], 'roles': ['Team Member', 'Team Lead'],
                          'rows': [['2026-11-02T10:00', 0, 0, 1, 0, 3, 3, 3, 3, 3, 3]], 'uploads': [{'file': 'x.pdf', 'by': 'TL'}],
                          'coverage': {}, 'labels': {}},
           'peaNameAliases': {'Ana': 'Ana Ruiz'}}

    def setUp(self):
        self.c = appmod.app.test_client()
        self._read = appmod._read_sections
        appmod._read_sections = lambda: {'pea': self.PEA, 'people': {'teamNotes': {'Ana Ruiz': [{'text': 'a private note'}]}}}

    def tearDown(self):
        appmod._read_sections = self._read

    def as_(self, **sess):
        with self.c.session_transaction() as s:
            s.clear()
            s.update(sess)

    def test_team_leads_and_up(self):
        for sess in ({}, {'user': {'name': 'Ana Ruiz', 'role': 'member', 'via': 'pin'}}, {'user': {'name': 'Ben Cole', 'role': 'trainer', 'via': 'pin'}}):
            self.as_(**sess)
            self.assertEqual(self.c.get('/api/pea/team').status_code, 403, sess)
        for sess in ({'user': {'name': 'Lee Park', 'role': 'lead', 'via': 'pin'}}, {'manager': True}):
            self.as_(**sess)
            res = self.c.get('/api/pea/team')
            self.assertEqual(res.status_code, 200, sess)
            self.assertEqual(res.headers['Cache-Control'], 'no-store')
            body = res.get_json()
            self.assertEqual(body['peaRatings']['rows'], self.PEA['peaRatings']['rows'])   # the rater kept
            self.assertEqual(body['peaRatings']['uploads'], [])
            self.assertEqual(body['peaNameAliases'], {'Ana': 'Ana Ruiz'})
            self.assertNotIn('a private note', res.get_data(as_text=True))

    def test_nothing_saved(self):
        self.assertEqual(pea_mine.team_view(None)['peaRatings']['rows'], [])


def run_team(op):
    import subprocess
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'team_pea_runner.js')], input=json.dumps({'cases': [{'op': op}]}), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)[0]


class Wiring(unittest.TestCase):
    def test_its_own_address(self):
        self.assertIn("pea: '/pea',", read('static', 'js', 'page-links.js'))
        self.assertIn('/pea', appmod.PAGE_PATHS)
        self.assertEqual(appmod.app.test_client().get('/pea').status_code, 200)

    def test_trainers_and_up_everywhere_it_opens(self):
        # Tim, Dec 13 2026: "restrict this information for trainer and above".
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("pea: {label: 'PEAs', es: 'Evaluaciones PEA', group: 'talent'", nav)
        self.assertIn("case 'pea': return typeof siTrainerOrUp === 'function' && siTrainerOrUp();", nav)
        self.assertIn("if(view === 'pea' && !(typeof siTrainerOrUp === 'function' && siTrainerOrUp())) view = 'home';", read('static', 'js', 'navigation.js'))
        self.assertIn("'pea'", read('static', 'js', 'launch-mode.js').split('const LAUNCH_VIEWS')[1].split(';')[0])
        self.assertIn('body.pea-off .tab[data-view="pea"]{display:none !important;}', read('static', 'css', 'theme-cfa.css'))
        self.assertIn("function pscShown(){ return typeof siTrainerOrUp === 'function' && siTrainerOrUp(); }", read('static', 'js', 'pea-board.js'))
        self.assertIn("document.body.classList.toggle('pea-off', !(typeof siTrainerOrUp === 'function' && siTrainerOrUp()));", read('static', 'js', 'fohoe-and-safecount.js'))
        # One rule on both sides: the page's list and the server's.
        si = read('static', 'js', 'sign-in.js')
        self.assertIn("['trainer', 'lead', 'admin', 'director', 'manager'].includes(siIdentity.role)", si)
        self.assertIn("user.get('role') in ('trainer', 'lead', 'admin', 'director')", read('app.py'))

    def test_who_may_open_it(self):
        import subprocess
        js = read('static', 'js', 'sign-in.js')
        fn = js[js.index('function siTrainerOrUp(){'):js.index('function siLeadOrUp(){')]
        prog = fn + """
const cases = [[false, {name: '', role: ''}], [false, {name: 'Ana', role: 'member'}], [true, {name: 'Ben', role: 'trainer'}],
  [true, {name: 'Lee', role: 'lead'}], [true, {name: 'Aaliyah', role: 'admin'}], [false, {name: '', role: 'trainer'}], [true, {name: '', role: '', mgr: true}]];
const out = cases.map(([want, id]) => { globalThis.launchManager = !!id.mgr; globalThis.siIdentity = id; return siTrainerOrUp() === want; });
console.log(JSON.stringify(out));"""
        out = subprocess.run(['node', '-e', 'let launchManager=false, siIdentity={};' + prog.replace('globalThis.launchManager', 'launchManager').replace('globalThis.siIdentity', 'siIdentity')], capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(out.stdout), [True] * 7)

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
        # The embed stays behind PSC_LEVELSET_EMBED (Dec 23 2026: the hub's own board took its place).
        self.assertIn('key ? pscLevelsetHtml(d.levelsetUrl)', read('static', 'js', 'pea-board.js'))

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

    def test_named_peas(self):
        # Tim, Dec 4 2026: "change PEA Scores to just PEAs".
        js = read('static', 'js', 'pea-board.js')
        self.assertIn('<h2 class="psc-title">PEAs', js)
        self.assertNotIn('PEA Scores</h2>', js)
        self.assertEqual(cat_of('pea'), 'talent')
        self.assertIn("pea: 'PEAs'", read('static', 'js', 'hub-health.js'))
        self.assertIn("peascores: 'PEAs'", read('static', 'js', 'right-now.js'))
        self.assertIn("'PEAs': 'Evaluaciones PEA',", read('static', 'js', 'spanish.js'))

    def test_team_and_raters_live_here_for_a_manager_session(self):
        # Moved from Directors → People (Tim, Dec 4 2026), for the same
        # people: a manager session (directors, the Admin Team, the manager PIN).
        got = run_team("""c => { listedLeaders = ['Maya Torres'];
            setRatings([pea('2026-10-01', 'Timothy Lane', 'Maya Torres', 'Team Lead', 3, 'Team Lead'), pea('2026-10-06', 'Maya Torres', 'Noah Bennett', 'iPOS', 2)]);
            scSignedOut = () => false; siLeadOrUp = () => !!launchManager; siTrainerOrUp = () => !!launchManager; const out = {};
            launchManager = false; out.member = [pscTeamShown(), pscTeamOn()];
            launchManager = true; pscView = 'scores'; out.scores = [pscTeamShown(), pscTeamOn()];
            pscView = 'raters'; out.raters = [pscTeamOn(), pscTeamHtml()];
            pscView = 'team'; out.team = pscTeamHtml();
            out.views = pscViewsHtml();
            scSignedOut = () => true; siTrainerOrUp = () => false; out.signedOut = pscTeamShown();
            return out; }""")
        self.assertEqual(got['member'], [False, False])
        self.assertEqual(got['scores'], [True, False])
        self.assertTrue(got['raters'][0])
        self.assertIn('Rater leaderboard', got['raters'][1])
        self.assertIn('data-tp-copy>Copy board</button>', got['raters'][1])
        self.assertIn('id="tpQuarter"', got['raters'][1])
        self.assertIn('Team scoreboard', got['team'])
        self.assertIn('data-tp-move="up"', got['team'])
        for v in ('scores', 'team', 'raters'):
            self.assertIn(f'data-psc-view="{v}"', got['views'])
        self.assertFalse(got['signedOut'])
        js = read('static', 'js', 'pea-board.js')
        self.assertIn("function pscTeamShown(){ return pscShown() && typeof siLeadOrUp === 'function' && siLeadOrUp() && typeof tpPeopleHtml === 'function'; }", js)
        self.assertIn('ls.hidden = team || notes;', js)   # Levelset's board is kept, never reloaded
        # Profiles' "Add a note" and old Directors links open it here.
        self.assertIn("pscOpenTeam('team', name)", read('static', 'js', 'profiles.js'))
        self.assertIn('Add a note in PEAs → Team', read('static', 'js', 'profiles.js'))

    def test_a_team_lead_reads_the_servers_copy_and_writes_no_notes(self):
        got = run_team("""c => { listedLeaders = ['Maya Torres']; setRatings([]);
            const full = emptyPeaRatings();
            full.names = ['Maya Torres', 'Noah Bennett']; full.roles = ['Team Lead', 'Team Member']; full.positions = ['iPOS'];
            full.rows = [['2026-10-06T10:00', 1, 1, 0, 0, 2, 2, 2, 2, 2, 2]];
            scSignedOut = () => false; launchManager = false; siLeadOrUp = () => true; siTrainerOrUp = () => true;
            peaOverride = null; tpLead = null; tpLeadState = 'loading';
            const out = {shown: pscTeamShown()};
            pscView = 'raters'; out.loading = pscTeamHtml();
            tpLead = {ratings: full, aliases: {}, at: Date.now()}; tpLeadState = '';
            out.raters = pscTeamHtml(); out.after = peaOverride;
            tpOpen = 'Noah Bennett'; pscView = 'team'; out.profile = pscTeamHtml(); tpOpen = '';
            siLeadOrUp = () => false; out.member = pscTeamShown();
            return out; }""")
        self.assertTrue(got['shown'])
        self.assertIn('Reading the hub’s PEAs…', got['loading'])
        self.assertIn('Maya', got['raters'])
        self.assertIn('Rater leaderboard', got['raters'])
        self.assertIsNone(got['after'])                       # only while it draws
        self.assertIn('Noah Bennett', got['profile'])
        self.assertNotIn('Add a note', got['profile'])
        self.assertNotIn('tpNoteForm', got['profile'])
        self.assertFalse(got['member'])
        js = read('static', 'js', 'team-pea.js')
        self.assertIn("if(del && tpManager()){", js)
        self.assertIn("if(!text || !tpOpen || !tpManager()) return;", js)
        self.assertIn("fetch(`${API_BASE}/api/pea/team`", js)
        self.assertNotIn('peaRatings =', js.split('async function tpLeadLoad')[1].split('\n}\n')[0])

    def test_moving_up_slipping_due(self):
        got = run_team("""c => { const P = (gained, lost, change, stale) => ({gained, lost, change, stale});
            const cases = [P(['iPOS'], [], 0.3, false), P([], ['OMD'], -0.2, false), P([], [], 0.2, false), P([], [], -0.2, true), P([], [], 0.01, false), P([], [], null, false)];
            return cases.map(p => ['up', 'down', 'due'].filter(k => tpMoveOf(p, k))); }""")
        self.assertEqual(got, [['up'], ['down'], ['up'], ['down', 'due'], [], []])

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
