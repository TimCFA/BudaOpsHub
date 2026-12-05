"""Schedule Builder, Tim's asks of Dec 4 2026: everyone's shifts on one tab,
a shift dragged to another day or person, and a published week that asks
before it is edited, lists every change before a new version goes out, and
can drop its changes.

Run: python3 -m unittest discover tests
Firebase is a tree in memory (test_schedule_builder's FakeRef). The page's own
logic runs in node (tests/schedule_builder_runner.js). Every name is made up.
"""
import json
import os
import subprocess
import sys
import unittest
from datetime import date, timedelta

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
sys.path.insert(0, os.path.dirname(__file__))
import app as appmod  # noqa: E402
import schedule_api as SB  # noqa: E402
from test_schedule_builder import FakeRef, tree, read, h, ROOT  # noqa: E402

MON = '2026-12-07'
DAYS = SB.week_days(MON)


def shift(sid, name, day, start, end, side='foh', **more):
    return dict({'id': sid, 'name': name, 'date': DAYS[day], 'side': side, 'start': h(start), 'end': h(end)}, **more)


def page(data, **more):
    """What the builder's page works out from a week the server sent."""
    run = subprocess.run(['node', os.path.join(ROOT, 'tests', 'schedule_builder_runner.js')], input=json.dumps(dict(more, data=data)),
                         capture_output=True, text=True, timeout=60)
    assert run.returncode == 0, run.stderr[-2000:]
    return json.loads(run.stdout)


def week(shifts, status='draft', changes=(), roles=None):
    return {'week': MON, 'today': '2026-12-04', 'status': status, 'shifts': shifts, 'flags': [], 'changes': list(changes),
            'days': [{'iso': d, 'name': n, 'label': n} for d, n in zip(DAYS, SB.DAY_NAMES)],
            'meta': {'publishedAt': 1796000000000} if status in ('published', 'changed') else {},
            'roles': roles or {}, 'people': [{'name': 'Leo Park', 'role': 'lead'}, {'name': 'Ana Ruiz', 'role': 'member'}, {'name': 'Jonah Reyes', 'role': 'member'}],
            'totals': {}, 'counts': {'fix': 0, 'look': 0, 'note': 0}}


SHIFTS = [
    shift('a1', 'Ana Ruiz', 0, 6, 14),                              # Front
    shift('a2', 'Ana Ruiz', 1, 6, 10, side='boh'),                  # a short one in the Kitchen
    shift('l1', 'Leo Park', 0, 6, 14, leader=True),
    shift('j1', 'Jonah Reyes', 0, 6, 14, side='boh'),
    shift('j2', 'Jonah Reyes', 2, 12, 16),                          # a short one on Front
    shift('m1', 'Maya Bennett', 0, 14, 22, side='boh', training=True),
    shift('t1', 'Sofia Marin', 0, 5, 13, side='truck'),
    shift('o1', 'Dana Price', 1, 8, 16, side='office'),
]
ROLES = {'ana ruiz': 'member', 'leo park': 'lead', 'jonah reyes': 'member', 'maya bennett': 'member', 'sofia marin': 'member', 'dana price': 'director'}


