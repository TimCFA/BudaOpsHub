"""Who leads each part of the day (daypart_leads.py, app.py "WHO LEADS EACH PART
OF THE DAY", static/js/daypart-leads.js; Tim, Dec 24 2026)."""
import json
import os
import re
import subprocess
import sys
import unittest
from datetime import datetime
from unittest import mock

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
os.environ.setdefault('FLASK_SECRET_KEY', 'test')

import app as appmod  # noqa: E402
import daypart_leads as L  # noqa: E402

TUE, WED, FRI = '2026-12-29', '2026-12-30', '2027-01-01'
EB, BR, LU, TR, MID, DIN, CL = L.NAMES
ALL = {EB, BR, LU, TR, MID, DIN, CL}


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


def on(name, start, end, leader=True, **more):
    return {'name': name, 'start': start, 'end': end, 'leader': leader, **more}


def named(day, roster, keep=None, share=None, pea=None, over=()):
    counts, scores = share or {}, pea or {}
    return L.name_day(day, L.people_on(roster, []), keep or {}, lambda n: counts.get(n, (0, 0)), lambda n: scores.get(n), over)


class TheRules(unittest.TestCase):
    def test_a_lead_for_each_block(self):
        got = named(TUE, [on('Marcus Hale', '5:30a', '2:00p'), on('Sofia Reyes', '11:00a', '8:00p'), on('Avery Cole', '4:30p', '10:30p')])
        self.assertEqual([got[EB], got[BR], got[LU]], ['Marcus Hale'] * 3)
        self.assertEqual([got[TR], got[MID]], ['Sofia Reyes'] * 2)
        self.assertEqual([got[DIN], got[CL]], ['Avery Cole'] * 2)

    def test_the_smallest_share_leads(self):
        both = [on('Marcus Hale', '5:30a', '2:00p'), on('Hannah Voss', '5:30a', '1:00p')]
        self.assertEqual(named(TUE, both, share={'Marcus Hale': (4, 8), 'Hannah Voss': (3, 4)})[LU], 'Marcus Hale')

    def test_a_pea_only_breaks_a_tie(self):
        both = [on('Marcus Hale', '5:30a', '2:00p'), on('Hannah Voss', '5:30a', '1:00p')]
        pea = {'Marcus Hale': 2.1, 'Hannah Voss': 2.9}
        self.assertEqual(named(TUE, both, pea=pea)[LU], 'Hannah Voss')
        self.assertEqual(named(TUE, both, share={'Marcus Hale': (1, 4), 'Hannah Voss': (2, 4)}, pea=pea)[LU], 'Marcus Hale')

    def test_one_block_a_day_unless_nobody_else(self):
        long = on('Marcus Hale', '5:30a', '5:30p')
        self.assertEqual(named(TUE, [long, on('Sofia Reyes', '12:00p', '8:00p')], share={'Sofia Reyes': (9, 9)})[MID], 'Sofia Reyes')
        self.assertEqual(named(TUE, [long])[MID], 'Marcus Hale')

    def test_whoever_is_on_for_most_of_it(self):
        # Sofia comes in at 2: Marcus stays through Transition, then it's Sofia's.
        got = named(TUE, [on('Marcus Hale', '5:30a', '2:00p'), on('Sofia Reyes', '2:00p', '8:00p')])
        self.assertEqual([got[LU], got[TR], got[MID]], ['Marcus Hale', 'Marcus Hale', 'Sofia Reyes'])

    def test_someone_leaving_early_hands_off(self):
        got = named(TUE, [on('Avery Cole', '4:00p', '8:00p'), on('Dana Pike', '8:00p', '10:30p')])
        self.assertEqual([got[DIN], got[CL]], ['Avery Cole', 'Dana Pike'])

    def test_nobody_is_nobody(self):
        got = named(TUE, [on('Marcus Hale', '5:30a', '1:15p'), on('Sam Ortiz', '1:00p', '9:00p', leader=False)])
        self.assertEqual([got[TR], got[MID], got[CL]], [None] * 3)

    def test_friday_closes_at_eleven(self):
        roster = [on('Avery Cole', '4:30p', '10:00p'), on('Dana Pike', '4:30p', '11:30p')]
        self.assertEqual(named(FRI, roster, share={'Dana Pike': (5, 5)})[CL], 'Dana Pike')
        self.assertEqual(named(TUE, roster, share={'Dana Pike': (5, 5)})[CL], 'Avery Cole')

    def test_who_is_a_team_lead(self):
        roster = [on('Listed Lee', '6:00a', '2:00p', leader=False), on('Dir Ector', '6:00a', '2:00p'), on('Newbie Lead', '6:00a', '2:00p', training=True)]
        self.assertEqual(list(L.people_on(roster, ['listed  lee'], ['Dir Ector'])), ['Listed Lee'])

    def test_the_dayparts_are_set_ups_own(self):
        import timers_api
        self.assertEqual(L.NAMES, [n for n, _ in timers_api.FOH_DAYPARTS])
        self.assertEqual([m for _, m in L.DAYPARTS], [int(t.split(':')[0]) * 60 + int(t.split(':')[1]) for _, t in timers_api.FOH_DAYPARTS])


