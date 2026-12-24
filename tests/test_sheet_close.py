"""A way out of every sheet, always in sight (Tim, Dec 23 2026, stuck on a
sheet that filled his phone: "Can't navigate off this"). A sheet with no close
button in its head has a round one above it, drawn on the overlay, so every
overlay must close on a tap on itself."""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*path):
    with open(os.path.join(ROOT, *path), encoding='utf-8') as f:
        return f.read()


JS = {n: read('static', 'js', n) for n in os.listdir(os.path.join(ROOT, 'static', 'js')) if n.endswith('.js')}
ALL_JS = '\n'.join(JS.values())
CSS = read('static', 'css', 'theme-cfa.css')
PAGE = read('cfa-buda-ops-hub-complete.html')


class SheetClose(unittest.TestCase):
    def test_the_button_sits_above_any_sheet_without_its_own(self):
        self.assertIn('.overlay.active:where(:not(.su-pick,.si-sheet,.has-close))::before,.tm-layer:not([hidden])::before{', CSS)
        rule = re.search(r'\.tm-layer:not\(\[hidden\]\)::before\{(content[^}]*)\}', CSS).group(1)
        self.assertIn('width:44px;height:44px', rule)
        self.assertIn('flex:none', rule)                    # a long sheet gives way, never the button

    def test_every_overlay_closes_on_a_tap_on_itself(self):
        for oid in re.findall(r'class="overlay[^"]*" id="(\w+)"', PAGE + ALL_JS):
            with self.subTest(oid):
                closes = (f"e.target === document.getElementById('{oid}')" in ALL_JS
                          or f"e.target===document.getElementById('{oid}')" in ALL_JS
                          or f"t.id === '{oid}'" in ALL_JS
                          or re.search(rf"getElementById\('{oid}'\)\.addEventListener\('click', ?(?:async )?\(?(?:e|function)[^\n]*(?:\n[^\n]*){{0,3}}e\.target === e\.currentTarget", ALL_JS)
                          or oid in ('wasteItemModal', 'wasteCountModal', 'siSheet'))
                self.assertTrue(closes, f'{oid} has no way out on a tap outside')
        self.assertEqual(ALL_JS.count("e.target === modal"), 2)      # the waste item and count sheets
        for name, js in JS.items():
            if re.search(r"className = 'overlay (?!su-pick)", js):
                with self.subTest(name):
                    self.assertRegex(js, r"e\.target === (?:el|sheet)\b|e\.target\.id === '\w+Modal'")

    def test_a_head_with_a_close_button_stays_in_sight(self):
        self.assertIn('.su-sheet-head,.su-pick-head,.si-head,.ap-head,.mp-head{position:sticky;top:0;', CSS)
        self.assertRegex(read('static', 'css', 'pass.css'), r'\.ps-sheethead\{position:sticky')
        self.assertRegex(read('static', 'css', 'huddle.css'), r'\.hd-sheet-x\{position:sticky;top:0')
        self.assertEqual(JS['huddle.js'].count('class="hd-sheet-x" data-hd-cancel'), 2)
        self.assertIn('.rn-evs-x{position:sticky;top:0', CSS)


if __name__ == '__main__':
    unittest.main()
