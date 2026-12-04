"""Schedule Builder: reading a schedule out of a spreadsheet
(static/js/schedule-import.js), run in node by schedule_import_runner.js.

Run: python3 -m unittest discover tests
Every name here is made up.
"""
import json
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WEEK = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12']


def run(**payload):
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'schedule_import_runner.js')], input=json.dumps(payload),
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


def sheet(rows=None, text=None):
    s = {'weekDays': WEEK}
    if text is not None:
        s['text'] = text
    else:
        s['rows'] = rows
    return run(sheets=[s])['sheets'][0]


def h(n):
    return int(n * 60)


def got(out):
    return [(s['name'], s['day'], s['start'], s['end'], s['side']) for s in out['shifts']]


class Times(unittest.TestCase):
    def test_a_shift_however_it_is_typed(self):
        r = run(ranges=[['6a', '2p'], ['6:00 AM', '2:00 PM'], ['0600', '1400'], ['4', '10'], ['11', '7'], ['530a', '130p'], ['noon', '8']])['ranges']
        self.assertEqual([(x['start'], x['end']) for x in r],
                         [(360, 840), (360, 840), (360, 840), (960, 1320), (660, 1140), (330, 810), (720, 1200)])

    def test_a_close_runs_past_midnight(self):
        r = run(ranges=[['4p', '12a'], ['6p', '12:30a'], ['4', '12'], ['2p', 'close'], ['6a', '5a']])['ranges']
        self.assertEqual(r[0], {'start': 960, 'end': 1440})
        self.assertEqual(r[1], {'start': 1080, 'end': 1470})
        self.assertEqual(r[2], {'start': 960, 'end': 1440})
        self.assertIsNone(r[3])                    # "close" doesn't say when: listed, never guessed
        self.assertIsNone(r[4])

    def test_a_cell_holds_one_shift_two_or_off(self):
        c = run(cells=['6a-2p', '6-10 / 2-6', 'OFF', '', 'RO', '6a-2p FOH TL', 'TBD pm', '6-2 prep', '6:00 AM - 2:00 PM\n4:00 PM - 8:00 PM'])['cells']
        self.assertEqual(c[0], {'shifts': [{'start': 360, 'end': 840, 'words': ''}], 'bad': ''})
        self.assertEqual([(s['start'], s['end']) for s in c[1]['shifts']], [(360, 600), (840, 1080)])
        for off in c[2:5]:
            self.assertEqual(off, {'shifts': [], 'bad': ''})
        self.assertEqual(c[5]['shifts'][0]['words'], 'FOH TL')
        self.assertEqual(c[6], {'shifts': [], 'bad': 'TBD pm'})
        self.assertEqual(c[7]['shifts'][0], {'start': 360, 'end': 840, 'words': 'prep'})    # the p of "prep" isn't p.m.
        self.assertEqual(len(c[8]['shifts']), 2)

    def test_a_day_by_name_or_by_date(self):
        d = run(days=[['Mon', WEEK], ['Tuesday 12/8', WEEK], ['Sat.', WEEK], ['12/9', WEEK], ['Dec 10', WEEK], ['2026-12-11', WEEK],
                      ['Sun', WEEK], ['12/14', WEEK], ['Monthly', WEEK], ['Maya Bennett', WEEK], ['', WEEK]])['days']
        self.assertEqual([x['day'] for x in d], [0, 1, 5, 2, 3, 4, -2, 0, -1, -1, -1])
        self.assertEqual(d[7]['iso'], '2026-12-14')


