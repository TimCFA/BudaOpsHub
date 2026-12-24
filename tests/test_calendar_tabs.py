"""Talent and Meetings on the Calendar (Tim, Dec 24 2026: he picked A, "One
Calendar, a tab for each"): calendar_api.py, app.py /api/calendars,
static/js/calendar-tabs.js.

Run: python3 -m unittest discover tests
Firebase is a dict of paths. Every name here is made up.
"""
import json
import os
import re
import subprocess
import sys
import unittest
from datetime import date, timedelta
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import calendar_api as C  # noqa: E402
import talent_api as T  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = date


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def entry(day, repeat='month', **more):
    return dict({'cal': 'meetings', 'title': 'Lead meeting', 'kind': 'lead', 'date': day, 'days': 1, 'times': [['14:00', '15:30']], 'repeat': repeat,
                 'by': 'nth', 'months': 1, 'for': ['lead'], 'people': [], 'lead': '', 'where': '', 'notes': []}, **more)


def on(e, lo, hi):
    return [d.isoformat() for d in C.dates(e, lo, hi)]


def ev(id, typ, **data):
    return {'id': id, 'type': typ, 'byName': 'Tess Lane', 'data': data}


def shown(events, lo=D(2027, 1, 1), hi=D(2027, 3, 31), title='Lead meeting'):
    return [(o['on'], o['date'], o['title']) for o in C.occurrences(C.fold(events)[0], lo, hi) if o['title'].startswith(title)]


class WhenItRepeats(unittest.TestCase):
    Q1 = (D(2027, 1, 1), D(2027, 3, 31))

    def test_every_week_and_every_other(self):
        self.assertEqual(on(entry('2027-01-05', 'week'), D(2027, 1, 10), D(2027, 1, 26)), ['2027-01-12', '2027-01-19', '2027-01-26'])
        self.assertEqual(on(entry('2027-01-05', 'weeks2'), D(2027, 1, 6), D(2027, 2, 2)), ['2027-01-19', '2027-02-02'])
        self.assertEqual(on(entry('2027-01-05', 'once'), *self.Q1), ['2027-01-05'])

    def test_a_meeting_keeps_its_weekday_of_the_month(self):
        e = entry('2027-01-13')
        self.assertEqual(on(e, *self.Q1), ['2027-01-13', '2027-02-10', '2027-03-10'])
        self.assertEqual(C.repeat_words(e), 'Second Wednesday, every month')
        last = entry('2027-01-29')
        self.assertEqual(on(last, *self.Q1), ['2027-01-29', '2027-02-26', '2027-03-26'])
        self.assertEqual(C.repeat_words(last), 'Last Friday, every month')

    def test_talent_goes_by_the_week_of_the_month(self):
        # Week 1 is the week of the first Monday, so Week 4's Wednesday isn't always the fourth.
        e = entry('2027-01-27', cal='talent', by='week')
        self.assertEqual(on(e, *self.Q1), ['2027-01-27', '2027-02-24', '2027-03-24'])
        self.assertEqual(on(e, D(2027, 9, 1), D(2027, 9, 30)), ['2027-09-29'])       # the fifth Wednesday
        self.assertEqual(C.repeat_words(e), 'Wednesday of Week 4, every month')

    def test_the_store_schedule(self):
        got = [(o['date'], o['title']) for o in C.occurrences(C.fold([])[0], D(2027, 1, 1), D(2027, 1, 31))]
        for row in (('2027-01-04', 'New class starts'), ('2027-01-12', '90 Day Engagement'), ('2027-01-14', '180 Day Engagement'), ('2027-01-20', 'Group Interviews'),
                    ('2027-01-27', 'Trainer Meeting'), ('2027-01-28', '30 Day Engagement'), ('2027-01-25', 'Quarterly Trainer evals')):
            self.assertIn(row, got)
        self.assertEqual(C.occurrences(C.fold([])[0], D(2026, 12, 1), D(2026, 12, 31)), [])     # it starts in January
        quarter = [o['date'] for o in C.occurrences(C.fold([])[0], D(2027, 1, 1), D(2027, 8, 31)) if o['title'].startswith('Quarterly')]
        self.assertEqual(quarter, ['2027-01-25', '2027-04-26', '2027-07-26'])


