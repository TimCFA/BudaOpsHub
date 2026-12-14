"""My PEAs (Tim, Dec 13 2026): every rating of one person on their profile's
Growth tab (app.py /api/pea/history, pea_mine.history_for,
static/js/pea-history.js). Each with its date, position, overall, the five
step scores and who gave it ("Yes see who rated them"). The rater's note
only for Trainers and up, never on your own ratings ("no on team members
viewing notes, but fellow trainers should be able to read notes
submitted"). Under View as it answers as the person viewed. Names are made up.

Run: python3 -m unittest discover tests
"""
import json
import os
import subprocess
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402
import pea_mine  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def pea(rows, labels=None):
    out = {'names': [], 'positions': [], 'roles': ['Team Member'], 'rows': [], 'uploads': [], 'labels': labels or {}}
    idx = lambda lst, v: lst.index(v) if v in lst else (lst.append(v) or len(lst) - 1)
    for at, emp, leader, pos, steps, overall in rows:
        out['rows'].append([at, idx(out['names'], emp), 0, idx(out['names'], leader), idx(out['positions'], pos)] + list(steps) + [overall])
    return {'peaRatings': out, 'peaNameAliases': {}}


ROWS = [
    ('2026-12-01T10:00', 'Ana Ruiz', 'Lee Park', 'iPOS', (2, 2, 3, 2, 2), 2.2),
    ('2026-12-08T11:30', 'Ana Ruiz', 'Tia Wells', 'iPOS', (3, 3, 2, 3, 3), 2.8),
    ('2026-12-05T18:00', 'Ana Ruiz', 'Lee Park', 'Host', (1, 2, 2, 2, 2), 1.8),
    ('2026-12-06T09:00', 'Ben Cole', 'Lee Park', 'iPOS', (3, 3, 3, 3, 3), 3.0),
]
LABELS = {'iPOS': ['Greet', 'Order', 'Upsell', 'Pay', 'Close'], 'Host': ['A', 'B', 'C', 'D', 'E']}
NOTES = [
    {'at': '2026-12-08T11:30', 'employee': 'Ana Ruiz', 'position': 'iPOS', 'leader': 'Tia Wells', 'text': 'Great energy on the greet.\n\nWork on the upsell.'},
    {'at': '2026-12-06T09:00', 'employee': 'Ben Cole', 'position': 'iPOS', 'leader': 'Lee Park', 'text': 'Ben note'},
]
LIVE = [  # Levelset's live read: one the last sync hasn't brought in yet, one it has
    {'at': '2026-12-12T12:00', 'employee': 'Ana Ruiz', 'leader': 'Lee Park', 'position': 'Host', 'criteria': [3, 3, 3, 2, 3], 'overall': 2.8},
    {'at': '2026-12-08T11:30', 'employee': 'Ana Ruiz', 'leader': 'Tia Wells', 'position': 'iPOS', 'criteria': [3, 3, 2, 3, 3], 'overall': 2.8},
]


class History(unittest.TestCase):
    def test_every_rating_newest_first_with_steps_and_rater(self):
        got = pea_mine.history_for(pea(ROWS, LABELS), 'Ana Ruiz', live=LIVE)
        self.assertEqual(got['name'], 'Ana Ruiz')
        self.assertEqual([(r['at'], r['position'], r['rater'], r['overall']) for r in got['ratings']], [
            ('2026-12-12T12:00', 'Host', 'Lee Park', 2.8), ('2026-12-08T11:30', 'iPOS', 'Tia Wells', 2.8),
            ('2026-12-05T18:00', 'Host', 'Lee Park', 1.8), ('2026-12-01T10:00', 'iPOS', 'Lee Park', 2.2)])
        self.assertEqual(got['ratings'][1]['steps'], [3, 3, 2, 3, 3])
        self.assertEqual(got['labels'], LABELS)
        self.assertNotIn('Ben Cole', json.dumps(got))                 # never anyone else's
        self.assertFalse(any('note' in r for r in got['ratings']))    # no notes unless handed in

    def test_notes_go_on_their_own_rating(self):
        got = pea_mine.history_for(pea(ROWS), 'Ana Ruiz', notes=NOTES)
        notes = {(r['at'], r['position']): r.get('note') for r in got['ratings']}
        self.assertEqual(notes[('2026-12-08T11:30', 'iPOS')], 'Great energy on the greet.\n\nWork on the upsell.')
        self.assertIsNone(notes[('2026-12-01T10:00', 'iPOS')])
        self.assertNotIn('Ben note', json.dumps(got))

    def test_nobody_found(self):
        self.assertEqual(pea_mine.history_for(None, 'Ana Ruiz'), {'name': None, 'ratings': [], 'labels': {}})


