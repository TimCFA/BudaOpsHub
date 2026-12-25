"""Frozen pages (Tim, Dec 8 2026): his iPad's Home screen app twice stopped
taking taps while it still scrolled, once right as a deploy restarted the
server, and once a page came up bare (no styles). static/js/stuck-check.js
watches for it: taps that never become clicks, scrolling with no touch,
seconds of busy code, a page that ended frozen, script errors, and a page
that didn't load whole (a small script at the top of the page notes any of
the hub's files that failed, and the page reloads itself once). Each sends
a note with no names to /api/health/stuck; Manage → Health lists them.

Run: python3 -m unittest discover tests
"""
import json
import os
import re
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..')
store = {}


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        prefix = self.path + '/'
        kids = {k[len(prefix):]: v for k, v in store.items() if k.startswith(prefix)}
        return json.loads(json.dumps(kids)) or None

    def set(self, value):
        store[self.path] = json.loads(json.dumps(value))

    def delete(self):
        store.pop(self.path, None)

    def order_by_key(self):
        return KeyRange(self.path)


class KeyRange:
    def __init__(self, path):
        self.path, self.lo, self.hi = path, '', '￿'

    def start_at(self, v):
        self.lo = v
        return self

    def end_at(self, v):
        self.hi = v
        return self

    def get(self):
        kids = FakeRef(self.path).get() or {}
        return {k: v for k, v in kids.items() if self.lo <= k <= self.hi} or None


appmod.app.config['SESSION_COOKIE_SECURE'] = False


class Server(unittest.TestCase):
    def setUp(self):
        store.clear()
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._stuck_seen.clear()
        self.c = appmod.app.test_client()

    def notes(self):
        return [v for k, v in store.items() if k.startswith('healthStuck/')]

    def test_a_note_is_kept_with_its_fields_bounded(self):
        r = self.c.post('/api/health/stuck', json={
            'kind': 'taps', 'view': '/manage#levelset (manage levelset)', 'device': 'iPad app · Safari 26.1',
            'n': 3, 'at': 'button.mg-row', 'top': 'x' * 900, 'errors': ['boom @ a.js:1', 5, ''],
            'role': 'director', 'name': 'Someone', 'ms': -4})
        self.assertEqual(r.status_code, 200)
        [n] = self.notes()
        self.assertEqual(n['kind'], 'taps')
        self.assertEqual(n['n'], 3)
        self.assertEqual(len(n['top']), 400)
        self.assertEqual(n['errors'], ['boom @ a.js:1'])
        self.assertEqual(n['role'], 'director')
        self.assertNotIn('name', n)          # no names, ever
        self.assertNotIn('ms', n)            # out of bounds
        self.assertIn('ts', n)

    def test_only_the_known_kinds(self):
        self.assertEqual(self.c.post('/api/health/stuck', json={'kind': 'other'}).status_code, 400)
        self.assertEqual(self.c.post('/api/health/stuck', data='nope').status_code, 400)
        for kind in ('taps', 'notouch', 'stall', 'onscreen', 'error', 'partial', 'old'):
            self.assertEqual(self.c.post('/api/health/stuck', json={'kind': kind}).status_code, 200, kind)

    def test_one_address_is_held_to_its_hourly_share(self):
        for _ in range(appmod.STUCK_PER_HOUR + 5):
            self.c.post('/api/health/stuck', json={'kind': 'stall', 'ms': 5000})
        self.assertEqual(len(self.notes()), appmod.STUCK_PER_HOUR)

    def test_sent_even_signed_out_with_sign_in_required(self):
        self.assertIn('/api/health/stuck', appmod.OPEN_API)

    def test_managers_read_the_week_newest_first(self):
        self.assertEqual(self.c.get('/api/health/stuck').status_code, 403)
        store['healthStuck/1000000000000-aaaaaa'] = {'kind': 'taps', 'ts': 1000000000000}   # long gone
        self.c.post('/api/health/stuck', json={'kind': 'stall', 'ms': 5000})
        self.c.post('/api/health/stuck', json={'kind': 'partial', 'at': 'theme-cfa.css'})
        with self.c.session_transaction() as s:
            s['manager'] = True
        got = self.c.get('/api/health/stuck').get_json()['stuck']
        self.assertEqual(sorted(g['kind'] for g in got), ['partial', 'stall'])   # the old one is past the week
        self.assertGreaterEqual(got[0]['ts'], got[-1]['ts'])