class AllTab(unittest.TestCase):
    """Tim, Dec 4 2026: 'a way to see everyones shifts on one tab, not just
    limited to either front, kitchen, truck and office'."""

    @classmethod
    def setUpClass(cls):
        cls.out = page(week(SHIFTS, roles=ROLES), newSideFor=['Jonah Reyes', 'Sofia Marin', 'Someone New'])

    def test_all_is_the_first_tab_and_the_page_still_opens_on_front(self):
        self.assertEqual(self.out['tabs'], ['all', 'foh', 'boh', 'other'])
        self.assertEqual(self.out['startSide'], 'foh')

    def test_the_tab_last_open_is_kept_on_the_device(self):
        self.assertEqual(page(week(SHIFTS, roles=ROLES), keptSide='all')['startSide'], 'all')
        self.assertEqual(page(week(SHIFTS, roles=ROLES), keptSide='nonsense')['startSide'], 'foh')
        js = read('static', 'js', 'schedule-builder.js')
        self.assertIn("localStorage.setItem(SD_SIDE_KEY, sdSide)", js)

    def test_everyone_is_on_it_once_under_the_side_most_of_their_hours_are_on(self):
        rows = self.out['rows']['all']
        names = [n for _label, list_ in rows for n in list_]
        self.assertEqual(sorted(names), sorted({s['name'] for s in SHIFTS}))            # nobody twice, nobody missing
        self.assertEqual(dict(rows), {'Front · Team Leads': ['Leo Park'], 'Front · Team': ['Ana Ruiz'],
                                      'Kitchen · Team': ['Jonah Reyes', 'Maya Bennett'], 'Truck & office': ['Dana Price', 'Sofia Marin']})
        self.assertEqual(self.out['home']['Ana Ruiz'], 'foh')
        self.assertEqual(self.out['home']['Jonah Reyes'], 'boh')

    def test_the_side_tabs_are_as_they_were(self):
        self.assertEqual(dict(self.out['rows']['foh']), {'Team Leads': ['Leo Park'], 'Team': ['Ana Ruiz', 'Jonah Reyes']})
        self.assertEqual(dict(self.out['rows']['boh']), {'Team': ['Ana Ruiz', 'Jonah Reyes', 'Maya Bennett']})
        self.assertEqual(self.out['rows']['other'], [['', ['Dana Price', 'Sofia Marin']]])
        self.assertEqual(self.out['dayFront'], ['a1', 'l1'])

    def test_a_day_on_all_holds_every_side(self):
        self.assertEqual(sorted(self.out['dayAll']), ['a1', 'j1', 'l1', 'm1', 't1'])

    def test_a_shift_off_their_usual_side_says_which(self):
        tags = self.out['tags']
        self.assertEqual(tags['a1'], '')
        self.assertEqual(tags['a2'], 'Kitchen')
        self.assertEqual(tags['j2'], 'Front')
        self.assertEqual(tags['l1'], 'Team Leader')
        self.assertEqual(tags['m1'], 'In training')
        self.assertEqual(tags['t1'], 'Truck')
        self.assertEqual(tags['o1'], 'Office')

    def test_a_shift_added_on_all_starts_on_the_side_they_are_on(self):
        self.assertEqual(self.out['newSide'], {'Jonah Reyes': 'boh', 'Sofia Marin': 'truck', 'Someone New': 'foh'})
        self.assertEqual(self.out['newSideFront'], 'foh')

    def test_a_day_with_sales_on_all_is_front_and_kitchen_together(self):
        js = read('static', 'js', 'schedule-numbers.js')
        side = js[js.index('function snDaySide('):js.index('function snDayTop(')]
        self.assertIn("label: 'Front and Kitchen'", side)
        self.assertIn("Math.max(tone(f, i), tone(b, i))", side)          # red or amber when either side is


class Drag(unittest.TestCase):
    """Tim, Dec 4 2026: 'a drag and drop option for moving shifts around'."""

    @classmethod
    def setUpClass(cls):
        cls.out = page(week(SHIFTS, roles=ROLES), moves=[['a1', 'Ana Ruiz', DAYS[3]], ['l1', 'Ana Ruiz', DAYS[0]], ['a1', 'Leo Park', DAYS[2]],
                                                         ['j1', 'Maya Bennett', DAYS[4]], ['t1', 'Leo Park', DAYS[0]]])

    def test_to_another_day_only_the_day_changes(self):
        got = self.out['moves'][0]
        self.assertEqual(got, {'id': 'a1', 'date': DAYS[3], 'name': 'Ana Ruiz', 'side': 'foh', 'start': h(6), 'end': h(14), 'leader': False, 'training': False, 'note': ''})
        self.assertEqual(self.out['moveText'][0], 'Ana Ruiz’s 6:00a–2:00p went from Monday to Thursday.')

    def test_handed_to_someone_else_it_is_theirs(self):
        to_member, to_lead, to_trainee, truck = self.out['moves'][1:]
        self.assertEqual((to_member['name'], to_member['leader']), ('Ana Ruiz', False))     # a leader's shift with a team member is not a leader's
        self.assertEqual((to_lead['name'], to_lead['leader'], to_lead['date']), ('Leo Park', True, DAYS[2]))
        self.assertEqual((to_trainee['name'], to_trainee['training'], to_trainee['side']), ('Maya Bennett', True, 'boh'))
        self.assertEqual((truck['leader'], truck['side']), (False, 'truck'))               # the Truck has no Team Leader
        self.assertEqual(self.out['moveText'][1], 'Monday 6:00a–2:00p went from Leo Park to Ana Ruiz.')
        self.assertEqual(self.out['moveText'][2], '6:00a–2:00p went from Ana Ruiz on Monday to Leo Park on Wednesday.')

    def test_the_grid_is_where_a_shift_is_dragged_and_a_tap_still_opens_it(self):
        js = read('static', 'js', 'schedule-builder.js')
        self.assertIn('data-sd-cell="${day.iso}" data-sd-who="${sdEsc(p.name)}"', js)
        self.assertIn("e.target.closest('#builderRoot .sd-grid .sd-shift[data-sd-shift]')", js)
        end = js[js.index('function sdDragEnd('):js.index("document.addEventListener('pointerdown'")]
        self.assertIn('if(!d.on) return;', end)                       # never picked up: the click opens the shift
        self.assertIn('sdDragJust = Date.now();', end)
        self.assertIn("Date.now() - sdDragJust < 400 && e.target.closest('.sd-grid')", js)

    def test_a_finger_holds_first_so_a_swipe_still_scrolls(self):
        js = read('static', 'js', 'schedule-builder.js')
        self.assertIn('if(d.touch) d.timer = setTimeout(() => { if(sdDrag === d) sdDragBegin(); }, SD_DRAG_HOLD);', js)
        self.assertIn('if(far && d.touch) sdDragEnd(false);', js)
        self.assertIn("document.addEventListener('touchmove', e => { if(sdDrag && sdDrag.on && e.cancelable) e.preventDefault(); }, {passive: false});", js)
        css = read('static', 'css', 'schedule-builder.css')
        self.assertIn('-webkit-touch-callout:none', css)

    def test_the_last_move_can_be_undone(self):
        js = read('static', 'js', 'schedule-builder.js')
        self.assertIn('data-sd-undo', js)
        self.assertIn('sdMoveShift(sdMoved.id, sdMoved.was.name, sdMoved.was.date, sdMoved.was)', js)
        take = js[js.index('function sdTake('):js.index('const sdTabOf')]
        self.assertIn('sdMoved = null', take)                          # only while the shift is still where it was dropped

    def test_a_shift_moves_day_from_its_sheet_too(self):
        js = read('static', 'js', 'schedule-builder.js')
        self.assertIn("if(sdSheet.id){ sdSheet.date = iso; sdSheet.days = [iso];", js)      # a phone has no grid to drag on


