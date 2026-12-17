"""Home's lines of Dec 6 2026 (Tim: "I'd like to be really intentional with
the home page"; the list he ticked): home_lines.py's rules and its one read,
and static/js/home-lines.js with right-now.js run in node. Names are made up."""
import json
import os
import re
import subprocess
import unittest
from datetime import date
from unittest import mock

from flask import Flask

import home_lines

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def run(*cases):
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'right_now_runner.js')],
                         input=json.dumps({'cases': list(cases), 'load': ['home-lines.js']}), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


class Rules(unittest.TestCase):
    def test_their_own_celebration_never_an_age(self):
        occ = [{'name': 'Ana Ruiz Lopez', 'kind': 'birthday', 'age': 19, 'date': '2026-12-06'},
               {'name': 'Ana Ruiz Lopez', 'kind': 'anniversary', 'years': 2, 'date': '2026-12-06'},
               {'name': 'Leo Park', 'kind': 'birthday', 'age': 30, 'date': '2026-12-06'}]
        now = 1_800_000_000_000
        shouts = {'a': {'to': 'Ana Ruiz', 'by': 'Leo Park', 'value': 'Hustle', 'text': 'Ran the lane', 'at': now - 3600_000},
                  'b': {'to': 'Ana Ruiz', 'by': 'Leo Park', 'value': 'Humility', 'text': 'old', 'at': now - 5 * 86400_000},
                  'c': {'to': 'Sam Ortiz', 'by': 'Leo Park', 'value': 'Hustle', 'text': 'x', 'at': now}}
        got = home_lines.celebrate_mine('Ana Ruiz', occ, shouts, now)
        self.assertEqual(got['mine'], [{'kind': 'birthday'}, {'kind': 'anniversary', 'years': 2}])
        self.assertEqual([s['text'] for s in got['shouts']], ['Ran the lane'])       # theirs, the last three days
        self.assertNotIn('age', json.dumps(got))

    def test_planner_counts_what_is_not_marked(self):
        occ = [{'name': 'Ana Ruiz', 'kind': 'birthday', 'age': 19, 'date': '2026-12-07'}, {'name': 'Leo Park', 'kind': 'anniversary', 'years': 3, 'date': '2026-12-09'}]
        key = lambda kind, name, day: f'{kind}|{name}|{day}'
        got = home_lines.planner_coming(occ, {'birthday|Ana Ruiz|2026-12-07': {'how': 'card'}}, key)
        self.assertEqual(got, {'count': 1, 'next': [{'name': 'Leo Park', 'kind': 'anniversary', 'date': '2026-12-09'}]})

    def test_a_new_hires_week_on_the_plan(self):
        people = [{'name': 'Nora Vale', 'plan': [{'week': 1, 'position': 'OMD', 'from': '2026-11-30'}, {'week': 2, 'position': 'Bagging', 'from': '2026-12-07'}]}]
        self.assertEqual(home_lines.plan_this_week('Nora Vale', people, date(2026, 12, 8)), {'week': 2, 'position': 'Bagging'})
        self.assertEqual(home_lines.plan_this_week('Nora Vale', people, date(2026, 12, 6)), {'week': 1, 'position': 'OMD'})   # Sunday is still that week
        self.assertIsNone(home_lines.plan_this_week('Nora Vale', people, date(2026, 12, 20)))
        self.assertIsNone(home_lines.plan_this_week('Someone Else', people, date(2026, 12, 8)))

    def test_a_trainers_own_peas(self):
        """Tim, Dec 6 2026: trainers 'mainly need to see their personal rate of PEA completions'."""
        ratings = [{'leader': 'Tia Wells', 'employee': 'Nora Vale', 'at': '2026-12-05T10:00:00'},
                   {'leader': 'Tia Wells', 'employee': 'Nora Vale', 'at': '2026-12-05T14:00:00'},
                   {'leader': 'Tia Wells', 'employee': 'Kai Moss', 'at': '2026-12-02T10:00:00'},
                   {'leader': 'Tia Wells', 'employee': 'Kai Moss', 'at': '2026-11-28T10:00:00'},      # last month
                   {'leader': 'Leo Park', 'employee': 'Nora Vale', 'at': '2026-12-05T10:00:00'}]
        got = home_lines.pea_given('Tia Wells', ratings, date(2026, 12, 5), lambda first, today: 5)
        self.assertEqual(got, {'given': 3, 'days': 5, 'today': ['Nora Vale']})

    def test_a_trainers_pea_completion(self):
        """Tim, Dec 7 2026: trainers see 'a blurb about their PEA completion
        rate'. New Hires' own count: the finished shifts Set Ups paired them
        with a new hire, done when that new hire has a PEA that day."""
        shift = lambda d, trainers, pea: {'date': d, 'trainers': trainers, 'peas': [{'position': 'OMD'}] if pea else []}
        people = [{'name': 'Nora Vale', 'peaShifts': [shift('2026-12-04', ['Tia Wells'], True), shift('2026-12-03', ['tia wells'], False),
                                                      shift('2026-12-02', ['Leo Park'], True), shift('2026-12-05', ['Tia Wells'], False),   # today: not over
                                                      shift('2026-11-01', ['Tia Wells'], False)]},                                         # over 30 days ago
                  {'name': 'Kai Moss', 'peaShifts': [shift('2026-11-20', ['Leo Park', 'Tia Wells'], True)]},
                  {'name': 'No PEAs read'}]
        self.assertEqual(home_lines.pea_rate('Tia Wells', people, '2026-12-05'), {'shifts': 3, 'done': 2, 'days': 30})
        self.assertEqual(home_lines.pea_rate('Ana Ruiz', people, '2026-12-05'), {'shifts': 0, 'done': 0, 'days': 30})

    def test_a_trainers_new_hires(self):
        pairs = {'std||nora vale': 'Tia Wells', 'std||kai moss': 'Tia Wells', 'foh||2026-12-05||kai moss': 'Leo Park',
                 'foh||2026-12-05||rae quill': 'Tia Wells', 'foh||2026-12-04||bo stone': 'Tia Wells'}
        with mock.patch.object(home_lines.trainee_hours, 'STANDING_TRAINER', True):   # as it comes back
            got = home_lines.trainees_of('Tia Wells', pairs, [{'name': 'Nora Vale', 'day': 12}], '2026-12-05')
        self.assertEqual(got, [{'name': 'rae quill', 'day': None}, {'name': 'nora vale', 'day': 12}])   # today's pick took Kai
        got = home_lines.trainees_of('Tia Wells', pairs, [{'name': 'Nora Vale', 'day': 12}], '2026-12-05')
        self.assertEqual(got, [{'name': 'rae quill', 'day': None}])   # the standing trainer is off for now (Dec 17 2026)

    def test_todays_huddles(self):
        wins = [('Breakfast', 100, 200, 70), ('Lunch', 200, 300, 170)]
        folded = {'2026-12-05|foh|Breakfast': {'pre': {'by': 'x'}, 'post': {'by': 'y'}}, '2026-12-05|boh|Lunch': {'pre': {'by': 'x'}}}
        got = home_lines.huddles_today(folded, wins, ('foh', 'boh'), '2026-12-05')
        self.assertEqual([(h['side'], h['name'], h['pre'], h['post']) for h in got],
                         [('foh', 'Breakfast', True, True), ('foh', 'Lunch', False, False), ('boh', 'Breakfast', False, False), ('boh', 'Lunch', True, False)])
        self.assertEqual(got[1]['preOpens'], 170)