class Route(unittest.TestCase):
    def setUp(self):
        self.c = appmod.app.test_client()
        self.saved = (appmod._read_sections, appmod._pea_saved_notes, appmod._pass_people, appmod.levelset_sync.configured_token)
        appmod._read_sections = lambda: {'pea': pea(ROWS, LABELS)}
        appmod._pea_saved_notes = lambda: NOTES
        appmod._pass_people = lambda: [{'id': appmod._pass_key(n), 'name': n, 'role': r} for n, r in
                                       (('Ana Ruiz', 'member'), ('Ben Cole', 'member'), ('Tia Wells', 'trainer'), ('Kianna Ramos', 'director'))]
        appmod.levelset_sync.configured_token = lambda: None

    def tearDown(self):
        appmod._read_sections, appmod._pea_saved_notes, appmod._pass_people, appmod.levelset_sync.configured_token = self.saved

    def as_(self, **sess):
        with self.c.session_transaction() as s:
            s.clear()
            s.update(sess)

    def get(self, url):
        r = self.c.get(url)
        return r.status_code, r.get_json()

    def test_a_team_member_sees_their_own_with_raters_never_notes(self):
        self.as_(user={'name': 'Ana Ruiz', 'role': 'member', 'via': 'pin'})
        code, d = self.get('/api/pea/history')
        self.assertEqual(code, 200)
        self.assertEqual(len(d['ratings']), 3)
        self.assertEqual({r['rater'] for r in d['ratings']}, {'Lee Park', 'Tia Wells'})
        self.assertFalse(d['notes'])
        self.assertNotIn('Great energy', json.dumps(d))
        self.assertNotIn('people', d)
        # Asking for their own by name is still their own; anyone else's is refused.
        self.assertEqual(self.get('/api/pea/history?name=ana%20%20ruiz')[1]['own'], True)
        code, d = self.get('/api/pea/history?name=Ben%20Cole')
        self.assertEqual(code, 403)
        self.assertNotIn('ratings', d)

    def test_a_trainer_reads_a_teammate_s_notes_not_their_own(self):
        self.as_(user={'name': 'Tia Wells', 'role': 'trainer', 'via': 'pin'})
        code, d = self.get('/api/pea/history?name=Ana%20Ruiz')
        self.assertEqual(code, 200)
        self.assertTrue(d['notes'])
        self.assertIn('Great energy', json.dumps(d))
        code, d = self.get('/api/pea/history')
        self.assertFalse(d['notes'])
        self.assertEqual(d['people'], ['Ana Ruiz', 'Ben Cole', 'Kianna Ramos'])   # their way to a teammate

    def test_leads_directors_and_the_manager_pin(self):
        for sess in ({'user': {'name': 'Lee Park', 'role': 'lead', 'via': 'pin'}}, {'manager': True},
                     {'manager': True, 'director': True, 'user': {'name': 'Kianna Ramos', 'role': 'director', 'via': 'pin'}}):
            self.as_(**sess)
            code, d = self.get('/api/pea/history?name=Ana%20Ruiz')
            self.assertEqual((code, d['notes']), (200, True), sess)
            self.assertNotIn('people', d)
        self.as_(manager=True)                                   # the shared PIN has no PEAs of its own
        self.assertEqual(self.get('/api/pea/history')[1]['ratings'], [])

    def test_signed_out_gets_nothing(self):
        self.as_()
        self.assertEqual(self.c.get('/api/pea/history?name=Ana%20Ruiz').status_code, 403)
        self.as_(device={'id': 'd1', 'name': 'Counter tablet'})
        self.assertEqual(self.c.get('/api/pea/history?name=Ana%20Ruiz').status_code, 403)

    def test_view_as_shows_what_they_would_see(self):
        self.as_(manager=True, director=True, user={'name': 'Kianna Ramos', 'role': 'director', 'via': 'pin'})
        code, d = self.get('/api/pea/history?as=Ana%20Ruiz&role=member')
        self.assertEqual((code, d['name'], d['own'], d['notes']), (200, 'Ana Ruiz', True, False))
        self.assertNotIn('Great energy', json.dumps(d))
        code, d = self.get('/api/pea/history?name=Ben%20Cole&as=Ana%20Ruiz&role=member')   # as a team member: their own only
        self.assertEqual(code, 403)
        code, d = self.get('/api/pea/history?name=Ana%20Ruiz&as=Tia%20Wells&role=trainer')
        self.assertTrue(d['notes'])

    def test_the_saved_notes_are_kept_a_while(self):
        self.assertGreaterEqual(appmod.PEA_NOTES_FRESH, 600)
        src = read('app.py')
        save = src[src.index('def _save_levelset_notes'):src.index('def _squash')]
        self.assertIn("_pea_saved_notes_cache['at'] = 0.0", save)      # a sync's new notes show at once


