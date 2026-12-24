"""Onboarding a new team member: one mark (Tim, Dec 17 2026: "address the
disunity between profiles, new hires, pin reports ... if we add a pin
report, there should be some kind of addressing of a variance of new people
on the pin list, and then some way to assign them in training"; he picked
"Build it as proposed").

Someone new on the PIN list who was never set up waits on one list; one
save puts the name the schedule has for them, their hire date and In
training on their Profiles record; New Hires, Set Ups' New tag and Home
read that one answer (Day 1 their first shift, 60 days); Done training
ends it.

Run: python3 -m unittest discover tests
Firebase is a dict. Names are made up.
"""
import os
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(__file__))
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import test_headcount as th  # noqa: E402
import onboarding  # noqa: E402
import trainee_hours  # noqa: E402

TEAM, store, read, appmod = th.TEAM, th.store, th.read, th.appmod
KEY = appmod._profile_key
ROSTERS = {'foh': {'2026-12-16': [{'name': 'Sam Ortiz', 'start': '14:00', 'end': '20:00'}],
                   '2026-12-18': [{'name': 'Sam Ortiz', 'start': '9:00', 'end': '15:00'},
                                  {'name': 'Ray Lee', 'start': '6:00', 'end': '14:00'}]},
           'boh': {'2026-12-17': [{'name': 'Marco Diaz', 'start': '10:00', 'end': '16:00'},
                                  {'name': 'Marisol Diaz', 'start': '10:00', 'end': '16:00'}]}}


class TheRules(unittest.TestCase):
    PINS = {'a': {'name': 'Samuel Ortiz', 'role': 'member'}, 'b': {'name': 'Raymond Lee', 'role': 'trainer'},
            'c': {'name': 'Mark Diaz', 'role': 'member'}, 'd': {'name': 'Avery Office', 'role': 'admin'},
            'e': {'name': 'Old Hand', 'role': 'member'}, 'f': {'name': 'Pat Dated', 'role': 'member'}}
    HIRES = {'1': {'name': 'Samuel Ortiz', 'date': '2026-12-15'}, '2': {'name': 'Raymond Lee', 'date': '2026-12-15'},
             '3': {'name': 'Mark Diaz', 'date': '2026-12-15'}, '4': {'name': 'Avery Office', 'date': '2026-12-15'},
             '5': {'name': 'Old Hand', 'date': '2026-09-01'}, '6': {'name': 'Pat Dated', 'date': '2026-12-15'},
             '7': {'name': 'Gone Now', 'date': '2026-12-15'}}

    def waiting(self, profiles=None):
        return onboarding.waiting(self.HIRES, self.PINS, profiles or {KEY('Pat Dated'): {'name': 'Pat Dated', 'hireDate': '2026-12-01'}},
                                  ROSTERS, '2026-12-17', KEY)

    def test_who_waits(self):
        got = self.waiting()
        # New on the list lately, still on it, a team role, never set up (Pat has a hire date).
        self.assertEqual([w['name'] for w in got], ['Samuel Ortiz', 'Raymond Lee', 'Mark Diaz'])
        sam, ray, mark = got
        self.assertEqual(sam['match'], 'Sam Ortiz')                       # one loose match: picked
        self.assertEqual(sam['firstShift'], {'date': '2026-12-16', 'side': 'foh', 'start': '14:00'})
        self.assertEqual(ray['match'], 'Ray Lee')
        self.assertEqual([m['name'] for m in mark['matches']], ['Marco Diaz', 'Marisol Diaz'])
        self.assertEqual(mark['match'], '')                               # two fit: the leader picks
        self.assertIsNone(mark['firstShift'])
        self.assertEqual([sam['training'], ray['training']], [True, False])   # on by default for Team Members
        self.assertEqual(sam['hireDate'], '2026-12-15')                   # offered: the day the report had them

    def test_set_up_once(self):
        profiles = {KEY('Samuel Ortiz'): onboarding.apply({}, 'Samuel Ortiz', {'scheduleName': 'Sam Ortiz', 'hireDate': '2026-12-15', 'training': True},
                                                          '2026-12-17', 'Tim', 1)}
        self.assertNotIn('Samuel Ortiz', [w['name'] for w in self.waiting(profiles)])
        # Another's schedule name isn't offered to the next person.
        self.assertEqual(onboarding.matches('Sammy Ortiz', onboarding.schedule_people(ROSTERS, '2026-12-17'), {'sam ortiz'}), [])

    def test_apply_keeps_the_rest(self):
        had = {'name': 'Samuel Ortiz', 'notes': 'Starts after finals', 'birthday': '2008-01-01', 'trainingDone': '2026-12-01'}
        rec = onboarding.apply(had, 'Samuel Ortiz', {'scheduleName': 'Sam Ortiz', 'hireDate': '2026-12-15', 'training': True}, '2026-12-17', 'Tim', 5)
        self.assertEqual([rec['notes'], rec['birthday'], rec['scheduleName'], rec['training']], ['Starts after finals', '2008-01-01', 'Sam Ortiz', True])
        self.assertNotIn('trainingDone', rec)
        self.assertEqual(rec['onboarded'], {'by': 'Tim', 'at': 5})
        same = onboarding.apply(rec, 'Samuel Ortiz', {'scheduleName': 'samuel ortiz', 'hireDate': '2026-12-15', 'training': False}, '2026-12-17', 'Tim', 6)
        self.assertNotIn('scheduleName', same)                             # their own name: nothing to keep
        for bad in ({'hireDate': ''}, {'hireDate': '2027-03-01'}):
            with self.assertRaises(ValueError):
                onboarding.apply({}, 'X Y', bad, '2026-12-17', 'Tim', 1)

    def test_find_by_either_name(self):
        profiles = {'k': {'name': 'Samuel Ortiz', 'scheduleName': 'Sam Ortiz'}, 'j': {'name': 'Jo Ann'}}
        self.assertEqual(onboarding.find(profiles, 'Sam Ortiz')[0], 'k')
        self.assertEqual(onboarding.find(profiles, 'samuel ortiz')[0], 'k')
        self.assertEqual(onboarding.find(profiles, 'Nobody Here'), (None, None))


