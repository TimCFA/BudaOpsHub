"""Needs you (Tim, Dec 13 2026: "5. Yes", then "Build it as mocked up").

One list of what waits on the person holding the phone, built only from what
the pages already know (Home's own card, the Admin Team's inbox count,
Points' To do, schedule requests). Its way in is a row atop Hub and a count
on the bar's Hub tab: nothing new on Home. The list's logic runs in node
against a stubbed Home card.
"""
import json
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


NODE = shutil.which('node')

HARNESS = r"""
const vm = require('vm'), fs = require('fs');
const src = fs.readFileSync(process.argv[1], 'utf8');
const card = JSON.parse(process.argv[2]), who = JSON.parse(process.argv[3]);
const ctx = {
  console, Date, JSON, Math, Number, String, Set, Object, Array, RegExp,
  window: {}, setInterval: () => 0,
  document: {addEventListener(){}, getElementById(){ return null; }},
  RN_NEEDS: ['bad', 'flag'],
  launchManager: !!who.mgr,
  rnViewer: () => ({role: who.role, name: who.name}),
  rnDay: () => ({}),
  rnCardFor: () => JSON.parse(JSON.stringify(card)),
  rnParts: text => { const i = text.indexOf(': '); const kicker = i > 0 && i <= 28 ? text.slice(0, i) : ''; const rest = kicker ? text.slice(i + 2) : text; const j = rest.indexOf(' · '); return {kicker, value: j > 0 ? rest.slice(0, j) : rest, detail: j > 0 ? rest.slice(j + 3) : ''}; },
  rnCap: s => /^[a-z]+([\s,]|$)/.test(s) ? s.charAt(0).toUpperCase() + s.slice(1) : s,
  hlFormsWaiting: () => who.forms || 0,
  hubAdminCounts: () => who.points ? [{key: 'points', label: 'Points', n: who.points, open(){}}] : [],
};
vm.createContext(ctx);
vm.runInContext(src, ctx);
const items = vm.runInContext('nyItems()', ctx);
console.log(JSON.stringify(items.map(i => ({now: i.now, label: i.label, what: i.what, meta: i.meta, tag: i.tag, go: i.go}))));
"""


