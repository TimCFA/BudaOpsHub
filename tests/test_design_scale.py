"""Type and spacing scale (Tim, Dec 13 2026: "A" of the outside design
review's unified design language, which he said yes to).

The scale is tokens at the top of theme-cfa.css (--fs-* by job, --sp-*), and
the px values they stand for. The stylesheets held 95 font sizes and about
400 paddings when the scale came in, so this is a ratchet, not a sweep: a
stylesheet may never hold more off-scale sizes or spacings than it did
(BASELINE), and a new stylesheet holds none. When a page is reworked and
its count falls, lower its number here so it stays down.

Off the scale: a font-size in px that isn't one of FONT_SIZES (or in rem /
em), a padding, margin or gap in px that isn't one of SPACES. A var(),
calc(), clamp() or % is never counted.
"""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
CSS = os.path.join(ROOT, 'static', 'css')

FONT_SIZES = {10, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 28, 34, 44}
SPACES = {0, 1, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 28, 32, 40, 48, 56, 64}

# Off-scale (font sizes, spacings) per stylesheet on Dec 13 2026 (main 4ba59da).
BASELINE = {
    'celebrate.css': (0, 2),
    'dark.css': (0, 0),
    'form-board.css': (10, 12),
    'hospitality.css': (1, 3),
    'huddle.css': (19, 23),
    'leaderboards.css': (6, 4),
    'main.css': (100, 120),
    'my-points.css': (2, 2),
    'our-why.css': (6, 5),
    'pass.css': (18, 35),
    'pea-board.css': (23, 13),
    'points.css': (6, 14),
    'position-guides.css': (16, 5),
    'schedule-builder.css': (19, 40),
    'scoreboard-week.css': (10, 6),
    'systems.css': (3, 1),
    'tenure.css': (2, 0),
    'theme-cfa.css': (287, 234),
    'timers.css': (10, 5),
    'trainee-hours.css': (36, 16),
    'trials.css': (3, 6),
    'turnover-trend.css': (8, 10),
    'vendors.css': (28, 5),
    'waste-period.css': (8, 7),
    'week.css': (17, 11),
}


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def off_scale(text):
    fonts = spaces = 0
    for m in re.finditer(r'(?<![-\w])font-size\s*:\s*([^;}]+)', text):
        v = m.group(1).replace('!important', '').strip()
        if '(' in v or v in ('inherit', 'smaller', 'larger') or v.endswith('%'):
            continue
        px = re.fullmatch(r'(\d*\.?\d+)px', v)
        if not px or float(px.group(1)) not in FONT_SIZES:
            fonts += 1
    for m in re.finditer(r'(?<![-\w])(?:padding|margin|gap|row-gap|column-gap)(?:-(?:top|right|bottom|left|inline|block)(?:-start|-end)?)?\s*:\s*([^;}]+)', text):
        v = m.group(1).replace('!important', '').strip()
        if '(' in v:
            continue
        for t in v.split():
            px = re.fullmatch(r'-?(\d*\.?\d+)px', t)
            if px and float(px.group(1)) not in SPACES:
                spaces += 1
    return fonts, spaces


def stylesheets():
    for name in sorted(os.listdir(CSS)):
        if name.endswith('.css') and not name.endswith('.gen.css'):
            yield name


class TheScale(unittest.TestCase):
    def test_tokens_are_the_scale(self):
        theme = read(os.path.join(CSS, 'theme-cfa.css'))
        sizes = {int(v) for v in re.findall(r'--fs-[\w-]+:(\d+)px', theme)}
        self.assertEqual(sizes, FONT_SIZES)
        steps = {int(v) for v in re.findall(r'--sp-[\w-]+:(\d+)px', theme)}
        self.assertTrue(steps <= SPACES, steps - SPACES)
        self.assertIn('--fs-body:14px', theme)

    def test_no_stylesheet_adds_off_scale_values(self):
        grew = []
        for name in stylesheets():
            fonts, spaces = off_scale(read(os.path.join(CSS, name)))
            was = BASELINE.get(name, (0, 0))
            if fonts > was[0]:
                grew.append(f'{name}: {fonts} font sizes off the scale (was {was[0]})')
            if spaces > was[1]:
                grew.append(f'{name}: {spaces} spacings off the scale (was {was[1]})')
        self.assertEqual(grew, [], 'Use a --fs-* / --sp-* token or a value on the scale (theme-cfa.css)')

    def test_the_counter_sees_what_it_should(self):
        self.assertEqual(off_scale('a{font-size:12.5px;padding:3px 8px}'), (1, 1))
        self.assertEqual(off_scale('a{font-size:var(--fs-meta);padding:var(--sp-xs) 10px;margin:-6px}'), (0, 0))
        self.assertEqual(off_scale('a{font-size:.9rem;gap:calc(4px + 1vw)}'), (1, 0))


if __name__ == '__main__':
    unittest.main()