class Read(unittest.TestCase):
    def client(self, me, planner=False, calls=None):
        app = Flask(__name__)
        calls = calls if calls is not None else []
        def src(name, value):
            def f(*a):
                calls.append(name)
                return value
            return f
        home_lines.register(app, me=lambda: me, sources={
            'planner': lambda: planner, 'celebrate': lambda name, pl: ({'mine': [], 'shouts': []} if name else None, {'count': 2, 'next': []} if pl else None),
            'plan': src('plan', {'week': 2, 'position': 'Bagging'}), 'given': src('given', {'given': 3, 'days': 5, 'today': []}),
            'rate': src('rate', {'shifts': 4, 'done': 3, 'days': 30}),
            'trainees': src('trainees', []), 'huddles': src('huddles', []), 'forms_reader': lambda: 'admin', 'forms': src('forms', 4)})
        return app.test_client(), calls

    def test_signed_out_gets_nothing(self):
        c, _ = self.client(None)
        self.assertEqual(c.get('/api/home/lines').status_code, 401)

    def test_each_role_gets_only_its_own(self):
        keys = lambda me, q='', planner=False: sorted(self.client(me, planner)[0].get('/api/home/lines' + q).get_json())
        self.assertEqual(keys({'id': 'p1', 'name': 'Ana Ruiz', 'role': 'member'}), ['celebrate'])
        self.assertEqual(keys({'id': 'p1', 'name': 'Ana Ruiz', 'role': 'member'}, '?plan=1'), ['celebrate', 'plan'])     # only a new hire's Home asks
        self.assertEqual(keys({'id': 'p2', 'name': 'Tia Wells', 'role': 'trainer'}), ['celebrate', 'given', 'rate', 'trainees'])
        self.assertEqual(keys({'id': 'p3', 'name': 'Leo Park', 'role': 'lead'}), ['celebrate', 'huddles'])             # the store's PEA line stays theirs
        self.assertEqual(keys({'id': 'p4', 'name': 'Avery Office', 'role': 'admin'}, planner=True), ['celebrate', 'forms', 'huddles', 'planner'])
        self.assertEqual(keys({'id': 'p5', 'name': 'Tim Lane', 'role': 'director'}, planner=True), ['celebrate', 'huddles', 'planner'])
        self.assertEqual(keys({'id': 'director', 'name': '', 'role': 'manager'}, planner=True), ['huddles', 'planner'])   # the shared PIN: nobody's celebration
        self.assertEqual(keys({'id': 'p3', 'name': 'Leo Park', 'role': 'lead'}, '?plan=1'), ['celebrate', 'huddles'])

    def test_the_forms_count_is_kept(self):
        c, calls = self.client({'id': 'p4', 'name': 'Avery Office', 'role': 'admin'})
        a = c.get('/api/home/lines').get_json()
        c.get('/api/home/lines')
        self.assertEqual(a['forms']['waiting'], 4)
        self.assertEqual(calls.count('forms'), 1)               # it reads every submission: once in half an hour

    def test_a_part_that_fails_is_left_out(self):
        app = Flask(__name__)
        def boom(*a):
            raise RuntimeError('down')
        home_lines.register(app, me=lambda: {'id': 'p2', 'name': 'Tia Wells', 'role': 'trainer'}, sources={
            'planner': lambda: False, 'celebrate': boom, 'plan': boom, 'given': boom, 'trainees': lambda n: [],
            'huddles': boom, 'forms_reader': lambda: None, 'forms': boom})
        r = app.test_client().get('/api/home/lines')
        self.assertEqual((r.status_code, r.get_json()), (200, {'trainees': []}))

    def test_wired_in_the_app(self):
        src = read('app.py')
        self.assertIn('home_lines.register(app', src)
        page = read('cfa-buda-ops-hub-complete.html')
        names = re.findall(r'<script src="/static/(?:js|forms)/([\w.-]+)\.js" defer>', page)
        for before in ('right-now', 'position-guides', 'scoreboard-week', 'new-hires'):
            self.assertGreater(names.index('home-lines'), names.index(before))


