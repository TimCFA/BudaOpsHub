"""Each person's own Home (Tim, Nov 25 2026): under the banner, someone
signed in by name hides what they don't need and puts the rest in their own
order (right-now.js "Each person's own Home", home-edit.js, app.py
/api/me/home). Fixed: the greeting, the quote, the banner, a new hire's card,
the way to sign in. A hidden line that needs someone (red) shows anyway.
Nothing changes for someone who never opens the sheet.

Run: python3 -m unittest discover tests
Card logic runs in node (tests/right_now_runner.js); Firebase is a dict of
paths (FakeRef). Names are made up.
"""
import json
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import subprocess  # noqa: E402
import app as appmod  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def run(*cases):
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'right_now_runner.js')], input=json.dumps({'cases': list(cases)}),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


# Monday 5:10 PM, Dinner (the runner's clock): a FOH team member on Drinks 1, a leader on.
SETUP = """
  fohRoster[today] = [{name: 'Ana Ruiz Lopez', start: '12:00p', end: '8:30p'}, {name: 'Leo Park', start: '2:00p', end: '10:30p', leader: true}];
  bohRoster[today] = [{name: 'Sam Ortiz', start: '1:30p', end: '10:30p'}];
  posAssignments['foh||' + today + '||Dinner (5:00-8:00)||Drinks 1'] = 'Ana Ruiz Lopez';
  posAssignments['foh||' + today + '||Close (8:00-10:00)||Host 1'] = 'Ana Ruiz Lopez';
  posAssignments['foh||' + today + '||Dinner (5:00-8:00)||Lead Captain'] = 'Leo Park';
"""

store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        if self.path in store:
            return store[self.path]
        kids = {k[len(self.path) + 1:]: v for k, v in store.items() if k.startswith(self.path + '/')}
        return kids or None

    def set(self, value):
        store[self.path] = value

    def delete(self):
        store.pop(self.path, None)


def card_with(role, name, prefs, extra=''):
    """The card's rows as [section, text, folded] after someone's choice."""
    return f"""c => {{ {SETUP} {extra}
      acUser = {json.dumps({'role': role, 'name': name})};
      launchManager = {'true' if role in ('director', 'manager') else 'false'};
      const v = rnViewer(), card = rnCardFor(v, rnDay());
      const before = card.rows.map(r => r.text);
      rnApplyPrefs(card, v, {json.dumps(prefs)});
      return {{before, rows: card.rows.map(r => [rnItemOf(r, card), r.text, !!r.more]), order: card.order || null, pea: card.rows.some(r => r.go === 'mypea')}};
    }}"""


