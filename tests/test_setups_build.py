"""Set Ups' builder (Tim, Dec 24 2026: "separately a really useful and easy to
use setup build function", "view multiple day parts at once", "more flags
warning about things like a team member being in the same position for longer
than 3 hours, or P suggestions"; "Yes, build it"). A spot a row, a part of the
day a column, and the checks with the one button that fixes each
(static/js/setups-build.js). The page's own logic runs in node beside the hub's
real scripts (tests/setups_view_runner.js).

Run: python3 -m unittest discover tests
Names are made up.
"""
import json
import re
import unittest

from test_setups_view import DAY, LEAD, go, read, who, words

PARTS = ['Early Breakfast (6:00-8:00)', 'Breakfast (8:00-10:30)', 'Lunch (10:30-1:00)', 'Transition (1:00-2:00)', 'Mid (2:00-5:00)', 'Dinner (5:00-8:00)', 'Close (8:00-10:00)']
BOH = ['Early Breakfast (6:00-8:00)', 'Breakfast (8:00-10:30)', 'Lunch (10:30-2:00)', 'Afternoon (2:00-5:00)', 'Dinner (5:00-8:00)', 'Close (8:00-10:00)']
LUNCH, TRANSITION, MID, DINNER = 2, 3, 4, 5
NEXT = '2026-12-07'          # a Monday to come: the whole day is still ahead
B = f"bdOf = 'foh|{DAY}'; bdBoardHtml('foh', '{DAY}')"
CHECKS = f"bdChecks('foh', '{DAY}').map(c => [c.group, c.title, c.say, c.btn])"


def spot(i, slot, side='foh', day=DAY):
    return f'{side}||{day}||{(PARTS if side == "foh" else BOH)[i]}||{slot}'


# A small front: five spots a part of the day, one person each.
SLOTS = {p: ['iPOS 1 (Captain)', 'iPOS 2 LANE 1', 'Drinks 1', 'Host 1', 'Runner'] for p in PARTS}
FOH = [who('Lee Park', '10:30a', '8:00p', leader=True), who('Ana Ruiz', '10:30a', '8:00p'), who('Ben Cole', '10:30a', '8:00p'),
       who('Cam Diaz', '10:30a', '8:00p'), who('Tia Moss', '10:30a', '8:00p')]
SCORES = {'Tia Moss': {'iPOS': 2.5, 'Host': 2.4}, 'Ana Ruiz': {'iPOS': 2.4, 'Drinks 1/3': 2.4, 'Host': 2.4}, 'Ben Cole': {'iPOS': 2.4, 'Drinks 1/3': 2.6, 'Host': 2.4}, 'Cam Diaz': {'iPOS': 2.4, 'Drinks 1/3': 2.4, 'Host': 2.6}}


def spread(*days):
    """{part: names in the order of the spots} as saved spots; '' leaves one open."""
    out = {}
    for i, names in days:
        out[spot(i, 'Lead Captain')] = 'Lee Park'
        out.update({spot(i, s): n for s, n in zip(SLOTS[PARTS[0]], names) if n})
    return out


ROLES = "suLeaderRole = (s, d, n) => ({'Lee Park': 'Team Lead', 'Tia Moss': 'Trainer'})[n] || null;"
FULL = ['Tia Moss', 'Ana Ruiz', 'Ben Cole', 'Cam Diaz', 'Lee Park']
STILL = [(LUNCH, FULL), (TRANSITION, FULL), (MID, FULL), (DINNER, FULL)]                              # nobody ever moves
ROTATED = [(LUNCH, FULL), (TRANSITION, ['Ben Cole', 'Cam Diaz', 'Tia Moss', 'Ana Ruiz', 'Lee Park']),
           (MID, ['', 'Tia Moss', 'Ana Ruiz', 'Ben Cole', 'Lee Park']), (DINNER, ['Cam Diaz', 'Ben Cole', 'Tia Moss', 'Ana Ruiz', 'Lee Park'])]


def build(run, spots, now='10:35', person=LEAD, **more):
    state = {'foh': {DAY: more.pop('foh', FOH)}, 'slots': more.pop('slots', SLOTS), 'spots': spots if isinstance(spots, dict) else spread(*spots), 'pairs': more.pop('pairs', {}), 'scores': more.pop('scores', SCORES), **more.pop('state', {})}
    return go([ROLES, 'svSetBuild(true)', *run], person, now=now, state=state, **more)[2:]


