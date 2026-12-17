"""Sync by changes (Dec 17 2026, Render's bandwidth): /api/state/sync sends a
section's latest changes in place of the whole section to a page that asks
(`deltas`), with a checksum the page checks (stateTakeDeltas in storage.js).

Run: python3 -m unittest discover tests
"""
import json
import os
import subprocess
import sys
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
sys.path.insert(0, ROOT)
import app as appmod  # noqa: E402
from state_patch import canon  # noqa: E402

store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        if self.path in store:
            return store[self.path]
        prefix = self.path + '/'
        kids = {k[len(prefix):]: v for k, v in store.items() if k.startswith(prefix)}
        return kids or None

    def set(self, value):
        store[self.path] = value


appmod.app.config['SESSION_COOKIE_SECURE'] = False


def lead(c):
    with c.session_transaction() as sess:
        sess['user'] = {'name': 'Casey Lead', 'role': 'lead'}
    return c


SPOT = 'foh||2026-12-17||Lunch||iPOS '


class SyncDeltasTest(unittest.TestCase):
    def setUp(self):
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._cache.clear()
        appmod._deltas.clear()
        appmod._delta_sums.clear()
        appmod._cache_ready = False
        store.clear()
        # A Set Ups section the size of a real one, so a change is smaller.
        big = {f'{SPOT}{i}': f'Person {i}' for i in range(300)}
        store['appState'] = json.dumps({'posAssignments': big, 'zoneChecklistState': {}})
        self.a = lead(appmod.app.test_client())     # the phone that saves
        self.b = lead(appmod.app.test_client())     # the iPad that listens
        self.loaded = self.b.post('/api/state/load', json={}).get_json()
        self.have = dict(self.loaded['versions'])
        self.base = json.loads(self.loaded['sections']['setups'])

    def put(self, spot, who):
        ver = appmod._cache['setups']['ver']
        r = self.a.post('/api/state/patch', json={'patches': {'setups': {'ver': ver, 'ops': [
            {'o': 'set', 'p': ['posAssignments', spot], 'v': who}]}}})
        self.assertEqual(r.status_code, 200)

    def sync(self, deltas=True, have=None):
        body = {'versions': have or self.have}
        if deltas:
            body['deltas'] = True
        return self.b.post('/api/state/sync', json=body).get_json()

    def test_changes_in_place_of_the_section(self):
        self.put(SPOT + '1', 'Avah')
        self.put(SPOT + '2', 'Leo')
        r = self.sync()
        self.assertNotIn('setups', r['sections'])
        d = r['deltas']['setups']
        self.assertEqual(len(d['ops']), 2)
        after = appmod.apply_ops(self.base, d['ops'])
        self.assertEqual(after, appmod._cache['setups']['data'])
        self.assertEqual(appmod.state_sum(canon(after)), d['sum'])
        self.assertEqual(r['versions']['setups'], appmod._cache['setups']['ver'])
        # Far smaller than the section it stands for.
        self.assertLess(len(json.dumps(d)) * 20, len(json.dumps(self.base)))

    def test_old_pages_still_get_the_section(self):
        self.put(SPOT + '1', 'Avah')
        r = self.sync(deltas=False)
        self.assertIn('setups', r['sections'])
        self.assertNotIn('deltas', r)

    def test_nothing_new_sends_nothing(self):
        r = self.sync()
        self.assertEqual(r['sections'], {})
        self.assertNotIn('deltas', r)

    def test_an_unknown_version_gets_the_section(self):
        self.put(SPOT + '1', 'Avah')
        r = self.sync(have=dict(self.have, setups='?'))
        self.assertIn('setups', r['sections'])
        self.assertNotIn('deltas', r)

    def test_a_whole_save_breaks_the_chain(self):
        self.put(SPOT + '1', 'Avah')
        # An old page's whole save: no changes to follow from it.
        self.a.post('/api/state/save', json={'sections': {'setups': json.dumps({'posAssignments': {'foh||x||Lunch||Host': 'Mia'}})}})
        r = self.sync()
        self.assertNotIn('deltas', r)
        self.assertEqual(json.loads(r['sections']['setups'])['posAssignments']['foh||x||Lunch||Host'], 'Mia')

    def test_changes_bigger_than_half_the_section_go_whole(self):
        ver = appmod._cache['setups']['ver']
        self.a.post('/api/state/patch', json={'patches': {'setups': {'ver': ver, 'ops': [
            {'o': 'set', 'p': ['posAssignments'], 'v': {f'x{i}': 'y' * 40 for i in range(400)}}]}}})
        self.assertIn('setups', self.sync()['sections'])

    def test_only_the_kept_changes(self):
        for i in range(appmod.STATE_DELTAS_KEPT + 5):
            self.put(SPOT + '1', f'P{i}')
        self.assertLessEqual(len(appmod._deltas['setups']), appmod.STATE_DELTAS_KEPT)
        self.assertIn('setups', self.sync()['sections'])       # too far back: whole
        mid = appmod._deltas['setups'][-3][0]      # three changes back
        r = self.sync(have=dict(self.have, setups=mid))
        self.assertIn('setups', r['deltas'])

    def test_team_devices_get_waste_whole(self):
        # The waste log is cut to two days for a team device, so changes made
        # to the whole log wouldn't add up on its copy.
        ver = appmod._cache['waste']['ver']
        self.a.post('/api/state/patch', json={'patches': {'waste': {'ver': ver, 'ops': [
            {'o': 'arr', 'p': ['entries'], 'add': [{'v': {'ts': 5}, 'n': 1, 'i': 0, 'end': True}]}]}}})
        r = self.sync()
        self.assertNotIn('deltas', r)
        self.assertIn('waste', r['sections'])


