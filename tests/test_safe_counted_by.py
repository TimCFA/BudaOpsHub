"""Counted by on the Safe Count starts as whoever is signed in (Tim, Dec 23
2026: "a suggested auto assign for whoever signed in"), free to change.

Run: python3 -m unittest discover tests
Runs the page's own function in node. Names are made up.
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(ROOT, 'static', 'js', 'fohoe-and-safecount.js'), encoding='utf-8') as f:
    PAGE = f.read()
SUGGEST = re.search(r"let scCountedBySuggested.*?\n}\n", PAGE, re.S).group(0)


def run(steps):
    """What the box holds after each step."""
    js = """
const box = {value: ''}, out = [];
const document = {activeElement: null, getElementById: () => box};
let acUser = null;
""" + SUGGEST + ''.join(f'{s}; scSuggestCountedBy(); out.push(box.value);\n' for s in steps) + \
        'process.stdout.write(JSON.stringify(out));'
    return json.loads(subprocess.run(['node', '-e', js], capture_output=True, text=True, check=True).stdout)


JORDAN = "acUser = {name: 'Jordan Testcase', role: 'lead'}"
SAM = "acUser = {name: 'Sam Example', role: 'lead'}"


class CountedBy(unittest.TestCase):
    def test_starts_as_the_person_signed_in(self):
        self.assertEqual(run([JORDAN]), ['Jordan Testcase'])

    def test_follows_a_new_sign_in(self):
        self.assertEqual(run([JORDAN, 'acUser = null', SAM]), ['Jordan Testcase', '', 'Sam Example'])

    def test_a_typed_name_stays(self):
        self.assertEqual(run([JORDAN, "box.value = 'Alex Sample'", SAM])[1:], ['Alex Sample', 'Alex Sample'])

    def test_not_refilled_while_someone_is_typing(self):
        self.assertEqual(run([JORDAN, "box.value = ''; document.activeElement = box"])[1], '')

    def test_back_after_a_count_is_sent(self):
        self.assertEqual(run([JORDAN, "box.value = ''"])[1], 'Jordan Testcase')

    def test_the_manager_pin_has_no_name(self):
        self.assertEqual(run(["acUser = {name: '', role: 'manager'}"]), [''])

    def test_wired_to_every_count_and_to_signing_in(self):
        for fn in ('openSafeCountEntry', 'scSyncVisibility'):
            body = re.search(r'function ' + fn + r'\(\)\{.*?\n}\n', PAGE, re.S).group(0)
            self.assertIn('scSuggestCountedBy();', body)


if __name__ == '__main__':
    unittest.main()
