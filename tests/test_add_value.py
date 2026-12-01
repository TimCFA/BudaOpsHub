"""How can I help? (Tim, Dec 1 2026): a page for Team Leads and up of what
needs a leader now and the ways to add value by the time they have
(static/js/add-value.js), opened from one line on a leader's Home.

Run: python3 -m unittest discover tests
The logic runs in node on Home's card helpers (tests/right_now_runner.js,
Monday 5:10 PM, Dinner). Names are made up.
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run(*cases):
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'right_now_runner.js')], input=json.dumps({'cases': list(cases)}),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


SETUP = """
  fohRoster[today] = [{name: 'Ana Ruiz', start: '12:00p', end: '8:30p'}, {name: 'Leo Park', start: '2:00p', end: '10:30p', leader: true},
                      {name: 'Kai Mercer', start: '4:00p', end: '9:00p', training: true}];
  bohRoster[today] = [{name: 'Sam Ortiz', start: '1:30p', end: '10:30p', leader: true}];
  posAssignments['foh||' + today + '||Dinner (5:00-8:00)||Drinks 1'] = 'Ana Ruiz';
  posAssignments['foh||' + today + '||Dinner (5:00-8:00)||Host 1'] = 'Kai Mercer';
"""


def as_who(role, name, body, extra=''):
    return f"""c => {{ {SETUP} {extra}
      acUser = {json.dumps({'role': role, 'name': name})};
      launchManager = {'true' if role in ('director', 'manager') else 'false'};
      {body} }}"""


class HomeLine(unittest.TestCase):
    def test_a_leader_gets_one_line_a_team_member_none(self):
        body = "const v = rnViewer(), card = rnCardFor(v, rnDay()); return card.rows.filter(r => r.go === 'addvalue').map(r => [r.text, rnItemOf(r, card)]);"
        lead, director, member = run({'op': as_who('lead', 'Leo Park', body)}, {'op': as_who('director', 'Tim Lane', body)},
                                     {'op': as_who('member', 'Ana Ruiz', body)})
        self.assertEqual(len(lead), 1)
        self.assertTrue(lead[0][0].startswith('How can I help: '))
        self.assertEqual(lead[0][1], 'addvalue')
        self.assertEqual(len(director), 1)
        self.assertEqual(member, [])

    def test_it_counts_what_needs_a_leader(self):
        body = "const v = rnViewer(), card = rnCardFor(v, rnDay()); return card.rows.find(r => r.go === 'addvalue').text;"
        got = run({'op': as_who('lead', 'Leo Park', body, "gaps['foh|Dinner'] = {open: ['Host 2'], unplaced: [], filled: 9};")})[0]
        # The open spot and the Food Safety walkthrough not started.
        self.assertTrue(got.startswith('How can I help: 2 things need a leader'), got)

    def test_all_covered_banner_opens_the_page(self):
        body = "const v = rnViewer(), card = rnCardFor(v, rnDay()); return [card.first.big, card.first.go];"
        got = run({'op': as_who('lead', 'Leo Park', body)})[0]
        self.assertEqual(got, ['Dinner is covered', 'addvalue'])

    def test_a_section_on_the_edit_home_lists(self):
        got = run({'op': "c => [RN_LAYOUTS.lead.includes('addvalue'), RN_LAYOUTS.director.indexOf('addvalue') < RN_LAYOUTS.director.indexOf('more'), RN_ITEM_LABELS.addvalue]"})[0]
        self.assertEqual(got, [True, True, 'How can I help?'])


class Needs(unittest.TestCase):
    def test_what_the_hub_knows_needs_a_leader(self):
        body = "return avNeeds('foh', rnDay()).map(r => [r.text, r.go, r.tone]);"
        extra = """gaps['foh|Dinner'] = {open: ['Host 2'], unplaced: ['Mia Cole'], filled: 9};
          handoff = {name: 'Dinner to Late Night (7:00pm - 8:00pm)', owners: {Restrooms: ['Ana Ruiz']}, done: {Restrooms: {checked: 1, total: 8}}};
          wasteFoh = 130;"""
        rows = run({'op': as_who('lead', 'Leo Park', body, extra)})[0]
        texts = [r[0] for r in rows]
        self.assertEqual(texts[0], 'open spot for Dinner: Host 2')
        self.assertEqual(rows[0][1], 'spot:foh|Dinner (5:00-8:00)|Host 2')
        self.assertIn('on the clock with no spot: Mia', texts)
        self.assertTrue(any(t.startswith('zone with nobody: Dining Room') for t in texts), texts)
        self.assertIn('Food Safety walkthrough: not started today', texts)
        self.assertTrue(any(t.startswith('waste today: over the $100 limit') for t in texts), texts)
        # A new hire on the floor is a chance to coach, not a problem: no red.
        hire = [r for r in rows if r[0].startswith('new hire on the floor: Kai')]
        self.assertEqual(len(hire), 1)
        self.assertIn('on Host 1', hire[0][0])
        self.assertEqual(hire[0][2], '')

    def test_the_kitchen_has_its_own_and_its_spanish(self):
        body = "return avNeeds('boh', rnDay()).map(r => [r.text, r.es]);"
        rows = run({'op': as_who('lead', 'Sam Ortiz', body, "gaps['boh|Dinner'] = {open: ['Breader 2'], unplaced: [], filled: 6};")})[0]
        self.assertEqual(rows[0], ['open spot for Dinner: Breader 2', 'Lugares abiertos ahora'])
        self.assertFalse(any('zone' in t for t, _ in rows))       # Zone Resets are front of house's
        self.assertTrue(all(es for _, es in rows), rows)

    def test_nothing_when_the_store_is_closed(self):
        body = "return avNeeds('foh', rnDay()).length;"
        self.assertEqual(run({'op': as_who('lead', 'Leo Park', body), 'at': '2026-10-19T22:30:00-05:00'})[0], 0)


class Ideas(unittest.TestCase):
    def test_every_side_has_ideas_for_every_time(self):
        got = run({'op': "c => ['foh', 'boh'].map(s => AV_TIMES.map(m => AV_IDEAS.filter(i => i.side === s && i.mins === m).length))"})[0]
        for side in got:
            for n in side:
                self.assertGreaterEqual(n, 4)
                self.assertLessEqual(n, 7)        # one screen, no scrolling through a wall

    def test_every_kitchen_idea_has_its_spanish(self):
        got = run({'op': "c => AV_IDEAS.filter(i => i.side === 'boh').flatMap(i => [i.text, i.why, AV_AREAS[i.area]]).filter(t => !esText(t))"})[0]
        self.assertEqual(got, [])

    def test_every_tap_goes_somewhere_rnGo_knows(self):
        got = run({'op': "c => { handoff = {name: 'Dinner to Late Night (7:00pm - 8:00pm)'}; return AV_IDEAS.filter(i => i.go).map(i => avGoOf(i.go)); }"})[0]
        rngo = read('static', 'js', 'right-now.js')
        for go in got:
            what = go.split(':')[0]
            self.assertIn(f"'{what}'", rngo, go)
            self.assertNotIn('{', go)


class Wiring(unittest.TestCase):
    def test_leaders_only_everywhere(self):
        nav = read('static', 'js', 'navigation.js')
        self.assertIn("if(view === 'addvalue' && typeof scHidden === 'function' && scHidden()) view = 'zonereset';", nav)
        self.assertIn("if(view === 'addvalue' && typeof avActivate === 'function') avActivate();", nav)
        self.assertIn("{view: 'addvalue', label: 'Add Value', sub: '¿Cómo ayudo?', leaders: true}", read('static', 'js', 'launch-mode.js'))
        self.assertIn('body.sc-hidden [data-view="addvalue"]', read('static', 'css', 'theme-cfa.css'))

    def test_page_and_address(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="addvalueView"', page)
        self.assertIn('data-views="zonereset huddle timers foodsafety safecount prepboard addvalue"', page)
        self.assertIn('<script src="/static/js/add-value.js" defer></script>', page)
        self.assertIn("addvalue: '/lists/add-value'", read('static', 'js', 'page-links.js'))

    def test_saves_nothing(self):
        js = read('static', 'js', 'add-value.js')
        for word in ('saveState', '/api/state/sync', 'fetch('):
            self.assertNotIn(word, js)
        self.assertIsNone(re.search(r'localStorage\.setItem\((?!AV_SIDE_KEY)', js))


if __name__ == '__main__':
    unittest.main()
