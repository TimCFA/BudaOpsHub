"""The team's requests (Tim, Dec 3 2026; phase 2 of the scheduler):
schedule_requests.py and schedule-requests.js. Releasing and picking up
shifts, time off and availability, answered by a director, the Admin Team or
the manager PIN, and off for the team until a director turns it on.

Run: python3 -m unittest discover tests
Firebase is a tree in memory (FakeRef). Every name here is made up.
"""
import json
import os
import re
import sys
import time
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import schedule_api as SB  # noqa: E402
import schedule_requests as SR  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tree = {}
reads = []


class FakeRef:
    """Firebase's get / set / update on a nested dict, and a query for the
    keys from one on (what an events store asks for after its first read)."""

    def __init__(self, path, start=None):
        self.parts = [p for p in path.strip('/').split('/') if p]
        self.start = start

    def _node(self, parts, make=False):
        node = tree
        for p in parts:
            if not isinstance(node.get(p), dict):
                if not make:
                    return None
                node[p] = {}
            node = node[p]
        return node

    def get(self):
        reads.append('/'.join(self.parts) + ('?from' if self.start else ''))
        parent = self._node(self.parts[:-1])
        got = parent.get(self.parts[-1]) if parent is not None else None
        if self.start and isinstance(got, dict):
            got = {k: v for k, v in got.items() if k >= self.start}
        return json.loads(json.dumps(got)) if got not in (None, {}) else None

    def set(self, value):
        parent = self._node(self.parts[:-1], make=True)
        if value is None:
            parent.pop(self.parts[-1], None)
        else:
            parent[self.parts[-1]] = json.loads(json.dumps(value))

    def update(self, values):
        assert values and isinstance(values, dict)
        for path, value in values.items():
            FakeRef('/'.join(self.parts + [path])).set(value)

    def order_by_key(self):
        return self

    def start_at(self, key):
        return FakeRef('/'.join(self.parts), start=key)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def h(n):
    return int(n * 60)


MON = '2026-12-07'
DAYS = SB.week_days(MON)
ANY = {k: {'kind': 'any'} for k in SB.DAY_KEYS}


def ev(i, typ, who, **data):
    return {'id': f'e{i:02d}', 'type': typ, 'at': i, 'by': who, 'byId': SB.key(who), 'data': data}


def release(i, who, shift='s1', day=5, start=16, end=22, side='foh'):
    return ev(i, 'release', who, week=MON, shift=shift, date=DAYS[day], start=h(start), end=h(end), side=side, name=who)