class Card(unittest.TestCase):
    def test_nothing_changes_until_someone_chooses(self):
        got = run({'op': card_with('member', 'Ana Ruiz', {'order': [], 'hidden': []})},
                  {'op': card_with('director', 'Tim Lane', {'order': [], 'hidden': []})})
        for g in got:
            self.assertEqual([r[1] for r in g['rows']], g['before'])
            self.assertIsNone(g['order'])

    def test_a_team_member_hides_a_section(self):
        got = run({'op': card_with('member', 'Ana Ruiz', {'order': [], 'hidden': ['shift', 'leading']})})[0]
        kinds = [r[0] for r in got['rows']]
        self.assertNotIn('shift', kinds)
        self.assertNotIn('leading', kinds)
        self.assertIn('spots', kinds)
        self.assertLess(len(got['rows']), len(got['before']))

    def test_a_team_member_puts_their_shift_first(self):
        got = run({'op': card_with('member', 'Ana Ruiz', {'order': ['shift', 'spots', 'leading'], 'hidden': []})})[0]
        self.assertEqual(got['rows'][0][0], 'shift')
        self.assertEqual(got['order'][:3], ['celebrate', 'shift', 'spots'])   # what's celebrated about them stays first
        # What the saved order didn't name goes in at its default place.
        self.assertEqual(sorted(got['order']), sorted(['celebrate', 'spots', 'guide', 'plan', 'shift', 'leading', 'zone', 'tickets', 'trial', 'training', 'given', 'pea', 'badge', 'cal']))

    def test_a_hidden_line_that_needs_someone_shows_anyway(self):
        """A lead who hides Open spots still sees one nobody is on."""
        got = run({'op': card_with('lead', 'Leo Park', {'order': [], 'hidden': ['openspots']}, extra="gaps['foh|Dinner'] = {open: ['Drinks 2'], unplaced: [], filled: 4};")},
                  {'op': card_with('lead', 'Leo Park', {'order': [], 'hidden': ['openspots']})})
        self.assertIn('openspots', [r[0] for r in got[0]['rows']])         # 1 open: red, stays
        self.assertNotIn('openspots', [r[0] for r in got[1]['rows']])      # all covered: hidden

    def test_a_director_moves_food_safety_up_and_breaks_down(self):
        order = ['week', 'openspots', 'foodsafety', 'unplaced', 'zone', 'tickets', 'leaders', 'review', 'badge', 'cal',
                 'more', 'breaks', 'later', 'roster']
        got = run({'op': card_with('director', 'Tim Lane', {'order': order, 'hidden': []},
                                   extra="breaks.foh = [{name: 'Ana Ruiz Lopez', start: 19 * 60}];")})[0]
        rows = {r[0]: r[2] for r in got['rows']}
        self.assertFalse(rows['foodsafety'])     # out of More about today
        self.assertTrue(rows['roster'])          # still folded
        self.assertTrue(rows['breaks'])          # folded now
        kinds = [r[0] for r in got['rows']]
        self.assertLess(kinds.index('foodsafety'), kinds.index('leaders'))
        self.assertNotIn('waste', kinds)         # waste and uniform credit are off Home (Tim, Dec 6 2026)
        self.assertNotIn('credit', kinds)

    def test_a_roles_default_sits_under_each_persons_own(self):
        """Tim, Dec 6 2026: directors "set (and lock) each role's default
        Home". Their own order and switches go over it; a locked section stays
        as the director set it."""
        ls = "const mem = {}; localStorage = {getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }};"
        role = "rnRoleKeep({team: {order: ['shift', 'spots', 'leading'], hidden: ['zone', 'leading'], locked: ['leading', 'shift'], at: 1}});"
        got = run({'op': "c => { " + ls + """ const v = {role: 'member', name: 'Ana Ruiz'};
            const none = rnEffectivePrefs(v, null);
            """ + role + """
            return [none, rnEffectivePrefs(v, null), rnEffectivePrefs(v, {order: [], hidden: []}),
                    rnEffectivePrefs(v, {order: [], hidden: ['shift', 'trial']}),
                    rnEffectivePrefs(v, {order: ['zone', 'spots'], hidden: []}),
                    rnEffectivePrefs({role: 'lead', name: 'Leo Park'}, null)]; }"""})[0]
        first = lambda order: [k for k in order if k in ('shift', 'spots', 'leading', 'zone')]
        self.assertIsNone(got[0])                                    # no default set: as before
        self.assertEqual(first(got[1]['order']), ['shift', 'spots', 'leading', 'zone'])
        self.assertEqual(sorted(got[1]['hidden']), ['leading', 'zone'])
        self.assertEqual(got[2], got[1])                             # "reset to default" is the role's
        self.assertEqual(sorted(got[3]['hidden']), ['leading', 'trial'])   # their own switches; shift is locked on, leading locked off
        self.assertEqual(first(got[3]['order']), ['shift', 'spots', 'leading', 'zone'])
        self.assertEqual(first(got[4]['order'])[:2], ['zone', 'spots'])    # their own order
        self.assertEqual(got[4]['hidden'], ['leading'])              # they un-hid their zone; the locked one stays off
        self.assertIsNone(got[5])                                    # another role: none set
        op = card_with('member', 'Ana Ruiz', {'order': [], 'hidden': []}, extra=ls + role)
        mine = 'rnApplyPrefs(card, v, {"order": [], "hidden": []});'
        self.assertIn(mine, op)
        card = run({'op': op.replace(mine, 'rnApplyPrefs(card, v, rnEffectivePrefs(v, null));')})[0]
        kinds = [r[0] for r in card['rows']]
        self.assertEqual(kinds[0], 'shift')
        self.assertNotIn('leading', kinds)
        js = read('static', 'js', 'right-now.js')
        self.assertIn("const prefs = rnEffectivePrefs(v, rnMayEdit(v) ? rnPrefsFor(v.name) : rnSeenPrefs(v));", js)
        self.assertIn("rnApplyPrefs(card, v, prefs);", js)   # View as: that person's own (Dec 7 2026)
        he = read('static', 'js', 'home-edit.js')
        for piece in ("'/api/home/defaults'", 'data-he-lock', 'data-he-role', 'if(got.roles && !heRoleTimer) rnRoleKeep(got.roles)'):
            self.assertIn(piece, he)

    def test_lines_from_the_other_open_prs_have_a_section(self):
        """Dec 1 2026: a team member's own zone opens over Home (myzone:), and
        leaders get a PEA scores line (go 'pea'). Both stay switchable."""
        got = run({'op': """c => { const card = {team: true};
            return [rnItemOf({go: 'myzone:Dinner to Late Night (7:00pm - 8:00pm)|Restrooms', text: 'your zone: Restrooms'}, card),
                    rnItemOf({go: 'pea', text: 'PEAs a day this month · 13 given in 3 days open'}, {team: false}),
                    RN_LAYOUTS.lead.includes('peascores'), RN_LAYOUTS.director.indexOf('peascores') < RN_LAYOUTS.director.indexOf('more')]; }"""})[0]
        self.assertEqual(got, ['zone', 'peascores', True, True])

    def test_the_new_hires_on_today_line_has_a_section(self):
        """Dec 2 2026: leaders' "new hires on today" line (go 'newhires:<side>')."""
        got = run({'op': """c => [rnItemOf({go: 'newhires:foh', text: 'new hires on today: Ana (Day 6)'}, {team: false}),
                    RN_LAYOUTS.lead.includes('newhires'), RN_LAYOUTS.director.indexOf('newhires') < RN_LAYOUTS.director.indexOf('more'),
                    RN_LAYOUTS.team.includes('newhires'), rnItemLabel('newhires', 'lead')]"""})[0]
        self.assertEqual(got, ['newhires', True, True, False, 'New hires on today'])

    def test_pea_can_be_hidden(self):
        pea = "rnMine.pea = {positions: [{position: 'Drinks', avg: 2.9, tier: 'crushing', tierLabel: 'Crushing It', total: 5, last: 'Oct 1'}]};"
        got = run({'op': card_with('member', 'Ana Ruiz', {'order': [], 'hidden': []}, extra=pea)},
                  {'op': card_with('member', 'Ana Ruiz', {'order': [], 'hidden': ['pea']}, extra=pea)})
        self.assertTrue(got[0]['pea'])
        self.assertFalse(got[1]['pea'])

    def test_every_line_belongs_somewhere_its_role_lists(self):
        """Every line the cards draw today maps to a section on its role's list."""
        got = run(*[{'op': f"""c => {{ {SETUP} gaps['foh|Dinner'] = {{open: ['Drinks 2'], unplaced: ['Kai Moss'], filled: 4}};
                      handoff = {{name: 'Dinner to Late Night (7:00pm - 8:00pm)', owners: {{Restrooms: ['Ana Ruiz Lopez']}}, done: {{}}}};
                      breaks.foh = [{{name: 'Ana Ruiz Lopez', start: 17 * 60 + 30}}];
                      acUser = {json.dumps({'role': role, 'name': name})}; launchManager = {'true' if role == 'director' else 'false'};
                      const v = rnViewer(), card = rnCardFor(v, rnDay());
                      return card.rows.filter(r => r.go).map(r => [rnItemOf(r, card), RN_LAYOUTS[rnLayoutOf(v)].includes(rnItemOf(r, card)), r.text]); }}"""}
                    for role, name in (('member', 'Ana Ruiz'), ('lead', 'Leo Park'), ('director', 'Tim Lane'))])
        for rows in got:
            self.assertTrue(rows)
            self.assertEqual([r for r in rows if not r[1]], [])

    def test_saved_orders_meet_new_sections(self):
        got = run({'op': """c => [rnOrderOf(['cal', 'spots'], ['spots', 'shift', 'cal', 'pea']), rnOrderOf(['gone', 'pea', 'pea'], ['spots', 'pea']), rnOrderOf(null, ['a', 'b'])]"""})[0]
        self.assertEqual(got, [['cal', 'pea', 'spots', 'shift'], ['spots', 'pea'], ['a', 'b']])

    def test_only_someone_signed_in_as_themselves(self):
        got = run({'op': """c => [
            rnMayEdit({role: 'member', name: 'Ana Ruiz'}), rnMayEdit({role: 'director', name: 'Tim Lane'}),
            rnMayEdit({role: 'manager', name: ''}), rnMayEdit({role: 'none', name: ''}),
            (() => { vaActive = () => true; const r = rnMayEdit({role: 'member', name: 'Ana Ruiz'}); vaActive = undefined; return r; })()]"""})[0]
        self.assertEqual(got, [True, True, False, False, False])

    def test_the_edit_link_sits_under_the_card(self):
        got = run({'op': f"""c => {{ {SETUP} acUser = {{role: 'member', name: 'Ana Ruiz'}}; heOpen = () => 0;
                      renderRightNow(); const a = document.getElementById('rightNow').innerHTML;
                      acUser = null; renderRightNow(); const b = document.getElementById('rightNow').innerHTML; return [a, b]; }}"""})[0]
        self.assertIn('data-rn-edit', got[0])
        self.assertNotIn('data-rn-edit', got[1])          # a phone nobody signed in on


