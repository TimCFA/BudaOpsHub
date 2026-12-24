"""Shorter phone pages (Tim, Dec 23 2026: "I don't like how much scrolling we
always have to do on the phone"; he picked Waste A, Food Safety B and Prep
Board B): three waste tiles across, an answered check on one line, a prep item
on one row. Phones only."""
import os
import re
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


if __name__ == '__main__':
    unittest.main()
