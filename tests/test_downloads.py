"""Database downloads (Tim, Dec 3 2026): Firebase counts what the database
sends back, and the hub was at 658 MB in December's first three days for a
3.75 MB database. These keep the fixes in place.

Run: python3 -m unittest discover tests
"""
import os
import re
import sys
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import roster_off_api as RO  # noqa: E402
import trials_api as TR  # noqa: E402
from firebase_admin import db, exceptions  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(name):
    with open(os.path.join(ROOT, name), encoding='utf-8') as f:
        return f.read()


class Resp:
    def __init__(self, status=200, body=b'', headers=None):
        self.status_code, self.content, self.headers = status, body, headers or {}

    def json(self):
        import json
        return json.loads(self.content)


class FakeClient:
    """Stands in for the library's HTTP client under a real db.Reference."""
    def __init__(self, answer):
        self.answer, self.calls = answer, []

    def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        a = self.answer
        if isinstance(a, Exception):
            raise a
        return a


class QuietConditionalWrite(unittest.TestCase):
    """A save is a conditional write; it must not download the section back."""

    def setUp(self):
        self.said, self.rule = set(appmod._quiet_said), dict(appmod._tag_rule)
        appmod._quiet_said.clear()
        appmod._tag_rule.update(rule=None, tried=False)

    def tearDown(self):
        appmod._quiet_said.clear()
        appmod._quiet_said.update(self.said)
        appmod._tag_rule.clear()
        appmod._tag_rule.update(self.rule)

    def ref(self, answer):
        client = FakeClient(answer)
        return db.Reference(client=client, path='state/setups'), client

    def test_the_write_asks_for_no_copy_back_and_keeps_the_condition(self):
        ref, client = self.ref(Resp(204, b'', {'ETag': 'new'}))
        ok, stored, tag = appmod._set_if_unchanged_quiet(ref, 'old', '{"a":1}')
        self.assertEqual((ok, stored, tag), (True, '{"a":1}', 'new'))
        method, url, kw = client.calls[0]
        self.assertEqual((method, url), ('put', '/state/setups.json'))
        self.assertEqual(kw['params'], 'print=silent')
        self.assertEqual(kw['headers']['if-match'], 'old')

    def test_no_tag_back_means_the_next_save_reads_one(self):
        ref, _ = self.ref(Resp(204, b'', {}))
        self.assertEqual(appmod._set_if_unchanged_quiet(ref, 'old', '{}'), (True, '{}', None))
        appmod._etags['setups'] = 'old'
        orig = appmod._set_if_unchanged_quiet
        try:
            appmod._set_if_unchanged_quiet = lambda r, e, v: (True, v, None)
            appmod._write_if_unchanged(object(), 'setups', {'a': 1}, [])
        finally:
            appmod._set_if_unchanged_quiet = orig
        self.assertNotIn('setups', appmod._etags)

    def test_a_refused_write_returns_the_stored_copy(self):
        err = exceptions.FailedPreconditionError('changed', http_response=Resp(412, b'"stored"', {'ETag': 'theirs'}))
        ref, _ = self.ref(err)
        self.assertEqual(appmod._set_if_unchanged_quiet(ref, 'old', '{}'), (False, 'stored', 'theirs'))

    def test_a_refused_write_with_no_copy_reads_it_never_assumes_empty(self):
        err = exceptions.FailedPreconditionError('changed', http_response=Resp(412, b'', {}))
        ref, _ = self.ref(err)
        ref.get = lambda etag=False, shallow=False: ('read', 'tag2')
        self.assertEqual(appmod._set_if_unchanged_quiet(ref, 'old', '{}'), (False, 'read', 'tag2'))

    def test_if_firebase_refuses_the_quiet_write_it_saves_as_before(self):
        err = exceptions.InvalidArgumentError('bad request', http_response=Resp(400, b'{"error":"x"}', {}))
        ref, _ = self.ref(err)
        ref.set_if_unchanged = lambda etag, value: (True, value, 'plain')
        try:
            self.assertEqual(appmod._set_if_unchanged_quiet(ref, 'old', '{}'), (True, '{}', 'plain'))
            self.assertEqual(appmod._set_if_unchanged_quiet(ref, 'old', '{}'), (True, '{}', 'plain'))
        finally:
            appmod._quiet_said.discard('refused')

    def test_fakes_keep_their_own_conditional_write(self):
        class Fake:
            def set_if_unchanged(self, etag, value):
                return True, value, 'fake'
        self.assertEqual(appmod._set_if_unchanged_quiet(Fake(), 'x', '{}'), (True, '{}', 'fake'))

    def test_saves_go_through_it(self):
        src = read('app.py')
        body = src[src.index('def _write_if_unchanged'):src.index('def _write_section')]
        self.assertIn('_set_if_unchanged_quiet(ref, etag', body)
        self.assertNotIn('ref.set_if_unchanged(', body)