class NewHiresReadTheMark(unittest.TestCase):
    def report(self, profiles):
        return trainee_hours.report(profiles, {}, ROSTERS, {}, {}, '2026-12-18')

    def test_schedule_name_off_and_done(self):
        profiles = {'a': {'name': 'Samuel Ortiz', 'scheduleName': 'Sam Ortiz', 'hireDate': '2026-12-15', 'training': True},
                    'b': {'name': 'Raymond Lee', 'scheduleName': 'Ray Lee', 'hireDate': '2026-12-15', 'training': False},
                    'c': {'name': 'Marco Diaz', 'hireDate': '2026-12-15', 'trainingDone': '2026-12-18'}}
        got = self.report(profiles)
        self.assertEqual([(p['name'], p['day']) for p in got['people']], [('Sam Ortiz', 3)])   # Day 1 their first shift, Dec 16
        self.assertEqual(sorted(trainee_hours.training_off(profiles)), ['Marco Diaz', 'Ray Lee', 'Raymond Lee'])

    def test_off_beats_the_roster_tag(self):
        tagged = {'foh': {'2026-12-16': [{'name': 'Ray Lee', 'start': '6:00', 'end': '14:00', 'training': True}]}, 'boh': {}}
        on = trainee_hours.report({}, {}, tagged, {}, {}, '2026-12-18')
        self.assertEqual([p['name'] for p in on['people']], ['Ray Lee'])
        off = trainee_hours.report({'b': {'name': 'Raymond Lee', 'scheduleName': 'Ray Lee', 'hireDate': '2026-12-15', 'training': False}},
                                   {}, tagged, {}, {}, '2026-12-18')
        self.assertEqual(off['people'], [])


