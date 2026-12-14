"""View as (Tim, Nov 23 2026): directors and the Admin Team (Tim's alone
until Dec 8 2026) can look at the hub as a Team Member, Trainer, Team Lead or
the Admin Team sees it (view-as.js), never above their own tier. Who may is
the server's (app.py _view_as_tier); it's a look only, so nothing is
saved while it's on, and the one thing the server adds is that person's own
PEA (/api/me/pea?as=). Names are made up, but Tim's.

Run: python3 -m unittest discover tests
"""
import json
import os
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
from tests.test_my_pea import ratings  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


TIM = {'manager': True, 'director': True, 'user': {'name': 'Timothy Lane', 'role': 'director', 'via': 'pin'}}
KIANNA = dict(TIM, user={'name': 'Kianna Ramos', 'role': 'director', 'via': 'pin'})
ASHLEY = {'manager': True, 'director': True, 'user': {'name': 'Ashley Ramirez', 'role': 'admin', 'via': 'pin'}}   # the Admin Team signs in like this


class Who(unittest.TestCase):
    def may(self, sess):
        with appmod.app.test_request_context():
            appmod.session.update(sess)
            return appmod._may_view_as()

    def tier(self, sess):
        with appmod.app.test_request_context():
            appmod.session.update(sess)
            return appmod._view_as_tier()

    def test_every_director_the_operator_and_the_admin_team(self):
        # Tim, Dec 8 2026: "Can we give all directors, executives, admin and operator the View As option?"
        self.assertEqual(self.tier(TIM), 'director')
        self.assertEqual(self.tier(KIANNA), 'director')
        self.assertEqual(self.tier(dict(KIANNA, user={'name': 'Kianna Ramos', 'role': 'director', 'via': 'google'})), 'director')
        self.assertEqual(self.tier({'manager': True, 'director': True, 'owner': True, 'user': {'name': 'Owner', 'role': 'director', 'via': 'google'}}), 'director')
        self.assertEqual(self.tier(ASHLEY), 'admin')
        self.assertTrue(self.may(ASHLEY))

    def test_nobody_else(self):
        # The shared PINs (no name, no "me" to come back to), the team's roles, nobody.
        self.assertFalse(self.may({'manager': True, 'director': True}))
        self.assertFalse(self.may({'manager': True, 'director': True, 'user': {'name': '', 'role': 'director', 'via': 'pin'}}))
        self.assertFalse(self.may({'manager': True, 'user': {'name': 'Pat Moe', 'role': 'manager', 'via': 'pin'}}))
        for role in ('lead', 'trainer', 'member'):
            self.assertFalse(self.may({'user': {'name': 'Timothy Lane', 'role': role, 'via': 'pin'}}), role)
            # even one somehow carrying a manager session
            self.assertFalse(self.may({'manager': True, 'director': True, 'user': {'name': 'Leo Park', 'role': role, 'via': 'pin'}}), role)
        self.assertFalse(self.may({}))

    def test_never_above_your_own_tier(self):
        def within(sess, role):
            with appmod.app.test_request_context():
                appmod.session.update(sess)
                return appmod._view_as_within(role)
        for role in ('member', 'trainer', 'lead', 'admin'):
            self.assertTrue(within(ASHLEY, role), role)
            self.assertTrue(within(KIANNA, role), role)
        self.assertFalse(within(ASHLEY, 'director'))
        self.assertTrue(within(KIANNA, 'director'))
        self.assertFalse(within({}, 'member'))
        self.assertFalse(within(KIANNA, 'operator'))

    def test_status_and_sign_in_say_so(self):
        src = read('app.py')
        self.assertIn("'viewAs': _view_as_tier() or False,", src)
        self.assertEqual(src.count("'viewAs': _view_as_tier() or False"), 2)


