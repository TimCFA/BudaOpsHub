"""The phone's keyboard (Tim, Oct 25 2026): on iOS it covered the sheet
being typed in (Add Team Member's name box). While it's up, open sheets sit
in the part of the screen still showing and the box scrolls into view.
Checked in a headless browser with a stand-in visual viewport when made;
this pins the wiring.

Run: python3 -m unittest discover tests
"""
import os
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class KeyboardSheets(unittest.TestCase):
    def test_wiring(self):
        js = read('static', 'js', 'state-and-utils.js')
        self.assertIn("window.visualViewport.addEventListener('resize', kbSync);", js)
        self.assertIn("root.style.setProperty('--vvb', Math.max(0, Math.round(hidden - vv.offsetTop)) + 'px');", js)
        self.assertIn("const kb = hidden > 120 && vv.scale <= 1.01;", js)   # not when zoomed in
        self.assertIn("el.scrollIntoView({block: 'center'});", js)
        css = read('static', 'css', 'theme-cfa.css')
        self.assertIn('.kb-open .overlay.active,.kb-open .si-sheet.active,.kb-open .rn-evs.is-open{box-sizing:border-box;padding-top:var(--vvt,0px);padding-bottom:var(--vvb,0px);}', css)
        self.assertIn('max-height:100%;overflow-y:auto;', css)

    def test_the_dim_always_covers_the_whole_screen(self):
        # An iPad with a keyboard attached (Tim, Dec 21 2026): the page showed undimmed under the pop-up.
        css = read('static', 'css', 'theme-cfa.css')
        for rule in [ln for ln in css.splitlines() if '.kb-open .overlay' in ln and '> .sheet' not in ln]:
            self.assertNotRegex(rule, r'[{;](height|inset|bottom):')

    def test_the_open_tab_comes_back_with_the_bar(self):
        # The bar is hidden while the keyboard is up, so its ink tile is placed again as it goes.
        self.assertIn("if(was && !kb) window.dispatchEvent(new Event('hub:kbclosed'));", read('static', 'js', 'state-and-utils.js'))
        self.assertIn("window.addEventListener('hub:kbclosed', placePill);", read('static', 'js', 'bottom-nav.js'))


class ResetsMargin(unittest.TestCase):
    def test_what_sits_under_the_rows_clears_the_ring(self):
        css = read('static', 'css', 'theme-cfa.css')
        self.assertIn('#allDayparts .su-sheet-list .su-zone-more,#allDayparts .su-sheet-list .su-resets-head,#allDayparts .su-sheet-list .su-reset{padding-left:var(--sp-lg);padding-right:var(--sp-lg);}', css)


if __name__ == '__main__':
    unittest.main()