class Clock(datetime):
    at = datetime(2026, 12, 29, 9, 0)

    @classmethod
    def now(cls, tz=None):
        return cls.at.replace(tzinfo=tz)


class Ref:
    def __init__(self, store, path):
        self.store, self.path = store, path

    def get(self, *a, **k):
        pre = self.path + '/'
        return {k[len(pre):]: v for k, v in self.store.items() if k.startswith(pre)} or None

    def set(self, v):
        self.store[self.path] = json.loads(json.dumps(v))


ROSTER = [on('Marcus Hale', '5:30a', '2:00p'), on('Sofia Reyes', '11:00a', '8:00p'), on('Hannah Voss', '12:00p', '9:30p'),
          on('Avery Cole', '4:30p', '10:30p'), on('Riley Moss', '6:00a', '2:00p', leader=False)]


class Endpoints(unittest.TestCase):
    """A small app of its own around the module."""
    def setUp(self):
        from flask import Flask
        import talent_api
        self.fb, self.rosters, self.set_ups = {}, {TUE: [dict(e) for e in ROSTER], WED: [dict(e) for e in ROSTER]}, {}
        self.offs, self.who = [], {'id': 'marcus', 'name': 'Marcus Hale', 'role': 'lead'}
        app = Flask(__name__)
        app.errorhandler(talent_api.Refused)(lambda e: ({'error': str(e)}, e.status))

        def write(ops):
            for o in ops:
                self.set_ups.pop(o['p'][1], None) if o['o'] == 'del' else self.set_ups.__setitem__(o['p'][1], o['v'])
        self.store = L.register(app, me=lambda: self.who, ref=lambda p: Ref(self.fb, p), tz=appmod.levelset_sync.STORE_TZ, sources={
            'state': lambda: {'rosters': self.rosters, 'setUps': self.set_ups, 'leaders': [], 'directors': ['Jess Tran']},
            'off': lambda d: self.offs, 'pea': lambda n: None, 'write': write, 'team': lambda: ['Jess Tran']})
        self.c = app.test_client()
        p = mock.patch.object(L, 'datetime', Clock)
        p.start()
        self.addCleanup(p.stop)
        self.at(9)

    def at(self, h, m=0, day=29):
        Clock.at = datetime(2026, 12, day, h, m)

    def lead(self, dp, day=TUE):
        return self.set_ups.get(L.slot(day, dp))

    def swap(self, name='Hannah Voss', block='afternoon', day=TUE, why='called_in', cid='c1', **more):
        return self.c.post('/api/leads/swap', json={'date': day, 'block': block, 'name': name, 'why': why, 'cid': cid, **more})

    def as_director(self, pid='jess', name='Jess Tran'):
        self.who = {'id': pid, 'name': name, 'role': 'director'}

    def test_the_leads_go_on_set_ups(self):
        self.store.fill()
        self.assertEqual([self.lead(LU), self.lead(MID), self.lead(CL)], ['Marcus Hale', self.lead(TR), 'Avery Cole'])
        self.assertIn(self.lead(MID), ('Sofia Reyes', 'Hannah Voss'))
        self.assertTrue(self.lead(CL, WED))                               # as soon as the schedule is in
        n = len(self.fb)
        self.store.fill()
        self.assertEqual(len(self.fb), n)                                 # nothing new, nothing written

    def test_a_lead_already_picked_stays(self):
        self.set_ups[L.slot(TUE, LU)] = 'Riley Moss'
        self.store.fill()
        self.assertEqual(self.lead(LU), 'Riley Moss')

    def test_a_swap_is_kept_and_told(self):
        self.store.fill()
        was = self.lead(MID)
        to = 'Hannah Voss' if was == 'Sofia Reyes' else 'Sofia Reyes'
        self.at(12, 48)
        self.assertEqual(self.swap(to).status_code, 200)
        self.assertEqual([self.lead(LU), self.lead(TR), self.lead(MID), self.lead(DIN)], ['Marcus Hale', to, to, 'Avery Cole'])
        self.assertTrue(self.swap(to).get_json()['again'])                # sent twice after losing signal
        self.as_director()
        rows = [r for r in self.store.waiting_on(self.who) if r['kind'] == 'swap']
        self.assertEqual([(r['name'], r['was'], r['by'], r['why']) for r in rows], [(to, was, 'Marcus Hale', 'Called in')])
        self.assertEqual(self.c.post('/api/leads/seen', json={'of': rows[0]['of']}).status_code, 200)
        self.assertFalse([r for r in self.store.waiting_on(self.who) if r['kind'] == 'swap'])
        other = {'id': 'casey', 'name': 'Casey Ford', 'role': 'director'}
        self.assertTrue([r for r in self.store.waiting_on(other) if r['kind'] == 'swap'])      # each director's own
        wk = self.c.get('/api/leads/week?from=' + TUE).get_json()
        b = wk['days'][1]['blocks'][1]
        self.assertEqual((b['assigned'][0]['name'], b['runs'][0]['name'], b['same'], b['change']['by'], b['change']['why']),
                         (was, to, False, 'Marcus Hale', 'Called in'))

    def test_a_swap_mid_block_leaves_what_is_over(self):
        self.store.fill()
        was = self.lead(TR)
        self.at(14, 30)
        self.swap('Riley Moss')
        self.assertEqual([self.lead(TR), self.lead(MID)], [was, 'Riley Moss'])
        self.at(17, 1)
        self.assertEqual(self.swap('Sofia Reyes', cid='c2').status_code, 400)

    def test_ahead_is_a_directors(self):
        self.store.fill()
        self.assertEqual(self.swap(day=WED).status_code, 403)
        self.as_director()
        to = 'Hannah Voss' if self.lead(MID, WED) == 'Sofia Reyes' else 'Sofia Reyes'
        self.assertEqual(self.swap(to, day=WED, why='').status_code, 200)
        self.assertEqual(self.lead(MID, WED), to)
        b = self.c.get('/api/leads/week?from=' + TUE).get_json()['days'][2]['blocks'][1]
        self.assertEqual(b['assigned'][0]['name'], to)                    # ahead of time is the plan, not a swap
        self.assertNotIn('change', b)
        self.store.fill()
        self.assertEqual(self.lead(MID, WED), to)                         # and it stays

    def test_who_may(self):
        self.store.fill()
        self.assertEqual(self.swap(why='').status_code, 400)
        self.assertEqual(self.swap('Not Here').status_code, 400)
        self.assertEqual(self.swap(day='2026-12-28').status_code, 400)
        self.assertEqual(self.c.get('/api/leads/week').status_code, 403)
        self.who = {'id': 'riley', 'name': 'Riley Moss', 'role': 'member'}
        self.assertEqual(self.swap().status_code, 403)
        self.who = None
        self.assertEqual(self.swap().status_code, 401)

    def test_a_director_can_cover_from_off_the_schedule(self):
        self.store.fill()
        self.assertEqual(self.swap('Jess Tran').status_code, 200)
        self.store.fill()
        self.assertEqual(self.lead(MID), 'Jess Tran')

    def test_off_the_schedule_the_next_moves_up(self):
        self.store.fill()
        was = self.lead(MID)
        self.at(12)
        self.rosters[TUE] = [e for e in self.rosters[TUE] if e['name'] != was]
        self.offs = [{'name': was, 'by': 'Marcus Hale', 'reason': 'Called in'}]
        self.store.fill()
        self.assertIn(self.lead(MID), {'Sofia Reyes', 'Hannah Voss'} - {was})
        self.assertEqual(self.lead(LU), 'Marcus Hale')
        self.as_director()
        b = self.c.get('/api/leads/week?from=' + TUE).get_json()['days'][1]['blocks'][1]
        self.assertEqual((b['assigned'][0]['name'], b['change']['by'], b['change']['why']), (was, 'Marcus Hale', 'Called in'))

    def test_ahead_of_the_day_a_new_schedule_renames(self):
        self.store.fill()
        self.rosters[WED] = [e for e in self.rosters[WED] if e['name'] != 'Avery Cole'] + [on('Dana Pike', '4:30p', '10:30p')]
        self.store.fill()
        self.assertEqual(self.lead(CL, WED), 'Dana Pike')
        self.as_director()
        b = self.c.get('/api/leads/week?from=' + WED).get_json()['days'][2]['blocks'][2]
        self.assertEqual((b['assigned'][0]['name'], b['same']), ('Dana Pike', True))

    def test_a_finished_day_is_kept_for_good(self):
        self.store.fill()
        self.at(12, 48)
        self.swap('Riley Moss')
        self.at(0, 5, day=30)
        self.store.fill()
        self.rosters.pop(TUE)
        for k in [k for k in self.set_ups if TUE in k]:
            del self.set_ups[k]
        self.store.fill()
        self.as_director()
        wk = self.c.get('/api/leads/week?from=' + TUE).get_json()
        b = wk['days'][1]['blocks'][1]
        self.assertEqual((b['runs'][0]['name'], b['same']), ('Riley Moss', False))
        self.assertEqual({t['name']: (t['led'], t['could']) for t in wk['turns']}['Riley Moss'], (1, 1))

    def test_nobody_on_is_told_ahead(self):
        self.rosters[WED] = [e for e in self.rosters[WED] if e['name'] == 'Marcus Hale']
        self.store.fill()
        self.as_director()
        gaps = [(r['date'], r['block'], r['from'], r['to']) for r in self.store.waiting_on(self.who) if r['kind'] == 'gap']
        self.assertEqual(gaps, [(WED, 'afternoon', '2:00', '5:00'), (WED, 'night', '5:00', '10:00')])

    def test_never_says_why(self):
        self.store.fill()
        self.as_director()
        sent = json.dumps(self.c.get('/api/leads/week').get_json()).lower()
        for word in ('pea', 'share', 'reason', 'tie'):
            self.assertNotRegex(sent, rf'\b{word}\b')