class Grid(unittest.TestCase):
    ROWS = [
        ['Schedule Dec 7 - 12', '', '', '', '', '', '', ''],
        [],
        ['Name', 'Mon 12/7', 'Tue 12/8', 'Wed 12/9', 'Thu 12/10', 'Fri 12/11', 'Sat 12/12', 'Total'],
        ['FOH'],
        ['Team Leaders'],
        ['Park, Leo', '6a-2p', '6a-2p', 'OFF', '6a-2p', '6a-2p', '', '32'],
        ['Team'],
        ['Maya Bennett', '4-7', '4p-8p', '', '', '4-7', '10a-5p', '17'],
        ['Jonah Reyes', '', '', '10-4', '', '10-4 / 5-10', 'TBD pm', ''],
        ['Kitchen'],
        ['Grace Okafor', '6-2', '', '6-2 training', '', '', '', ''],
        ['Noah Kim', 'off', 'off', 'off', 'off', 'off', 'off', ''],
        ['Total', '40', '30', '20', '10', '25', '8', ''],
        ['Truck'],
        ['Sofia Marin', '', '', '6a-9a', '', '', '', ''],
    ]

    def test_a_row_a_person_a_column_a_day(self):
        out = sheet(self.ROWS)
        self.assertEqual((out['layout'], out['error']), ('grid', ''))
        shifts = got(out)
        self.assertIn(('Leo Park', 0, 360, 840, 'foh'), shifts)                        # "Park, Leo" turned round
        self.assertEqual(len([s for s in shifts if s[0] == 'Leo Park']), 4)
        self.assertIn(('Maya Bennett', 1, 960, 1200, 'foh'), shifts)
        self.assertIn(('Jonah Reyes', 4, 600, 960, 'foh'), shifts)
        self.assertIn(('Jonah Reyes', 4, 1020, 1320, 'foh'), shifts)                   # two shifts in one cell
        self.assertIn(('Grace Okafor', 0, 360, 840, 'boh'), shifts)
        self.assertIn(('Sofia Marin', 2, 360, 540, 'truck'), shifts)
        self.assertFalse([s for s in shifts if s[0] in ('Noah Kim', 'Total', 'FOH', 'Team')])
        self.assertEqual(len(shifts), 4 + 4 + 3 + 2 + 1)

    def test_headings_say_the_side_and_who_leads(self):
        out = sheet(self.ROWS)
        by = {s['name']: s for s in out['shifts']}
        self.assertTrue(by['Leo Park']['leader'])
        self.assertFalse(by['Maya Bennett']['leader'])                                 # "Team" ends the leaders
        self.assertTrue(out['saysLeaders'])
        trainee = [s for s in out['shifts'] if s['name'] == 'Grace Okafor' and s['day'] == 2][0]
        self.assertTrue(trainee['training'])

    def test_what_cannot_be_read_is_listed_with_its_row(self):
        out = sheet(self.ROWS)
        self.assertEqual(out['unread'], [{'row': 9, 'name': 'Jonah Reyes', 'day': 5, 'text': 'TBD pm', 'why': 'not a time'}])

    def test_a_grid_with_no_side_leaves_it_for_the_builder_to_ask(self):
        out = sheet([['', 'Monday', 'Tuesday', 'Wednesday'], ['Ana Ruiz', '6-2', '', '11-7'], ['', '', '', '8p-10p'], ['Eli Tucker', '4-10 BOH', '', '']])
        self.assertEqual(got(out), [('Ana Ruiz', 0, 360, 840, None), ('Ana Ruiz', 2, 660, 1140, None), ('Ana Ruiz', 2, 1200, 1320, None), ('Eli Tucker', 0, 960, 1320, 'boh')])
        self.assertFalse(out['saysLeaders'])

    def test_a_tag_after_a_name_is_read_and_leaves_the_name_clean(self):
        out = sheet([['Name', 'Mon', 'Tue', 'Wed'], ['FOH', '', '', ''], ['Leo Park (TL)', '6a-2p', '', ''], ['Park, Leo (TL)', '', '6a-2p', ''], ['Kai Mercer - training', '9-1', '', ''],
                     ['Alexander (Alex) Ruiz', '6-2', '', ''], ['Ana Ruiz (Alex)', '', '6-2', ''], ['Jonah Reyes [BOH lead]', '6-2', '', ''], ['Eli Tucker (Trainer)', '6-2', '', '']])
        by = {(s['name'], s['day']): s for s in out['shifts']}
        self.assertEqual(sorted(n for n, _ in by), ['Alexander (Alex) Ruiz', 'Ana Ruiz (Alex)', 'Eli Tucker', 'Jonah Reyes', 'Kai Mercer', 'Leo Park', 'Leo Park'])
        self.assertTrue(by[('Leo Park', 0)]['leader'] and by[('Leo Park', 1)]['leader'])
        self.assertTrue(by[('Kai Mercer', 0)]['training'])
        self.assertEqual((by[('Jonah Reyes', 0)]['side'], by[('Jonah Reyes', 0)]['leader']), ('boh', True))
        self.assertFalse(by[('Eli Tucker', 0)]['training'] or by[('Eli Tucker', 0)]['leader'])     # a Trainer isn't in training
        self.assertTrue(out['saysLeaders'])

    def test_a_file_for_another_week_says_so(self):
        out = sheet([['Name', 'Mon 12/14', 'Tue 12/15', 'Wed 12/16'], ['Ana Ruiz', '6-2', '', '']])
        self.assertEqual(out['fileMonday'], '2026-12-14')
        self.assertEqual(got(out), [('Ana Ruiz', 0, 360, 840, None)])
        self.assertIsNone(sheet(self.ROWS)['fileMonday'])

    def test_pasted_from_a_spreadsheet(self):
        out = sheet(text='Name\tMon\tTue\tWed\tSide\nAna Ruiz\t6a-2p\t\t"6a-10a\n2p-6p"\tFront\nEli Tucker\t\t4-10\t\tKitchen\n')
        self.assertEqual(got(out), [('Ana Ruiz', 0, 360, 840, 'foh'), ('Ana Ruiz', 2, 360, 600, 'foh'), ('Ana Ruiz', 2, 840, 1080, 'foh'), ('Eli Tucker', 1, 960, 1320, 'boh')])


