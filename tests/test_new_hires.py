"""New hires on Set Ups (Tim, Dec 1 2026: "a way to identify new hires more
clearly on the set ups"). A new hire placed on a spot wears "New · Day 6"
(or "New" with no hire date), by the same rule as Home's new hire card: the
"In training" roster tag on that day, or an Our Team hire date in the first
30 days. Hire dates are private: /api/setups/newhires hands Team Leads and
up only names and day numbers.

Names are made up.
"""
import json
import os
import subprocess
import sys
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import app as appmod  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
js = lambda name: open(os.path.join(ROOT, 'static', 'js', name), encoding='utf-8').read()

RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const [file, casesJson] = process.argv.slice(1);
const ctx = {today: '2026-12-01', fohRoster: {}, bohRoster: {}, console,
  suDaysBetween: (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000),
  escapeHtml: s => String(s), esText: (en, n) => en === 'New' ? 'Nuevo' : `Nuevo · Día ${n}`, esSpan: t => t ? ` <es>${t}</es>` : ''};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
const out = JSON.parse(casesJson).map(c => {
  ctx.fohRoster = c.foh || {}; ctx.bohRoster = c.boh || {};
  vm.runInContext(`nhRecent = ${JSON.stringify(c.recent || null)}`, ctx);
  const nh = ctx.nhNewHireOn(c.side || 'foh', c.date || '2026-12-01', c.name);
  return {nh, tag: ctx.nhTagHtml(nh)};
});
process.stdout.write(JSON.stringify(out));
"""


def run(cases):
    out = subprocess.run(['node', '-e', RUNNER, os.path.join(ROOT, 'static', 'js', 'new-hires.js'), json.dumps(cases)],
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


RECENT = {'asOf': '2026-12-01', 'people': [{'name': 'Ana Ruiz', 'day': 6}, {'name': 'Ben Cole', 'day': 29}]}


class Tag(unittest.TestCase):
    def test_day_number_from_the_hire_date_moves_with_the_day_shown(self):
        r = run([{'name': 'Ana Ruiz', 'recent': RECENT},
                 {'name': 'ana ruiz ', 'recent': RECENT, 'date': '2026-12-03'},
                 {'name': 'Ben Cole', 'recent': RECENT, 'date': '2026-12-03'},    # day 31: not new any more
                 {'name': 'Ana Ruiz', 'recent': RECENT, 'date': '2026-11-20'}])   # before they were hired
        self.assertEqual([x['nh'] for x in r], [{'day': 6}, {'day': 8}, None, None])
        self.assertIn('New · Day 6', r[0]['tag'])
        self.assertIn('Nuevo · Día 6', r[0]['tag'])

    def test_the_roster_s_in_training_tag_counts_on_its_own_day_and_side(self):
        foh = {'2026-12-01': [{'name': 'Cam Diaz', 'training': True}, {'name': 'Dee Fox'}]}
        r = run([{'name': 'Cam Diaz', 'foh': foh},
                 {'name': 'Dee Fox', 'foh': foh},
                 {'name': 'Cam Diaz', 'foh': foh, 'date': '2026-12-02'},
                 {'name': 'Cam Diaz', 'foh': foh, 'side': 'boh'},
                 # Tagged in training past their 30 days: the tag wins, as on Home.
                 {'name': 'Ben Cole', 'recent': RECENT, 'date': '2026-12-03', 'foh': {'2026-12-03': [{'name': 'Ben Cole', 'training': True}]}}])
        self.assertEqual([x['nh'] for x in r], [{'day': None}, None, None, None, {'day': None}])
        self.assertIn('>New<', r[0]['tag'].replace(' <es>', '<'))
        self.assertEqual(r[1]['tag'], '')

    def test_the_tag_is_on_the_row_the_tile_and_the_picker(self):
        self.assertIn('nhTagHtml(t.newHire)', js('setups-sheet.js'))
        board = js('setups-board.js')
        self.assertIn('nhNewHireOn(section, date, first)', board)
        self.assertIn('nhTagHtml(nhNewHireOn(', js('daypicker-and-positions.js'))


class Endpoint(unittest.TestCase):
    PROFILES = {
        'ana ruiz': {'name': 'Ana Ruiz', 'hireDate': '2026-11-26', 'birthday': '2009-02-02', 'notes': 'private'},
        'ben cole': {'name': 'Ben Cole', 'hireDate': '2026-11-01'},            # day 31
        'cam diaz': {'name': 'Cam Diaz', 'hireDate': '2026-12-01'},            # day 1
        'dee fox': {'name': 'Dee Fox', 'hireDate': '2026-12-05'},              # not started
        'eli gray': {'name': 'Eli Gray'},
        'bad': 'x',
    }

    def test_only_names_and_day_numbers_in_the_first_30_days(self):
        self.assertEqual(appmod.new_hire_days(self.PROFILES, '2026-12-01'),
                         [{'name': 'Cam Diaz', 'day': 1}, {'name': 'Ana Ruiz', 'day': 6}])
        for nothing in (None, {}, 'x'):
            self.assertEqual(appmod.new_hire_days(nothing, '2026-12-01'), [])

    def test_team_leads_and_up_only(self):
        client = appmod.app.test_client()
        self.assertEqual(client.get('/api/setups/newhires').status_code, 403)
        with client.session_transaction() as s:
            s['user'] = {'name': 'Tess Abel', 'role': 'member'}
        self.assertEqual(client.get('/api/setups/newhires').status_code, 403)
        with client.session_transaction() as s:
            s['user'] = {'name': 'Lee Park', 'role': 'lead'}
        ref = mock.Mock()
        ref.get.return_value = self.PROFILES
        with mock.patch.object(appmod.db, 'reference', return_value=ref), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-01'):
            r = client.get('/api/setups/newhires')
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertEqual(body['people'], [{'name': 'Cam Diaz', 'day': 1}, {'name': 'Ana Ruiz', 'day': 6}])
        text = json.dumps(body)
        for private in ('2026-11-26', '2009-02-02', 'private', 'Eli Gray'):
            self.assertNotIn(private, text)
        self.assertNotIn('Ben Cole', json.dumps(body['people']))    # day 31: only on the first-60 list


if __name__ == '__main__':
    unittest.main()


PAIR_RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const [file, casesJson] = process.argv.slice(1);
const out = JSON.parse(casesJson).map(c => {
  const ctx = {today: '2026-12-01', fohRoster: c.foh, bohRoster: {}, posAssignments: c.pa || {}, console,
    suDaysBetween: () => 0, escapeHtml: s => String(s), esText: () => '', esSpan: () => '', esLine: () => '',
    suDaypartsFor: () => [{name: 'Lunch'}], suDisplayName: n => n.split(' ')[0],
    suSplitNames: v => String(v || '').split('/').map(x => x.trim()).filter(Boolean),
    availableForDaypart: (date, i) => (c.onShift || []).map(name => ({name})),
    siMayChange: () => !!c.editor, setupHistoryDateCutoff: () => '2026-11-17',
    suLeaderRole: (s, d, n) => (c.roles || {})[n] || null, peaStrengthByPerson: () => ({})};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  vm.runInContext(`trainPairs = ${JSON.stringify(c.pairs || {})}`, ctx);
  return vm.runInContext(c.op, ctx);
});
process.stdout.write(JSON.stringify(out));
"""