class Page(unittest.TestCase):
    PAGE = read('cfa-buda-ops-hub-complete.html')
    JS = read('static', 'js', 'stuck-check.js')

    def test_the_load_watcher_comes_before_any_file_of_the_hubs(self):
        watch = self.PAGE.index('window.hubLoadFails=[]')
        first_css = self.PAGE.index('<link rel="stylesheet" href="/static/')
        first_js = self.PAGE.index('<script src="/static/')
        self.assertLess(watch, first_css)
        self.assertLess(watch, first_js)
        # It reloads by itself only if stuck-check.js is the file that didn't come, once in 3 minutes.
        self.assertIn('window.stuckCheck', self.PAGE)
        self.assertIn('180000', self.PAGE)

    def test_stuck_check_is_the_first_script(self):
        names = re.findall(r'<script src="/static/(?:js|forms)/([\w.-]+)\.js" defer>', self.PAGE)
        self.assertEqual(names[0], 'stuck-check')

    def test_every_kind_the_page_sends_is_one_the_server_takes_and_health_names(self):
        sent = set(re.findall(r"report\('(\w+)'", self.JS + read('static', 'js', 'storage.js')))
        self.assertEqual(sent, set(appmod.STUCK_KINDS))
        health = read('static', 'js', 'hub-health.js')
        for kind in appmod.STUCK_KINDS:
            self.assertRegex(health, rf"\b{kind}: '", kind)

    def test_the_way_out_answers_the_touch_itself(self):
        self.assertIn("addEventListener('touchend', go", self.JS)
        self.assertIn('location.reload()', self.JS)

    def test_a_page_that_didnt_load_whole_reloads_once_then_asks(self):
        self.assertIn("'--cfa-bg'", self.JS)
        for f in ('activateView', 'launchShowTab', 'stateRerender', 'saveState'):
            self.assertIn(f"'{f}'", self.JS)
        self.assertIn('180000', self.JS)
        self.assertIn('Part of the hub didn’t load.', self.JS)

    def test_no_names_leave_the_page(self):
        self.assertNotIn('siIdentity', self.JS)
        self.assertNotIn('acUser', self.JS)


# The stall check run in node on a fake clock: the wall clock (Date.now) and
# the page's own clock (performance.now), stepped apart or together.
STALL_HARNESS = r"""
const src = require('fs').readFileSync(process.argv[1], 'utf8');
let wall = 1e12, perf = 1000, tick = null; const sent = [], listeners = {};
const on = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
const fire = (ev, e) => (listeners[ev] || []).forEach(f => f(e || {}));
global.Date = class extends Date { static now(){ return wall; } };
global.performance = {now: () => perf};
global.setInterval = fn => { tick = fn; return 1; };
global.setTimeout = () => 1;
global.localStorage = {getItem: () => null, setItem(){}};
global.sessionStorage = {getItem: () => null, setItem(){}};
global.fetch = (u, o) => { sent.push(JSON.parse(o.body)); return Promise.resolve(); };
global.getComputedStyle = () => ({getPropertyValue: () => '#fff', position: 'static'});
global.navigator = {userAgent: 'iPhone OS 18_1 Version/18.1', standalone: true, maxTouchPoints: 5};
global.location = {pathname: '/setups', hash: ''};
global.innerWidth = 390; global.innerHeight = 800;
global.document = {readyState: 'loading', visibilityState: 'visible', querySelector: () => null,
  addEventListener: (ev, fn) => on('d:' + ev, fn), documentElement: {}, body: null};
global.window = {matchMedia: () => ({matches: true}), addEventListener: (ev, fn) => on('w:' + ev, fn)};
eval(src);
const step = (w, p) => { wall += w; perf += p; tick(); };
const out = {};
step(1000, 1000);
// Busy for 6 s: both clocks move together.
step(6000, 6000); out.busy = sent.filter(r => r.kind === 'stall').map(r => [r.ms, r.clock]);
// Locked for 40 minutes: the page's clock barely moved.
step(2400000, 1200); out.asleep = sent.filter(r => r.kind === 'stall').length;
// The timer wakes first, then iOS says it is visible.
document.visibilityState = 'hidden'; fire('d:visibilitychange');
step(600000, 600000); out.hidden = sent.filter(r => r.kind === 'stall').length;
document.visibilityState = 'visible'; fire('d:visibilitychange');
step(9000, 9000); out.after = sent.filter(r => r.kind === 'stall').length;
console.log(JSON.stringify(out));
"""


class Stall(unittest.TestCase):
    def run_it(self):
        path = os.path.join(ROOT, 'static', 'js', 'stuck-check.js')
        r = subprocess.run(['node', '-e', STALL_HARNESS, path], capture_output=True, text=True, check=True)
        return json.loads(r.stdout)

    def test_busy_code_counts_and_a_phone_asleep_never_does(self):
        out = self.run_it()
        self.assertEqual(out['busy'], [[6000, 'awake']])
        self.assertEqual(out['asleep'], 1)    # 40 minutes locked on Set Ups: not a freeze
        self.assertEqual(out['hidden'], 1)    # put away: never counted
        self.assertEqual(out['after'], 2)     # busy again once it is back: counted

    def test_the_server_keeps_the_clock_and_health_leaves_out_the_old_notes(self):
        self.assertEqual(appmod._stuck_clean({'kind': 'stall', 'ms': 6000, 'clock': 'awake'})['clock'], 'awake')
        health = read('static', 'js', 'hub-health.js')
        self.assertIn("r.kind === 'stall' && r.clock !== 'awake'", health)
        self.assertIn('counted a phone asleep on the page', health)


if __name__ == '__main__':
    unittest.main()