class Rows(unittest.TestCase):
    def test_a_row_a_shift(self):
        out = sheet(text='Name,Date,Start,End,Area,Role\n"Bennett, Maya",12/8/2026,4:00 PM,7:00 PM,Front of House,Team Member\n'
                         'Leo Park,Monday,6a,2p,FOH,Team Leader\nLeo Park,Sunday,6a,2p,FOH,Team Leader\nKai Mercer,Wed,9,1,Kitchen,In Training\n'
                         'Ana Ruiz,Thu,,,,\nEli Tucker,,4,10,,\nSofia Marin,Fri,6a,9a,Truck,\n')
        self.assertEqual(out['layout'], 'rows')
        self.assertEqual(got(out), [('Maya Bennett', 1, 960, 1140, 'foh'), ('Leo Park', 0, 360, 840, 'foh'), ('Kai Mercer', 2, 540, 780, 'boh'), ('Sofia Marin', 4, 360, 540, 'truck')])
        by = {s['name']: s for s in out['shifts']}
        self.assertTrue(by['Leo Park']['leader'])
        self.assertTrue(by['Kai Mercer']['training'])
        self.assertEqual([(u['name'], u['why']) for u in out['unread']], [('Leo Park', 'a Sunday (closed)'), ('Eli Tucker', 'no day')])

    def test_the_shift_lines_file_beside_the_roster(self):
        # The store's build writes one row a shift beside its roster, with HotSchedules' own column names.
        out = sheet(text='Employee,Day,Date,In,Out,HotSchedules schedule,HotSchedules job code,Tags,Shift note,Clock h,Paid h,Counts on side,Role,Rating\n'
                         'Leo Park,Mon,12/7/2026,5:30 AM,2:00 PM,Leadership,FOH - Team Leader,LEADER · OPEN,,8.50,8.00,FOH,TL,Elite\n'
                         'Rosa Lima,Mon,12/7/2026,2:00 PM,10:30 PM,Back of House,BOH General,CLOSE,,8.50,8.00,BOH,TM,Good\n'
                         'Sofia Marin,Tue,12/8/2026,5:30 AM,8:30 AM,Other,Truck,TRUCK,,3.00,3.00,,TL,Elite\n'
                         'Kai Mercer,Tue,12/8/2026,5:00 PM,8:00 PM,Training,In Training,TRAINING DAY,,3.00,3.00,,New,New\n')
        self.assertEqual((out['layout'], out['unread']), ('rows', []))
        self.assertEqual(got(out), [('Leo Park', 0, 330, 840, 'foh'), ('Rosa Lima', 0, 840, 1350, 'boh'), ('Sofia Marin', 1, 330, 510, 'truck'), ('Kai Mercer', 1, 1020, 1200, None)])
        by = {s['name']: s for s in out['shifts']}
        self.assertTrue(by['Leo Park']['leader'])
        self.assertTrue(by['Kai Mercer']['training'])

    def test_one_shift_column(self):
        out = sheet([['Employee', 'Day', 'Shift'], ['Ana Ruiz', 'Tue', '6:00 AM - 2:00 PM'], ['Ana Ruiz', 'Wed', 'whenever']])
        self.assertEqual(got(out), [('Ana Ruiz', 1, 360, 840, None)])
        self.assertEqual(out['unread'][0]['text'], 'whenever')