class TheEndpoint(unittest.TestCase):
    setUp, upload, login = th.HeadcountTest.setUp, th.HeadcountTest.upload, th.HeadcountTest.login

    def go(self, c=None, **body):
        c = c or self.owner
        with mock.patch.object(appmod, '_ensure_cache', return_value=True), \
             mock.patch.object(appmod, '_trainee_hours_live', return_value=({}, ROSTERS, {})), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-17'):
            return c.post('/api/team/onboarding', json=body) if body else c.get('/api/team/onboarding')

    def team(self):
        self.upload(TEAM)                       # the first report is the baseline: nobody "joined"
        self.upload(TEAM + [{'name': 'Samuel Ortiz', 'pin': '676767', 'role': 'Team Member'}])
        hires = store.get('secure/teamTurnover', {}).get('hires') or {}
        for h in hires.values():
            h['date'] = '2026-12-15'

    def test_who_may(self):
        self.team()
        self.assertEqual(self.go(appmod.app.test_client()).status_code, 403)
        for pin in ('123456', '234567', '345678'):                     # member, trainer, lead
            self.assertEqual(self.go(self.login(pin)).status_code, 403, pin)
        self.assertEqual(self.go(self.login('567890')).status_code, 200)   # Admin Team

    def test_set_up_and_done(self):
        self.team()
        got = self.go().get_json()
        names = [w['name'] for w in got['waiting']]
        self.assertIn('Samuel Ortiz', names)
        self.assertNotIn('Avery Office', names)                          # the Admin Team doesn't train on the floor
        r = self.go(people=[{'name': 'samuel ortiz', 'scheduleName': 'Sam Ortiz', 'hireDate': '2026-12-15', 'training': True}])
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertNotIn('Samuel Ortiz', [w['name'] for w in r.get_json()['waiting']])
        p = store['secure/teamProfiles'][KEY('Samuel Ortiz')]
        self.assertEqual([p['name'], p['scheduleName'], p['hireDate'], p['training'], p['onboarded']['by']],
                         ['Samuel Ortiz', 'Sam Ortiz', '2026-12-15', True, 'Tim Owner'])
        # Profiles' own form keeps the answers it doesn't show.
        self.owner.post('/api/team/profiles', json={'name': 'Samuel Ortiz', 'hireDate': '2026-12-15', 'notes': 'Hi'})
        p = store['secure/teamProfiles'][KEY('Samuel Ortiz')]
        self.assertEqual([p['scheduleName'], p['training'], p['notes']], ['Sam Ortiz', True, 'Hi'])
        self.assertEqual(self.go(name='Sam Ortiz', done=True).status_code, 200)
        self.assertEqual(store['secure/teamProfiles'][KEY('Samuel Ortiz')]['trainingDone'], '2026-12-17')
        self.assertEqual(self.go(name='Nobody Here', done=True).status_code, 404)

    def test_not_a_new_hire(self):
        self.team()
        r = self.go(name='samuel ortiz', notNew=True)
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertNotIn('Samuel Ortiz', [w['name'] for w in r.get_json()['waiting']])
        p = store['secure/teamProfiles'][KEY('Samuel Ortiz')]
        self.assertEqual([p['training'], p.get('hireDate'), p['onboarded']['notNew']], [False, None, True])
        self.assertEqual(self.go(name='Not Listed', notNew=True).status_code, 400)

    def test_refused(self):
        self.team()
        self.assertEqual(self.go(people=[{'name': 'Not Listed', 'hireDate': '2026-12-15'}]).status_code, 400)
        self.assertEqual(self.go(people=[{'name': 'Samuel Ortiz', 'hireDate': ''}]).status_code, 400)
        self.assertNotIn(KEY('Samuel Ortiz'), store['secure/teamProfiles'])

    def test_add_a_team_member_sets_them_up(self):
        self.upload(TEAM)
        self.owner.post('/api/team/add', json={'name': 'Nova Newhire', 'pin': '424242', 'role': 'member'})
        self.owner.post('/api/team/add', json={'name': 'Tara Trainer', 'pin': '434343', 'role': 'trainer'})
        self.owner.post('/api/team/add', json={'name': 'Rhea Hire', 'pin': '444444', 'role': 'member', 'training': False})
        got = [store['secure/teamProfiles'][KEY(n)] for n in ('Nova Newhire', 'Tara Trainer', 'Rhea Hire')]
        self.assertEqual([p['training'] for p in got], [True, False, False])
        self.assertTrue(all(p.get('onboarded') for p in got))


