"""The page's own files kept on the device (Dec 18 2026, Render's bandwidth):
a service worker (static/sw.js, served at /sw.js) answers stamped /static/
files from what it kept, and the page itself answers 304 when the phone has
this build's copy.

Run: python3 -m unittest discover tests
"""
import os
import re
import sys
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
sys.path.insert(0, ROOT)
import app as appmod  # noqa: E402

SW = open(os.path.join(ROOT, 'static', 'sw.js'), encoding='utf-8').read()
STORAGE = open(os.path.join(ROOT, 'static', 'js', 'storage.js'), encoding='utf-8').read()


class ServiceWorkerTest(unittest.TestCase):
    def setUp(self):
        self.c = appmod.app.test_client()

    def test_served_from_the_root(self):
        r = self.c.get('/sw.js')
        self.assertEqual(r.status_code, 200)
        self.assertIn('javascript', r.content_type)
        self.assertEqual(r.headers['Cache-Control'], 'no-cache')
        self.assertEqual(r.headers['Service-Worker-Allowed'], '/')
        self.assertIn('swStamped', r.get_data(as_text=True))

    def test_off_switch_clears_and_steps_aside(self):
        os.environ['HUB_SW'] = 'off'
        try:
            body = self.c.get('/sw.js').get_data(as_text=True)
        finally:
            del os.environ['HUB_SW']
        self.assertIn('unregister', body)
        self.assertIn('caches.delete', body)
        self.assertNotIn('respondWith', body)

    def test_only_stamped_static_gets(self):
        stamped = re.search(r'function swStamped\(req\)\{(.*?)\n\}', SW, re.S).group(1)
        self.assertIn("req.method !== 'GET'", stamped)
        self.assertIn("'/static/'", stamped)
        self.assertIn("has('v')", stamped)
        self.assertIn('self.location.origin', stamped)
        # Anything else is left to the browser: no respondWith for it.
        self.assertIn('if(!swStamped(e.request)) return;', SW)

    def test_keeps_only_what_the_server_called_immutable(self):
        self.assertIn('/immutable/.test(cc)', SW)
        self.assertIn('res.status === 200', SW)
        # A new stamp of a file puts out the old one.
        self.assertIn('old.url !== req.url', SW)

    def test_falls_back_to_the_network(self):
        self.assertIn('.catch(() => fetch(e.request))', SW)

    def test_server_marks_a_stamped_file_immutable(self):
        html = self.c.get('/').get_data(as_text=True)
        src = re.search(r'src="(/static/js/storage\.js\?v=[0-9a-f]+)"', html).group(1)
        r = self.c.get(src)
        self.assertIn('immutable', r.headers['Cache-Control'])
        r = self.c.get('/static/js/storage.js?v=000000000000')   # a stamp that isn't the file's
        self.assertNotIn('immutable', r.headers.get('Cache-Control', ''))

    def test_page_registers_it_after_load(self):
        self.assertIn("navigator.serviceWorker.register('/sw.js', {scope: '/'})", STORAGE)
        self.assertIn("window.addEventListener('load'", STORAGE)
        self.assertIn('nosw', STORAGE)


class PageNotModifiedTest(unittest.TestCase):
    def test_same_build_answers_304(self):
        c = appmod.app.test_client()
        for path in ('/', '/setups'):
            r = c.get(path)
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.headers['Cache-Control'], 'no-cache')
            tag = r.headers['ETag']
            r2 = c.get(path, headers={'If-None-Match': tag})
            self.assertEqual(r2.status_code, 304)
            self.assertEqual(r2.get_data(), b'')
            # Cloudflare weakens the tag when it compresses the page.
            r3 = c.get(path, headers={'If-None-Match': 'W/' + tag})
            self.assertEqual(r3.status_code, 304)
            r4 = c.get(path, headers={'If-None-Match': '"p-old"'})
            self.assertEqual(r4.status_code, 200)


if __name__ == '__main__':
    unittest.main()
