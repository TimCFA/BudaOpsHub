"""A page's Find box starts empty when the page is opened again.

Tim, Dec 19 2026: letters typed in Profiles' "Find someone" were still in
the box after he went to another page and came back. activateView clears
the page's search on an open (hubFreshSearch in navigation.js), never on a
redraw of the page already on screen.
"""
import json
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NAV = os.path.join(ROOT, 'static', 'js', 'navigation.js')


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


class FreshSearch(unittest.TestCase):
    def setUp(self):
        self.src = read(NAV)

    def test_called_only_on_an_open(self):
        self.assertIn('if(opened) hubFreshSearch(view);', self.src)
        at = self.src.index('if(opened) hubFreshSearch(view);')
        self.assertLess(self.src.index('const opened = '), at)

    def test_every_search_named_is_a_real_one(self):
        body = self.src[self.src.index('function hubFreshSearch'):self.src.index('function activateView')]
        names = set(re.findall(r"typeof (\w+) !== 'undefined'", body))
        self.assertIn('pfQuery', names)
        js = ''.join(read(os.path.join(ROOT, 'static', 'js', f)) for f in os.listdir(os.path.join(ROOT, 'static', 'js')) if f.endswith('.js'))
        for n in names:
            self.assertRegex(js, r'\blet [^;\n]*\b%s\s*=' % n, n)

    @unittest.skipUnless(shutil.which('node'), 'node not installed')
    def test_runs(self):
        body = self.src[self.src.index('function hubFreshSearch'):self.src.index('function activateView')]
        script = ("let pfQuery = 'Do', tsSearch = 'Jo', thFind = 'Al';\n" + body +
                  "hubFreshSearch('schedule');\n"
                  "const a = [pfQuery, tsSearch, thFind];\n"
                  "hubFreshSearch('headcount');\n"
                  "console.log(JSON.stringify(a.concat([pfQuery])));")
        out = subprocess.run(['node', '-e', script], capture_output=True, text=True, timeout=30)
        self.assertEqual(out.returncode, 0, out.stderr)
        self.assertEqual(json.loads(out.stdout), ['Do', '', 'Al', ''])


if __name__ == '__main__':
    unittest.main()
