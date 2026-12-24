"""The Directors tab as one frame (Tim, Oct 19 2026): four destinations one
level deep (Brief · People · Report; Points moved to Admin Dec 12 2026), one header pattern (title and
the week or quarter picker on one line, Copy / PDF / "Bring notes in" behind
a single share icon), Points' eight sub-panes folded into Board · Inbox ·
More, and every profile a full page with a "← People" back button.

Run: python3 -m unittest discover tests
Names are made up.
"""
import json
import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
TEAM_RUNNER = os.path.join(ROOT, 'tests', 'team_pea_runner.js')
POINTS_RUNNER = os.path.join(ROOT, 'tests', 'points_runner.js')
REPORT_RUNNER = os.path.join(ROOT, 'tests', 'leader_report_runner.js')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def run(runner, op):
    out = subprocess.run(['node', runner], input=json.dumps({'cases': [{'op': op}]}), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)[0]


# Render into a fake #directorsRoot and hand back its HTML.
RENDER = "const root = {innerHTML: ''}; document.getElementById = id => id === 'directorsRoot' ? root : null; renderDirectorsView(); "

QUARTER = """
  listedLeaders = ['Maya Torres'];
  setRatings([pea('2026-10-01', 'Timothy Lane', 'Maya Torres', 'Team Lead', 3, 'Team Lead'), pea('2026-10-06', 'Maya Torres', 'Noah Bennett', 'iPOS', 2)]);
"""


class Destinations(unittest.TestCase):
    def test_four_destinations_one_level(self):
        js = read('static', 'js', 'directors.js')
        for v in ('brief', 'people', 'report'):
            self.assertIn(f'data-dir-view="{v}"', js)
        # Points moved to Admin (Tim, Dec 12 2026: "an exclusively admin tool").
        self.assertNotIn('data-dir-view="points"', js)
        self.assertNotIn('data-dir-view="leaders"', js)
        self.assertNotIn('data-dir-view="team"', js)
        html = run(TEAM_RUNNER, "c => { " + QUARTER + RENDER + "return root.innerHTML; }")
        nav = html.split('class="uo-panes dir-nav"')[1].split('</div>')[0]
        self.assertEqual(nav.count('data-dir-view='), 2)     # brief, people; report and points aren't loaded in this runner
        self.assertIn('>Brief</button>', nav)
        self.assertIn('>People</button>', nav)

    def test_old_views_land_on_people_or_peas(self):
        # Team and Raters moved to the PEAs page (Tim, Dec 4 2026): an old
        # link to either opens it there (pscOpenTeam); People is the leaders.
        got = run(TEAM_RUNNER, """c => { const out = []; const opened = [];
            pscOpenTeam = (w, n) => opened.push([w, n || '']);
            dirSetView('leaders'); out.push([dirView, dirPeople]);
            tpTab = 'team'; dirSetView('team'); out.push([dirView, dirPeople]);
            tpTab = 'raters'; dirSetView('team'); out.push([dirView, dirPeople]);
            dirSetPeople('team'); out.push([dirView, dirPeople]);
            dirView = 'leaders'; out.push([dirShowsLeaders(), dirView]);
            dirView = 'nonsense'; dirNormalizeView(); out.push(dirView);
            dirSetView('points'); out.push(dirView);
            return [out, opened]; }""")
        # An old link to Directors → Points stays on the Brief and opens Admin → Points.
        self.assertEqual(got[0], [['people', 'leaders'], ['people', 'leaders'], ['people', 'leaders'], ['people', 'leaders'], [True, 'people'], 'brief', 'brief'])
        self.assertEqual(got[1], [['team', ''], ['raters', ''], ['team', '']])
        self.assertNotIn('dirShowsTeam', read('static', 'js', 'directors.js'))

    def test_people_is_the_leaders_and_points_to_peas(self):
        html = run(TEAM_RUNNER, "c => { " + QUARTER + " pscOpenTeam = () => {}; dirSetPeople('leaders'); " + RENDER + "return root.innerHTML; }")
        self.assertNotIn('Rater leaderboard', html)
        self.assertNotIn('Team scoreboard', html)
        self.assertIn('Team and Raters are on PEAs now:', html)
        self.assertIn('data-dir-people="team">Team</button>', html)
        self.assertIn('data-dir-people="raters">Raters</button>', html)
        self.assertIn('<h2 class="dir-title">Directors</h2><p class="dir-sub">People · ', html)
        self.assertIn('id="dirQuarter"', html)
        brief = run(TEAM_RUNNER, "c => { " + QUARTER + " dirView = 'brief'; " + RENDER + "return root.innerHTML; }")
        self.assertIn('data-dir-view="people" data-dir-people="leaders">Open People', brief)


