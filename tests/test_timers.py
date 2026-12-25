"""Timers (Tim, Oct 28 2026): timers_api.py. A cycle's outcome (on time,
late, missed), the miss the server writes itself, who gets the credit (the
Lead Captain on Set Ups when it came due, or whoever they handed it to),
store hours, and who may do what.

Run: python3 -m unittest discover tests
Firebase is a dict of paths (FakeRef); the clock is set by each test.
"""
import json
import os
import shutil
import subprocess
import re
import sys
import unittest

from navcats import cat_of, menu_on_computer
from datetime import datetime
from zoneinfo import ZoneInfo

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import timers_api as TA  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TZ = ZoneInfo('America/Chicago')
store = {}


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        if self.path in store:
            return store[self.path]
        out = {}
        for p, v in store.items():
            if p.startswith(self.path + '/'):
                node = out
                parts = p[len(self.path) + 1:].split('/')
                for part in parts[:-1]:
                    node = node.setdefault(part, {})
                node[parts[-1]] = v
        return out or None

    def set(self, value):
        store[self.path] = value


DEVICE = {'id': 'c0ffee00c0ffee00', 'name': 'Counter iPad'}


class Clock:
    t = 0.0

    @classmethod
    def time(cls):
        return cls.t


def ms(day, hhmm):
    """Store-local time on a day of Oct 2026 as ms."""
    h, m = map(int, hhmm.split(':'))
    return int(datetime(2026, 10, day, h, m, tzinfo=TZ).timestamp() * 1000)


WED = 28          # Wednesday Oct 28 2026
SUN = 25


class Rules(unittest.TestCase):
    def test_dayparts_match_the_set_ups(self):
        with open(os.path.join(ROOT, 'static', 'js', 'zone-reset.js'), encoding='utf-8') as f:
            js = f.read()
        block = js[js.index('const fohDayparts'):js.index('];', js.index('const fohDayparts'))]
        self.assertEqual(re.findall(r"name: '([^']+)', time: '([^']+)'", block), TA.FOH_DAYPARTS)

    def test_daypart_at(self):
        self.assertEqual(TA.daypart_at(ms(WED, '06:05'), TZ), 'Early Breakfast (6:00-8:00)')
        self.assertEqual(TA.daypart_at(ms(WED, '13:30'), TZ), 'Transition (1:00-2:00)')
        self.assertEqual(TA.daypart_at(ms(WED, '21:40'), TZ), 'Close (8:00-10:00)')

    def test_hours(self):
        h = TA.DEFAULT_CONFIG['hours']
        self.assertIsNone(TA.hours_on(datetime(2026, 10, SUN).date(), h, TZ))
        self.assertEqual(TA.hours_on(datetime(2026, 10, 30).date(), h, TZ)[1], ms(30, '23:00'))   # Friday
        self.assertEqual(TA.hours_on(datetime(2026, 10, WED).date(), h, TZ), (ms(WED, '06:00'), ms(WED, '22:00')))

    def test_a_cycle_starts_at_opening_not_at_last_nights_reset(self):
        t = {'interval': 30, 'grace': 10}
        c = TA.cycle(t, ms(27, '21:50'), ms(WED, '06:10'), TA.DEFAULT_CONFIG['hours'], TZ)
        self.assertEqual((c['day'], c['due']), ('2026-10-28', ms(WED, '06:30')))