class Fold(unittest.TestCase):
    def test_a_released_shift_is_picked_up_once_someone_approves(self):
        events = [release(1, 'Eli Tucker')]
        rel, ask = SR.fold(events)
        self.assertEqual((rel['e01']['state'], ask), ('open', {}))
        events.append(ev(2, 'pickup', 'Sofia Marin', release='e01'))
        rel, ask = SR.fold(events)
        self.assertEqual((rel['e01']['state'], rel['e01']['pickup'], ask['e02']['state']), ('asked', 'e02', 'waiting'))
        # someone else can't ask for a shift that is already asked for, nor the one who released it
        rel, ask = SR.fold(events + [ev(3, 'pickup', 'Marcus Hale', release='e01'), ev(4, 'pickup', 'Eli Tucker', release='e01')])
        self.assertEqual(set(ask), {'e02'})
        rel, ask = SR.fold(events + [ev(5, 'decide', 'Tim Lane', req='e02', ok=True)])
        self.assertEqual((rel['e01']['state'], rel['e01']['takenBy'], ask['e02']['state'], ask['e02']['decidedBy']),
                         ('taken', 'Sofia Marin', 'approved', 'Tim Lane'))

    def test_declined_or_withdrawn_and_the_shift_is_open_again(self):
        events = [release(1, 'Eli Tucker'), ev(2, 'pickup', 'Sofia Marin', release='e01')]
        rel, ask = SR.fold(events + [ev(3, 'decide', 'Tim Lane', req='e02', ok=False, why='Sofia closes that night')])
        self.assertEqual((rel['e01']['state'], rel['e01']['pickup'], ask['e02']['state'], ask['e02']['why']),
                         ('open', None, 'declined', 'Sofia closes that night'))
        rel, ask = SR.fold(events + [ev(3, 'withdraw', 'Marcus Hale', req='e02')])
        self.assertEqual(ask['e02']['state'], 'waiting')                      # only the one who asked takes it back
        rel, ask = SR.fold(events + [ev(3, 'withdraw', 'Sofia Marin', req='e02'), ev(4, 'pickup', 'Marcus Hale', release='e01')])
        self.assertEqual((ask['e02']['state'], rel['e01']['pickup'], ask['e04']['state']), ('withdrawn', 'e04', 'waiting'))
        # answered once: a second answer changes nothing
        rel, ask = SR.fold(events + [ev(3, 'decide', 'Tim Lane', req='e02', ok=False), ev(4, 'decide', 'Dana Price', req='e02', ok=True)])
        self.assertEqual((ask['e02']['state'], rel['e01']['state']), ('declined', 'open'))

    def test_taking_a_shift_back_clears_whoever_asked_for_it(self):
        events = [release(1, 'Eli Tucker'), ev(2, 'pickup', 'Sofia Marin', release='e01')]
        rel, ask = SR.fold(events + [ev(3, 'keep', 'Sofia Marin', release='e01')])
        self.assertEqual(rel['e01']['state'], 'asked')                        # not hers to take back
        rel, ask = SR.fold(events + [ev(3, 'keep', 'Eli Tucker', release='e01')])
        self.assertEqual((rel['e01']['state'], ask['e02']['state'], ask['e02']['why']), ('kept', 'void', 'Taken back'))
        # released again later: a new release, the old one left as it ended
        rel, ask = SR.fold(events + [ev(3, 'keep', 'Eli Tucker', release='e01'), release(4, 'Eli Tucker')])
        self.assertEqual((rel['e01']['state'], rel['e04']['state']), ('kept', 'open'))
        # one release of a shift at a time; a schedule that changed under it voids it
        rel, ask = SR.fold(events + [release(3, 'Eli Tucker'), ev(4, 'void', 'Casey Doyle', release='e01')])
        self.assertEqual((set(rel), rel['e01']['state'], ask['e02']['state']), ({'e01'}, 'void', 'void'))

    def test_time_off_and_availability_wait_for_an_answer(self):
        part = dict(ANY, mon={'kind': 'part', 'from': h(15.5), 'to': h(22)})
        events = [ev(1, 'timeoff', 'Hannah Cole', **{'from': '2026-12-19', 'to': '2026-12-20', 'note': 'Family in town', 'asked': '2026-12-03'}),
                  ev(2, 'avail', 'Hannah Cole', days=ANY), ev(3, 'avail', 'Eli Tucker', days=part)]
        rel, ask = SR.fold(events)
        self.assertEqual([ask[k]['state'] for k in ('e01', 'e02', 'e03')], ['waiting'] * 3)
        self.assertEqual(SR.approved(ask), {'off': {}, 'avail': {}})
        events += [ev(4, 'decide', 'Tim Lane', req='e01', ok=True), ev(5, 'decide', 'Tim Lane', req='e02', ok=True),
                   ev(6, 'decide', 'Tim Lane', req='e03', ok=False)]
        rel, ask = SR.fold(events)
        self.assertEqual(SR.approved(ask), {'off': {'hannah cole': [('2026-12-19', '2026-12-20')]}, 'avail': {'hannah cole': ANY}})
        # a later approved availability stands in for the earlier one; approved time off can be given back
        events += [ev(7, 'avail', 'Hannah Cole', days=part), ev(8, 'decide', 'Dana Price', req='e07', ok=True), ev(9, 'withdraw', 'Hannah Cole', req='e01')]
        rel, ask = SR.fold(events)
        self.assertEqual(SR.approved(ask), {'off': {}, 'avail': {'hannah cole': part}})
        self.assertEqual(ask['e01']['state'], 'withdrawn')

    def test_a_days_availability_as_it_is_typed(self):
        self.assertEqual(SR.clean_avail(dict(ANY, sat={'kind': 'none'}))['sat'], {'kind': 'none'})
        got = SR.clean_avail(dict(ANY, mon={'kind': 'part', 'from': h(15.5), 'to': h(22), 'extra': 1}))
        self.assertEqual(got['mon'], {'kind': 'part', 'from': 930, 'to': 1320})
        # the whole day typed as hours is any time
        self.assertEqual(SR.clean_avail(dict(ANY, tue={'kind': 'part', 'from': h(5), 'to': h(24)}))['tue'], {'kind': 'any'})
        for bad in ({}, {k: ANY[k] for k in SB.DAY_KEYS[:5]}, dict(ANY, mon={'kind': 'part', 'from': h(16), 'to': h(15)}),
                    dict(ANY, mon={'kind': 'part', 'from': h(16), 'to': h(16.5)}), dict(ANY, mon={'kind': 'part', 'from': '4p', 'to': h(20)}),
                    dict(ANY, mon={'kind': 'maybe'}), 'any'):
            with self.assertRaises(SB.Refused):
                SR.clean_avail(bad)

    def test_a_shift_handed_over_is_a_leaders_only_if_they_are_one(self):
        s = {'id': 's1', 'name': 'Leo Park', 'date': DAYS[0], 'side': 'foh', 'start': 360, 'end': 840, 'leader': True, 'training': True, 'note': 'Open'}
        self.assertEqual(SR.handed(s, 'Sofia Marin', 'member'), {'name': 'Sofia Marin', 'date': DAYS[0], 'side': 'foh', 'start': 360, 'end': 840, 'note': 'Open'})
        self.assertTrue(SR.handed(s, 'Maya Bennett', 'lead')['leader'])
        self.assertNotIn('leader', SR.handed(dict(s, side='truck'), 'Maya Bennett', 'lead'))

    def test_the_availability_download_is_the_hotschedules_reports_layout(self):
        text = SR.availability_csv(MON, [('Sofia Marin', dict(ANY, mon={'kind': 'part', 'from': h(17), 'to': h(24)}, sat={'kind': 'none'})),
                                         ('Eli Tucker', None), ('=Formula', ANY)])
        rows = text.split('\r\n')
        self.assertEqual(rows[0], 'Employees,Mon  12/7/26,Tue  12/8/26,Wed  12/9/26,Thu  12/10/26,Fri  12/11/26,Sat  12/12/26')
        self.assertEqual(rows[1].split(',')[0], "'=Formula")                  # never run as a formula
        self.assertEqual(rows[2], 'Eli Tucker' + ',Not on file' * 6)
        self.assertEqual(rows[3], 'Sofia Marin,Partially Available 5:00 PM - 12:00 AM' + ',Available All Day' * 4 + ',Unavailable All Day')
        off = SR.timeoff_csv([{'by': 'Hannah Cole', 'from': '2026-12-19', 'to': '2026-12-20', 'state': 'approved', 'asked': '2026-12-03',
                               'decidedBy': 'Tim Lane', 'note': 'Family, in town'}])
        self.assertEqual(off.split('\r\n')[:2], ['Name,From,To,Status,Asked,Answered by,Note',
                                                 'Hannah Cole,2026-12-19,2026-12-20,Approved,2026-12-03,Tim Lane,"Family, in town"'])


def sh(sid, name, day, start, end, side='foh', **more):
    return dict({'id': sid, 'name': name, 'date': DAYS[day], 'side': side, 'start': h(start), 'end': h(end)}, **more)


def flags(shifts, asks, stored=None, people=('Hannah Cole', 'Eli Tucker', 'Alexander Hart')):
    team = SB.Team([{'name': n, 'role': 'member'} for n in people], {}, {})
    return [f for f in SB.check(shifts, MON, SB.rules_now(stored or {}), team, asks) if f['rule'] in ('timeoff', 'avail')]


