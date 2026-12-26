"""The Apple Watch app's side of the hub (Tim, Dec 25 2026): watch_api.py.
One small read (timers, breaks, the floor), a break started and ended from
the wrist, and who may. The floor's counts are checked against the page's own.

Run: python3 -m unittest discover tests
Names are made up; Firebase is a dict of paths.
"""
import json
import os
import random
import subprocess
import sys
import unittest
from datetime import datetime
from unittest import mock
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import app as appmod  # noqa: E402
import setup_feed  # noqa: E402
import watch_api as W  # noqa: E402

TZ = ZoneInfo('America/Chicago')
DAY = '2026-12-22'                      # a Tuesday
MIN = 60_000
store = {}
READ_SECTIONS = appmod._read_sections       # test_timers.py leaves its own in place


def ms(clock, day=DAY):
    return int(datetime.fromisoformat(f'{day}T{clock}').replace(tzinfo=TZ).timestamp() * 1000)


def text(minute):
    h, m = divmod(minute % 1440, 60)
    return f'{(h + 11) % 12 + 1}:{m:02d}{"p" if h >= 12 else "a"}'


class FakeRef:
    def __init__(self, path):
        self.path = path.strip('/')

    def get(self):
        if self.path in store:
            return store[self.path]
        prefix = self.path + '/'
        return {k[len(prefix):]: v for k, v in store.items() if k.startswith(prefix)} or None

    def set(self, value):
        store[self.path] = value


ROSTERS = {'fohRoster': {DAY: [
    {'name': 'Jordan Reyes', 'start': '11:00a', 'end': '8:00p'},
    {'name': 'Ana Moss', 'start': '2:00p', 'end': '10:00p'},
    {'name': 'Leo Park', 'start': '1:00p', 'end': '9:00p'},
    {'name': 'Kit Short', 'start': '4:00p', 'end': '8:00p'},          # four hours: no break
    {'name': 'Ria Early', 'start': '6:00a', 'end': '2:00p'},          # gone home
]}, 'bohRoster': {DAY: [{'name': 'Sol Vega', 'start': '12:00p', 'end': '9:00p'}]}}


class TheFloorIsThePages(unittest.TestCase):
    """The same count as Set Ups and the computer's Right now card."""

    def test_same_people_on_and_same_open_spots(self):
        rng, cases, layout = random.Random(7), [], setup_feed.load_layout()
        for n in range(150):
            minute = rng.randrange(6 * 60, 21 * 60 + 50)
            case = {'now': f'{DAY}T{minute // 60:02d}:{minute % 60:02d}:00', 'placed': {}, 'pairs': {}}
            for side in W.SIDES:
                people = []
                for i in range(rng.randrange(0, 22)):
                    start = rng.randrange(5 * 60 + 30, 19 * 60, 5)
                    end = start + rng.randrange(60, 600, 5)
                    p = {'name': f'{side.title()} Person{i}', 'start': text(start), 'end': text(end)}
                    if rng.random() < .15 and end - start > 240:
                        p['blocks'] = [{'start': text(start), 'end': text(start + 90)}, {'start': text(end - 100), 'end': text(end)}]
                    if rng.random() < .15:
                        p['training'] = True
                    people.append(p)
                case[side] = people
                for dp in layout[side]['dayparts']:
                    for slot in layout[side]['positions'][dp]:
                        if people and rng.random() < .55:
                            case['placed'][f'{side}||{DAY}||{dp}||{slot}'] = '/'.join(p['name'] for p in rng.sample(people, min(len(people), rng.choice((1, 1, 1, 2)))))
                for p in people:
                    if p.get('training'):
                        key = f'{side}||{DAY}||{p["name"].lower()}'
                        case['pairs'][key] = rng.choice(people)['name']
                        if rng.random() < .2:
                            case['pairs'][f'{key}||{rng.choice(layout[side]["dayparts"])}'] = ''
            cases.append(case)
        run = subprocess.run(['node', os.path.join(ROOT, 'tests', 'watch_runner.js')], input=json.dumps({'cases': cases}), capture_output=True, text=True)
        self.assertEqual(run.returncode, 0, run.stderr[-2000:])
        for case, page in zip(cases, json.loads(run.stdout)):
            sections = {'rosters': {f'{s}Roster': {DAY: case[s]} for s in W.SIDES},
                        'setups': {'posAssignments': case['placed'], 'trainPairs': case['pairs']}}
            now = datetime.fromisoformat(case['now']).replace(tzinfo=TZ)
            for side in W.SIDES:
                self.assertEqual(W.floor(sections, layout, side, now), page[side], f'{side} at {case["now"]}')

    def test_the_directors_own_order_of_positions_counts(self):
        dp = 'Dinner (5:00-8:00)'
        sections = {'rosters': ROSTERS, 'setups': {}, 'manager': {'positionLists': {'boh': {dp: ['Sauces', 'Breader 1']}}}}
        got = W.floor(sections, setup_feed.load_layout(), 'boh', datetime.fromtimestamp(ms('17:42') / 1000, TZ))
        self.assertEqual(got, {'daypart': 'Dinner', 'on': 1, 'open': ['Sauces']})

    def test_the_same_numbers_as_the_pages_rules(self):
        js = lambda f: open(os.path.join(ROOT, 'static', 'js', f), encoding='utf-8').read()
        for f, line in (('break-planner.js', f'const BREAK_LEN = {W.BREAK_LEN};'), ('break-planner.js', f'const BREAK_MIN_SHIFT = {W.BREAK_MIN_SHIFT};'),
                        ('setup-rules.js', f'const SU_EDGE_MIN = {W.EDGE_MIN};'), ('setup-rules.js', f'const SU_HANDOFF_EARLY_MIN = {W.HANDOFF_EARLY_MIN};'),
                        ('setup-rules.js', f'const SU_HANDOFF_LATE_MIN = {W.HANDOFF_LATE_MIN};'), ('daypicker-and-positions.js', f'const ROSTER_BRIEF_MIN = {W.BRIEF_MIN};')):
            self.assertIn(line, js(f))


