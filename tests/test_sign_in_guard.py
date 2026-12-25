"""Wrong PINs: longer waits, a most in a day, the manager and director PINs
off sooner, and a director or the Admin Team letting a phone try again (Tim,
Dec 24 2026). sign_in_guard.py, app.py "WHO MAY STILL TRY A PIN",
static/js/phone-locks.js, log-in.js.

Run: python3 -m unittest tests.test_sign_in_guard
"""
import json
import os
import re
import sys
import threading
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
sys.path.insert(0, ROOT)
from werkzeug.security import generate_password_hash  # noqa: E402

import app as appmod  # noqa: E402
import sign_in_guard as sg  # noqa: E402


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


def who(phone='p1', known='', conn='c1', device=False, name=''):
    return {'phone': phone, 'known': known, 'conn': conn, 'device': device, 'name': name, 'kind': 'iPhone'}


class Rules(unittest.TestCase):
    def setUp(self):
        self.t = 1_000_000.0
        self.kept = {}
        self.g = self.guard()

    def guard(self):
        return sg.Guard(load=lambda: json.loads(json.dumps(self.kept.get('v'))), save=lambda v: self.kept.update(v=json.loads(json.dumps(v))), now=lambda: self.t)

    def wrong(self, w, n=1):
        done = 0
        for _ in range(n):
            tried = self.g.begin(w)
            if tried['until']:
                break
            self.g.wrong(w, tried)
            done += 1
        return done

    def right(self, w):
        tried = self.g.begin(w)
        self.assertFalse(tried['until'])
        self.g.right(w, tried)

    def test_each_round_waits_longer(self):
        me = who(known='avery')
        waits = []
        for _ in range(3):
            self.assertEqual(self.wrong(me, 9), 5)
            waits.append(self.g.blocked_until(me) - self.t)
            self.t = self.g.blocked_until(me)
        self.assertEqual(waits, [60, 300, 1800])

    def test_a_phone_has_a_most_in_a_day_and_a_right_pin_does_not_clear_it(self):
        me, n = who(known='avery'), 0
        for _ in range(60):
            until = self.g.blocked_until(me)
            if until - self.t > 3600:
                break
            self.t = max(self.t, until) + 1
            n += self.wrong(me)
            if n % 4 == 0 and not self.g.blocked_until(me):
                self.right(me)                 # one's own PIN between guesses
        self.assertEqual(n, sg.PHONE['cap'])
        self.assertGreater(self.g.blocked_until(me) - self.t, 20 * 3600)

    def test_a_blocked_try_does_not_make_the_wait_longer(self):
        me = who(known='avery')
        self.wrong(me, 5)
        until = self.g.blocked_until(me)
        for _ in range(20):
            self.g.begin(me)
        self.assertEqual(self.g.blocked_until(me), until)

    def test_a_right_pin_costs_nothing(self):
        for i in range(100):
            self.right(who(phone=f'p{i}'))
        self.assertFalse(self.g.alert())
        self.assertEqual(self.wrong(who(phone='x'), 1), 1)

    def test_new_phones_share_their_connection(self):
        # A guesser who throws the cookie away is a new phone each time.
        n = 0
        for i in range(400):
            n += self.wrong(who(phone=f'p{i}'))
            self.t += 600
            if self.t - 1_000_000 >= sg.DAY - 600:
                break
        self.assertLessEqual(n, sg.CONNECTION['cap'])

    def test_every_new_phone_together(self):
        n = sum(self.wrong(who(phone=f'p{i}', conn=f'c{i}')) for i in range(60))
        self.assertEqual(n, sg.EVERYONE_IN_WINDOW)
        # A phone the hub knows, and the store's wifi, are not held by it.
        self.assertFalse(self.g.blocked_until(who(phone='k', known='avery', conn='c1')))
        self.g.note_good('store')
        self.assertFalse(self.g.blocked_until(who(phone='n', conn='store')))
        self.assertTrue(self.g.blocked_until(who(phone='n', conn='elsewhere')))

    def test_a_hundred_at_once_are_a_hundred(self):
        me, let = who(known='avery'), []
        def go():
            if not self.g.begin(me)['until']:
                let.append(1)
        ts = [threading.Thread(target=go) for _ in range(100)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        self.assertEqual(len(let), 5)

    def test_manage_pins_go_off_sooner(self):
        me, seen = who(known='avery'), []
        for _ in range(12):
            self.t = max(self.t, self.g.blocked_until(me)) + 1
            tried = self.g.begin(me)
            self.g.wrong(me, tried)
            seen.append(tried['manage'])
        self.assertEqual(seen, [True] * sg.MANAGE_PHONE + [False] * 2)

    def test_a_phone_is_listed_with_its_code_and_excused(self):
        me = who(known='avery', name='Avery Sample')
        for _ in range(3):
            self.t = max(self.t, self.g.blocked_until(me))
            self.wrong(me, 5)
        row = self.g.locked()[0]
        self.assertEqual((row['name'], row['wrong'], row['long'], row['code']), ('Avery Sample', 15, True, sg.code_of('p1')))
        self.assertRegex(row['code'], r'^[A-Z2-9]{4}$')
        self.assertFalse(self.g.excuse('nobody'))
        self.assertTrue(self.g.excuse('p1'))
        self.assertEqual(self.g.locked(), [])
        self.assertEqual(self.wrong(me, 9), 5)

    def test_an_excused_new_phone_is_not_held_by_its_connection(self):
        for i in range(30):
            self.t = max(self.t, self.g.blocked_until(who(phone=f'p{i}')))
            self.wrong(who(phone=f'p{i}'))
        held = who(phone='new')
        self.g.begin(held)
        if not self.g.blocked_until(held):
            self.fail('expected its connection to hold it')
        self.assertIn('new', [p['id'] for p in self.g.locked()])
        self.g.excuse('new')
        self.assertFalse(self.g.blocked_until(held))
        self.assertEqual(self.wrong(held, 9), 5)     # its own limit still stands

    def test_kept_across_a_restart(self):
        me = who(known='avery')
        self.wrong(me, 5)
        self.t += 60
        self.wrong(me, 5)
        self.g = self.guard()
        self.assertGreater(self.g.blocked_until(me), self.t)
        self.assertEqual(len(self.g.locked()), 1)
        self.g.excuse('p1')
        self.g = self.guard()
        self.assertFalse(self.g.blocked_until(me))

    def test_a_database_that_fails_never_stops_a_sign_in(self):
        def boom(*a):
            raise RuntimeError('down')
        g = sg.Guard(load=boom, save=boom, now=lambda: self.t)
        for _ in range(5):
            g.wrong(who(), g.begin(who()))
        self.assertTrue(g.blocked_until(who()))

    def test_the_alert_and_got_it(self):
        self.assertIsNone(self.g.alert())
        i = 0
        while not self.g.alert():
            self.wrong(who(phone=f'p{i}', conn=f'c{i}'))
            i += 1
            self.t += 60
            self.assertLess(i, 60)
        self.assertEqual(self.g.alert()['n'], sg.ALERT_EVERYONE)
        self.g.dismiss()
        self.assertIsNone(self.g.alert())
        for j in range(sg.ALERT_AGAIN):
            self.t += 60
            self.wrong(who(phone=f'q{j}', conn=f'd{j}'))
        self.assertTrue(self.g.alert())

    def test_a_burst_sets_off_the_alert_and_never_hides_the_team(self):
        me = dict(who(phone='real', conn='c9'), back=True)
        for i in range(300):
            self.wrong(who(phone=f'p{i}', conn=f'c{i}'))
        self.assertEqual(self.g.alert()['n'], sg.EVERYONE_IN_WINDOW)
        self.g.begin(me)
        for i in range(400):
            self.g.begin(who(phone=f'q{i}', conn=f'c{i}'))
        first = self.g.locked()[0]
        self.assertEqual((first['id'], first['back']), ('real', True))

    def test_a_flood_fills_nothing(self):
        for i in range(2000):
            self.g.begin(who(phone=f'p{i}'))
        self.assertLessEqual(len(self.g.phones), sg.KEEP_PHONES)
        self.assertLess(len(self.g.buckets), 50)


store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path

    def get(self):
        if self.path not in store and '/' in self.path:
            top, kid = self.path.rsplit('/', 1)
            return store[top].get(kid) if isinstance(store.get(top), dict) else None
        return store.get(self.path)

    def set(self, v):
        store[self.path] = v


class Endpoints(unittest.TestCase):
    def setUp(self):
        self.ref, appmod.db.reference = appmod.db.reference, lambda path: FakeRef(path)
        self.secure = appmod.app.config['SESSION_COOKIE_SECURE']
        appmod.app.config['SESSION_COOKIE_SECURE'] = False
        store.clear()
        store.update({'secure/managerPinHash': generate_password_hash('1111'), 'secure/directorPinHash': generate_password_hash('2222'),
                      'secure/teamPinSalt': 'a' * 64, 'secure/teamPins': {}})
        for pin, name, role in (('123456', 'Avery Sample', 'member'), ('654321', 'Dana Admin', 'admin'), ('777777', 'Lee Lead', 'lead')):
            store['secure/teamPins'][appmod.hmac.new(b'a' * 64, pin.encode(), 'sha256').hexdigest()] = {'name': name, 'role': role, 'addedAt': 1}
        appmod._auth_changed()
        appmod._guard.reset()
        appmod._tries.clear()

    def tearDown(self):
        appmod.db.reference = self.ref
        appmod.app.config['SESSION_COOKIE_SECURE'] = self.secure
        appmod._auth_changed()
        appmod._guard.reset()

    def login(self, c, pin, ip='203.0.113.5'):
        return c.post('/api/manager/login', json={'pin': pin}, headers={'X-Forwarded-For': ip, 'User-Agent': 'iPhone'})

    def lock_out(self, c, ip='203.0.113.5'):
        r = None
        for _ in range(60):
            r = self.login(c, '000000', ip)
            if r.status_code == 429:
                if r.get_json().get('code'):
                    return r.get_json()
                for b in appmod._guard.buckets.values():
                    b['until'] = 0
        self.fail('never locked')

    def test_locked_then_excused_by_the_admin_team(self):
        phone, admin = appmod.app.test_client(), appmod.app.test_client()
        self.assertEqual(self.login(phone, '123456').status_code, 200)
        phone.post('/api/manager/logout')
        said = self.lock_out(phone)
        self.assertRegex(said['at'], r'^(tomorrow )?at \d+:\d\d [AP]M$')
        self.assertIn(said['code'], said['error'])
        self.assertEqual(self.login(phone, '123456').status_code, 429)
        # Anyone else on the same wifi still gets in.
        self.assertEqual(self.login(admin, '654321').status_code, 200)
        got = admin.get('/api/manager/locks').get_json()['phones']
        self.assertEqual([(p['code'], p['name'], p['kind']) for p in got], [(said['code'], 'Avery Sample', 'iPhone')])
        self.assertEqual(admin.post('/api/manager/locks', json={'id': got[0]['id']}).get_json()['phones'], [])
        self.assertEqual(self.login(phone, '123456').status_code, 200)

    def test_who_may_excuse(self):
        for pin, code in ((None, 403), ('123456', 403), ('777777', 403), ('1111', 403), ('2222', 200), ('654321', 200)):
            c = appmod.app.test_client()
            if pin:
                self.assertEqual(self.login(c, pin).status_code, 200)
            self.assertEqual(c.get('/api/manager/locks').status_code, code, pin)
            self.assertEqual(c.post('/api/manager/locks', json={'seen': True}).status_code, code, pin)

    def test_manage_pins_paused_say_the_same_right_or_wrong(self):
        c = appmod.app.test_client()
        self.login(c, '123456')
        c.post('/api/manager/logout')
        n = 0
        while n < sg.MANAGE_PHONE:
            r = self.login(c, '000000')
            n += r.status_code == 401
            for b in appmod._guard.buckets.values():
                b['until'] = 0
        right, wrong = self.login(c, '1111'), self.login(c, '9999')
        self.assertEqual((right.status_code, right.get_json()), (wrong.status_code, wrong.get_json()))
        self.assertTrue(right.get_json()['paused'])
        self.assertEqual(self.login(c, '123456').status_code, 200)    # their own PIN still works

    def test_the_phone_cookie_is_signed_and_out_of_reach_of_scripts(self):
        c = appmod.app.test_client()
        head = self.login(c, '123456').headers.getlist('Set-Cookie')
        mine = next(h for h in head if h.startswith(appmod.PHONE_COOKIE + '='))
        self.assertIn('HttpOnly', mine)
        self.assertIn('Path=/api/manager', mine)
        c.set_cookie(appmod.PHONE_COOKIE, 'made-up', path=appmod.PHONE_COOKIE_PATH)
        with appmod.app.test_request_context('/api/manager/login', headers={'Cookie': f'{appmod.PHONE_COOKIE}=made-up'}):
            self.assertEqual(appmod._phone_cookie(), {})

    def test_a_signed_in_phone_becomes_known_at_its_next_open(self):
        c = appmod.app.test_client()
        self.login(c, '123456')
        c.delete_cookie(appmod.PHONE_COOKIE, path=appmod.PHONE_COOKIE_PATH)
        r = c.get('/api/manager/status')
        self.assertTrue(any(h.startswith(appmod.PHONE_COOKIE + '=') for h in r.headers.getlist('Set-Cookie')))
        self.assertFalse(any(h.startswith(appmod.PHONE_COOKIE + '=') for h in c.get('/api/manager/status').headers.getlist('Set-Cookie')))

    def test_ipv6_counts_by_its_64(self):
        keys = set()
        for ip in ('2001:db8:1:2::1', '2001:db8:1:2:ffff::9'):
            with appmod.app.test_request_context(headers={'X-Forwarded-For': ip}):
                keys.add(appmod._connection_key())
        self.assertEqual(len(keys), 1)

    def test_needs_you(self):
        phone, admin, lead = (appmod.app.test_client() for _ in range(3))
        self.login(admin, '654321')
        self.login(lead, '777777')
        self.assertNotIn('signin', admin.get('/api/home/lines').get_json())
        self.login(phone, '123456')
        phone.post('/api/manager/logout')
        for _ in range(3):
            for b in appmod._guard.buckets.values():
                b['until'] = 0
            for _ in range(5):
                self.login(phone, '000000')
        got = admin.get('/api/home/lines').get_json()['signin']
        self.assertEqual(len(got['phones']), 1)
        self.assertNotIn('signin', lead.get('/api/home/lines').get_json())


class Page(unittest.TestCase):
    def test_wired(self):
        page, js = read('cfa-buda-ops-hub-complete.html'), read('static', 'js', 'phone-locks.js')
        self.assertLess(page.index('js/phone-locks.js'), page.index('js/needs-you.js'))
        self.assertIn('css/phone-locks.css', page)
        self.assertIn('lkHtml()', read('static', 'js', 'sign-in.js'))
        self.assertIn('lkNeedsYou().forEach(add)', read('static', 'js', 'needs-you.js'))
        self.assertIn('hubConfirm(', js)
        self.assertIn('vaActive()', js)
        es = read('static', 'js', 'spanish.js')
        for en in re.findall(r"lgEs\('([^']+)'", read('static', 'js', 'log-in.js')):
            self.assertIn(f"'{en}':", es)


if __name__ == '__main__':
    unittest.main()