class InTheApp(unittest.TestCase):
    def test_a_page_cant_write_a_lead(self):
        day = appmod._turnover_today()
        k, old = L.slot(day, LU), L.slot('2020-01-06', LU)
        cur = {'posAssignments': {k: 'Marcus Hale', old: 'Avery Cole'}}
        for op in ({'o': 'set', 'p': ['posAssignments', k], 'v': 'Riley Moss'}, {'o': 'del', 'p': ['posAssignments', k]}):
            self.assertEqual(appmod._lead_captain_ops([op], cur), ([], True))
        trim = {'o': 'del', 'p': ['posAssignments', old]}
        self.assertEqual(appmod._lead_captain_ops([trim], cur), ([trim], False))
        spot = {'o': 'set', 'p': ['posAssignments', f'foh||{day}||{LU}||Host 1'], 'v': 'Riley Moss'}
        self.assertEqual(appmod._lead_captain_ops([spot], cur), ([spot], False))

    def test_registered(self):
        rules = {r.rule for r in appmod.app.url_map.iter_rules()}
        self.assertTrue({'/api/leads/week', '/api/leads/swap', '/api/leads/seen'} <= rules)


PAGE = r"""
const window = {}, document = {addEventListener(){}, getElementById(){ return null; }};
const RealDate = Date, AT = new RealDate('2026-12-30T14:30:00');
globalThis.Date = class extends RealDate { constructor(...a){ super(...(a.length ? a : [AT])); } static now(){ return +AT; } };
const today = '2026-12-30';
const fohDayparts = [['Early Breakfast', 360], ['Breakfast', 480], ['Lunch', 630], ['Transition', 780], ['Mid', 840], ['Dinner', 1020], ['Close', 1200]].map(([name, time]) => ({name, time}));
const parseDaypartTimeToMinutes = t => t, escapeHtml = s => String(s), suDisplayName = n => n.split(' ')[0];
const fohRoster = {'2026-12-30': [{}], '2026-12-31': [{}]}, posAssignments = {};
let lead = false, launchManager = false, siIdentity = null, HL = null;
const suCanChooseLead = () => lead || launchManager, hlGet = () => HL, rnOpenSetups = () => {};
const put = (d, ...n) => fohDayparts.forEach((x, i) => { if(n[i]) posAssignments[`foh||${d}||${x.name}||Lead Captain`] = n[i]; });
"""