SETUP = """
  fohRoster[today] = [{name: 'Ana Ruiz Lopez', start: '12:00p', end: '8:30p'}, {name: 'Leo Park', start: '2:00p', end: '10:30p', leader: true},
                      {name: 'Tia Wells', start: '12:00p', end: '8:00p'}, {name: 'Nora Vale', start: '12:00p', end: '8:00p', training: true}];
  bohRoster[today] = [{name: 'Sam Ortiz', start: '1:30p', end: '10:30p'}];
  posAssignments['foh||' + today + '||Dinner (5:00-8:00)||Drinks 1'] = 'Ana Ruiz Lopez';
  posAssignments['foh||' + today + '||Dinner (5:00-8:00)||OMD 1'] = 'Nora Vale';
  posAssignments['foh||' + today + '||Dinner (5:00-8:00)||Lead Captain'] = 'Leo Park';
  const have = (role, name, data) => { acUser = {role, name}; launchManager = ['director', 'admin'].includes(role); hlState = {who: hlWho(), at: Date.now(), plan: true, data}; };
  const rowsOf = () => { const v = rnViewer(), card = rnCardFor(v, rnDay()); const layout = RN_LAYOUTS[rnLayoutOf(v)] || [];
    return {role: v.role, first: card.first ? [card.first.k, card.first.big, card.first.sub, card.first.go || ''] : null, floorTitle: card.floorTitle || '',
            rows: card.rows.map(r => [r.n, r.text, r.go, rnItemOf(r, card), rnGroupOf(r, card), r.tone]), unlisted: card.rows.filter(r => r.go && r.go !== 'signin' && !layout.includes(rnItemOf(r, card))).map(r => r.text)}; };
"""


def case(body, at='2026-10-19T17:10:00-05:00'):
    return {'op': 'c => { ' + SETUP + body + ' }', 'at': at}