class Lock(unittest.TestCase):
    """Tim, Dec 4 2026: editing after publishing 'should require clear
    confirmation when beginning an edit and then publishing a new version'."""

    def test_a_draft_is_never_asked(self):
        out = page(week(SHIFTS, roles=ROLES))
        self.assertFalse(out['published'])
        self.assertFalse(out['locked'])
        self.assertEqual(out['ranBeforeYes'], 1)
        self.assertIsNone(out['asked'])
        self.assertTrue(out['dragOkLocked'])

    def test_a_published_week_changes_nothing_until_the_builder_says_yes(self):
        for status in ('published', 'changed'):
            out = page(week(SHIFTS, status=status, roles=ROLES))
            self.assertTrue(out['locked'], status)
            self.assertEqual(out['ranBeforeYes'], 0, status)                      # the change waits
            self.assertEqual(out['asked'], {'type': 'edit', 'shift': 'x1'}, status)
            self.assertFalse(out['dragOkLocked'], status)                         # nothing is dragged on a locked week
            self.assertEqual(out['ranAfterYes'], 1, status)                       # and runs once they say yes
            self.assertFalse(out['lockedAfterYes'], status)
            self.assertTrue(out['dragOkEditing'], status)
            self.assertEqual(out['ranWhileEditing'], 2, status)                   # asked once, not for every change

    def test_every_way_to_change_the_week_goes_through_the_ask(self):
        js = read('static', 'js', 'schedule-builder.js')
        for way in ("sdEdit(() => sdOpenShift(id), id)", "sdEdit(() => sdNewShift(name, date))", "sdEdit(() => { sdBring = {step: 'pick', error: '', paste: ''}; sdGo('bring'); })",
                    "sdEdit(() => { sdSheet = {type: 'copy', error: ''}; sdDrawSheet(); })", "if(s) sdEdit(() => sdOpenShift(s.id), s.id);"):
            self.assertIn(way, js)
        self.assertIn('if(!s || sdBusy || sdLocked()) return;', js)               # a drag too
        # it locks again once published, when the changes are dropped, and on another week
        for fn, until in (('async function sdDoPublish(', 'async function sdDoCopy('), ('async function sdDoDiscard(', '// ----- drag a shift')):
            self.assertIn("sdEditing = '';", js[js.index(fn):js.index(until)], fn)
        self.assertIn("sdError = ''; sdEditing = ''; sdMoved = null; sdCloseSheet(); sdLoad(false);", js)

    def test_the_new_version_lists_every_change_what_was_removed_first(self):
        js = read('static', 'js', 'schedule-builder.js')
        sheet = js[js.index("if(s.type === 'publish'){"):js.index("if(s.type === 'edit'){")]
        self.assertIn("'Publish a new version?'", sheet)
        self.assertIn('sdChangeListHtml()', sheet)
        self.assertIn("removed</b>Check each one below was meant.", sheet)
        listing = js[js.index('function sdChangeListHtml('):js.index('// ----- a published week')]
        self.assertIn("[['remove', 'Removed'], ['change', 'Changed'], ['add', 'Added']]", listing)
        self.assertNotIn('slice(', listing)                                        # every one, not the first ten

    def test_a_change_in_words(self):
        changes = [{'kind': 'add', 'name': 'Ana Ruiz', 'date': DAYS[0], 'now': '6:00a–2:00p'},
                   {'kind': 'remove', 'name': 'Ana Ruiz', 'date': DAYS[1], 'was': '6:00a–10:00a'},
                   {'kind': 'change', 'name': 'Ana Ruiz', 'date': DAYS[2], 'now': '7:00a–3:00p', 'was': '6:00a–2:00p'},
                   {'kind': 'change', 'name': 'Ana Ruiz', 'date': DAYS[3], 'now': '6:00a–2:00p', 'was': '6:00a–2:00p', 'wasDate': DAYS[0]},
                   {'kind': 'change', 'name': 'Leo Park', 'date': DAYS[0], 'now': '6:00a–2:00p', 'was': '', 'wasName': 'Ana Ruiz'},
                   {'kind': 'change', 'name': 'Leo Park', 'date': DAYS[0], 'now': '6:00a–2:00p', 'was': ''}]
        out = page(week(SHIFTS, status='changed', changes=changes, roles=ROLES))
        self.assertEqual(out['lines'], ['added 6:00a–2:00p', 'removed (was 6:00a–10:00a)', '7:00a–3:00p (was 6:00a–2:00p)',
                                        '6:00a–2:00p (was Mon 6:00a–2:00p)', '6:00a–2:00p (was Ana Ruiz’s)', '6:00a–2:00p, changed'])


