"""Set Ups, the view for each role (Tim, Dec 24 2026: "a beautiful, sharp, easy
to read setup view", with "some distinction ... between a team lead view and a
trainer view and a team member view"; he picked "Yes, build it" on the
mock-ups). One page, the same zone cards for everyone, in three depths
(static/js/setups-view.js). The page's own logic runs in node beside the hub's
real scripts (tests/setups_view_runner.js).

Run: python3 -m unittest discover tests
Names are made up.
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAY = '2026-12-05'
LUNCH, TRANSITION = 2, 3
L, T = f'foh||{DAY}||Lunch (10:30-1:00)||', f'foh||{DAY}||Transition (1:00-2:00)||'


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


def who(name, start, end, **more):
    return {'name': name, 'start': start, 'end': end, **more}


FOH = [
    who('Lee Park', '6:00a', '2:00p', leader=True),
    who('Ana Ruiz', '6:00a', '2:00p'),
    who('Ben Cole', '9:00a', '5:00p'),
    who('Cam Diaz', '6:00a', '1:00p'),
    who('Dee Fox', '6:00a', '12:00p'),
    who('Eli Gray', '9:00a', '5:00p'),
    who('Fay Hart', '9:00a', '5:00p', training=True),
    who('Gus Ito', '1:00p', '9:00p'),
    who('Hal Jung', '9:00a', '5:00p'),
]
SPOTS = {
    L + 'Lead Captain': 'Lee Park',
    L + 'iPOS 1 (Captain)': 'Ana Ruiz',
    L + 'iPOS 2 LANE 1': 'Ben Cole',
    L + 'iPOS 3 LANE 2': 'Cam Diaz',
    L + 'iPOS 4 LANE 1': 'Dee Fox',
    L + 'Drinks 1': 'Fay Hart',
    T + 'Lead Captain': 'Lee Park',
    T + 'iPOS 1 (Captain)': 'Gus Ito',
    T + 'Drinks 1': 'Ana Ruiz',
    T + 'OMD 1': 'Fay Hart',
}
STATE = {'foh': {DAY: FOH}, 'spots': SPOTS, 'pairs': {f'foh||{DAY}||fay hart': 'Eli Gray'},
         'scores': {'Ben Cole': {'iPOS': 2.9, 'Drinks': 2.1}, 'Hal Jung': {'iPOS': 2.4}, 'Ana Ruiz': {'iPOS': 2.8}, 'Cam Diaz': {'iPOS': 1.9}}}
LEAD, TRAINER, MEMBER, NOBODY = ({'name': 'Lee Park', 'role': 'lead'}, {'name': 'Eli Gray', 'role': 'trainer'}, {'name': 'Ana Ruiz', 'role': 'member'}, {})


def go(run, person=LEAD, now='12:20', state=None, **more):
    """One answer an expression, from the page's own code."""
    given = {'now': f'{DAY}T{now}', 'who': person, 'state': {**STATE, **(state or {})}, 'run': run if isinstance(run, list) else [run], **more}
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'setups_view_runner.js')], input=json.dumps(given), capture_output=True, text=True)
    if out.returncode:
        raise AssertionError(out.stderr[-1500:])
    got = json.loads(out.stdout)
    return got if isinstance(run, list) else got[0]


def words(html):
    """What the front of the house reads: the Spanish is there and hidden (spanish.js esSyncSides)."""
    html = re.sub(r'<span class="es[ "][^>]*>.*?</span>', '', html)
    return re.sub(r'\s+([,.:])', r'\1', re.sub(r'\s+', ' ', re.sub(r'<svg.*?</svg>|<[^>]+>', ' ', html))).strip()


PAGE = f"svBoardHtml('foh', '{DAY}')"
LINES = f"svDay('foh', '{DAY}', {LUNCH}).rows.filter(r => r.names.length).map(r => {{ const l = svLine('foh', '{DAY}', {LUNCH}, r); return [r.label, l && l.en, l && l.cls]; }})"


