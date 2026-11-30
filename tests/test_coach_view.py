"""Set Ups' Coach view (Tim, Nov 30 2026): its tools sit on the game plan card
(no second bar at the bottom), a Swap in or Trade asks on the sheet and keeps
the stamp and coverage flags right, scores open in place, Plan B and Develop
know a leader the way the sheet does, and "Coach on" only names a category
that stands out."""
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def body_of(src, name):
    start = src.index('function ' + name + '(')
    end = src.find('\nfunction ', start + 1)
    return src[start:end if end > 0 else len(src)]


class CoachViewTest(unittest.TestCase):
    def setUp(self):
        self.board = read('static', 'js', 'setups-board.js')
        self.sheet = read('static', 'js', 'setups-sheet.js')

    def test_tools_are_on_the_game_plan_card_not_a_bar(self):
        self.assertNotIn('su-toolbar', self.board)
        for css in ('main.css', 'theme-cfa.css'):
            self.assertNotIn('.su-toolbar', read('static', 'css', css))
        plan = body_of(self.board, 'suGamePlanHtml')
        for kind in ('develop', 'evaluate', 'planb', 'fill'):
            self.assertIn(f"suPlanToolHtml('{kind}'", plan)
        self.assertNotIn('below', plan)   # "Tap Develop below" pointed at the bar

    def test_swap_asks_on_the_sheet_and_keeps_the_record_right(self):
        swap = body_of(self.board, 'suApplySwap')
        self.assertNotIn('confirm(', swap)
        self.assertIn('touchLastUpdated(date)', swap)
        self.assertIn('delete posVacancyFlags[prefix + slot]', swap)
        self.assertIn("siMayChange('posAssignments')", swap)
        self.assertIn('data-su-swap-yes', self.board)
        self.assertIn('data-su-swap-cancel', self.board)

    def test_clear_updates_the_stamp(self):
        i = self.sheet.index("closest('[data-su-unassign]')")
        self.assertIn('touchLastUpdated(date)', self.sheet[i:i + 600])

    def test_scores_open_in_place(self):
        row = body_of(self.sheet, 'suRowSheetHtml')
        self.assertIn('data-su-scores', row)
        self.assertNotIn('data-su-mode="coach"', row)

    def test_leaders_known_the_way_the_sheet_knows_them(self):
        self.assertIn('suLeaderRole(section, date, name, strength)', read('static', 'js', 'setup-planb.js'))
        self.assertIn('suLeaderRole(section, date, p.name, strength)', read('static', 'js', 'setup-develop.js'))

    def test_coach_on_names_only_a_category_that_stands_out(self):
        weakest = body_of(read('static', 'js', 'pea-coach.js'), 'peaWeakest')
        self.assertIn('if(high - low < PEA_COACH_GAP) return null;', weakest)

    def test_one_name_for_never_rated(self):
        self.assertNotIn('>Unrated<', self.board)


if __name__ == '__main__':
    unittest.main()
