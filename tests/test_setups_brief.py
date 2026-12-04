"""Set Ups: someone in a daypart for under an hour isn't someone to place
there (Tim, Dec 4 2026: on Mid, people leaving at 2:30 were listed as
eligible; "if they work less than an hour than we don't need to include
them"). In a daypart of an hour or less, under half of it. They're not
counted or filled in (unless they're half of a hand-off), but a spot they're already on still says when
they leave.

Run: python3 -m unittest discover tests   (needs Node.js; skipped without it)
Names are made up.
"""
import json
import os
import shutil
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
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
  + ['suRosterFor', 'suShiftBlocks', 'suDaypartTiming', 'suTimingFor'].map(n => grab(rules, n)).join(''), ctx);
vm.runInContext(`let currentPosSection = 'foh'; let bohRoster = {}; let fohRoster = {'2026-12-04': [
  {name: 'Dul Sample', start: '7:00a', end: '2:30p'},
  {name: 'Liz Sample', start: '5:30a', end: '3:00p'},
  {name: 'Ivy Sample', start: '4:30p', end: '11:00p'},
  {name: 'Dom Sample', start: '7:00a', end: '4:30p'},
  {name: 'Tia Sample', start: '8:00a', end: '7:00p'},
  {name: 'Sue Sample', start: '6:00a', end: '1:20p'},
  {name: 'Spl Sample', start: '8:00a', end: '8:00p', blocks: [{start: '8:00a', end: '2:20p'}, {start: '4:20p', end: '8:00p'}]}]};`, ctx);
const out = vm.runInContext(`(() => {
  const names = i => availableForDaypart('2026-12-04', i, fohDayparts, 'foh').map(p => p.name);
  const mid = suDaypartTiming('foh', '2026-12-04', 4);
  return {
    mid: names(4),
    transition: names(3),
    midCounted: mid.people.map(p => p.name), midEffective: mid.effective,
    dulStillTimed: suTimingFor(mid, 'Dul Sample'), pairs: mid.pairs.map(p => p.out + '/' + p.in)
  };
})()`, ctx);
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(NODE, 'needs Node.js')
class Brief(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        res = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js')],
                             capture_output=True, text=True, check=True)
        cls.out = json.loads(res.stdout)

    def test_under_an_hour_in_mid_is_left_out(self):
        # Dul leaves 2:30, Ivy comes 4:30: half an hour each. Liz leaves at
        # 3:00, a full hour: in. Spl is on 2:00-2:20 and 4:20-5:00: an hour.
        self.assertEqual(self.out['mid'], ['Liz Sample', 'Dom Sample', 'Tia Sample', 'Spl Sample'])

    def test_a_short_daypart_takes_half_of_it(self):
        # Transition is 1:00-2:00: Sue's 20 minutes is under half.
        self.assertEqual(self.out['transition'], ['Dul Sample', 'Liz Sample', 'Dom Sample', 'Tia Sample', 'Spl Sample'])

    def test_not_counted_but_still_timed(self):
        # Ivy's half hour is Dom's hand-off at 4:30, so it still counts as
        # one spot with Dom; Dul's isn't anyone's.
        self.assertEqual(self.out['midCounted'], ['Liz Sample', 'Ivy Sample', 'Dom Sample', 'Tia Sample', 'Spl Sample'])
        self.assertEqual(self.out['midEffective'], 4)
        self.assertEqual(self.out['dulStillTimed']['leaves'], 870)
        self.assertEqual(self.out['pairs'], ['Dom Sample/Ivy Sample'])

    def test_the_picker_uses_it(self):
        with open(os.path.join(ROOT, 'static', 'js', 'daypicker-and-positions.js'), encoding='utf-8') as f:
            src = f.read()
        self.assertIn('rosterOverlaps(p, startMin, endMin) && !rosterBrief(p, startMin, endMin)', src)


if __name__ == '__main__':
    unittest.main()