class TheThreeDepths(unittest.TestCase):
    """The same floor for everyone; what sits over and under it is the role's."""

    def test_who_gets_which(self):
        for person, role in ((LEAD, 'lead'), ({'name': 'Dana Reyes', 'role': 'director'}, 'lead'), (TRAINER, 'trainer'), (MEMBER, 'member'), (NOBODY, 'none')):
            self.assertEqual(go('svRole()', person), role)

    def test_a_team_member_sees_their_spot_and_a_clean_floor(self):
        html, text = go([PAGE, f"svOwnHtml('{DAY}')"], MEMBER)
        self.assertIn('sv-own', html)
        self.assertRegex(words(text), r'^You’re on iPOS 1 1:00 Drinks 1 2:00 Go home With you in iPOS: Ben and Cam$')      # Dee left at 12:00
        self.assertEqual(html.count('is-you'), 1)
        self.assertIn('is-mine', html)
        for not_theirs in ('data-sv-spot', 'data-sv-change', 'data-sv-who', 'is-bad', 'sv-cnt', 'su-tier-dot', 'dl-row', 'to place', 'then '):
            self.assertNotIn(not_theirs, html, not_theirs)

    def test_before_a_shift_and_a_day_off(self):
        self.assertRegex(words(go(f"svOwnHtml('{DAY}')", {'name': 'Gus Ito', 'role': 'member'})), r'^You start at 1:00 iPOS 1 2:00 No spot yet 9:00 Go home')
        self.assertEqual(go(f"svOwnHtml('{DAY}')", {'name': 'Zoe Lane', 'role': 'member'}), '')
        self.assertEqual(go(f"svOwnHtml('{DAY}')", MEMBER, now='14:10'), '')

    def test_a_trainer_sees_their_trainee_and_what_is_next_to_read_only(self):
        html, own = go([PAGE, f"svOwnHtml('{DAY}')"], TRAINER)
        self.assertRegex(words(own), r'^You’re with Fay Drinks 1 ')
        self.assertIn('Fay + Eli', html)
        self.assertIn('then Drinks 1', html)
        self.assertIn('data-sv-change', html)
        self.assertNotIn('sv-cnt', html)
        sheets = go(["suSheet = {kind: 'svSpot', slot: 'iPOS 1 (Captain)'}, svSheetHtml('foh', '%s', 2)" % DAY, "suSheet = {kind: 'svChange'}, svSheetHtml('foh', '%s', 2)" % DAY], TRAINER)
        for sheet in sheets:
            for button in ('data-sv-do', 'data-sv-pick', 'data-sv-off', 'data-sv-trade', 'data-su-note'):
                self.assertNotIn(button, sheet)
        self.assertIn('If Ana has to step away', words(sheets[0]))
        self.assertIn('2.9 on iPOS', words(sheets[0]))

    def test_a_team_lead_sees_what_is_left_and_can_fix_it(self):
        html = go(PAGE)
        self.assertIn('data-sv-change', html)
        self.assertRegex(words(html), r'1:00 change, in 40 min 3 move, 1 goes home, 1 comes on')
        self.assertIn('sv-left is-bad', html)
        self.assertIn('data-sv-do="put"', go(f"suSheet = {{kind: 'svSpot', slot: 'iPOS 1 (Captain)'}}, svSheetHtml('foh', '{DAY}', 2)"))
        self.assertNotIn('sv-own', html)

    def test_a_device_nobody_signed_in_on_has_the_floor_alone(self):
        html = go(PAGE, NOBODY)
        self.assertIn('sv-floor', html)
        for not_theirs in ('sv-own', 'data-sv-', 'is-bad', 'is-you', 'sv-cnt'):
            self.assertNotIn(not_theirs, html, not_theirs)

    def test_build_is_the_leaders_and_a_computer_starts_there(self):
        self.assertEqual(go(['svOn()', "svSetBuild(true), svOn()", "svArrive(), svOn()"]), [True, False, True])       # a phone comes back to the view
        self.assertFalse(go('svOn()', touch=False))
        self.assertEqual(go(["svSetBuild(false), svOn()", "svArrive(), svOn()"], touch=False), [True, True])           # a computer keeps the last pick
        for person in (TRAINER, MEMBER, NOBODY):
            self.assertTrue(go('svOn()', person, touch=False))
            self.assertNotIn('data-sv-build', go(f"svStatusHtml('{DAY}')", person))
        self.assertIn('data-sv-build', go(f"svStatusHtml('{DAY}')"))


