"""The kitchen iPad (Tim, Oct 23 2026): a signed-out iPad switches its Right
Now card between Front and Back, remembered on the iPad; the Back card is
the kitchen's, in Spanish too: what's still to prep, the breaks left (the
morning shifts' until 2 PM, then the afternoon's), Food Safety, and the
kitchen's waste with its most-wasted item. Set Ups and Waste open on the
iPad's side.

Run: python3 -m unittest discover tests
Names are made up.
"""
import json
import os
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(process.argv[1] + '/static/js/right-now.js', 'utf8');
const fn = name => src.match(new RegExp('function ' + name + '\\([\\s\\S]*?\\n}\\n'))[0];
const store = {};
const ctx = {today: '2026-10-23', completedBreaks: {}, localStorage: {getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = v; }},
  breakKeyFor: (name, day, side) => `${side}||${day}||${name}`,
  breakPlanFor: () => ({breaks: [
    {name: 'Ana Test', from: 330, to: 840, start: 600}, {name: 'Ben Test', from: 360, to: 840, start: 630}, {name: 'Cy Test', from: 600, to: 1110, start: 780},
    {name: 'Fay Test', from: 660, to: 1230, start: 945},
    {name: 'Dee Test', from: 840, to: 1350, start: 1080}, {name: 'Eli Test', from: 900, to: 1350, start: 1140}]}),
  pbForecast: () => ({stats: [{name: 'Cobb Salad', buildTo: 20}, {name: 'Wrap', buildTo: 10}, {name: 'Parfait', buildTo: 0}]}),
  pbMade: (iso, item) => ({'Cobb Salad': 15, 'Wrap': 10}[item] || 0)};
vm.createContext(ctx);
vm.runInContext(`const RN_SIDE_KEY = 'cfaBudaSide'; const RN_PM_FROM = 14 * 60;` + fn('rnDeviceSide') + fn('rnBreaksLeft') + fn('rnPrepLeft'), ctx);
vm.runInContext(`
  const out = {};
  out.sideDefault = rnDeviceSide();
  localStorage.setItem('cfaBudaSide', 'boh'); out.sideSet = rnDeviceSide();
  completedBreaks['boh||2026-10-23||Ana Test'] = true;
  const am = rnBreaksLeft('boh', 11 * 60), pm = rnBreaksLeft('boh', 14 * 60 + 5);
  out.am = {pm: am.pm, total: am.total, left: am.left.map(b => b.name)};
  out.pm = {pm: pm.pm, total: pm.total, left: pm.left.map(b => b.name)};
  out.prep = rnPrepLeft();
  globalThis.out = out;
`, ctx);
// Who the saved side is for: the device, not someone signed in by name.
vm.runInContext(`let viewer = {role: 'none', name: ''}, on = [];
  function rnViewer(){ return viewer; } function rnOnRoster(){ return on.map(side => ({side})); }` + fn('rnOpeningSide') + `
  const as = (v, sides) => { viewer = v; on = sides; return rnOpeningSide(); };
  out.opening = {   // the device still says 'boh' from above
    signedOut: as({role: 'none', name: ''}, []),
    sharedPin: as({role: 'manager', name: ''}, []),
    director: as({role: 'director', name: 'Tim Test'}, []),
    frontMember: as({role: 'member', name: 'Ana Test'}, ['foh']),
    kitchenMember: as({role: 'member', name: 'Ben Test'}, ['boh']),
    both: as({role: 'lead', name: 'Cy Test'}, ['boh', 'foh'])};
`, ctx);
process.stdout.write(JSON.stringify(ctx.out));
"""


class KitchenCard(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(subprocess.run(['node', '-e', RUNNER, ROOT], capture_output=True, text=True, check=True).stdout)

    def test_someone_signed_in_opens_on_their_own_side(self):
        # Tim, Dec 1 2026: his phone had kept Back from the signed-out card and Set Ups opened on BOH.
        self.assertEqual(self.d['opening'], {'signedOut': 'boh', 'sharedPin': 'boh', 'director': 'foh',
                                             'frontMember': 'foh', 'kitchenMember': 'boh', 'both': 'foh'})
        rn = open(os.path.join(ROOT, 'static', 'js', 'right-now.js'), encoding='utf-8').read()
        self.assertIn('const side = rnOpeningSide();', rn)
        self.assertIn('rnApplySideOnChange(v);', rn)   # again when who's signed in changes

    def test_the_ipad_remembers_its_side(self):
        self.assertEqual((self.d['sideDefault'], self.d['sideSet']), ('foh', 'boh'))

    def test_morning_breaks_until_2_then_the_afternoons(self):
        # Before 2 PM: the shifts starting before 2, one already taken.
        self.assertEqual(self.d['am'], {'pm': False, 'total': 4, 'left': ['Ben Test', 'Cy Test', 'Fay Test']})
        # From 2 PM: the shifts starting at 2 or later, plus what's still owed
        # from earlier shifts (Tim, Nov 23 2026: Home has to match the breaks
        # roster): Fay's mid shift has its break at 3:45, and Cy, still on,
        # hasn't taken the 1:00 one. Ben went home at 2, so his drops off.
        self.assertEqual(self.d['pm'], {'pm': True, 'total': 4, 'left': ['Cy Test', 'Fay Test', 'Dee Test', 'Eli Test']})

    def test_whats_still_to_prep(self):
        # Cobb 5 to go; the wrap is made; an item with nothing to build doesn't count.
        self.assertEqual(self.d['prep'], {'left': [{'name': 'Cobb Salad', 'left': 5}], 'units': 5})


class Wiring(unittest.TestCase):
    def test_the_card_and_switch(self):
        rn = read('static', 'js', 'right-now.js')
        self.assertIn("if(rnDeviceSide() === 'boh') return rnKitchenCard(day);", rn)
        self.assertIn("${card.sideSwitch ? rnSideSwitchHtml() : ''}", rn)
        self.assertIn("return {side: 'boh', first, rows, team: true, title: '', sideSwitch: true};", rn)   # Spanish shows on it; its banner since Dec 8 2026
        self.assertIn("stateLoaded.then(rnApplyDeviceSide)", rn)
        self.assertIn("['#posToggle', '#logToggle']", rn)

    def test_its_spanish_is_in_the_glossary(self):
        es = read('static', 'js', 'spanish.js')
        for phrase in ('Still to prep', 'All prep made today', 'AM breaks left', 'PM breaks left', 'Next break', 'Kitchen waste today', 'Most wasted', 'Front', 'Back'):
            self.assertIn(f"  '{phrase}':", es)


if __name__ == '__main__':
    unittest.main()
