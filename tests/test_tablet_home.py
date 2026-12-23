"""Home on one screen on a tablet (Tim, Dec 19 2026: "on a tablet i would
love for more information to fit on one screen without having to scroll";
he picked mock-up B, "so everything fits symmetrically and cleanly").

A touch screen from 860px: the quote and the banner side by side at the
same height, the day under them in the same two equal columns. CSS only,
at the foot of theme-cfa.css; a computer keeps its roomier Home."""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def block():
    with open(os.path.join(ROOT, 'static', 'css', 'theme-cfa.css'), encoding='utf-8') as f:
        css = f.read()
    start = css.index('Home on one screen on a tablet')
    m = re.search(r'@media \(min-width:860px\) and \(hover:none\) and \(pointer:coarse\)\{(.*?)\n\}', css[start:], re.S)
    assert m, 'the tablet block sits under a touch-only media query'
    return m.group(1)


class TabletHome(unittest.TestCase):
    def test_touch_tablets_only(self):
        # A computer (hover) never gets it: the rules sit under the touch query.
        self.assertIn('#homeView.active{display:grid', block())

    def test_two_equal_columns_top_and_bottom(self):
        b = block()
        self.assertIn('#homeView.active{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr)', b)
        self.assertRegex(b, r'#homeView \.rn-cols,#homeView \.rn-cols\.is-one\{[^}]*grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)')

    def test_quote_and_banner_share_a_row_at_one_height(self):
        b = block()
        self.assertRegex(b, r'\.home-quote-box\{grid-column:1;grid-row:2;align-self:stretch')
        self.assertRegex(b, r'\.rn-hero\{grid-column:2;grid-row:2;align-self:stretch')

    def test_kitchen_switch_stays(self):
        b = block()
        self.assertIn('.rn-top:not(.is-switch){display:none;}', b)
        self.assertIn('.rn-top.is-switch{grid-column:1 / -1', b)

    def test_the_bands_fade_stops_above_the_title(self):
        # The slimmer header is on every page: its fade ran 30px past it, over the title.
        self.assertRegex(block(), r'body \.app > \.hdr::before\{bottom:-6px;')


if __name__ == '__main__':
    unittest.main()
