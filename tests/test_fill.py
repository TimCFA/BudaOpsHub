"""Set Ups' Fill against the rules (Tim, Nov 30 2026: "It doesn't quite follow
the criteria perfectly yet ... call-ins, people arriving late"). Runs the real
fillEmptySlots in node (tests/fill_runner.js) on made-up Lunch shifts."""
import json
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LUNCH = 'Lunch (10:30-1:00)'


def p(name, start='10:00 AM', end='3:00 PM', role=None, **pea):
    out = {'name': name, 'start': start, 'end': end}
    if role:
        out['role'] = role
    if pea:
        out['pea'] = pea
    return out


CREW = [
    p('Tara Lead', end='4:00 PM', role='Team Lead'),
    p('Lou Lead', end='12:00 PM', role='Team Lead'),        # leaves at noon
    p('Tess Trainer', end='4:00 PM', role='Trainer'),
    p('Troy Trainer', end='4:00 PM', role='Trainer'),
    p('Ana Diaz', iPOS=3), p('Ben Carter', Bagging=3), p('Cara Lopez'), p('Dan Reyes', Host=1.5),
    p('Eli Brooks', start='11:45 AM', end='5:00 PM'),        # takes over from Lou
    p('Faith Kim'), p('Gabe Ortiz'), p('Hana Patel'),
]


def run(*cases):
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'fill_runner.js')], input=json.dumps({'cases': list(cases)}),
                         capture_output=True, text=True, check=True)
    res = json.loads(out.stdout)
    for r in res:
        assert 'failed' not in r, r
    return res


def by_slot(r):
    return {x['slot']: x for x in r['proposals']}


class FillRules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.morning = run({'now': '2026-11-30T09:00:00', 'dp': LUNCH, 'people': CREW, 'placed': {'Lead Captain': 'Tara Lead'}})[0]

    def test_a_captain_spot_never_passes_to_a_team_member(self):
        """A Team Lead leaving at noon used to captain iPOS and hand it to a
        Team Member; a Trainer here all Lunch takes it now."""
        cap = by_slot(self.morning)['iPOS 1 (Captain)']
        self.assertNotIn('/', cap['name'])
        self.assertIn(cap['name'], ('Tess Trainer', 'Troy Trainer'))

    def test_no_skipping_never_moves_a_leader_placement(self):
        """Filling a gap moved the lowest placement up, whoever it was: the
        Lead Captain landed outside on OMD."""
        props = self.morning['proposals']
        home = next(x for x in props if x['why'].startswith('Lead Captain’s working spot'))
        self.assertIn(home['slot'], ('Runner', 'Drinks 3', 'FC Bagger'))
        self.assertEqual(home['slot'], 'FC Bagger')             # the nearest past the headcount
        for x in props:
            if 'moved up' in x['why']:
                self.assertNotIn(x['name'], ('Tara Lead', 'Tess Trainer', 'Troy Trainer'))
        self.assertTrue(any('because the Lead Captain works FC Bagger' in n for n in self.morning['notes']))

    def test_fill_never_picks_the_lead_captain(self):
        """The server names who leads (daypart_leads.py); Fill says so when
        nobody does and never proposes one."""
        r = run({'now': '2026-11-30T09:00:00', 'dp': LUNCH, 'people': CREW})[0]
        self.assertNotIn('Lead Captain', by_slot(r))
        self.assertTrue(any(n.startswith('Nobody leads this daypart yet.') for n in r['notes']))

    def test_a_call_ins_spot_is_refilled(self):
        crew = CREW[:4] + CREW[4:9]
        r = run({'now': '2026-11-30T09:00:00', 'dp': LUNCH, 'people': crew, 'offNames': ['Cara Lopez'],
                 'placed': {'iPOS 1 (Captain)': 'Tess Trainer', 'iPOS 2 LANE 1': 'Cara Lopez'}})[0]
        spot = by_slot(r)['iPOS 2 LANE 1']
        self.assertEqual(spot['expect'], 'Cara Lopez')           # applies only if she's still in it
        self.assertIn('in for Cara (off today)', spot['why'])
        self.assertNotIn('Cara Lopez', [x['name'] for x in r['proposals']])

    def test_during_service_it_plans_from_now(self):
        crew = [p('Tara Lead', end='4:00 PM', role='Team Lead'), p('Tess Trainer', end='4:00 PM', role='Trainer'),
                p('Ana Diaz'), p('Ben Carter', end='12:00 PM'), p('Faith Kim'), p('Gabe Ortiz', start='11:45 AM', end='5:00 PM'),
                p('Hana Patel', start='12:30 PM', end='5:00 PM')]
        live, before = run({'now': '2026-11-30T12:15:00', 'dp': LUNCH, 'people': crew},
                           {'now': '2026-11-30T09:00:00', 'dp': LUNCH, 'people': crew})
        names = ' '.join(x['name'] for x in live['proposals'])
        self.assertNotIn('Ben Carter', names)                    # gone at noon
        self.assertNotIn('Hana Patel', names)                    # in Lunch only its last half hour (Tim, Dec 4 2026)
        self.assertIn('Gabe Ortiz', names)
        gabe = next(x for x in live['proposals'] if 'Gabe' in x['name'])
        self.assertEqual(gabe['name'], 'Gabe Ortiz')             # no handoff from someone already gone
        self.assertTrue(any(n.startswith('Planned from 12:15') for n in live['notes']))
        # Before Lunch starts, the schedule as it stands: Ben hands to Gabe.
        self.assertIn('Ben Carter/Gabe Ortiz', [x['name'] for x in before['proposals']])
        self.assertFalse(any(n.startswith('Planned from') for n in before['notes']))


if __name__ == '__main__':
    unittest.main()