class Pea(unittest.TestCase):
    def setUp(self):
        self.c = appmod.app.test_client()
        self._read = appmod._read_sections
        pea = {'peaRatings': ratings([('2026-10-05T10:00', 'Ana Ruiz', 'Lee Park', 'iPOS', 3)]), 'peaNameAliases': {}}
        appmod._read_sections = lambda: {'pea': pea}

    def tearDown(self):
        appmod._read_sections = self._read

    def as_(self, sess):
        with self.c.session_transaction() as s:
            s.clear()
            s.update(sess)

    def test_tim_sees_theirs(self):
        self.as_(TIM)
        self.assertEqual([p['position'] for p in self.c.get('/api/me/pea?as=Ana%20Ruiz').get_json()['positions']], ['iPOS'])

    def test_every_director_and_the_admin_team(self):
        for sess in (KIANNA, ASHLEY):
            self.as_(sess)
            self.assertEqual([p['position'] for p in self.c.get('/api/me/pea?as=Ana%20Ruiz').get_json()['positions']], ['iPOS'])

    def test_nobody_else_can_ask(self):
        self.as_({'user': {'name': 'Ben Cole', 'role': 'member', 'via': 'pin'}})
        self.assertEqual(self.c.get('/api/me/pea?as=Ana%20Ruiz').get_json(), {'name': None, 'positions': []})
        self.as_({'user': {'name': 'Leo Park', 'role': 'lead', 'via': 'pin'}})
        self.assertEqual(self.c.get('/api/me/pea?as=Ana%20Ruiz').get_json()['positions'], [])

    def test_the_admin_team_never_as_a_director(self):
        names = appmod._director_names
        appmod._director_names = lambda: {appmod._name_key('Ana Ruiz')}
        try:
            self.as_(ASHLEY)
            self.assertEqual(self.c.get('/api/me/pea?as=Ana%20Ruiz').get_json()['positions'], [])   # her own (none), not the director's
            self.as_(KIANNA)
            self.assertEqual([p['position'] for p in self.c.get('/api/me/pea?as=Ana%20Ruiz').get_json()['positions']], ['iPOS'])
        finally:
            appmod._director_names = names


