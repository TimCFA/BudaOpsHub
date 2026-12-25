"""The Calendar page (Tim, Dec 23 2026; static/js/calendar-page.js): every
event by name on its day, and what shows is each person's own choice, kept
for them (/api/me/calendar). Team Members through Team Leads start with
In-store and Drive-thru, everyone else with everything.

Run: python3 -m unittest discover tests
The page's logic runs in node (tests/events_runner.js, October 6 2026);
Firebase is a dict of paths. Names are made up.
"""
import json
import os
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Someone by role and name, with a phone that remembers.
WHO = """
  globalThis.localStorage = {d: {}, getItem(k){ return this.d[k] || null; }, setItem(k, v){ this.d[k] = v; }};
  globalThis.rnViewer = () => who;
  let who = {role: %s, name: %s};
  storeEvents = [
    {id: 'a', kind: 'instore', title: 'Family Night', date: '2026-10-08', from: '17:00', to: '19:00'},
    {id: 'b', kind: 'food', title: 'Community Outreach', date: '2026-10-08'},
    {id: 'c', kind: 'note', title: 'No School', date: '2026-10-08'},
    {id: 'd', kind: 'app', title: 'Points week', date: '2026-10-12', end: '2026-10-14'}];
"""


def run(body, role='member', name='Mia Thompson'):
    op = 'c => { ' + WHO % (json.dumps(role), json.dumps(name)) + body + ' }'
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'events_runner.js')], input=json.dumps({'cases': [{'op': op}]}),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)[0]


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class WhatShows(unittest.TestCase):
    DAY = "return calOn('2026-10-08').map(e => e.title);"

    def test_the_team_starts_with_in_store_and_drive_thru(self):
        for role in ('member', 'trainer', 'lead'):
            self.assertEqual(run('return CAL_KINDS.filter(calKindOn);', role), ['instore', 'drivethru'], role)
            self.assertEqual(sorted(run(self.DAY, role)), ['Family Night', 'No School'], role)   # a heads-up always shows

    def test_directors_and_the_admin_team_start_with_everything(self):
        for role in ('director', 'admin', 'manager'):
            self.assertEqual(len(run(self.DAY, role)), 3, role)

    def test_a_tap_turns_a_kind_on_and_it_stays(self):
        got = run("calSetKind('food', true); calSetKind('instore', false); return [CAL_KINDS.filter(calKindOn), JSON.parse(localStorage.d.hubCalKinds)['mia thompson'].kinds];")
        self.assertEqual(got, [['drivethru', 'food'], {'food': True, 'instore': False}])

    def test_back_to_the_start_keeps_nothing(self):
        self.assertEqual(run("calSetKind('food', true); calSetKind('food', false); return calChoices();"), {})

    def test_each_person_has_their_own(self):
        got = run("calSetKind('food', true); who = {role: 'member', name: 'Ana Ruiz'}; return calKindOn('food');")
        self.assertFalse(got)

    def test_view_as_never_keeps_a_choice(self):
        src = read('static', 'js', 'calendar-page.js')
        tap = src[src.index("const kind = t.closest('[data-cal-kind]')"):src.index('calSetKind(k, !calKindOn(k))')]
        self.assertIn('calLooking()', tap)
        self.assertIn("vaUrl('/api/me/calendar')", src)

    def test_a_sign_in_draws_that_persons_calendar(self):
        # Opened from its address, the page is up before the phone knows who it is.
        self.assertIn('calSyncPerson()', read('static', 'js', 'sign-in.js'))

    def test_other_pages_still_read_the_whole_calendar(self):
        self.assertEqual(len(run("return eventsOn('2026-10-08').map(e => e.title);")), 3)
        for f in ('right-now.js', 'events.js', 'know-numbers.js'):
            self.assertNotIn('calKindOn', read('static', 'js', f))

    def test_an_empty_day_says_what_is_turned_off(self):
        self.assertIn('App is turned off.', run("calDay = '2026-10-13'; return evDayPanelHtml();"))

    def test_the_key_folds_what_is_off(self):
        html = run('return calKeyHtml(false);')
        self.assertIn('4 more', html)
        self.assertNotIn('data-cal-kind="food"', html)
        self.assertEqual(run('return calKeyHtml(true);').count('data-cal-kind='), 6)


class TheName(unittest.TestCase):
    def test_its_tab_says_marketing(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('data-dw-page="store">Marketing<', html)      # Tim, Dec 24 2026
        self.assertNotIn('Store calendar', html)


class TheDays(unittest.TestCase):
    def test_this_week_day_by_day_then_only_days_with_something(self):
        html = run("calMonth = '2026-10'; return calListHtml();", 'director')
        self.assertEqual(html.count('Nothing on your calendar'), 3)     # Wed, Fri, Sat of this week
        self.assertIn('Next week', html)
        self.assertEqual(html.count('Points week'), 3)
        self.assertIn('Last day', html)

    def test_kept_text_is_escaped_and_the_page_asks_for_no_dialog(self):
        src = read('static', 'js', 'calendar-page.js')
        self.assertNotIn('confirm(', src)
        self.assertNotIn('${ev.title}', src)


store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path

    def get(self):
        return store.get(self.path)

    def set(self, value):
        store[self.path] = value


class Endpoint(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.saved = appmod.db.reference, appmod._home_me, appmod._seen_me
        appmod.db.reference = lambda p='/': FakeRef(p)
        self.me = {'id': 'mia-thompson', 'name': 'Mia Thompson'}
        appmod._home_me = lambda: self.me
        appmod._seen_me = lambda: None
        self.c = appmod.app.test_client()

    def tearDown(self):
        appmod.db.reference, appmod._home_me, appmod._seen_me = self.saved

    def test_round_trip_keeps_only_switches(self):
        self.assertEqual(self.c.get('/api/me/calendar').get_json(), {'kinds': {}, 'at': 0})
        r = self.c.post('/api/me/calendar', json={'kinds': {'food': True, 'talent_checkin': False, 'app': 'yes', 'Bad key!': False}})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(self.c.get('/api/me/calendar').get_json()['kinds'], {'food': True, 'talent_checkin': False})
        self.assertEqual(list(store), ['calendarPrefs/mia-thompson'])

    def test_a_bad_body_and_nobody_by_name_are_refused(self):
        self.assertEqual(self.c.post('/api/me/calendar', json={'kinds': []}).status_code, 400)
        self.me = None
        self.assertEqual(self.c.get('/api/me/calendar').status_code, 403)
        self.assertEqual(self.c.post('/api/me/calendar', json={'kinds': {}}).status_code, 403)
        self.assertEqual(store, {})

    def test_view_as_reads_theirs_and_saves_nothing_as_them(self):
        store['calendarPrefs/ana-ruiz'] = {'kinds': {'social': True}, 'at': 5}
        appmod._seen_me = lambda: {'id': 'ana-ruiz', 'name': 'Ana Ruiz', 'seen': True}
        self.assertEqual(self.c.get('/api/me/calendar').get_json()['kinds'], {'social': True})
        self.c.post('/api/me/calendar', json={'kinds': {'food': True}})
        self.assertEqual(store['calendarPrefs/ana-ruiz']['kinds'], {'social': True})


if __name__ == '__main__':
    unittest.main()
