"""Progress the hub's one way (Tim, Dec 14 2026: "I don't like the thin
lines that we so frequently use through the site to measure progress or
amounts"; of four mock-ups he picked D, "By job").

A ring says how much of one thing is done (6 of 9, 82% against a goal); a
bold bar, the number inside, compares rows. Both live once in theme-cfa.css
("Progress: rings and bold bars": .hub-ring, .hub-meter). No stylesheet may
draw a progress bar, track or meter thinner than 12px again.
"""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
CSS = os.path.join(ROOT, 'static', 'css')
JS = os.path.join(ROOT, 'static', 'js')

# Not progress or amounts: a shift's span on the Schedule Builder's day line.
NOT_PROGRESS = {'.sd-track'}
# Scoreboards → Systems is reworked in its own pull request (#481), which
# brings .sy-bar onto the ring and the bold bar.
ELSEWHERE = {'systems.css'}
MIN_PX = 12


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


class ThePieces(unittest.TestCase):
    def setUp(self):
        self.css = read(os.path.join(CSS, 'theme-cfa.css'))

    def test_ring_and_bold_bar_are_in_the_theme(self):
        self.assertIn('Progress: rings and bold bars', self.css)
        for rule in ('.hub-ring{', '.hub-ring::before', '.hub-ring.is-sm{', '.hub-ring.is-on-navy{',
                     '.hub-ring.has-goal::after', '.hub-meter{', '.hub-meter > b{', '.hub-meter.is-low > b{',
                     '.hub-meter > s{', '.hub-meter.is-on-navy{'):
            self.assertIn(rule, self.css, rule)

    def test_tones_are_the_status_tokens(self):
        for piece in ('hub-ring', 'hub-meter'):
            for tone, token in (('good', '--good'), ('warn', '--warn'), ('bad', '--bad')):
                self.assertRegex(self.css, r'\.%s\.is-%s\{--c:var\(%s\);\}' % (piece, tone, token))

    def test_the_bold_bar_is_bold(self):
        rule = re.search(r'\.hub-meter\{[^}]*\}', self.css).group(0)
        self.assertGreaterEqual(int(re.search(r'height:(\d+)px', rule).group(1)), 22)


class NoThinLines(unittest.TestCase):
    def test_no_progress_bar_under_12px(self):
        thin = []
        for name in sorted(os.listdir(CSS)):
            if not name.endswith('.css') or name in ELSEWHERE:
                continue
            text = re.sub(r'/\*.*?\*/', '', read(os.path.join(CSS, name)), flags=re.S)
            for m in re.finditer(r'([^{}]+)\{([^{}]*)\}', text):
                sel, body = m.group(1).strip(), m.group(2)
                if not re.search(r'(bar|track|progress|meter|pips)\b', sel):
                    continue
                if any(n in sel for n in NOT_PROGRESS):
                    continue
                h = re.search(r'(?<![-\w])height:\s*(\d+(?:\.\d+)?)px', body)
                if h and float(h.group(1)) < MIN_PX:
                    thin.append(f'{name}: {sel[:60]} {h.group(0)}')
        self.assertEqual(thin, [])

    def test_home_and_zone_resets_draw_rings(self):
        rn = read(os.path.join(JS, 'right-now.js'))
        self.assertIn('function rnRingHtml', rn)
        self.assertNotIn('rn-bar', rn)
        zp = read(os.path.join(JS, 'zone-page.js'))
        self.assertIn('function zrRing', zp)
        self.assertIn('function zrMeter', zp)
        self.assertNotIn('rn-bar', zp)


if __name__ == '__main__':
    unittest.main()
