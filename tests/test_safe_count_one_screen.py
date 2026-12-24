"""The Safe Count fits one phone screen while counting (Tim, Dec 23 2026: "I
don't like how much scrolling we always have to do"; he picked A).

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


PAGE = read('cfa-buda-ops-hub-complete.html').split('id="safecountView"')[1].split('id="prepboardView"')[0]
JS = read('static', 'js', 'fohoe-and-safecount.js')
CSS = read('static', 'css', 'safe-count.css')


class OneScreen(unittest.TestCase):
    def test_every_field_the_script_reads_is_on_the_page(self):
        ids = set(re.findall(r"getElementById\('((?:btnS|s)afeCount\w+)'\)", JS)) - {'btnSafeCountLogAll'}   # drawn with the log
        self.assertTrue(ids)
        for i in ids:
            self.assertIn(f'id="{i}"', PAGE, i)

    def test_every_box_has_a_name_and_a_place_for_what_it_comes_to(self):
        cells = re.findall(r'<div class="scf-cell">.*?</div>', PAGE)
        self.assertEqual(len(cells), 2 + 4 + 6)
        for c in cells:
            self.assertEqual(re.search(r'<label for="(\w+)"', c).group(1), re.search(r'<input[^>]* id="(\w+)"', c).group(1))
            if 'coin-input' in c or 'denom-input' in c:
                self.assertIn('class="denom-sub"', c)

    def test_a_phone_shows_the_form_alone_while_counting(self):
        self.assertIn("classList.toggle('is-counting', counting)", JS)
        self.assertRegex(CSS, r'@media \(max-width:600px\)\{\s*#safecountView\.is-counting #safeCountLogCard,#safecountView\.is-counting #safeOrderStatusRoot\{display:none;\}')

    def test_across_on_every_width(self):
        self.assertIn('.scf-bills{grid-template-columns:repeat(3,', CSS)
        self.assertIn('font:400 var(--fs-lead)', CSS)                 # 16px, so an iPhone never zooms in on a box

    def test_the_change_order_sits_under_the_counts(self):
        # Tim, Dec 24 2026: "One row under the counts"
        order = [PAGE.index(f'id="{i}"') for i in ('safeCountCard', 'safeOrderStatusRoot', 'safeCountLogCard')]
        self.assertEqual(order, sorted(order))

    def test_the_log_opens_on_three(self):
        self.assertIn('const SC_LOG_FIRST = 3;', JS)
        self.assertIn('scLogAll ? sorted : sorted.slice(0, SC_LOG_FIRST)', JS)


if __name__ == '__main__':
    unittest.main()
