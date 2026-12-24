"""Profiles (Tim, Dec 3 2026): Our Team becomes Profiles, a list of the team
and a deep dive on each person (team_extras.py /api/profiles,
static/js/profiles.js). Who sees what:

  Team Members and Trainers   their own profile only (/api/me/page)
  Team Leads                  Team Members' and Trainers' Overview and Growth:
                              no birthday, permit, PTO, credit, orders or goals
                              (Tim: "yes team leads can see that")
  Directors, the Admin Team   everyone, everything

And the name at the top opens a short menu now (Tim: "very minimal
information listed when you click on your name").

Run: python3 -m unittest discover tests
Firebase is a dict of paths. Names are made up.
"""
import os
import re
import sys
import unittest

from navcats import cat_of, menu_on_computer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import app as appmod  # noqa: E402
from test_team_extras import Base, store  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class Profiles(Base):
    def setUp(self):
        super().setUp()
        store['secure/teamPins']['k4'] = {'name': 'Cam Trainer', 'role': 'trainer'}
        appmod._auth_read()
        store['secure/teamProfiles/' + appmod._profile_key('Ana Ruiz')] = {'name': 'Ana Ruiz', 'hireDate': '2026-10-20', 'birthday': '2010-02-03',
                                                                          'permitExpires': '2027-01-02', 'notes': 'Prefers mornings.'}
        store['secure/teamProfiles/' + appmod._profile_key('Ben Cole')] = {'name': 'Ben Cole', 'hireDate': '2024-05-01', 'birthday': '1999-07-07'}

    def test_nobody_signed_in_and_team_members_get_no_list(self):
        for who in ((None, None), ('Ana Ruiz', 'member'), ('Cam Trainer', 'trainer')):
            self.as_(*who)
            self.assertEqual(self.c.get('/api/profiles').status_code, 403, who)
            self.assertEqual(self.c.get('/api/profiles/person?name=Ben%20Cole').status_code, 403, who)

    def test_a_team_lead_sees_team_members_and_trainers_only(self):
        self.as_('Ben Cole', 'lead')
        r = self.c.get('/api/profiles')
        self.assertEqual(r.headers['Cache-Control'], 'no-store')
        d = r.get_json()
        self.assertEqual(d['scope'], 'team')
        self.assertEqual([p['name'] for p in d['people']], ['Ana Ruiz', 'Cam Trainer'])
        self.assertEqual(d['people'][0]['hireDate'], '2026-10-20')
        body = r.get_data(as_text=True)
        for private in ('2010-02-03', '2027-01-02', 'Prefers mornings'):
            self.assertNotIn(private, body)
        # Another leader, a director, the Admin Team: not theirs to open.
        for name in ('Ash Admin', self.director):
            self.assertEqual(self.c.get(f'/api/profiles/person?name={name}').status_code, 403, name)

    def test_a_team_leads_view_of_a_profile_is_overview_and_growth(self):
        self.as_('Ben Cole', 'lead')
        r = self.c.get('/api/profiles/person?name=Ana%20Ruiz')
        self.assertEqual(r.status_code, 200)
        d = r.get_json()
        self.assertEqual(d['scope'], 'team')
        self.assertEqual(set(d), {'name', 'role', 'level', 'levelLabel', 'year', 'own', 'hireDate', 'pea', 'next', 'canEdit', 'scope'})
        self.assertFalse(d['canEdit'])
        self.assertEqual((d['levelLabel'], d['hireDate']), ('Team Member', '2026-10-20'))
        self.assertEqual(d['next']['targetLabel'], 'Certified Team Member')
        body = r.get_data(as_text=True)
        for private in ('2010-02-03', '2027-01-02', 'Prefers mornings', 'pto', 'goals', 'birthday', 'permitExpires'):
            self.assertNotIn(private, body)

    def test_directors_and_the_admin_team_see_everyone_and_everything(self):
        self.as_('Ash Admin', 'admin')
        d = self.c.get('/api/profiles').get_json()
        self.assertEqual(d['scope'], 'all')
        names = [p['name'] for p in d['people']]
        for n in ('Ana Ruiz', 'Ben Cole', 'Ash Admin', 'Cam Trainer', self.director):
            self.assertIn(n, names)
        p = self.c.get('/api/profiles/person?name=Ana%20Ruiz').get_json()
        self.assertEqual((p['scope'], p['birthday'], p['permitExpires'], p['canEdit']), ('all', '2010-02-03', '2027-01-02', True))
        self.assertIn('pto', p)
        self.assertEqual(self.c.get('/api/profiles/person').status_code, 400)