class TheGrid(unittest.TestCase):
    def test_the_whole_day_side_by_side(self):
        """"Some leaders like to see multiple day parts open at once"."""
        html, = build([B], ROTATED)
        self.assertEqual(len(re.findall(r'class="bd-h[ "]', html)) - 1, 7)          # and the side picker
        self.assertIn('Lunch', words(html))
        self.assertIn('Lunch Now, Lee Transition 1:00, Lee', words(html))               # who leads each part, under its name
        self.assertEqual(html.count('data-bd-cell='), 5 * 7)

    def test_a_spot_is_one_row_whatever_each_part_of_the_day_calls_it(self):
        slots = {**SLOTS, PARTS[LUNCH]: ['OMD 1', 'OMD 2', 'Drinks 3'], PARTS[MID]: ['OMD', 'Drinks 3 / Runner']}
        rows, = build([f"bdRows('foh', '{DAY}').filter(r => r.cells[{LUNCH}]).map(r => [r.label, !!r.cells[{MID}]])"], {}, slots=slots)
        self.assertEqual(rows, [['OMD 1', True], ['OMD 2', False], ['Drinks 3', True]])

    def test_a_zone_is_one_block_and_an_open_spot_says_so(self):
        html, = build([B], ROTATED)
        self.assertRegex(html, r'class="bd-l su-z-ipos is-first"')
        self.assertRegex(html, r'class="bd-l su-z-host is-last"')                   # Runner stands with Host
        cell = re.search(r'<button [^>]*data-bd-cell="4"[^>]*data-su-tile="iPOS 1 \(Captain\)"[^>]*>.*?</button>', html).group()
        self.assertIn('is-open', cell)
        self.assertIn('Open', words(cell))

    def test_the_parts_already_over_are_quiet(self):
        """They can still be put right: the cells are buttons."""
        html, = build([B], ROTATED, now='14:30')
        cells = re.findall(r'<button [^>]*data-bd-cell="2"[^>]*>', html)
        self.assertTrue(cells and all('is-over' in c or 'is-none' in c for c in cells))
        self.assertEqual(build([CHECKS], ROTATED, now='21:30'), [[]])

    def test_a_day_with_no_schedule_is_not_called_done(self):
        html, = build([f"bdOf = ''; bdBoardHtml('foh', '{NEXT}')"], {})
        self.assertIn('No schedule for this day yet', words(html))
        self.assertNotIn('Nothing left to fix', words(html))
        self.assertNotIn('Nobody leads', words(html))