class Header(unittest.TestCase):
    def test_share_menu_holds_copy_and_pdf(self):
        brief = run(TEAM_RUNNER, "c => { " + QUARTER + " dirView = 'brief'; " + RENDER + "return root.innerHTML; }")
        self.assertIn('data-dir-share aria-label="Share" aria-haspopup="menu" aria-expanded="false"', brief)
        self.assertIn('<div class="dir-share-menu" role="menu" hidden>', brief)
        self.assertIn('class="dir-share-item" role="menuitem" data-dir-copy>Copy brief</button>', brief)
        self.assertIn('class="dir-share-item" role="menuitem" data-dir-pdf>PDF</button>', brief)
        self.assertIn('id="dirWeekPick"', brief)
        self.assertNotIn('class="btn btn-ghost dir-btn" data-dir-copy', brief)
        self.assertEqual(brief.count('<div class="dir-head">'), 1)
        people = run(TEAM_RUNNER, "c => { " + QUARTER + " ldiCardHtml = () => ''; ldiOpen = false; dirSetPeople('leaders'); " + RENDER + "return root.innerHTML; }")
        self.assertIn('data-ldi-open>Bring notes in</button>', people)
        self.assertNotIn('data-ld-copy', people)
        self.assertIn('data-tp-copy>Copy board</button>', run(TEAM_RUNNER, "c => { " + QUARTER + " return tpActionsHtml(); }"))

    def test_report_header(self):
        html = run(REPORT_RUNNER, "c => { dirView = 'report'; " + RENDER + "return root.innerHTML; }")
        self.assertIn('<h2 class="dir-title">Directors</h2><p class="dir-sub">Weekly report · ', html)
        self.assertIn('id="lrWeekPick"', html)
        self.assertIn('data-lr-week="-1" selected', html)
        self.assertIn('data-lr-copy>Copy report</button>', html)
        self.assertIn('data-lr-pdf>PDF</button>', html)
        self.assertEqual(html.count('<p class="dir-sub">'), 1)
        self.assertIn("if(e.target && e.target.id === 'lrWeekPick')", read('static', 'js', 'leader-report.js'))

    def test_share_toggle_and_outside_tap(self):
        js = read('static', 'js', 'directors.js')
        self.assertIn("if(share){ dirShareToggle(share); return; }", js)
        self.assertIn("document.querySelectorAll('#directorsRoot .dir-share-menu:not([hidden])').forEach(dirShareClose);", js)
        got = run(TEAM_RUNNER, """c => {
            const btn = {attrs: {}, setAttribute(k, v){ this.attrs[k] = v; }, nextElementSibling: null};
            const menu = {hidden: true, previousElementSibling: btn}; btn.nextElementSibling = menu;
            dirShareToggle(btn); const a = [menu.hidden, btn.attrs['aria-expanded']];
            dirShareToggle(btn); const b = [menu.hidden, btn.attrs['aria-expanded']];
            dirShareToggle(btn); dirShareClose(menu); const c2 = [menu.hidden, btn.attrs['aria-expanded']];
            return [a, b, c2]; }""")
        self.assertEqual(got, [[False, 'true'], [True, 'false'], [True, 'false']])

    def test_one_quarter_picker_drives_both_boards(self):
        js = read('static', 'js', 'directors.js')
        self.assertIn("if(el.id === 'dirQuarter'){", js)
        self.assertIn("if(typeof ldQuarter !== 'undefined') ldQuarter = el.value;", js)
        self.assertIn("if(typeof tpQuarter !== 'undefined') tpQuarter = el.value;", js)
        self.assertIn(".dir-head{align-items:center;flex-wrap:nowrap;", read('static', 'css', 'theme-cfa.css'))


