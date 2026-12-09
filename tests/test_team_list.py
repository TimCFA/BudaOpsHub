"""Manage → Directors: one team list (Tim, Oct 23 2026) in place of the
Directors and Leaders lists: the directors and the Managing Partner, then
everyone on the clock-in PIN list with their role (which is their sign-in
role), and each Team Lead's focus. The hub's leader list follows the Team
Lead role; where they disagree, one tap makes them match. The PEA material
moved to its own Manage → Levelset section.

Run: python3 -m unittest discover tests
Names are made up.
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(process.argv[1] + '/static/js/team-list.js', 'utf8');
const ctx = {document: {addEventListener(){}}, dirList: () => ctx.directors,
  directors: [{name: 'Dee Rector', title: 'Director'}, {name: 'Pat Partner', title: 'Managing Partner'}],
  hcData: {team: [{name: 'Ana Lead', role: 'lead'}, {name: 'Ben Member', role: 'member'}, {name: 'Cy Trainer', role: 'trainer'},
                  {name: 'Dee Rector', role: 'admin'}, {name: 'Eve Admin', role: 'admin'}, {name: 'Fay New Lead', role: 'lead'}]},
  leaderRoster: [{name: 'Ana Lead', roles: ['Stewardship']}, {name: 'Ben Member', roles: []}, {name: 'Gus Levelset', roles: ['Talent Leader']}]};
vm.createContext(ctx);
vm.runInContext(src, ctx);
vm.runInContext(`
  const p = tlPeople();
  const m = tlMismatch(p.rows);
  globalThis.out = {loaded: p.loaded, rows: p.rows.map(r => [r.kind, r.name, r.role]),
    missing: m.missing.map(r => r.name), extra: m.extra.map(r => r.name)};
`, ctx);
process.stdout.write(JSON.stringify(ctx.out));
"""