@unittest.skipUnless(NODE, 'node is not installed')
class TheList(unittest.TestCase):
    def items(self, card, who):
        out = subprocess.run([NODE, '-e', HARNESS, os.path.join(ROOT, 'static', 'js', 'needs-you.js'), json.dumps(card), json.dumps(who)],
                             capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        return json.loads(out.stdout.strip().splitlines()[-1])

    LEAD = {'first': {'text': 'Nobody is on iPOS 1 (Captain) for Lunch (FOH).', 'k': 'Nobody is on', 'big': 'iPOS 1 (Captain)', 'sub': 'for Lunch (FOH)',
                      'tone': 'bad', 'go': 'spot:foh|Lunch (10:30-1:00)|iPOS 1 (Captain)'},
            'rows': [
                {'n': '2', 'text': 'FOH open spots for Lunch', 'tone': 'bad', 'go': 'spot:foh|Lunch (10:30-1:00)|iPOS 1 (Captain)'},
                {'n': '0', 'text': 'BOH open spots for Lunch', 'tone': 'ok', 'go': 'setups:boh|2026-12-05|Lunch'},
                {'n': '0/9', 'text': 'zones reset · Lunch → Mid at 1:00 · 3 with nobody', 'tone': '', 'go': 'zone:Lunch to Mid'},
                {'n': '7.5', 'text': 'PEAs a day this month · 83 given in 11 days open', 'tone': '', 'go': 'pea'},
                {'n': '2d', 'text': 'hospitality order for January’s kits · due Tue, Dec 15', 'tone': '', 'go': 'hospitality'},
                {'n': '1', 'text': 'celebration this week: Layla’s birthday Sat', 'tone': '', 'go': 'celebrate'},
            ]}

    def test_only_what_needs_someone(self):
        got = self.items(self.LEAD, {'role': 'lead', 'name': 'Avery Collins'})
        # The red banner, the leaders' zones with nobody, the order coming due; never the PEAs, a birthday or a green line,
        # and the open-spots line that opens the same spot as the banner only once.
        self.assertEqual([g['go'] for g in got], ['spot:foh|Lunch (10:30-1:00)|iPOS 1 (Captain)', 'zone:Lunch to Mid', 'hospitality'])
        self.assertEqual(got[0], {'now': True, 'label': 'Set Ups · Front', 'what': 'Nobody is on iPOS 1 (Captain) for Lunch (FOH)', 'meta': '', 'tag': '', 'go': got[0]['go']})
        self.assertEqual((got[1]['what'], got[1]['now']), ('3 zones with nobody', True))   # red, as on Home
        self.assertEqual(got[2]['tag'], 'In 2 days')

    def test_whats_wrong_leads(self):
        card = {'first': {'text': 'Winning this week.', 'tone': 'ok', 'go': 'scoreboard'},
                'rows': [{'n': '16', 'text': 'FOH staffed for Lunch · 2 open spots', 'tone': 'flag', 'go': 'spot:foh|Lunch|Bagging'}]}
        got = self.items(card, {'role': 'director', 'name': 'Jordan Ellis'})
        self.assertEqual([(g['what'], g['meta'], g['now']) for g in got], [('2 open spots', '16 FOH staffed for Lunch', True)])   # red, as on Home

    def test_the_team_never_gets_the_leaders_zone_count(self):
        card = dict(self.LEAD, team=True, first=None)
        got = self.items(card, {'role': 'member', 'name': 'Chloe Park'})
        self.assertNotIn('zone:Lunch to Mid', [g['go'] for g in got])

    def test_office_counts(self):
        card = {'first': None, 'rows': []}
        got = self.items(card, {'role': 'admin', 'name': 'Paige Holloway', 'forms': 3, 'points': 2})
        self.assertEqual([g['what'] for g in got], ['3 requests waiting', '2 people have a next step'])

    def test_a_shared_device_has_no_list(self):
        self.assertEqual(self.items(self.LEAD, {'role': '', 'name': ''}), [])


class TheWayIn(unittest.TestCase):
    def setUp(self):
        self.js = read('static', 'js', 'needs-you.js')
        self.nav = read('static', 'js', 'bottom-nav.js')
        self.page = read('cfa-buda-ops-hub-complete.html')

    def test_a_page_with_its_own_address(self):
        self.assertIn("needsyou: {label: 'Needs you'", self.nav)
        self.assertIn("needsyou: '/needs-you'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/needs-you'", read('app.py'))
        self.assertIn("'needsyou'", read('static', 'js', 'launch-mode.js').split('const LAUNCH_VIEWS')[1].split(';')[0])
        self.assertIn('<div class="view" id="needsyouView"><div id="needsyouRoot"', self.page)
        # After the pages it reads.
        self.assertLess(self.page.index('/static/js/home-lines.js'), self.page.index('/static/js/needs-you.js'))

    def test_a_pill_at_hubs_foot_and_a_count_on_its_tab(self):
        # Tim, Dec 19 2026: "let's get rid of the needs you card at the top".
        self.assertNotIn('nyHubRow', self.nav)
        self.assertIn("if(typeof nyHubFoot === 'function' && who !== 'locked') foot += nyHubFoot();", self.nav)
        self.assertGreater(self.nav.index('foot += nyHubFoot()'), self.nav.index('<h3 class="hub-h">Your go-tos'))
        self.assertIn("n = v === 'hub' ? needCount() : badge(v)", self.nav)
        # The row shows only while something waits.
        self.assertIn("if(!items.length) return '';", self.js)

    def test_manage_first_among_the_go_tos(self):
        # Tim, Dec 19 2026: "I personally need manage higher on the page".
        self.assertIn("gos = ['manage'].concat(gos.filter(v => v !== 'manage'))", self.nav)
        # Only with a manager session; anyone else's is a pill at the foot (it opens a PIN screen).
        self.assertIn("typeof launchManager !== 'undefined' && !!launchManager;", self.nav)
        self.assertIn("&& !manageUp) foot += `<button type=\"button\" class=\"hub-ft\" data-hub-go=\"manage\">", self.nav)

    def test_nothing_new_on_home(self):
        self.assertNotIn('nyItems', read('static', 'js', 'right-now.js'))
        self.assertNotIn('needs-you', read('static', 'js', 'right-now.js'))

    def test_built_from_homes_own_card(self):
        self.assertIn('rnCardFor(v, rnDay())', self.js)
        self.assertIn("typeof RN_NEEDS !== 'undefined' ? RN_NEEDS", self.js)
        # A tap goes where Home's line goes.
        self.assertIn('rnGo(it.go)', self.js)

    def test_the_look(self):
        css = read('static', 'css', 'theme-cfa.css')
        for sel in ('.ny-ft svg{', '.ny-ft.is-bad .ny-ft-n{', '.ny-row{', '.ny-tag{', '.ny-clear{'):
            self.assertIn(sel, css)
        block = css[css.index('.ny-ft svg{'):css.index('.hub-ft[aria-checked')]
        self.assertFalse(re.search(r'#[0-9a-fA-F]{3,6}\b(?!.*fff)', block.replace('#fff', '')), 'colour by token only')


if __name__ == '__main__':
    unittest.main()