class TheChecks(unittest.TestCase):
    def test_one_position_for_over_three_hours(self):
        """"A team member being in the same position for longer than 3 hours"."""
        got, = build([CHECKS], STILL)
        long = [c for c in got if c[0] == 'long']
        self.assertTrue(any('hours' in c[1] and c[3] == 'Trade them' for c in long), long)
        names = ' '.join(c[1] for c in long)
        for n in ('Ana', 'Ben', 'Cam', 'Tia'):
            self.assertIn(n, names)
        self.assertNotIn('Lee', names)                                              # whoever leads works a spot they step away from
        self.assertEqual([c for c in build([CHECKS], ROTATED)[0] if c[0] == 'long'], [])

    def test_outside_too_long_even_on_two_positions(self):
        slots = {p: ['iPOS 1 (Captain)', 'OMD 1', 'Drinks 1', 'Host 1', 'Runner'] for p in PARTS}
        spots = {spot(LUNCH, 'iPOS 1 (Captain)'): 'Ana Ruiz', spot(TRANSITION, 'OMD 1'): 'Ana Ruiz', spot(MID, 'iPOS 1 (Captain)'): 'Ana Ruiz'}
        got, = build([f"Object.values(bdLong('foh', '{DAY}')).map(x => [x.name, x.min, x.out])"], spots, slots=slots)
        self.assertEqual(got, [['Ana Ruiz', 390, True]])

    def test_the_kitchen_only_from_two_parts_of_the_day_in_a_row(self):
        """Lunch alone is three and a half hours there."""
        boh = {DAY: [who('Ivy King', '10:30a', '8:00p')]}
        one, two = [go([f"Object.keys(bdLong('boh', '{DAY}'))"], now='10:35', state={'side': 'boh', 'boh': boh, 'foh': {}, 'spots': s})[0] for s in (
            {spot(2, 'Breader1', 'boh'): 'Ivy King'}, {spot(2, 'Breader1', 'boh'): 'Ivy King', spot(3, 'Breader 2', 'boh'): 'Ivy King'})]
        self.assertEqual((one, two), ([], ['ivy king']))

    def test_someone_learning_a_position_stays_on_it(self):
        foh = [p if p['name'] != 'Ana Ruiz' else {**p, 'training': True} for p in FOH]
        got, = build([f"Object.keys(bdLong('foh', '{DAY}'))"], [(i, ['', '', 'Ana Ruiz']) for i in (LUNCH, TRANSITION, MID)], foh=foh)
        self.assertEqual(got, [])

    def test_a_trade_fixes_it_and_undo_puts_it_back(self):
        run = [B, "var c = bdList.findIndex(c => c.act.kind === 'trade'), worst = () => Object.values(bdLong('foh', '%s')).reduce((n, x) => n + x.min, 0), n0 = worst(), was = JSON.stringify(posAssignments)" % DAY, 'bdDo(c)', 'svMemo = {}',
               '[n0, worst(), was === JSON.stringify(posAssignments), saves]', 'svTakeBack()', 'was === JSON.stringify(posAssignments)']
        got = build(run, STILL)
        before, after, same, saves = got[4]
        self.assertLess(after, before)
        self.assertFalse(same)
        self.assertEqual(saves, 1)
        self.assertTrue(got[-1])

    def test_a_captains_spot_is_kept_for_a_leader(self):
        """Tia (a Trainer) can lead iPOS 1, and Ana, with no spot, takes hers."""
        spots = spread((TRANSITION, ['', 'Ben Cole', 'Cam Diaz', 'Tia Moss', 'Lee Park']))
        run = [B, "bdList.filter(c => c.group === 'need').map(c => [c.title, c.say, c.btn])", "bdDo(bdList.findIndex(c => c.act.kind === 'chain'))",
               f"['iPOS 1 (Captain)', 'Host 1'].map(s => posAssignments['foh||{DAY}||{PARTS[TRANSITION]}||' + s])"]
        got = build(run, spots, now='13:05')
        self.assertIn(['iPOS 1 is open at Transition', 'Tia can lead it, and Ana takes Host 1.', 'Move both'], got[1])
        self.assertEqual(got[3], ['Tia Moss', 'Ana Ruiz'])

    def test_whoever_leads_is_never_sent_to_a_spot_that_ties_them_down(self):
        got, = build([f"var d = svDay('foh', '{DAY}', {MID}); ['iPOS 1 (Captain)', 'Drinks 1', 'Runner'].map(s => svMayHold(d, s, 'Lee Park'))"], ROTATED)
        self.assertEqual(got, [False, False, True])

    def test_stronger_there_and_due_a_pea(self):
        """"P suggestions"."""
        scores = {**SCORES, 'Ana Ruiz': {'iPOS': 2.0, 'Drinks 1/3': 2.9, 'Host': 2.4}, 'Ben Cole': {'iPOS': 2.6, 'Drinks 1/3': [2.0, '2026-10-01'], 'Host': 2.4}}
        got, = build([CHECKS], [(MID, FULL)], scores=scores)
        pea = [c for c in got if c[0] == 'pea']
        self.assertTrue([c for c in pea if 'stronger on' in c[1] and c[3] == 'Trade them'], pea)
        self.assertTrue([c for c in pea if c[1].startswith('Ben is due a PEA on Drinks') and c[2] == 'Last one was 65 days ago. On Drinks 1 at Mid.' and c[3] == 'Got it'], pea)

    def test_got_it_is_for_the_day_on_this_device(self):
        scores = {**SCORES, 'Ben Cole': {'iPOS': 2.4, 'Drinks 1/3': [2.6, '2026-10-01'], 'Host': 2.4}}
        due = "bdList.filter(c => c.act.kind === 'got').length"
        got = build([B, due, "bdDo(bdList.findIndex(c => c.act.kind === 'got'))", B, due, 'saves'], ROTATED, scores=scores)
        self.assertEqual((got[1], got[4], got[5]), (1, 0, 0))

    def test_a_phone_counts_them_then_goes_through_one_kind(self):
        """Three counts at the foot; a tap goes through that kind, the next one after each."""
        dock = "bdDockHtml('foh', '%s', bdList)" % DAY
        got = build([B, dock, "bdGroup = 'long', bdAt = 0", B, dock, 'bdAt++', dock], STILL)
        self.assertEqual(words(got[1]), '0 To place 4 Too long 0 PEA ideas')
        self.assertEqual(got[1].count('disabled'), 2)
        self.assertRegex(words(got[4]), r'^Too long in one position 1 of 4 Tia: 9\.5 hours on iPOS 1 ')
        self.assertRegex(words(got[6]), r'^Too long in one position 2 of 4 Ana: 9\.5 hours on iPOS 2 .* Trade them Leave it$')
        html = got[3]
        self.assertIn('is-fix', html)

    def test_a_kind_with_nothing_left_goes_back_to_the_counts(self):
        got = build([B, "bdGroup = 'long'", B, 'bdGroup'], ROTATED)
        self.assertEqual(got[3], '')
        self.assertIn('is-count', got[2])

    def test_the_fix_is_shown_in_its_place_before_the_yes(self):
        """The two names change places in ink; nothing is saved until the button."""
        run = [B, "bdGroup = 'long', bdAt = 1", B, 'saves', f"['iPOS 2 LANE 1', 'Drinks 1'].map(s => posAssignments['foh||{DAY}||{PARTS[MID]}||' + s])"]
        got = build(run, STILL)
        new = {m[0]: words(m[1]) for m in re.findall(r'data-bd-cell="4"[^>]*data-su-tile="([^"]+)"[^>]*class="bd-c[^"]*is-new[^"]*"[^>]*>(.*?)</button>', got[2])}
        self.assertEqual(new, {'iPOS 2 LANE 1': 'Ben', 'Drinks 1': 'Ana'})
        self.assertEqual((got[3], got[4]), (0, ['Ana Ruiz', 'Ben Cole']))

    def test_a_computer_has_them_all_beside_the_day(self):
        html, = build([B], STILL, touch=False)
        side = html[html.index('bd-side-list'):]
        self.assertNotIn('bd-dock', html)
        self.assertRegex(words(side), r'Too long in one position 1 of 4 Tia: 9\.5 hours on iPOS 1 ')
        self.assertEqual(side.count('data-bd-see='), 3)
        self.assertEqual(side.count('data-bd-do='), 1)                              # one button at a time

    def test_an_empty_part_of_the_day_is_one_check(self):
        got, = build([CHECKS], [(LUNCH, FULL)])
        self.assertIn(['need', 'Nobody is placed at Mid', '5 on shift, 4 spots.', 'Fill Mid'], got)