def pair(cases):
    out = subprocess.run(['node', '-e', PAIR_RUNNER, os.path.join(ROOT, 'static', 'js', 'new-hires.js'), json.dumps(cases)],
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


FOH = {'2026-12-01': [{'name': 'Maria Lopez', 'training': True}, {'name': 'Devon Hart'}, {'name': 'Avery Brooks'}]}
ON = ['Maria Lopez', 'Devon Hart', 'Avery Brooks']
WHO = "JSON.stringify(nhTrainerFor('foh', '2026-12-01', 0, 'Maria Lopez'))"


class Pairing(unittest.TestCase):
    """Tim, Dec 1 2026: both a standing trainer for the first 30 days and the day's pick."""

    def test_the_standing_trainer_when_on_shift_and_the_day_s_pick_wins(self):
        r = pair([
            {'foh': FOH, 'onShift': ON, 'op': WHO},
            {'foh': FOH, 'onShift': ON, 'pairs': {'std||maria lopez': 'Devon Hart'}, 'op': WHO},
            {'foh': FOH, 'onShift': ['Maria Lopez'], 'pairs': {'std||maria lopez': 'Devon Hart'}, 'op': WHO},   # Devon's off
            {'foh': FOH, 'onShift': ON, 'pairs': {'std||maria lopez': 'Devon Hart', 'foh||2026-12-01||maria lopez': 'Avery Brooks'}, 'op': WHO},
            {'foh': FOH, 'onShift': ON, 'pairs': {'std||maria lopez': 'Devon Hart', 'foh||2026-12-01||maria lopez': ''}, 'op': WHO},
        ])
        self.assertEqual([json.loads(x) if x else None for x in r],
                         [None, {'name': 'Devon Hart', 'standing': True}, None, {'name': 'Avery Brooks', 'standing': False}, None])

    def test_picking_and_keeping(self):
        r = pair([{'foh': FOH, 'onShift': ON, 'op': """
            nhPair('foh', '2026-12-01', 'Maria Lopez', 'Avery Brooks'); const a = JSON.stringify(trainPairs);
            nhSetStanding('Maria Lopez', 'Avery Brooks'); nhPair('foh', '2026-12-01', 'Maria Lopez', 'Avery Brooks'); const b = JSON.stringify(trainPairs);
            nhSetStanding('Maria Lopez', ''); const c = JSON.stringify(trainPairs);
            [a, b, c]"""}])[0]
        self.assertEqual([json.loads(x) for x in r], [
            {'foh||2026-12-01||maria lopez': 'Avery Brooks'},
            {'std||maria lopez': 'Avery Brooks'},     # the day's pick is the standing one: no day key
            {}])

    def test_the_lines_on_the_spots(self):
        pa = {'foh||2026-12-01||Lunch||iPOS 3': 'Maria Lopez', 'foh||2026-12-01||Lunch||FC Bagger': 'Devon Hart'}
        pairs = {'std||maria lopez': 'Devon Hart'}
        r = pair([
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'pairs': pairs, 'op': "nhPairNoteHtml('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch', ['Maria Lopez'])"},
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'pairs': pairs, 'op': "nhPairNoteHtml('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch', ['Devon Hart'])"},
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'editor': True, 'op': "nhPairNoteHtml('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch', ['Maria Lopez'])"},
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'op': "nhPairNoteHtml('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch', ['Maria Lopez'])"},
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'pairs': pairs, 'op': "nhPairNoteHtml('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch', ['Avery Brooks'])"},
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'pairs': pairs, 'op': "JSON.stringify(nhTrainerRow('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch', ['Maria Lopez']))"},
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'op': "JSON.stringify(nhTrainerRow('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch', ['Maria Lopez']))"},
            {'foh': FOH, 'onShift': ON, 'pa': pa, 'pairs': pairs, 'op': "nhTraineeLineHtml('Maria Lopez', {day: 5})"},
        ])
        self.assertEqual(r[0], '')    # a paired new hire's row leads with the trainer instead (nhTrainerRow)
        self.assertEqual(json.loads(r[5]), {'name': 'Devon Hart', 'at': 'FC Bagger', 'role': 'Trainer'})
        self.assertIn(r[6], ('', 'null'))   # no trainer: the row is the new hire's as before
        self.assertIn('is-trainee', r[7]); self.assertIn('Maria', r[7])
        self.assertIn('training Maria', r[1])
        self.assertIn('Pair a trainer', r[2])
        self.assertEqual(r[3], '')    # someone who can't change the set up sees nothing
        self.assertEqual(r[4], '')

    def test_team_leads_train_too(self):
        roles = {'Devon Hart': 'Trainer', 'Avery Brooks': 'Team Lead'}
        r = pair([
            {'foh': FOH, 'onShift': ON, 'roles': roles, 'op': "nhPairSheetHtml('foh', '2026-12-01', 0, 'Maria Lopez')"},
            {'foh': FOH, 'onShift': ON, 'roles': {}, 'op': "nhPairSheetHtml('foh', '2026-12-01', 0, 'Maria Lopez')"},
        ])
        chips = r[0].split('nh-pair-more')[0]   # the chips up front, before "Someone else on shift"
        self.assertIn('data-nh-pair="Devon Hart"', chips)
        self.assertIn('data-nh-pair="Avery Brooks"', chips)
        self.assertLess(chips.index('Devon Hart'), chips.index('Avery Brooks'))   # Trainers first, then Team Leads
        self.assertIn('<small>TL</small>', chips)
        self.assertIn('No Trainer or Team Lead on this daypart', r[1])

    def test_pair_from_the_trainers_side(self):
        roles = {'Devon Hart': 'Trainer', 'Avery Brooks': 'Team Lead'}
        r = pair([
            {'foh': FOH, 'onShift': ON, 'roles': roles, 'op': "nhTrainerSheetHtml('foh', '2026-12-01', 0, 'Avery Brooks')"},
            {'foh': FOH, 'onShift': ON, 'roles': roles, 'pairs': {'foh||2026-12-01||maria lopez': 'Avery Brooks'},
             'op': "nhTrainerSheetHtml('foh', '2026-12-01', 0, 'Avery Brooks')"},
            {'foh': FOH, 'onShift': ON, 'roles': roles, 'pairs': {'std||maria lopez': 'Devon Hart'},
             'op': "nhTrainerSheetHtml('foh', '2026-12-01', 0, 'Devon Hart')"},
            {'foh': FOH, 'onShift': ON, 'roles': roles, 'op': "nhTrainerSheetHtml('foh', '2026-12-01', 0, 'Maria Lopez')"},
            {'foh': FOH, 'onShift': ON, 'roles': {}, 'op': "nhTrainerSheetHtml('foh', '2026-12-01', 0, 'Avery Brooks')"},
            {'foh': FOH, 'onShift': ['Devon Hart', 'Avery Brooks'], 'roles': roles, 'op': "nhTrainerSheetHtml('foh', '2026-12-01', 0, 'Avery Brooks')"},
        ])
        self.assertIn('data-nh-pair="Avery Brooks" data-nh-trainee="Maria Lopez"', r[0])   # a tap pairs them
        self.assertNotIn('nh-pair-keep', r[0])
        self.assertIn('data-nh-pair="" data-nh-trainee="Maria Lopez"', r[1])   # a tap on a paired one takes it back
        self.assertIn('is-on', r[1])
        self.assertIn('data-nh-std="Avery Brooks" data-nh-trainee="Maria Lopez"', r[1])   # keep for 30 days
        self.assertIn('trainer for the first 30 days', r[2])
        self.assertEqual(r[3:], ['', '', ''])   # not on a new hire, not on a Team Member, not with no new hire on shift

    def test_a_trainer_on_their_new_hires_spot_counts_as_placed(self):
        # Tim, Dec 1 2026: "the set up still doesn't count the trainer as if they're assigned a position".
        key = 'foh||2026-12-01||Lunch'
        maria = {key + '||iPOS 3': 'Maria Lopez'}
        op = "JSON.stringify(nhShadowing('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch'))"
        r = pair([
            {'foh': FOH, 'onShift': ON, 'pa': maria, 'pairs': {'std||maria lopez': 'Devon Hart'}, 'op': op},
            {'foh': FOH, 'onShift': ON, 'pa': dict(maria, **{key + '||FC Bagger': 'Devon Hart'}), 'pairs': {'std||maria lopez': 'Devon Hart'}, 'op': op},
            {'foh': FOH, 'onShift': ON, 'pa': maria, 'op': op},
            {'foh': FOH, 'onShift': ON, 'pa': {}, 'pairs': {'std||maria lopez': 'Devon Hart'}, 'op': op},
            {'foh': FOH, 'onShift': ['Maria Lopez', 'Avery Brooks'], 'pa': maria, 'pairs': {'std||maria lopez': 'Devon Hart'}, 'op': op},
        ])
        self.assertEqual([json.loads(x) for x in r], [
            ['Devon Hart'],   # with Maria, no spot of his own
            [],               # he has his own spot: counted there
            [],               # nobody paired
            [],               # the new hire isn't placed, so there's no spot to be on
            []])              # the standing trainer isn't on this daypart
        board = js('setups-board.js')
        self.assertIn('shadowLo.forEach(n => placed.add(n))', board)            # off "Not placed yet"
        self.assertIn('slots.filter(held).length + sharing', board)            # in the daypart's count
        self.assertIn('shadowing.forEach(n => placedNames.add(lo(n)))', js('setup-fill.js'))   # Fill leaves them

    def test_day_picks_go_after_two_weeks_the_standing_one_stays(self):
        r = pair([{'foh': FOH, 'pairs': {'std||maria lopez': 'Devon Hart', 'foh||2026-11-01||maria lopez': 'Avery Brooks',
                                         'foh||2026-11-20||maria lopez': 'Avery Brooks'}, 'op': "pruneTrainPairs(); JSON.stringify(trainPairs)"}])
        self.assertEqual(json.loads(r[0]), {'std||maria lopez': 'Devon Hart', 'foh||2026-11-20||maria lopez': 'Avery Brooks'})

    def test_saved_with_set_ups_on_both_sides(self):
        self.assertIn('trainPairs', appmod.STATE_SECTIONS['setups'])
        self.assertIn('trainPairs', appmod.LEAD_ONLY_KEYS)   # Team Leads and up, enforced by the server
        self.assertIn("'trainPairs'", js('storage.js'))
        self.assertIn('nhPairSheetHtml(section, date, dpIndex, t.names[0])', js('setups-sheet.js'))
        self.assertIn('nhTrainerSheetHtml(section, date, dpIndex, t.names[0])', js('setups-sheet.js'))
        self.assertIn('nhTrainerFor(spot.side, date, spot.dpIndex, v.name)', js('right-now.js'))


