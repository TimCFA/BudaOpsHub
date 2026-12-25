"""Shorter phone pages (Tim, Dec 23 2026: "I don't like how much scrolling we
always have to do on the phone"; he picked Waste A, Food Safety B and Prep
Board B): three waste tiles across, an answered check on one line, a prep item
on one row. Phones only."""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*path):
    with open(os.path.join(ROOT, *path), encoding='utf-8') as f:
        return f.read()


class ShortPhonePages(unittest.TestCase):
    def setUp(self):
        css = read('static', 'css', 'theme-cfa.css')
        self.block = css[css.index('/* Shorter phone pages'):]
        self.phone = self.block[self.block.index('@media (max-width:600px){'):]

    def test_only_a_phone_changes(self):
        # What only a phone shows is hidden before the phone's own rules.
        before = self.block[:self.block.index('@media')]
        self.assertIn('.fs-fold,.pb-item-more,.pb-note-open,.pb-made-less{display:none;}', before)

    def test_waste_is_three_across(self):
        self.assertIn('.wt-grid{grid-template-columns:repeat(3,minmax(0,1fr))', self.phone)
        # A unit that isn't a piece (pounds, portions) is still said.
        self.assertIn("p.unit !== 'pc' ? 'has-unit'", read('static', 'js', 'waste-log.js'))
        self.assertIn('.wt-tile.has-unit .wt-u{display:block', self.phone)

    def test_an_answered_check_folds_and_opens_again(self):
        js = read('static', 'js', 'food-safety.js')
        fold = js[js.index('function fsFoldHtml'):js.index('function fsQuestionHtml')]
        for part in ('data-fs-open', 'aria-expanded', 'item.en', 'item.es', 'Yes · Sí', 'Coached · Entrenado', 'formatShortTime(a.t)'):
            self.assertIn(part, fold)
        self.assertRegex(js, r"closest\('\[data-fs-open\]'\)")
        self.assertIn('fsOpenAnswers.delete(id);\n    fsAfterChange', js)   # answering again folds it
        self.assertIn('Date.now() - fsLastAnswer.at < 350', js)             # a double tap answers one check

    def test_a_prep_item_is_one_row_with_its_details_behind_the_name(self):
        js = read('static', 'js', 'prep-board.js')
        for part in ('data-pb-open-item', 'data-pb-note', 'pb-made-less'):
            self.assertIn(part, js)
        self.assertRegex(self.phone, r'\.pb-item-row:not\(\.is-open\) :is\(\.pb-item-meta,\.pb-made-head\)\{display:none;\}')

    def test_touch_targets_stay_44(self):
        self.assertIn('.pb-made-btn{min-width:44px', self.phone)
        self.assertRegex(self.phone, r'\.fs-fold\{[^}]*min-height:44px')
        self.assertRegex(self.phone, r'\.wt-minus::after\{[^}]*inset:-6px -6px -10px -10px')


class PillsStayPut(unittest.TestCase):
    """Tim, Dec 25 2026, My PEAs: a pick redrew the row scrolled back to the
    left, "so you have to scroll back every single time"."""

    def left_after(self, was, now):
        """A row 300 wide of 100 wide pills, drawn again: where it is left."""
        src = read('static', 'js', 'launch-mode.js')
        code = src[src.index('function hubPillInView'):src.index("document.addEventListener('click'", src.index('function hubPillInView'))]
        js = code + """
        function row(o){
          const r = {scrollLeft: o.left || 0, clientWidth: 300, scrollWidth: o.pills.length * 100,
            getBoundingClientRect: () => ({left: 0, right: 300, width: 300})};
          r.children = o.pills.map((t, i) => ({textContent: t, getBoundingClientRect: () => ({left: i * 100 - r.scrollLeft, right: i * 100 + 100 - r.scrollLeft, width: 100})}));
          r.querySelector = () => r.children[o.pills.indexOf(o.on)] || null;
          return r;
        }
        const [was, now] = %s;
        const root = {rows: was ? [row(was)] : [], querySelectorAll(){ return this.rows; }};
        const keep = hubKeepPills(root, '.x');
        root.rows = [row(now)];
        keep();
        process.stdout.write(String(root.rows[0].scrollLeft));""" % json.dumps([was, now])
        return float(subprocess.run(['node', '-e', js], capture_output=True, text=True, check=True).stdout)

    def test_a_redraw_keeps_the_row_where_it_was(self):
        pills = list('ABCDEFGH')
        # the pill tapped is in sight: the row doesn't move
        self.assertEqual(self.left_after({'pills': pills, 'on': 'D', 'left': 350}, {'pills': pills, 'on': 'F'}), 350)
        # it was cut by the edge: brought whole into the middle
        self.assertEqual(self.left_after({'pills': pills, 'on': 'D', 'left': 350}, {'pills': pills, 'on': 'G'}), 500)
        # saved data coming in never pulls a scrolled row back to the pick
        self.assertEqual(self.left_after({'pills': pills, 'on': 'A', 'left': 350}, {'pills': pills, 'on': 'A'}), 350)
        # a new row, or someone else's: its own pick is in sight
        self.assertEqual(self.left_after(None, {'pills': pills, 'on': 'F'}), 400)
        self.assertEqual(self.left_after({'pills': list('XYZWVU'), 'on': 'U', 'left': 300}, {'pills': pills, 'on': 'A'}), 0)

    def test_every_page_that_redraws_a_pill_row_keeps_it(self):
        for name, sel in (('profiles', '.ph-chips'), ('our-why', '.ow-ladder'), ('team-schedule', '.ts-chips'), ('pea-board', '.psi-tabs')):
            src = read('static', 'js', name + '.js')
            self.assertIn(f"'{sel}')", src)
            self.assertIn('keepPills();', src[src.index(f"'{sel}')"):])


if __name__ == '__main__':
    unittest.main()
