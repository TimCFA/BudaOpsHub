"""Set Ups picker: someone who handed their spot off because their shift
ended isn't offered for another spot in that daypart (Tim, Dec 4 2026: on
Mid, Vincent's shift ended at 4:00 and Hallie took his spot, and Vincent
showed again as someone to place). Someone who hands off and works on
(John hands Drinks 1 to Bill at 11:30) is still free for another spot.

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
  + grab(dp, 'parseDaypartTimeToMinutes') + grab(dp, 'daypartTimeWindow') + line(dp, 'ROSTER_BRIEF_MIN') + grab(dp, 'rosterBrief') + grab(board, 'suDaypartsFor')
  + ['SU_EDGE_MIN', 'SU_HANDOFF_EARLY_MIN', 'SU_HANDOFF_LATE_MIN'].map(n => line(rules, n)).join('')
  + ['suRosterFor', 'suShiftBlocks', 'suDaypartTiming', 'suTimingFor', 'suHeldBy'].map(n => grab(rules, n)).join(''), ctx);
vm.runInContext(`let bohRoster = {}; let fohRoster = {'2026-12-04': [
  {name: 'Vic Sample', start: '7:30a', end: '4:00p'},
  {name: 'Hal Sample', start: '4:00p', end: '11:00p'},
  {name: 'Dom Sample', start: '7:00a', end: '4:30p'},
  {name: 'Cara Sample', start: '4:30p', end: '11:30p'},
  {name: 'Liz Sample', start: '5:30a', end: '3:00p'},
  {name: 'Kya Sample', start: '3:30p', end: '11:00p'},
  {name: 'Jon Sample', start: '10:00a', end: '7:00p'},
  {name: 'Bea Sample', start: '3:00p', end: '11:00p'},
  {name: 'Sam Sample', start: '8:00a', end: '3:55p'},
  {name: 'Tia Sample', start: '8:00a', end: '7:00p'},
  {name: 'Ned Sample', start: '8:00a', end: '4:30p'},
  {name: 'Ola Sample', start: '2:30p', end: '11:00p'}]};`, ctx);
const out = vm.runInContext(`(() => {
  const mid = suDaypartTiming('foh', '2026-12-04', 4);
  return {
    leftAtHandoff: suHeldBy(mid, ['Vic Sample', 'Hal Sample']),
    leftAtLaterHandoff: suHeldBy(mid, ['Dom Sample', 'Cara Sample']),
    leftBeforeRelief: suHeldBy(mid, ['Liz Sample', 'Kya Sample']),
    worksOn: suHeldBy(mid, ['Jon Sample', 'Bea Sample']),
    leftJustBefore: suHeldBy(mid, ['Sam Sample', 'Bea Sample']),
    leavesMuchLater: suHeldBy(mid, ['Ned Sample', 'Ola Sample']),
    onePerson: suHeldBy(mid, ['Tia Sample']),
    notOnRoster: suHeldBy(mid, ['Nobody Here', 'Tia Sample']),
    noTiming: suHeldBy(null, ['Vic Sample', 'Hal Sample'])
  };
})()`, ctx);
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(NODE, 'needs Node.js')
class HandedOff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        res = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js')],
                             capture_output=True, text=True, check=True)
        cls.out = json.loads(res.stdout)

    def test_shift_ended_at_the_handoff_stays_taken(self):
        self.assertEqual(self.out['leftAtHandoff'], ['Vic Sample', 'Hal Sample'])
        self.assertEqual(self.out['leftAtLaterHandoff'], ['Dom Sample', 'Cara Sample'])
        self.assertEqual(self.out['leftBeforeRelief'], ['Liz Sample', 'Kya Sample'])
        self.assertEqual(self.out['leftJustBefore'], ['Sam Sample', 'Bea Sample'])

    def test_works_on_after_handing_off_is_free(self):
        self.assertEqual(self.out['worksOn'], ['Bea Sample'])
        # Hands off at 2:30, on till 4:30: two hours to work another spot.
        self.assertEqual(self.out['leavesMuchLater'], ['Ola Sample'])

    def test_simple_cases(self):
        self.assertEqual(self.out['onePerson'], ['Tia Sample'])
        self.assertEqual(self.out['notOnRoster'], ['Tia Sample'])
        self.assertEqual(self.out['noTiming'], ['Hal Sample'])

    def test_the_picker_uses_it(self):
        with open(os.path.join(ROOT, 'static', 'js', 'daypicker-and-positions.js'), encoding='utf-8') as f:
            src = f.read()
        self.assertIn('suHeldBy(heldTiming, names).forEach(n => takenElsewhere.add(n));', src)
        self.assertNotIn('takenElsewhere.add(names[names.length - 1])', src)


if __name__ == '__main__':
    unittest.main()
