"""Celebrate (Tim, Dec 3-4 2026): celebrate_api.py and celebrate.js.
Birthdays and work anniversaries from Profiles; the team sees the name and
day only, the planners see ages and mark how each was celebrated; Team Leads
and up give shout-outs.

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef). Every name here is made up.
"""
import os
import re
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import celebrate_api as C  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        if self.path in store:
            return store[self.path]
        out = {}
        for p, v in store.items():
            if p.startswith(self.path + '/'):
                out[p[len(self.path) + 1:]] = v
        return out or None

    def set(self, value):
        store[self.path] = value


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


TEAM = [{'name': 'Ava Brooks', 'role': 'member'}, {'name': 'Diego Flores', 'role': 'member'},
        {'name': 'Maya Chen', 'role': 'trainer'}, {'name': 'Luis Ortega', 'role': 'lead'},
        {'name': 'Grace Kim', 'role': 'member'}, {'name': 'Sam Rivera', 'role': 'director'}]
PROFILES = {
    'a': {'name': 'Brooks, Ava', 'birthday': '2009-12-01', 'hireDate': '2025-06-01'},
    'd': {'name': 'Diego Flores', 'hireDate': '2025-12-02'},
    'm': {'name': 'Maya Chen', 'birthday': '2005-12-04', 'hireDate': '2026-01-10'},
    'l': {'name': 'Luis Ortega', 'birthday': '1999-03-01', 'hireDate': '2023-12-06'},
    'g': {'name': 'Grace Kim', 'birthday': '2010-12-09'},
    'x': {'name': 'Pat Gone', 'birthday': '2000-12-05', 'hireDate': '2020-12-05'},   # left: not on the team
}
TODAY = '2026-12-04'