class TheSameHome(unittest.TestCase):
    """Tim, Dec 7 2026: 'When i do View As i want it to be identical to what
    they would see.' Home's per-person reads answer for the person he is
    looking as (app.py _seen_me): for him only, on a read only."""

    def setUp(self):
        self._people = appmod._pass_people
        appmod._pass_people = lambda: [{'id': appmod._pass_key('Ana Ruiz'), 'name': 'Ana Ruiz', 'role': 'member'},
                                       {'id': appmod._pass_key('Tia Wells'), 'name': 'Tia Wells', 'role': 'trainer'},
                                       {'id': appmod._pass_key('Kianna Ramos'), 'name': 'Kianna Ramos', 'role': 'director'},
                                       {'id': appmod._pass_key('Ashley Ramirez'), 'name': 'Ashley Ramirez', 'role': 'admin'}]

    def tearDown(self):
        appmod._pass_people = self._people

    def seen(self, sess, url, method='GET'):
        with appmod.app.test_request_context(url, method=method):
            appmod.session.update(sess)
            return appmod._seen_me()

    def test_tim_reads_as_them(self):
        got = self.seen(TIM, '/api/home/lines?as=ana%20%20ruiz&role=member')
        self.assertEqual(got, {'id': appmod._pass_key('Ana Ruiz'), 'name': 'Ana Ruiz', 'role': 'member', 'seen': True})
        self.assertEqual(self.seen(TIM, '/api/home/lines?as=Tia%20Wells&role=lead')['role'], 'lead')         # the role he picked
        self.assertEqual(self.seen(TIM, '/api/home/lines?as=Tia%20Wells&role=director')['role'], 'trainer')  # never a made-up one
        self.assertEqual(self.seen(TIM, '/api/home/lines?as=Timothy%20Lane&role=admin')['role'], 'admin')   # the Admin Team's card, his name

    def test_every_director_and_the_admin_team(self):
        self.assertEqual(self.seen(KIANNA, '/api/home/lines?as=Ana%20Ruiz&role=member')['name'], 'Ana Ruiz')
        self.assertEqual(self.seen(ASHLEY, '/api/home/lines?as=Tia%20Wells&role=trainer')['name'], 'Tia Wells')
        # Never above their own tier: the Admin Team reads no director's Home, under any role.
        for role in ('lead', 'admin', 'director', ''):
            got = self.seen(ASHLEY, f'/api/home/lines?as=Kianna%20Ramos&role={role}')
            self.assertEqual((got['name'], got.get('seen')), ('Ashley Ramirez', None), role)
        self.assertEqual(self.seen(TIM, '/api/home/lines?as=Kianna%20Ramos&role=lead')['name'], 'Kianna Ramos')

    def test_only_those_who_may_and_only_a_read(self):
        member = {'user': {'name': 'Ben Cole', 'role': 'member', 'via': 'pin'}}
        self.assertEqual(self.seen(member, '/api/home/lines?as=Ana%20Ruiz')['name'], 'Ben Cole')
        lead = {'user': {'name': 'Leo Park', 'role': 'lead', 'via': 'pin'}}
        self.assertEqual(self.seen(lead, '/api/home/lines?as=Ana%20Ruiz')['name'], 'Leo Park')
        self.assertEqual(self.seen(ASHLEY, '/api/me/home?as=Ana%20Ruiz', 'POST')['name'], 'Ashley Ramirez')
        self.assertIsNone(self.seen({}, '/api/home/lines?as=Ana%20Ruiz'))
        self.assertEqual(self.seen(TIM, '/api/me/home?as=Ana%20Ruiz', 'POST')['name'], 'Timothy Lane')    # nothing saved as someone else
        self.assertEqual(self.seen(TIM, '/api/home/lines')['name'], 'Timothy Lane')

    def test_the_reads_that_take_it(self):
        src = read('app.py')
        self.assertIn("home_lines.register(app, me=lambda: _seen_me(),", src)
        self.assertIn("trials_api.register(app, me=_pass_me, seen=lambda: _seen_me(),", src)
        self.assertIn("me=_pass_me, seen=lambda: _seen_me(), people=_pass_people,", src)
        self.assertIn("p = (seen or me)()", read('team_extras.py'))
        self.assertIn("p = (seen or me)()", read('trials_api.py'))
        self.assertEqual(read('team_extras.py').count('(seen or me)()'), 1)      # only /api/me/extras: every save is his own
        self.assertEqual(read('trials_api.py').count('(seen or me)()'), 1)
        for f, url in (('home-lines.js', 'vaUrl(url)'), ('right-now.js', "seen('/api/me/badges')"), ('right-now.js', "vaUrl('/api/me/home')"),
                       ('team-extras.js', "vaUrl('/api/me/extras')"), ('trials.js', 'vaUrl(`${API_BASE}/api/trials/mine`)')):
            self.assertIn(url, read('static', 'js', f), f)
        va = read('static', 'js', 'view-as.js')
        self.assertIn("return vaAs ? 'as=' + encodeURIComponent(vaAs.name) + '&role=' + encodeURIComponent(vaAs.role) : '';", va)

    def test_their_own_edit_home_choices_are_read_never_written(self):
        c = appmod.app.test_client()
        with c.session_transaction() as s:
            s.clear(); s.update(TIM)
        asked = []
        class Ref:
            def __init__(self, path): self.path = path
            def get(self): asked.append(self.path); return {'order': ['pea', 'me'], 'hidden': [], 'at': 5}
            def set(self, v): asked.append(('set', self.path))
        real, defaults = appmod.db.reference, appmod._home_defaults
        appmod.db.reference, appmod._home_defaults = (lambda path: Ref(path)), (lambda fresh=False: {})
        try:
            got = c.get('/api/me/home?as=Ana%20Ruiz&role=member').get_json()
        finally:
            appmod.db.reference, appmod._home_defaults = real, defaults
        self.assertEqual(asked, [f"{appmod.HOME_PREFS_PATH}/{appmod._pass_key('Ana Ruiz')}"])
        self.assertEqual(got['at'], 5)


class ManagePinsAreNobodysOwn(unittest.TestCase):
    # Tim, Nov 24 2026: his clock-in PIN was the director PIN too, so it
    # signed him in as "Director" and never by name. Neither shared PIN can
    # be set to someone's own clock-in PIN now.
    def test_refused(self):
        c = appmod.app.test_client()
        with c.session_transaction() as s:
            s.update(manager=True, director=True)
        look, check, ref = appmod._team_pin_lookup, appmod._pin_taken, appmod.db.reference
        appmod._team_pin_lookup = lambda pin: {'name': 'Timothy Lane', 'role': 'director', 'pinKey': 'k'} if pin == '246810' else None
        appmod._pin_taken = lambda path, pin: False
        from tests.test_accounts import FakeRef
        appmod.db.reference = lambda path: FakeRef(path)
        try:
            for url in ('/api/director/set-pin', '/api/manager/set-pin'):
                r = c.post(url, json={'pin': '246810'})
                self.assertEqual(r.status_code, 400, url)
                self.assertIn('own clock-in PIN', r.get_json()['error'])
        finally:
            appmod._team_pin_lookup, appmod._pin_taken, appmod.db.reference = look, check, ref