class Changing(unittest.TestCase):
    ADD = ev('a1', 'add', **entry('2027-01-13'))

    def test_only_this_date(self):
        moved = ev('b', 'one', of='a1', date='2027-02-10', fields=entry('2027-02-11'))
        self.assertEqual([x[1] for x in shown([self.ADD, moved])], ['2027-01-13', '2027-02-11', '2027-03-10'])
        off = ev('b', 'one', of='a1', date='2027-02-10', off=True)
        self.assertEqual([x[1] for x in shown([self.ADD, off])], ['2027-01-13', '2027-03-10'])

    def test_this_and_every_one_after_keeps_what_happened(self):
        new = ev('b', 'change', **{'of': 'a1', 'from': '2027-02-10', 'fields': entry('2027-02-11', title='Lead meeting, new time')})
        self.assertEqual([x[1:] for x in shown([self.ADD, new])],
                         [('2027-01-13', 'Lead meeting'), ('2027-02-11', 'Lead meeting, new time'), ('2027-03-11', 'Lead meeting, new time')])

    def test_taken_off_from_a_date_on(self):
        self.assertEqual([x[1] for x in shown([self.ADD, ev('b', 'end', **{'of': 'a1', 'from': '2027-02-10'})])], ['2027-01-13'])

    def test_the_schedule_itself_can_be_changed(self):
        got = shown([ev('b', 'end', **{'of': 't-90', 'from': '2027-02-09'})], title='90 Day')
        self.assertEqual([x[1] for x in got], ['2027-01-12'])


class WhoItIsFor(unittest.TestCase):
    def occ(self):
        return C.occurrences(C.fold([])[0], D(2027, 1, 1), D(2027, 2, 28))

    def test_everyone_goes_to_the_nearest_session(self):
        start = lambda due, n: due - timedelta(days=n - 1)
        team = [{'name': 'Ava Ruiz', 'start': start(D(2027, 1, 16), 180), 'held': []}, {'name': 'Nora Pham', 'start': start(D(2027, 1, 22), 180), 'held': []},
                {'name': 'Eli Grant', 'start': start(D(2027, 1, 13), 90), 'held': [D(2027, 1, 12)]}]
        got = C.sessions_for(self.occ(), team, [])
        names = lambda id, day: [(p['name'], p['done']) for p in got[(id, day)]]
        self.assertEqual(names('t-180a', '2027-01-14'), [('Ava Ruiz', False)])
        self.assertEqual(names('t-180b', '2027-01-21'), [('Nora Pham', False)])
        self.assertEqual(names('t-90', '2027-01-12'), [('Eli Grant', True)])
        self.assertEqual(got[('t-180a', '2027-01-14')][0]['sub'], 'Day 180 is Sat, Jan 16')

    def test_first_shifts_and_trials_that_week(self):
        got = C.sessions_for(self.occ(), [{'name': 'Mia Lopez', 'start': D(2027, 1, 6), 'held': []}], [{'name': 'Ben Cole', 'label': 'Trainer trial', 'start': D(2027, 1, 5)}])
        self.assertEqual([p['name'] for p in got[('t-class', '2027-01-04')]], ['Mia Lopez'])
        self.assertEqual([p['name'] for p in got[('t-trials', '2027-01-04')]], ['Ben Cole'])

    def test_what_the_hub_knows_without_typing(self):
        t = [{'id': 'x', 'name': 'Ben Cole', 'label': 'Trainer trial', 'note': 'Trainer trial, coach Ana Cruz', 'start': None, 'evaluation': D(2027, 1, 14), 'time': '14:00'}]
        got = C.from_the_hub(t, D(2027, 1, 1), D(2027, 1, 31))
        self.assertEqual([(o['date'], o['title'], o['times']) for o in got], [('2027-01-14', 'Ben Cole’s evaluation', [['14:00', '']]), ('2027-01-28', 'PEA deadline', [])])


class FakeRef:
    def __init__(self, db, path):
        self.db, self.path = db, path

    def get(self, *a, **kw):
        return {k[len(self.path) + 1:]: v for k, v in self.db.items() if k.startswith(self.path + '/')} or None

    def order_by_key(self):
        return self

    def start_at(self, k):
        return self

    def set(self, v):
        self.db[self.path] = v


