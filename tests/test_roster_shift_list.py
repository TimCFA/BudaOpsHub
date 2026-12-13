"""The weekly roster as a row a shift (Tim, Dec 13 2026: the Dec 14-19 roster
came as "Date, Day, Name, HotSchedules Name, Last Name, First Name, Preferred
Name, Start Time, End Time, Hours, Notes" and Uploads refused it). Front or
Kitchen, Team Leader and In training come from each person's latest days on
the rosters; anyone the rosters don't know is asked. Names are made up."""
import json
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNNER = os.path.join(ROOT, 'tests', 'truck_runner.js')
HEADER = 'Date,Day,Name,HotSchedules Name,Last Name,First Name,Preferred Name,Start Time,End Time,Hours,Notes'

# Who was on the rosters the week before.
HISTORY = """
fohRoster['2026-12-07'] = [{name: 'Daniel Moss', start: '6:00a', end: '2:00p'},
  {name: 'Daniel Vale Cruz', start: '6:00a', end: '2:00p'},
  {name: 'Rita Lane', start: '6:00a', end: '2:00p', leader: true}];
bohRoster['2026-12-07'] = [{name: 'Victoria Pell', start: '6:00a', end: '2:00p'},
  {name: 'Nia Fox', start: '5:00p', end: '8:00p', training: true}];
"""


def row(date, day, last, first, pref, start, end, note=''):
    return f'{date},{day},{pref} {last},"{last}, {first}",{last},{first},{pref},{start},{end},0,{note}'


def parse(*rows, history=HISTORY):
    text = '\n'.join([HEADER, *rows])
    op = f"c => {{ {history}; return parseWeeklyRosterCsv(c.csv); }}"
    out = subprocess.run(['node', RUNNER], input=json.dumps({'cases': [{'op': op, 'csv': text}]}),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)[0]


def people(r, day, side):
    return [(p['name'], p['start'], p['end'], bool(p.get('leader')), bool(p.get('training'))) for p in r['result'][day][side]]


class ShiftList(unittest.TestCase):
    def test_reads_the_layout_and_the_week(self):
        r = parse(row('2026-12-14', 'Monday', 'Moss', 'Daniel J', 'Danny', '5:30 AM', '1:00 PM'),
                  row('2026-12-19', 'Saturday', 'Pell', 'Victoria Ann (Vicky)', 'Vicky', '2:00 PM', '11:30 PM'))
        self.assertEqual(r['weekStart'], '2026-12-13')
        self.assertEqual(people(r, 'Mon', 'foh'), [('Daniel Moss', '5:30a', '1:00p', False, False)])
        self.assertEqual(people(r, 'Sat', 'boh'), [('Victoria Pell', '2:00p', '11:30p', False, False)])
        self.assertEqual(r['unrecognized'], [])

    def test_two_people_with_one_first_name_stay_apart(self):
        r = parse(row('2026-12-15', 'Tuesday', 'Moss', 'Daniel', 'Daniel', '6:00 AM', '2:00 PM'),
                  row('2026-12-15', 'Tuesday', 'Vale Cruz', 'Daniel', 'Daniel', '3:00 PM', '10:00 PM'))
        self.assertEqual([p[0] for p in people(r, 'Tue', 'foh')], ['Daniel Moss', 'Daniel Vale Cruz'])

    def test_leader_and_training_from_their_latest_day(self):
        r = parse(row('2026-12-16', 'Wednesday', 'Lane', 'Rita', 'Rita', '5:30 AM', '3:00 PM'),
                  row('2026-12-16', 'Wednesday', 'Fox', 'Nia', 'Nia', '5:00 PM', '8:00 PM'))
        self.assertEqual(people(r, 'Wed', 'foh'), [('Rita Lane', '5:30a', '3:00p', True, False)])
        self.assertEqual(people(r, 'Wed', 'boh'), [('Nia Fox', '5:00p', '8:00p', False, True)])

    def test_someone_new_is_asked_never_guessed(self):
        r = parse(row('2026-12-17', 'Thursday', 'Quill', 'Alexander', 'Alex', '4:00 PM', '8:00 PM'))
        self.assertEqual(r['result']['Thu'], {'foh': [], 'boh': []})
        self.assertEqual(len(r['unrecognized']), 1)
        u = r['unrecognized'][0]
        self.assertEqual((u['name'], u['day'], u['needsSide']), ('Alexander Quill', 'Thu', True))
        self.assertEqual(r['shiftList']['newNames'], ['Alexander Quill'])

    def test_notes_kept_sunday_skipped_bad_time_reported(self):
        r = parse(row('2026-12-14', 'Monday', 'Moss', 'Daniel', 'Daniel', '5:30 AM', '3:30 PM', 'Two back-to-back blocks'),
                  row('2026-12-13', 'Sunday', 'Moss', 'Daniel', 'Daniel', '9:00 AM', '1:00 PM'),
                  row('2026-12-15', 'Tuesday', 'Moss', 'Daniel', 'Daniel', '5p', 'close'))
        self.assertEqual(r['shiftList']['notes'], [{'name': 'Daniel Moss', 'day': 'Mon', 'note': 'Two back-to-back blocks'}])
        self.assertEqual(r['weekStart'], '2026-12-13')
        self.assertEqual(len(r['unrecognized']), 1)
        self.assertFalse(r['unrecognized'][0].get('needsSide'))

    def test_hotschedules_layout_unchanged(self):
        text = '"Employee","Mon Shift","Mon Schedule","Mon Job"\n"Daniel Moss","6:00 AM - 2:00 PM","Front of House","FOH General"'
        op = "c => parseWeeklyRosterCsv(c.csv)"
        out = subprocess.run(['node', RUNNER], input=json.dumps({'cases': [{'op': op, 'csv': text}]}),
                             capture_output=True, text=True, check=True)
        r = json.loads(out.stdout)[0]
        self.assertNotIn('shiftList', r)
        self.assertEqual(r['result']['Mon']['foh'][0]['name'], 'Daniel Moss')


class Wiring(unittest.TestCase):
    def test_uploads_knows_the_layout(self):
        with open(os.path.join(ROOT, 'static', 'js', 'data-uploads.js')) as f:
            src = f.read()
        self.assertIn("wriIsShiftList(", src)
        self.assertRegex(src, r"weeklyRosterStartFromFileName\(file\.name\) \|\| weekStart")

    def test_review_says_where_sides_came_from(self):
        with open(os.path.join(ROOT, 'static', 'js', 'weekly-roster-import.js')) as f:
            src = f.read()
        self.assertIn('This file has a row a shift', src)
        self.assertIn('weeklyImportShiftList = null', src)


if __name__ == '__main__':
    unittest.main()
