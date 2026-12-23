"""Role areas (Tim, Dec 11 2026): "I want Dominique Miller and Jacob Cantu to
have special and full access to the talent page. And we would want to create
something similar for each role but let's start with talent."

A Team Lead's focus on the leader list (leaderRoster, only directors, the
Admin Team and the manager PIN change it) opens that role's area. Talent
Leader opens Talent, on the line Tim picked ("Development, not records"):

  New Hires      in full, Change plan included
  Profiles       everyone but directors and the Admin Team, a Team Lead's
                 Overview and Growth (no birthday, permit, PTO, credit,
                 goals; the steps behind certified pay read only)
  Trials         start one, change its coach; decide and remove stay
                 with directors
  Tenure         everyone they can see (it reads the same list)

Never through hcAllowed / _turnover_access: the Schedule Builder, Turnover
and the people records keep their own rule.

Run: python3 -m unittest discover tests
Names are made up.
"""
import os
import re
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import app as appmod  # noqa: E402
from test_team_extras import Base, store  # noqa: E402
import test_trials  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROSTER = [{'name': 'Ben Cole', 'roles': ['Talent Leader']}, {'name': 'Lia Park', 'roles': ['Stewardship']}]


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def sections(roster=ROSTER):
    return lambda *a, **k: {'manager': {'leaderRoster': roster}}


class TheMap(unittest.TestCase):
    def test_the_page_and_the_server_name_the_same_areas(self):
        js = read('static', 'js', 'sign-in.js')
        m = re.search(r"const ROLE_AREAS = (\{[^}]*\});", js)
        pairs = dict(re.findall(r"'([^']+)':\s*'([^']+)'", m.group(1)))
        self.assertEqual(pairs, appmod.ROLE_AREAS)
        self.assertEqual(appmod.ROLE_AREAS, {'Talent Leader': 'talent'})

    def test_every_role_with_an_area_is_a_leader_role(self):
        roles = re.search(r"const LD_ROLE_CARDS = \{(.*?)\};", read('static', 'js', 'leaders.js'), re.S).group(1)
        for role in appmod.ROLE_AREAS:
            self.assertIn(f"'{role}'", roles)

    def test_the_leader_list_stays_a_directors_to_change(self):
        self.assertIn('leaderRoster', appmod.MANAGER_ONLY_KEYS)

    def test_the_builder_and_the_records_keep_their_own_rule(self):
        self.assertIn('function sdShown(){ return typeof hcAllowed', read('static', 'js', 'schedule-builder.js'))
        hc = read('static', 'js', 'headcount.js')
        allowed = re.search(r"function hcAllowed\(\)\{(.*?)\n\}", hc, re.S).group(1)
        self.assertNotIn('siAreaLead', allowed)
        self.assertNotIn('_area_lead', re.search(r"def _turnover_access\(\):(.*?)\n\n", read('app.py'), re.S).group(1))

    def test_new_hires_opens_by_the_talent_rule_everywhere(self):
        self.assertIn("case 'newhires': return typeof hcTalentFull", read('static', 'js', 'bottom-nav.js'))
        self.assertIn("view === 'newhires' && !(typeof hcTalentFull", read('static', 'js', 'navigation.js'))
        self.assertIn('function thShown(){ return typeof hcTalentFull', read('static', 'js', 'trainee-hours.js'))


class Who(Base):
    def test_only_a_team_lead_signed_in_by_name_with_the_role(self):
        with mock.patch.object(appmod, '_read_sections', sections()):
            for who, want in ((('Ben Cole', 'lead'), True), (('Lia Park', 'lead'), False), (('Ben Cole', 'member'), False),
                              ((None, None), False)):
                self.as_(*who)
                with appmod.app.test_request_context():
                    with self.c.session_transaction() as s:
                        sess = dict(s)
                    with mock.patch.object(appmod, 'session', sess):
                        self.assertEqual(appmod._area_lead('talent'), want, who)

    def test_a_name_spelled_the_hubs_way(self):
        with mock.patch.object(appmod, '_read_sections', sections([{'name': 'Benjamín  Cole', 'roles': ['Talent Leader']}])):
            self.assertEqual(appmod._areas_of('benjamin cole'), {'talent'})
            self.assertEqual(appmod._areas_of(''), set())


class NewHires(Base):
    def report(self):
        ref = mock.MagicMock()
        ref.get.return_value = {}
        with mock.patch.object(appmod, '_ensure_cache', return_value=True), \
             mock.patch.object(appmod, '_trainee_hours_kept', return_value={}), \
             mock.patch.object(appmod, '_trainee_plans', return_value={}), \
             mock.patch.object(appmod, '_trainee_trainers_kept', return_value={}), \
             mock.patch.object(appmod, '_profiles_all', return_value={}), \
             mock.patch.object(appmod, '_read_sections', sections()):
            return self.c.get('/api/newhires/hours')

    def test_a_talent_leader_opens_new_hires_a_team_lead_doesnt(self):
        self.as_('Lia Park', 'lead')
        self.assertEqual(self.report().status_code, 403)
        self.as_('Ben Cole', 'lead')
        self.assertEqual(self.report().status_code, 200)

    def test_a_talent_leader_changes_a_plan(self):
        body = {'name': 'Whitney Hall', 'reset': True}
        with mock.patch.object(appmod, '_read_sections', sections()), \
             mock.patch.object(appmod, '_trainee_plans', return_value={}):
            self.as_('Lia Park', 'lead')
            self.assertEqual(self.c.post('/api/newhires/plan', json=body).status_code, 403)
            self.as_('Ben Cole', 'lead')
            self.assertNotEqual(self.c.post('/api/newhires/plan', json=body).status_code, 403)