class Endpoints(unittest.TestCase):
    TEAM = [{'name': 'Sam Ortiz', 'role': 'member'}, {'name': 'Ana Cruz', 'role': 'trainer'}, {'name': 'Eli Brooks', 'role': 'lead'}, {'name': 'Jo Park', 'role': 'lead'},
            {'name': 'Tess Lane', 'role': 'director'}, {'name': 'Ada Hill', 'role': 'admin'}]

    def setUp(self):
        self.db, self.who = {}, 'Tess Lane'
        self.store = appmod.app.extensions['calendars_store']
        me = lambda: next((dict(p, id=T.key(p['name'])) for p in self.TEAM if p['name'] == self.who), None)
        for p in (mock.patch.object(self.store, 'ref', lambda path: FakeRef(self.db, path)),
                  mock.patch.object(appmod, '_pass_me', me), mock.patch.object(appmod, '_seen_me', me), mock.patch.object(appmod, '_pass_people', lambda: self.TEAM),
                  mock.patch.object(appmod, '_growth_keeper', lambda p: p['role'] in ('director', 'admin') or p['name'] == 'Jo Park'),
                  mock.patch.object(appmod, '_calendar_known', lambda p: ([], [])), mock.patch.object(appmod, '_badges_today', lambda: '2027-01-12')):
            p.start()
            self.addCleanup(p.stop)
        self.store.reset()
        self.store.forget()
        self.addCleanup(self.store.forget)
        self.addCleanup(self.store.reset)
        self.c = appmod.app.test_client()

    def get(self, who, month='2027-01'):
        self.who = who
        return self.c.get(f'/api/calendars?month={month}')

    def post(self, who, typ, data, cid=''):
        self.who = who
        return self.c.post('/api/calendars/events', json={'type': typ, 'data': data, 'cid': cid})

    def titles(self, who):
        return [o['title'] for o in self.get(who).get_json()['meetings']]

    def meet(self, title, **more):
        r = self.post('Tess Lane', 'add', dict(entry('2027-01-20', 'once', title=title), **more))
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()['id']

    def test_each_person_is_sent_only_their_own_meetings(self):
        self.meet('Directors only', **{'for': ['director']})
        self.meet('Leads', people=['Sam Ortiz'])
        self.meet('Everyone', **{'for': ['team']})
        self.meet('Two people', **{'for': [], 'people': ['Ana Cruz'], 'lead': 'Eli Brooks'})
        self.assertEqual(self.titles('Sam Ortiz'), ['Everyone', 'Leads'])
        self.assertEqual(self.titles('Ana Cruz'), ['Everyone', 'Two people'])
        self.assertEqual(self.titles('Eli Brooks'), ['Everyone', 'Leads', 'Two people'])
        self.assertNotIn('Directors only', self.get('Eli Brooks').get_data(as_text=True))
        self.assertTrue({'Directors only', 'Leads', 'Everyone', 'Two people'} <= set(self.titles('Tess Lane')))

    def test_who_gets_which_tab(self):
        tabs = lambda who: self.get(who).get_json()['tabs']
        self.assertEqual(tabs('Sam Ortiz'), [])
        self.assertEqual(tabs('Eli Brooks'), [])
        self.assertEqual(tabs('Jo Park'), ['talent'])       # a Talent Leader, with no meeting of their own
        self.assertEqual(tabs('Ada Hill'), ['talent', 'meetings'])
        for who in ('Sam Ortiz', 'Ana Cruz', 'Eli Brooks'):
            got = self.get(who).get_json()
            self.assertNotIn('talent', got)
            self.assertNotIn('names', got)
        self.assertEqual(self.get('Nobody').status_code, 401)

    def test_trainers_see_their_meeting_only_once_the_schedule_is_right(self):
        self.assertEqual(self.titles('Ana Cruz'), [])
        self.assertEqual(self.post('Ana Cruz', 'settled', {}).status_code, 403)
        self.assertEqual(self.post('Tess Lane', 'settled', {}).status_code, 200)
        self.assertEqual(self.titles('Ana Cruz')[0], 'Trainer Meeting')
        self.assertEqual(self.titles('Sam Ortiz'), [])

    def test_only_those_who_keep_it_change_it(self):
        good = entry('2027-01-20', 'once')
        for who in ('Sam Ortiz', 'Ana Cruz', 'Eli Brooks', 'Jo Park'):
            self.assertEqual(self.post(who, 'add', good).status_code, 403, who)
        talent = dict(good, cal='talent', kind='newhires', title='Orientation')
        self.assertEqual(self.post('Jo Park', 'add', talent).status_code, 200)
        id = self.meet('Leads')
        self.assertEqual(self.post('Jo Park', 'end', {'of': id, 'from': '2027-01-20'}).status_code, 403)
        self.assertEqual(self.post('Eli Brooks', 'one', {'of': id, 'date': '2027-01-20', 'off': True}).status_code, 403)
        self.assertNotIn('edit', [o for o in self.get('Eli Brooks').get_json()['meetings'] if o['title'] == 'Leads'][0])

    def test_a_change_keeps_how_it_finds_its_people(self):
        o = [o for o in self.get('Tess Lane').get_json()['talent'] if o['id'] == 't-trainers'][0]
        r = self.post('Tess Lane', 'change', {'of': o['id'], 'from': o['on'], 'fields': dict(o['edit'], times=[['07:00', '08:00']])})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.post('Tess Lane', 'settled', {})
        self.assertEqual(self.get('Ana Cruz').get_json()['meetings'][0]['times'], [['07:00', '08:00']])
        o = [o for o in self.get('Tess Lane').get_json()['talent'] if o['id'] == 't-90'][0]
        self.post('Tess Lane', 'change', {'of': 't-90', 'from': o['on'], 'fields': dict(o['edit'], date='2027-01-13')})
        o = [o for o in self.get('Tess Lane').get_json()['talent'] if o['id'] == 't-90'][0]
        self.assertEqual((o['date'], o['asks'], o['words']), ('2027-01-13', True, 'Wednesday of Week 2, every month'))

    def test_what_is_refused(self):
        bad = lambda **more: self.post('Tess Lane', 'add', dict(entry('2027-01-20', 'once'), **more)).status_code
        self.assertEqual(bad(title=' '), 400)
        self.assertEqual(bad(date='soon'), 400)
        self.assertEqual(bad(times=[['10:00', '09:00']]), 400)
        self.assertEqual(bad(times=[['10:00', '']]), 400)
        self.assertEqual(bad(**{'for': [], 'people': ['Someone Else']}), 400)
        self.assertEqual(self.post('Tess Lane', 'end', {'of': 'nope', 'from': '2027-01-20'}).status_code, 404)
        self.assertEqual(self.post('Tess Lane', 'end', {'of': 't-90', 'from': '2027-01-13'}).status_code, 404)
        self.assertEqual(self.db, {})

    def test_sent_twice_is_kept_once_and_apart_from_the_saved_state(self):
        for _ in range(2):
            self.assertEqual(self.post('Tess Lane', 'add', entry('2027-01-20'), 'same').status_code, 200)
        self.assertEqual(len(self.db), 1)
        self.assertTrue(next(iter(self.db)).startswith('secure/calendars/events/'))

    def test_your_own_evaluation_is_not_on_your_calendar(self):
        t = [{'id': 'x', 'name': 'Jo Park', 'label': 'Team Lead trial', 'note': '', 'start': None, 'evaluation': D(2027, 1, 14), 'time': ''}]
        with mock.patch.object(appmod, '_calendar_known', lambda p: ([], t)):
            self.assertNotIn('evaluation', self.get('Jo Park').get_data(as_text=True).replace('Trial evals', ''))
            self.who = 'Tess Lane'
            self.assertIn('Jo Park’s evaluation', [o['title'] for o in self.get('Tess Lane').get_json()['talent']])