class TagsWorkedOutHere(unittest.TestCase):
    """Dec 13 2026 audit: a quiet write sent no tag back, so every save read
    its whole section again (Health's read and written rows matched to the
    decimal). The server learns Firebase's tag rule from a read and works out
    the tag of what it wrote."""

    def setUp(self):
        self.was = dict(appmod._tag_rule)
        appmod._tag_rule.update(rule=None, tried=False)
        appmod._etags.clear()

    def tearDown(self):
        appmod._tag_rule.clear()
        appmod._tag_rule.update(self.was)
        appmod._etags.clear()

    def tag(self, value, ascii_=False):
        import base64, hashlib, json
        text = json.dumps(value) if ascii_ else json.dumps(value, ensure_ascii=False)
        return base64.b64encode(hashlib.sha1(text.encode('utf-8')).digest()).decode()

    def test_learns_the_rule_from_a_read(self):
        stored = '{"name":"Jos\u00e9"}'.encode().decode('unicode_escape')
        appmod._learn_tag_rule(stored, self.tag(stored))
        self.assertEqual(appmod._tag_rule['rule'], 'utf8')
        self.assertEqual(appmod._tag_of('{"a":1}'), self.tag('{"a":1}'))

    def test_a_tag_it_cannot_match_leaves_no_rule(self):
        appmod._learn_tag_rule('{"a":1}', 'somethingelse=')
        self.assertIsNone(appmod._tag_rule['rule'])
        self.assertTrue(appmod._tag_rule['tried'])
        self.assertIsNone(appmod._tag_of('{"a":1}'))

    def test_a_save_with_no_tag_back_keeps_a_worked_out_one(self):
        appmod._tag_rule['rule'] = 'utf8'
        appmod._etags['setups'] = 'old'
        orig = appmod._set_if_unchanged_quiet
        try:
            appmod._set_if_unchanged_quiet = lambda r, e, v: (True, v, None)
            written, _ = appmod._write_if_unchanged(object(), 'setups', {'a': 1}, [])
        finally:
            appmod._set_if_unchanged_quiet = orig
        self.assertEqual(appmod._etags['setups'], self.tag(appmod._dumps(written)))

    def test_the_first_save_learns_from_its_read(self):
        stored = '{"a":1}'
        class Ref:
            def get(self, etag=False, shallow=False):
                return stored, TagsWorkedOutHere.tag(None, stored)
        orig = appmod._set_if_unchanged_quiet
        try:
            appmod._set_if_unchanged_quiet = lambda r, e, v: (True, v, None)
            appmod._write_if_unchanged(Ref(), 'ops', {'a': 1}, [])
        finally:
            appmod._set_if_unchanged_quiet = orig
        self.assertEqual(appmod._tag_rule['rule'], 'utf8')
        self.assertIn('ops', appmod._etags)

    def test_no_rule_and_no_tag_back_uses_the_librarys_write(self):
        appmod._tag_rule['tried'] = True
        appmod._quiet_said.add('without')
        ref, client = QuietConditionalWrite.ref(None, Resp(204, b'', {}))
        ref.set_if_unchanged = lambda etag, value: (True, value, 'lib')
        try:
            self.assertEqual(appmod._set_if_unchanged_quiet(ref, 'old', '{}'), (True, '{}', 'lib'))
            self.assertEqual(client.calls, [])
        finally:
            appmod._quiet_said.discard('without')