class LeftTheTeam(unittest.TestCase):
    """Tim, Dec 22 2026: "if we offboard somebody, its not removing them from
    the new hires list"."""
    setUp, upload, login = th.HeadcountTest.setUp, th.HeadcountTest.upload, th.HeadcountTest.login
    TAGGED = {'foh': {'2026-12-16': [{'name': 'Sam Ortiz', 'start': '14:00', 'end': '20:00', 'training': True},
                                     {'name': 'Jordan Testcase', 'start': '9:00', 'end': '15:00', 'training': True}]}, 'boh': {}}
    NEW = [{'name': 'Samuel Ortiz', 'pin': '676767', 'role': 'Team Member'}]

    def setup_team(self, hired=True):
        self.upload(TEAM)
        self.upload(TEAM + self.NEW)
        if hired:
            store['secure/teamProfiles'] = {KEY('Samuel Ortiz'): {'name': 'Samuel Ortiz', 'scheduleName': 'Sam Ortiz', 'hireDate': '2026-12-15', 'training': True}}
            appmod._profiles_changed()

    def day(self, today):
        return [mock.patch.object(appmod, '_ensure_cache', return_value=True),
                mock.patch.object(appmod, '_trainee_hours_live', return_value=({}, self.TAGGED, {})),
                mock.patch.object(appmod, '_turnover_today', return_value=today)]

    def on(self, today='2026-12-18'):
        """(the New Hires page's names, Set Ups' names, Set Ups' off)."""
        a, b, c = self.day(today)
        with a, b, c:
            page = self.owner.get('/api/newhires/hours').get_json()
            tag = self.owner.get('/api/setups/newhires').get_json()
        return [p['name'] for p in page['people'] + page['starting']] + page['untracked'], [p['name'] for p in tag['people']], tag['off']

    def leave(self, last, today='2026-12-18'):
        self.skew += 5
        a, b, c = self.day(today)
        with a, b, c:
            r = self.owner.post('/api/team/departures', json={'name': 'Samuel Ortiz', 'lastDay': last, 'type': 'quit'})
        self.assertEqual(r.status_code, 200, r.get_json())

    def test_a_logged_departure_takes_them_off(self):
        for hired in (True, False):                                 # by their hire date, and by the roster's tag alone
            with self.subTest(hired=hired):
                th.HeadcountTest.setUp(self)
                self.setup_team(hired)
                self.assertIn('Sam Ortiz', self.on()[0])
                self.assertIn('Sam Ortiz', self.on()[1])
                self.leave('2026-12-17')
                page, tag, off = self.on()                          # at once, though both were just read
                self.assertEqual((page, tag), (['Jordan Testcase'],) * 2)
                self.assertIn('Sam Ortiz', off)                     # the roster's tag doesn't bring them back

    def test_notice_keeps_them_through_their_last_day(self):
        self.setup_team()
        self.leave('2026-12-19')
        self.assertIn('Sam Ortiz', self.on('2026-12-19')[0])
        self.assertNotIn('Sam Ortiz', self.on('2026-12-20')[0])

    def test_logged_by_mistake_or_hired_again_brings_them_back(self):
        self.setup_team()
        self.leave('2026-12-17')
        self.assertNotIn('Sam Ortiz', self.on()[0])
        did = next(iter(store['secure/teamTurnover']['departures']))
        self.owner.delete('/api/team/departures', json={'id': did})
        self.assertIn('Sam Ortiz', self.on()[0])
        self.leave('2026-12-17')
        self.skew += 5
        a, b, c = self.day('2026-12-18')
        with a, b, c:                                               # hired again: Add a team member
            r = self.owner.post('/api/team/add', json={'name': 'Samuel Ortiz', 'pin': '676767', 'role': 'member', 'hireDate': '2026-12-18'})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertTrue([n for n in self.on()[0] if 'Ortiz' in n])

    def test_off_the_pin_list_before_anyone_says_why(self):
        self.setup_team()
        self.upload(TEAM)
        self.assertNotIn('Sam Ortiz', self.on()[0])

    def test_someone_on_the_list_with_a_close_name_stays(self):
        profiles = {'a': {'name': 'Samuel Ortiz'}, 'b': {'name': 'Sam Ortiz'}}
        self.assertEqual(trainee_hours.left_names(['Sam Ortiz'], profiles, {}, ['Samuel Ortiz']), ['Sam Ortiz'])
        self.assertEqual(trainee_hours.left_names(['Sam Ortiz'], profiles, {}, []), ['Sam Ortiz', 'Samuel Ortiz'])

    def test_a_log_that_cannot_be_read_hides_nobody(self):
        self.setup_team()
        with mock.patch.object(appmod, '_turnover_all', side_effect=RuntimeError):
            self.assertIn('Sam Ortiz', self.on()[0])