class Fill(unittest.TestCase):
    def test_it_fills_the_day_and_nobody_twice(self):
        run = [B, f"bdFill('foh', '{DAY}')", 'svMemo = {}', f"bdDays('foh', '{DAY}').map(d => d.rows.flatMap(r => r.names))", 'saves', 'svTakeBack()', 'Object.keys(posAssignments).filter(k => !k.includes("Lead Captain")).length']
        got = build(run, {spot(i, 'Lead Captain'): 'Lee Park' for i in (LUNCH, TRANSITION, MID, DINNER)})
        for i in (LUNCH, TRANSITION, MID, DINNER):
            self.assertEqual(len(got[3][i]), 5, got[3][i])
            self.assertEqual(len(set(got[3][i])), 5, got[3][i])
        self.assertEqual((got[4], got[6]), (1, 0))                                  # one change, one Undo

    def test_it_rotates_the_people_it_places(self):
        """Nobody it placed is left in one position past three hours while a trade would fix it."""
        run = [B, f"bdFill('foh', '{DAY}')", 'svMemo = {}', "bdChecks('foh', '%s').filter(c => c.group === 'long' && c.act.kind === 'trade').map(c => c.title)" % DAY]
        self.assertEqual(build(run, {spot(i, 'Lead Captain'): 'Lee Park' for i in (LUNCH, TRANSITION, MID, DINNER)})[3], [])

    def test_it_never_moves_someone_already_placed(self):
        kept = {spot(i, 'Drinks 1'): 'Ben Cole' for i in (LUNCH, TRANSITION, MID)}
        got = build([B, f"bdFill('foh', '{DAY}')", f"{json.dumps(sorted(kept))}.map(k => posAssignments[k])"], {**{spot(i, 'Lead Captain'): 'Lee Park' for i in (LUNCH, TRANSITION, MID)}, **kept})
        self.assertEqual(got[2], ['Ben Cole'] * 3)

    def test_view_as_and_a_team_member_change_nothing(self):
        got = build([B, f"bdFill('foh', '{DAY}')", 'saves', 'Object.keys(posAssignments).length'], {}, may=False)
        self.assertEqual(got[2:], [0, 0])
        self.assertFalse(go([ROLES, 'svSetBuild(true)', 'bdShown()'], {'name': 'Ana Ruiz', 'role': 'member'})[2])