class Rules(unittest.TestCase):
    def test_a_shift_on_approved_time_off_must_be_fixed(self):
        asks = {'off': {'hannah cole': [(DAYS[4], DAYS[5])]}, 'avail': {}}
        got = flags([sh('a', 'Hannah Cole', 3, 6, 14, 'boh'), sh('b', 'Hannah Cole', 5, 6, 14, 'boh'), sh('c', 'Eli Tucker', 5, 6, 14)], asks)
        self.assertEqual([(f['rule'], f['level'], f['name'], f['date'], f['shifts'], f['tag']) for f in got],
                         [('timeoff', 'fix', 'Hannah Cole', DAYS[5], ['b'], 'Time off')])
        self.assertEqual(got[0]['text'], 'Hannah has approved time off Dec 11 to Dec 12.')
        self.assertEqual(flags([sh('b', 'Hannah Cole', 5, 6, 14)], asks, {'timeoff': {'on': False}}), [])
        self.assertEqual(flags([sh('b', 'Hannah Cole', 5, 6, 14)], None), [])            # nothing asked, nothing flagged

    def test_a_shift_outside_someones_availability_is_worth_a_look(self):
        days = dict(ANY, mon={'kind': 'part', 'from': h(15.5), 'to': h(24)}, tue={'kind': 'none'}, wed={'kind': 'part', 'from': h(5), 'to': h(14)})
        asks = {'off': {}, 'avail': {'eli tucker': days}}
        got = flags([sh('a', 'Eli Tucker', 0, 14, 20), sh('b', 'Eli Tucker', 0, 16, 22.5), sh('c', 'Eli Tucker', 1, 16, 20),
                     sh('d', 'Eli Tucker', 2, 6, 14), sh('e', 'Eli Tucker', 2, 12, 16), sh('f', 'Eli Tucker', 3, 5.5, 22)], asks)
        self.assertEqual([(f['level'], f['date'], f['shifts']) for f in got], [('look', DAYS[0], ['a']), ('look', DAYS[1], ['c']), ('look', DAYS[2], ['e'])])
        self.assertEqual([f['text'] for f in got], ['Eli’s availability on Mondays: from 3:30p.', 'Eli’s availability on Tuesdays: not available.',
                                                    'Eli’s availability on Wednesdays: until 2:00p.'])
        self.assertEqual(SB.avail_words({'kind': 'part', 'from': h(10), 'to': h(16)}), '10:00a to 4:00p')
        # an office shift is a director's own; the rule can be switched off
        self.assertEqual(flags([sh('c', 'Eli Tucker', 1, 9, 12, 'office')], asks), [])
        self.assertEqual(flags([sh('c', 'Eli Tucker', 1, 16, 20)], asks, {'avail': {'on': False}}), [])

    def test_the_schedules_spelling_finds_the_person_the_hubs_one_way(self):
        asks = {'off': {'alexander hart': [(DAYS[0], DAYS[0])]}, 'avail': {}}
        self.assertEqual(len(flags([sh('a', 'Alexandar Hart', 0, 6, 14)], asks)), 1)

    def test_the_request_rules_are_on_the_list_tim_can_change(self):
        rules = {r['id']: r for r in SB.rules_now({})}
        self.assertEqual([(rules[k]['group'], rules[k]['level'], rules[k]['on']) for k in ('timeoff', 'avail', 'notice')],
                         [('Requests', 'fix', True), ('Requests', 'look', True), ('Requests', 'note', True)])
        self.assertEqual(rules['notice']['vals'][0]['v'], 14)

    def test_paid_hours_are_the_hours_rules_own(self):
        week = [sh('a', 'Eli Tucker', 0, 6, 15.5), sh('b', 'Eli Tucker', 1, 6, 10), sh('c', 'Eli Tucker', 1, 9, 12)]
        self.assertEqual(SB.paid_minutes(week, {'from': 6, 'minutes': 30}), 570 - 30 + 360)
        self.assertEqual(SB.paid_minutes(week, None), 570 + 360)


TEAM = (('Eli Tucker', 'member'), ('Sofia Marin', 'member'), ('Marcus Hale', 'member'), ('Bella Ortiz', 'member'), ('Hannah Cole', 'member'),
        ('Maya Bennett', 'lead'), ('Owen Brooks', 'trainer'))


