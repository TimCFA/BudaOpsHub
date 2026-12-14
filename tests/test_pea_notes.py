"""Latest notes on the PEAs page (Tim, Dec 13 2026): the deep dive is written
once, in Levelset's notes box with the PEA, and Trainers and up read it in
the hub (pea_notes.py, app.py /api/pea/notes/latest, static/js/pea-notes.js).
Team Members never read notes; nobody reads the notes about themselves.

Names are made up.
"""
import os
import re
import sys
import unittest
from datetime import date

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import pea_notes  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
js = lambda name: open(os.path.join(ROOT, 'static', 'js', name), encoding='utf-8').read()
TODAY = date(2026, 12, 13)


def note(at, emp, pos, lead, text, overall=None):
    return {'at': at, 'employee': emp, 'position': pos, 'leader': lead, 'text': text, 'overall': overall}


NOTES = [
    note('2026-12-13T14:14', 'Maya Reyes', 'iPOS', 'Jordan Ellis', 'What I saw: greets by name.\n\nNext: pace.', 2.6),
    note('2026-12-12T18:05', 'Lena Brooks', 'Drinks 1/3', 'Jordan Ellis', 'Lids missed on 4 orders.', 1.8),
    note('2026-12-10T11:40', 'Jordan Ellis', 'Primary', 'Sam Patel', 'About the trainer himself.', 2.9),
    note('2026-11-20T09:00', 'Maya Reyes', 'iPOS', 'Jordan Ellis', 'Too old for the list.', 2.0),
    note('2026-12-12T12:00', 'Old Hand', 'Bagging', 'Sam Patel', 'Left the team.', 3.0),
    note('2026-12-12T13:00', 'Chris Tran', 'Bagging', 'Avery Kim', '   ', 3.0),
]
LIVE = [{'at': '2026-12-13T14:14', 'employee': 'Maya Reyes', 'position': 'iPOS', 'leader': 'Jordan Ellis',
         'criteria': [3, 2, 1, 3, 3], 'overall': 2.4}]


class Latest(unittest.TestCase):
    def test_newest_first_last_two_weeks_with_steps(self):
        out = pea_notes.latest(NOTES + NOTES[:1], LIVE, today=TODAY, labels={'iPOS': ['A', 'B', 'C', 'D', 'E']})
        self.assertEqual([n['employee'] for n in out], ['Maya Reyes', 'Lena Brooks', 'Old Hand', 'Jordan Ellis'])
        first = out[0]
        self.assertEqual(first['steps'], [3, 2, 1, 3, 3])
        self.assertEqual(first['labels'], ['A', 'B', 'C', 'D', 'E'])
        self.assertEqual(first['overall'], 2.6)          # the note's own score first
        self.assertEqual(first['rater'], 'Jordan Ellis')
        self.assertIsNone(out[1]['steps'])

    def test_never_the_readers_own(self):
        out = pea_notes.latest(NOTES, LIVE, today=TODAY, reader='Jordan Ellis')
        self.assertNotIn('Jordan Ellis', [n['employee'] for n in out])
        self.assertIn('Lena Brooks', [n['employee'] for n in out])   # notes he wrote stay

    def test_only_the_team_today(self):
        out = pea_notes.latest(NOTES, LIVE, today=TODAY, team={'Maya Reyes', 'Lena Brooks', 'Jordan Ellis'})
        self.assertNotIn('Old Hand', [n['employee'] for n in out])

    def test_keeps_nothing(self):
        src = open(os.path.join(ROOT, 'pea_notes.py'), encoding='utf-8').read()
        self.assertNotIn('db.reference', src)
        route = re.search(r"@app.route\('/api/pea/notes/latest'\)[\s\S]*?\n\n", open(os.path.join(ROOT, 'app.py'), encoding='utf-8').read()).group(0)
        self.assertNotRegex(route, r'\.(set|update|push)\(')


class Route(unittest.TestCase):
    def setUp(self):
        self.c = appmod.app.test_client()
        self.saved = (appmod._read_sections, appmod._pea_saved_notes, appmod._pea_on_team, appmod.levelset_sync.configured_token)
        appmod._read_sections = lambda: {'pea': {}}
        appmod._pea_saved_notes = lambda: NOTES
        appmod._pea_on_team = lambda ratings, aliases: None
        appmod.levelset_sync.configured_token = lambda: ''

    def tearDown(self):
        appmod._read_sections, appmod._pea_saved_notes, appmod._pea_on_team, appmod.levelset_sync.configured_token = self.saved

    def as_(self, **sess):
        with self.c.session_transaction() as s:
            s.clear()
            s.update(sess)

    def test_team_members_and_signed_out_get_nothing(self):
        for sess in ({}, {'user': {'name': 'Lena Brooks', 'role': 'member', 'via': 'pin'}}, {'device': {'id': 'd1', 'name': 'Counter tablet'}}):
            self.as_(**sess)
            r = self.c.get('/api/pea/notes/latest')
            self.assertEqual(r.status_code, 403, sess)
            self.assertNotIn('greets', r.get_data(as_text=True))

    def test_trainers_and_up_read_but_not_their_own(self):
        self.as_(user={'name': 'Jordan Ellis', 'role': 'trainer', 'via': 'pin'})
        r = self.c.get('/api/pea/notes/latest')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers['Cache-Control'], 'no-store')
        names = [n['employee'] for n in r.get_json()['notes']]
        self.assertIn('Maya Reyes', names)
        self.assertNotIn('Jordan Ellis', names)
        for sess in ({'user': {'name': 'Avery Kim', 'role': 'lead', 'via': 'pin'}}, {'manager': True}):
            self.as_(**sess)
            self.assertEqual(self.c.get('/api/pea/notes/latest').status_code, 200, sess)


class Page(unittest.TestCase):
    def test_notes_view_on_the_peas_page(self):
        board = js('pea-board.js')
        self.assertIn("{key: 'notes', label: 'Notes'}", board)
        self.assertIn('pnHtml()', board)
        page = open(os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html'), encoding='utf-8').read()
        self.assertIn('/static/js/pea-notes.js', page)

    def test_same_rule_as_the_server(self):
        src = js('pea-notes.js')
        roles = re.search(r"PN_ROLES = \[([^\]]*)\]", src).group(1)
        self.assertEqual({r.strip(" '") for r in roles.split(',')} - {'manager'}, set(appmod.PEA_NOTE_ROLES))
        self.assertIn('vaUrl', src)              # View as reads as the person
        self.assertNotIn('localStorage', src)    # nothing kept on the phone