class APick(unittest.TestCase):
    def test_a_name_then_a_spot_trades_them(self):
        run = [B, f"bdTap({MID}, 'Drinks 1')", B, 'bdWho()', f"bdTap({MID}, 'Host 1')", f"['Drinks 1', 'Host 1'].map(s => posAssignments['foh||{DAY}||{PARTS[MID]}||' + s])", 'bdPick']
        got = build(run, ROTATED)
        self.assertIn('Tap who to trade with at Mid', words(got[2]))
        self.assertIn('is-me', got[2])
        self.assertIn('is-can', got[2])                                             # the open one can take them
        self.assertEqual((got[3], got[5], got[6]), ('Ana Ruiz', ['Ben Cole', 'Ana Ruiz'], None))

    def test_an_open_spot_asks_who(self):
        html = build([B, f"bdTap({MID}, 'iPOS 1 (Captain)')", B], ROTATED)[2]
        self.assertIn('iPOS 1 at Mid: who takes it?', words(html))
        self.assertIn('data-bd-put=', html)

    def test_a_pick_is_let_go_when_the_spot_changes_under_it(self):
        got = build([B, f"bdTap({MID}, 'Drinks 1')", f"posAssignments['{spot(MID, 'Drinks 1')}'] = 'Ben Cole'", B, 'bdPick'], ROTATED)
        self.assertIsNone(got[4])


class Wiring(unittest.TestCase):
    def test_the_page_loads_it_and_the_board_hands_over(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('/static/css/setups-build.css', page)
        self.assertLess(page.index('/static/js/setups-view.js'), page.index('/static/js/setups-build.js'))
        self.assertIn('if(bdShown()) return bdBoardHtml(', read('static', 'js', 'setups-board.js'))
        self.assertIn('SU_BUILD_CARDS = false', read('static', 'js', 'setups-build.js'))

    def test_the_kitchen_reads_it_in_spanish_and_the_front_does_not(self):
        boh = {DAY: [who('Ivy King', '10:30a', '8:00p'), who('Jon Lane', '10:30a', '8:00p')]}
        spots = {spot(2, 'Breader1', 'boh'): 'Ivy King', spot(3, 'Breader 2', 'boh'): 'Ivy King'}
        draw = f"bdBoardHtml('boh', '{DAY}')"
        counts, need, long = go([f"bdOf = ''; {draw}", f"bdGroup = 'need'; {draw}", f"bdGroup = 'long'; {draw}"], now='10:35', state={'side': 'boh', 'boh': boh, 'foh': {}, 'spots': spots})
        for html, phrases in ((counts, ('Por ubicar', 'Mucho tiempo', 'Ideas de PEA', 'Empanizador 1', 'Ahora')), (need, ('Falta alguien', 'no tiene puesto', 'Dejarlo así')), (long, ('Mucho tiempo en un puesto', 'horas en'))):
            for es in phrases:
                self.assertIn(es, html, es)
        self.assertIn('es-off-setups', read('static', 'css', 'theme-cfa.css'))

    def test_every_phrase_the_kitchen_reads_is_in_the_glossary(self):
        src, words_ = read('static', 'js', 'setups-build.js'), read('static', 'js', 'spanish.js')
        for phrase in set(re.findall(r"es(?:Text|Html|Line)\('([^']+)'", src)) | {'Needs someone', 'Too long in one position', 'PEA suggestions', 'To place', 'Too long', 'PEA ideas'}:
            self.assertIn(f"  '{phrase}':", words_, phrase)

    def test_no_reason_is_ever_given_for_who_leads(self):
        """Tim, Dec 24 2026: "not to explain why someone is being picked"."""
        src = read('static', 'js', 'setups-build.js')
        self.assertNotRegex(src, r'leads because|turn to lead')


if __name__ == '__main__':
    unittest.main()