# The page: view-as.js run in node with the globals it sets.
RUN = r"""
const fs = require('fs'), vm = require('vm');
const ctx = {console, document: {body: {classList: {toggle(){}, remove(){}}, insertBefore(){}, firstChild: null},
  getElementById: () => null, querySelector: () => null, createElement: () => ({setAttribute(){}, addEventListener(){}, remove(){}, classList: {add(){}, remove(){}}})}};
vm.createContext(ctx);
vm.runInContext(`
  var acUser = {name: 'Timothy Lane', role: 'director', via: 'pin'};
  var siIdentity = {name: 'Timothy Lane', role: 'director', device: '', required: true, known: true};
  var launchManager = true;
  var today = '2026-11-23';
  var fohRoster = {'2026-11-23': [{name: 'Ana Ruiz'}, {name: 'Leo Park'}]}, bohRoster = {};
  var leaderRoster = [{name: 'Leo Park', roles: []}];
  function escapeHtml(s){ return String(s); }
  var drawn = 0; function renderRightNow(){ drawn++; }
`, ctx);
const src = fs.readFileSync(process.argv[1], 'utf8');
const grab = n => src.match(new RegExp('(?:^|\\n)function ' + n + '\\([\\s\\S]*?\\n}\\n'))[0];
vm.runInContext(fs.readFileSync(process.argv[2], 'utf8'), ctx);
vm.runInContext(grab('siMayChange') + '\nfunction siLeadKey(){ return false; }\nvar STATE_SECTION_OF = {waste: "waste"}, STATE_SECTIONS = {waste: ["waste"]}, SI_MEMBER_SECTIONS = [], SI_DEVICE_EXTRA_KEYS = [];', ctx);
const out = {};
const seen = () => vm.runInContext('({role: acUser.role, name: acUser.name, si: siIdentity.role, mgr: launchManager, may: siMayChange("waste"), on: vaActive()})', ctx);
vm.runInContext('vaStart("member", "Ana Ruiz")', ctx); out.notAllowed = seen();
vm.runInContext('vaSetAllowed(true); vaStart("member", "Ana Ruiz")', ctx); out.member = seen();
vm.runInContext('vaStart("lead", vaDefaultName("lead"))', ctx); out.lead = seen();
vm.runInContext('vaStart("admin", "")', ctx); out.admin = seen();
vm.runInContext('vaStop()', ctx); out.back = seen();
vm.runInContext('vaStart("trainer", "Ana Ruiz"); vaQuit()', ctx); out.quit = seen();
// The Admin Team (Dec 8 2026): up to its own tier, which is itself.
vm.runInContext('acUser = {name: "Ashley Ramirez", role: "admin", via: "pin"}; siIdentity = Object.assign({}, siIdentity, {name: "Ashley Ramirez", role: "admin"}); vaSetAllowed("admin")', ctx);
out.adminRoles = vm.runInContext('vaRoles().map(r => r[0])', ctx);
vm.runInContext('vaStart("director", "")', ctx); out.adminAsDirector = seen();
vm.runInContext('vaStart("lead", "Leo Park")', ctx); out.adminAsLead = seen();
vm.runInContext('vaStart("admin", "")', ctx); out.adminSelf = seen();
vm.runInContext('vaSetAllowed("director")', ctx); out.dirRoles = vm.runInContext('vaRoles().map(r => r[0])', ctx);
out.drawn = vm.runInContext('drawn', ctx);
process.stdout.write(JSON.stringify(out));
"""


