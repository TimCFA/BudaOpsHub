"""Design rules (Tim, Dec 13 2026, from the ChatGPT design review he said yes to).

- Two typefaces only: every font-family in the stylesheets, scripts and page
  is a token (--font-display, --font-ui, or a page's own alias of them),
  inherit, or the system monospace stack. The page downloads Zilla Slab and
  Figtree from Google Fonts and nothing else.
- The font tokens never refer to themselves (a regex once turned --font-ui
  into var(--font-ui) and every word fell back to Times).
- "Not saved yet": a chip in the header while a change hasn't reached the
  server, wired to saveState, with its kitchen Spanish in the glossary.
- Search from any screen: one header button and "/" open Hub's Find box;
  a search matches every word typed, in any order, accents ignored.
"""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
CSS = os.path.join(ROOT, 'static', 'css')
JS = os.path.join(ROOT, 'static', 'js')
PAGE = os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html')


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def sources():
    for d, ext in ((CSS, '.css'), (JS, '.js')):
        for name in sorted(os.listdir(d)):
            if name.endswith(ext) and not name.endswith('.gen.css'):
                yield os.path.join(d, name)
    yield PAGE


ALLOWED = re.compile(r"^(var\(--(font|ps|tm)-(ui|display)(,[^)]*)?\)|inherit|ui-monospace,\s*(SFMono-Regular,\s*Menlo,\s*)?monospace)\s*(!important)?$")


class TwoTypefaces(unittest.TestCase):
    def test_every_font_family_is_a_token(self):
        bad = []
        for path in sources():
            for m in re.finditer(r'font-family\s*:\s*([^;}"`]+)', read(path)):
                val = m.group(1).strip()
                if '${' in val or val.startswith('var(--font-ui,system-ui)'):
                    continue
                if not ALLOWED.match(val):
                    bad.append(f'{os.path.basename(path)}: {val}')
        self.assertEqual(bad, [], 'Use var(--font-display) or var(--font-ui)')

    def test_only_the_two_fonts_are_downloaded(self):
        links = re.findall(r'fonts\.googleapis\.com/css2\?([^"]+)"', read(PAGE))
        self.assertEqual(len(links), 1)
        families = sorted(f.split(':')[0] for f in re.findall(r'family=([^&]+)', links[0]))
        self.assertEqual(families, ['Figtree', 'Zilla+Slab'])

    def test_font_tokens_are_not_circular(self):
        theme = read(os.path.join(CSS, 'theme-cfa.css'))
        for token in ('--font-ui', '--font-display'):
            m = re.search(re.escape(token) + r'\s*:\s*([^;]+);', theme)
            self.assertIsNotNone(m, token)
            self.assertNotIn('var(', m.group(1), token)
        self.assertIn("--font-ui:'Figtree'", theme)
        self.assertIn("--font-display:'Zilla Slab'", theme)
        for name in ('pass.css', 'timers.css'):
            for m in re.finditer(r'--(\w+)-(ui|display)\s*:\s*([^;]+);', read(os.path.join(CSS, name))):
                self.assertNotIn(f'var(--{m.group(1)}-{m.group(2)}', m.group(3), name)


class NotSavedYet(unittest.TestCase):
    def test_chip_in_header_hidden_until_needed(self):
        page = read(PAGE)
        m = re.search(r'<button[^>]*id="hdrUnsaved"[^>]*>', page)
        self.assertIsNotNone(m)
        self.assertIn(' hidden', m.group(0))
        self.assertIn('Not saved yet', page)

    def test_wired_to_the_save(self):
        st = read(os.path.join(JS, 'storage.js'))
        self.assertIn('function saveSignalSync(', st)
        body = re.search(r'function saveState\(\)\{[\s\S]*?\n\}\n', st).group(0)
        self.assertIn('saveSignalSync(ok)', body)
        self.assertIn('saveStartedAt = Date.now()', body)
        self.assertIn("addEventListener('online'", st)
        # Shown only for a failed save or a slow one, never on every save.
        self.assertRegex(st, r'const on = saveFailing \|\| slow;')

    def test_kitchen_spanish(self):
        es = read(os.path.join(JS, 'spanish.js'))
        self.assertIn("'Not saved yet':", es)
        self.assertIn("'Not saved yet. It sends by itself when the signal is back.':", es)


class SearchAnywhere(unittest.TestCase):
    def test_header_button_and_slash_open_hubs_find(self):
        page = read(PAGE)
        self.assertRegex(page, r'<button[^>]*id="hdrSearch"[^>]*aria-label="Find a page"')
        nav = read(os.path.join(JS, 'bottom-nav.js'))
        self.assertIn('function hubOpenSearch()', nav)
        self.assertIn("getElementById('hdrSearch')", nav)
        self.assertIn("e.key !== '/'", nav)
        # One search: the header opens Hub's box, it doesn't keep its own.
        self.assertNotIn('id="hdrSearchInput"', page)

    def test_every_word_in_any_order(self):
        nav = read(os.path.join(JS, 'bottom-nav.js'))
        self.assertIn('words.every(w => hay.includes(w))', nav)
        self.assertIn("normalize('NFD')", nav)
        forms = re.search(r"forms: \{[^}]*\}", nav).group(0)
        self.assertIn('time punch', forms)
        schedule = re.search(r"schedule: \{[^}]*\}", nav).group(0)
        self.assertIn('my schedule', schedule)


if __name__ == '__main__':
    unittest.main()