class ThePage(unittest.TestCase):
    def test_wired_in(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertLess(page.index('/static/js/onboarding.js'), page.index('/static/js/needs-you.js'))
        self.assertIn('/static/css/onboarding.css', page)
        self.assertIn("obNeedsYou().forEach(add)", read('static', 'js', 'needs-you.js'))
        self.assertIn("obAfterPins()", read('static', 'js', 'accounts.js'))
        self.assertIn('data-th-done=', read('static', 'js', 'trainee-hours.js'))
        self.assertIn('data-hc-add-train', read('static', 'js', 'headcount.js'))
        # Its own page under Admin (Tim, Dec 17 2026: "it'd be nice if
        # Onboarding was a standalone tab filed under admin").
        self.assertIn('id="onboardingView"', page)
        self.assertIn("onboarding: '/admin/onboarding'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/admin/onboarding'", read('app.py'))
        nav = read('static', 'js', 'bottom-nav.js')
        self.assertIn("views: ['admin', 'points', 'onboarding', 'changefund', 'payscale']", nav)
        self.assertIn("{key: 'onboarding', group: 'People records'", nav)
        js = read('static', 'js', 'onboarding.js')
        self.assertIn("launchShowTab('onboarding')", js)
        self.assertNotIn('confirm(', js.replace('hubConfirm(', ''))
        self.assertIn("vaActive()", js)                                  # never under View as


class AnotherDaysHuddle(unittest.TestCase):
    """A huddle for another day hears who is new by the same one answer as
    today's (first shift, the Profiles mark), moved to that day the way Set
    Ups moves its New tag; never the hire date (batch review, Dec 17 2026)."""

    def test_moved_to_that_day(self):
        people = [{'name': 'Sam Ortiz', 'day': 2}, {'name': 'Ray Lee', 'day': 60}]
        with mock.patch.object(appmod, '_training_people', return_value=people), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-17'):
            self.assertEqual(appmod._training_on('2026-12-17'), people)
            self.assertEqual(appmod._training_on('2026-12-18'), [{'name': 'Sam Ortiz', 'day': 3}])
            self.assertEqual(appmod._training_on('2026-12-15'), [{'name': 'Ray Lee', 'day': 58}])


if __name__ == '__main__':
    unittest.main()


class NotANewHire(unittest.TestCase):
    """Tim, Dec 18 2026: Katherine Gomez (not positional, long on the team)
    waited to be set up the day a PIN was set for her."""

    def test_not_new_sets_up_without_training_or_hire_date(self):
        import onboarding
        rec = onboarding.not_new({'name': 'Katherine Gomez', 'birthday': '05-04', 'training': True, 'trainingDone': '2026-12-01'},
                                 'Katherine Gomez', 'Tim', 1)
        self.assertTrue(onboarding.set_up(rec))
        self.assertFalse(rec['training'])
        self.assertNotIn('hireDate', rec)
        self.assertNotIn('trainingDone', rec)
        self.assertEqual(rec['birthday'], '05-04')
        self.assertTrue(rec['onboarded']['notNew'])

    def test_page_has_the_button_and_server_takes_it(self):
        import os
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        js = open(os.path.join(root, 'static/js/onboarding.js')).read()
        app = open(os.path.join(root, 'app.py')).read()
        self.assertIn('data-ob-notnew', js)
        self.assertIn('Not a new hire', js)
        self.assertIn("body.get('notNew')", app)
        self.assertIn('onboarding.not_new(', app)


class Checklist(unittest.TestCase):
    """Tim, Dec 21 2026: availability, uniform sizes, uniform given, the four
    apps, the first week on the schedule, the paperwork (I-9, photo ID front
    and back, the Social Security number "that will not be stored on the
    website", food handler's license). Ticks only."""

    def test_the_steps_are_tims(self):
        self.assertEqual([i['label'] for i in onboarding.CHECKLIST],
                         ['Availability confirmed', 'Uniform sizes', 'Uniform given', 'Apps downloaded',
                          'First week on the schedule', 'Paperwork in', 'Career goals asked'])
        apps = next(i for i in onboarding.CHECKLIST if i['id'] == 'apps')
        self.assertEqual([p['label'] for p in apps['parts']], ['HotSchedules', 'Pathway', 'Ops Hub', 'Connecteam'])
        paper = next(i for i in onboarding.CHECKLIST if i['id'] == 'paperwork')
        self.assertEqual([p['id'] for p in paper['parts']], ['i9', 'photoid', 'ssn', 'foodhandler'])

    def test_ticks_and_done(self):
        rec = {}
        for t in onboarding.TICKS:
            self.assertFalse(onboarding.check_state(rec)['complete'])
            rec = onboarding.tick(rec, t, True, 'Tim', 100)
        self.assertFalse(onboarding.check_state(rec)['complete'])          # sizes still to come
        self.assertNotIn('completeAt', rec)
        rec = onboarding.set_sizes(rec, 'Shirt M, pants 32x30', 'Tim', 200)
        st = onboarding.check_state(rec)
        self.assertEqual((st['done'], st['of'], st['complete']), (7, 7, True))
        self.assertEqual(rec['completeAt'], 200)
        rec = onboarding.tick(rec, 'apps_pathway', False, 'Tim', 300)
        apps = next(i for i in onboarding.check_state(rec)['items'] if i['id'] == 'apps')
        self.assertFalse(apps['done'])
        self.assertNotIn('completeAt', rec)
        self.assertEqual(rec['ticks']['availability'], {'by': 'Tim', 'at': 100})
        with self.assertRaises(ValueError):
            onboarding.tick(rec, 'ssn_number', True, 'Tim', 1)

    def test_career_goals(self):
        # Tim, Dec 23 2026: done once they wrote them on their profile, or
        # ticked by the leader who asked them.
        item = lambda st: next(i for i in st['items'] if i['id'] == 'goals')
        self.assertFalse(item(onboarding.check_state({}))['done'])
        st = item(onboarding.check_state({}, goals=True))
        self.assertEqual((st['done'], st['written']), (True, True))
        rec = onboarding.tick({}, 'goals', True, 'Tim', 1)
        self.assertEqual(item(onboarding.check_state(rec))['done'], True)
        # Everything ticked but goals: complete only once their words are in.
        rec = onboarding.set_sizes({}, 'M', 'Tim', 1)
        for t in onboarding.TICKS:
            if t != 'goals':
                rec = onboarding.tick(rec, t, True, 'Tim', 2)
        self.assertNotIn('completeAt', rec)
        rec = onboarding.tick(rec, 'uniform', True, 'Tim', 3, goals=True)
        self.assertEqual(rec['completeAt'], 3)

    def test_no_numbers_kept(self):
        for bad in ('123-45-6789', 'M 123456789', '123 45 6789'):
            with self.assertRaises(ValueError, msg=bad):
                onboarding.set_sizes({}, bad, 'Tim', 1)
        self.assertEqual(onboarding.set_sizes({}, "Women's 10-12, hat S/M", 'Tim', 1)['sizes'], "Women's 10-12, hat S/M")
        self.assertNotIn('sizes', onboarding.set_sizes({'sizes': 'M'}, '  ', 'Tim', 1))
        # Nothing but ticks and sizes: no field for a document or a number.
        self.assertFalse(any('upload' in str(i).lower() or 'file' in str(i).lower() for i in onboarding.CHECKLIST))

    def test_who_is_on_it(self):
        pins = {'a': {'name': 'New One', 'role': 'member'}, 'b': {'name': 'Old Hand', 'role': 'member'},
                'c': {'name': 'Office Person', 'role': 'admin'}, 'd': {'name': 'Kate Away', 'role': 'member'},
                'e': {'name': 'Rehire Ray', 'role': 'trainer'}, 'f': {'name': 'Done Dana', 'role': 'lead'},
                'g': {'name': 'No Profile', 'role': 'member'}}
        key = lambda n: n.lower().replace(' ', '_')
        profiles = {key('New One'): {'name': 'New One', 'hireDate': '2026-12-15'},
                    key('Old Hand'): {'name': 'Old Hand', 'hireDate': '2025-03-01'},
                    key('Office Person'): {'name': 'Office Person', 'hireDate': '2026-12-15'},
                    key('Kate Away'): {'name': 'Kate Away', 'hireDate': '2026-12-15'},
                    key('Rehire Ray'): {'name': 'Rehire Ray', 'onboarded': {'notNew': True, 'at': 1}},
                    key('Done Dana'): {'name': 'Done Dana', 'hireDate': '2026-12-01'}}
        full = {'sizes': 'M', 'ticks': {t: {'by': 'x', 'at': 1} for t in onboarding.TICKS}, 'completeAt': 0}
        now = 1766300000   # Dec 21 2026
        got = onboarding.checklist_people(pins, profiles, {key('Done Dana'): dict(full, completeAt=now - 86400)},
                                          '2026-12-21', key, outside=['Kate Away'], now=now)
        self.assertEqual([p['name'] for p in got], ['New One', 'Done Dana'])   # still going first
        self.assertTrue(got[1]['state']['complete'])
        got = onboarding.checklist_people(pins, profiles, {key('Done Dana'): dict(full, completeAt=now - 20 * 86400)},
                                          '2026-12-21', key, outside=['Kate Away'], now=now)
        self.assertEqual([p['name'] for p in got], ['New One'])               # done long ago: off


class ChecklistEndpoint(unittest.TestCase):
    setUp0, upload, login = th.HeadcountTest.setUp, th.HeadcountTest.upload, th.HeadcountTest.login
    go, team = TheEndpoint.go, TheEndpoint.team

    def setUp(self):
        self.setUp0()
        store['secure/onboardingChecklist'] = {}

    def set_up_samuel(self):
        self.team()
        r = self.go(people=[{'name': 'Samuel Ortiz', 'hireDate': '2026-12-15', 'training': True}])
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def test_listed_and_ticked(self):
        got = self.set_up_samuel()
        self.assertEqual([p['name'] for p in got['checklist']], ['Samuel Ortiz'])
        self.assertEqual(got['checkItems'], onboarding.CHECKLIST)
        r = self.go(name='Samuel Ortiz', tick='paperwork_i9', on=True)
        self.assertEqual(r.status_code, 200, r.get_json())
        rec = store['secure/onboardingChecklist'][KEY('Samuel Ortiz')]
        self.assertEqual(rec['ticks']['paperwork_i9']['by'], 'Tim Owner')
        paper = next(i for i in r.get_json()['checklist'][0]['state']['items'] if i['id'] == 'paperwork')
        self.assertEqual([p['done'] for p in paper['parts']], [True, False, False, False])
        self.assertEqual(self.go(name='Samuel Ortiz', tick='paperwork_i9', on=False).status_code, 200)
        self.assertNotIn('paperwork_i9', store['secure/onboardingChecklist'][KEY('Samuel Ortiz')]['ticks'])
        self.assertEqual(self.go(name='Samuel Ortiz', sizes='Shirt L').status_code, 200)
        self.assertEqual(store['secure/onboardingChecklist'][KEY('Samuel Ortiz')]['sizes'], 'Shirt L')
        # Their career goals on their profile tick the step by themselves.
        store['secure/teamGoals'] = {KEY('Samuel Ortiz'): {'name': 'Samuel Ortiz', 'text': 'Team Lead by summer', 'at': 1}}
        goals = next(i for i in self.go().get_json()['checklist'][0]['state']['items'] if i['id'] == 'goals')
        self.assertEqual((goals['done'], goals['written']), (True, True))
        self.assertNotIn('Team Lead by summer', str(self.go().get_json()))      # only that, never the words

    def test_refused(self):
        self.set_up_samuel()
        self.assertEqual(self.go(name='Samuel Ortiz', sizes='SSN 123456789').status_code, 400)
        self.assertEqual(self.go(name='Samuel Ortiz', tick='nope', on=True).status_code, 400)
        self.assertEqual(self.go(name='Nobody Here', tick='uniform', on=True).status_code, 400)
        self.assertEqual(self.go(self.login('345678'), name='Samuel Ortiz', tick='uniform', on=True).status_code, 403)

    def test_talent_leader_sees_no_checklist(self):
        self.set_up_samuel()
        with mock.patch.object(appmod, '_talent_access', return_value=True), \
             mock.patch.object(appmod, '_turnover_access', return_value=False):
            got = self.go().get_json()
            self.assertNotIn('checklist', got)
            self.assertEqual(self.go(name='Samuel Ortiz', tick='uniform', on=True).status_code, 403)

    def test_the_page(self):
        js = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'static', 'js', 'onboarding.js')).read()
        for bit in ('obChecklistHtml', 'data-ob-tick', 'data-ob-sizes', 'Ticks only', 'hub-ring'):
            self.assertIn(bit, js)
        self.assertNotIn('type="file"', js)
