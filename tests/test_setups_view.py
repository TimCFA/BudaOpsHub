"""Set Ups, the view for each role (Tim, Dec 24 2026: "a beautiful, sharp, easy
to read setup view", with "some distinction ... between a team lead view and a
trainer view and a team member view"; he picked "Yes, build it" on the
mock-ups; the soft zone colors and the detail on each row are Dec 25: "My fear
is losing details that currently exist", then "C. Soft"). One page, the same
floor for everyone, in three depths (static/js/setups-view.js). The page's own logic runs in node beside the hub's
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
# How each person placed at lunch stands, and where they go next: [spot, [words, colour], [words, colour]].
ROWS = f"(d => d.rows.filter(r => r.names.length).map(r => [r.label, ...[svStands(d, r, r.with || r.who), svGoes(d, r)].map(x => x && [x.en, x.tone])]))(svDay('foh', '{DAY}', {LUNCH}))"


def row(html, slot):
    """One spot's row, as it is written."""
    return re.search(rf'<button type="button" class="(sv-r[^"]*)" data-sv-spot="{re.escape(slot)}">(.*?)</button>', html, re.S).groups()


class TheThreeDepths(unittest.TestCase):
    """The same floor for everyone; what sits over and under it is the role's."""

    def test_who_gets_which(self):
        for person, role in ((LEAD, 'lead'), ({'name': 'Dana Reyes', 'role': 'director'}, 'lead'), (TRAINER, 'trainer'), (MEMBER, 'member'), (NOBODY, 'none')):
            self.assertEqual(go('svRole()', person), role)

    def test_a_team_member_sees_their_spot_and_a_clean_floor(self):
        html, text = go([PAGE, f"svOwnHtml('{DAY}')"], MEMBER)
        self.assertIn('sv-own', html)
        self.assertRegex(words(text), r'^1 Until 1:00 you’re on iPOS 1 1:00 Drinks 1 2:00 Go home With you in iPOS: Ben and Cam$')      # Dee left at 12:00
        self.assertEqual(html.count('is-you'), 1)
        self.assertIn('is-mine', html)
        for not_theirs in ('data-sv-spot', 'data-sv-change', 'data-sv-who', 'is-bad', 'sv-cnt', 'su-tier-dot', 'dl-row', 'to place', 'sv-x', 'sv-r'):
            self.assertNotIn(not_theirs, html, not_theirs)
        self.assertIn('Dee Left at 12:00', words(html))                      # said quietly

    def test_before_a_shift_and_a_day_off(self):
        self.assertRegex(words(go(f"svOwnHtml('{DAY}')", {'name': 'Gus Ito', 'role': 'member'})), r'^1 You start at 1:00 iPOS 1 2:00 No spot yet 9:00 Go home')
        self.assertEqual(go(f"svOwnHtml('{DAY}')", {'name': 'Zoe Lane', 'role': 'member'}), '')
        self.assertEqual(go(f"svOwnHtml('{DAY}')", MEMBER, now='14:10'), '')

    def test_a_trainer_sees_their_trainee_and_what_is_next_to_read_only(self):
        html, own = go([PAGE, f"svOwnHtml('{DAY}')"], TRAINER)
        self.assertRegex(words(own), r'^1 You’re with Fay Drinks 1 ')
        cls, drinks = row(html, 'Drinks 1')
        self.assertIn('is-you', cls)
        self.assertEqual(words(drinks), 'Drinks 1 Eli training Fay New OMD 1')
        self.assertEqual(words(row(html, 'iPOS 1 (Captain)')[1]), 'iPOS 1 Ana Drinks 1')
        self.assertIn('data-sv-change', html)
        for not_theirs in ('sv-cnt', 'is-bad', 'Place '):
            self.assertNotIn(not_theirs, html, not_theirs)
        sheets = go(["suSheet = {kind: 'svSpot', slot: 'iPOS 1 (Captain)'}, svSheetHtml('foh', '%s', 2)" % DAY, "suSheet = {kind: 'svChange'}, svSheetHtml('foh', '%s', 2)" % DAY], TRAINER)
        for sheet in sheets:
            for button in ('data-sv-do', 'data-sv-pick', 'data-sv-off', 'data-sv-trade', 'data-su-note'):
                self.assertNotIn(button, sheet)
        self.assertIn('If Ana has to step away', words(sheets[0]))
        self.assertIn('2.9 on iPOS', words(sheets[0]))

    def test_a_team_lead_sees_what_is_left_and_can_fix_it(self):
        html = go(PAGE)
        self.assertIn('data-sv-change', html)
        self.assertRegex(words(html), r'Lee leads, 40 min left At 1:00 change 3 move, 1 goes home, 1 comes on 4 to place')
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

    def test_how_each_one_stands_and_where_they_go_next(self):
        self.assertEqual(go(ROWS), [
            ['iPOS 1', None, ['Drinks 1', '']],
            ['iPOS 2', None, ['No spot', 'is-bad']],
            ['iPOS 3', None, ['Home', 'is-quiet']],
            ['iPOS 4', ['Left at 12:00', 'is-bad'], None],
            ['Drinks 1', None, ['OMD 1', '']],
        ])
        # A Trainer reads the same with nothing in red.
        self.assertNotIn('is-bad', json.dumps(go(ROWS, TRAINER)))

    def test_someone_who_is_not_in_yet_is_amber_until_they_are(self):
        """"When someone is not here yet that's communicated via set up color and a little note"."""
        late = {'foh': {DAY: FOH + [who('Ivy King', '12:30p', '6:00p')]}, 'spots': {**SPOTS, L + 'OMD 1': 'Ivy King', L + 'OMD 2': 'Zoe Lane'}}
        cls, omd = row(go(PAGE, state=late), 'OMD 1')
        self.assertIn('is-late', cls)
        self.assertRegex(words(omd), r'^OMD 1 Ivy In at 12:30 ')
        self.assertIn('data-su-arrives="750"', omd)                          # the page takes the amber off at 12:30
        self.assertNotIn('is-late', row(go(PAGE, state=late, now='12:31'), 'OMD 1')[0])
        self.assertIn('Zoe Not scheduled', words(row(go(PAGE, state=late), 'OMD 2')[1]))
        tile = words(go(PAGE, MEMBER, state=late))                           # the team sees who is on their way, not who the schedule misses
        self.assertIn('Ivy In at 12:30', tile)
        self.assertIn('Zoe OMD 2', tile)

    def test_leaving_soon_a_break_and_a_hand_off_are_on_the_row(self):
        """"When someone's leaving soon. Etc."."""
        soon = {'foh': {DAY: [p if p['name'] != 'Cam Diaz' else {**p, 'end': '12:45p'} for p in FOH]}}
        cam = row(go(PAGE, state=soon), 'iPOS 3 LANE 2')
        self.assertEqual((words(cam[1]), 'is-warn' in cam[1]), ('iPOS 3 Cam Leaves 12:45', True))          # and never "Home" beside it
        both = {'spots': {**SPOTS, L + 'iPOS 3 LANE 2': 'Cam Diaz/Hal Jung'}, **soon}
        self.assertRegex(words(row(go(PAGE, state=both), 'iPOS 3 LANE 2')[1]), r'^iPOS 3 Cam Hal at 12:45 ')
        self.assertRegex(words(row(go(PAGE, state=both, now='12:50'), 'iPOS 3 LANE 2')[1]), r'^iPOS 3 Hal ')
        away = go([f"breakCountdowns[breakKeyFor('Ana Ruiz', '{DAY}', 'foh')] = Date.now() + 12 * 60000", PAGE])[1]
        self.assertRegex(words(row(away, 'iPOS 1 (Captain)')[1]), r'^iPOS 1 Ana Back 12:32 ')
        self.assertIn('is-break', row(away, 'iPOS 1 (Captain)')[0])

    def test_training_and_what_a_leader_reads_from_across_the_counter(self):
        """"When someone's paired up to train"."""
        html = go(PAGE)
        self.assertEqual(words(row(html, 'Drinks 1')[1]), 'Drinks 1 Eli training Fay New OMD 1')
        alone = row(go(PAGE, state={'pairs': {}}), 'Drinks 1')[1]
        self.assertRegex(words(alone), r'^Drinks 1 Fay New Pair ')                # nobody with them yet
        self.assertIn('su-tier-dot is-crushing', row(html, 'iPOS 1 (Captain)')[1])
        noted = go(PAGE, state={'notes': {L + 'iPOS 2 LANE 1': [{'text': 'Radio 4 is charging', 'by': 'Lee', 'at': 1}]}})
        self.assertIn('aria-label="Has a note"', row(noted, 'iPOS 2 LANE 1')[1])
        self.assertIn('>Lead<', row(go(PAGE, state={'spots': {**SPOTS, L + 'Runner': 'Lee Park'}}), 'Runner')[1])

    def test_an_open_spot_names_who_could_take_it(self):
        cls, ipos = row(go(PAGE), 'iPOS 5 LANE 2')
        self.assertIn('is-bad', cls)
        self.assertEqual(words(ipos), 'iPOS 5 Open Place Hal')

    def test_a_spot_stands_by_the_others_of_its_name(self):
        """The priority order can put Fries between Primary 1 and Primary 2; the screen doesn't."""
        slots = ['Primari 1', 'Fries', 'Primari 2']
        html = go([f"fill(bohPositions, Object.fromEntries(bohDayparts.map(d => [d.name, {json.dumps(slots)}])))", f"svBoardHtml('boh', '{DAY}')"],
                  state={'side': 'boh', 'boh': {DAY: [who('Kim Lowe', '9:00a', '5:00p'), who('Jon Lane', '9:00a', '5:00p'), who('Ivy King', '9:00a', '5:00p')]}})[1]
        self.assertEqual(re.findall(r'data-sv-spot="([^"]+)"', html), ['Primari 1', 'Primari 2', 'Fries'])

    def test_sixteen_spots_stay_in_two_columns_and_runner_sits_with_host(self):
        slots = ['iPOS 1 (Captain)', 'iPOS 2 LANE 1', 'iPOS 3 LANE 2', 'iPOS 4 LANE 1', 'iPOS 5 LANE 2', 'Drinks 1', 'Drinks 2/Sample Prep', 'Drinks 3',
                 'OMD 1', 'OMD 2', 'DT Bagger 1 (Cockpit Cap)', 'DT Bagger 2', 'FC Bagger', 'Host 1 (Captain)', 'Host 2', 'Runner']
        people = [who(f'Pat{n} Moss', '9:00a', '5:00p') for n in range(16)]
        html = go(PAGE, MEMBER, state={'foh': {DAY: people}, 'spots': {L + s: people[n]['name'] for n, s in enumerate(slots)}, 'pairs': {}})
        self.assertEqual(html.count('class="sv-t'), 16)
        self.assertIn('Host and Runner', html)
        lead = go(PAGE, state={'foh': {DAY: people}, 'spots': {L + s: people[n]['name'] for n, s in enumerate(slots)}, 'pairs': {}})
        self.assertEqual((lead.count('class="sv-r'), lead.count('class="sv-col"')), (16, 2))
        self.assertIn('--sv-n:16', lead)                                     # the rows size themselves to the screen by it

    def test_each_zone_keeps_its_own_colour_turned_down(self):
        """"C. Soft", his pick of the four (Dec 25 2026)."""
        def tokens(name):
            return dict(re.findall(r'--zone-([a-z]+-(?:soft|ink|tick)):(#[0-9A-Fa-f]{6})', read('static', 'css', name)))

        def light(c):
            part = [int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)]
            return sum(k * (v / 12.92 if v <= .03928 else ((v + .055) / 1.055) ** 2.4) for k, v in zip((.2126, .7152, .0722), part))

        zones = ('ipos', 'omd', 'bagging', 'drinks', 'host', 'primary', 'secondary', 'raw', 'extra')
        for sheet in (tokens('theme-cfa.css'), tokens('dark.css')):
            self.assertEqual(set(sheet), {f'{z}-{part}' for z in zones for part in ('soft', 'ink', 'tick')})
            for z in zones:
                a, b = sorted((light(sheet[f'{z}-soft']), light(sheet[f'{z}-ink'])))
                self.assertGreater((b + .05) / (a + .05), 4.5, f'{z}: its name has to read on its own colour')
        css = read('static', 'css', 'setups-view.css')
        self.assertRegex(css, r'\.sv-l\{[^}]*background:var\(--zs\);color:var\(--zi\)')
        self.assertNotIn('--zone-', css)                                     # always through the zone's own class

    def test_no_schedule_and_nobody_placed(self):
        self.assertIn('No schedule for this part of the day yet.', go(PAGE, state={'foh': {}, 'spots': {}}))
        self.assertIn('Open', go(PAGE, state={'spots': {}, 'pairs': {}}))

    def test_the_kitchen_carries_spanish_and_the_front_none(self):
        slot = "bohPositions[bohDayparts[svNowIndex('boh')].name][0]"
        html = go(f"posAssignments[`boh||{DAY}||${{bohDayparts[svNowIndex('boh')].name}}||${{{slot}}}`] = 'Kim Lowe', svBoardHtml('boh', '{DAY}') + svOwnHtml('{DAY}')",
                  {'name': 'Kim Lowe', 'role': 'member'}, state={'boh': {DAY: [who('Kim Lowe', '9:00a', '5:00p')]}, 'side': 'boh'})
        self.assertIn('estás en', html)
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
