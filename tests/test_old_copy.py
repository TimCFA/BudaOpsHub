"""An old copy of the page reloads itself (Tim, Dec 24 2026): an iPhone kept
reopening a days-old copy of Set Ups that ran the day's scripts and broke.
The page carries its tag, the first load's answer the tag of the page as it
is now (app.py `_page_now`), and hubOldCopy in storage.js reloads once.

Run: python3 -m unittest discover tests
"""
import json
import os
import re
import subprocess
import sys
import unittest
from unittest import mock

ROOT = os.path.join(os.path.dirname(__file__), '..')
sys.path.insert(0, ROOT)
import app as appmod  # noqa: E402

STORAGE = open(os.path.join(ROOT, 'static', 'js', 'storage.js'), encoding='utf-8').read()


class Server(unittest.TestCase):
    def test_the_page_and_the_load_carry_the_same_tag(self):
        c = appmod.app.test_client()
        tag = re.search(r'<meta name="hub-page" content="([0-9a-f]{16})">', c.get('/setups').get_data(as_text=True)).group(1)
        with mock.patch.object(appmod, '_ensure_cache', return_value=True), \
                mock.patch.object(appmod, '_refresh_if_due'), mock.patch.object(appmod, '_lists_upkeep_if_due'):
            for locked in (False, True):
                with mock.patch.object(appmod, '_locked_out', return_value=locked):
                    self.assertEqual(c.post('/api/state/load', json={}).get_json()['page'], tag)

    def test_the_tag_follows_the_page(self):
        self.assertNotEqual(appmod._page_tag('a'), appmod._page_tag('b'))


HARNESS = r"""
const code = require('fs').readFileSync(0, 'utf8');
const run = async ({mine, now, served, last, noStore, down}) => {
  const out = {reloads: 0, notes: [], bar: 0, asked: 0};
  const kept = {cfaBudaAutoReload: last ? String(Date.now() - last) : null};
  const window = {stuckCheck: {report: (k, x) => out.notes.push([k, x.n]), rescue: () => out.bar++}};
  const env = {window, stuckCheck: window.stuckCheck,
    document: {querySelector: () => mine ? {content: mine} : null},
    location: {pathname: '/setups', search: '', reload: () => out.reloads++},
    sessionStorage: {getItem: k => { if(noStore) throw 1; return kept[k]; }, setItem: (k, v) => { if(noStore) throw 1; kept[k] = v; }},
    fetch: async () => { out.asked++; if(down) throw new Error('offline'); return {ok: true, text: async () => served ? `<meta name="hub-page" content="${served}">` : '<html>'}; }};
  const f = new Function(...Object.keys(env), 'setTimeout', code + '; return hubOldCopy;')(...Object.values(env), fn => { if(/reload/.test(String(fn))) fn(); return 1; });
  out.stops = await f(now ? {page: now} : {});
  out.stopsAgain = await f({page: 'ffff'});       // a later load (a manager signing in) never asks again
  return out;
};
(async () => {
  const r = {};
  r.current = await run({mine: 'bb', now: 'bb', served: 'bb'});
  r.untagged = await run({now: 'bb', served: 'bb'});
  r.older = await run({mine: 'aa', now: 'bb', served: 'bb'});
  r.again = await run({mine: 'aa', now: 'bb', served: 'bb', last: 60000});
  r.later = await run({mine: 'aa', now: 'bb', served: 'bb', last: 200000});
  r.overlap = await run({mine: 'aa', now: 'bb', served: 'aa'});
  r.offline = await run({mine: 'aa', now: 'bb', down: true});
  r.oldServer = await run({mine: 'aa', served: 'bb'});
  r.noStore = await run({mine: 'aa', now: 'bb', served: 'bb', noStore: true});
  console.log(JSON.stringify(r));
})();
"""


class Page(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        code = re.search(r'let hubOldAsked = null;.*?(?=\nif\(window\.stateEarlyLoad\))', STORAGE, re.S).group(0)
        r = subprocess.run(['node', '-e', HARNESS], input=code, capture_output=True, text=True, check=True)
        cls.r = json.loads(r.stdout)

    def test_the_current_page_does_nothing(self):
        self.assertEqual(self.r['current'], {'reloads': 0, 'notes': [], 'bar': 0, 'asked': 0, 'stops': False, 'stopsAgain': False})

    def test_an_old_page_reloads_once(self):
        for case in ('untagged', 'older', 'later'):
            got = self.r[case]
            self.assertEqual((got['reloads'], got['notes'], got['bar'], got['stops']), (1, [['old', 1]], 0, True), case)

    def test_still_old_after_a_reload_it_says_so_and_opens(self):
        for case in ('again', 'noStore'):
            got = self.r[case]
            self.assertEqual((got['reloads'], got['notes'], got['bar'], got['stops']), (0, [['old', 2]], 1, False), case)

    def test_never_reloads_for_nothing(self):
        for case in ('overlap', 'offline', 'oldServer'):
            got = self.r[case]
            self.assertEqual((got['reloads'], got['notes'], got['bar'], got['stops']), (0, [], 0, False), case)

    def test_it_runs_before_any_saved_data_is_used(self):
        load = STORAGE[STORAGE.index('async function loadState(){'):]
        self.assertLess(load.index('await hubOldCopy(loaded)'), load.index('applyStateData(data)'))


if __name__ == '__main__':
    unittest.main()