class Api(unittest.TestCase):
    def setUp(self):
        store.clear()
        self.posa = {}
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._read_sections = lambda: {'setups': {'posAssignments': self.posa}}
        TA.time = Clock
        appmod.app.extensions['timer_store'].reset()
        store[f'{appmod.DEVICES_PATH}/{DEVICE["id"]}'] = {'name': DEVICE['name']}
        appmod._auth_changed()
        self.c = appmod.app.test_client()
        self.as_()

    def at(self, day, hhmm):
        Clock.t = ms(day, hhmm) / 1000

    def lead(self, day, dp, name):
        self.posa[f'foh||2026-10-{day}||{dp}||Lead Captain'] = name

    def as_(self, name=None, role=None, device=True):
        # The counter iPad, a shared store device, with someone signed in on it or nobody.
        with self.c.session_transaction() as s:
            s.clear()
            if device:
                s['device'] = dict(DEVICE)
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
                if device:
                    s['userUntil'] = int(__import__('time').time()) + 600

    def send(self, typ, **data):
        return self.c.post('/api/timers/events', json={'type': typ, 'data': data})

    def state(self):
        return self.c.get('/api/timers/state').get_json()

    def events(self, typ):
        return sorted((v for k, v in store.items() if k.startswith('timers/events/') and v['type'] == typ), key=lambda e: e['id'])

    def test_on_time_reset_is_credited_to_the_lead_captain(self):
        self.lead(WED, 'Breakfast (8:00-10:30)', 'Maya Torres')
        self.at(WED, '08:00')
        self.send('reset', timerId='restroom', name='Caleb')
        self.at(WED, '08:28')
        r = self.send('reset', timerId='restroom', name='Grace').get_json()['event']['data']
        self.assertEqual((r['status'], r['lateMin'], r['lead'], r['owner'], r['daypart']),
                         ('ontime', 0, 'Maya Torres', 'Maya Torres', 'Breakfast (8:00-10:30)'))
        self.assertEqual(self.events('reset')[-1]['by'], 'Grace')

    def test_late_inside_the_grace(self):
        self.at(WED, '08:00')
        self.send('reset', timerId='restroom', name='A')
        self.at(WED, '08:36')
        r = self.send('reset', timerId='restroom', name='B').get_json()['event']['data']
        self.assertEqual((r['status'], r['lateMin']), ('late', 6))

    def test_the_server_writes_a_miss_once_and_a_late_reset_stays_missed(self):
        self.lead(WED, 'Breakfast (8:00-10:30)', 'Maya Torres')
        self.at(WED, '08:00')
        self.send('reset', timerId='restroom', name='A')
        self.at(WED, '08:41')
        self.state()
        self.state()
        misses = [e for e in self.events('miss') if e['data']['timerId'] == 'restroom']
        self.assertEqual(len(misses), 1)
        self.assertEqual((misses[0]['data']['due'], misses[0]['data']['lead']), (ms(WED, '08:30'), 'Maya Torres'))
        self.at(WED, '08:55')
        r = self.send('reset', timerId='restroom', name='Ethan').get_json()['event']['data']
        self.assertEqual((r['status'], r['lateMin'], r['due']), ('missed', 25, ms(WED, '08:30')))
        self.assertEqual(len([e for e in self.events('miss') if e['data']['timerId'] == 'restroom']), 1)

    def test_a_reset_after_the_grace_with_nobody_looking_is_missed(self):
        self.at(WED, '08:00')
        self.send('reset', timerId='restroom', name='A')
        self.at(WED, '09:00')
        r = self.send('reset', timerId='restroom', name='B').get_json()['event']['data']
        self.assertEqual(r['status'], 'missed')
        self.assertEqual(len([e for e in self.events('miss') if e['data']['timerId'] == 'restroom']), 1)

    def test_handoff_holds_until_a_new_lead_captain(self):
        self.lead(WED, 'Breakfast (8:00-10:30)', 'Maya Torres')
        self.lead(WED, 'Lunch (10:30-1:00)', 'Noah Bennett')
        self.as_('Maya Torres', 'lead')
        self.at(WED, '09:00')
        self.assertEqual(self.send('handoff', timerId='lot', to='Grace Kim').status_code, 200)
        self.send('reset', timerId='lot')
        owner = lambda at: TA.owner_at('lot', TA.fold(self.events('handoff'))['handoffs'], 'Maya Torres', at, TZ)
        self.assertEqual(owner(ms(WED, '09:30')), 'Grace Kim')
        self.at(WED, '10:00')
        self.send('handoff', timerId='lot', to='')       # taken back
        self.assertEqual(owner(ms(WED, '10:10')), 'Maya Torres')
        self.assertEqual(owner(ms(WED, '09:30')), 'Grace Kim')   # the cycles before stay hers
        self.at(WED, '10:50')
        r = self.send('reset', timerId='lot').get_json()['event']['data']
        self.assertEqual((r['lead'], r['owner']), ('Noah Bennett', 'Noah Bennett'))   # due 11:00, Lunch

    def test_handed_off_cycle_is_owned_by_the_team_member(self):
        self.lead(WED, 'Breakfast (8:00-10:30)', 'Maya Torres')
        self.as_('Maya Torres', 'lead')
        self.at(WED, '08:00')
        self.send('handoff', timerId='restroom', to='Grace Kim')
        self.send('reset', timerId='restroom')
        self.as_()
        self.at(WED, '08:29')
        r = self.send('reset', timerId='restroom', name='Grace Kim').get_json()['event']['data']
        self.assertEqual((r['lead'], r['owner'], r['status']), ('Maya Torres', 'Grace Kim', 'ontime'))

    def test_who_may_do_what(self):
        self.at(WED, '09:00')
        self.as_()
        # A tap on a signed-out tablet resets with nobody named (Tim, Oct 28 2026);
        # the cycle is still the Lead Captain's from Set Ups.
        r = self.send('reset', timerId='restroom')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()['event']['by'], '')
        self.assertEqual(self.send('handoff', timerId='restroom', to='X').status_code, 403)
        self.assertEqual(self.send('config', timers=[{'name': 'X'}]).status_code, 403)
        self.as_('Ben Cole', 'member')
        self.assertEqual(self.send('reset', timerId='restroom').status_code, 200)            # signed in: their name
        self.assertEqual(self.events('reset')[-1]['by'], 'Ben Cole')
        self.assertEqual(self.send('handoff', timerId='restroom', to='X').status_code, 403)
        self.assertEqual(self.send('count', counterId='cookie', value=58).status_code, 200)
        self.assertEqual(self.state()['counts'], {'cookie': 58})
        self.assertEqual(self.send('reset', timerId='nope').status_code, 400)

    def test_config_is_cleaned_and_used(self):
        self.as_('Ana Ruiz', 'lead')
        self.at(WED, '09:00')
        r = self.send('config', timers=[{'id': 'Lot!', 'name': '  Lot   Sweep ', 'icon': 'rocket', 'interval': 1, 'grace': 999},
                                        {'name': ''}], counters=[], hours={'open': '6:00', 'close': '22:00'})
        self.assertEqual(r.status_code, 200)
        cfg = self.state()['config']
        self.assertEqual(cfg['timers'], [{'id': 'lot', 'name': 'Lot Sweep', 'icon': 'clock', 'interval': 5, 'grace': 240, 'color': ''}])
        self.assertEqual(cfg['hours']['open'], '06:00')
        self.assertEqual(self.send('config', timers=[]).status_code, 400)
        self.assertEqual(self.send('config', timers=[{'name': 'A'}], hours={'open': '22:00', 'close': '06:00'}).status_code, 400)

    def test_closed_on_sunday(self):
        self.at(SUN, '12:00')
        r = self.send('reset', timerId='restroom', name='A').get_json()['event']['data']
        self.assertEqual(r['status'], 'closed')
        self.state()
        self.assertEqual(self.events('miss'), [])   # Saturday's last cycles may miss, never Sunday's

    def test_last_nights_miss_is_written_in_the_morning(self):
        self.at(27, '21:00')
        self.send('reset', timerId='restroom', name='A')        # due 21:30, grace to 21:40, close 22:00
        self.at(WED, '05:00')
        self.state()
        m = [e for e in self.events('miss') if e['data']['timerId'] == 'restroom']
        self.assertEqual([e['data']['due'] for e in m], [ms(27, '21:30')])

    def test_state_sends_recent_events_and_new_ones_after(self):
        self.at(WED, '09:00')
        self.send('reset', timerId='restroom', name='A')
        d = self.state()
        self.assertTrue(d['full'])
        self.assertEqual([e['type'] for e in d['events']], ['reset'])
        self.send('reset', timerId='lot', name='B')
        d2 = self.c.get('/api/timers/state?since=' + d['cursor']).get_json()
        self.assertEqual((d2['full'], [e['data']['timerId'] for e in d2['events']]), (False, ['lot']))
        self.assertEqual(self.c.get('/api/timers/state').headers.get('Cache-Control'), 'no-store')


