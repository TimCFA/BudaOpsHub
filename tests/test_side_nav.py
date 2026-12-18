"""The computer's sidebar (Tim, Dec 15 2026: the tab row and its drop-downs
felt "very old and archaic"; he picked the sidebar, A of three mock-ups).

A computer only (a touch screen keeps the bar), drawn from the same PAGES,
CATS, BOARDS and can() as Hub and the bar, so the three never disagree.
"""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class TheSidebar(unittest.TestCase):
    def setUp(self):
        self.js = read('static', 'js', 'bottom-nav.js')
        self.css = read('static', 'css', 'side-nav.css')
        self.html = read('cfa-buda-ops-hub-complete.html')

    def test_its_stylesheet_loads_after_the_theme(self):
        self.assertIn('/static/css/side-nav.css', self.html)
        self.assertLess(self.html.index('/static/css/theme-cfa.css'), self.html.index('/static/css/side-nav.css'))

    def test_full_width_pages_stay_beside_it(self):
        # Set Ups and the Schedule Builder measure 100vw from 1160px; beside
        # the sidebar they take the width it leaves (Tim, Dec 15 2026: they
        # slid under it), and the stylesheet comes after theirs.
        for sheet in ('main.css', 'schedule-builder.css'):
            self.assertLess(self.html.index('/static/css/' + sheet), self.html.index('/static/css/side-nav.css'))
        self.assertIn('#positionsView,#builderView{--snav-room:calc(100vw - var(--snav-w));width:var(--snav-room);margin-left:calc(50% - var(--snav-room) / 2)', self.css)

    def test_needs_you_not_twice(self):
        self.assertIn("goTos(who, BAR.concat('wastelog', 'needsyou'), SIDE_GOTOS)", self.js)

    def test_lists_lights_up_as_one_row(self):
        # Tim, Dec 15 2026: "Highlight is acting weird": the arrow had a
        # square of its own with a text chevron off its centre.
        self.assertIn("<span class=\"snav-chev\">${svg('chev', 16)}</span>", self.js)
        self.assertIn('.snav-h-top:hover{background:var(--inset);}', self.css)
        self.assertIn('.snav-h-top .snav-it:hover,.snav-tog:hover{background:transparent;}', self.css)
        # Lists' arrow ends where every other arrow, a count and "/" end (Dec 18 2026).
        self.assertIn('.snav-tog .snav-chev{margin-left:0;}', self.css)

    def test_a_computer_only(self):
        # Hidden by default; shown only where there is hover or a fine pointer,
        # which a phone or an iPad (hover:none and pointer:coarse) never has.
        self.assertTrue(self.css.lstrip().startswith('/*'))
        first = self.css.index('.snav{display:none;}')
        block = self.css.index('@media (hover:hover), (pointer:fine){')
        self.assertLess(first, block)
        inside = self.css[block:]
        self.assertIn('.tabs-wrap{display:none;}', inside)
        self.assertIn('body{padding-left:var(--snav-w);}', inside)
        self.assertIn('body.tm-full .snav{display:none;}', self.css)

    def test_folds_to_a_rail_under_1100(self):
        self.assertIn('(hover:hover) and (max-width:1099px), (pointer:fine) and (max-width:1099px)', self.css)
        self.assertRegex(self.css, r'max-width:1099px\)\{\s*:root\{--snav-w:72px;\}')

    def test_drawn_from_the_hubs_own_lists(self):
        side = self.js[self.js.index('function side()'):self.js.index("nav.addEventListener('click'")]
        self.assertIn('CATS', side)
        self.assertIn('goTos(', side)
        self.assertIn("can('manage')", side)
        cat = self.js[self.js.index('function sideCat('):self.js.index('function side()')]
        self.assertIn('hubGroupViews(cat).filter(v => can(v))', cat)
        self.assertIn('BOARDS.filter(boardShown)', cat)
        # Drawn every time the bar is.
        sync = self.js[self.js.index('function sync()'):self.js.index("bar.addEventListener('click'")]
        self.assertIn('side();', sync)

    def test_needs_you_only_while_something_waits(self):
        self.assertIn("n && can('needsyou') ? sideItem('needsyou'", self.js)

    def test_lists_opens_the_last_list_like_the_bar(self):
        self.assertIn("g.dataset.snavGo === 'lists' ? lastList() : g.dataset.snavGo", self.js)

    def test_find_is_hubs_one_search(self):
        self.assertIn("if(e.target.closest('[data-snav-find]')){ hubOpenSearch(); return; }", self.js)

    def test_signed_out_with_sign_in_required_keeps_its_three(self):
        self.assertIn("if(who === 'locked'){", self.js)

    def test_open_categories_are_kept_on_the_device(self):
        self.assertIn("const SIDE_OPEN_KEY = 'cfaBudaSideOpen';", self.js)

    def test_no_new_colours(self):
        self.assertIsNone(re.search(r'#[0-9a-fA-F]{3,8}\b', self.css))


if __name__ == '__main__':
    unittest.main()