def banner_with(role, name, pick, extra=''):
    """The banner after someone picks what it shows (rnApplyBanner)."""
    return f"""c => {{ {SETUP} {extra}
      acUser = {json.dumps({'role': role, 'name': name})};
      launchManager = {'true' if role in ('director', 'manager') else 'false'};
      const v = rnViewer(), card = rnCardFor(v, rnDay());
      const was = card.first && card.first.k;
      rnApplyBanner(card, v, {json.dumps(pick)});
      return {{was, k: card.first && card.first.k, big: card.first && card.first.big, text: card.first && card.first.text,
               tone: card.first && card.first.tone, rows: card.rows.map(r => rnItemOf(r, card))}};
    }}"""


class BannerChoice(unittest.TestCase):
    """Tim, Dec 8 2026: "Could have the ability to choose what shows on the
    banner as well? ... only a minority of people will go in and customize
    ... they are better off with the defaults". Automatic unless they pick;
    what needs them still wins."""

    def test_automatic_changes_nothing(self):
        got = run({'op': banner_with('member', 'Ana Ruiz', '')})[0]
        self.assertEqual(got['k'], got['was'])

    def test_a_pick_takes_the_banner_and_leaves_the_rows(self):
        got = run({'op': banner_with('member', 'Ana Ruiz', 'shift')},
                  {'op': banner_with('member', 'Ana Ruiz', 'leading')})
        for g, sec in zip(got, ('shift', 'leading')):
            self.assertNotEqual(g['k'], g['was'])
            self.assertNotIn(sec, g['rows'])
            self.assertTrue(g['text'])

    def test_not_one_of_their_picks_is_automatic(self):
        got = run({'op': banner_with('member', 'Ana Ruiz', 'roster')},
                  {'op': banner_with('member', 'Ana Ruiz', 'nothing')})
        for g in got:
            self.assertEqual(g['k'], g['was'])

    def test_what_needs_them_still_wins(self):
        """A director with no leader on the Kitchen floor keeps that banner."""
        got = run({'op': banner_with('director', 'Tim Lane', 'leaders')})[0]
        self.assertEqual(got['tone'], 'bad')
        self.assertEqual(got['k'], got['was'])

    def test_every_pick_is_a_section_of_its_role(self):
        rn = read('static', 'js', 'right-now.js')
        layouts = run({'op': "c => RN_LAYOUTS"})[0]
        picks = run({'op': "c => RN_BANNER_PICKS"})[0]
        self.assertEqual(sorted(picks), sorted(layouts))
        for layout, ids in picks.items():
            for i in ids:
                self.assertIn(i, layouts[layout], (layout, i))
        self.assertIn('rnApplyBanner(card, v, prefs && prefs.banner)', rn)

    def test_the_sheet_folds_it_to_one_line_automatic_first(self):
        he = read('static', 'js', 'home-edit.js')
        self.assertIn('heBannerHtml(s)', he)
        self.assertIn("banner: now.banner || ''", he)               # sent
        self.assertIn("banner: got.banner || ''", he)               # read back
        self.assertIn("else s.banner = '';", he)                    # Reset to default
        self.assertIn('bannerOpen: false', he)                      # folded until tapped
        self.assertIn(" <em>recommended</em>", he)