class ThePage(unittest.TestCase):
    def run_js(self, body):
        code = PAGE + read('static', 'js', 'daypart-leads.js') + '\n' + body
        r = subprocess.run(['node', '-'], input=code, capture_output=True, text=True, timeout=30)
        self.assertEqual(r.returncode, 0, r.stderr[-1500:])
        return json.loads(r.stdout)

    def test_the_three_names(self):
        out = self.run_js("""
          put('2026-12-30', 'Marcus Hale', 'Marcus Hale', 'Marcus Hale', 'Marcus Hale', 'Sofia Reyes', 'Avery Cole', 'Avery Cole');
          const team = dlRowHtml(today); lead = true; const tl = dlRowHtml(today); launchManager = true; const dir = dlRowHtml(today);
          console.log(JSON.stringify({team, tl, dir, none: dlRowHtml('2027-01-02')}));""")
        text = re.sub(r'<[^>]+>', '|', out['team'])
        self.assertEqual([x for x in text.split('|') if x.strip()],
                         ['Morning', 'Marcus', '6:00 to 1:00', 'Afternoon ', 'NOW', 'Sofia', 'until 5:00', 'Night', 'Avery', '5:00 to close'])
        self.assertNotIn('<button', out['team'])
        self.assertEqual(out['tl'].count('data-dl-open'), 3)
        self.assertNotIn('data-dl-week', out['tl'])
        self.assertIn('data-dl-week', out['dir'])
        self.assertEqual(out['none'], '')

    def test_nobody_is_red_only_while_it_can_be_filled(self):
        out = self.run_js("""put('2026-12-30', 0, 0, 0, 0, 'Sofia Reyes'); console.log(JSON.stringify(dlRowHtml(today)));""")
        self.assertIn('Not set', out)
        self.assertEqual(out.count('is-gap'), 1)
        self.assertIn('Nobody', out)

    def test_who_may_change_which_day(self):
        out = self.run_js("""
          const ask = () => ['2026-12-29', today, '2026-12-31'].map(dlMay), r = {team: ask()};
          lead = true; r.tl = ask(); launchManager = true; r.dir = ask(); siIdentity = {role: 'admin'}; r.admin = dlMay('2026-12-31');
          console.log(JSON.stringify(r));""")
        self.assertEqual(out, {'team': [False] * 3, 'tl': [False, True, False], 'dir': [False, True, True], 'admin': False})

    def test_what_a_director_is_told(self):
        out = self.run_js("""
          HL = {leads: [
            {kind: 'swap', of: 'a', date: today, block: 'night', name: 'Sofia Reyes', was: 'Avery Cole', by: 'Marcus Hale', at: +new Date('2026-12-30T21:21:00Z'), why: 'Called in'},
            {kind: 'gap', of: 'b', date: '2026-12-31', block: 'afternoon', from: '2:00', to: '5:00'}]};
          console.log(JSON.stringify(dlNeedsYou().map(r => [r.what, r.meta, r.now, r.acts.map(a => a.label)])));""")
        self.assertEqual(out, [
            ['Sofia is leading tonight, not Avery', 'Swapped by Marcus at 3:21. Called in.', False, ['Open Set Ups', 'Got it']],
            ['Nobody leads Thursday afternoon', 'No Team Lead is on 2:00 to 5:00', False, ['Pick a lead', 'Got it']]])

    def test_the_parts_match_the_server(self):
        out = self.run_js("console.log(JSON.stringify(DL_BLOCKS.map(b => [b.id, b.label, fohDayparts.slice(b.from, b.to + 1).map(d => d.name)])))")
        self.assertEqual(out, [[b, label, [d.split(' (')[0] for d in dps]] for b, label, dps in L.BLOCKS])

    def test_it_is_on_the_page(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('js/daypart-leads.js', page)
        self.assertIn('css/daypart-leads.css', page)
        self.assertIn('dlRowHtml(', read('static', 'js', 'setups-board.js'))
        self.assertIn('dlNeedsYou', read('static', 'js', 'needs-you.js'))


if __name__ == '__main__':
    unittest.main()
