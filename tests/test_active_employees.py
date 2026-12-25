"""Active employees only (Tim, Dec 6 2026).

"Greatly restrict what a non-signed in phone can access to mainly just
content about Our Why, Training Guides, and other cultural pages ...
Anything in regards to operational specifics like set ups, sales reports,
cems, calendars, schedules, these should all be restricted to signed in
phones." With Require sign-in on, a phone that is neither signed in by name,
a manager session nor a shared store device gets only what Our Why and
Home's greeting read, every other API answers 401, and its pages stay out of
sight. A Google sign-in is checked with Google again every 30 days and ends
when its address comes off the hub's list.

Run: python3 -m unittest discover tests
Firebase is a dict. Names are made up.
"""
import json
import os
import re
import sys
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import app as appmod  # noqa: E402
from werkzeug.security import generate_password_hash  # noqa: E402
from test_sign_in_required import FakeRef, store, TEAM, DAY  # noqa: E402

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(rel):
    with open(os.path.join(ROOT, rel), encoding='utf-8') as f:
        return f.read()


class ActiveEmployeesOnly(unittest.TestCase):
    def setUp(self):
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._guard.reset()
        appmod._tries.clear()
        appmod._cache.clear()
        appmod._etags.clear()
        appmod._cache_ready = False
        appmod._auth_cache.clear()
        appmod._auth_cache['at'] = 0.0
        store.clear()
        store['secure/managerPinHash'] = generate_password_hash('1111')
        store['secure/accounts'] = {}
        store['secure/teamPins'] = {}
        store['secure/devices'] = {}
        store['secure/sessionGen'] = {}
        store['secure/settings'] = {}
        store['appState'] = json.dumps({
            'posAssignments': {DAY + 'iPOS 1': 'Blake Test'},
            'fohRoster': {'2026-10-26': [{'name': 'Blake Test', 'start': '9:00a', 'end': '1:00p'}]},
            'reportData': {'sales': 12345},
            'storeEvents': [{'title': 'Spirit night'}],
            'cemEntries': [{'osat': 80}],
            'homeData': {'vision': '***To be*** the best'},
            'lxPillars': [{'name': 'People'}],
            'wasteTarget': 90,
            'entries': [], 'safeCounts': []})
        appmod.app.config['SESSION_COOKIE_SECURE'] = False
        self.owner = appmod.app.test_client()
        with self.owner.session_transaction() as sess:
            sess['manager'] = True
            sess['director'] = True
            sess['owner'] = True
            sess['user'] = {'name': 'Tim Owner', 'role': 'director'}
        r = self.owner.post('/api/accounts/pins', json={'rows': TEAM, 'replace': True})
        self.assertEqual(r.status_code, 200, r.get_json())
        appmod.app.test_client().post('/api/state/load', json={})

    def tearDown(self):
        # The sign-in lists are kept in memory: leave the switch off for the next file's tests.
        store['secure/settings'] = {}
        appmod._auth_cache.clear()
        appmod._auth_cache['at'] = 0.0

    def require(self, on=True):
        r = self.owner.post('/api/settings/sign-in', json={'requireSignIn': on})
        self.assertEqual(r.get_json()['requireSignIn'], on)

    def login(self, pin):
        c = appmod.app.test_client()
        self.assertEqual(c.post('/api/manager/login', json={'pin': pin}).status_code, 200)
        return c

    def load(self, c):
        return c.post('/api/state/load', json={}).get_json()

    @staticmethod
    def keys(reply):
        out = set()
        for v in reply['sections'].values():
            out |= set(json.loads(v))
        return out

    # ----- The switch off: nothing changes -----

    def test_off_a_signed_out_phone_reads_as_before(self):
        reply = self.load(appmod.app.test_client())
        self.assertNotIn('locked', reply)
        self.assertIn('posAssignments', self.keys(reply))
        self.assertIn('fohRoster', self.keys(reply))
        self.assertEqual(appmod.app.test_client().get('/api/waste/days').status_code, 200)

    # ----- The switch on -----

    def test_on_a_signed_out_phone_gets_only_the_cultural_keys(self):
        self.require()
        reply = self.load(appmod.app.test_client())
        self.assertTrue(reply['locked'])
        self.assertEqual(set(reply['sections']), {'manager'})
        self.assertEqual(self.keys(reply), {'homeData', 'lxPillars'})       # no sales, events, CEM, waste target
        self.assertEqual(set(reply['versions']), {'manager'})
        self.assertTrue(reply['versions']['manager'].endswith(appmod.OPEN_VERSION_SUFFIX))
        text = json.dumps(reply)
        for secret in ('Blake Test', '12345', 'Spirit night'):
            self.assertNotIn(secret, text)

    def test_a_sync_before_the_data_is_ready_still_says_locked(self):
        # Dec 24 2026: without it the log in page loaded itself again every half minute.
        self.require()
        real, appmod._ensure_cache = appmod._ensure_cache, lambda *a, **k: False
        try:
            self.assertTrue(appmod.app.test_client().post('/api/state/sync', json={'versions': {}}).get_json()['locked'])
        finally:
            appmod._ensure_cache = real

    def test_its_sync_is_quiet_until_something_changes_and_never_operational(self):
        self.require()
        anon = appmod.app.test_client()
        versions = self.load(anon)['versions']
        again = anon.post('/api/state/sync', json={'versions': versions}).get_json()
        self.assertEqual(again['sections'], {})
        self.assertTrue(again['locked'])
        # Asking with no versions at all (or a signed-in page's): still the cut-down copy only.
        fresh = anon.post('/api/state/sync', json={'versions': {}}).get_json()
        self.assertEqual(set(fresh['sections']), {'manager'})
        self.assertEqual(self.keys(fresh), {'homeData', 'lxPillars'})

    def test_a_save_from_it_changes_nothing_and_sends_nothing_back(self):
        self.require()
        anon = appmod.app.test_client()
        ver = appmod._cache['setups']['ver']
        reply = anon.post('/api/state/patch', json={'patches': {'setups': {'ver': ver, 'ops': [
            {'o': 'set', 'p': ['posAssignments', DAY + 'Drinks 1'], 'v': 'Devon Test'}]}}}).get_json()
        self.assertTrue(reply['success'])
        self.assertNotIn('setups', reply['sections'])
        self.assertNotIn(DAY + 'Drinks 1', json.loads(store['state/setups'])['posAssignments'])

    def test_every_other_api_asks_for_a_sign_in(self):
        self.require()
        anon = appmod.app.test_client()
        for path in ('/api/waste/rows', '/api/waste/days', '/api/timers/state', '/api/team/names',
                     '/api/forms/definitions', '/api/firebase/read'):
            r = anon.get(path)
            self.assertEqual(r.status_code, 401, path)
            self.assertTrue(r.get_json()['signIn'], path)
        self.assertEqual(anon.get('/api/manager/status').status_code, 200)     # how it finds out to sign in
        for path in ('/api/setup-feed', '/api/briefing'):                       # their own token, not a phone's sign-in
            self.assertNotEqual(anon.get(path).status_code, 401, path)
        self.assertEqual(anon.post('/api/manager/login', json={'pin': '000000'}).status_code, 401)  # the PIN check itself, not the lock
        self.assertEqual(anon.post('/api/manager/login', json={'pin': '123456'}).status_code, 200)

    def test_anyone_signed_in_or_a_store_device_reads_the_floor(self):
        self.require()
        member = self.login('123456')
        reply = self.load(member)
        self.assertNotIn('locked', reply)
        self.assertIn('posAssignments', self.keys(reply))
        self.assertEqual(member.get('/api/waste/days').status_code, 200)
        # The kitchen iPad, made a store device by a director.
        ipad = appmod.app.test_client()
        ipad.post('/api/manager/login', json={'pin': '1111'})
        self.assertEqual(ipad.post('/api/devices', json={'name': 'Kitchen iPad'}).status_code, 200)
        self.assertIn('fohRoster', self.keys(self.load(ipad)))
        self.assertEqual(ipad.get('/api/timers/state').status_code, 200)

    def test_a_sign_in_after_being_locked_out_hears_every_section(self):
        self.require()
        c = appmod.app.test_client()
        versions = self.load(c)['versions']
        c.post('/api/manager/login', json={'pin': '345678'})                    # a Team Lead
        reply = c.post('/api/state/sync', json={'versions': versions}).get_json()
        self.assertIn('manager', reply['sections'])                            # the whole section, not the cut-down one
        self.assertIn('wasteTarget', json.loads(reply['sections']['manager']))
        self.assertIn('setups', reply['sections'])

    def test_someone_who_left_is_locked_out_at_once(self):
        self.require()
        member = self.login('123456')
        self.owner.post('/api/accounts/pins', json={'rows': [r for r in TEAM if r['pin'] != '123456'], 'replace': True})
        reply = self.load(member)
        self.assertTrue(reply['locked'])
        self.assertNotIn('posAssignments', self.keys(reply))

    # ----- Google sign-ins -----

    def google(self, email, until=None):
        c = appmod.app.test_client()
        with c.session_transaction() as sess:
            sess['manager'] = True
            sess['director'] = True
            sess['user'] = {'name': 'Pat Director', 'role': 'director', 'via': 'google', 'email': email}
            if until is not None:
                sess['googleUntil'] = until
        return c

    def is_director(self, c):
        return c.get('/api/manager/status').get_json()['isManager']

    def test_a_google_sign_in_is_checked_again_every_30_days(self):
        self.assertEqual(appmod.GOOGLE_SESSION_DAYS, 30)
        self.assertTrue(self.is_director(self.google('pat@cfabuda.com', int(time.time()) + 3600)))
        self.assertFalse(self.is_director(self.google('pat@cfabuda.com', int(time.time()) - 1)))
        self.assertFalse(self.is_director(self.google('pat@cfabuda.com')))     # from before: signs in again once
        # A PIN sign-in is untouched.
        self.assertTrue(self.is_director(self.login('1111')))

    def test_a_google_address_taken_off_the_list_signs_out(self):
        email = 'helper@example.com'
        store['secure/accounts'] = {appmod._email_key(email): {'email': email, 'name': 'Helper', 'role': 'director'}}
        appmod._auth_changed()
        c = self.google(email, int(time.time()) + 3600)
        self.assertTrue(self.is_director(c))
        store['secure/accounts'] = {}
        appmod._auth_changed()
        self.assertFalse(self.is_director(c))

    def test_a_new_google_sign_in_carries_its_30_days(self):
        with appmod.app.test_request_context():
            appmod._sign_in({'role': 'director', 'name': 'Pat', 'via': 'google', 'email': 'pat@cfabuda.com'})
            left = appmod.session['googleUntil'] - time.time()
            self.assertAlmostEqual(left / 86400, 30, delta=0.01)
            appmod._sign_in({'role': 'lead', 'name': 'Casey', 'via': 'pin', 'pinKey': 'k'})
            self.assertNotIn('googleUntil', appmod.session)