class Page(unittest.TestCase):
    def test_start_and_stop(self):
        js = [os.path.join(ROOT, 'static', 'js', 'sign-in.js'), os.path.join(ROOT, 'static', 'js', 'view-as.js')]
        got = json.loads(subprocess.run(['node', '-e', RUN, *js], capture_output=True, text=True, check=True).stdout)
        me = {'role': 'director', 'name': 'Timothy Lane', 'si': 'director', 'mgr': True, 'may': True, 'on': False}
        self.assertEqual(got['notAllowed'], me)          # not until the server says so
        self.assertEqual(got['member'], {'role': 'member', 'name': 'Ana Ruiz', 'si': 'member', 'mgr': False, 'may': False, 'on': True})
        self.assertEqual(got['lead'], {'role': 'lead', 'name': 'Leo Park', 'si': 'lead', 'mgr': False, 'may': False, 'on': True})
        self.assertEqual(got['admin'], {'role': 'admin', 'name': 'Timothy Lane', 'si': 'admin', 'mgr': True, 'may': False, 'on': True})
        self.assertEqual(got['back'], me)
        self.assertEqual(got['quit'], me)
        self.assertGreater(got['drawn'], 0)
        ash = {'role': 'admin', 'name': 'Ashley Ramirez', 'si': 'admin', 'mgr': True, 'may': True, 'on': False}
        self.assertEqual(got['adminRoles'], ['member', 'trainer', 'lead', 'admin'])     # no Director
        self.assertEqual(got['adminAsDirector'], ash)                                    # refused: above her tier
        self.assertEqual(got['adminAsLead'], {'role': 'lead', 'name': 'Leo Park', 'si': 'lead', 'mgr': False, 'may': False, 'on': True})
        self.assertEqual(got['adminSelf'], ash)                                          # her own tier is her
        self.assertEqual(got['dirRoles'], ['member', 'trainer', 'lead', 'admin', 'director'])

    def test_wired_in(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('<script src="/static/js/roles.js" defer></script>\n<script src="/static/js/view-as.js" defer></script>', page)
        acc = read('static', 'js', 'accounts.js')
        self.assertEqual(acc.count("vaSetAllowed(d && d.viewAs)"), 1)
        self.assertEqual(acc.count("vaSetAllowed(result.viewAs)"), 1)
        self.assertIn("if(typeof vaActive === 'function' && vaActive()) return false;", read('static', 'js', 'sign-in.js'))
        rn = read('static', 'js', 'right-now.js')
        self.assertIn("'/api/me/pea' + (as ? '?as=' + encodeURIComponent(as) : '')", rn)
        self.assertIn("as || (typeof tasksShown === 'function' && !tasksShown()) ? null : get('/api/pass/state')", rn)


if __name__ == '__main__':
    unittest.main()


# Tim, Dec 7 2026: "When I select a tier, can the drop down only populate
# people from the selected tier?" and one tap back to his own view.
TIERS = r"""
const fs = require('fs'), vm = require('vm');
const btn = {dataset: {}, addEventListener(){}, setAttribute(k, v){ this[k] = v; }, set innerHTML(v){ this.html = v; }, get innerHTML(){ return this.html; }};
const ctx = {console, document: {body: {classList: {toggle(){}, remove(){}}, insertBefore(){}, firstChild: null},
  getElementById: id => id === 'vaBtn' ? btn : null, querySelector: () => null, createElement: () => ({setAttribute(){}, addEventListener(){}, remove(){}, classList: {add(){}, remove(){}}})}};
vm.createContext(ctx);
vm.runInContext(`
  var acUser = {name: 'Timothy Lane', role: 'director', via: 'pin'};
  var siIdentity = {name: 'Timothy Lane', role: 'director', device: '', required: true, known: true};
  var launchManager = true;
  var today = '2026-12-07';
  var fohRoster = {'2026-12-07': [{name: 'Ana Ruiz'}, {name: 'Leo Park'}, {name: 'Maya Chen'}, {name: 'Kianna Ramos'}],
                   '2026-12-09': [{name: 'Sam Ortiz'}, {name: 'Ella Kim'}]};
  var bohRoster = {'2026-12-07': [{name: 'Diego Flores'}, {name: 'Priya Shah'}]};
  var leaderRoster = [{name: 'Leo Park', roles: []}, {name: 'Priya Shah', roles: []}];
  var tmPinNames = null;
  function dirList(){ return [{name: 'Timothy Lane'}, {name: 'Kianna Ramos'}]; }
  function escapeHtml(s){ return String(s); }
  function renderRightNow(){}
`, ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const out = {};
const names = r => vm.runInContext('vaNamesFor(' + JSON.stringify(r) + ')', ctx);
out.before = {member: names('member'), lead: names('lead')};
vm.runInContext(`tmPinNames = [{name: 'Ana Ruiz', role: 'member'}, {name: 'Leo Park', role: 'member'}, {name: 'Maya Chen', role: 'trainer'},
  {name: 'Sam Ortiz', role: 'member'}, {name: 'Ella Kim', role: 'admin'}, {name: 'Diego Flores', role: 'trainer'},
  {name: 'Priya Shah', role: 'lead'}, {name: 'Rosa Diaz', role: 'trainer'}];`, ctx);
out.member = names('member'); out.trainer = names('trainer'); out.lead = names('lead');
out.defaultTrainer = vm.runInContext('vaDefaultName("trainer")', ctx);
// Whose day is a list of people, not a drop down (Tim, Dec 8 2026).
const rows = h => (h.match(/data-va-person="([^"]+)"/g) || []).map(x => x.slice(16, -1));
out.rows = rows(vm.runInContext('vaPeopleHtml("trainer")', ctx));
out.groups = (vm.runInContext('vaPeopleHtml("trainer")', ctx).match(/va-group-h">([^<]+)/g) || []).map(x => x.slice(12));
out.found = rows(vm.runInContext('vaFind = "ro"; vaPeopleHtml("trainer")', ctx));
out.none = /Nobody matches/.test(vm.runInContext('vaFind = "zz"; vaPeopleHtml("trainer")', ctx));
out.initials = vm.runInContext('[vaInitials("Maya Chen"), vaInitials("Dulce (Valeria) Delgado Garza"), vaInitials("Cher")]', ctx);
vm.runInContext('vaFind = ""', ctx);
vm.runInContext('vaSetAllowed(true)', ctx);
out.offLabel = /View as/.test(btn.html);
vm.runInContext('vaStart("trainer", "Maya Chen")', ctx);
out.onLabel = /Back to me/.test(btn.html) && btn['aria-label'] === 'Back to me';
vm.runInContext('vaButtonClick()', ctx);
out.afterOne = vm.runInContext('({on: vaActive(), name: acUser.name, role: acUser.role, mgr: launchManager})', ctx);
out.backLabel = /View as/.test(btn.html);
process.stdout.write(JSON.stringify(out));
"""


class Tiers(unittest.TestCase):
    def test_list_and_one_tap_back(self):
        js = os.path.join(ROOT, 'static', 'js', 'view-as.js')
        got = json.loads(subprocess.run(['node', '-e', TIERS, js], capture_output=True, text=True, check=True).stdout)
        # Before the PIN list is in, the leader list alone sorts them; directors are out.
        self.assertEqual(got['before']['lead'], ['Leo Park', 'Priya Shah'])
        self.assertNotIn('Leo Park', got['before']['member'])
        self.assertNotIn('Kianna Ramos', got['before']['member'])
        # Then each tier is its own: today first, later this week, then the rest
        # of the tier off the schedule. Leo is on the leader list, so a Team Lead.
        self.assertEqual(got['member'], ['Ana Ruiz', 'Sam Ortiz'])
        self.assertEqual(got['trainer'], ['Diego Flores', 'Maya Chen', 'Rosa Diaz'])
        self.assertEqual(got['lead'], ['Leo Park', 'Priya Shah'])
        self.assertEqual(got['defaultTrainer'], 'Diego Flores')
        # A row a person, grouped, initials first; Find someone narrows them.
        self.assertEqual(got['rows'], ['Diego Flores', 'Maya Chen', 'Rosa Diaz'])
        self.assertEqual(got['groups'], ['On today', 'Not on the schedule'])
        self.assertEqual(got['found'], ['Rosa Diaz'])
        self.assertTrue(got['none'])
        self.assertEqual(got['initials'], ['MC', 'DG', 'CH'])
        # The header button is View as, then Back to me, and one tap is him again.
        self.assertTrue(got['offLabel'])
        self.assertTrue(got['onLabel'])
        self.assertEqual(got['afterOne'], {'on': False, 'name': 'Timothy Lane', 'role': 'director', 'mgr': True})
        self.assertTrue(got['backLabel'])

    def test_sheet_offers_the_way_back(self):
        src = read('static', 'js', 'view-as.js')
        self.assertIn("if(r.dataset.vaRole === vaTop && vaAs){ vaClose(); vaStop(); return; }", src)
        self.assertIn('data-va-back-sheet', src)
        self.assertNotIn('<select', src)                                # no drop down (Tim, Dec 8 2026)
        self.assertIn("e.target.closest('[data-va-person]')", src)      # a name is one tap
        self.assertIn('.va-sheet-back{', read('static', 'css', 'theme-cfa.css'))
