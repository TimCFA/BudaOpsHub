"""The computer's tab row: the same for everyone since Dec 8 2026 (Tim: unify
how every role reaches things). Home, Set Ups, Lists, Waste, then the
Scoreboards, Talent, Plan, Requests and Culture menus, then Manage; each menu
lists only what the person can open (bottom-nav.js menus()).

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class TabOrder(unittest.TestCase):
    def test_tims_order(self):
        with open(os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html'), encoding='utf-8') as f:
            page = f.read()
        row = page[page.index('<div class="tabs" role="tablist">'):page.index('</div>\n  </div>', page.index('<div class="tabs" role="tablist">'))]
        tabs = re.findall(r'<button type="button" class="tab( [\w -]+)?"[^>]*data-view="(\w+)"[^>]*>([^<]+)', row)
        # One row for everyone since Dec 8 2026 (Tim: "the bottom bar to be the same for all levels",
        # every page reached the same way): the bar's places, the categories as menus (Leaderboards
        # its own since Dec 11 2026), Manage.
        items = re.findall(r'<button type="button" class="tab( [\w -]+)?"[^>]*data-view="(\w+)"[^>]*>([^<]+)|<div class="tab-group" data-cat="(\w+)">', row)
        shown = [(name.strip() or cat) for cls, view, name, cat in items
                 if not re.search(r'locked-only', cls or '') and view != 'roles']
        # Admin's menu after Culture (Tim, Dec 12 2026); it hides for anyone who can open none of it.
        self.assertEqual(shown, ['Home', 'Set Ups', 'lists', 'Waste', 'scoreboards', 'leaderboards', 'talent', 'plan', 'requests', 'culture', 'admin', 'Manage'])
        for gone in ('full-only', 'hc-only', 'pf-only', 'manager-only'):
            self.assertNotIn(gone, ' '.join(c for c, *_ in items))


if __name__ == '__main__':
    unittest.main()
