"""A sheet holds the page still (Tim, Dec 2 2026: with Edit Home open on his
iPhone, a swipe scrolled Home underneath and the sheet felt stuck).

html carries overflow-x:hidden, so html, not body, is the page's scroller:
body{overflow:hidden} held nothing. The lock is html:has(<an open sheet>)
in theme-cfa.css; every sheet family's open state is on it, and a sheet
taller than the screen scrolls inside itself without handing the swipe on.
Checked in Chromium at phone size when it was written; iOS can't run here.

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


CSS = read('static', 'css', 'theme-cfa.css')


def lock_selectors():
    m = re.search(r'((?:html:has\([^)]*(?:\([^)]*\)[^)]*)*\),?\s*)+)\{overflow:hidden;\}', CSS)
    assert m, 'no html:has(...) scroll lock in theme-cfa.css'
    return m.group(1)


class SheetHoldsThePage(unittest.TestCase):
    def test_lock_is_on_html(self):
        lock = lock_selectors()
        for sel in ['.overlay.active', '.ps-scrim', '.ap-scrim', '.mp-scrim', '.rn-evs.is-open',
                    '.tm-layer:not([hidden])', '.su-sheet-backdrop', '.uo-zoom']:
            self.assertIn(sel, lock)

    def test_every_body_lock_class_is_on_html_too(self):
        # A sheet that marks body while open (body.x{overflow:hidden}) is
        # held by the html lock too, or it holds nothing.
        lock = lock_selectors()
        classes = set()
        for name in os.listdir(os.path.join(ROOT, 'static', 'css')):
            if name.endswith('.css') and '.gen.' not in name:
                classes |= set(re.findall(r'body\.([\w-]+)\{overflow:hidden;?\}', read('static', 'css', name)))
        self.assertTrue(classes)
        for c in sorted(classes):
            self.assertIn('body.' + c, lock, c)

    def test_sheets_scroll_inside_themselves(self):
        self.assertIn(':where(.overlay){overscroll-behavior:contain;}', CSS)
        rule = re.search(r':where\(\.overlay\) > :where\(\.sheet\)[^{]*\{([^}]*)\}', CSS)
        self.assertTrue(rule)
        for d in ['max-height:100%', 'overflow-y:auto', 'overscroll-behavior:contain']:
            self.assertIn(d, rule.group(1))

    def test_edit_home_opens_at_its_top(self):
        self.assertIn('first.focus({preventScroll: true})', read('static', 'js', 'home-edit.js'))


if __name__ == '__main__':
    unittest.main()