class ThePage(unittest.TestCase):
    JS = read('static', 'js', 'calendar-tabs.js')

    def node(self, body):
        src = '\n'.join(read('static', 'js', f) for f in ('events.js', 'calendar-page.js', 'calendar-tabs.js'))
        pre = """globalThis.today = '2027-01-12'; globalThis.API_BASE = ''; globalThis.escapeHtml = s => String(s); globalThis.location = {hash: '', pathname: '/calendar'};
          globalThis.document = {addEventListener(){}, getElementById(){ return null; }}; globalThis.localStorage = {d: {}, getItem(k){ return this.d[k] || null; }, setItem(k, v){ this.d[k] = v; }};
          globalThis.rnViewer = () => ({role: 'member', name: 'Mia Thompson'}); globalThis.setInterval = () => {}; globalThis.fetch = undefined;
          globalThis.toLocalISODate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
          globalThis.tcEsc = s => String(s); globalThis.tcIni = s => s[0]; globalThis.tcFirst = s => s.split(' ')[0]; globalThis.tcFold = s => s.toLowerCase();"""
        out = subprocess.run(['node', '-e', f'{pre}\n{src}\nconsole.log(JSON.stringify((() => {{ {body} }})()));'], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        return json.loads(out.stdout)

    MEET = """ctCal = 'meetings'; ctMonth = '2027-01'; ctDay = today;
      const m = (id, date, kind, more) => Object.assign({id, on: date, date, end: date, title: id, kind, times: [['14:00', '15:30']], notes: [], part: true, whom: {groups: ['Team Leads'], n: 4, names: []}}, more);
      ctData['2027-01'] = {may: {}, meetings: [m('Lead', '2027-01-13', 'lead'), m('All', '2027-01-24', 'team'), m('Lead again', '2027-02-10', 'lead')]};"""

    def test_a_phone_opens_on_the_next_meeting(self):
        got = self.node(self.MEET + "return [ctHero(ctList()).label, ctHero(ctList()).foot, ctDaysHtml(ctList())];")
        self.assertEqual(got[:2], ['Your next meeting', 'Tomorrow'])
        self.assertLess(got[2].index('This month') if 'This month' in got[2] else got[2].index('All'), got[2].index('February'))

    def test_later_months_wait_behind_one_button(self):
        got = self.node(self.MEET + """for(let d = 14; d < 19; d++) ctData['2027-01'].meetings.push(m('Extra ' + d, '2027-01-' + d, 'team'));
          const shut = ctDaysHtml(ctList()); ctLater = true; return [shut, ctDaysHtml(ctList())];""")
        self.assertIn('Show February', got[0])
        self.assertNotIn('Lead again', got[0])
        self.assertIn('Lead again', got[1])

    def test_a_kind_turned_off_is_that_persons_own_choice(self):
        got = self.node(self.MEET + "calSetKind('meet_lead', false); return [ctList().map(e => e.title), calChoices(), calKindOn('talent_newhires')];")
        self.assertEqual(got, [['All'], {'meet_lead': False}, True])

    def test_times_read_the_way_people_say_them(self):
        got = self.node("return [['09:00', '11:00'], ['11:00', '13:00'], ['18:30', '19:30']].map(ctTime);")
        self.assertEqual(got, ['9 to 11 AM', '11 AM to 1 PM', '6:30 to 7:30 PM'])

    def test_the_sheet_says_the_servers_rule(self):
        got = self.node("return ['2027-01-27', '2027-01-13', '2027-01-29'].flatMap(d => ['talent', 'meetings'].map(cal => ctMonthly({cal, f: {date: d}})));")
        for i, d in enumerate(('2027-01-27', '2027-01-13', '2027-01-29')):
            talent, meet = (C.repeat_words(entry(d, cal=c, by=b)) for c, b in (('talent', 'week'), ('meetings', 'nth')))
            week = re.search(r'Week \d', talent).group(0)
            self.assertIn(week, got[2 * i])
            self.assertIn(meet.split(',')[0].lower().split()[0], got[2 * i + 1])

    def test_wired_into_the_calendar(self):
        page = read('cfa-buda-ops-hub-complete.html')
        for bit in ('data-dw-page="talent" hidden', 'data-dw-page="meetings" hidden', 'id="calTabsRoot"', 'css/calendar-tabs.css'):
            self.assertIn(bit, page)
        self.assertLess(page.index('js/growth.js'), page.index('js/calendar-tabs.js'))
        self.assertIn('ctSyncPerson()', read('static', 'js', 'sign-in.js'))
        self.assertIn('vaUrl(url)', self.JS)
        self.assertNotRegex(self.JS, r'[^\w]confirm\(')


if __name__ == '__main__':
    unittest.main()
