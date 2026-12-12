"""Add a team member (Tim, Dec 9 2026: "Is there an easy way to add
individual team members when they're hired for easy onboarding? Or do i have
to just upload a new pin list"): one person, the day they're hired, with
their clock-in PIN, role, hire date and birthday, in one step. Directors,
the manager PIN and the Admin Team, as Set PIN is.

Run: python3 -m unittest discover tests
Firebase is a dict. Names are made up.
"""
import os
import re
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
import test_headcount as th  # noqa: E402

TEAM, store, read, appmod = th.TEAM, th.store, th.read, th.appmod


class AddTeamMember(unittest.TestCase):
    # Headcount's own setup and helpers, without running its tests again.
    setUp, upload, login, get = th.HeadcountTest.setUp, th.HeadcountTest.upload, th.HeadcountTest.login, th.HeadcountTest.get

    def add(self, c=None, **body):
        base = {'name': 'Nova Newhire', 'pin': '424242', 'role': 'member'}
        base.update(body)
        return (c or self.owner).post('/api/team/add', json=base)

    def profile(self, name):
        return store['secure/teamProfiles'].get(appmod._profile_key(name))

    def test_directors_the_manager_pin_and_the_admin_team_only(self):
        self.upload(TEAM)
        self.assertEqual(self.add(appmod.app.test_client()).status_code, 403)
        for pin in ('123456', '234567', '345678'):                                 # member, trainer, lead
            self.assertEqual(self.add(self.login(pin)).status_code, 403, pin)
        self.assertEqual(self.add(self.login('567890')).status_code, 200)           # Admin Team
        self.assertEqual(self.add(self.login('1111'), name='Mo Second', pin='525252').status_code, 200)   # manager PIN

    def test_they_sign_in_at_once_and_their_dates_are_on_their_profile(self):
        self.upload(TEAM)
        r = self.add(role='trainer', hireDate='2026-12-08', birthday='2008-04-02')
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.headers['Cache-Control'], 'no-store')
        self.assertNotIn('424242', r.get_data(as_text=True))
        self.assertNotIn('424242', repr(store))
        who = appmod.app.test_client().post('/api/manager/login', json={'pin': '424242'}).get_json()
        self.assertEqual([who['name'], who['role']], ['Nova Newhire', 'trainer'])
        p = self.profile('Nova Newhire')
        self.assertEqual([p['hireDate'], p['birthday'], p['by']], ['2026-12-08', '2008-04-02', 'Tim Owner'])
        self.assertIn('Nova Newhire', [h['name'] for h in r.get_json()['hires']])  # counted as joined

    def test_the_hire_date_starts_today_and_a_profile_saved_earlier_keeps_its_notes(self):
        self.upload(TEAM)
        self.owner.post('/api/team/profiles', json={'name': 'Nova Newhire', 'notes': 'Starts after finals'})
        self.assertEqual(self.add().status_code, 200)
        p = self.profile('Nova Newhire')
        self.assertEqual(p['hireDate'], appmod._turnover_today())
        self.assertEqual(p['notes'], 'Starts after finals')

    def test_what_is_refused(self):
        self.upload(TEAM)
        self.assertEqual(self.add(name='Nova').status_code, 400)                     # a first name alone
        self.assertEqual(self.add(pin='12345').status_code, 400)                     # not 6 digits
        self.assertEqual(self.add(role='operator').status_code, 400)                 # not a role here
        self.assertEqual(self.add(hireDate='2027-12-01').status_code, 400)           # too far ahead
        self.assertEqual(self.add(birthday='2099-01-01').status_code, 400)
        r = self.add(pin='123456')                                                   # Jordan's PIN
        self.assertEqual(r.status_code, 400)
        self.assertNotIn('Jordan', r.get_json()['error'])
        r = self.add(name='jordan  testcase', pin='616161')                          # already on the team
        self.assertEqual(r.status_code, 400)
        self.assertIn('already on the team', r.get_json()['error'])
        self.assertNotIn(appmod._profile_key('Nova Newhire'), store['secure/teamProfiles'])

    def test_the_next_pin_report_finds_them_by_their_pin(self):
        self.upload(TEAM)
        self.add(name='Nova Newhire', hireDate='2026-12-08', birthday='2008-04-02')
        # The store's report spells them its own way, with the same PIN.
        r = self.upload(TEAM + [{'name': 'Newhire, Novalee (Nova)', 'pin': '424242'}])
        pins = [v for v in store['secure/teamPins'].values() if 'Nova' in v['name']]
        self.assertEqual(len(pins), 1)
        self.assertEqual(pins[0]['role'], 'member')
        got = self.get().get_json()
        names = [d['name'] for d in got['departures'] if 'Nova' in d['name'] and d.get('status') == 'pending']
        self.assertEqual(names, [])                                                  # nobody waiting as left
        self.assertEqual(len([h for h in got['hires'] if 'Nova' in h['name']]), 1)   # joined once
        new = pins[0]['name']
        self.assertIsNone(self.profile('Nova Newhire'))                              # the profile followed them
        self.assertEqual(self.profile(new)['hireDate'], '2026-12-08')
        self.assertEqual(r.status_code, 200)

    def test_a_director_needs_no_pin_and_one_given_signs_in_as_theirs(self):
        # Tim, Dec 11 2026: "remove the add a director function, let's just
        # have add team member".
        self.upload(TEAM)
        r = self.add(name='Dana Newdirector', pin='', role='director', hireDate='2026-12-01')
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(self.profile('Dana Newdirector')['hireDate'], '2026-12-01')
        self.assertFalse(any(v['name'] == 'Dana Newdirector' for v in store['secure/teamPins'].values()))
        r = self.add(name='Lee Newdirector', pin='737373', role='director')
        self.assertEqual(r.status_code, 200, r.get_json())
        rec = [v for v in store['secure/teamPins'].values() if v['name'] == 'Lee Newdirector']
        self.assertEqual([x['role'] for x in rec], ['member'])                     # the Directors list makes it a director's
        self.assertEqual(self.add(name='Mo Member', pin='', role='member').status_code, 400)   # everyone else needs one

class TheForm(unittest.TestCase):
    def test_where_it_is(self):
        pf = read('static', 'js', 'profiles.js')
        self.assertIn('data-hc-add>Add</button>', pf)
        self.assertIn('Add a team member', pf)
        tl = read('static', 'js', 'team-list.js')
        self.assertIn('data-tl-add-member', tl)
        self.assertIn('hcAllowed()', tl[tl.index('data-tl-add-member') - 200:tl.index('data-tl-add-member')])
        self.assertNotIn('data-tl-add-director', tl)                                # one way to add someone
        js = read('static', 'js', 'headcount.js')
        self.assertIn("'admin', 'director']", js)
        self.assertIn("directors.push({name: data.added, title: 'Director'})", js)

    def test_the_role_is_buttons_never_a_drop_down(self):
        js = read('static', 'js', 'headcount.js')
        form = js[js.index('function hcAddHtml'):js.index('async function hcSaveAdd')]
        self.assertNotIn('<select', form)
        self.assertIn('data-hc-add-role', form)
        self.assertIn('/api/team/add', js)
        self.assertTrue(re.search(r"type=\"password\" id=\"hcaPin\"", form))


if __name__ == '__main__':
    unittest.main()
