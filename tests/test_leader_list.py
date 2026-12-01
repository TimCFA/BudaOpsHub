"""Who counts as a Team Lead on Set Ups (setup-leaders.js): the leader list
in Manage → Settings → Leaders, a HotSchedules Team Leader shift, or a
Levelset role of Team Lead. Names on the list are as Levelset spells them,
so they're matched like PEAs (name links, nicknames, "Last, First").

Run: python3 -m unittest discover tests   (needs Node.js; skipped without it)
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
const ctx = {};
vm.createContext(ctx);
const sl = js('setup-leaders.js'), pea = js('pea-ratings.js');
vm.runInContext(`let today = '2026-10-13'; let leaderRoster = null;
  let fohRoster = {'2026-10-13': [{name: 'Aurora Diaz', start: '6:00a', end: '2:00p'}, {name: 'Ben Cole', start: '6:00a', end: '2:00p', leader: true}, {name: 'Cy Park', start: '6:00a', end: '2:00p'}]}; let bohRoster = {};`, ctx);
// The real name matching (nicknames, "Last, First", name links).
// No Team Lead copy here (pea-ratings.js peaLead): the saved links are the ones read.
vm.runInContext('function peaAliasesShown(){ return peaNameAliases; }', ctx);
vm.runInContext(pea.slice(pea.indexOf('// ----- Matching Set Ups'), pea.indexOf('// ----- Name Matching card')), ctx);
vm.runInContext(grab(sl, 'suRosterEntryFor') + sl.slice(sl.indexOf('let suLeaderNamesCache'), sl.indexOf("// 'Team Lead' | 'Trainer' | null")) + grab(sl, 'suLeaderRole'), ctx);
const out = vm.runInContext(`(() => {
  const role = n => suLeaderRole('foh', '2026-10-13', n, {});
  const before = ['Aurora Diaz', 'Ben Cole', 'Cy Park'].map(role);
  leaderRoster = [{name: 'Diaz, Aurora', roles: []}];
  const after = ['Aurora Diaz', 'Ben Cole', 'Cy Park'].map(role);
  peaNameAliases = {[peaRosterKey('Cy Park')]: 'Cyrus Park'}; peaNameMatchCache.clear();
  leaderRoster.push({name: 'Cyrus Park', roles: []});
  const linked = role('Cy Park');
  peaMatchName('Dee Ray', ['Dee Ray', 'Zed Ames']);
  const sameLength = peaMatchName('Dee Ray', ['Ann Lee', 'Bo Fox']);   // a different list of the same length
  return {before, after, linked, sameLength};
})()`, ctx);
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(NODE, 'Node.js not installed')
class LeaderListTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        done = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js')], capture_output=True, text=True, check=True)
        cls.d = json.loads(done.stdout)

    def test_not_a_leader_until_listed(self):
        self.assertEqual(self.d['before'], [None, 'Team Lead', None])

    def test_listed_as_levelset_spells_it(self):
        # "Diaz, Aurora" on the list makes the roster's Aurora Diaz a Team Lead.
        self.assertEqual(self.d['after'], ['Team Lead', 'Team Lead', None])

    def test_name_link_used(self):
        self.assertEqual(self.d['linked'], 'Team Lead')

    def test_a_list_of_the_same_length_is_not_the_same_list(self):
        # The match cache keyed on the list's length: a Trainer on the PEA
        # names read as a Team Lead when the leaders' list had as many names.
        self.assertIsNone(self.d['sameLength'])


if __name__ == '__main__':
    unittest.main()
