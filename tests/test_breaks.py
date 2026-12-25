"""Roster breaks and timers (TIM-57): a break is kept per side, day and
person; breaks saved under the old name+day key move over; and timers count
on the server's clock, not each tablet's.

Run: python3 -m unittest discover tests   (needs Node.js; skipped without it)
"""
import json
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
NODE = shutil.which('node')

RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const js = f => fs.readFileSync(process.argv[1] + '/' + f, 'utf8');
const grab = (src, name) => src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}\\n'))[0];
const ctx = {};
vm.createContext(ctx);
vm.runInContext(`let today = '2026-10-11'; let currentPosSection = 'foh';
  let breakCountdowns = {}; let completedBreaks = {}; let serverClockOffset = 0;`, ctx);
const page = js('daypicker-and-positions.js'), store = js('storage.js');
vm.runInContext(grab(page, 'breakKeyFor') + grab(page, 'breakAdoptLegacy') + grab(store, 'serverNow') + grab(store, 'serverClockNote'), ctx);
const out = vm.runInContext(`(() => {
  const keys = [breakKeyFor('Sam Lee'), breakKeyFor('Sam Lee', '2026-10-10'), breakKeyFor('Sam Lee', '2026-10-10', 'boh')];
  completedBreaks[breakKeyFor('Sam Lee', '2026-10-10', 'boh')] = true;
  const fohSeesBoh = !!completedBreaks[breakKeyFor('Sam Lee', '2026-10-10')];

  breakCountdowns['Ana Ruiz2026-10-11'] = 123;
  completedBreaks['Bo Diaz2026-10-11'] = true;
  const moved = [breakAdoptLegacy('Ana Ruiz', '2026-10-11'), breakAdoptLegacy('Bo Diaz', '2026-10-11'), breakAdoptLegacy('Cy Park', '2026-10-11')];
  const adopted = {countdowns: {...breakCountdowns}, completed: {...completedBreaks}};

  // A tablet 90 s slow: the server said 100000 at the middle of a 2 s round trip.
  serverClockNote(100000, 8000, 10000);
  // The clock is pinned so serverNow() and Date.now() can't straddle a millisecond.
  const realNow = Date.now, pinned = realNow();
  Date.now = () => pinned;
  const offset = serverClockOffset, skewed = serverNow() - Date.now();
  Date.now = realNow;
  serverClockNote(undefined, 0, 0);
  return {keys, fohSeesBoh, moved, adopted, offset, skewed, kept: serverClockOffset};
})()`, ctx);
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(NODE, 'Node.js not installed')
class BreaksTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        done = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js')],
                              capture_output=True, text=True, check=True)
        cls.data = json.loads(done.stdout)

    def test_key_has_side_day_and_name(self):
        self.assertEqual(self.data['keys'], ['foh||2026-10-11||Sam Lee', 'foh||2026-10-10||Sam Lee', 'boh||2026-10-10||Sam Lee'])
        # A BOH Sam Lee's break isn't the FOH Sam Lee's.
        self.assertFalse(self.data['fohSeesBoh'])

    def test_old_breaks_move_to_the_new_key(self):
        self.assertEqual(self.data['moved'], [True, True, False])
        self.assertEqual(self.data['adopted']['countdowns'], {'foh||2026-10-11||Ana Ruiz': 123})
        self.assertEqual(self.data['adopted']['completed'], {
            'boh||2026-10-10||Sam Lee': True, 'foh||2026-10-11||Bo Diaz': True})

    def test_server_clock(self):
        self.assertEqual(self.data['offset'], 91000)
        self.assertEqual(self.data['skewed'], 91000)
        # A reply without the server's time leaves the offset alone.
        self.assertEqual(self.data['kept'], 91000)

    def test_a_tap_shows_before_the_save_answers(self):
        """Tim, Dec 24 2026: "they both lag quite a bit"."""
        with open(os.path.join(ROOT, 'static', 'js', 'daypicker-and-positions.js'), encoding='utf-8') as f:
            page = f.read()
        script = page[page.index('const breakData = '):page.index('// KNOW THE NUMBERS')] + r"""
          (async () => {
            const out = {};
            toggleBreak('Ana'); out.start = [...log]; log.length = 0;
            answer(); await 0; await 0; await 0; out.quiet = [...log];
            completeBreakNow('Ana'); out.done = [...log]; log.length = 0;
            posAssignments = {other: 'Bo'}; answer(); await 0; await 0; await 0; out.news = [...log];
            process.stdout.write(JSON.stringify(out));
          })();"""
        setup = r"""
          const window = globalThis, log = []; let answer;
          let breakCountdowns = {}, completedBreaks = {}, posAssignments = {}, fohRoster = {}, bohRoster = {};
          const BREAK_LEN = 30, serverNow = () => 0, breakKeyFor = n => n;
          const saveState = () => { log.push('save'); return new Promise(r => { answer = r; }); };
          const renderRoster = () => log.push('draw'), showToast = m => log.push(m), breakMotionFrom = n => n, breakMotionPlay = n => log.push('move ' + n), stateRerender = () => log.push('redraw');
        """
        out = json.loads(subprocess.run([NODE, '-e', setup + script], capture_output=True, text=True, check=True).stdout)
        self.assertEqual(out, {'start': ['save', 'draw', 'move Ana'], 'quiet': [], 'done': ['save', 'draw', 'move Ana', 'Break marked done'], 'news': ['redraw']})

    def test_the_motion_is_quick_and_only_where_wanted(self):
        """Tim, Dec 25 2026: "some kind of motion effect on break running"."""
        with open(os.path.join(ROOT, 'static', 'js', 'daypicker-and-positions.js'), encoding='utf-8') as f:
            page = f.read()
        body = page[page.index('function breakMotionFrom('):page.index('const breakData = ')]
        self.assertIn("matchMedia('(prefers-reduced-motion:no-preference)').matches", body)
        for ms in re.findall(r'\], (\d+)[,)]', body):
            self.assertLessEqual(int(ms), 500)
        # A redraw (a sync, the timer running out) never plays it.
        self.assertEqual(page.count('breakMotionPlay('), 2)
        self.assertIn("breakSave('Break time is up')", page)
        # The ring is the hub's own, and empties as the timer runs.
        self.assertIn('hub-ring is-on-navy su-break-ring', page)
        self.assertIn("ring.style.setProperty('--p', breakPct(", page)


if __name__ == '__main__':
    unittest.main()
