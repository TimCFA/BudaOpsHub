"""The tab menus open over the page on a computer (Tim's photos, Dec 3 2026).

The day look isolates the header and the tab row to paint the band behind them;
without a z-index, the page after them painted over an open tab menu."""
import re
import unittest
from pathlib import Path

CSS = (Path(__file__).resolve().parent.parent / 'static/css/theme-cfa.css').read_text()


def z_of(selector_tail):
    m = re.search(r'html:not\(\[data-theme="dark"\]\) \.app > ' + re.escape(selector_tail) + r'\{z-index:(\d+);\}', CSS)
    return int(m.group(1)) if m else None


class TabMenuLayer(unittest.TestCase):
    def test_band_layers_sit_above_the_page(self):
        tabs, hdr = z_of('.tabs-wrap'), z_of('.hdr')
        self.assertIsNotNone(tabs, 'the tab row needs a z-index or its menus open under the page')
        self.assertIsNotNone(hdr)
        self.assertGreater(hdr, tabs, "the header's menus open over the tab row")
        self.assertLess(hdr, 1000, 'sheets and pop-ups (1000 and up) still cover the band')


if __name__ == '__main__':
    unittest.main()