class Profiles(Base):
    def setUp(self):
        super().setUp()
        store['secure/teamPins']['k4'] = {'name': 'Cam Trainer', 'role': 'trainer'}
        store['secure/teamPins']['k5'] = {'name': 'Lia Park', 'role': 'lead'}
        appmod._auth_read()
        store['secure/teamProfiles/' + appmod._profile_key('Lia Park')] = {'name': 'Lia Park', 'hireDate': '2025-01-02', 'birthday': '2001-03-04',
                                                                          'permitExpires': '2027-01-02'}
        self.p = mock.patch.object(appmod, '_read_sections', sections())
        self.p.start()

    def tearDown(self):
        self.p.stop()
        super().tearDown()

    def test_everyone_but_directors_and_the_admin_team(self):
        self.as_('Ben Cole', 'lead')
        d = self.c.get('/api/profiles').get_json()
        self.assertEqual(d['scope'], 'talent')
        names = [p['name'] for p in d['people']]
        self.assertEqual(names, ['Ana Ruiz', 'Ben Cole', 'Cam Trainer', 'Lia Park'])
        self.assertNotIn(self.director, names)
        self.assertNotIn('Ash Admin', names)

    def test_a_team_leads_profile_growth_only(self):
        self.as_('Ben Cole', 'lead')
        r = self.c.get('/api/profiles/person?name=Lia%20Park')
        self.assertEqual(r.status_code, 200)
        d = r.get_json()
        self.assertEqual((d['scope'], d['canEdit'], d['hireDate']), ('talent', False, '2025-01-02'))
        body = r.get_data(as_text=True)
        for kept in ('2001-03-04', 'permitExpires', 'birthday', 'pto', 'credit', 'goals', 'orders'):
            self.assertNotIn(kept, body)
        self.assertEqual(self.c.get('/api/profiles/person?name=' + self.director.replace(' ', '%20')).status_code, 403)
        self.assertEqual(self.c.get('/api/profiles/person?name=Ash%20Admin').status_code, 403)

    def test_the_steps_behind_certified_pay_stay_with_directors(self):
        self.as_('Ben Cole', 'lead')
        self.assertEqual(self.c.post('/api/team/steps', json={'name': 'Ana Ruiz', 'step': 'pathway', 'done': True}).status_code, 403)

    def test_a_plain_team_lead_is_as_before(self):
        self.as_('Lia Park', 'lead')
        d = self.c.get('/api/profiles').get_json()
        self.assertEqual((d['scope'], [p['name'] for p in d['people']]), ('team', ['Ana Ruiz', 'Cam Trainer']))


class Trials(unittest.TestCase):
    as_ = test_trials.Api.as_
    send = test_trials.Api.send

    def setUp(self):
        test_trials.Api.setUp(self)
        self.p = mock.patch.object(appmod, '_read_sections', sections([{'name': 'Jordan Ellis', 'roles': ['Talent Leader']}]))
        self.p.start()

    def tearDown(self):
        self.p.stop()
        test_trials.Api.tearDown(self)

    def test_a_talent_leader_starts_one_and_changes_the_coach(self):
        self.as_('Jordan Ellis', 'lead')
        r = self.c.get('/api/trials').get_json()
        self.assertEqual((r['may']['start'], r['may']['coach'], r['may']['decide']), (True, True, False))
        r = self.send('start', {'kind': 'trainer', 'name': 'Sam Okafor', 'coach': 'Jordan Ellis', 'start': self.today.isoformat()})
        self.assertEqual(r.status_code, 200, r.get_json())
        tid = r.get_json()['id']
        self.assertEqual(self.send('coach', {'trial': tid, 'coach': 'Ana Ruiz'}).status_code, 200)
        self.assertEqual(self.send('decide', {'trial': tid, 'outcome': 'certify', 'note': ''}).status_code, 403)
        self.assertEqual(self.send('remove', {'trial': tid}).status_code, 403)

    def test_never_their_own(self):
        self.as_('Jordan Ellis', 'lead')
        self.assertEqual(self.send('start', {'kind': 'lead', 'name': 'Jordan Ellis'}).status_code, 403)

    def test_another_team_lead_still_cant(self):
        self.as_('Lia Park', 'lead')
        self.assertEqual(self.send('start', {'kind': 'trainer', 'name': 'Sam Okafor'}).status_code, 403)
        self.assertFalse(self.c.get('/api/trials').get_json()['may']['start'])


class ThePage(unittest.TestCase):
    def test_team_and_sign_in_says_what_the_focus_opens(self):
        self.assertIn('in full for them', read('static', 'js', 'team-list.js'))

    def test_a_talent_leader_gets_the_command_center(self):
        self.assertIn("function tcShown(){ return typeof hcTalentFull === 'function' && hcTalentFull(); }", read('static', 'js', 'talent-center.js'))


if __name__ == '__main__':
    unittest.main()
