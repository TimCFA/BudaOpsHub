"""The audit feed (Tim, Dec 19 2026): a scheduled Claude audit reads
Manage → Health's counts by a secret key, never a sign-in. Off without
AUDIT_TOKEN, "not found" for a wrong key or one shared with the briefing
feeds, the feeds' guess limit, the same week Health shows."""
import json
import os
import subprocess
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
os.environ.setdefault('FLASK_SECRET_KEY', 'test')

import app as appmod  # noqa: E402

KEY = 'a' * 40
WEEK = {'build': 'abc123', 'today': '2026-12-19', 'days': {'2026-12-19': {'saves': 4, 'roles': {'lead': 2}}}}
STUCK = [{'kind': 'taps', 'view': 'setups', 'device': 'ipad', 'role': 'lead', 'ts': 1}]


class AuditFeedTest(unittest.TestCase):
    def setUp(self):
        appmod._setup_feed_failures.clear()
        self.client = appmod.app.test_client()
        p1 = mock.patch.object(appmod, '_health_week', return_value=dict(WEEK))
        p2 = mock.patch.object(appmod, '_stuck_recent', return_value=list(STUCK))
        p1.start(); p2.start()
        self.addCleanup(p1.stop); self.addCleanup(p2.stop)

    def get(self, env, **kw):
        with mock.patch.dict(os.environ, env, clear=False):
            for k in ('AUDIT_TOKEN', 'SETUP_FEED_TOKEN', 'BRIEFING_PEOPLE_TOKEN'):
                if k not in env:
                    os.environ.pop(k, None)
            return self.client.get('/api/audit', **kw)

    def test_off_without_the_setting(self):
        self.assertEqual(self.get({}).status_code, 404)
        self.assertEqual(self.get({}, headers={'Authorization': 'Bearer ' + KEY}).status_code, 404)

    def test_a_short_key_never_opens_it(self):
        self.assertEqual(self.get({'AUDIT_TOKEN': 'short'}, query_string={'token': 'short'}).status_code, 404)

    def test_wrong_key_is_not_found(self):
        r = self.get({'AUDIT_TOKEN': KEY}, headers={'Authorization': 'Bearer ' + 'b' * 40})
        self.assertEqual(r.status_code, 404)
        self.assertEqual(r.get_json(), {'error': 'Endpoint not found'})

    def test_right_key_sends_health_and_frozen_pages(self):
        for kw in ({'headers': {'Authorization': 'Bearer ' + KEY}}, {'query_string': {'token': KEY}}):
            r = self.get({'AUDIT_TOKEN': KEY}, **kw)
            self.assertEqual(r.status_code, 200)
            body = r.get_json()
            self.assertEqual(body['build'], 'abc123')
            self.assertEqual(body['days'], WEEK['days'])
            self.assertEqual(body['stuck'], STUCK)
            self.assertEqual(r.headers['Cache-Control'], 'no-store')

    def test_todays_set_ups_as_one_count(self):
        today = appmod.datetime.now(appmod.levelset_sync.STORE_TZ).date().isoformat()
        pos = {f'foh||{today}||Lunch||Runner': 'Noah', f'boh||{today}||Lunch||Breader': 'Maya',
               f'foh||{today}||Lunch||Host': '', 'foh||2020-01-01||Lunch||Runner': 'Old'}
        with mock.patch.object(appmod, '_read_sections', return_value={'setups': {'posAssignments': pos}}):
            r = self.get({'AUDIT_TOKEN': KEY}, headers={'Authorization': 'Bearer ' + KEY})
        self.assertEqual(r.get_json()['setUpsToday'], {'day': today, 'spots': 2})
        self.assertNotIn('Noah', r.get_data(as_text=True))

    def test_a_key_shared_with_the_briefing_feeds_is_refused(self):
        for other in ('SETUP_FEED_TOKEN', 'BRIEFING_PEOPLE_TOKEN'):
            r = self.get({'AUDIT_TOKEN': KEY, other: KEY}, headers={'Authorization': 'Bearer ' + KEY})
            self.assertEqual(r.status_code, 404)

    def test_guess_limit(self):
        for _ in range(appmod.SETUP_FEED_MAX_FAILURES):
            self.get({'AUDIT_TOKEN': KEY}, query_string={'token': 'x' * 40})
        r = self.get({'AUDIT_TOKEN': KEY}, query_string={'token': KEY})
        self.assertEqual(r.status_code, 429)

    def test_frozen_pages_failing_still_sends_the_week(self):
        with mock.patch.object(appmod, '_stuck_recent', side_effect=RuntimeError('down')):
            r = self.get({'AUDIT_TOKEN': KEY}, headers={'Authorization': 'Bearer ' + KEY})
        self.assertEqual(r.status_code, 200)
        self.assertIsNone(r.get_json()['stuck'])

    def test_open_by_key_when_sign_in_is_required(self):
        self.assertIn('/api/audit', appmod.OPEN_API)

    def test_health_itself_still_needs_a_manager(self):
        self.assertEqual(self.client.get('/api/health').status_code, 403)


class AuditRoutineTest(unittest.TestCase):
    """tools/audit/audit.js, the scheduled run's routine: what it flags."""
    def judge(self, audit, state, pages, main=None):
        js = ("const {judge} = require('./tools/audit/audit.js');"
              f"console.log(JSON.stringify(judge({json.dumps(audit)}, {json.dumps(state)}, {json.dumps(pages)}, {json.dumps(main)})))")
        root = os.path.join(os.path.dirname(__file__), '..')
        return json.loads(subprocess.check_output(['node', '-e', js], cwd=root, text=True))

    def test_a_quiet_week_flags_nothing(self):
        import time
        now = int(time.time() * 1000)
        audit = {'days': {'2026-12-18': {'saves': 40, 'visits': 30, 'ready': [800, 1200], 'webOut': {'sync': 50e6}, 'fbDown': {'ops': 80e6}}},
                 'stuck': [{'kind': 'stall', 'ts': now, 'view': 'setups'}]}   # asleep, not a freeze
        got = self.judge(audit, {'build': 'abc123', 'setUpsSpotsToday': 80},
                         {'pages': [{'device': 'phone', 'path': '/', 'loaded': True, 'styled': True, 'errors': [], 'serverErrors': []}]}, 'abc123def')
        self.assertEqual(got['flags'], [])

    def test_what_needs_someone_is_flagged(self):
        import time
        now = int(time.time() * 1000)
        audit = {'days': {'2026-12-18': {'saves': 40, 'refused': {'500': 2}, 'ready': [9000] * 10, 'webOut': {'sync': 300e6}}},
                 'stuck': [{'kind': 'taps', 'ts': now, 'view': 'setups', 'device': 'ipad'}]}
        got = self.judge(audit, {'build': 'old000'},
                         {'pages': [{'device': 'ipad', 'path': '/waste', 'loaded': True, 'styled': True, 'errors': ['boom'], 'serverErrors': []}]}, 'new111')
        text = ' '.join(got['flags'])
        for words in ('not main', 'saves refused', 'slowest 1 in 10', 'Render data', 'frozen-page', '/waste on ipad: boom'):
            self.assertIn(words, text)

    def test_feed_off_says_how_to_turn_it_on(self):
        got = self.judge({'error': 'AUDIT_TOKEN is not set on Render'}, {'build': 'x'}, {'pages': []})
        self.assertTrue(any('AUDIT_TOKEN' in f for f in got['flags']))


if __name__ == '__main__':
    unittest.main()