class Words(unittest.TestCase):
    def test_every_section_name_has_its_spanish(self):
        js = read('static', 'js', 'right-now.js') + read('static', 'js', 'home-edit.js')
        labels = set()
        for table in ('RN_ITEM_LABELS', 'RN_LEADER_LABELS', 'RN_DIRECTOR_LABELS'):
            body = re.search(table + r' = \{([\s\S]*?)\};', js).group(1)
            labels |= set(re.findall(r":\s*'([^']+)'", body))
        labels |= set(re.findall(r"heEs\('([^']+)'\)", js))
        es = read('static', 'js', 'spanish.js')
        missing = sorted(t for t in labels if f"'{t}':" not in es)
        self.assertEqual(missing, [])

    def test_wired_with_the_late_scripts(self):
        page = read('cfa-buda-ops-hub-complete.html')
        names = re.findall(r'<script src="/static/(?:js|forms)/([\w.-]+)\.js" defer>', page)
        self.assertIn('home-edit', names)
        self.assertGreater(names.index('home-edit'), names.index('early-paint'))
        he = read('static', 'js', 'home-edit.js')
        self.assertIn("'/api/me/home'", he)
        self.assertNotIn('/api/state/sync', he)
        self.assertNotIn('saveState', he)


class Drag(unittest.TestCase):
    """Tim, Nov 30 2026: drag and drop instead of arrows."""
    def test_rows_move_by_a_drag_handle_not_arrows(self):
        he = read('static', 'js', 'home-edit.js')
        css = read('static', 'css', 'theme-cfa.css')
        self.assertIn('data-he-grip', he)
        self.assertNotIn('data-he-up', he)
        self.assertNotIn('he-arrow', css)
        for ev in ('pointerdown', 'pointermove', 'pointerup', 'pointercancel'):
            self.assertIn(f"'{ev}'", he)
        self.assertIn('setPointerCapture', he)
        # The handle takes the touch, so the sheet still scrolls everywhere else.
        self.assertRegex(css, r'\.he-grip\{[^}]*touch-action:none')
        # The arrow keys still move a row from its handle.
        self.assertIn("'ArrowUp'", he)


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        self.c = appmod.app.test_client()
        appmod._home_defaults_kept.update(at=0.0, data=None)

    def tearDown(self):
        appmod.db.reference = self.was
        appmod._home_defaults_kept.update(at=0.0, data=None)

    def as_(self, name=None, role=None, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def test_signed_out_and_the_shared_pin_keep_the_default(self):
        self.assertEqual(self.c.get('/api/me/home').status_code, 403)
        self.as_(manager=True)
        self.assertEqual(self.c.post('/api/me/home', json={'order': [], 'hidden': []}).status_code, 403)

    def test_saved_to_the_person_and_read_back(self):
        self.as_('Ana Ruiz', 'member')
        self.assertEqual(self.c.get('/api/me/home').get_json(), {'order': [], 'hidden': [], 'banner': '', 'at': 0, 'roles': {}})
        r = self.c.post('/api/me/home', json={'order': ['shift', 'spots', 'shift', 'Bad!', 3], 'hidden': ['pea']})
        self.assertEqual(r.status_code, 200)
        got = self.c.get('/api/me/home').get_json()
        self.assertEqual((got['order'], got['hidden']), (['shift', 'spots'], ['pea']))
        self.assertGreater(got['at'], 0)
        self.assertEqual(list(store), [f"homePrefs/{appmod._pass_key('Ana Ruiz')}"])
        # Someone else has their own.
        self.as_('Leo Park', 'lead')
        self.assertEqual(self.c.get('/api/me/home').get_json()['order'], [])

    def test_the_banner_choice_is_kept(self):
        self.as_('Ana Ruiz', 'member')
        r = self.c.post('/api/me/home', json={'order': [], 'hidden': [], 'banner': 'pea'})
        self.assertEqual(r.get_json()['banner'], 'pea')
        self.assertEqual(self.c.get('/api/me/home').get_json()['banner'], 'pea')
        # Anything not a section's shape is Automatic.
        self.c.post('/api/me/home', json={'order': [], 'hidden': [], 'banner': '<b>'})
        self.assertEqual(self.c.get('/api/me/home').get_json()['banner'], '')
        self.c.post('/api/me/home', json={'order': [], 'hidden': []})
        self.assertEqual(self.c.get('/api/me/home').get_json()['banner'], '')

    def test_a_director_sets_and_locks_a_roles_default(self):
        """Tim, Dec 6 2026: directors "set (and lock) each role's default Home"."""
        body = {'layout': 'team', 'order': ['shift', 'spots'], 'hidden': ['zone'], 'locked': ['zone', 'pea', 'Bad!']}
        for who in ((None, None, False), ('Ana Ruiz', 'member', False), ('Leo Park', 'lead', False), (None, None, True)):   # signed out, the team, the shared PIN
            self.as_(who[0], who[1], manager=who[2])
            self.assertIn(self.c.post('/api/home/defaults', json=body).status_code, (401, 403), who)
        self.assertEqual(store, {})
        self.as_('Tim Lane', 'director')
        self.assertEqual(self.c.post('/api/home/defaults', json={'layout': 'everyone', 'order': [], 'hidden': [], 'locked': []}).status_code, 400)
        r = self.c.post('/api/home/defaults', json=body)
        self.assertEqual(r.status_code, 200)
        team = r.get_json()['roles']['team']
        self.assertEqual((team['order'], team['hidden'], team['locked'], team['by']), (['shift', 'spots'], ['zone'], ['zone', 'pea'], 'Tim Lane'))
        self.assertEqual(list(store), ['homeDefaults/team'])
        # It rides on a person's own read: no second call from a phone.
        self.as_('Ana Ruiz', 'member')
        got = self.c.get('/api/me/home').get_json()
        self.assertEqual(got['roles']['team']['locked'], ['zone', 'pea'])
        self.assertEqual(got['order'], [])                        # their own choice is untouched
        self.assertFalse(self.c.get('/api/home/defaults').get_json()['canSet'])
        # Back to the hub's own.
        self.as_('Tim Lane', 'director')
        self.assertEqual(self.c.post('/api/home/defaults', json={'layout': 'team', 'reset': True}).get_json()['roles'], {})
        self.assertEqual(store, {})

    def test_not_a_layout_is_refused(self):
        self.as_('Ana Ruiz', 'member')
        self.assertEqual(self.c.post('/api/me/home', json={'order': 'spots', 'hidden': []}).status_code, 400)
        self.assertEqual(store, {})