class TheFloor(unittest.TestCase):
    def test_short_names_on_the_screen_only(self):
        got = go("['iPOS 1 (Captain)', 'iPOS 2 LANE 1', 'DT Bagger 1 (Cockpit Cap)', 'FC Bagger', 'Drinks 2/Sample Prep', 'Host 1 (Captain)', 'Primari 3', 'Secondari 1', 'Breader1', 'Runner'].map(svLabel)")
        self.assertEqual(got, ['iPOS 1', 'iPOS 2', 'Bag 1', 'FC Bag', 'Drinks 2', 'Host 1', 'Primary 3', 'Secondary 1', 'Breader 1', 'Runner'])

    def test_the_line_under_each_name(self):
        self.assertEqual(go(LINES), [
            ['iPOS 1', 'then Drinks 1', 'is-to'],
            ['iPOS 2', 'no spot yet', 'is-bad'],
            ['iPOS 3', 'off at 1:00', ''],
            ['iPOS 4', 'left at 12:00', 'is-bad'],
            ['Drinks 1', 'then OMD 1', 'is-to'],
        ])
        # A Trainer reads the same with nothing in red.
        self.assertEqual({cls for _, _, cls in go(LINES, TRAINER)}, {'', 'is-to'})

    def test_someone_who_is_not_in_yet_or_not_on_the_schedule(self):
        got = dict((a, b) for a, b, _ in go(LINES, state={'foh': {DAY: FOH + [who('Ivy King', '12:30p', '6:00p')]}, 'spots': {**SPOTS, L + 'OMD 1': 'Ivy King', L + 'OMD 2': 'Zoe Lane'}}))
        self.assertEqual((got['OMD 1'], got['OMD 2']), ('in at 12:30', 'not on the schedule'))

    def test_sixteen_spots_stay_in_two_columns_and_runner_sits_with_host(self):
        slots = ['iPOS 1 (Captain)', 'iPOS 2 LANE 1', 'iPOS 3 LANE 2', 'iPOS 4 LANE 1', 'iPOS 5 LANE 2', 'Drinks 1', 'Drinks 2/Sample Prep', 'Drinks 3',
                 'OMD 1', 'OMD 2', 'DT Bagger 1 (Cockpit Cap)', 'DT Bagger 2', 'FC Bagger', 'Host 1 (Captain)', 'Host 2', 'Runner']
        people = [who(f'Pat{n} Moss', '9:00a', '5:00p') for n in range(16)]
        html = go(PAGE, MEMBER, state={'foh': {DAY: people}, 'spots': {L + s: people[n]['name'] for n, s in enumerate(slots)}, 'pairs': {}})
        self.assertEqual(html.count('class="sv-r'), 16)
        self.assertIn('Host and Runner', html)
        self.assertNotIn('is-tight', html)

    def test_no_schedule_and_nobody_placed(self):
        self.assertIn('No schedule for this part of the day yet.', go(PAGE, state={'foh': {}, 'spots': {}}))
        self.assertIn('Open', go(PAGE, state={'spots': {}, 'pairs': {}}))

    def test_the_kitchen_carries_spanish_and_the_front_none(self):
        slot = "bohPositions[bohDayparts[svNowIndex('boh')].name][0]"
        html = go(f"posAssignments[`boh||{DAY}||${{bohDayparts[svNowIndex('boh')].name}}||${{{slot}}}`] = 'Kim Lowe', svBoardHtml('boh', '{DAY}') + svOwnHtml('{DAY}')",
                  {'name': 'Kim Lowe', 'role': 'member'}, state={'boh': {DAY: [who('Kim Lowe', '9:00a', '5:00p')]}, 'side': 'boh'})
        self.assertIn('Estás en', html)
        self.assertIn('lang="es"', html)


class TheChange(unittest.TestCase):
    CHANGE = f"(x => ({{at: x.at, move: x.move.map(m => m.name), stay: x.stay.map(m => m.name), home: x.home.map(m => m.name), on: x.on.map(m => m.name), left: x.left}}))(svChange('foh', '{DAY}', {LUNCH}))"

    def test_who_moves_who_comes_who_goes(self):
        x = go(self.CHANGE)
        self.assertEqual(x['at'], '1:00')
        self.assertEqual((x['on'], x['home']), (['Gus Ito'], ['Cam Diaz']))       # Dee went home at 12:00: nothing left to happen
        self.assertEqual(x['move'], ['Fay Hart', 'Eli Gray', 'Ana Ruiz'])         # in the order of the spots; a trainer goes with their trainee

    def test_each_one_still_to_place_has_its_fix(self):
        fixes = go(f"svFixes('foh', '{DAY}', {TRANSITION}).map(f => [f.kind, svLabel(f.slot), f.name, f.btn])")
        self.assertEqual(len(fixes), go(self.CHANGE)['left'])
        self.assertEqual(sorted(f[2] for f in fixes if f[2]), ['Ana Ruiz', 'Ben Cole', 'Hal Jung'])     # Ana is past what that part of the day needs
        # One person never fixes two spots.
        self.assertEqual(len({f[2] for f in fixes if f[2]}), len([f for f in fixes if f[2]]))