class Card(unittest.TestCase):
    def texts(self, got):
        return [r[1] for r in got['rows']]

    def test_a_day_off_names_the_next_shift(self):
        """Tim: 'Enjoy your day off, here's your next shift'."""
        got = run(case("""fohRoster[rnAddDays(today, 2)] = [{name: 'Kim Day', start: '6:00a', end: '2:00p'}];
            acUser = {role: 'member', name: 'Kim Day'}; const card = rnCardFor(rnViewer(), rnDay());
            return [card.first.k, card.first.big, card.first.sub, card.first.go, card.first.text, card.first.es];"""))[0]
        self.assertEqual(got[:4], ['Off today', 'Enjoy your day off', 'Next shift Wednesday, 6:00a–2:00p', 'myweek:2026-10-21'])
        self.assertEqual(got[4], 'Enjoy your day off. Your next shift is Wednesday, 6:00a–2:00p.')
        self.assertIn('miércoles', got[5])

    def test_celebrating_them_comes_first(self):
        got = run(case("""have('member', 'Ana Ruiz', {celebrate: {mine: [{kind: 'birthday'}, {kind: 'anniversary', years: 1}],
            shouts: [{by: 'Leo Park', value: 'Hustle', text: 'Ran the lane all rush', at: 1}]}}); return rowsOf();"""))[0]
        self.assertEqual(self.texts(got)[:3], ['Happy birthday, Ana!', 'Happy work anniversary: 1 year with us today', 'Shout-out from Leo: Hustle · “Ran the lane all rush”'])
        self.assertEqual({r[3] for r in got['rows'][:3]}, {'celebrate'})
        self.assertEqual(got['unlisted'], [])

    def test_a_new_hire_opens_todays_guide_and_sees_the_plan_week(self):
        got = run(case("""pgToday = () => [{key: 'ipos', name: 'iPOS', side: 'foh', dayparts: ['Dinner']}]; PG_OF_POSITION = {Bagging: 'bagging'};
            have('member', 'Nora Vale', {plan: {week: 2, position: 'Bagging'}}); return rowsOf();"""))[0]
        rows = {r[1]: r for r in got['rows']}
        # On their spot, the banner is it (Tim, Dec 8 2026): their day and a tap to the guide.
        self.assertEqual(got['first'], ['Learning today', 'OMD 1', 'until 8:00 · open its guide', 'guide:ipos'])
        self.assertNotIn('Today’s position: iPOS · open its Training Guide', rows)
        before = run(case("""pgToday = () => [{key: 'ipos', name: 'iPOS', side: 'foh', dayparts: ['Dinner']}]; PG_OF_POSITION = {Bagging: 'bagging'};
            have('member', 'Nora Vale', {plan: {week: 2, position: 'Bagging'}}); return rowsOf();""", at='2026-10-19T10:00:00-05:00'))[0]
        rows = {r[1]: r for r in before['rows']}
        self.assertEqual(rows['Today’s position: iPOS · open its Training Guide'][2:4], ['guide:ipos', 'guide'])
        self.assertEqual(rows['Week 2: Bagging · your training plan this week'][2:4], ['plan:bagging', 'plan'])
        self.assertEqual(got['unlisted'], [])

    def test_a_trainer_sees_who_they_train_and_never_owed(self):
        """Tim: 'don't frame it as "owed", that seems a bit judicial and negative'."""
        data = "{trainees: [{name: 'nora vale', day: 12}, {name: 'not on today', day: 3}], given: {given: 9, days: 15, today: %s}}"
        todo, done = run(case("have('trainer', 'Tia Wells', " + data % '[]' + "); return rowsOf();"),
                         case("have('trainer', 'Tia Wells', " + data % "['Nora Vale']" + "); return rowsOf();"))
        t = self.texts(todo)
        # Who they're training now is the banner (Tim, Dec 8 2026); the line leaves the rows.
        self.assertEqual(todo['first'], ['Training today', 'Nora on OMD 1', 'until 8:00 · Day 12', 'training:foh|Dinner (5:00-8:00)'])
        self.assertEqual(done['first'][2], 'until 8:00 · Day 12 · Today’s PEA given, thank you')
        self.assertFalse(any(x.startswith('Training today') for x in t))
        self.assertIn('Today’s PEA: Nora on OMD 1', t)
        self.assertIn('PEAs you’ve given this month · 0.6 a day', t)
        self.assertIn('Today’s PEA: Nora · given, thank you', self.texts(done))
        self.assertFalse(any(r[5] in ('bad', 'warn', 'flag') for r in todo['rows'] if 'PEA' in r[1]))
        self.assertFalse(any('PEA completion' in x for x in t))                                    # no paired shifts, no rate
        rate = "{trainees: [], given: {given: 9, days: 15, today: []}, rate: {shifts: %d, done: %d, days: 30}}"
        some, every = run(case("have('trainer', 'Tia Wells', " + rate % (10, 8) + "); return rowsOf();"),
                          case("have('trainer', 'Tia Wells', " + rate % (6, 6) + "); return rowsOf();"))
        row = next(r for r in some['rows'] if 'PEA completion' in r[1])
        self.assertEqual((row[0], row[1], row[5]), ('80%', 'Your PEA completion · 8 of 10 training shifts · last 30 days', ''))   # never red
        row = next(r for r in every['rows'] if 'PEA completion' in r[1])
        self.assertEqual((row[0], row[1], row[5]), ('100%', 'Your PEA completion · 6 of 6 training shifts, every one · last 30 days', 'ok'))
        self.assertEqual(some['unlisted'], [])
        js = read('static', 'js', 'home-lines.js') + read('static', 'js', 'right-now.js')
        self.assertNotRegex(js.split('// Tests:')[1] if '// Tests:' in js else js, r'[`\'"][^`\'"\n]*\bowed\b')
        self.assertEqual(todo['unlisted'], [])
        self.assertFalse(any('PEAs a day this month' in x for x in t))          # the store's line is the leaders'

    def test_a_team_lead_gets_their_day_with_no_time_left(self):
        """Tim: 'People don't necessarily need to see time left on their homepage'."""
        ms = "new Date(today + 'T%s:00').getTime()"
        hud = "[{side: 'foh', name: 'Dinner', start: %s, end: %s, preOpens: %s, pre: %s, post: false}]" % (ms % '17:00', ms % '20:00', ms % '16:30', '%s')
        a, b = run(case("have('lead', 'Leo Park', {huddles: " + hud % 'false' + "}); return rowsOf();", at='2026-10-19T16:10:00-05:00'),
                   case("have('lead', 'Leo Park', {huddles: " + hud % 'true' + "}); return rowsOf();"))
        own = [r for r in a['rows'] if r[4] == 'day']
        self.assertEqual([r[1] for r in own], ['Your shift: 2:00p–10:30p', 'Lead Captain: Dinner', 'Pre-huddle: Dinner · opens at 4:30'])
        self.assertEqual([r[3] for r in own], ['shift', 'captain', 'huddle'])
        self.assertFalse(any('left' in r[1] for r in own))
        self.assertIn('Close your huddle: Dinner · ends at 8:00', self.texts(b))
        self.assertIn(['', 'On the schedule today: 5 people · see who’s working', 'schedule:2026-10-19', 'roster', 'floor', ''], a['rows'])
        self.assertEqual(a['unlisted'] + b['unlisted'], [])

    def test_a_director_gets_huddles_and_the_scoreboard_and_no_waste_or_credit(self):
        ms = "new Date(today + 'T%s:00').getTime()"
        got = run(case("""sbwLoad = () => Promise.resolve(); sbwLoading = false; sbwAt = Date.now(); sbwYtd = () => ({total: 9800000, to: today}); sbwMoney = n => '$' + (n / 1e6) + 'M';
            SBW_WIG = {goal: 12000000, label: 'by Dec 31'};
            sbwData = {measures: ['pea', 'zones', 'waste'], weeks: [{measures: {pea: {value: 16, tone: 'good'}, zones: {value: .5, tone: 'bad'}, waste: null}}]};
            apMine = {name: 'Tim Lane', year: 2026, toReview: 0, credit: {left: 320, pending: 0}}; apRightNowRows = () => [];
            have('director', 'Tim Lane', {huddles: [{side: 'foh', name: 'Lunch', start: %s, end: %s, preOpens: 0, pre: true, post: true}, {side: 'boh', name: 'Lunch', start: %s, end: %s, preOpens: 0, pre: false, post: false},
              {side: 'foh', name: 'Close', start: %s, end: %s, preOpens: 0, pre: false, post: false}],
              planner: {count: 2, next: [{name: 'Ana Ruiz', kind: 'birthday', date: rnAddDays(today, 1)}, {name: 'Leo Park', kind: 'anniversary', date: rnAddDays(today, 3)}]}});
            return rowsOf();""" % (ms % '11:00', ms % '14:00', ms % '11:00', ms % '14:00', ms % '20:00', ms % '22:00')))[0]
        rows = {r[1]: r for r in got['rows']}
        self.assertEqual(rows['huddles set today · 1 closed'][0], '1/2')                 # of the dayparts that have started
        self.assertEqual(rows['lead measures on track this week · $9.8M of $12M by Dec 31'][:3], ['1/2', 'lead measures on track this week · $9.8M of $12M by Dec 31', 'scoreboard'])
        self.assertEqual(rows['celebrations this week: Ana’s birthday Tue, Leo’s anniversary Thu'][4], 'more')   # none today: under More
        self.assertFalse(any('waste' in t or 'credit' in t for t in rows))
        self.assertEqual(got['unlisted'], [])

    def test_the_admin_team_has_its_own_home(self):
        """Their sign-in is a manager session, and Home showed the director's card."""
        got = run(case("""have('admin', 'Avery Office', {forms: {waiting: 3}, planner: {count: 1, next: [{name: 'Ana Ruiz', kind: 'birthday', date: today}]}});
            apRightNowRows = () => [{n: '2', text: 'uniform credit requests to review', es: '', go: 'headcount', tone: 'warn'}]; return rowsOf();"""))[0]
        self.assertEqual(got['role'], 'admin')
        # Clerical only (Tim, that night): the Forms inbox is the banner; nobody's shift is on it.
        self.assertEqual(got['first'], ['Waiting on you', '3 forms', 'in the Forms inbox', 'forms'])
        self.assertEqual(got['floorTitle'], 'On your desk')
        self.assertEqual([r[3] for r in got['rows']], ['review', 'coming'])
        self.assertEqual(got['rows'][1][1], 'celebration this week: Ana’s birthday today')
        clear = run(case("have('admin', 'Avery Office', {forms: {waiting: 0}}); return rowsOf();"))[0]
        self.assertEqual(clear['first'], ['Forms inbox', 'The inbox is clear', 'Nothing waiting on you', 'forms'])
        self.assertFalse(any('on the clock' in t or 'next in' in t or 'on the schedule' in t for t in self.texts(got) + self.texts(clear)))
        self.assertFalse(any('open spot' in t or 'staffed' in t or 'break' in t for t in self.texts(got)))     # no floor tiles
        self.assertEqual(got['unlisted'], [])

    def test_the_front_counter_signed_out(self):
        got = run(case("""handoff = {name: 'Dinner to Late Night (7:00pm - 8:00pm)', owners: {}, done: {'Dining Room': {checked: 4, total: 4}}};
            acUser = null; const card = rnCardFor(rnViewer(), rnDay());
            return [[card.first.k, card.first.big, card.first.go, card.first.tone]].concat(card.rows.map(r => [r.n, r.text, r.go, r.tone]), [[card.floorTitle]]);"""))[0]
        # No timers: the handoff is the banner, a count, never red (Tim, Dec 8 2026: every Home has one).
        self.assertEqual(got[0], ['Zones reset · Dinner → Late Night at 7:00', '1 of 2', 'zone:Dinner to Late Night (7:00pm - 8:00pm)', ''])
        self.assertIn(['', 'Leading the shift: Leo', 'setups:foh|2026-10-19|Dinner (5:00-8:00)', ''], got)
        self.assertEqual(got[-2][2], 'signin')
        self.assertEqual(got[-1], ['Today'])

    def test_signed_out_asks_nothing_and_view_as_asks_as_them(self):
        """Tim, Dec 7 2026: 'When i do View As i want it to be identical to
        what they would see': the lines are asked for as that person."""
        got = run(case("""let urls = []; fetch = u => { urls.push(u); return Promise.resolve({ok: false}); };
            acUser = null; hlGet(); const a = urls.length;
            acUser = {role: 'member', name: 'Ana Ruiz'}; vaActive = () => true; vaUrl = u => u + (u.includes('?') ? '&' : '?') + 'as=Ana%20Ruiz&role=member';
            hlGet(); hlGet(); const b = urls.slice();
            vaActive = () => false; hlGet(); hlGet(); const c2 = urls.length; hlWantPlan(); hlGet(); hlGet();
            const out = [a, b, c2, urls.length, urls[urls.length - 1]]; fetch = undefined; vaUrl = undefined; hlPlanWanted = false; return out;"""))[0]
        self.assertEqual(got[0], 0)
        self.assertEqual(got[1], ['/api/home/lines?as=Ana%20Ruiz&role=member'])      # once, as them
        self.assertEqual(got[2:4], [2, 3])           # his own again, kept apart; once more when a new hire's plan is wanted
        self.assertEqual(got[4], '/api/home/lines?plan=1')

    def test_a_trainers_pea_lines_stay_on_a_day_off(self):
        """Tim, Dec 7 2026: 'PEAs completed shouldn't be left off just because
        he's not working ... isn't necessarily dependent on today's shift'."""
        data = "{trainees: [], given: {given: 9, days: 15, today: []}, rate: {shifts: 10, done: 8, days: 30}}"
        off = run(case("fohRoster = {}; bohRoster = {}; have('trainer', 'Tia Wells', " + data + "); return rowsOf();"))[0]
        t = self.texts(off)
        self.assertIn('Your PEA completion · 8 of 10 training shifts · last 30 days', t)
        self.assertIn('PEAs you’ve given this month · 0.6 a day', t)

    def test_uniform_credit_left_is_off_home(self):
        self.assertNotIn("'credit'", read('static', 'js', 'team-extras.js').split('function apRightNowRows')[1].split('\n}')[0])
        js = read('static', 'js', 'right-now.js')
        self.assertNotIn('credit', re.search(r'const RN_LAYOUTS = \{([\s\S]*?)\};', js).group(1))
        self.assertNotIn('waste', re.search(r'const RN_LAYOUTS = \{([\s\S]*?)\};', js).group(1))


