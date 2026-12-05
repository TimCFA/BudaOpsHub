"""Tasks off every tab for now (Tim, Dec 4 2026: "No one is using it right
now so its just taking up precious realestate ... It will definitely be a
future feature so we can still keep it in the hub, just not on any tabs").

One switch, TASKS_SHOWN in launch-mode.js (pass_api.SHOWN on the server says
the same), takes every way in off: the computer's tab, the bottom bar (Lists
and Talent fill in), Hub's row, Home's ticket lines and their Edit Home
choice, Profiles' Tasks line, the badge count, and the Elite Ticket badge
for anyone who hasn't earned it. The page, its code, its address and every
ticket are kept.

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

import badges
import pass_api

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def js_switch():
    m = re.search(r'^const TASKS_SHOWN = (true|false);', read('static', 'js', 'launch-mode.js'), re.M)
    assert m, 'TASKS_SHOWN is gone from launch-mode.js'
    return m.group(1) == 'true'


class OneSwitch(unittest.TestCase):
    def test_off_for_now(self):
        self.assertFalse(js_switch())

    def test_server_says_the_same(self):
        self.assertEqual(pass_api.SHOWN, js_switch())


class EveryWayIn(unittest.TestCase):
    def test_bar_and_hub_ask_the_switch(self):
        js = read('static', 'js', 'bottom-nav.js')
        self.assertIn("case 'tasks': return typeof tasksShown !== 'function' || tasksShown();", js)
        # Lists and Talent fill the spot (Calendar or Waste when Talent has nothing of theirs).
        self.assertIn("if(who === 'director') return ['home', 'positions', 'zonereset', fourth];", js)
        self.assertIn("if(who === 'lead') return ['home', 'positions', 'zonereset', can('talent') ? 'talent' : 'wastelog'];", js)
        # The computer's tab.
        self.assertIn("document.body.classList.toggle('tasks-off', !can('tasks'));", js)
        self.assertIn('body.tasks-off .tab[data-view="tasks"]{display:none !important;}', read('static', 'css', 'theme-cfa.css'))

    def test_home_has_no_ticket_lines_or_choice(self):
        js = read('static', 'js', 'right-now.js')
        self.assertIn("as || (typeof tasksShown === 'function' && !tasksShown()) ? null : get('/api/pass/state')", js)
        self.assertIn("RN_LAYOUTS[k] = RN_LAYOUTS[k].filter(x => x !== 'tickets');", js)

    def test_profiles_and_badge_count(self):
        pf = read('static', 'js', 'profiles.js')
        self.assertIn("if(mine && pfTasksShown()) pfGet('/api/pass/count')", pf)
        self.assertIn('if(pfTasksShown()) lines.push(`<button type="button" class="pf-line is-go" data-pf-go="tasks">', pf)
        self.assertIn("if(document.getElementById('tasksTabBadge') && (typeof tasksShown !== 'function' || tasksShown())){",
                      read('static', 'js', 'pass.js'))

    def test_the_page_and_its_address_are_kept(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('<div class="view" id="tasksView"></div>', page)
        self.assertIn('data-view="tasks"', page)
        self.assertIn("tasks: '/tasks'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/tasks'", read('app.py'))


class EliteBadge(unittest.TestCase):
    def board(self, earned=None):
        idx = badges.Index()
        view, _ = badges.board(idx, {'name': 'Sam Rivera', 'role': 'member', 'id': 'p1'}, '2026-12-04', earned=earned, now_ms=1)
        return [b['id'] for b in view['badges']]

    def test_not_shown_while_tasks_is_off(self):
        self.assertNotIn('elite', self.board())

    def test_kept_for_someone_who_earned_it(self):
        q = badges.quarter_of('2026-12-04')
        self.assertIn('elite', self.board({badges.badge_key(badges.BY_ID['elite'], q): {'level': 1, 'at': 1}}))


if __name__ == '__main__':
    unittest.main()


class RolesToolsCem(unittest.TestCase):
    """Tim, Dec 4 2026: "lets hide roles as well ... Same with tools. We can
    actually remove CEM insights from the website for now." """

    def setUp(self):
        self.launch = read('static', 'js', 'launch-mode.js')
        self.page = read('cfa-buda-ops-hub-complete.html')
        self.css = read('static', 'css', 'theme-cfa.css')

    def test_switches_off_for_now(self):
        for name in ('ROLES_SHOWN', 'TOOLS_TAB_SHOWN', 'CEM_SHOWN'):
            self.assertIn(f'const {name} = false;', self.launch)

    def test_roles_off_the_tab_and_hub_but_kept(self):
        self.assertIn("if(tab) tab.style.display = rlShown() && !off ? '' : 'none';", read('static', 'js', 'roles.js'))
        self.assertIn("case 'roles': return typeof rlShown === 'function' && rlShown() && !(typeof offForNow === 'function' && offForNow('roles'));",
                      read('static', 'js', 'bottom-nav.js'))
        self.assertIn('<div class="view" id="rolesView">', self.page)

    def test_tools_pages_move_so_none_is_lost(self):
        self.assertIn('body.tools-off .tab[data-views~="knownumbers"],', self.css)
        self.assertIn('body:not(.tools-off) .tools-moved{display:none !important;}', self.css)
        lists = self.page[self.page.index('data-group="oe"'):self.page.index('data-group="experience"')]
        self.assertIn('class="tab-dropdown-item tools-moved" role="menuitem" aria-controls="prepboardView" data-view="prepboard">Prep Board', lists)
        numbers = self.page[self.page.index('data-group="numbers"'):]
        numbers = numbers[:numbers.index('</div>\n      </div>')]
        for view in ('scoreboard', 'knownumbers', 'forecast'):
            self.assertIn(f'data-view="{view}"', numbers)
        self.assertIn('class="tab-group full-only tools-moved" data-group="numbers"', self.page)

    def test_cem_off_the_site_data_kept(self):
        self.assertIn("if(view === 'cem' && typeof CEM_SHOWN !== 'undefined' && !CEM_SHOWN) view = 'home';", read('static', 'js', 'navigation.js'))
        self.assertIn("case 'cem': return !(typeof offForNow === 'function' && offForNow('cem'));", read('static', 'js', 'bottom-nav.js'))
        self.assertIn('|| offForNow(l.view)', self.launch)                     # no pill
        self.assertIn('body.cem-off .gx-cem-link{display:none !important;}', self.css)   # no link from Guest Obsession
        self.assertIn('<div class="view" id="cemView">', self.page)
        self.assertIn("'cem': ['cemEntries'],", read('app.py'))               # the saved months stay