# ----- Home: the new hires on today (Tim, Dec 2 2026) -----
HOME_RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const [file, casesJson] = process.argv.slice(1);
const out = JSON.parse(casesJson).map(c => {
  const ctx = {today: '2026-12-02', fohRoster: c.foh || {}, bohRoster: c.boh || {}, console,
    suDaysBetween: (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000),
    suDisplayName: n => n.split(' ')[0], teamHasLeft: n => n === 'Gone Away',
    parseShiftTimeToMinutes: t => { const m = /^(\d+):(\d+)([ap])/.exec(t || ''); return m ? (m[1] % 12 + (m[3] === 'p' ? 12 : 0)) * 60 + +m[2] : null; },
    rnRow: (n, text, es, go, tone) => ({n, text, es, go, tone}),
    escapeHtml: s => String(s), esText: en => 'ES:' + en, esSpan: () => ''};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
  vm.runInContext(`nhRecent = ${JSON.stringify(c.recent || null)}`, ctx);
  return ctx.nhHomeRow(c.sides || ['foh', 'boh'], !!c.bohOnly);
});
process.stdout.write(JSON.stringify(out));
"""


def home(cases):
    out = subprocess.run(['node', '-e', HOME_RUNNER, os.path.join(ROOT, 'static', 'js', 'new-hires.js'), json.dumps(cases)],
                         capture_output=True, text=True, check=True)
    rows = json.loads(out.stdout)
    for r in rows:
        if r:
            self_text = r['text']
            r['nbsp'] = '\u00a0' in self_text      # "Day 6" doesn't break across lines
            r['text'] = self_text.replace('\u00a0', ' ')
    return rows


class HomeLine(unittest.TestCase):
    """One line on a leader's Home: who on today's schedule is in their first
    60 days (or tagged In training), in shift order."""
    SIXTY = {'asOf': '2026-12-02', 'people': [{'name': 'Ana Ruiz', 'day': 6}],
             'recent': [{'name': 'Ana Ruiz', 'day': 6}, {'name': 'Ben Cole', 'day': 45}, {'name': 'Off Today', 'day': 10},
                        {'name': 'Gone Away', 'day': 3}]}
    FOH = {'2026-12-02': [{'name': 'Ben Cole', 'start': '2:00p', 'end': '9:00p'}, {'name': 'Ana Ruiz', 'start': '6:00a', 'end': '2:00p'},
                          {'name': 'Old Hand', 'start': '6:00a', 'end': '2:00p'}, {'name': 'Gone Away', 'start': '6:00a', 'end': '2:00p'}]}
    BOH = {'2026-12-02': [{'name': 'Cam Diaz', 'start': '10:00a', 'end': '4:00p', 'training': True}]}

    def test_who_is_on_today_in_their_first_60_days(self):
        r = home([{'foh': self.FOH, 'boh': self.BOH, 'recent': self.SIXTY}])[0]
        self.assertEqual(r['n'], '3')
        self.assertEqual(r['text'], 'new hires on today: Ana (Day 6), Cam, Ben (Day 45)')
        self.assertTrue(r['nbsp'])
        self.assertEqual(r['go'], 'newhires:foh')
        self.assertEqual(r['tone'], '')
        self.assertEqual(r['es'], '')

    def test_only_the_sides_the_card_covers_and_nothing_when_nobody_new(self):
        r = home([{'foh': self.FOH, 'boh': self.BOH, 'recent': self.SIXTY, 'sides': ['boh'], 'bohOnly': True},
                  {'foh': {'2026-12-02': [{'name': 'Old Hand', 'start': '6:00a', 'end': '2:00p'}]}, 'recent': self.SIXTY},
                  {'foh': self.FOH}])     # the list isn't in yet, nobody tagged
        self.assertEqual(r[0]['text'], 'new hire on today: Cam')
        self.assertEqual(r[0]['go'], 'newhires:boh')
        self.assertEqual(r[0]['es'], 'ES:New hires on today')
        self.assertIsNone(r[1])
        self.assertIsNone(r[2])

    def test_day_61_is_off_the_line_and_more_than_three_are_counted(self):
        late = {'asOf': '2026-12-01', 'people': [], 'recent': [{'name': 'Ben Cole', 'day': 60}]}    # day 61 today
        many = {'asOf': '2026-12-02', 'people': [], 'recent': [{'name': f'P{i} X', 'day': i + 1} for i in range(5)]}
        foh = {'2026-12-02': [{'name': f'P{i} X', 'start': f'{6 + i}:00a', 'end': '2:00p'} for i in range(5)]}
        r = home([{'foh': self.FOH, 'recent': late}, {'foh': foh, 'recent': many}])
        self.assertIsNone(r[0])
        self.assertEqual(r[1]['text'], 'new hires on today: P0 (Day 1), P1 (Day 2), P2 (Day 3) +2')

    def test_the_server_sends_the_first_60_beside_the_first_30(self):
        self.assertEqual(appmod.NEW_HIRE_HOME_DAYS, 60)
        import trainee_hours
        self.assertEqual(appmod.NEW_HIRE_HOME_DAYS, trainee_hours.TRAINEE_DAYS)
        profiles = dict(Endpoint.PROFILES, **{'old': {'name': 'Old Hand', 'hireDate': '2026-10-02'}})   # day 61
        client = appmod.app.test_client()
        with client.session_transaction() as s:
            s['user'] = {'name': 'Lee Park', 'role': 'lead'}
        ref = mock.Mock()
        ref.get.return_value = profiles
        with mock.patch.object(appmod.db, 'reference', return_value=ref), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-01'):
            body = client.get('/api/setups/newhires').get_json()
        self.assertEqual(body['people'], [{'name': 'Cam Diaz', 'day': 1}, {'name': 'Ana Ruiz', 'day': 6}])   # the tag stays 30
        self.assertEqual(body['recent'], [{'name': 'Cam Diaz', 'day': 1}, {'name': 'Ana Ruiz', 'day': 6}, {'name': 'Ben Cole', 'day': 31}])
        self.assertEqual(body['recentDays'], 60)
        self.assertNotIn('2026-11-26', json.dumps(body))

    def test_the_line_is_on_the_leaders_card_with_its_own_switch(self):
        rn = js('right-now.js')
        self.assertIn("const nh = typeof nhHomeRow === 'function' ? nhHomeRow(sides, sides.length === 1 && sides[0] === 'boh') : null;", rn)
        self.assertIn("if(/^newhires(:|$)/.test(g)) return 'newhires';", rn)
        self.assertIn("newhires: 'New hires on today'", rn)
        self.assertIn("'New hires on today': 'Nuevos hoy'", js('spanish.js'))
        self.assertIn("if(typeof hcAllowed === 'function' && hcAllowed()){ launchShowTab('newhires');", rn)