class TeamList(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(subprocess.run(['node', '-e', RUNNER, ROOT], capture_output=True, text=True, check=True).stdout)

    def test_everyone_once_in_role_order(self):
        self.assertEqual(self.d['rows'], [
            ['director', 'Dee Rector', 'director'],          # a director on the PIN list too shows once, as a director
            ['director', 'Pat Partner', 'mp'],
            ['pin', 'Eve Admin', 'admin'],
            ['pin', 'Ana Lead', 'lead'],
            ['pin', 'Ben Member', 'lead'],                   # on the leader list: signs in as a Team Lead (Oct 27 2026)
            ['pin', 'Fay New Lead', 'lead'],
            ['leader', 'Gus Levelset', 'lead'],               # on the leader list, not the PIN list: kept, marked
            ['pin', 'Cy Trainer', 'trainer']])

    def test_where_the_leader_list_and_the_roles_disagree(self):
        # A Team Lead on the PIN list not yet counted as a leader. Someone on
        # the leader list is a Team Lead, so there's no "extra" any more.
        self.assertEqual(self.d['missing'], ['Fay New Lead'])
        self.assertEqual(self.d['extra'], [])


class Wiring(unittest.TestCase):
    PAGE = read('cfa-buda-ops-hub-complete.html')

    def test_one_list_in_directors_the_pea_material_in_levelset(self):
        directors = self.PAGE[self.PAGE.index('data-manage-tab="directors"'):self.PAGE.index('data-manage-tab="levelset"')]
        levelset = self.PAGE[self.PAGE.index('data-manage-tab="levelset"'):self.PAGE.index('data-manage-tab="uploads"')]
        self.assertEqual(re.findall(r'<h3>([^<]+)</h3>', directors), ['Team list', 'Accounts', 'Require sign-in'])   # Our Team is the people page (Nov 24 2026); sign-in joined Dec 3 2026
        self.assertEqual(re.findall(r'<h3>([^<]+)</h3>', levelset), ['PEA goals', 'No PEA ratings yet', 'Saved PEA Ratings', 'All-Green Tracker', 'Coverage Check',
                                                                     'Position Strength Map', 'Name Matching (HotSchedules ↔ Levelset)'])
        self.assertNotIn('directorsManageRoot', self.PAGE)
        self.assertNotIn('leadersManageRoot', self.PAGE)

    def test_a_role_saves_to_the_pin_list_and_the_leader_list(self):
        js = read('static', 'js', 'team-list.js')
        self.assertIn("fetch(`${API_BASE}/api/team/role`", js)
        self.assertIn("if(role === 'lead' && !entry){ ldEnsureOwn(); leaderRoster.push({name: r.name, roles: []}); tlAfterLeaders(); }", js)
        self.assertIn("else if(role !== 'lead' && entry){ leaderRoster = tlLeaders().filter(x => x !== entry); tlAfterLeaders(); }", js)


QUIET = r"""
const fs = require('fs'), vm = require('vm');
const src = fs.readFileSync(process.argv[1] + '/static/js/team-list.js', 'utf8');
const ctx = {document: {addEventListener(){}}, dirList: () => [], today: '2026-12-08',
  hcData: {team: [{name: 'Ana Here', role: 'member'}, {name: 'Ben Gone', role: 'member'}, {name: 'Cy Leaving', role: 'trainer'},
                  {name: 'Dot Office', role: 'admin'}, {name: 'Eli Old', role: 'lead'}],
           departed: [{name: 'Cy Leaving', lastDay: '2026-12-12'}]},
  leaderRoster: [{name: 'Eli Old', roles: []}],
  fohRoster: {'2026-12-07': [{name: 'Ana Here'}], '2026-11-10': [{name: 'Eli Old'}]}, bohRoster: {}, truckShifts: {}};
vm.createContext(ctx);
vm.runInContext(src, ctx);
vm.runInContext(`
  const s = tlLastShifts();
  const rows = tlPeople().rows;
  globalThis.out = {quiet: rows.filter(r => tlQuiet(r, s)).map(r => r.name), leaving: tlLeaving('Cy Leaving'),
    initials: [tlInitials('Ana Maria Diaz'), tlInitials('Dulce (Vale) Garza'), tlInitials('')]};
  fohRoster = {'2026-10-01': [{name: 'Ana Here'}]};
  globalThis.out.stale = tlLastShifts() === null;
`, ctx);
process.stdout.write(JSON.stringify(ctx.out));
"""


class TheLook(unittest.TestCase):
    """Dec 8 2026 (Tim: "Updating the UI on the team member level and sign
    in"; "some team members still listed who aren't on the team anymore"):
    rows with initials, the role as buttons that ask first, Left the team,
    and who has had no shift in two weeks marked."""

    @classmethod
    def setUpClass(cls):
        cls.d = json.loads(subprocess.run(['node', '-e', QUIET, ROOT], capture_output=True, text=True, check=True).stdout)
        cls.js = read('static', 'js', 'team-list.js')

    def test_no_shift_in_two_weeks_is_worth_a_look(self):
        # Ben has no shift, Eli's last was a month ago. Cy gave notice (a
        # last day, not a question); the Admin Team aren't on the floor.
        self.assertEqual(sorted(self.d['quiet']), ['Ben Gone', 'Eli Old'])
        self.assertEqual(self.d['leaving'], '2026-12-12')

    def test_no_recent_rosters_no_flag(self):
        self.assertTrue(self.d['stale'])

    def test_initials(self):
        self.assertEqual(self.d['initials'], ['AD', 'DG', '+'])

    def test_no_drop_down_and_a_role_asks_first(self):
        self.assertNotIn('<select', self.js)
        self.assertIn("tlAsk = {key: pick.dataset.tlKey, kind: 'role', role: pick.dataset.tlPick};", self.js)
        self.assertIn('data-tl-yes', self.js)
        # Taking someone off asks in the row, never the browser's confirm().
        self.assertNotIn('confirm(', self.js)
        self.assertIn("tlAsk = {key: rm.dataset.tlRemove, kind: 'remove'};", self.js)

    def test_left_the_team_goes_to_the_departure_log(self):
        self.assertIn('data-tl-left', self.js)
        self.assertIn("hcForm = {type: '', rehire: 'unsure', name, role: team ? team.role : '', roleKnown: !!team};", self.js)
        self.assertIn("launchShowTab('headcount')", self.js)

    def test_the_switch_and_devices(self):
        si = read('static', 'js', 'sign-in.js')
        self.assertIn('class="si-toggle" role="switch" data-si-require', si)
        self.assertIn('class="si-dev-del" data-si-device-del', si)


if __name__ == '__main__':
    unittest.main()