class DataSentTest(unittest.TestCase):
    """Manage → Health's "Data sent to phones" (app.py _out_meter)."""

    def test_counts_by_kind_of_reply(self):
        appmod.db.reference = lambda path: FakeRef(path)
        with appmod._fb_meter['lock']:
            appmod._fb_meter['out'].clear()
            appmod._fb_meter['outCalls'].clear()
        c = lead(appmod.app.test_client())
        c.get('/')
        c.get('/static/css/theme-cfa.css')
        c.post('/api/state/sync', json={'versions': {}})
        out, calls = dict(appmod._fb_meter['out']), dict(appmod._fb_meter['outCalls'])
        self.assertEqual(calls, {'page': 1, 'static': 1, 'state~sync': 1})
        # A stylesheet counts as Render sends it, zipped: far under its size.
        size = os.path.getsize(os.path.join(ROOT, 'static', 'css', 'theme-cfa.css'))
        self.assertLess(out['static'], size / 3)
        # Keys Firebase can keep (no '/', '.', '#', '$', '[', ']').
        for k in out:
            self.assertFalse(set(k) & set('/.#$[]'), k)

    def test_health_shows_it(self):
        with open(os.path.join(ROOT, 'static', 'js', 'hub-health.js'), encoding='utf-8') as f:
            js = f.read()
        self.assertIn('function hhOutHtml(w)', js)
        self.assertIn('r.webOut', js)
        self.assertIn('5 GB a month', js)


class PageSideTest(unittest.TestCase):
    """The page's checksum is the server's, on the same section."""

    def test_same_sum(self):
        cases = [{}, {'a': 'é ✓ 🍗', 'n': [1, 2.5, None, True], 'z': {'b': '"q"\n'}},
                 {'posAssignments': {f'k{i}': f'v{i}' for i in range(50)}}]
        js = """
const fs = require('fs'), vm = require('vm');
vm.runInThisContext(fs.readFileSync(process.argv[1], 'utf8'));
const cases = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(cases.map(c => stateSum(stateCanon(c)))));
"""
        out = subprocess.run(['node', '-e', js, os.path.join(ROOT, 'static', 'js', 'state-patch.js')],
                             input=json.dumps(cases), capture_output=True, text=True, check=True).stdout
        self.assertEqual(json.loads(out), [appmod.state_sum(canon(c)) for c in cases])

    def test_sync_asks_for_changes_and_checks_them(self):
        with open(os.path.join(ROOT, 'static', 'js', 'storage.js'), encoding='utf-8') as f:
            src = f.read()
        self.assertEqual(src.count('deltas: true'), 2)          # the sync and Set Ups' Refresh
        self.assertIn('function stateTakeDeltas(reply)', src)
        self.assertIn("stateSum(stateCanon(next)) !== d.sum", src)
        self.assertEqual(src.count('stateTakeDeltas(reply);'), 2)


if __name__ == '__main__':
    unittest.main()