class Pause(Api):
    """Tim, Oct 28 2026: a way to pause a timer. Press and hold, pause for a
    set time (never open-ended); the clock stops, nothing is missed while it's
    paused, and it comes back by itself, with a tap, or with a reset."""

    def start(self):
        self.at(WED, '08:00')
        self.send('reset', timerId='restroom', name='A')          # due 08:30, grace to 08:40

    def test_the_clock_stops_and_nothing_is_missed(self):
        self.start()
        self.at(WED, '08:20')
        r = self.send('pause', timerId='restroom', minutes=15)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.get_json()['event']['data']['until'], ms(WED, '08:35'))
        self.at(WED, '08:41')                                       # would have been a miss
        self.state()
        self.assertEqual(self.events('miss'), [])
        self.assertEqual(self.state()['pauses'], {'restroom': [[ms(WED, '08:20'), ms(WED, '08:35')]]})
        self.at(WED, '08:44')
        r = self.send('reset', timerId='restroom', name='B').get_json()['event']['data']
        self.assertEqual((r['status'], r['due']), ('ontime', ms(WED, '08:45')))

    def test_resume_early_and_late_after_it(self):
        self.start()
        self.at(WED, '08:20')
        self.send('pause', timerId='restroom', minutes=30)
        self.at(WED, '08:25')
        self.assertEqual(self.send('resume', timerId='restroom').status_code, 200)
        self.assertEqual(self.send('resume', timerId='restroom').status_code, 400)       # not paused any more
        self.at(WED, '08:38')
        r = self.send('reset', timerId='restroom').get_json()['event']['data']
        self.assertEqual((r['status'], r['lateMin'], r['due']), ('late', 3, ms(WED, '08:35')))

    def test_paused_while_overdue_keeps_the_late_minutes(self):
        self.start()
        self.at(WED, '08:35')                                       # 5 min late
        self.send('pause', timerId='restroom', minutes=60)
        self.at(WED, '09:30')
        self.state()
        self.assertEqual(self.events('miss'), [])
        self.at(WED, '09:36')                                       # back at 09:35: due is 09:30
        r = self.send('reset', timerId='restroom').get_json()['event']['data']
        self.assertEqual((r['status'], r['lateMin']), ('late', 6))

    def test_rest_of_today(self):
        self.start()
        self.at(WED, '08:10')
        r = self.send('pause', timerId='restroom', rest=True).get_json()['event']['data']
        self.assertEqual((r['until'], r['rest']), (ms(WED, '22:00'), True))
        self.at(WED, '21:59')
        self.state()
        self.assertEqual(self.events('miss'), [])
        self.at(29, '06:10')                                        # Thursday: a fresh cycle from opening
        c = TA.cycle(TA.DEFAULT_CONFIG['timers'][0], TA.fold(store_events())['last']['restroom'], ms(29, '06:10'),
                     TA.DEFAULT_CONFIG['hours'], TZ, TA.fold(store_events())['pauses']['restroom'])
        self.assertEqual((c['due'], c['paused']), (ms(29, '06:30'), None))

    def test_a_reset_ends_the_pause(self):
        self.start()
        self.at(WED, '08:10')
        self.send('pause', timerId='restroom', minutes=60)
        self.at(WED, '08:15')
        self.send('reset', timerId='restroom')
        self.assertEqual(self.state()['pauses']['restroom'], [[ms(WED, '08:10'), ms(WED, '08:15')]])
        self.at(WED, '08:56')
        self.state()
        self.assertEqual([e['data']['due'] for e in self.events('miss')], [ms(WED, '08:45')])   # 30 min from the reset, not paused

    def test_what_cant_be_paused(self):
        self.at(WED, '08:00')
        self.assertEqual(self.send('pause', timerId='restroom', minutes=15).status_code, 400)    # never started
        self.send('reset', timerId='restroom')
        self.assertEqual(self.send('pause', timerId='restroom').status_code, 400)                # how long?
        self.assertEqual(self.send('pause', timerId='nope', minutes=15).status_code, 400)
        self.at(WED, '08:41')
        r = self.send('pause', timerId='restroom', minutes=15)                                    # already a miss
        self.assertEqual((r.status_code, r.get_json()['error']), (400, 'It’s already a miss. Tap it when it’s done.'))
        self.at(SUN, '12:00')
        self.assertEqual(self.send('pause', timerId='restroom', minutes=15).status_code, 400)    # closed

    def test_who_opens_timers(self):
        # Tim, Dec 14 2026: "restrict team members access to timers ... iPads that are designated
        # for specific use need access to it, as well as team leads and up".
        self.at(WED, '09:00')
        for name, role in (('Ben Cole', 'member'), ('Tia Fox', 'trainer'), (None, None)):
            self.as_(name, role, device=False)                       # their own phone, or one nobody signed in on
            self.assertEqual(self.c.get('/api/timers/state').status_code, 403, role)
            self.assertEqual(self.send('reset', timerId='restroom').status_code, 403, role)
        self.assertEqual(self.events('reset'), [])
        self.as_('Maya Torres', 'lead', device=False)                # a Team Lead's own phone
        self.assertEqual(self.c.get('/api/timers/state').status_code, 200)
        with self.c.session_transaction() as s:                     # a director, the Admin Team, the manager PIN
            s.clear(); s['manager'] = True
        self.assertEqual(self.c.get('/api/timers/state').status_code, 200)
        self.as_()                                                   # the counter iPad, nobody signed in
        self.assertEqual(self.c.get('/api/timers/state').status_code, 200)
        self.as_('Ben Cole', 'member')                               # a Team Member signed in on it keeps it
        self.assertEqual(self.send('reset', timerId='restroom').status_code, 200)

    def test_the_page_opens_for_the_same_people(self):
        import json, subprocess
        rd = lambda *p: open(os.path.join(ROOT, *p), encoding='utf-8').read()
        si = rd('static', 'js', 'sign-in.js')
        fn = si[si.index('function siLeadOrUp(){'):si.index('// ===== Role areas')]
        prog = 'let launchManager = false, siIdentity = {};' + fn + """
const cases = [[false, {name: 'Ben', role: 'member'}], [false, {name: 'Tia', role: 'trainer'}], [false, {name: '', role: ''}],
  [true, {name: 'Maya', role: 'lead'}], [true, {name: 'Aaliyah', role: 'admin'}], [true, {name: 'Tim', role: 'director'}],
  [true, {name: '', role: '', device: 'Counter iPad'}], [true, {name: 'Ben', role: 'member', device: 'Counter iPad'}]];
console.log(JSON.stringify(cases.map(([want, id]) => { siIdentity = id; return siTimersOpen() === want; })));"""
        out = subprocess.run(['node', '-e', prog], capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(out.stdout), [True] * 8)
        self.assertIn("case 'timers': return typeof siTimersOpen === 'function' && siTimersOpen();", rd('static', 'js', 'bottom-nav.js'))
        self.assertIn("if(view === 'timers' && !(typeof siTimersOpen === 'function' && siTimersOpen())) view = 'zonereset';", rd('static', 'js', 'navigation.js'))
        self.assertIn("(l.view === 'timers' && !(typeof siTimersOpen === 'function' && siTimersOpen()))", rd('static', 'js', 'launch-mode.js'))
        self.assertIn("if(!(typeof siTimersOpen === 'function' && siTimersOpen())){ rnTimers.list = null; return; }", rd('static', 'js', 'right-now.js'))
        self.assertIn("return _lead_or_up() or bool(session.get('device'))", rd('app.py'))
        self.assertIn('may_open=_timers_open', rd('app.py'))

    def test_anyone_can_pause_and_it_names_who(self):
        self.start()
        self.at(WED, '08:10')
        self.as_()
        self.send('pause', timerId='restroom', minutes=15, name='Grace Kim')
        self.assertEqual(self.events('pause')[-1]['by'], 'Grace Kim')
        self.as_('Ben Cole', 'member')
        self.send('resume', timerId='restroom')
        self.assertEqual(self.events('resume')[-1]['by'], 'Ben Cole')

    def test_the_page_runs_the_same_clock(self):
        """timers.js cycle() against the server's, on the same pauses."""
        timer = {'id': 'restroom', 'interval': 30, 'grace': 10}
        cases = [  # (last reset, pauses, now)
            (ms(WED, '08:00'), [[ms(WED, '08:20'), ms(WED, '08:35')]], ms(WED, '08:41')),
            (ms(WED, '08:00'), [[ms(WED, '08:20'), ms(WED, '08:35')]], ms(WED, '08:25')),
            (ms(WED, '08:00'), [[ms(WED, '08:35'), ms(WED, '09:35')]], ms(WED, '09:00')),
            (ms(WED, '08:00'), [[ms(WED, '07:00'), ms(WED, '07:30')], [ms(WED, '08:05'), ms(WED, '08:10')], [ms(WED, '08:50'), ms(WED, '09:10')]], ms(WED, '08:55')),
            (ms(WED, '08:00'), [[ms(WED, '08:45'), ms(WED, '09:00')]], ms(WED, '08:50')),     # after the deadline: no help
        ]
        js = os.path.join(ROOT, 'static', 'js', 'timers.js')
        script = """
const vm = require('vm'), fs = require('fs');
const el = {addEventListener(){}, classList: {contains: () => false, toggle(){}}};
const ctx = {console, Date, Math, JSON, CSS: {escape: s => s}, setTimeout, clearTimeout, setInterval, clearInterval,
  localStorage: {getItem: () => null, setItem(){}}, document: {getElementById: () => null, addEventListener(){}, body: el, documentElement: el}};
ctx.window = ctx; ctx.window.addEventListener = () => {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const P = ctx.TimersPage, input = JSON.parse(fs.readFileSync(0, 'utf8'));
P.S.config = {hours: input.hours};
process.stdout.write(JSON.stringify(input.cases.map(([last, pauses, at]) => {
  P.S.last = {restroom: last}; P.S.pauses = {restroom: pauses}; P.S.offset = at - Date.now();
  const c = P.cycle(input.timer);
  return {cls: c.cls, due: c.due, until: c.until || null};
})));
"""
        import json
        import subprocess
        out = subprocess.run(['node', '-e', script, js], input=json.dumps({'timer': timer, 'hours': TA.DEFAULT_CONFIG['hours'], 'cases': cases}),
                             capture_output=True, text=True, check=True)
        got = json.loads(out.stdout)
        for (last, pauses, at), page in zip(cases, got):
            c = TA.cycle(timer, last, at, TA.DEFAULT_CONFIG['hours'], TZ, pauses)
            self.assertEqual(page['due'], c['due'])
            self.assertEqual(page['cls'] == 'paused', bool(c['paused']))
            if c['paused']:
                self.assertEqual(page['until'], c['paused'][1])


