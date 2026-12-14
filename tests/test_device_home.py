"""A store device goes back to its page (Tim, Dec 14 2026: "Store devices
should return to their intended page after two minutes idling. Waste iPad
theoretically should go back to the waste logging screen, etc.").

A shared store device has a page of its own, set by a director in Manage →
Team and sign-in (app.py DEVICE_PAGES, /api/devices). The device is told it
with who is signed in (`devicePage`), opens on it, and static/js/device-home.js
sends it back after two minutes with no tap. Never a phone, a device with no
page, or a device someone is signed in on by name. The page's logic runs in
node.
"""
import json
import os
import re
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.dirname(__file__))
from test_sign_in_required import SignInRequired, appmod, store   # the same fake database and sign-ins

ROOT = os.path.join(os.path.dirname(__file__), '..')
JS = os.path.join(ROOT, 'static', 'js')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class ItsPage(SignInRequired):
    """Only this file's tests: the parent's own are run by its own file."""

    def ipad(self, **body):
        c = self.login('1111')
        r = c.post('/api/devices', json=dict({'name': 'Waste iPad'}, **body))
        self.assertEqual(r.status_code, 200)
        return c

    def test_made_with_its_page_and_told_it(self):
        ipad = self.ipad(page='wastelog')
        st = ipad.get('/api/manager/status').get_json()
        self.assertEqual([st['device'], st['devicePage']], ['Waste iPad', 'wastelog'])
        listed = self.owner.get('/api/devices').get_json()['devices']
        self.assertEqual([(d['name'], d['page']) for d in listed], [('Waste iPad', 'wastelog')])

    def test_a_director_sets_and_clears_it_later(self):
        ipad = self.ipad()
        self.assertEqual(ipad.get('/api/manager/status').get_json()['devicePage'], '')
        did = next(iter(store['secure/devices']))
        r = self.owner.put('/api/devices', json={'id': did, 'page': 'timers'})
        self.assertEqual(r.get_json()['devices'][0]['page'], 'timers')
        self.assertEqual(store['secure/devices'][did]['name'], 'Waste iPad')       # the rest of its record kept
        self.assertEqual(ipad.get('/api/manager/status').get_json()['devicePage'], 'timers')
        self.owner.put('/api/devices', json={'id': did, 'page': ''})
        self.assertEqual(ipad.get('/api/manager/status').get_json()['devicePage'], '')

    def test_only_a_listed_page_and_a_listed_device(self):
        self.ipad()
        did = next(iter(store['secure/devices']))
        self.assertEqual(self.owner.put('/api/devices', json={'id': did, 'page': 'manage'}).status_code, 400)
        self.assertEqual(self.owner.put('/api/devices', json={'id': '0' * 16, 'page': 'timers'}).status_code, 404)
        bad = self.login('1111')
        bad.post('/api/devices', json={'name': 'Odd', 'page': 'directors'})
        self.assertEqual(sorted(d.get('page') for d in store['secure/devices'].values()), ['', ''])

    def test_only_directors_set_it(self):
        self.ipad()
        did = next(iter(store['secure/devices']))
        for c in (appmod.app.test_client(), self.login('345678')):
            self.assertEqual(c.put('/api/devices', json={'id': did, 'page': 'timers'}).status_code, 403)

    def test_a_phone_has_no_page(self):
        self.assertEqual(appmod.app.test_client().get('/api/manager/status').get_json()['devicePage'], '')
        self.assertEqual(self.login('123456').get('/api/manager/status').get_json()['devicePage'], '')


# The parent's tests are its own file's: don't run them twice from here.
for _name in [n for n in dir(SignInRequired) if n.startswith('test_')]:
    setattr(ItsPage, _name, None)
del SignInRequired