class Rules(unittest.TestCase):
    def test_this_months_birthdays_and_anniversaries_come_from_profiles(self):
        recs = C.occurrences(TEAM, list(PROFILES.values()), date(2026, 12, 1), date(2026, 12, 31))
        got = [(r['name'], r['kind'], r['date']) for r in recs]
        self.assertEqual(got, [
            ('Ava Brooks', 'birthday', '2026-12-01'),       # "Brooks, Ava" in Profiles is Ava Brooks
            ('Diego Flores', 'anniversary', '2026-12-02'),
            ('Maya Chen', 'birthday', '2026-12-04'),
            ('Luis Ortega', 'anniversary', '2026-12-06'),
            ('Grace Kim', 'birthday', '2026-12-09'),
        ])
        self.assertEqual(recs[1]['years'], 1)
        self.assertEqual(recs[3]['years'], 3)
        self.assertEqual(recs[0]['age'], 17)

    def test_someone_who_left_is_never_listed(self):
        recs = C.occurrences(TEAM, list(PROFILES.values()), date(2026, 12, 1), date(2026, 12, 31))
        self.assertNotIn('Pat Gone', [r['name'] for r in recs])

    def test_no_anniversary_before_a_whole_year(self):
        recs = C.occurrences(TEAM, list(PROFILES.values()), date(2026, 1, 1), date(2026, 1, 31))
        self.assertEqual([r for r in recs if r['name'] == 'Maya Chen'], [])

    def test_feb_29_is_feb_28_in_a_year_without_one(self):
        recs = C.occurrences([{'name': 'Leap Day'}], [{'name': 'Leap Day', 'birthday': '2008-02-29'}], date(2027, 2, 1), date(2027, 2, 28))
        self.assertEqual(recs[0]['date'], '2027-02-28')

    def test_a_window_across_the_new_year(self):
        recs = C.occurrences([{'name': 'New Year'}], [{'name': 'New Year', 'birthday': '2000-01-02'}], date(2026, 12, 28), date(2027, 1, 5))
        self.assertEqual([r['date'] for r in recs], ['2027-01-02'])

    def test_a_profile_counts_for_one_person_only(self):
        team = [{'name': 'Ana Diaz'}, {'name': 'Ana Maria Diaz'}]
        got = C.match_profiles(team, [{'name': 'Ana Maria Diaz', 'birthday': '2000-12-04'}])
        self.assertIsNotNone(got['ana maria diaz'][1])
        self.assertIsNone(got['ana diaz'][1])

    def test_missing_lists_who_has_no_birthday_or_hire_date(self):
        no_bday, no_hire = C.missing(TEAM, list(PROFILES.values()))
        self.assertEqual(no_bday, ['Diego Flores', 'Sam Rivera'])
        self.assertEqual(no_hire, ['Grace Kim', 'Sam Rivera'])

    def test_the_team_copy_has_no_age(self):
        recs = C.occurrences(TEAM, list(PROFILES.values()), date(2026, 12, 1), date(2026, 12, 31))
        for r in recs:
            self.assertEqual(set(C.public(r)) - {'name', 'kind', 'date', 'years'}, set())


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.saved = {k: getattr(appmod, k) for k in ('_pass_people', '_profiles_all', '_badges_today')}
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._pass_people = lambda: TEAM
        appmod._profiles_all = lambda: PROFILES
        appmod._badges_today = lambda: TODAY
        appmod.app.extensions['celebrate_store'].reset()
        self.c = appmod.app.test_client()

    def tearDown(self):
        appmod.db.reference = self.was
        for k, v in self.saved.items():
            setattr(appmod, k, v)
        appmod.app.extensions['celebrate_store'].reset()

    def as_(self, name=None, role=None, manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def send(self, typ, data, cid=''):
        return self.c.post('/api/celebrate/events', json={'type': typ, 'cid': cid, 'data': data})

    def test_a_signed_out_device_sees_nothing(self):
        self.as_()
        self.assertEqual(self.c.get('/api/celebrate').status_code, 401)

    def test_a_team_member_sees_the_month_by_name_and_day_only(self):
        self.as_('Grace Kim', 'member')
        d = self.c.get('/api/celebrate').get_json()
        self.assertFalse(d['planner'])
        self.assertNotIn('coming', d)
        self.assertNotIn('missing', d)
        self.assertEqual([m['name'] for m in d['month']], ['Ava Brooks', 'Diego Flores', 'Maya Chen', 'Luis Ortega', 'Grace Kim'])
        body = self.c.get('/api/celebrate').get_data(as_text=True)
        self.assertNotIn('age', body)
        self.assertNotIn('2009', body)                   # never a birth year
        self.assertEqual(d['team'], [])                  # the team list is for those who give shout-outs
        self.assertFalse(d['mayShout'])

    def test_the_planner_sees_ages_the_window_and_who_is_missing(self):
        self.as_('Sam Rivera', 'director', manager=True)
        d = self.c.get('/api/celebrate').get_json()
        self.assertTrue(d['planner'])
        ava = next(r for r in d['coming'] if r['name'] == 'Ava Brooks')
        self.assertEqual(ava['age'], 17)
        self.assertIn('Diego Flores', d['missing']['birthday'])
        self.assertIn('card', d['how'])

    def test_the_admin_team_plans_too_but_a_team_lead_does_not(self):
        self.as_('Luis Ortega', 'admin')
        self.assertTrue(self.c.get('/api/celebrate').get_json()['planner'])
        self.as_('Luis Ortega', 'lead')
        d = self.c.get('/api/celebrate').get_json()
        self.assertFalse(d['planner'])
        self.assertTrue(d['mayShout'])

    def test_marking_a_celebration_and_taking_it_back(self):
        self.as_('Sam Rivera', 'director', manager=True)
        r = self.send('mark', {'kind': 'birthday', 'name': 'Ava Brooks', 'date': '2026-12-01', 'how': 'treat', 'note': 'Cookie cake'}, 'c1')
        self.assertEqual(r.status_code, 200, r.get_json())
        ava = next(x for x in self.c.get('/api/celebrate').get_json()['coming'] if x['name'] == 'Ava Brooks')
        self.assertEqual(ava['marked']['how'], 'treat')
        self.assertEqual(ava['marked']['note'], 'Cookie cake')
        # sent again after losing signal: kept once
        self.assertTrue(self.send('mark', {'kind': 'birthday', 'name': 'Ava Brooks', 'date': '2026-12-01', 'how': 'treat'}, 'c1').get_json()['again'])
        self.assertEqual(self.send('unmark', {'of': ava['marked']['id']}).status_code, 200)
        ava = next(x for x in self.c.get('/api/celebrate').get_json()['coming'] if x['name'] == 'Ava Brooks')
        self.assertNotIn('marked', ava)

    def test_something_else_needs_a_note(self):
        self.as_('Sam Rivera', 'director', manager=True)
        r = self.send('mark', {'kind': 'birthday', 'name': 'Ava Brooks', 'date': '2026-12-01', 'how': 'other'})
        self.assertEqual(r.status_code, 400)

    def test_only_planners_mark(self):
        self.as_('Luis Ortega', 'lead')
        r = self.send('mark', {'kind': 'birthday', 'name': 'Ava Brooks', 'date': '2026-12-01', 'how': 'card'})
        self.assertEqual(r.status_code, 403)

    def test_a_lead_gives_a_shout_out_and_everyone_signed_in_reads_it(self):
        self.as_('Luis Ortega', 'lead')
        r = self.send('shout', {'to': 'grace kim', 'value': 'Hustle', 'text': 'Ran Drinks alone through lunch.'})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.as_('Ava Brooks', 'member')
        s = self.c.get('/api/celebrate').get_json()['shouts']
        self.assertEqual(len(s), 1)
        self.assertEqual((s[0]['to'], s[0]['value'], s[0]['by']), ('Grace Kim', 'Hustle', 'Luis Ortega'))
        self.assertFalse(s[0]['canRemove'])

    def test_a_team_member_cannot_give_one_or_take_one_down(self):
        self.as_('Luis Ortega', 'lead')
        sid = self.send('shout', {'to': 'Grace Kim', 'value': 'Hustle', 'text': 'Great close.'}).get_json()['id']
        self.as_('Ava Brooks', 'member')
        self.assertEqual(self.send('shout', {'to': 'Grace Kim', 'value': 'Hustle', 'text': 'Nice'}).status_code, 403)
        self.assertEqual(self.send('unshout', {'of': sid}).status_code, 403)
        self.as_('Sam Rivera', 'director', manager=True)        # a planner takes one down
        self.assertEqual(self.send('unshout', {'of': sid}).status_code, 200)
        self.assertEqual(self.c.get('/api/celebrate').get_json()['shouts'], [])

    def test_a_shout_out_is_for_someone_on_the_team_with_a_value(self):
        self.as_('Luis Ortega', 'lead')
        self.assertEqual(self.send('shout', {'to': 'Nobody Here', 'value': 'Hustle', 'text': 'Great'}).status_code, 400)
        self.assertEqual(self.send('shout', {'to': 'Grace Kim', 'value': 'Speed', 'text': 'Great'}).status_code, 400)

    def test_events_are_kept_one_record_each_never_in_saved_state(self):
        self.as_('Sam Rivera', 'director', manager=True)
        self.send('mark', {'kind': 'birthday', 'name': 'Ava Brooks', 'date': '2026-12-01', 'how': 'card'})
        keys = [k for k in store if k.startswith('celebrate/events/')]
        self.assertEqual(len(keys), 1)
        self.assertFalse(any(k.startswith('state') for k in store))


class Page(unittest.TestCase):
    def test_the_page_is_wired_like_every_other(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="celebrateView"', html)
        self.assertIn('/static/js/celebrate.js', html)
        self.assertIn('/static/css/celebrate.css', html)
        self.assertIn("celebrate: '/celebrate'", read('static', 'js', 'page-links.js'))
        self.assertIn("'/celebrate'", read('app.py'))
        self.assertIn("celebrate: {label: 'Celebrate'", read('static', 'js', 'bottom-nav.js'))
        self.assertIn("'celebrate'", re.search(r'const LAUNCH_VIEWS = \[[^\]]*\]', read('static', 'js', 'launch-mode.js')).group(0))
        self.assertIn("view === 'celebrate' && typeof celActivate", read('static', 'js', 'navigation.js'))

    def test_never_for_a_signed_out_device(self):
        js = read('static', 'js', 'celebrate.js')
        self.assertIn("function celShown(){ return !(typeof scSignedOut === 'function' && scSignedOut()); }", js)
        self.assertIn("view === 'celebrate' && !(typeof celShown", read('static', 'js', 'navigation.js'))

    def test_tx_no_longer_shows_the_sample_birthdays(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('data-launch-go="celebrate"', html)
        self.assertNotIn('Celebrations This Month', html)

    def test_line_icons_never_emoji(self):
        js = read('static', 'js', 'celebrate.js') + read('static', 'css', 'celebrate.css')
        self.assertIsNone(re.search('[\U0001F300-\U0001FAFF☀-➿]', js))

    def test_a_held_address_waits_for_the_sign_in(self):
        js = read('static', 'js', 'page-links.js')
        self.assertIn('if(held(want)){ pending = want; return; }', js)
        self.assertIn('if(held(pending)) return;', js)


if __name__ == '__main__':
    unittest.main()