class Api(unittest.TestCase):
    def setUp(self):
        tree.clear()
        self.was = appmod.db.reference
        appmod.db.reference = lambda path: FakeRef(path)
        appmod.app.extensions['schedule_store'].reset()
        appmod.app.extensions['schedule_team_reset']()
        self.c = appmod.app.test_client()
        today = date.fromisoformat(appmod._badges_today())
        self.week = (today - timedelta(days=today.weekday()) + timedelta(days=7)).isoformat()
        self.days = SB.week_days(self.week)
        with self.c.session_transaction() as s:
            s['user'] = {'name': 'Casey Doyle', 'role': 'director', 'via': 'pin'}

    def tearDown(self):
        appmod.db.reference = self.was
        appmod.app.extensions['schedule_store'].reset()
        appmod.app.extensions['schedule_team_reset']()

    def ops(self, *ops):
        r = self.c.post('/api/schedule/shifts', json={'week': self.week, 'ops': list(ops)})
        self.assertEqual(r.status_code, 200, r.get_json())
        return r.get_json()

    def set(self, name, day, start, end, sid=None, **more):
        s = dict({'name': name, 'date': self.days[day], 'side': 'foh', 'start': h(start), 'end': h(end)}, **more)
        if sid:
            s['id'] = sid
        return {'op': 'set', 'shift': s}

    def published(self):
        body = self.ops(self.set('Ana Ruiz', 0, 6, 14), self.set('Leo Park', 0, 6, 14, leader=True), self.set('Jonah Reyes', 1, 12, 20))
        r = self.c.post('/api/schedule/publish', json={'week': self.week, 'anyway': True})
        self.assertEqual(r.status_code, 200, r.get_json())
        return {s['name']: s['id'] for s in body['shifts']}

    def test_a_moved_shift_says_where_it_was_and_whose(self):
        ids = self.published()
        body = self.ops(self.set('Ana Ruiz', 3, 6, 14, sid=ids['Ana Ruiz']),                       # dragged to Thursday
                        self.set('Ana Ruiz', 1, 12, 20, sid=ids['Jonah Reyes']))                  # handed to someone else
        self.assertEqual(body['status'], 'changed')
        by_date = {c['date']: c for c in body['changes']}
        day = by_date[self.days[3]]
        self.assertEqual((day['kind'], day['wasDate'], day['was']), ('change', self.days[0], '6:00a–2:00p'))
        self.assertNotIn('wasName', day)
        handed = by_date[self.days[1]]
        self.assertEqual((handed['kind'], handed['name'], handed['wasName'], handed['was']), ('change', 'Ana Ruiz', 'Jonah Reyes', ''))
        self.assertNotIn('wasDate', handed)

    def test_discard_puts_the_draft_back_to_the_published_week(self):
        ids = self.published()
        live_before = json.dumps(tree['sched']['weeks'][self.week]['live'], sort_keys=True)
        published_at = tree['sched']['weeks'][self.week]['meta']['publishedAt']
        body = self.ops(self.set('Ana Ruiz', 2, 7, 15, sid=ids['Ana Ruiz']), {'op': 'del', 'id': ids['Leo Park']}, self.set('Maya Bennett', 4, 8, 16))
        self.assertEqual(sorted(c['kind'] for c in body['changes']), ['add', 'change', 'remove'])
        r = self.c.post('/api/schedule/discard', json={'week': self.week})
        self.assertEqual(r.status_code, 200, r.get_json())
        back = r.get_json()
        self.assertTrue(back['discarded'])
        self.assertEqual(back['status'], 'published')
        self.assertEqual(back['changes'], [])
        self.assertEqual(sorted(s['id'] for s in back['shifts']), sorted(ids.values()))            # the added one is gone, the removed one is back
        kept = tree['sched']['weeks'][self.week]
        self.assertEqual(json.dumps(kept['draft'], sort_keys=True), live_before)                   # the draft is the published week again
        self.assertEqual(json.dumps(kept['live'], sort_keys=True), live_before)                    # and what the team sees never moved
        self.assertEqual(kept['meta']['publishedAt'], published_at)
        # nothing to drop: nothing written
        stamp = kept['meta']['changedAt']
        self.assertEqual(self.c.post('/api/schedule/discard', json={'week': self.week}).status_code, 200)
        self.assertEqual(tree['sched']['weeks'][self.week]['meta']['changedAt'], stamp)

    def test_a_week_never_published_has_nothing_to_go_back_to(self):
        self.ops(self.set('Ana Ruiz', 0, 6, 14))
        r = self.c.post('/api/schedule/discard', json={'week': self.week})
        self.assertEqual(r.status_code, 400)
        self.assertIn('hasn’t been published', r.get_json()['error'])
        self.assertEqual(len(tree['sched']['weeks'][self.week]['draft']), 1)                        # the draft is untouched

    def test_only_those_who_build_the_schedule_discard(self):
        self.published()
        with self.c.session_transaction() as s:
            s.clear()
        self.assertEqual(self.c.post('/api/schedule/discard', json={'week': self.week}).status_code, 401)
        with self.c.session_transaction() as s:
            s['user'] = {'name': 'Jordan Ellis', 'role': 'lead', 'via': 'pin'}
        self.assertEqual(self.c.post('/api/schedule/discard', json={'week': self.week}).status_code, 403)

    def test_publishing_again_is_the_new_version(self):
        ids = self.published()
        self.ops({'op': 'del', 'id': ids['Leo Park']})
        r = self.c.post('/api/schedule/publish', json={'week': self.week, 'anyway': True})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(r.get_json()['status'], 'published')
        self.assertNotIn(ids['Leo Park'], tree['sched']['weeks'][self.week]['live'])