class Page(unittest.TestCase):
    def setUp(self):
        self.pf = read('static', 'js', 'profiles.js')

    def test_wired_in(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertLess(html.index('/static/js/headcount.js'), html.index('/static/js/profiles.js'))
        self.assertLess(html.index('/static/js/team-extras.js'), html.index('/static/js/profiles.js'))
        self.assertEqual(cat_of('headcount'), 'talent')
        self.assertIn("headcount: '/talent/profiles',", read('static', 'js', 'page-links.js'))
        self.assertIn("'/talent/profiles'", read('app.py'))
        self.assertIn("if(typeof pfRender === 'function'){ pfRender(); return; }", read('static', 'js', 'headcount.js'))
        self.assertIn("if(typeof pfActivate === 'function') pfActivate(); else renderHeadcountView();", read('static', 'js', 'navigation.js'))

    def test_old_team_link_lands_on_profiles(self):
        r = appmod.app.test_client().get('/team')
        self.assertEqual((r.status_code, r.headers['Location'].endswith('/talent/profiles')), (302, True))

    def test_who_sees_what_on_the_page(self):
        self.assertIn('function pfAllowed(){ return pfLeadUp() || !!pfMyName(); }', self.pf)
        self.assertIn('function pfMayList(){ return pfLeadUp(); }', self.pf)
        self.assertIn("if(pfFull()) tabs.push(['record', 'HR file']);", self.pf)          # HR file: directors and the Admin Team
        self.assertIn("['leaders', 'Leaders', 'full']", self.pf)
        self.assertIn("['needs', 'Needs something', 'full']", self.pf)
        # View as: never the /api/me/ answers (they'd be Tim's own).
        self.assertIn("const mine = pfIsMine(name) && !(typeof vaActive === 'function' && vaActive());", self.pf)

    def test_at_a_glance_is_admin_facts(self):
        """Tim, Dec 18 2026: position (certified or not), hire date and time
        with us, anything expiring soon; the steps to what's next sit on
        PEAs & training, naming the PEAs still to get there."""
        js = open(os.path.join(ROOT, 'static', 'js', 'profiles.js'), encoding='utf-8').read()
        tiles = js[js.index('function pfTilesHtml(d){'):js.index('function pfPermitTile(d){')]
        self.assertIn('`Position${', tiles)
        self.assertIn('Hired ${mpDateSafe(d.hireDate)}', tiles)
        self.assertIn('pfPermitTile(d)', tiles)
        self.assertNotIn('pfPeaAvg', tiles)
        self.assertNotIn('pfTrial', tiles)
        self.assertIn('return `${pfNextHtml(d)}${typeof grCardHtml', js)      # the Next level steps head the tab, then the growth goal
        self.assertNotIn('${pfTilesHtml(d)}${pfNextHtml(d)}', js)
        self.assertIn('Still to get there:', js)
        # Points in place of Off the roster (Tim, Dec 18 2026).
        self.assertIn('pfPointsTile(d)', tiles)
        self.assertNotIn('pfRoTotal', tiles)

    def test_tabs_say_what_is_in_them_and_no_shift(self):
        # Tim, Dec 18 2026: tabs named for what they hold, and no "working
        # today" or week on a profile: Profiles is the support team's deep dive.
        self.assertIn("['growth', 'PEAs & training']", self.pf)
        self.assertNotIn("'Growth']", self.pf)
        self.assertNotIn("'Record']", self.pf)
        self.assertNotIn('rnOnRoster', self.pf)
        self.assertNotIn('Not on today', self.pf)
        self.assertNotIn('function pfWeekHtml', self.pf)
        self.assertNotIn('tsWeekRows', self.pf)
        self.assertNotIn("'growth-badges'));", self.pf)          # no Badges tile at a glance
        self.assertIn('${pfBadgesHtml()}', self.pf)                      # badges stay on PEAs & training

    def test_our_teams_tools_are_on_profiles(self):
        for attr in ('data-hc-import', 'data-hc-export', 'data-hc-add', 'id="hcImportFile"'):
            self.assertIn(attr, self.pf)
        # A profile without a PIN: from Add a team member's form (Dec 9 2026).
        self.assertIn('data-hc-profile-new', read('static', 'js', 'headcount.js'))
        self.assertIn('Import birthdays and hire dates', self.pf)   # Tim, Dec 3 2026
        self.assertIn('hcProfileHtml(true)', self.pf)               # the profile form on the Record tab
        self.assertIn('function hcTeamPageHtml(){', read('static', 'js', 'headcount.js'))

    def test_the_name_menu_is_short(self):
        mp = read('static', 'js', 'me-page.js')
        draw = mp[mp.index('function mpDraw(){'):mp.index('// ----- taps -----')]
        self.assertEqual(re.findall(r"row\('data-mp-(\w+)'", draw), ['profile', 'home'])
        self.assertIn('data-mp-signout', draw)
        self.assertNotIn('data-mp-switch', mp)   # Tim, Dec 3 2026: it did what Sign out does
        for gone in ('fetch(', 'pea', 'pto', 'permit', 'goals', 'badge'):
            self.assertNotIn(gone, draw.lower())

    def test_on_a_computer_the_profile_scrolls_on_its_own(self):
        # Tim, Dec 3 2026: it wouldn't scroll until the list was scrolled to its end.
        css = read('static', 'css', 'theme-cfa.css')
        rule = css[css.index('.pf-split .pf-right{'):]
        rule = rule[:rule.index('}')]
        for part in ('position:sticky', 'max-height:calc(100vh', 'overflow-y:auto', 'overscroll-behavior:contain'):
            self.assertIn(part, rule)
        self.assertIn("if(keep) root.querySelector('.pf-right').scrollTop = keep;", self.pf)
        self.assertIn('if(!(here && PF_WIDE.matches)) window.scrollTo(0, 0);', self.pf)

    def test_kitchen_spanish_and_line_icons(self):
        es = read('static', 'js', 'spanish.js')
        for phrase in re.findall(r"pfEs\('([^']+)'\)", self.pf) + re.findall(r"mpEs\('([^']+)'\)", read('static', 'js', 'me-page.js')) + ['Overview', 'PEAs & training', 'HR file', 'My profile']:
            self.assertIn(f"\n  '{phrase}': ", es, phrase)
        self.assertIn('.pf-page:not(.is-boh) .es{display:none;}', read('static', 'css', 'theme-cfa.css'))
        self.assertIsNone(re.search('[\U0001F300-\U0001FAFF☀-➿]', self.pf))


if __name__ == '__main__':
    unittest.main()