class OldBackupReadOnce(unittest.TestCase):

    def test_uploads_backup_check_reads_the_september_copy_once(self):
        src = read('app.py')
        body = src[src.index('def state_backup'):src.index('def state_export')]
        self.assertIn('_legacy_backup()', body)
        self.assertNotIn('db.reference(APP_STATE_PATH)', body)
        w = src[src.index('def firebase_write'):]
        self.assertIn('_legacy_copy.clear()', w[:w.index('\n@app.route')])

    def test_health_names_each_section(self):
        js = read('static/js/hub-health.js')
        self.assertIn('${label}: ${sub}', js)


class Meter(unittest.TestCase):

    def test_keys_by_where_and_writes_apart(self):
        k = appmod._fb_meter_key
        self.assertEqual(k('get', '/state/setups.json'), 'state~setups')
        self.assertEqual(k('GET', 'https://x.firebaseio.com/pass/events.json?orderBy=%22%24key%22'), 'pass~events')
        self.assertEqual(k('put', '/state/setups.json'), 'w:state~setups')
        self.assertEqual(k('get', '/.json'), 'root')
        for key in (k('get', '/a.b/c#d.json'), k('put', '/x/y/z.json')):
            self.assertFalse(re.search(r'[.#$\[\]/]', key), key)

    def test_every_database_call_is_counted(self):
        self.assertTrue(getattr(db._Client.request, '_metered', False))

    def test_hub_health_shows_it(self):
        js = read('static/js/hub-health.js')
        self.assertIn('fbDown', js)
        self.assertIn('hhDownHtml(w)', js)


class Polls(unittest.TestCase):

    def test_slow_moving_lists_are_read_less_often(self):
        self.assertGreaterEqual(appmod.AUTH_CACHE_SECONDS, 300)
        self.assertGreaterEqual(appmod.CACHE_REFRESH_SECONDS, 2 * 3600)


class Incremental(unittest.TestCase):
    """Roster-off and Trials read only what's new once they've read it all."""

    def run_store(self, mod, ev):
        reads = []

        class Q:
            def __init__(self, path):
                self.path = path

            def order_by_key(self):
                return self

            def start_at(self, at):
                reads.append(('since', at))
                return self

            def get(self):
                if not reads or reads[-1][0] != 'since':
                    reads.append(('all', None))
                return {ev['id']: ev}

        s = mod.Store(lambda path: Q(path))
        s.ensure()
        s.synced -= s.SYNC_SECONDS + 1
        s.ensure()
        return reads

    def test_roster_off(self):
        ev = {'id': '1796349611252-abcdef', 'at': 1796349611252, 'type': 'off', 'data': {}}
        reads = self.run_store(RO, ev)
        self.assertEqual(reads[0], ('all', None))
        self.assertEqual(reads[1][0], 'since')
        self.assertLessEqual(reads[1][1], f'{ev["at"]:013d}')

    def test_trials(self):
        ev = {'id': '1796349611252-abcdef', 'at': 1796349611252, 'type': 'start', 'data': {}}
        reads = self.run_store(TR, ev)
        self.assertEqual([r[0] for r in reads], ['all', 'since'])


class Profiles(unittest.TestCase):

    def test_read_once_then_kept_until_a_save(self):
        n = []

        class R:
            def __init__(self, path):
                self.path = path

            def get(self):
                n.append(self.path)
                return {'k': {'name': 'Ana'}}

        orig = appmod.db.reference
        appmod.db.reference = R
        try:
            appmod._profiles_changed()
            appmod._profiles_all()
            appmod._profiles_all()
            self.assertEqual(len(n), 1)
            appmod._profiles_changed()
            self.assertEqual(appmod._profiles_all()['k']['name'], 'Ana')
            self.assertEqual(len(n), 2)
        finally:
            appmod.db.reference = orig
            appmod._profiles_changed()


if __name__ == '__main__':
    unittest.main()
