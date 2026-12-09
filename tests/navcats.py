"""Where a page lives (Tim, Dec 8 2026: one way around for everyone). Reads
bottom-nav.js's CATS, the one list the Hub, the computer's menus and the
bar's Lists go by, so a test can say "Timers is under Lists" without pinning
markup."""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def cats():
    with open(os.path.join(ROOT, 'static', 'js', 'bottom-nav.js'), encoding='utf-8') as f:
        js = f.read()
    block = js[js.index('const CATS = ['):]
    block = block[:block.index('];')]
    out = {}
    for key, views in re.findall(r"\{key: '(\w+)'[^}]*?views: \[([^\]]*)\]", block):
        out[key] = re.findall(r"'(\w+)'", views)
    return out


def cat_of(view):
    for key, views in cats().items():
        if view in views:
            return key
    return None


def menu_on_computer(cat):
    """The computer's row carries the category as a menu filled from CATS."""
    with open(os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html'), encoding='utf-8') as f:
        return f'<div class="tab-group" data-cat="{cat}">' in f.read()