class Reads(unittest.TestCase):
    def test_who_is_out_then_who_has_one_coming(self):
        now = ms('17:42')
        setups = {'breakCountdowns': {f'foh||{DAY}||Jordan Reyes': now + 13 * MIN}, 'completedBreaks': {}}
        got = W.breaks({'rosters': ROSTERS, 'setups': setups}, datetime.fromtimestamp(now / 1000, TZ), now)
        self.assertEqual([(b['short'], b.get('until'), b.get('since')) for b in got],
                         [('Jordan', now + 13 * MIN, None), ('Sol', None, ms('12:00')), ('Leo', None, ms('13:00')), ('Ana', None, ms('14:00'))])
        self.assertEqual(got[1]['off'], ms('21:00'))

    def test_a_break_that_ran_out_or_was_marked_is_done(self):
        now = ms('17:42')
        setups = {'breakCountdowns': {f'foh||{DAY}||Jordan Reyes': now - MIN}, 'completedBreaks': {f'foh||{DAY}||Leo Park': True}}
        got = W.breaks({'rosters': ROSTERS, 'setups': setups}, datetime.fromtimestamp(now / 1000, TZ), now)
        self.assertEqual([b['short'] for b in got], ['Sol', 'Ana'])

    def test_timers_soonest_first_paused_last(self):
        def ev(clock, typ, data):
            at = ms(clock)
            return {'id': f'{at:013d}-{typ}', 'at': at, 'type': typ, 'data': data}
        events = [ev('15:38', 'reset', {'timerId': 'lot'}), ev('17:21', 'reset', {'timerId': 'restroom'}),
                  ev('17:20', 'reset', {'timerId': 'dining'}), ev('17:30', 'pause', {'timerId': 'dining', 'until': ms('18:00')})]
        got = W.timers(events, ms('17:42'), TZ)
        self.assertEqual([t['id'] for t in got], ['lot', 'restroom', 'playground', 'dining'])
        self.assertEqual(got[0], {'id': 'lot', 'name': 'Lot Sweep', 'every': 120, 'due': ms('17:38')})
        self.assertIsNone(got[2]['due'])                       # nobody has reset it yet
        self.assertEqual(got[3]['paused'], ms('18:00'))
        self.assertEqual(W.timers(events, ms('22:30'), TZ), [])                      # closed
        self.assertEqual(W.timers(events, ms('12:00', '2026-12-27'), TZ), [])        # a Sunday


