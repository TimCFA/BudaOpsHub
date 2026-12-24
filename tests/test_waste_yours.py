"""Whose waste the tiles show, and Put back (Tim, Dec 23 2026: a new hire took
off what others had logged, thinking the counts were their own). Your own on
your own phone, everyone's on a shared device; what comes off is kept for a
Team Lead to put back, still signed by whoever logged it. Names are made up.

Run: python3 -m unittest discover tests   (needs Node.js; skipped without it)
"""
import json
import os
import shutil
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..')
NODE = shutil.which('node')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const ctx = {document: {getElementById: id => id === 'hdrWaste' ? {addEventListener(){}} : null, addEventListener(){}}, setInterval(){}, console,
  toLocalISODate: d => d.toISOString().slice(0, 10),
  isoAddDays: (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10)};
vm.createContext(ctx);
const src = ['waste-catalog.js', 'waste-log.js'].map(f => fs.readFileSync(process.argv[1] + '/' + f, 'utf8')).join('\n');
vm.runInContext(`var products = [], entries = [], wasteRemoved = [], today = '2026-12-22', currentSection = 'foh', siIdentity = {};
  var siLeadOrUp = () => ['lead', 'admin', 'director', 'manager'].includes(siIdentity.role);\n` + src, ctx);
const out = vm.runInContext(`(() => {
  const item = {id: 'filet', name: 'Filet', unit: 'pc', cost: 2}, old = Date.now() - 3 * 36e5;
  const as = (name, role, device) => { siIdentity = {name, role, device: device || ''}; wasteEveryone = false; };
  const log = () => { entries = [
      {id: 'a', ts: old, day: today, prodId: 'filet', name: 'Filet', qty: 4, unit: 'pc', unitCost: 2, cost: 8, who: 'Avery Test', section: 'foh'},
      {id: 'k', ts: old + 1, day: today, prodId: 'filet', name: 'Filet', qty: 3, unit: 'pc', unitCost: 2, cost: 6, who: 'Kitchen iPad', section: 'foh'}];
    wasteRemoved = []; };
  const n = () => wasteTodayCounts('foh').filet || 0, r = {};
  log();
  as('Jordan Test', 'member'); r.newHire = n();
  wasteRemove(item, 7, 'Jordan Test'); r.newHireTookOff = entries.map(e => e.qty); r.total = wasteTodayTotal('foh');
  wasteAdd(item, 1, 'Jordan Test'); r.own = n(); wasteRemove(item, 5, 'Jordan Test'); r.ownBack = [n(), entries.length, wasteRemoved.length];
  as('avery  test', 'trainer'); r.avery = n();
  as('', '', 'Counter iPad'); r.ipad = n();
  as('Jordan Test', 'member', 'Counter iPad'); r.signedInOnIpad = n();
  as('', ''); r.nobody = n();
  as('Director', ''); r.managerPin = n();
  as('Morgan Test', 'lead'); r.lead = n(); wasteEveryone = true; r.leadAll = n();
  as('Jordan Test', 'member'); wasteEveryone = true; r.memberCant = n();
  as('', '', 'Counter iPad');
  const before = JSON.stringify(entries);
  wasteRemove(item, 1, 'Counter iPad'); wasteRemove(item, 5, 'Counter iPad');
  r.left = entries.map(e => [e.id, e.qty, e.cost]);
  r.kept = wasteRemoved.map(x => [x.eid, x.from, x.by, x.qty]);
  wasteRemoved.slice().forEach(x => wastePutBack(x.id));
  r.same = JSON.stringify(entries) === before; r.none = wasteRemoved.length;
  return r;
})()`, ctx);
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(NODE, 'Node.js not installed')
class WhoseWaste(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        done = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js')], capture_output=True, text=True)
        assert done.returncode == 0, done.stderr
        cls.r = json.loads(done.stdout)

    def test_your_own_phone_shows_and_takes_off_only_yours(self):
        r = self.r
        self.assertEqual(r['newHire'], 0)
        self.assertEqual([r['newHireTookOff'], r['total']], [[4, 3], 14])   # nobody else's touched, the store's total whole
        self.assertEqual([r['own'], r['ownBack']], [1, [0, 2, 0]])          # their own mis-tap comes off, no record
        self.assertEqual(r['avery'], 4)

    def test_a_shared_device_shows_everyones(self):
        r = self.r
        self.assertEqual([r['ipad'], r['signedInOnIpad'], r['nobody'], r['managerPin']], [7, 7, 7, 7])

    def test_a_leader_can_switch_to_everyones(self):
        self.assertEqual([self.r['lead'], self.r['leadAll'], self.r['memberCant']], [0, 7, 0])

    def test_what_came_off_is_kept_and_goes_back_as_it_was(self):
        r = self.r
        self.assertEqual(r['left'], [['a', 1, 2]])
        self.assertEqual(r['kept'], [['k', 'Kitchen iPad', 'Counter iPad', 3], ['a', 'Avery Test', 'Counter iPad', 3]])
        self.assertTrue(r['same'])
        self.assertEqual(r['none'], 0)


class PutBackKeepsWhoLoggedIt(unittest.TestCase):
    def add(self, current, who):
        ops = [{'o': 'arr', 'p': ['entries'], 'add': [{'v': {'id': 'w1', 'who': who, 'qty': 2}, 'n': 1, 'i': 0}]}]
        return appmod._stamp_ops(ops, current, 'Morgan Test')[0]['add'][0]['v']['who']

    def test_signed_by_whoever_logged_it(self):
        off = {'entries': [], 'wasteRemoved': [{'id': 'o1', 'eid': 'w1', 'from': 'Avery Test', 'by': 'Jordan Test'}]}
        self.assertEqual(self.add(off, 'Avery Test'), 'Avery Test')
        # The same save sent again, after the first went through.
        self.assertEqual(self.add({'entries': [{'id': 'w1', 'who': 'Avery Test'}]}, 'Avery Test'), 'Avery Test')

    def test_nobody_signs_as_someone_else(self):
        off = {'entries': [], 'wasteRemoved': [{'id': 'o1', 'eid': 'w1', 'from': 'Avery Test'}]}
        self.assertEqual(self.add(off, 'Riley Test'), 'Morgan Test')
        self.assertEqual(self.add({'entries': []}, 'Avery Test'), 'Morgan Test')

    def test_the_record_is_signed_by_who_took_it_off(self):
        ops = [{'o': 'arr', 'p': ['wasteRemoved'], 'add': [{'v': {'id': 'o1', 'by': 'X', 'from': 'Avery Test'}, 'n': 1, 'i': 0}]}]
        v = appmod._stamp_ops(ops, {}, 'Jordan Test')[0]['add'][0]['v']
        self.assertEqual([v['by'], v['from']], ['Jordan Test', 'Avery Test'])


class Wiring(unittest.TestCase):
    def test_saved_and_loaded(self):
        self.assertIn('wasteRemoved', appmod.STATE_SECTIONS['waste'])
        self.assertIn("wasteRemoved = Array.isArray(data.wasteRemoved)", read('static', 'js', 'storage.js'))
        self.assertIn('wasteSyncPerson()', read('static', 'js', 'sign-in.js'))


if __name__ == '__main__':
    unittest.main()