class Profiles(unittest.TestCase):
    def test_back_to_people_and_no_nav_on_a_profile(self):
        self.assertRegex(read('static', 'js', 'leaders.js'), r'data-ld-back><svg [^\n]*</svg>People</button>')
        self.assertIn("data-tp-back>← ${tpTab === 'team' ? 'Team' : tpCmp ? 'Compare raters' : 'Raters'}</button>", read('static', 'js', 'team-pea.js'))
        self.assertIn('data-ld-back>← People</button>', read('static', 'js', 'leaders.js'))
        self.assertIn("data-tp-back>${TP_ICON_BACK}${tpTab === 'team' ? 'Team' : tpCmp ? 'Compare raters' : 'Raters'}</button>", read('static', 'js', 'team-pea.js'))
        html = run(TEAM_RUNNER, "c => { " + QUARTER + " dirSetPeople('leaders'); ldOpen = 'Maya Torres'; " + RENDER + "return root.innerHTML; }")
        self.assertIn('</svg>People</button>', html)
        self.assertNotIn('class="uo-panes dir-nav"', html)
        self.assertNotIn('data-dir-people=', html)
        self.assertIn('data-ld-copy>Copy profile</button>', html)
        self.assertEqual(html.count('<div class="dir-head">'), 1)
        tp = run(TEAM_RUNNER, "c => { " + QUARTER + " tpTab = 'raters'; tpOpen = 'Maya Torres'; return tpPeopleHtml() + tpActionsHtml(); }")
        self.assertIn('</svg>Raters</button>', tp)
        self.assertIn('data-tp-copy>Copy profile</button>', tp)
        self.assertIn('data-tp-pdf>PDF</button>', tp)

    def test_team_handlers_follow_the_people_view(self):
        # Team and Raters answer taps on the PEAs page only, while one is on (pea-board.js pscTeamOn).
        js = read('static', 'js', 'team-pea.js')
        self.assertNotIn("dirView === 'team'", js)
        self.assertNotIn("dirShowsTeam", js)
        self.assertNotIn("#directorsRoot", js)
        self.assertIn("const tpOnScreen = t => !!t.closest('#peaRoot') && typeof pscTeamOn === 'function' && pscTeamOn();", js)
        self.assertIn("function tpRender(){ if(typeof pscRender === 'function') pscRender(); }", js)


class Points(unittest.TestCase):
    """Points left the Directors tab for Admin (Tim, Dec 12 2026): To do and
    Everyone, the rest as links at the foot."""

    def test_two_tabs_and_the_foot(self):
        got = run(POINTS_RUNNER, """c => { setup(); ptPane = 'todo'; const todo = ptBoardHtml(); ptPane = 'everyone'; return {todo, ev: ptBoardHtml()}; }""")
        for html in got.values():
            self.assertEqual(html.count('class="acp-seg-b'), 2)
            for pane in ('add', 'memos', 'upload', 'settings'):
                self.assertIn(f'data-pt-pane="{pane}"', html)
        self.assertIn('aria-selected="true">To do · 3</button>', got['todo'])
        self.assertIn('aria-selected="true">Everyone</button>', got['ev'])

    def test_not_on_directors(self):
        js = read('static', 'js', 'directors.js')
        self.assertNotIn('ptRender', js.split('function dirSetView')[0])
        self.assertIn("launchShowTab('points')", js)

if __name__ == '__main__':
    unittest.main()