class Route(unittest.TestCase):
    def setUp(self):
        appmod.app.config['SESSION_COOKIE_SECURE'] = False
        appmod.db.reference = lambda path: FakeRef(path)
        appmod._read_sections = READ_SECTIONS
        appmod._cache.clear()
        appmod._deltas.clear()
        appmod._cache_ready = False
        appmod.app.extensions['timer_store'].reset()
        store.clear()
        store['appState'] = json.dumps({'posAssignments': {f'foh||{DAY}||Dinner (5:00-8:00)||iPOS 1 (Captain)': 'Ana Moss'},
                                        'breakCountdowns': {}, 'completedBreaks': {}, **ROSTERS})
        self.now = ms('17:42')
        self.client('lead').post('/api/state/load', json={})      # the store's day has begun
        patch = mock.patch.object(W.time, 'time', lambda: self.now / 1000)
        patch.start()
        self.addCleanup(patch.stop)

    def client(self, role=None):
        c = appmod.app.test_client()
        if role:
            with c.session_transaction() as sess:
                sess['user'] = {'name': 'Casey Lead', 'role': role}
        return c

    def test_team_leads_and_up_only(self):
        self.assertEqual(self.client().get('/api/watch').status_code, 401)
        self.assertEqual(self.client('member').get('/api/watch').status_code, 403)
        self.assertEqual(self.client('trainer').post('/api/watch/break', json={}).status_code, 403)
        self.assertEqual(self.client('lead').get('/api/watch').status_code, 200)

    def test_one_small_reply(self):
        r = self.client('lead').get('/api/watch')
        d = r.get_json()
        self.assertEqual(set(d), {'now', 'open', 'me', 'timers', 'breaks', 'floor'})
        self.assertEqual(d['floor']['foh']['daypart'], 'Dinner')
        self.assertEqual(r.headers['Cache-Control'], 'no-store')
        self.assertLess(len(r.data), 2000)

    def tap(self, do, name='Leo Park', c=None):
        return (c or self.client('lead')).post('/api/watch/break', json={'side': 'foh', 'name': name, 'do': do})

    def test_a_break_starts_and_ends_and_the_phones_hear_it(self):
        phone = self.client('lead')
        had = phone.post('/api/state/load', json={}).get_json()['versions']
        key = f'foh||{DAY}||Leo Park'
        first = self.tap('start').get_json()['breaks'][0]
        self.assertEqual((first['short'], first['until']), ('Leo', self.now + 30 * MIN))
        self.now += 5 * MIN
        self.tap('start')                                      # a second tap doesn't start it over
        self.assertEqual(appmod._cache['setups']['data']['breakCountdowns'][key], self.now + 25 * MIN)
        self.assertNotIn('Leo', [b['short'] for b in self.tap('done').get_json()['breaks']])
        saved = json.loads(store[f'{appmod.STATE_ROOT}/setups'])
        self.assertEqual((saved['breakCountdowns'], saved['completedBreaks']), ({}, {key: True}))
        self.assertEqual(saved['posAssignments'], {f'foh||{DAY}||Dinner (5:00-8:00)||iPOS 1 (Captain)': 'Ana Moss'})
        heard = phone.post('/api/state/sync', json={'versions': had, 'deltas': True}).get_json()
        self.assertIn('setups', {**(heard.get('sections') or {}), **(heard.get('deltas') or {})})

    def test_a_mistaken_start_is_taken_back(self):
        self.tap('start')
        self.assertIn('since', next(b for b in self.tap('cancel').get_json()['breaks'] if b['short'] == 'Leo'))

    def test_refusals(self):
        with mock.patch.object(appmod, '_read_sections', return_value=None):
            self.assertEqual(self.client('lead').get('/api/watch').status_code, 503)
        self.assertEqual(self.tap('start', 'Nobody Here').status_code, 409)
        self.assertEqual(self.tap('dance').status_code, 400)
        with mock.patch.object(appmod, '_write_section', side_effect=RuntimeError):
            self.assertEqual(self.tap('start').status_code, 503)


if __name__ == '__main__':
    unittest.main()
