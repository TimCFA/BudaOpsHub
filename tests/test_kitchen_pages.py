"""Food Safety and the Prep Board by side (Tim, Dec 17 2026: "restrict certain
team members from seeing things like the food safety walkthrough and prep
board ... but i don't want to remove those things from our BOH team members
pages"; he picked "the hub decides by side, with exceptions").

Team Leads and up, store devices and a signed-out device always have them; a
Team Member or Trainer has them unless the rosters say they work the front;
a person's own switch on Team and sign-in (`kitchenPages`) goes over that.
"""
import json
import os
import subprocess
import unittest

import app as appmod

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def rd(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class KitchenPages(unittest.TestCase):
    def test_the_rule(self):
        si = rd('static', 'js', 'sign-in.js')
        lead = si[si.index('function siTrainerOrUp(){'):si.index('// Timers: Team Leads and up')]
        kit = si[si.index('const SI_KITCHEN_VIEWS'):si.index('// ===== Role areas')]
        same = si[si.index('function siSamePerson('):si.index('function siAreas(')]
        prog = ("let launchManager = false, siIdentity = {}, kitchenPages = {}; const rnSame = () => false;"
                "const SIDES = {'ben cole': 'foh', 'kai lee': 'boh'}; function pfSideOf(n){ return SIDES[String(n).toLowerCase()] || ''; }"
                + lead + same + kit + """
const cases = [
  [false, {name: 'Ben Cole', role: 'member'}, {}],          // works the front
  [false, {name: 'Ben Cole', role: 'trainer'}, {}],
  [true, {name: 'Kai Lee', role: 'member'}, {}],            // works the kitchen
  [true, {name: 'New Person', role: 'member'}, {}],         // no shifts yet
  [true, {name: 'Ben Cole', role: 'member'}, {'Ben Cole': 'always'}],
  [false, {name: 'Kai Lee', role: 'member'}, {'Kai Lee': 'never'}],
  [true, {name: 'Ben Cole', role: 'lead'}, {'Ben Cole': 'never'}],   // leaders always
  [true, {name: 'Tim', role: 'director'}, {}],
  [true, {name: '', role: ''}, {}],                          // the kitchen iPad, signed out
  [true, {name: '', role: '', device: 'Counter iPad'}, {}],
  [true, {name: 'Ben Cole', role: 'member', device: 'Kitchen iPad'}, {}],
  [false, {name: 'ben  cole', role: 'member'}, {'Ben Cole': 'never', 'Kai Lee': 'always'}]];
console.log(JSON.stringify(cases.map(([want, id, picks]) => { siIdentity = id; kitchenPages = picks; return siKitchenPagesShown() === want; })));""")
        out = subprocess.run(['node', '-e', prog], capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(out.stdout), [True] * 12)

    def test_every_way_in_follows_it(self):
        self.assertIn("case 'foodsafety': case 'prepboard': return typeof siKitchenPagesShown !== 'function' || siKitchenPagesShown();",
                      rd('static', 'js', 'bottom-nav.js'))
        self.assertIn("if(['foodsafety', 'prepboard'].includes(view) && typeof siKitchenPagesShown === 'function' && !siKitchenPagesShown()) view = 'zonereset';",
                      rd('static', 'js', 'navigation.js'))
        self.assertIn("(['foodsafety', 'prepboard'].includes(l.view) && typeof siKitchenPagesShown === 'function' && !siKitchenPagesShown())",
                      rd('static', 'js', 'launch-mode.js'))

    def test_the_switch_is_saved_by_managers_only(self):
        self.assertIn('kitchenPages', appmod.MANAGER_ONLY_KEYS)
        self.assertIn('kitchenPages', appmod.STATE_SECTIONS['manager'])
        storage = rd('static', 'js', 'storage.js')
        self.assertIn("'positionLists', 'kitchenPages']", storage)
        self.assertIn('kitchenPages = (data.kitchenPages', storage)
        self.assertIn('let kitchenPages = {};', rd('static', 'js', 'state-and-utils.js'))

    def test_team_and_sign_in_has_the_switch(self):
        tl = rd('static', 'js', 'team-list.js')
        self.assertIn("TL_KITCHEN = [['', 'Automatic'], ['always', 'Always'], ['never', 'Never']]", tl)
        self.assertIn("['member', 'trainer'].includes(r.role)", tl)
        self.assertIn('${tlKitchenHtml(r, key)}', tl)
        self.assertIn("t.closest('[data-tl-kitchen]')", tl)


if __name__ == '__main__':
    unittest.main()