def store_events():
    return [v for k, v in store.items() if k.startswith('timers/events/')]


if __name__ == '__main__':
    unittest.main()


class Page(unittest.TestCase):
    def read(self, *parts):
        with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
            return f.read()

    def test_the_view_is_wired_in(self):
        html = self.read('cfa-buda-ops-hub-complete.html')
        self.assertIn('id="timersView"', html)
        self.assertIn('id="timersRoot"', html)
        self.assertIn('<script src="/static/js/timers.js" defer></script>', html)
        self.assertIn('/static/css/timers.css', html)
        self.assertEqual(cat_of('timers'), 'lists')
        self.assertIn("view === 'timers' && typeof tmActivate === 'function'", self.read('static', 'js', 'navigation.js'))
        lm = self.read('static', 'js', 'launch-mode.js')
        self.assertIn("{view: 'timers', label: 'Timers'", lm)
        self.assertIn("'timers'", lm[lm.index('const LAUNCH_VIEWS'):lm.index('\n', lm.index('const LAUNCH_VIEWS'))])

    def test_line_icons_never_emoji(self):
        js = self.read('static', 'js', 'timers.js')
        self.assertIsNone(re.search('[\U0001F300-\U0001FAFF☀-➿]', js))
        self.assertEqual(set(re.findall(r"^    (\w+): '<", js[js.index('const ICONS'):js.index('};', js.index('const ICONS'))], re.M)), set(TA.ICONS))


