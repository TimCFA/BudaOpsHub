"""The log in page (Tim, Dec 19 2026: "Can we create log in page?"; of three
mock-ups he picked A, "Own page, number pad"; static/js/log-in.js,
static/css/log-in.css, prefix `lg`).

A device with nobody signed in lands on a page of its own: the number pad
on a touch screen (a team PIN goes in at its sixth digit), the box beside
the day's quote on a computer. While sign-in is required it opens on every
load with no Not now; otherwise once a day, with Not now. Never a store
device, a manager session or View as. Signing in is the sheet's own call.
"""
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


JS = read('static', 'js', 'log-in.js')
CSS = read('static', 'css', 'log-in.css')
PAGE = read('cfa-buda-ops-hub-complete.html')


class OnThePage(unittest.TestCase):
    def test_loaded_once_and_late(self):
        self.assertEqual(PAGE.count('<script src="/static/js/log-in.js" defer></script>'), 1)
        self.assertEqual(PAGE.count('<link rel="stylesheet" href="/static/css/log-in.css">'), 1)
        names = re.findall(r'<script src="/static/(?:js|forms)/([\w.-]+)\.js" defer>', PAGE)
        self.assertGreater(names.index('log-in'), names.index('early-paint'))
        self.assertIn('id="lgPage"', PAGE)
        self.assertIn('id="lgBody"', PAGE)
        self.assertIn('id="lgSide"', PAGE)


class WhoSeesIt(unittest.TestCase):
    def test_only_nobody_signed_in_never_view_as(self):
        self.assertIn("if(siIdentity.name || siIdentity.device) return false;", JS)
        self.assertIn("if(typeof launchManager !== 'undefined' && launchManager) return false;", JS)
        self.assertIn("if(typeof vaActive === 'function' && vaActive()) return false;", JS)

    def test_every_load_while_required_else_once_a_day(self):
        acc = read('static', 'js', 'accounts.js')
        self.assertIn("if(typeof hubLockedOut === 'function' && hubLockedOut() && typeof lgOpen === 'function') lgOpen();", acc)
        self.assertIn("else if(typeof siAskToday === 'function' && siAskToday()) siOpen();", acc)
        # The sheet opens the page in its place for someone not signed in.
        si = read('static', 'js', 'sign-in.js')
        self.assertIn("if(!siIdentity.name && !siIdentity.device && typeof lgOpen === 'function' && lgOpen(reason)) return;", si)
        # Caught up if the sign-in was known before this file ran.
        self.assertIn('lgCatchUp', JS)

    def test_not_now_only_when_it_changes_nothing(self):
        self.assertIn("function lgMayClose(){ return !(typeof hubLockedOut === 'function' && hubLockedOut()); }", JS)
        self.assertIn("${lgMayClose() ? '<button type=\"button\" class=\"ld-link lg-later\" data-lg-close>Not now</button>' : ''}", JS)


class ThePad(unittest.TestCase):
    def test_six_digits_go_in_by_themselves(self):
        self.assertIn('const LG_PIN_LEN = 6;', JS)
        self.assertIn('if(lgPin.length === LG_PIN_LEN) lgSignIn(lgPin);', JS)
        # A longer PIN (the manager or director PIN) on the keyboard's box.
        self.assertIn('data-lg-keyboard', JS)
        self.assertIn('data-lg-form', JS)

    def test_same_sign_in_as_the_sheet(self):
        self.assertIn('/api/manager/login', JS)
        self.assertIn("await acSignedIn(Object.assign({via: 'pin'}, data), true);", JS)
        self.assertIn("'lgGoogleBtn'", read('static', 'js', 'accounts.js'))

    def test_open_pages_at_its_foot(self):
        self.assertIn('data-lg-go="ourwhy"', JS)
        self.assertIn('data-lg-go="guides"', JS)

    def test_kitchen_spanish_in_the_glossary(self):
        es = read('static', 'js', 'spanish.js')
        for en in re.findall(r"lgEs\('([^']+)'\)", JS):
            self.assertIn(f"'{en}':", es, en)

    def test_touch_targets_and_motion(self):
        self.assertIn('.lg-key{width:72px;height:72px;', CSS)
        self.assertIn('@media (prefers-reduced-motion: no-preference)', CSS)
        self.assertNotIn('transition:all', CSS)


class WhatWentWrong(unittest.TestCase):
    def test_only_a_401_is_a_wrong_pin(self):
        # A server restarting (a deploy) answers 502: not a wrong PIN.
        js = open(os.path.join(os.path.dirname(__file__), '..', 'static/js/log-in.js'), encoding='utf-8').read()
        self.assertIn("res.status === 401 ? 'That PIN didn’t work. Try again.' : LG_NO_ANSWER", js)
        self.assertIn('LG_WAIT_MS', js)


if __name__ == '__main__':
    unittest.main()