class ThePageKeepsInStep(unittest.TestCase):
    def test_our_why_reads_only_what_a_locked_out_phone_is_sent(self):
        src = '\n'.join(l for l in read('static/js/our-why.js').splitlines() if not l.strip().startswith('//'))
        manager_keys = set(appmod.STATE_SECTIONS['manager'])
        used = {k for k in manager_keys if re.search(r'\b' + k + r'\b', src)}
        self.assertTrue(used)
        self.assertLessEqual(used, set(appmod.OPEN_KEYS))

    def test_the_open_pages(self):
        src = read('static/js/state-and-utils.js')
        views = re.search(r"HUB_OPEN_VIEWS = \[([^\]]*)\]", src).group(1)
        self.assertEqual(set(re.findall(r"'(\w+)'", views)), {'home', 'hub', 'ourwhy', 'guides', 'talent', 'manage'})
        self.assertIn('hubViewOpen(view)) view = \'home\'', read('static/js/navigation.js'))
        nav = read('static/js/bottom-nav.js')
        self.assertIn("!hubViewOpen(view)) return false", nav)
        self.assertIn("if(who === 'locked') return ['home', 'ourwhy', 'guides']", nav)
        self.assertIn("'locked-out'", nav)

    def test_nothing_operational_stays_on_the_phone(self):
        src = read('static/js/storage.js')
        self.assertIn("if(!(typeof hubLockedOut === 'function' && hubLockedOut())){ try{ localStorage.setItem('cfaBudaOps'", src)
        self.assertIn("localStorage.removeItem('cfaBudaOps')", src)
        self.assertIn("!!reply.locked !== hubLockedByServer", src)
        self.assertIn('hubLockedByServer){ location.reload(); return; }', read('static/js/accounts.js'))

    def test_home_asks_for_a_sign_in_and_points_to_the_open_pages(self):
        src = read('static/js/right-now.js')
        self.assertIn('return rnLockedCard();', src)
        card = src[src.index('function rnLockedCard'):src.index('// The counter tablet')]
        for go in ("'ourwhy'", "'guides'", "'signin'"):
            self.assertIn(go, card)
        self.assertIn("'ourwhy', 'guides'].includes(what)", src)

    def test_a_welcome_for_someone_new_and_how_to_sign_in(self):
        # Tim, Dec 6 2026: "I like 1 and 3 as well, lets do it".
        src = read('static/js/right-now.js')
        extra = src[src.index('function rnLockedExtraHtml'):src.index('// The counter tablet')]
        self.assertIn('rnBeforeShift(true)', extra)            # the lines directors type, sent as homeData
        self.assertIn('data-rn-go="guides"', extra)
        for words in ('6-digit PIN you clock in with', 'Ask a director or the Admin Team', 'stays signed in', 'Add Ops Hub to your Home Screen'):
            self.assertIn(words, extra)
        self.assertIn('card.locked ? rnLockedExtraHtml() : null', src)
        self.assertIn('homeData', appmod.OPEN_KEYS)
        es = read('static/js/spanish.js')
        for en in re.findall(r"esText\('([^']+)'\)|es\('([^']+)'\)", extra):
            key = en[0] or en[1]
            self.assertIn(f"'{key}':", es, key)

    def test_the_computer_tabs(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertEqual(len(re.findall(r'class="tab locked-only"', html)), 2)
        css = read('static/css/theme-cfa.css')
        self.assertIn('body.locked-out .tabs .tab-group', css)
        self.assertIn('body.locked-out #hdrWaste', css)


class ARestartKeepsSignIns(unittest.TestCase):
    """Dec 24 2026: a server starting while the database is slow has no lists
    yet; that must not read as everyone taken off them."""
    setUp = ActiveEmployeesOnly.setUp

    def test_nobody_is_signed_out_when_the_lists_cannot_be_read(self):
        store['secure/devices'] = {'ab' * 8: {'name': 'Kitchen iPad'}}
        appmod._auth_changed()
        c = appmod.app.test_client()
        with c.session_transaction() as sess:
            sess['device'] = {'id': 'ab' * 8, 'name': 'Kitchen iPad'}
        self.assertEqual(c.get('/api/manager/status').get_json()['device'], 'Kitchen iPad')

        class Down:
            def __init__(self, path): pass
            def get(self, *a, **k): raise OSError('slow')
        appmod._auth_cache.clear()
        appmod._auth_cache['at'] = 0.0
        appmod.db.reference = Down
        c.get('/api/manager/status')
        appmod.db.reference = lambda path: FakeRef(path)
        self.assertEqual(c.get('/api/manager/status').get_json()['device'], 'Kitchen iPad')
        # Taken off the list for real still signs it out.
        store['secure/devices'] = {}
        appmod._auth_changed()
        self.assertFalse(c.get('/api/manager/status').get_json()['device'])


if __name__ == '__main__':
    unittest.main()