class FullScreen(unittest.TestCase):
    """Tim, Oct 28 2026: on the counter iPad the case covers the screen's
    edges and the hub's header and tabs crowd the timers. Full screen is the
    timers alone inside a margin the case can't cover, sized to fit five in a
    row, remembered on the device, and the Timers page's only."""

    def setUp(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        rd = lambda *p: open(os.path.join(root, *p), encoding='utf-8').read()
        self.js, self.css, self.nav = rd('static', 'js', 'timers.js'), rd('static', 'css', 'timers.css'), rd('static', 'js', 'navigation.js')

    def test_the_button_and_the_device_remembers(self):
        self.assertIn('data-tm-full aria-pressed="${full}"', self.js)
        self.assertIn("LS.set('full', on ? '1' : '0');", self.js)
        self.assertIn("if(fullOn()) window.addEventListener('load'", self.js)
        self.assertIn("function applyFull(){ document.body.classList.toggle('tm-full', fullOn() && shown()); }", self.js)
        self.assertIn("if(typeof tmFullSync === 'function') tmFullSync();", self.nav)        # leaving the page leaves full screen

    def test_the_layout(self):
        for rule in ('body.tm-full .hdr,body.tm-full .tabs-wrap', '--tm-case:max(36px, 4vw);', 'env(safe-area-inset-left,0px)',
                     '--tm-w:calc((100vw - 2 * max(36px, 4vw) - (var(--tm-cols, 5) - 1) * 18px) / var(--tm-cols, 5));',
                     '--tm-h:calc((100vh - 2 * max(36px, 4vw) - 96px - (var(--tm-rows, 1) + var(--tm-crow, 0)) * 18px) / (var(--tm-rows, 1) + var(--tm-crow, 0)));',
                     '--tm-size:clamp(150px, min(var(--tm-w), var(--tm-h)), 480px);'):
            self.assertIn(rule, self.css)
        self.assertIn('const cols = Math.max(1, Math.min(5, c.timers.length));', self.js)
        self.assertIn('style="--tm-cols:${cols};--tm-rows:${Math.ceil(c.timers.length / cols)};--tm-crow:${c.counters.length ? 1 : 0}"', self.js)
        # Tim, Nov 4 2026: the iPad's bottom third sat empty. Full screen puts the timers and counters in one grid and
        # tries every number of columns, keeping the one whose circles come out biggest.
        self.assertIn('function fitTiles(){', self.js)
        self.assertIn('for(let cols = 1; cols <= n; cols++){', self.js)
        self.assertIn("grid.style.gridTemplateColumns = `repeat(${best.cols}, ${size}px)`;", self.js)
        self.assertIn("if(S.tab === 'now'){ paintTiles(); fitTiles(); }", self.js)
        self.assertIn("window.addEventListener('resize', () => { if(shown()) fitTiles(); });", self.js)
        self.assertNotIn('data-tm-sound', self.js)                                   # the beep switch lives in Manage > Settings
        self.assertIn("const beepToggle = document.getElementById('timersBeepToggle');", self.js)
        html = open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'cfa-buda-ops-hub-complete.html'), encoding='utf-8').read()
        self.assertIn('<input type="checkbox" id="timersBeepToggle" checked>', html[html.index('data-manage-tab="settings"'):html.index('data-manage-tab="health"')])