RUNNER = r"""
const vm = require('vm'), fs = require('fs');
let view = 'home', went = [], closed = 0, overlays = 1;
const ctx = {
  siIdentity: {known: true, device: 'Waste iPad', devicePage: 'wastelog', name: ''},
  signedIn: false,
  siSignedIn(){ return ctx.signedIn; },
  cfDone(){ closed++; },
  launchShowTab(v){ went.push(v); if(v !== 'cantopen') view = v; },
  document: {hidden: false, addEventListener(){},
    querySelector(){ return view ? {id: view + 'View'} : null; },
    querySelectorAll(){ return overlays ? [{classList: {remove(){ overlays = 0; }}}] : []; }},
  window: {scrollTo(){}}, setInterval(){}, setTimeout(){}, Date,
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8') + '\nthis.tick = dhTick; this.touch = t => { dhLast = t; }; this.IDLE = DH_IDLE_MS;', ctx);
const out = {idle: ctx.IDLE};
let t = 1e12;
ctx.touch(t);
out.opens = ctx.tick(t + 1000);                 // at load: straight to its page
out.onPage = view; out.closedSheet = closed === 1 && overlays === 0;
out.stays = ctx.tick(t + 10 * 60000);           // already there: nothing
view = 'positions'; ctx.touch(t);
out.early = ctx.tick(t + ctx.IDLE - 1000);      // someone is using Set Ups
out.back = ctx.tick(t + ctx.IDLE);              // two minutes without a tap
out.backTo = view;
view = 'positions'; ctx.touch(t + 5 * 60000); ctx.signedIn = true;
out.signedIn = ctx.tick(t + 20 * 60000);        // a lead signed in on it
ctx.signedIn = false; ctx.document.hidden = true;
out.hidden = ctx.tick(t + 20 * 60000);
ctx.document.hidden = false; ctx.siIdentity.devicePage = '';
out.noPage = ctx.tick(t + 20 * 60000);
ctx.siIdentity.devicePage = 'wastelog'; ctx.siIdentity.device = '';
out.phone = ctx.tick(t + 20 * 60000);
ctx.siIdentity.device = 'Waste iPad'; ctx.siIdentity.devicePage = 'cantopen'; went = [];
ctx.tick(t + 30 * 60000); ctx.tick(t + 30 * 60000 + 5000); ctx.tick(t + 30 * 60000 + 10000);
out.retries = went.length;                      // a page it can't open isn't tried every tick
console.log(JSON.stringify(out));
"""


class ThePage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        res = subprocess.run(['node', '-e', RUNNER, os.path.join(JS, 'device-home.js')], capture_output=True, text=True, check=True)
        cls.r = json.loads(res.stdout)

    def test_two_minutes(self):
        self.assertEqual(self.r['idle'], 120000)

    def test_opens_on_its_page_and_stays(self):
        self.assertTrue(self.r['opens'])
        self.assertEqual(self.r['onPage'], 'wastelog')
        self.assertTrue(self.r['closedSheet'])
        self.assertFalse(self.r['stays'])

    def test_back_after_two_idle_minutes_not_before(self):
        self.assertFalse(self.r['early'])
        self.assertTrue(self.r['back'])
        self.assertEqual(self.r['backTo'], 'wastelog')

    def test_never_someone_signed_in_a_hidden_page_no_page_or_a_phone(self):
        for k in ('signedIn', 'hidden', 'noPage', 'phone'):
            self.assertFalse(self.r[k], k)
        self.assertEqual(self.r['retries'], 1)

    def test_wired(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertEqual(page.count('<script src="/static/js/device-home.js" defer></script>'), 1)
        self.assertIn("devicePage: (d && d.devicePage) || ''", read('static', 'js', 'accounts.js'))

    def test_the_same_pages_on_the_server_and_in_manage(self):
        si = read('static', 'js', 'sign-in.js')
        listed = re.search(r'const SI_DEVICE_PAGES = \[(.*?)\];', si).group(1)
        views = re.findall(r"\['(\w+)', '[^']+'\]", listed)
        self.assertEqual(tuple(views), appmod.DEVICE_PAGES)
        links = read('static', 'js', 'page-links.js')
        for v in views:
            self.assertRegex(links, r'\b%s: \'/' % v)                      # each is a real page
        self.assertIn('data-si-device-pick', si)
        self.assertNotIn('<select', si[si.index('function siRenderSettings'):si.index('async function siLoadDevices')] if 'async function siLoadDevices' in si else '')


if __name__ == '__main__':
    unittest.main()