class Look(unittest.TestCase):
    def test_the_strip_and_the_drag_use_the_theme_tokens(self):
        css = read('static', 'css', 'schedule-builder.css')
        block = css[css.index('/* Everyone on one tab'):css.index("/* The team's requests")]
        for cls in ('.sd-strip', '.sd-strip.is-warn', '.sd-strip.is-edit', '.sd-strip.is-moved', '.sd-ghost', '.sd-cell.is-drop', '.sd-shift.is-lifted', '.sd-chlist', '.sd-hint'):
            self.assertIn(cls, block)
        import re
        self.assertEqual(re.findall(r'#[0-9a-fA-F]{3,6}\b', block), [])                      # tokens only: the dark page needs no twin
        self.assertIn('@media (max-width:1099px){ .sd-cols .sd-strip{order:2;', block)        # one column: the strip stays over the week

    def test_english_only_and_line_icons(self):
        js = read('static', 'js', 'schedule-builder.js')
        self.assertIn("lock: '<rect", js)
        self.assertIn("undo: '<path", js)
        band = js[js.index('function sdEditBandHtml('):js.index('// ----- the page -----')]
        self.assertNotRegex(band, r'esHtml\(|esLine\(')                    # the builder is the leadership team's


if __name__ == '__main__':
    unittest.main()