class TapAndHold(unittest.TestCase):
    """Tim, Oct 28 2026: one tap pauses (a tap on a paused timer resumes it),
    a quick double tap resets, press and hold opens the sheet to say who did
    it or hand the timer off."""

    def test_the_page(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        js = open(os.path.join(root, 'static', 'js', 'timers.js'), encoding='utf-8').read()
        self.assertIn("if(press && press.id === d.tmTimer && (press.fired || press.moved)) return;", js)
        self.assertIn('tapTimer(d.tmTimer);', js)
        self.assertIn('const HOLD_MS = 550, DOUBLE_MS = 320, SETTLE_MS = 700;', js)
        self.assertIn("if(tapWait && tapWait.id === id){ clearTimeout(tapWait.timer); if(tapWait.op) takeBack(tapWait.op); tapWait = null; quickReset(id); return; }", js)   # the second tap resets
        self.assertIn("go: () => resumeTimer(id, op)", js)
        self.assertIn("go: () => pauseTimer(id, 'rest', op)", js)
        self.assertIn("resetTimer(id, S.me && S.me.name ? S.me.name : '');", js)
        self.assertIn("S.root.addEventListener('contextmenu'", js)
        self.assertIn('Tap to pause, tap again to resume. Over time, one tap resets it. Done early? Double tap. Press and hold to say who did it or hand it off.', js)
        css = open(os.path.join(root, 'static', 'css', 'timers.css'), encoding='utf-8').read()
        self.assertIn('-webkit-touch-callout:none', css)


TAPS = r"""
// Always about noon here, so a cycle 50 minutes old never started yesterday.
{ const o = 12 - new Date().getUTCHours(); process.env.TZ = 'Etc/GMT' + (o > 0 ? '-' : '+') + Math.abs(o); }
const vm = require('vm'), fs = require('fs');
const wait = ms => new Promise(r => setTimeout(r, ms));
const cls = () => ({contains: () => true, toggle(){}, add(){}, remove(){}});
const node = () => ({addEventListener(t, f){ (this.on = this.on || {})[t] = f; }, classList: cls(), style: {}, dataset: {}, innerHTML: '', hidden: false,
  querySelector: () => null, contains: () => false, appendChild(){}});
const root = node(), view = node(), body = node(), toasts = [], posts = [];
let answer = [], serverLast = Date.now() - 600000, pauses = {};
const cfg = {timers: [{id: 'restroom', name: 'Restrooms', interval: 30, grace: 10}, {id: 'lot', name: 'Lot', interval: 30, grace: 10}], counters: [],
  hours: {open: '00:00', close: '23:59', closeLate: '23:59', lateDays: [], closedDays: []}};
const json = (ok, d) => ({ok, json: async () => d});
const ctx = {console, Date, Math, JSON, CSS: {escape: s => s}, setTimeout, clearTimeout, setInterval: () => 0, clearInterval, AbortController,
  localStorage: {getItem: () => null, setItem(){}}, showToast: m => toasts.push(m),
  document: {getElementById: id => id === 'timersRoot' ? root : id === 'timersView' ? view : null, querySelector: () => null, addEventListener(){}, createElement: node, body, documentElement: body},
  fetch: (url, o) => {
    if(o.method !== 'POST') return Promise.resolve(json(true, {serverTime: Date.now(), full: true, cursor: 'a:1', config: cfg, counts: {}, last: {restroom: serverLast, lot: serverLast}, pauses, events: [], lead: 'Ana Ruiz', daypart: 'Lunch', me: null}));
    const b = JSON.parse(o.body); posts.push(b.type + ' ' + b.data.timerId);
    return new Promise(r => answer.push(ok => {
      if(!ok) return r(json(false, {error: 'No.'}));
      const at = Date.now(), until = at + 3600000;
      if(b.type === 'pause') pauses = {...pauses, [b.data.timerId]: [[at, until]]};
      r(json(true, {event: {id: 'e' + at, at, type: b.type, by: '', data: {timerId: b.data.timerId, timerName: 'T', status: 'ontime', rest: true, until}}}));
    }));
  }};
ctx.window = ctx; ctx.window.addEventListener = () => {}; ctx.window.scrollTo = () => {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const P = ctx.TimersPage, now = id => P.cycle(cfg.timers.find(t => t.id === id));
const tap = id => { const el = {dataset: {tmTimer: id}}; root.on.click({target: {closest: () => el}}); };
(async () => {
  const out = {};
  ctx.tmActivate(); await wait(20);
  out.before = now('restroom').cls;
  tap('restroom'); out.atOnce = now('restroom').cls; out.notSentYet = posts.length;     // before any answer
  tap('lot'); out.lotAtOnce = now('lot').cls;
  await wait(400); out.oneAtATime = [...posts];                                         // the second waits its turn
  answer.shift()(true); await wait(20); out.thenTheNext = [...posts];
  out.stillPaused = now('restroom').cls;
  answer.shift()(false); await wait(20); out.refused = now('lot').cls; out.said = toasts[toasts.length - 1]; out.left = P.S.ops.length;
  posts.length = 0;
  tap('lot'); tap('lot'); out.doubled = Math.round(now('lot').left / 60000);
  await wait(400); out.doublePosts = [...posts];
  answer.shift()(true); await wait(20);
  // Over time: 35 minutes in is overdue, 50 is a miss. One tap resets either.
  for(const [k, m] of [['late', 35], ['missed', 50]]){
    P.S.ops = []; P.S.pauses = {}; P.S.last = {restroom: Date.now() - m * 60000, lot: Date.now()}; posts.length = 0;
    out[k] = [now('restroom').cls];
    tap('restroom'); out[k].push(now('restroom').cls); await wait(5); out[k].push(posts.length);
    tap('restroom'); out[k].push(now('restroom').cls);                                  // a double tap out of habit
    await wait(800); out[k].push([...posts]);
    tap('restroom'); out[k].push(now('restroom').cls); tap('restroom');                 // later, a tap pauses again
    while(answer.length) { answer.shift()(true); await wait(20); }
    await wait(750);
  }
  process.stdout.write(JSON.stringify(out)); process.exit(0);
})();
"""


@unittest.skipUnless(shutil.which('node'), 'Node.js not installed')
class TapsShowAtOnce(unittest.TestCase):
    """Tim, Dec 24 2026 ("they both lag quite a bit"): a tap shows before the
    server answers, none is dropped while another is on its way, and one the
    server refuses goes back."""

    def test_taps(self):
        js = os.path.join(ROOT, 'static', 'js', 'timers.js')
        done = subprocess.run(['node', '-e', TAPS, js], capture_output=True, text=True, timeout=30)
        self.assertEqual(done.returncode, 0, done.stderr)
        out = json.loads(done.stdout)
        self.assertEqual((out['before'], out['atOnce'], out['notSentYet'], out['lotAtOnce']), ('ok', 'paused', 0, 'paused'))
        self.assertEqual(out['oneAtATime'], ['pause restroom'])
        self.assertEqual(out['thenTheNext'], ['pause restroom', 'pause lot'])
        self.assertEqual(out['stillPaused'], 'paused')
        self.assertEqual((out['refused'], out['said'], out['left']), ('ok', 'No.', 0))
        self.assertEqual((out['doubled'], out['doublePosts']), (30, ['reset lot']))      # the first tap's pause is never sent
        # Tim, Dec 25 2026: "One tap should pause it or reset it if it's over time."
        for was in ('late', 'missed'):
            self.assertEqual(out[was], [was, 'ok', 1, 'ok', ['reset restroom'], 'paused'])


class Look(unittest.TestCase):
    """Nov 4 2026 (Tim: the round timers back, each in its own colour and as
    big as the iPad allows): a round tile whose ring (--tm-hue, from the
    timer's colour) empties as the cycle runs; the state shows in the label,
    the face and a halo; every size comes from --tm-size."""

    def setUp(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        rd = lambda *p: open(os.path.join(root, *p), encoding='utf-8').read()
        self.js, self.css = rd('static', 'js', 'timers.js'), rd('static', 'css', 'timers.css')

    def test_the_round_tile(self):
        tile = self.js[self.js.index('function tileHtml(t, i){'):self.js.index('function counterHtml(c){')]
        self.assertIn('style="--tm-hue:${COLORS[colorKey(t, i)]}"', tile)
        self.assertIn('<span class="tm-ring"></span>', tile)
        self.assertIn('<span class="tm-badge">${icon(t.icon)}</span>', tile)
        paint = self.js[self.js.index('function paintTiles(){'):self.js.index('/* ---------- the timer sheet')]
        self.assertIn('conic-gradient(var(--tm-hue) ${pct * 360}deg, var(--tm-track) 0)', paint)
        self.assertNotIn('tm-pct', self.js)

    def test_the_look(self):
        for rule in ('.tm-tile{--tm-hue:var(--tm-navy);--tm-c:var(--tm-hue);position:relative;width:var(--tm-size);height:var(--tm-size);',
                     '.tm-tile.is-late .tm-ring{box-shadow:',
                     '.tm-tile.is-late .tm-face{background:var(--tm-red);color:#fff;}',                 # overdue: the inside goes red
                     '.tm-tile.is-missed .tm-face{background:#AF272F;color:#fff;}',
                     '.tm-tile.is-paused .tm-ring{background:repeating-linear-gradient(135deg,var(--tm-hue) 0 8px,var(--tm-track) 8px 16px);',
                     '.tm-counter{width:var(--tm-size);height:var(--tm-size);border-radius:50%;',
                     '.tm-now{--tm-size:210px;}',
                     '--tm-dark-red:#F58A94;'):                                    # readable on the dark theme
            self.assertIn(rule, self.css)
        self.assertIsNone(re.search('[\U0001F300-\U0001FAFF]', self.css + self.js))     # line icons, never emoji


class Colors(unittest.TestCase):
    """Each timer has its own ring colour (Tim, Nov 4 2026): saved with the
    timers, a name the server knows or nothing, and every timer gets one on
    the page whether or not it was saved with one."""

    def test_the_server_keeps_a_known_colour_only(self):
        cfg = TA.clean_config({'timers': [{'name': 'A', 'color': 'teal'}, {'name': 'B', 'color': 'javascript:1'}, {'name': 'C'}]})
        self.assertEqual([t['color'] for t in cfg['timers']], ['teal', '', ''])
        self.assertEqual([t['color'] for t in TA.DEFAULT_CONFIG['timers']], ['red', 'green', 'blue', 'purple'])
        self.assertTrue(all(t['color'] in TA.COLORS for t in TA.DEFAULT_CONFIG['timers']))

    def test_the_page_has_the_same_shades_and_a_picker(self):
        root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        js = open(os.path.join(root, 'static', 'js', 'timers.js'), encoding='utf-8').read()
        for name in TA.COLORS:
            self.assertRegex(js, name + r": '#[0-9A-Fa-f]{6}'")
        self.assertIn("const COLOR_BY_ID = {restroom: 'red', lot: 'green', playground: 'blue', dining: 'purple'};", js)   # a timer saved before colours
        self.assertIn('return COLOR_NAMES.find(k => !taken.has(k)) || COLOR_NAMES[(i || 0) % COLOR_NAMES.length];', js)   # no two share one by accident
        self.assertIn('data-tm-color="${k}"', js)
        self.assertIn("else if(d.tmColor){ S.draft.timers[+d.i].color = d.tmColor; render(); }", js)

if __name__ == '__main__':
    unittest.main()