class Page(unittest.TestCase):
    def node(self, expr):
        js = "const m = require(%s); process.stdout.write(JSON.stringify(%s));" % (json.dumps(os.path.join(ROOT, 'static/js/pea-history.js')), expr)
        return json.loads(subprocess.run(['node', '-e', js], capture_output=True, text=True, check=True).stdout)

    def test_the_weakest_step(self):
        self.assertEqual(self.node('m.phWeakest([3, 2, 2, 3, 3])'), [1, 2])
        self.assertEqual(self.node('m.phWeakest([2, 2, 2, 2, 2])'), [])        # all the same: none marked
        self.assertEqual(self.node('m.phWeakest([3, 3, 1.5, 3, 2])'), [2])

    def test_the_trend_is_one_position_oldest_first(self):
        got = self.node("m.phTrend([{position: 'iPOS', at: '3', overall: 3}, {position: 'Host', at: '2', overall: 1}, {position: 'iPOS', at: '1', overall: 2}], 'iPOS').map(r => r.overall)")
        self.assertEqual(got, [2, 3])

    def test_the_tiers_match_the_server(self):
        src = read('static/js/pea-history.js')
        crushing, rise = pea_mine.TIERS[0][2], pea_mine.TIERS[1][2]
        self.assertIn(f'const PH_CRUSHING = {crushing}, PH_RISE = {rise};', src)

    def test_on_the_growth_tab_and_read_through_view_as(self):
        prof = read('static/js/profiles.js')
        self.assertIn('phCardHtml(d.name, pfIsMine(d.name), pfEs)', prof)
        self.assertIn('phSparkHtml(d.name, pfIsMine(d.name), p.position)', prof)
        src = read('static/js/pea-history.js')
        self.assertIn("typeof vaUrl === 'function' ? vaUrl(base) : base", src)
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertLess(html.index('/static/js/profiles.js'), html.index('/static/js/pea-history.js'))
        self.assertIn('/static/css/pea-history.css', html)

    def test_nothing_kept_on_the_phone(self):
        src = read('static/js/pea-history.js')
        self.assertNotIn('localStorage', src)

    def test_kitchen_phrases_in_the_glossary(self):
        es = read('static/js/spanish.js')
        for phrase in ('My PEAs', 'Weakest step', 'Show more', 'Tap a rating for its five steps.'):
            self.assertIn(f"'{phrase}':", es)


if __name__ == '__main__':
    unittest.main()