class Api(unittest.TestCase):
    def setUp(self):
        tree.clear()
        del reads[:]
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        self.auth = dict(appmod._auth_cache)
        appmod._auth_cache.update(settings={}, gen={}, devices={}, at=time.monotonic(),
                                  pins={f'p{i}': {'name': n, 'role': r} for i, (n, r) in enumerate(TEAM)})
        self.reset()
        self.c = appmod.app.test_client()
        today = date.fromisoformat(appmod._badges_today())
        self.today = today.isoformat()
        self.this_week = (today - timedelta(days=today.weekday())).isoformat()
        self.week = (today - timedelta(days=today.weekday()) + timedelta(days=7)).isoformat()
        self.days = SB.week_days(self.week)

    def reset(self):
        appmod.app.extensions['schedule_store'].reset()
        appmod.app.extensions['schedule_asks'].reset()
        appmod.app.extensions['schedule_team_reset']()

    def tearDown(self):
        appmod.db.reference = self.was
        appmod._auth_cache.clear()
        appmod._auth_cache.update(self.auth)
        self.reset()

    def as_(self, name=None, role='member', manager=False):
        with self.c.session_transaction() as s:
            s.clear()
            if name:
                s['user'] = {'name': name, 'role': role, 'via': 'pin'}
            if manager:
                s['manager'] = True

    def shift(self, name, day, start, end, side='foh', week=None, **more):
        return dict({'name': name, 'date': SB.week_days(week or self.week)[day], 'side': side, 'start': h(start), 'end': h(end)}, **more)

    def publish(self, *shifts, week=None, on=True):
        week = week or self.week
        self.as_('Casey Doyle', 'director')
        r = self.c.post('/api/schedule/shifts', json={'week': week, 'replace': True, 'ops': [{'op': 'set', 'shift': s} for s in shifts]})
        self.assertEqual(r.status_code, 200, r.get_json())
        r = self.c.post('/api/schedule/publish', json={'week': week, 'anyway': True})
        self.assertEqual(r.status_code, 200, r.get_json())
        if on:
            self.assertEqual(self.c.post('/api/schedule/requests', json={'op': 'switch', 'on': True}).status_code, 200)
        return r.get_json()

    def mine(self, name, role='member'):
        self.as_(name, role)
        r = self.c.get('/api/schedule/mine')
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def do(self, name, role='member', **op):
        self.as_(name, role)
        return self.c.post('/api/schedule/mine', json=op)

    def waiting(self, name='Tim Lane', role='director'):
        self.as_(name, role)
        return self.c.get('/api/schedule/requests').get_json()

    def answer(self, rid, ok=True, name='Tim Lane', role='director', **more):
        self.as_(name, role)
        return self.c.post('/api/schedule/requests', json=dict({'op': 'decide', 'id': rid, 'ok': ok}, **more))

    def a_week(self):
        """Eli Sat 4-10, Sofia and Marcus on other days, Bella in the kitchen."""
        return self.publish(self.shift('Eli Tucker', 0, 16, 22), self.shift('Eli Tucker', 5, 16, 22), self.shift('Sofia Marin', 0, 6, 14),
                            self.shift('Sofia Marin', 1, 6, 14), self.shift('Marcus Hale', 5, 14, 20), self.shift('Bella Ortiz', 5, 6, 14, 'boh'),
                            self.shift('Maya Bennett', 5, 14, 22.5, leader=True))

    def sat(self, name='Eli Tucker'):
        return next(s for s in self.mine(name)['shifts'] if s['date'] == self.days[5])

    def released(self):
        s = self.sat()
        r = self.do('Eli Tucker', op='release', week=s['week'], shift=s['id'])
        self.assertEqual(r.status_code, 200, r.get_json())
        return next(x for x in r.get_json()['shifts'] if x['id'] == s['id'])['release']['id']

    # ----- who, and the switch -----

    def test_it_is_off_for_the_team_until_a_director_turns_it_on(self):
        self.publish(self.shift('Eli Tucker', 5, 16, 22), self.shift('Casey Doyle', 5, 6, 14), on=False)
        self.assertEqual(self.mine('Eli Tucker'), {'on': False})
        s_id = next(iter(tree['sched']['weeks'][self.week]['live']))
        self.assertEqual(self.do('Eli Tucker', op='release', week=self.week, shift=s_id).status_code, 403)
        self.assertEqual(self.do('Eli Tucker', op='timeoff', **{'from': self.days[5]}).status_code, 403)
        # those who build the schedule can try it before anyone else sees it
        got = self.mine('Casey Doyle', 'director')
        self.assertEqual((got['on'], got['trying'], len(got['shifts'])), (True, True, 1))
        body = self.waiting()
        self.assertEqual((body['on'], body['count'], body['may']['switch']), (False, 0, True))
        # a Team Lead neither answers nor switches
        self.as_('Maya Bennett', 'lead')
        self.assertEqual(self.c.get('/api/schedule/requests').status_code, 403)
        self.assertEqual(self.c.post('/api/schedule/requests', json={'op': 'switch', 'on': True}).status_code, 403)
        self.as_('Dana Price', 'admin')
        self.assertEqual(self.c.post('/api/schedule/requests', json={'op': 'switch', 'on': 'yes'}).status_code, 400)
        body = self.c.post('/api/schedule/requests', json={'op': 'switch', 'on': True}).get_json()
        self.assertEqual((body['on'], body['switched']['by']), (True, 'Dana Price'))
        self.assertEqual(tree['sched']['requests']['settings']['on'], True)
        got = self.mine('Eli Tucker')
        self.assertEqual((got['on'], got['trying'], got['me']), (True, False, 'Eli Tucker'))

    def test_a_request_needs_a_name(self):
        self.a_week()
        self.as_()
        self.assertEqual(self.c.get('/api/schedule/mine').status_code, 401)
        self.assertEqual(self.c.get('/api/schedule/requests').status_code, 401)
        self.as_(manager=True)                                              # the shared PIN: answers, but has no shifts of its own
        self.assertEqual(self.c.get('/api/schedule/mine').status_code, 403)
        self.assertEqual(self.c.get('/api/schedule/requests').status_code, 200)
        self.assertEqual(self.c.get('/api/schedule/mine').headers['Cache-Control'], 'no-store')

    # ----- releasing and picking up -----

    def test_releasing_a_shift_keeps_it_yours_until_someone_is_approved(self):
        self.a_week()
        got = self.mine('Eli Tucker')
        self.assertEqual([(s['date'], s['start'], s['end'], s['side'], s['may']) for s in got['shifts']],
                         [(self.days[0], 960, 1320, 'foh', True), (self.days[5], 960, 1320, 'foh', True)])
        self.assertEqual([w['minutes'] for w in got['weeks'] if w['week'] == self.week], [720 - 60])        # paid hours: each 6 h shift's break is off
        rid = self.released()
        s = self.sat()
        self.assertEqual((s['release'], s['may']), ({'id': rid, 'state': 'open', 'by': ''}, False))
        self.assertEqual(self.do('Eli Tucker', op='release', week=s['week'], shift=s['id']).status_code, 400)       # once
        self.assertEqual(len(self.get_week()['roster']['days'][self.days[5]]['foh']), 3)                             # the schedule hasn't changed
        # not someone else's shift, and not one that isn't there
        self.assertEqual(self.do('Sofia Marin', op='release', week=s['week'], shift=s['id']).status_code, 400)
        self.assertEqual(self.do('Eli Tucker', op='release', week=s['week'], shift='nothere').status_code, 400)
        self.assertEqual(self.do('Eli Tucker', op='nonsense').status_code, 400)
        # taken back
        self.assertEqual(self.do('Sofia Marin', op='keep', id=rid).status_code, 400)
        r = self.do('Eli Tucker', op='keep', id=rid)
        self.assertEqual(r.status_code, 200)
        self.assertNotIn('release', self.sat())
        self.assertEqual(self.do('Eli Tucker', op='keep', id=rid).status_code, 400)

    def get_week(self):
        self.as_('Casey Doyle', 'director')
        return self.c.get(f'/api/schedule/week?week={self.week}').get_json()

    def test_todays_shift_is_a_call_and_an_office_shift_is_a_directors(self):
        first = SB.week_days(self.this_week)[0]                             # this week's Monday is today or earlier
        self.publish(self.shift('Eli Tucker', 0, 16, 22, week=self.this_week), week=self.this_week)
        self.publish(self.shift('Eli Tucker', 0, 9, 12, 'office'), self.shift('Sofia Marin', 0, 6, 14))
        sid = next(iter(tree['sched']['weeks'][self.this_week]['live']))
        got = self.mine('Eli Tucker')
        self.assertEqual([(s['date'], s['may']) for s in got['shifts'] if s['week'] == self.this_week],
                         [(first, False)] if first == self.today else [])
        r = self.do('Eli Tucker', op='release', week=self.this_week, shift=sid)
        self.assertEqual(r.status_code, 400)
        self.assertIn('call or text a leader', r.get_json()['error'])
        office = next(s for s in got['shifts'] if s['side'] == 'office')
        self.assertFalse(office['may'])
        self.assertEqual(self.do('Eli Tucker', op='release', week=self.week, shift=office['id']).status_code, 400)

    def test_open_shifts_are_the_ones_you_could_work(self):
        self.a_week()
        rid = self.released()
        got = self.mine('Sofia Marin')
        self.assertEqual(got['open'], [{'id': rid, 'date': self.days[5], 'start': 960, 'end': 1320, 'side': 'foh', 'by': 'Eli Tucker',
                                        'after': 2 * 450 + 330}])            # "You would be at 20.5 h this week"
        self.assertEqual(self.mine('Eli Tucker')['open'], [])                # not your own
        self.assertEqual(self.mine('Marcus Hale')['open'], [])               # already working then
        self.assertEqual(self.mine('Bella Ortiz')['open'], [])               # the kitchen's people aren't offered a Front shift
        self.assertEqual(len(self.mine('Hannah Cole')['open']), 1)           # nobody knows her side yet, so she sees it
        self.assertEqual(self.do('Marcus Hale', op='pickup', id=rid).status_code, 400)
        self.assertEqual(self.do('Eli Tucker', op='pickup', id=rid).status_code, 400)

    def test_a_pick_up_waits_for_an_answer_and_then_the_shift_changes_hands(self):
        self.a_week()
        rid = self.released()
        r = self.do('Sofia Marin', op='pickup', id=rid)
        self.assertEqual(r.status_code, 200, r.get_json())
        mine = r.get_json()
        self.assertEqual(mine['open'], [])
        self.assertEqual([(p['state'], p['date'], p['name']) for p in mine['pickups']], [('waiting', self.days[5], 'Eli Tucker')])
        self.assertEqual(self.sat()['release'], {'id': rid, 'state': 'asked', 'by': 'Sofia Marin'})
        self.assertEqual(self.do('Hannah Cole', op='pickup', id=rid).status_code, 409)                          # one asker at a time
        self.assertEqual(self.get_week()['requests'], 1)                                                        # the builder says one waits
        body = self.waiting()
        self.assertEqual((body['count'], len(body['shifts']), body['released']), (1, 1, []))
        row = body['shifts'][0]
        self.assertEqual((row['picker'], row['releaser'], row['date'], row['start'], row['end'], row['side']),
                         ('Sofia Marin', 'Eli Tucker', self.days[5], 960, 1320, 'foh'))
        self.assertEqual((row['pickerFrom'], row['pickerTo'], row['releaserTo'], row['flags']), (900, 1230, 330, []))    # "No rules broken"
        self.assertEqual(body['oldest'], row['at'])
        # the one who asked can't answer it; a Team Lead can't either
        self.assertEqual(self.answer(row['id'], name='Sofia Marin', role='admin').status_code, 403)
        self.assertEqual(self.answer(row['id'], name='Maya Bennett', role='lead').status_code, 403)
        r = self.answer(row['id'])
        self.assertEqual(r.status_code, 200, r.get_json())
        body = r.get_json()
        self.assertEqual((body['count'], body['shifts']), (0, []))
        # the page is handed that one day for Set Ups, in the roster import's shape
        self.assertEqual((body['apply']['week'], body['apply']['date'], list(body['apply']['days'])), (self.week, self.days[5], [self.days[5]]))
        self.assertEqual([p['name'] for p in body['apply']['days'][self.days[5]]['foh']], ['Marcus Hale', 'Maya Bennett', 'Sofia Marin'])
        self.assertEqual([(a['kind'], a['state'], a['name'], a['releaser'], a['by']) for a in body['answered']],
                         [('pickup', 'approved', 'Sofia Marin', 'Eli Tucker', 'Tim Lane')])
        # the published week and the draft both have it, so the builder shows nothing to publish again
        week = self.get_week()
        self.assertEqual((week['status'], week['changes'], week['requests']), ('published', [], 0))
        sat = [s for s in week['shifts'] if s['date'] == self.days[5] and s['start'] == 960]
        self.assertEqual([(s['name'], s['by']) for s in sat], [('Sofia Marin', 'Tim Lane')])
        self.assertEqual([s['date'] for s in self.mine('Eli Tucker')['shifts']], [self.days[0]])
        got = self.mine('Sofia Marin')
        self.assertEqual([s['date'] for s in got['shifts']], [self.days[0], self.days[1], self.days[5]])
        self.assertEqual([p['state'] for p in got['pickups']], ['approved'])
        self.assertEqual(self.answer(row['id']).status_code, 409)                                               # answered once

    def test_declined_and_the_shift_is_open_for_someone_else(self):
        self.a_week()
        rid = self.released()
        self.do('Sofia Marin', op='pickup', id=rid)
        row = self.waiting()['shifts'][0]
        r = self.answer(row['id'], ok=False, why='  Sofia opens the next morning ')
        self.assertEqual(r.status_code, 200)
        self.assertNotIn('apply', r.get_json())
        self.assertEqual([(a['state'], a['why']) for a in r.get_json()['answered']], [('declined', 'Sofia opens the next morning')])
        self.assertEqual([(s['name']) for s in self.get_week()['shifts'] if s['date'] == self.days[5] and s['start'] == 960], ['Eli Tucker'])
        self.assertEqual([(p['state'], p['why']) for p in self.mine('Sofia Marin')['pickups']], [('declined', 'Sofia opens the next morning')])
        self.assertEqual(self.sat()['release']['state'], 'open')
        self.assertEqual(len(self.mine('Hannah Cole')['open']), 1)
        self.assertEqual([(x['name'], x['date']) for x in self.waiting()['released']], [('Eli Tucker', self.days[5])])
        # asked, then taken back by the one who asked
        r = self.do('Hannah Cole', op='pickup', id=rid)
        pid = r.get_json()['pickups'][0]['id']
        self.assertEqual(self.do('Sofia Marin', op='withdraw', id=pid).status_code, 400)
        self.assertEqual(self.do('Hannah Cole', op='withdraw', id=pid).status_code, 200)
        self.assertEqual(self.waiting()['count'], 0)

    def test_the_answer_shows_what_the_rules_would_say(self):
        long_week = [self.shift('Marcus Hale', i, 6, 15.5) for i in range(5)]           # 45 paid hours
        self.publish(self.shift('Bella Ortiz', 5, 8, 12), self.shift('Maya Bennett', 5, 7, 13, leader=True), self.shift('Eli Tucker', 0, 6, 12), *long_week)
        bella = next(s for s in self.mine('Bella Ortiz')['shifts'])
        r = self.do('Bella Ortiz', op='release', week=self.week, shift=bella['id'])
        rid = r.get_json()['shifts'][0]['release']['id']
        self.assertEqual(self.mine('Marcus Hale')['open'][0]['after'], 45 * 60 + 240)
        self.do('Marcus Hale', op='pickup', id=rid)
        row = self.waiting()['shifts'][0]
        self.assertEqual((row['pickerFrom'], row['pickerTo'], row['releaserTo']), (2700, 2940, 0))
        self.assertEqual([(f['tag'], f['level']) for f in row['flags']], [('6 days', 'look'), ('Over 45 h', 'look')])          # not the shift's own shape, which was Bella's too
        self.answer(row['id'], ok=False)
        # a Team Leader's shift picked up by a team member leaves the side without one; picked up by a leader it stays a leader's
        maya = next(s for s in self.mine('Maya Bennett', 'lead')['shifts'])
        rid = self.do('Maya Bennett', 'lead', op='release', week=self.week, shift=maya['id']).get_json()['shifts'][0]['release']['id']
        self.do('Eli Tucker', op='pickup', id=rid)
        row = self.waiting()['shifts'][0]
        self.assertIn('No leader', [f['tag'] for f in row['flags']])
        self.assertEqual(self.answer(row['id']).status_code, 200)
        got = next(s for s in self.get_week()['shifts'] if s['date'] == self.days[5] and s['start'] == 420)
        self.assertEqual((got['name'], got.get('leader')), ('Eli Tucker', None))

    def test_a_leader_who_picks_up_a_shift_leads_it(self):
        self.publish(self.shift('Eli Tucker', 5, 16, 22), self.shift('Sofia Marin', 5, 10, 16), self.shift('Maya Bennett', 0, 6, 14, leader=True))
        rid = self.released()
        self.do('Maya Bennett', 'lead', op='pickup', id=rid)
        # Saturday had no Team Leader all day; with Maya it has one from 4:00p, and a gap that got shorter is not a problem to show
        self.assertEqual(self.waiting()['shifts'][0]['flags'], [])
        self.assertEqual(self.answer(self.waiting()['shifts'][0]['id']).status_code, 200)
        got = next(s for s in self.get_week()['shifts'] if s['date'] == self.days[5] and s['start'] == 960)
        self.assertEqual((got['name'], got['leader']), ('Maya Bennett', True))

    def test_a_schedule_that_changed_under_a_release_clears_it(self):
        self.a_week()
        rid = self.released()
        self.do('Sofia Marin', op='pickup', id=rid)
        row = self.waiting()['shifts'][0]
        # the builder moves Eli's Saturday an hour later and publishes again
        self.as_('Casey Doyle', 'director')
        sat = next(s for s in self.get_week()['shifts'] if s['name'] == 'Eli Tucker' and s['date'] == self.days[5])
        self.c.post('/api/schedule/shifts', json={'week': self.week, 'ops': [{'op': 'set', 'shift': dict(sat, start=h(17))}]})
        self.c.post('/api/schedule/publish', json={'week': self.week, 'anyway': True})
        self.assertNotIn('release', self.sat())
        self.assertTrue(self.waiting()['shifts'][0]['stale'])
        r = self.answer(row['id'])
        self.assertEqual(r.status_code, 409)
        self.assertIn('changed after it was released', r.get_json()['error'])
        self.assertEqual(self.waiting()['count'], 0)
        self.assertEqual([p['state'] for p in self.mine('Sofia Marin')['pickups']], ['void'])
        self.assertEqual([s['name'] for s in self.get_week()['shifts'] if s['date'] == self.days[5] and s['start'] == h(17)], ['Eli Tucker'])
        # and the shift as it now stands can be released afresh
        self.assertEqual(self.do('Eli Tucker', op='release', week=self.week, shift=sat['id']).status_code, 200)

    def test_a_draft_that_moved_on_is_left_alone(self):
        self.a_week()
        rid = self.released()
        self.do('Sofia Marin', op='pickup', id=rid)
        self.as_('Casey Doyle', 'director')
        sat = next(s for s in self.get_week()['shifts'] if s['name'] == 'Eli Tucker' and s['date'] == self.days[5])
        self.c.post('/api/schedule/shifts', json={'week': self.week, 'ops': [{'op': 'set', 'shift': dict(sat, end=h(21))}]})     # not published
        self.assertEqual(self.answer(self.waiting()['shifts'][0]['id']).status_code, 200)
        week = self.get_week()
        self.assertEqual(week['status'], 'changed')
        self.assertEqual([(s['name'], s['end']) for s in week['shifts'] if s['id'] == sat['id']], [('Eli Tucker', h(21))])
        self.assertEqual(tree['sched']['weeks'][self.week]['live'][sat['id']]['name'], 'Sofia Marin')

    def test_an_answer_tried_twice_hands_the_shift_over_once(self):
        self.a_week()
        rid = self.released()
        self.do('Sofia Marin', op='pickup', id=rid)
        row = self.waiting()['shifts'][0]
        asks = appmod.app.extensions['schedule_asks']
        real, calls = asks.add, []

        def flaky(typ, p, data):
            calls.append(typ)
            if len(calls) == 1:
                raise SB.Unavailable()
            return real(typ, p, data)
        asks.add = flaky
        try:
            self.assertEqual(self.answer(row['id']).status_code, 503)        # the week was written, the answer wasn't
            r = self.answer(row['id'])
        finally:
            asks.add = real
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(calls, ['decide', 'decide'])
        self.assertEqual([p['state'] for p in self.mine('Sofia Marin')['pickups']], ['approved'])
        self.assertEqual([s['name'] for s in self.get_week()['shifts'] if s['date'] == self.days[5] and s['start'] == 960], ['Sofia Marin'])

    # ----- time off -----

    def test_time_off_is_whole_days_from_tomorrow(self):
        self.a_week()
        ask = lambda **d: self.do('Hannah Cole', op='timeoff', **d)
        far = (date.fromisoformat(self.today) + timedelta(days=30)).isoformat()
        self.assertEqual(ask(**{'from': self.today}).status_code, 400)
        self.assertEqual(ask(**{'from': far, 'to': self.days[0]}).status_code, 400)
        self.assertEqual(ask(**{'from': 'soon'}).status_code, 400)
        self.assertEqual(ask(**{'from': far, 'to': (date.fromisoformat(far) + timedelta(days=40)).isoformat()}).status_code, 400)
        self.assertEqual(ask(**{'from': (date.fromisoformat(self.today) + timedelta(days=500)).isoformat()}).status_code, 400)
        r = ask(**{'from': self.days[4], 'to': self.days[5], 'note': 'Family in town'})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual([(t['from'], t['to'], t['note'], t['state'], t['asked']) for t in r.get_json()['timeoff']],
                         [(self.days[4], self.days[5], 'Family in town', 'waiting', self.today)])
        self.assertEqual(ask(**{'from': self.days[5]}).status_code, 400)                # those days are asked for already
        self.assertEqual(ask(**{'from': self.days[2]}).status_code, 200)                # one day: the last day is the first
        self.assertEqual(self.mine('Eli Tucker')['timeoff'], [])                        # nobody else's shows

    def test_approved_time_off_is_checked_by_the_builder(self):
        self.publish(self.shift('Hannah Cole', 5, 6, 14, 'boh'), self.shift('Hannah Cole', 0, 6, 14, 'boh'), self.shift('Bella Ortiz', 5, 6, 14, 'boh'),
                     self.shift('Owen Brooks', 4, 6, 14, 'boh'), self.shift('Eli Tucker', 4, 6, 14))
        for name in ('Bella Ortiz', 'Owen Brooks', 'Eli Tucker'):
            self.do(name, op='timeoff', **{'from': self.days[4], 'to': self.days[4]})
        for row in self.waiting()['timeoff']:
            self.answer(row['id'])
        self.assertEqual([f for f in self.get_week()['flags'] if f['rule'] == 'timeoff'][0]['name'], 'Eli Tucker')    # each scheduled on their day off
        self.do('Hannah Cole', op='timeoff', **{'from': self.days[4], 'to': self.days[5], 'note': 'Family in town'})
        body = self.waiting()
        row = body['timeoff'][0]
        self.assertEqual((row['name'], row['from'], row['to'], row['days'], row['note'], row['side']),
                         ('Hannah Cole', self.days[4], self.days[5], 2, 'Family in town', 'boh'))
        self.assertEqual([(s['date'], s['start'], s['end']) for s in row['shifts']], [(self.days[5], 360, 840)])     # she is scheduled that Saturday
        self.assertEqual(row['others'], 2)                                              # two others on the Kitchen side are already off
        ahead = (date.fromisoformat(self.days[4]) - date.fromisoformat(self.today)).days
        self.assertEqual((row['short'], row['notice']), (ahead if ahead < 14 else None, 14))
        self.assertEqual(self.answer(row['id'], name='Hannah Cole', role='director').status_code, 403)
        self.assertEqual(self.answer(row['id']).status_code, 200)
        got = [f for f in self.get_week()['flags'] if f['rule'] == 'timeoff' and f['name'] == 'Hannah Cole']
        self.assertEqual([(f['level'], f['date']) for f in got], [('fix', self.days[5])])
        mine = self.mine('Hannah Cole')
        self.assertEqual([t['state'] for t in mine['timeoff']], ['approved'])
        # given back: the flag goes
        self.assertEqual(self.do('Hannah Cole', op='withdraw', id=mine['timeoff'][0]['id']).status_code, 200)
        self.assertEqual([f for f in self.get_week()['flags'] if f['rule'] == 'timeoff' and f['name'] == 'Hannah Cole'], [])
        self.assertEqual(self.mine('Hannah Cole')['timeoff'], [])

    def test_the_notice_rule_only_marks_a_request(self):
        self.a_week()
        self.as_('Casey Doyle', 'director')
        self.c.post('/api/schedule/rules', json={'rule': 'notice', 'vals': {'days': 60}})
        r = self.do('Hannah Cole', op='timeoff', **{'from': self.days[4]})
        self.assertEqual(r.status_code, 200)                                            # never refused
        row = self.waiting()['timeoff'][0]
        self.assertEqual((row['short'], row['notice']), ((date.fromisoformat(self.days[4]) - date.fromisoformat(self.today)).days, 60))
        self.as_('Casey Doyle', 'director')
        self.c.post('/api/schedule/rules', json={'rule': 'notice', 'on': False})
        self.assertIsNone(self.waiting()['timeoff'][0]['short'])

    # ----- availability -----

    def test_availability_is_a_day_of_the_week_each_and_waits_for_an_answer(self):
        self.a_week()
        days = dict(ANY, mon={'kind': 'part', 'from': h(17), 'to': h(24)}, sat={'kind': 'none'})
        self.assertEqual(self.do('Eli Tucker', op='avail', days={'mon': {'kind': 'any'}}).status_code, 400)
        r = self.do('Eli Tucker', op='avail', days=days)
        self.assertEqual(r.status_code, 200, r.get_json())
        got = r.get_json()['avail']
        self.assertEqual((got['now'], got['waiting']['days']), (None, days))
        self.assertEqual([f for f in self.get_week()['flags'] if f['rule'] == 'avail'], [])          # not until it is approved
        # asked again before an answer: the newer one stands in for it
        days2 = dict(days, sat={'kind': 'any'})
        self.do('Eli Tucker', op='avail', days=days2)
        body = self.waiting()
        self.assertEqual([(a['name'], a['days'], a['was']) for a in body['avail']], [('Eli Tucker', days2, None)])
        self.assertEqual(self.answer(body['avail'][0]['id']).status_code, 200)
        got = self.mine('Eli Tucker')['avail']
        self.assertEqual((got['now'], got['waiting']), (days2, None))
        self.assertEqual(self.do('Eli Tucker', op='avail', days=days2).status_code, 400)             # that is it already
        flags = [f for f in self.get_week()['flags'] if f['rule'] == 'avail']
        self.assertEqual([(f['name'], f['date'], f['level']) for f in flags], [('Eli Tucker', self.days[0], 'look')])     # Monday 4:00p, before 5:00p
        self.assertEqual(self.waiting()['onFile'], {'avail': 1, 'timeoff': 0})
        # a change shows what it was
        self.do('Eli Tucker', op='avail', days=ANY)
        self.assertEqual(self.waiting()['avail'][0]['was'], days2)

    def test_the_weekly_build_can_download_what_is_on_file(self):
        self.a_week()
        self.do('Eli Tucker', op='avail', days=dict(ANY, sat={'kind': 'none'}))
        self.do('Hannah Cole', op='timeoff', **{'from': self.days[4], 'note': 'Wedding'})
        body = self.waiting()
        self.answer(body['avail'][0]['id'])
        self.answer(body['timeoff'][0]['id'])
        self.as_('Eli Tucker')
        self.assertEqual(self.c.get('/api/schedule/requests/export?kind=availability').status_code, 403)
        self.as_('Dana Price', 'admin')
        r = self.c.get(f'/api/schedule/requests/export?kind=availability&week={self.week}')
        self.assertEqual((r.status_code, r.mimetype), (200, 'text/csv'))
        self.assertIn(f'Availability_{self.week}.csv', r.headers['Content-Disposition'])
        rows = r.get_data(as_text=True).lstrip('﻿').split('\r\n')
        self.assertTrue(rows[0].startswith('Employees,Mon  '))
        self.assertIn('Eli Tucker' + ',Available All Day' * 5 + ',Unavailable All Day', rows)
        self.assertIn('Sofia Marin' + ',Not on file' * 6, rows)
        r = self.c.get('/api/schedule/requests/export?kind=timeoff')
        self.assertIn(f'Hannah Cole,{self.days[4]},{self.days[4]},Approved,{self.today},Tim Lane,Wedding', r.get_data(as_text=True))
        self.assertEqual(self.c.get('/api/schedule/requests/export?kind=everything').status_code, 400)
        self.assertEqual(self.c.get('/api/schedule/requests/export?kind=availability&week=2026-12-09').status_code, 400)

    # ----- keeping it, and what it reads -----

    def test_requests_are_events_and_never_a_saved_state_section(self):
        self.a_week()
        rid = self.released()
        self.do('Sofia Marin', op='pickup', id=rid)
        events = tree['sched']['requests']['events']
        self.assertEqual(sorted(e['type'] for e in events.values()), ['pickup', 'release'])
        for k, e in events.items():
            self.assertEqual((e['id'], set(e)), (k, {'id', 'type', 'at', 'by', 'byId', 'data'}))
        self.assertFalse([k for keys in appmod.STATE_SECTIONS.values() for k in keys if k.lower().startswith(('sched', 'request'))])
        src = read('schedule_requests.py')
        for banned in ('_write_sections', 'fohRoster[', 'bohRoster['):
            self.assertNotIn(banned, src)

    def test_another_servers_requests_are_picked_up_and_only_what_is_new_is_read(self):
        self.a_week()
        rid = self.released()
        asks = appmod.app.extensions['schedule_asks']
        # a pick-up written by another server
        at = int(time.time() * 1000) + 5
        eid = f'{at:013d}-abcdef'
        tree['sched']['requests']['events'][eid] = {'id': eid, 'type': 'pickup', 'at': at, 'by': 'Sofia Marin', 'byId': appmod._pass_key('Sofia Marin'),
                                                    'data': {'release': rid}}
        self.assertEqual(self.waiting()['count'], 0)                        # inside the minute: the copy in memory
        asks.synced = 0
        del reads[:]
        self.assertEqual(self.waiting()['count'], 1)
        self.assertEqual([r for r in reads if r.startswith('sched/requests')], ['sched/requests/events?from', 'sched/requests/settings'])

    def test_a_week_in_memory_is_read_again_only_when_it_changed(self):
        self.a_week()
        store = appmod.app.extensions['schedule_store']
        self.mine('Eli Tucker')
        store.read_at = {k: 0 for k in store.read_at}                       # the 45 seconds are up
        del reads[:]
        self.mine('Eli Tucker')
        weeks = [r for r in reads if r.startswith('sched/weeks')]
        self.assertEqual(len(weeks), 4)
        self.assertTrue(all(r.endswith('/meta') for r in weeks), weeks)     # four small reads, no week downloaded again
        # another server publishes a change: its stamp is new, so the week is read whole
        live = tree['sched']['weeks'][self.week]['live']
        sid = next(k for k, s in live.items() if s['name'] == 'Eli Tucker' and s['date'] == self.days[5])
        live[sid]['start'] = h(15)
        tree['sched']['weeks'][self.week]['meta']['changedAt'] += 1
        store.read_at = {k: 0 for k in store.read_at}
        del reads[:]
        self.assertEqual(self.sat()['start'], h(15))
        self.assertIn(f'sched/weeks/{self.week}', reads)


