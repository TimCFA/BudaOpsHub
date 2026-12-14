"""Home on one screen (Tim, Dec 13 2026, mock-up A "Tightened"): on a phone
every piece of Home stays, only smaller, so a director's Home fits above the
bar. CSS only, at the foot of theme-cfa.css; the badge carries initials."""
import os, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def read(p):
    with open(os.path.join(ROOT, p), encoding='utf-8') as f: return f.read()

class HomeOnOneScreen(unittest.TestCase):
    def setUp(self):
        css = read('static/css/theme-cfa.css')
        self.block = css.split('/* ===== Home on one screen')[1]

    def test_phones_only(self):
        self.assertIn('@media (max-width:520px){', self.block)
        self.assertIn('@media (max-width:600px){', self.block)
        self.assertNotIn('@media (min-width', self.block)          # an iPad or a computer keeps the roomier Home

    def test_header_is_one_row(self):
        self.assertIn('.hdr{flex-wrap:nowrap;', self.block)
        # The icon alone, Back to me's too: the navy bar over the page says it in
        # words, and the header's words pushed the title under the button (Dec 13 2026).
        self.assertIn('.va-btn span{display:none;}', self.block)
        self.assertIn("btn.setAttribute('aria-label', back ? 'Back to me' : 'View as');", read('static/js/view-as.js'))
        self.assertIn('#initialsBadge.is-person .ib-ini{display:inline;}', self.block)
        self.assertIn('#hdrWasteOf{display:none;}', self.block)

    def test_every_piece_stays(self):
        # Tightened, not taken away: the quote, the banner and the boxes stay on the page.
        for gone in ('.home-quote-box{display:none', '.rn-hero{display:none', '.rn-box{display:none', '.rn-boxes{display:none'):
            self.assertNotIn(gone, self.block)
        self.assertIn('.rn-top:not(.is-switch){display:none;}', self.block)   # the kitchen iPad's Front / Back switch stays

    def test_badge_carries_initials(self):
        src = read('static/js/state-and-utils.js').split('function renderInitialsBadge(){')[1].split('\n}\n')[0]
        self.assertIn('<span class="ib-name">', src)
        self.assertIn('<span class="ib-ini" aria-hidden="true">', src)
        self.assertIn("badge.classList.toggle('is-person', !!ini);", src)

if __name__ == '__main__':
    unittest.main()