class Banner(unittest.TestCase):
    """Tim, Dec 8 2026: "I don't think i like this banner being used for
    something that is fairly insignificant" (one empty Breader spot, on his
    director Home), then "i want every tier to match aesthetic, having a
    similar banner that has the most important piece of information to that
    team member present". He approved the mock-up: the order for each role."""
    MS = "new Date(today + 'T%s:00').getTime()"
    SB = """sbwLoad = () => Promise.resolve(); sbwLoading = false; sbwAt = Date.now(); sbwYtd = () => ({total: 9800000, to: today}); sbwMoney = n => '$' + (n / 1e6) + 'M';
        SBW_WIG = {goal: 12000000, label: 'by Dec 31'}; sbwSellingDays = () => 5;
        sbwData = {goals: {pea: 15, zones: 0.9, waste: 1}, measures: ['pea', 'zones', 'waste'],
                   weeks: [{current: true, to: rnAddDays(today, 5), measures: {pea: {value: %s, tone: '%s'}, zones: {value: %s, tone: '%s'}, waste: {value: 1, n: 3, d: 3, tone: 'good'}}}]};
        bohRoster[today][0].leader = true; """

    def test_a_director_gets_the_lead_measure_most_behind(self):
        dinner = "{side: 'foh', name: 'Dinner', start: %s, end: %s, preOpens: 0, pre: %%s, post: false}" % (self.MS % '17:00', self.MS % '20:00')
        behind, winning, huddle = run(
            case(self.SB % (9, 'bad', 0.8, 'mid') + "have('director', 'Tim Lane', {huddles: [" + dinner % 'true' + "]}); return rowsOf();"),
            case(self.SB % (16, 'good', 0.95, 'good') + "have('director', 'Tim Lane', {huddles: []}); return rowsOf();"),
            case(self.SB % (9, 'bad', 0.8, 'mid') + "have('director', 'Tim Lane', {huddles: [" + dinner % 'false' + "]}); return rowsOf();"))
        self.assertEqual(behind['first'], ['Scoreboard · furthest behind this week', 'PEAs a day: 9', 'goal 15 · 5 days left · $9.8M of $12M by Dec 31', 'scoreboard'])
        self.assertEqual(winning['first'], ['Winning this week', '3 of 3 on track', '$9.8M of $12M by Dec 31 · Go catch someone doing it right', 'scoreboard'])
        # A daypart running with no pre-huddle goes before the Scoreboard.
        self.assertEqual(huddle['first'], ['No pre-huddle · Dinner', 'Front', 'Dinner started at 5:00', 'huddle'])

    def test_a_missed_pre_huddle_leaves_the_banner_after_its_first_hour(self):
        """Tim's Home, Dec 11 2026 at 9:35 PM, still led with Dinner's missed
        pre-huddle (started at 5:00), over the banner he had picked."""
        dinner = "{side: 'foh', name: 'Dinner', start: %s, end: %s, preOpens: 0, pre: false, post: false}" % (self.MS % '17:00', self.MS % '22:00')
        body = self.SB % (9, 'bad', 0.8, 'mid') + "have('director', 'Tim Lane', {huddles: [" + dinner + "]}); return rowsOf();"
        early, late = run(case(body, at='2026-10-19T17:50:00-05:00'), case(body, at='2026-10-19T21:35:00-05:00'))
        self.assertEqual(early['first'][0], 'No pre-huddle · Dinner')
        self.assertEqual(late['first'][3], 'scoreboard')

    def test_a_directors_pick_goes_over_a_missed_pre_huddle(self):
        dinner = "{side: 'foh', name: 'Dinner', start: %s, end: %s, preOpens: 0, pre: false, post: false}" % (self.MS % '17:00', self.MS % '22:00')
        got = run(case(self.SB % (9, 'bad', 0.8, 'mid') + "have('director', 'Tim Lane', {huddles: [" + dinner + "]});"
                       " const v = rnViewer(), card = rnCardFor(v, rnDay()); const was = card.first.k;"
                       " rnApplyBanner(card, v, 'huddles'); return [was, card.first.k, card.first.tone];"))[0]
        self.assertEqual(got[0], 'No pre-huddle · Dinner')
        self.assertNotEqual(got[1], got[0])
        self.assertNotEqual(got[2], 'bad')

    def test_a_team_leads_own_pre_huddle_comes_first(self):
        hud = "[{side: 'foh', name: 'Dinner', start: %s, end: %s, preOpens: %s, pre: %%s, post: false}]" % (self.MS % '17:00', self.MS % '20:00', self.MS % '16:30')
        opens, late, written = run(
            case("gaps = {}; have('lead', 'Leo Park', {huddles: " + hud % 'false' + "}); return rowsOf();", at='2026-10-19T16:40:00-05:00'),
            case("have('lead', 'Leo Park', {huddles: " + hud % 'false' + "}); return rowsOf();"),
            case("have('lead', 'Leo Park', {huddles: " + hud % 'true' + "}); return rowsOf();"))
        self.assertEqual(opens['first'], ['Your pre-huddle · Dinner', 'Open now', 'Dinner starts at 5:00', 'huddle'])
        self.assertEqual(late['first'], ['Your pre-huddle · Dinner', 'Not written yet', 'Dinner started at 5:00', 'huddle'])
        self.assertNotEqual(written['first'][3], 'huddle')                      # written: the floor's banner as before

    def test_their_birthday_before_their_shift(self):
        got, on = run(case("have('member', 'Ana Ruiz', {celebrate: {mine: [{kind: 'birthday'}], shouts: []}}); return rowsOf();", at='2026-10-19T10:00:00-05:00'),
                      case("have('member', 'Ana Ruiz', {celebrate: {mine: [{kind: 'birthday'}], shouts: []}}); return rowsOf();"))
        self.assertEqual(got['first'], ['Today is yours', 'Happy birthday, Ana!', 'The whole team is celebrating you', 'celebrate'])
        self.assertNotIn('Happy birthday, Ana!', [r[1] for r in got['rows']])     # said once
        self.assertEqual(on['first'][:2], ['You’re on', 'Drinks 1'])               # on the floor, their spot stays first
        self.assertIn('Happy birthday, Ana!', [r[1] for r in on['rows']])

    def test_a_late_hospitality_order_goes_before_the_inbox(self):
        got = run(case("""hsHomeRow = () => rnRow('Late', 'hospitality order for January’s kits · due Dec 15', '', 'hospitality', 'bad');
            have('admin', 'Avery Office', {forms: {waiting: 3}}); return rowsOf();"""))[0]
        self.assertEqual(got['first'], ['Late', 'Hospitality order', 'for January’s kits · due Dec 15', 'hospitality'])
        self.assertFalse(any(r[2] == 'hospitality' for r in got['rows']))

    def test_the_kitchen_ipad_has_a_banner(self):
        prep = "pbForecast = () => ({stats: [{name: 'Filets', buildTo: 8}, {name: 'Nuggets', buildTo: 5}]}); pbMade = (d, n) => (n === 'Filets' ? 2 : %s);"
        left, made = run(case(prep % '0' + "rnDeviceSide = () => 'boh'; acUser = null; const kc = rnCardFor(rnViewer(), rnDay()); return [kc.first.k, kc.first.big, kc.first.sub, kc.first.es, kc.first.go, kc.rows.some(r => r.go === 'prepboard')];"),
                         case("pbForecast = () => ({stats: [{name: 'Filets', buildTo: 8}]}); pbMade = () => 8; fsDone = {done: 84, total: 84}; rnDeviceSide = () => 'boh'; acUser = null; const kc = rnCardFor(rnViewer(), rnDay()); return [kc.first.k, kc.first.big, kc.first.tone];"))
        self.assertEqual(left[:3], ['Still to prep', '11 to make', 'Filets 6 · Nuggets 5'])
        self.assertTrue(left[3])                                                 # the kitchen's Spanish
        self.assertEqual(left[4:], ['prepboard', False])
        self.assertEqual(made, ['Prep', 'All prep made', 'ok'])

    def test_every_role_has_a_banner(self):
        js = read('static', 'js', 'right-now.js')
        self.assertNotIn('first: null', js)


if __name__ == '__main__':
    unittest.main()