class HotSchedules(unittest.TestCase):
    def test_the_weekly_roster_export_comes_over_as_it_is(self):
        head = ['Employee'] + [f'{d} {k}' for d in ('Mon', 'Tue') for k in ('Shift', 'Schedule', 'Job')]
        out = sheet([head,
                     ['Leo Park', '6:00 AM - 2:00 PM', 'Leadership', 'FOH - Team Leader', '-', '', ''],
                     ['Ana Ruiz', '6:00 AM - 2:00 PM', 'Front of House', 'Team Member', '10:00 AM - 4:00 PM', 'Back of House', 'Team Member'],
                     ['Kai Mercer', '9:00 AM - 1:00 PM', 'Training', 'In Training', '9:00 AM - 1:00 PM', 'Training', 'BOH - In Training'],
                     ['Sofia Marin', '6:00 AM - 9:00 AM', 'Other', 'Truck', '8:00 AM - 4:00 PM', 'Other', 'Maintenance'],
                     ['Dana Price', '8:00 AM - 4:00 PM', 'Leadership', 'Administrative', '', '', '']])
        self.assertEqual(out['layout'], 'hotschedules')
        self.assertEqual(sorted(got(out)), sorted([
            ('Leo Park', 0, 360, 840, 'foh'), ('Ana Ruiz', 0, 360, 840, 'foh'), ('Ana Ruiz', 1, 600, 960, 'boh'),
            ('Kai Mercer', 0, 540, 780, None), ('Kai Mercer', 1, 540, 780, 'boh'),
            ('Sofia Marin', 0, 360, 540, 'truck'), ('Dana Price', 0, 480, 960, 'office')]))
        by = {(s['name'], s['day']): s for s in out['shifts']}
        self.assertTrue(by[('Leo Park', 0)]['leader'])
        self.assertTrue(by[('Kai Mercer', 0)]['training'])
        self.assertEqual([(u['name'], u['why']) for u in out['unread']], [('Sofia Marin', 'off the floor, left out')])

    def test_the_roster_file_the_store_builds_reads_whole(self):
        # The shape of the file Tim sent (Dec 3 2026): quoted cells, a Phone column, a Sunday of
        # dashes, Meal and Break columns, and a second row for someone with two shifts in a day.
        cols = ['Shift', 'Schedule', 'Job', 'Meal', 'Break']
        head = ['Employee', 'Phone'] + [f'{d} {k}' for d in ('Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat') for k in cols]
        off = ['-'] * 5

        def row(name, **days):
            cells = [name, '']
            for d in ('sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'):
                cells += list(days[d]) + ['-', '-'] if d in days else off
            return cells
        rows = [head,
                row('Leo Park', mon=('5:30 AM - 8:30 AM', 'Other', 'Truck'), tue=('8:30 AM - 3:30 PM', 'Leadership', 'FOH - Team Leader')),
                row('Leo Park', mon=('8:30 AM - 3:30 PM', 'Leadership', 'BOH - Team Leader')),
                row('Eli Tucker', mon=('1:00 PM - 10:30 PM', 'Back of House', 'BOH General'), sat=('2:00 PM - 11:30 PM', 'Back of House', 'BOH General')),
                row('Maya Bennett', fri=('4:00 PM - 11:30 PM', 'Front of House', 'FOH General')),
                row('Kai Mercer', tue=('5:00 PM - 8:00 PM', 'Training', 'In Training'))]
        text = '\n'.join(','.join(f'"{c}"' for c in r) for r in rows) + '\n'
        out = sheet(text=text)
        self.assertEqual((out['layout'], out['unread'], out['error']), ('hotschedules', [], ''))
        self.assertEqual(sorted(got(out)), sorted([
            ('Leo Park', 0, 330, 510, 'truck'), ('Leo Park', 0, 510, 930, 'boh'), ('Leo Park', 1, 510, 930, 'foh'),
            ('Eli Tucker', 0, 780, 1350, 'boh'), ('Eli Tucker', 5, 840, 1410, 'boh'),
            ('Maya Bennett', 4, 960, 1410, 'foh'), ('Kai Mercer', 1, 1020, 1200, None)]))
        by = {(s['name'], s['day'], s['side']): s for s in out['shifts']}
        self.assertTrue(by[('Leo Park', 0, 'boh')]['leader'] and by[('Leo Park', 1, 'foh')]['leader'])
        self.assertFalse(by[('Leo Park', 0, 'truck')]['leader'])
        self.assertTrue(by[('Kai Mercer', 1, None)]['training'])           # no side in the file: the builder asks


class NotASchedule(unittest.TestCase):
    def test_a_file_with_no_days_says_what_the_hub_reads(self):
        out = sheet([['Item', 'Count'], ['Nuggets', '40']])
        self.assertEqual(out['shifts'], [])
        self.assertIn('Mon to Sat', out['error'])
        self.assertEqual(sheet([])['error'], 'That file is empty.')


if __name__ == '__main__':
    unittest.main()