class WhoCouldCover(unittest.TestCase):
    COVERS = f"(d => svCovers(d, d.rows.find(r => r.slot === '%s')).map(c => c.name))(svDay('foh', '{DAY}', {LUNCH}))"

    def test_someone_free_first_then_a_spot_that_matters_less(self):
        got = go(self.COVERS % 'iPOS 1 (Captain)')
        self.assertEqual(got[0], 'Hal Jung')                  # nobody else has no spot
        self.assertEqual(got[1], 'Ben Cole')                  # the best score among the rest
        self.assertNotIn('Dee Fox', got)                      # went home at 12:00
        self.assertNotIn('Fay Hart', got)                     # a new hire with a trainer stays put
        self.assertNotIn('Eli Gray', got)                     # and so does the trainer

    def test_never_pulls_someone_off_a_spot_that_matters_more(self):
        self.assertNotIn('Ana Ruiz', go(self.COVERS % 'iPOS 3 LANE 2'))


class ChangingSomething(unittest.TestCase):
    def test_a_cover_moves_one_person_and_undo_puts_it_back(self):
        put = f"svPut('foh', '{DAY}', {LUNCH}, 'iPOS 1 (Captain)', 'Ben Cole')"
        spot = lambda s: f"posAssignments['{L}{s}'] || ''"
        got = go([put, spot('iPOS 1 (Captain)'), spot('iPOS 2 LANE 1'), 'said[0]', 'saves', 'svTakeBack()', spot('iPOS 1 (Captain)'), spot('iPOS 2 LANE 1'), 'said[1]', 'saves'])
        self.assertEqual(got[1:5], ['Ben Cole', '', 'Ben covers iPOS 1 for Ana', 1])
        self.assertEqual(got[6:], ['Ana Ruiz', 'Ben Cole', 'Put back', 2])

    def test_undo_leaves_what_someone_else_changed_since(self):
        got = go([f"svPut('foh', '{DAY}', {LUNCH}, 'iPOS 1 (Captain)', 'Ben Cole')", f"posAssignments['{L}iPOS 1 (Captain)'] = 'Hal Jung'", 'svTakeBack()',
                  f"[posAssignments['{L}iPOS 1 (Captain)'], posAssignments['{L}iPOS 2 LANE 1'], said[1]]"])
        self.assertEqual(got[3], ['Hal Jung', 'Ben Cole', 'Put back, except what changed since'])

    def test_a_spot_whose_person_went_home_keeps_their_part_of_it(self):
        self.assertEqual(go([f"svPut('foh', '{DAY}', {LUNCH}, 'iPOS 4 LANE 1', 'Hal Jung')", f"posAssignments['{L}iPOS 4 LANE 1']"])[1], 'Dee Fox/Hal Jung')

    def test_covering_for_the_trainee_ends_the_pairing_there(self):
        got = go([f"svPut('foh', '{DAY}', {LUNCH}, 'Drinks 1', 'Hal Jung')", f"nhTrainerFor('foh', '{DAY}', {LUNCH}, 'Fay Hart')", 'svTakeBack()', f"nhTrainerFor('foh', '{DAY}', {LUNCH}, 'Fay Hart').name"])
        self.assertIsNone(got[1])
        self.assertEqual(got[3], 'Eli Gray')

    def test_nothing_changes_for_someone_who_may_not(self):
        got = go(["siOpen = () => {}, siWhy = () => '', 0", f"svPut('foh', '{DAY}', {LUNCH}, 'iPOS 1 (Captain)', 'Ben Cole')", f"posAssignments['{L}iPOS 1 (Captain)']", 'saves'], TRAINER, may=False)
        self.assertEqual(got[2:], ['Ana Ruiz', 0])


class Wiring(unittest.TestCase):
    def test_the_page_loads_it_and_the_board_hands_over(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('/static/css/setups-view.css', page)
        self.assertLess(page.index('/static/js/setup-rules.js'), page.index('/static/js/setups-view.js'))
        self.assertIn('svBoardHtml(section, date)', read('static', 'js', 'setups-board.js'))
        self.assertIn('if(svOn()) return svStatusHtml(', read('static', 'js', 'setups-sheet.js'))
        self.assertIn('data-sv-done', read('static', 'js', 'setups-sheet.js'))

    def test_every_phrase_the_kitchen_reads_is_in_the_glossary(self):
        src = read('static', 'js', 'setups-view.js')
        phrases = sorted(set(re.findall(r"es(?:Text|Html|Line)\('([^']+)'", src)))
        self.assertGreater(len(phrases), 30)
        missing = go(f"{json.dumps(phrases)}.filter(p => !esText(p, 1, 2))", state={'side': 'boh'})
        self.assertEqual(missing, [])

    def test_no_reason_is_ever_given_for_who_leads(self):
        self.assertNotRegex(read('static', 'js', 'setups-view.js'), r'(?i)because|picked for')


if __name__ == '__main__':
    unittest.main()