class Wiring(unittest.TestCase):
    """Where the requests sit in the hub: on the team's Schedule page, as a
    screen of the Schedule Builder, and the one road an approved pick-up
    takes into Set Ups."""

    def test_the_shell_loads_it_late_after_the_builder_and_from_the_root(self):
        shell = read('cfa-buda-ops-hub-complete.html')
        self.assertRegex(shell, r'<script src="/static/js/schedule-requests\.js[^"]*" defer></script>')
        self.assertLess(shell.index('/static/js/schedule-builder.js'), shell.index('/static/js/schedule-requests.js'))
        self.assertLess(shell.index('/static/js/team-schedule.js'), shell.index('/static/js/schedule-requests.js'))
        self.assertNotIn('schedule-requests', read('static', 'js', 'right-now.js'))     # nothing of it in Home's first seconds
        page = read('static', 'js', 'schedule-requests.js')
        self.assertIn('${API_BASE}/api/schedule/', page)
        self.assertNotRegex(page, r"fetch\(['\"`](?!\$\{API_BASE\})")

    def test_the_teams_schedule_page_asks_it_for_what_to_add(self):
        team = read('static', 'js', 'team-schedule.js')
        self.assertIn("own && mine.length && typeof sqDayExtra === 'function' ? sqDayExtra(d.iso) : null", team)     # only on the person's own week
        self.assertIn("if(typeof sqTeamSync === 'function') sqTeamSync();", team)
        self.assertIn("typeof sqTeamHtml === 'function' ? sqTeamHtml() : ''", team)
        self.assertIn("typeof sqScheduleRow === 'function' ? sqScheduleRow() : ''", team)
        page = read('static', 'js', 'schedule-requests.js')
        # off, or nobody signed in by name: the page adds nothing
        self.assertIn('if(!sqMine || !sqMine.on) return null;', page)
        self.assertRegex(page, r"function sqNamed\(\)\{\s*if\(typeof vaActive === 'function' && vaActive\(\)\) return '';")      # View as is a look only
        self.assertNotIn('comes in from HotSchedules', team)                             # the schedule is the hub's own now

    def test_requests_are_a_screen_of_the_builder_with_its_own_address(self):
        b = read('static', 'js', 'schedule-builder.js')
        self.assertIn("h === 'requests' && typeof sqRequestsScreen === 'function' ? 'requests'", b)
        self.assertIn("sdScreen === 'requests' && typeof sqRequestsScreen === 'function' ? sqRequestsScreen()", b)
        self.assertIn('data-sd-requests', b)
        self.assertIn("'Time off, pick-ups, availability', d.requests || ''", b)      # what waits, in red, on the builder's own toolbar
        self.assertIn('${count ? ` <span class="sd-pill is-bad">${count}</span>` : \'\'}', b)
        self.assertIn('d && d.requests ? `<span class="sd-dot-n">${d.requests}</span>`', b)   # and on a phone's Tools button
        self.assertIn("if(q('[data-sd-requests]')){ sdGo('requests'); sqLoadRequests(); return; }", b)

    def test_an_approved_pick_up_reaches_set_ups_the_way_a_published_week_does(self):
        page = read('static', 'js', 'schedule-requests.js')
        road = page[page.index('async function sqApplyToSetUps('):page.index('async function sqAnswer(')]
        self.assertIn('wriApplyDay(apply.date, apply.days[apply.date]);', road)
        self.assertIn('await saveState();', road)
        self.assertIn('apply.date < now', road)                                          # a day that has passed is left as it was
        for key in ('fohRoster[', 'bohRoster[', 'truckShifts[', 'adminShifts['):
            self.assertNotIn(key, page)                                                  # never written here by hand
        self.assertNotIn('fohRoster', read('schedule_requests.py'))                      # and never by the server

    def test_everything_the_team_is_told_has_its_spanish(self):
        gloss = read('static', 'js', 'spanish.js')
        has = lambda phrase: ("'%s':" % phrase.replace("'", "\\'")) in gloss
        page = read('static', 'js', 'schedule-requests.js')
        told = set(re.findall(r"sqDo\(\{[^\n]*?\}, [^,\n]+, '([^'\n]+)'\)", page))      # the toast after each thing the team does
        self.assertGreaterEqual(len(told), 5)
        told.add(re.search(r"err\.message\) \|\| '([^']+)'", page).group(1))
        # what the server says when it refuses someone on the team (keyed by its own English, as Huddle's are)
        src = read('schedule_requests.py')
        mine = src[src.index('def clean_avail('):src.index('def handed(')] + src[src.index('    def named('):src.index('    def approver(')] + \
            src[src.index('    def act('):src.index('    def side_of(')]
        refused = re.findall(r"Refused\(f?'([^']+)'", mine)
        self.assertGreaterEqual(len(refused), 20)
        told |= {r.replace('{TIMEOFF_MAX_DAYS}', str(SR.TIMEOFF_MAX_DAYS)) for r in refused}
        self.assertEqual(sorted(t for t in told if not has(t)), [])
        self.assertIn('sqToast(sqBoth(done))', page)
        self.assertIn('function sqErrText(err){ return sqBoth(', page)

    def test_the_look_is_the_themes(self):
        page = read('static', 'js', 'schedule-requests.js')
        self.assertNotRegex(page, r'[\U0001F300-\U0001FAFF\u2600-\u27BF]')            # line icons, never emoji
        self.assertNotRegex(page, r'#[0-9a-fA-F]{6}\b')                                 # colours live in the stylesheet, as tokens
        css = read('static', 'css', 'schedule-builder.css')
        asks = css[css.index("The team's requests"):]
        self.assertEqual(re.findall(r'#[0-9a-fA-F]{3,8}\b', asks), [])
        for token in ('--inset', '--good-fill', '--bad-fill', '--warn-fill', '--eyebrow', '--cfa-navy'):
            self.assertIn(token, asks)


if __name__ == '__main__':
    unittest.main()
