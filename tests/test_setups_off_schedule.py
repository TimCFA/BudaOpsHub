"""Set Ups: a spot held by someone who isn't on the schedule for that
daypart says so (Tim, Dec 7 2026: the wrong week's schedule went in, Set Ups
were filled from it, and once the right one was in he couldn't tell who on
the board was still right). A red "Not on the schedule" tag when they aren't
on today at all, "Not scheduled now" with their shift when they're on
another part of the day; the spot counts as open and Fill refills it.

Run: python3 -m unittest discover tests   (needs Node.js; skipped without it)
Names are made up.
"""
import json
import os
import shutil
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
JS = os.path.join(ROOT, 'static', 'js')
NODE = shutil.which('node')

RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const js = f => fs.readFileSync(process.argv[1] + '/' + f, 'utf8');
const grab = (src, name) => src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}\\n'))[0];
const line = (src, name) => src.match(new RegExp('const ' + name + ' = .*\\n'))[0];
const ctx = {};
vm.createContext(ctx);
const zr = js('zone-reset.js'), rules = js('setup-rules.js'), dp = js('daypicker-and-positions.js'), board = js('setups-board.js');
vm.runInContext(zr.slice(zr.indexOf('const fohDayparts'), zr.indexOf('// Daypart names that changed')), ctx);
vm.runInContext(dp.slice(dp.indexOf('function parseShiftTimeToMinutes'), dp.indexOf('function parseDaypartTimeToMinutes'))
  + grab(dp, 'parseDaypartTimeToMinutes') + grab(dp, 'daypartTimeWindow') + grab(dp, 'rosterOverlaps')
  + grab(dp, 'availableForDaypart') + line(dp, 'ROSTER_BRIEF_MIN') + grab(dp, 'rosterBrief') + grab(board, 'suDaypartsFor')
  + ['SU_EDGE_MIN', 'SU_HANDOFF_EARLY_MIN', 'SU_HANDOFF_LATE_MIN'].map(n => line(rules, n)).join('')
  + ['suRosterFor', 'suShiftBlocks', 'suDaypartTiming', 'suTimingFor', 'suNameKey', 'suOnDaypart', 'suOffSchedule'].map(n => grab(rules, n)).join(''), ctx);
vm.runInContext(`let currentPosSection = 'foh'; let bohRoster = {}; let fohRoster = {'2026-12-07': [
  {name: 'Ana Sample', start: '10:00a', end: '6:00p'},
  {name: 'Cris Sample', start: '3:00p', end: '10:00p'},
  {name: 'Alexander Ovalle Sample', start: '11:30a', end: '8:00p'},
  {name: 'Bo Sample', start: '6:00a', end: '11:00a'},
  {name: 'Dee Sample', start: '7:00a', end: '10:30p', blocks: [{start: '7:00a', end: '10:00a'}, {start: '6:30p', end: '10:30p'}]}]};
  function rosterIsOff(date, side, name){ return name === 'Gone Sample'; }`, ctx);
const out = vm.runInContext(`(() => {
  const i = fohDayparts.findIndex(d => /^Lunch/.test(d.name));
  const t = suDaypartTiming('foh', '2026-12-07', i);
  const f = names => suOffSchedule('foh', '2026-12-07', t, names);
  return {
    on: f(['Ana Sample']),
    nick: f(['Alexander (Alex) Ovalle Sample']),
    later: f(['Cris Sample']),
    split: f(['Dee Sample']),
    absent: f(['Eli Sample']),
    removed: f(['Gone Sample']),
    handoff: f(['Bo Sample', 'Eli Sample']),
    noRoster: suOffSchedule('foh', '2026-12-08', suDaypartTiming('foh', '2026-12-08', i), ['Eli Sample'])
  };
})()`, ctx);
process.stdout.write(JSON.stringify(out));
"""


def read(name):
    with open(os.path.join(JS, name), encoding='utf-8') as f:
        return f.read()


@unittest.skipUnless(NODE, 'needs Node.js')
class OffSchedule(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        res = subprocess.run([NODE, '-e', RUNNER, JS], capture_output=True, text=True, check=True)
        cls.out = json.loads(res.stdout)

    def test_on_the_daypart_says_nothing(self):
        self.assertIsNone(self.out['on'])
        # A nickname in brackets on Set Ups matches the schedule's name.
        self.assertIsNone(self.out['nick'])

    def test_on_another_part_of_the_day_gives_their_shift(self):
        self.assertEqual(self.out['later'], [{'name': 'Cris Sample', 'shift': '3:00p–10:00p'}])

    def test_a_split_shift_gives_each_part(self):
        # Tim, Dec 15 2026: "7:00a–10:30p" read as on all day.
        self.assertEqual(self.out['split'], [{'name': 'Dee Sample', 'shift': '7:00a–10:00a, 6:30p–10:30p'}])

    def test_not_on_today(self):
        self.assertEqual(self.out['absent'], [{'name': 'Eli Sample', 'shift': None}])

    def test_off_the_roster_keeps_its_own_tag(self):
        self.assertIsNone(self.out['removed'])

    def test_a_hand_off_names_the_one_who_isnt_on(self):
        self.assertEqual([a['name'] for a in self.out['handoff']], ['Eli Sample'])

    def test_a_day_with_no_schedule_says_nothing(self):
        self.assertIsNone(self.out['noRoster'])


class Wiring(unittest.TestCase):
    def test_board_marks_the_spot_and_counts_it_open(self):
        board = read('setups-board.js')
        self.assertIn('unsched: suOffSchedule(section, date, timing, names)', board)
        self.assertIn('x.unsched && x.unsched.length === x.names.length', board)
        self.assertIn('suOffSchedule(section, date, timing, names)', board[board.index('function suDaypartOpenCount'):])

    def test_sheet_draws_the_tag(self):
        sheet = read('setups-sheet.js')
        self.assertIn('function suUnschedTagHtml', sheet)
        self.assertIn('suUnschedTagHtml(x)', sheet)
        self.assertIn("'is-unsched'", sheet)

    def test_fill_refills_it(self):
        fill = read('setup-fill.js')
        self.assertIn('offDaypart', fill)
        self.assertIn('suOnDaypart(timing, n)', fill)


if __name__ == '__main__':
    unittest.main()
