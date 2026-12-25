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
import trainee_hours as th  # noqa: E402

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
                 {'name': 'Ben Cole', 'recent': RECENT, 'date': '2026-12-03'},    # day 31: still new (60 days since Dec 17 2026)
                 {'name': 'Ana Ruiz', 'recent': RECENT, 'date': '2026-11-20'},    # before they started
                 {'name': 'Ben Cole', 'recent': RECENT, 'date': '2027-01-02'}])   # day 61: not new any more
        self.assertEqual([x['nh'] for x in r], [{'day': 6}, {'day': 8}, {'day': 31}, None, None])
        self.assertIn('New · Day 6', r[0]['tag'])
        self.assertIn('Nuevo · Día 6', r[0]['tag'])

    def test_the_roster_s_in_training_tag_counts_on_its_own_day_and_side(self):
        foh = {'2026-12-01': [{'name': 'Cam Diaz', 'training': True}, {'name': 'Dee Fox'}]}
        r = run([{'name': 'Cam Diaz', 'foh': foh},
                 {'name': 'Dee Fox', 'foh': foh},
                 {'name': 'Cam Diaz', 'foh': foh, 'date': '2026-12-02'},
                 {'name': 'Cam Diaz', 'foh': foh, 'side': 'boh'},
                 # Tagged in training past their 60 days: the tag wins, as on Home.
                 {'name': 'Ben Cole', 'recent': RECENT, 'date': '2027-01-02', 'foh': {'2027-01-02': [{'name': 'Ben Cole', 'training': True}]}}])
        self.assertEqual([x['nh'] for x in r], [{'day': None}, None, None, None, {'day': None}])
        self.assertIn('>New<', r[0]['tag'].replace(' <es>', '<'))
        self.assertEqual(r[1]['tag'], '')

    def test_one_mark_a_short_name_and_off(self):
        # Dec 17 2026 (Tim: "address the disunity between profiles, new hires,
        # pin reports"): "Sam Ortiz" on the schedule is "Samuel Ortiz" on the
        # list; someone marked not in training wears no tag, the roster's included.
        recent = {'asOf': '2026-12-01', 'people': [{'name': 'Samuel Ortiz', 'day': 3}], 'off': ['Dee Fox']}
        foh = {'2026-12-01': [{'name': 'Dee Fox', 'training': True}]}
        r = run([{'name': 'Sam Ortiz', 'recent': recent}, {'name': 'Dee Fox', 'recent': recent, 'foh': foh},
                 {'name': 'Sam Ruiz', 'recent': recent}])
        self.assertEqual([x['nh'] for x in r], [{'day': 3}, None, None])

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

    def test_trainers_and_up_only(self):
        client = appmod.app.test_client()
        self.assertEqual(client.get('/api/setups/newhires').status_code, 403)
        with client.session_transaction() as s:
            s['user'] = {'name': 'Tess Abel', 'role': 'member'}
        self.assertEqual(client.get('/api/setups/newhires').status_code, 403)
        with client.session_transaction() as s:
            s['user'] = {'name': 'Lee Park', 'role': 'lead'}
        ref = mock.Mock()
        ref.get.return_value = self.PROFILES
        # The saved state not read yet: by hire date, the first 60 days (Dec 17 2026: one window).
        with mock.patch.object(appmod.db, 'reference', return_value=ref), \
             mock.patch.object(appmod, '_ensure_cache', return_value=False), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-01'):
            r = client.get('/api/setups/newhires')
        self.assertEqual(r.status_code, 200)
        body = r.get_json()
        self.assertEqual(body['people'], [{'name': 'Cam Diaz', 'day': 1}, {'name': 'Ana Ruiz', 'day': 6}, {'name': 'Ben Cole', 'day': 31}])
        text = json.dumps(body)
        for private in ('2026-11-26', '2009-02-02', 'private', 'Eli Gray'):
            self.assertNotIn(private, text)
        # A Trainer (Dec 24 2026: their trainee's day on Set Ups' view) has the names and days, never a plan.
        got = {'people': [{'name': 'Cam Diaz', 'day': 1}], 'off': [], 'plan': [{'name': 'Cam Diaz', 'weeks': ['OMD']}], 'firstWeeks': [{'name': 'Cam Diaz'}]}
        seen = {}
        for role in ('trainer', 'lead'):
            with client.session_transaction() as s:
                s['user'] = {'name': 'Lee Park', 'role': role}
            with mock.patch.object(appmod, '_training_now', return_value=got):
                seen[role] = client.get('/api/setups/newhires').get_json()
        self.assertEqual(seen['trainer']['people'], got['people'])
        self.assertEqual((seen['trainer']['plan'], seen['trainer']['firstWeeks']), ([], []))
        self.assertEqual((seen['lead']['plan'], seen['lead']['firstWeeks']), (got['plan'], got['firstWeeks']))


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
  // The standing trainer is off for now (Dec 17 2026); these cases check it
  // as it comes back with the switch on, unless a case says `standingOff`.
  const src = fs.readFileSync(file, 'utf8');
  vm.runInContext(c.standingOff ? src : src.replace('const NH_STANDING_SHOWN = false;', 'const NH_STANDING_SHOWN = true;'), ctx);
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

    def test_pairing_takes_the_trainer_off_a_spot_of_their_own(self):
        # Tim, Dec 19 2026: a trainer paired with a new hire on OMD and also
        # on Bagging confused the team; paired is their position, so their
        # own spot in the daypart is let go (a hand-off keeps the other name).
        pa = {'foh||2026-12-01||Lunch||OMD 1': 'Maria Lopez', 'foh||2026-12-01||Lunch||DT Bagger 1': 'Devon Hart',
              'foh||2026-12-01||Lunch||Drinks 1': 'Avery Brooks/Devon Hart', 'foh||2026-12-01||Lunch||Lead Captain': 'Devon Hart',
              'foh||2026-12-01||Dinner||FC Bagger': 'Devon Hart'}
        op = """suCurrentDaypart = () => ({dp: {name: 'Lunch'}}); suEvalKey = (s, d, n) => [s, d, n].join('||'); SU_LEAD_CAPTAIN = 'Lead Captain';
            const left = nhTakeOffOwnSpot('foh', '2026-12-01', 'Maria Lopez', 'Devon Hart'); JSON.stringify([left, posAssignments])"""
        left, after = json.loads(pair([{'foh': FOH, 'onShift': ON, 'pa': pa, 'op': op}])[0])
        self.assertEqual(left, 'DT Bagger 1')
        self.assertNotIn('foh||2026-12-01||Lunch||DT Bagger 1', after)
        self.assertEqual(after['foh||2026-12-01||Lunch||Drinks 1'], 'Avery Brooks')
        self.assertEqual(after['foh||2026-12-01||Lunch||OMD 1'], 'Maria Lopez')
        self.assertEqual(after['foh||2026-12-01||Lunch||Lead Captain'], 'Devon Hart')   # Lead Captain also works a spot
        self.assertEqual(after['foh||2026-12-01||Dinner||FC Bagger'], 'Devon Hart')     # another daypart is untouched
        src = js('new-hires.js')
        click = src[src.index('function nhPairClick('):]
        self.assertIn("nhTakeOffOwnSpot(currentPosSection, date, trainee, pick.dataset.nhPair)", click)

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

    def test_the_standing_trainer_is_off_for_now(self):
        # Tim, Dec 17 2026: "we probably don't need that functionality at all for the moment".
        self.assertIn('const NH_STANDING_SHOWN = false;', js('new-hires.js'))
        self.assertIs(th.STANDING_TRAINER, False)
        std = {'std||maria lopez': 'Devon Hart', 'foh||2026-12-01||maria lopez': 'Avery Brooks'}
        r = pair([
            {'standingOff': True, 'foh': FOH, 'onShift': ON, 'pairs': {'std||maria lopez': 'Devon Hart'}, 'op': WHO},
            {'standingOff': True, 'foh': FOH, 'onShift': ON, 'pairs': std, 'op': "pruneTrainPairs(); JSON.stringify(trainPairs)"},
            {'standingOff': True, 'foh': FOH, 'onShift': ON, 'roles': {'Devon Hart': 'Trainer'}, 'pairs': {'foh||2026-12-01||maria lopez': 'Devon Hart'},
             'op': "nhPairSheetHtml('foh', '2026-12-01', 0, 'Maria Lopez') + nhTrainerSheetHtml('foh', '2026-12-01', 0, 'Devon Hart')"},
        ])
        self.assertIn(r[0], (None, 'null'))   # never read
        self.assertEqual(json.loads(r[1]), {'foh||2026-12-01||maria lopez': 'Avery Brooks'})   # a left-over one is cleared
        self.assertNotIn('nh-pair-keep', r[2]); self.assertNotIn('data-nh-std', r[2]); self.assertNotIn('30 days', r[2])
        self.assertEqual(th.day_trainers(std, [['Maria Lopez', 'foh'], ['Devon Hart', 'foh']], '2026-12-02'), [])

    def test_a_paired_trainer_isnt_offered_for_another_spot(self):
        # Tim, Dec 17 2026: Leland, paired with Samuel, could still be placed on another spot.
        key = 'foh||2026-12-01||Lunch'
        maria = {key + '||iPOS 3': 'Maria Lopez'}
        op = "JSON.stringify(nhShadowingWho('foh', '2026-12-01', 0, 'foh||2026-12-01||Lunch'))"
        r = pair([
            {'foh': FOH, 'onShift': ON, 'pa': maria, 'pairs': {'foh||2026-12-01||maria lopez': 'Devon Hart'}, 'op': op},
            {'foh': FOH, 'onShift': ON, 'pa': dict(maria, **{key + '||FC Bagger': 'Devon Hart'}), 'pairs': {'foh||2026-12-01||maria lopez': 'Devon Hart'}, 'op': op},
        ])
        self.assertEqual(json.loads(r[0]), [{'name': 'Devon Hart', 'trainees': [{'name': 'Maria Lopez', 'slot': 'iPOS 3'}]}])
        self.assertEqual(json.loads(r[1]), [])
        picker = js('daypicker-and-positions.js')
        self.assertIn('eligible = eligible.filter(p => !trainingOf(p));', picker)   # off the list of free people
        self.assertIn('data-pos-train=', picker)                                      # under "Also on today's roster", asks first
        self.assertIn("p.training.trainees.forEach(t => nhPair(currentPosSection, date, t.name, ''))", picker)   # taking them ends today's pairing

    def test_day_picks_go_after_two_weeks_the_standing_one_stays(self):
        r = pair([{'foh': FOH, 'pairs': {'std||maria lopez': 'Devon Hart', 'foh||2026-11-01||maria lopez': 'Avery Brooks',
                                         'foh||2026-11-20||maria lopez': 'Avery Brooks'}, 'op': "pruneTrainPairs(); JSON.stringify(trainPairs)"}])
        self.assertEqual(json.loads(r[0]), {'std||maria lopez': 'Devon Hart', 'foh||2026-11-20||maria lopez': 'Avery Brooks'})

    def test_saved_with_set_ups_on_both_sides(self):
        self.assertIn('trainPairs', appmod.STATE_SECTIONS['setups'])
        self.assertIn('trainPairs', appmod.LEAD_ONLY_KEYS)   # Team Leads and up, enforced by the server
        self.assertIn("'trainPairs'", js('storage.js'))
        self.assertIn('nhPairSheetHtml(section, date, dpIndex, t.names[0], slot)', js('setups-sheet.js'))
        self.assertIn('nhTrainerSheetHtml(section, date, dpIndex, t.names[0])', js('setups-sheet.js'))
        self.assertIn('nhTrainerFor(spot.side, date, spot.dpIndex, v.name)', js('right-now.js'))


class TakenOff(unittest.TestCase):
    """Tim, Dec 21 2026: a team member paired with a trainee, taken off and
    added back on, was still paired with them."""
    L, D = 'foh||2026-12-01||Lunch||', 'foh||2026-12-01||Dinner||'
    KEY = 'foh||2026-12-01||maria lopez'
    PAIRS = {KEY: 'Devon Hart', 'foh||2026-12-02||maria lopez': 'Devon Hart', 'boh||2026-12-01||sam ortiz': 'Devon Hart'}
    SETUP = "SU_LEAD_CAPTAIN = 'Lead Captain'; suDaypartsFor = () => [{name: 'Lunch'}, {name: 'Dinner'}];"

    def go(self, pa, op, pairs=None):
        got = pair([{'standingOff': True, 'foh': FOH, 'onShift': ON, 'pa': pa, 'pairs': pairs or self.PAIRS,
                     'op': self.SETUP + op + """; JSON.stringify([trainPairs,
                        [0, 1].map(i => (nhTrainerFor('foh', '2026-12-01', i, 'Maria Lopez') || {}).name || null),
                        [0, 1].map(i => nhTraineesOf('foh', '2026-12-01', i, 'Devon Hart'))])"""}])[0]
        return json.loads(got)

    def test_off_the_roster_ends_the_days_pairings_either_way_round(self):
        for who in ('Devon Hart', 'Maria Lopez'):
            pairs, trainer, trainees = self.go({}, f"nhEndPairingsFor('foh', '2026-12-01', '{who}')")
            self.assertEqual(set(pairs), set(self.PAIRS) - {self.KEY})   # another day and the other side stand
            self.assertEqual((trainer, trainees), ([None, None], [[], []]))

    def test_off_the_spot_ends_it(self):
        for who in ('Devon Hart', 'Maria Lopez'):
            pairs, trainer, trainees = self.go({}, f"nhEndPairing('foh', '2026-12-01', 'Lunch', ['{who}'])")
            self.assertNotIn(self.KEY, pairs)
            self.assertEqual(trainees, [[], []])

    def test_only_that_daypart_while_the_new_hire_has_a_spot_in_another(self):
        pa = {self.D + 'OMD 1': 'Maria Lopez'}
        end = "nhEndPairing('foh', '2026-12-01', 'Lunch', ['Maria Lopez'])"
        pairs, trainer, trainees = self.go(pa, end)
        self.assertEqual(trainer, [None, 'Devon Hart'])
        self.assertEqual(trainees, [[], ['Maria Lopez']])
        self.assertEqual(pairs[self.KEY], 'Devon Hart')
        # The server reads the day's key alone: who trained whom that day stands.
        rows = [['Maria Lopez', 'foh'], ['Devon Hart', 'foh']]
        self.assertEqual(th.day_trainers(pairs, rows, '2026-12-01'), [['Maria Lopez', 'foh', 'Devon Hart']])
        # Paired again there, it counts again; "No trainer today" leaves nothing behind.
        self.assertEqual(self.go(pa, end + "; nhPair('foh', '2026-12-01', 'Maria Lopez', 'Devon Hart', 'Lunch')")[1], ['Devon Hart', 'Devon Hart'])
        off = self.go(pa, end + "; nhPair('foh', '2026-12-01', 'Maria Lopez', '')")[0]
        self.assertEqual([k for k in off if k.startswith(self.KEY)], [self.KEY])

    def test_a_move_keeps_it_and_so_does_giving_the_spot_to_the_new_hire(self):
        moved = self.go({self.L + 'iPOS 2': 'Devon Hart'}, "nhEndPairing('foh', '2026-12-01', 'Lunch', ['Devon Hart'])")
        self.assertEqual(moved[1][0], 'Devon Hart')
        given = self.go({self.L + 'OMD 1': 'Maria Lopez'}, "nhEndPairing('foh', '2026-12-01', 'Lunch', ['Devon Hart'], 'Maria Lopez')")
        self.assertEqual(given[1][0], 'Devon Hart')
        captain = self.go({self.L + 'Lead Captain': 'Devon Hart'}, "nhEndPairing('foh', '2026-12-01', 'Lunch', ['Devon Hart'])")
        self.assertEqual(captain[1][0], None)   # Lead Captain isn't a spot

    def test_every_way_off_ends_it(self):
        picker = js('daypicker-and-positions.js')
        off = picker[picker.index('window.removeFromRoster = '):]
        self.assertLess(off.index('nhEndPairingsFor(currentPosSection, dayName, name)'), off.index('await saveState()'))
        commit = picker[picker.index('window.commitPosAssignment = '):]
        self.assertLess(commit.index('nhEndPairing(currentPosSection, keyDate, keyDp, was, name)'), commit.index('saveState()'))
        self.assertIn('nhEndPairing(currentPosSection, date, dp.name, was)', js('setups-sheet.js'))   # Clear on the sheet
        self.assertIn("[outgoing], incoming)", js('setups-board.js'))                                  # Swap in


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
             mock.patch.object(appmod, '_ensure_cache', return_value=False), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-01'):
            body = client.get('/api/setups/newhires').get_json()
        # One window everywhere since Dec 17 2026: the tag is 60 days too.
        self.assertEqual(body['people'], [{'name': 'Cam Diaz', 'day': 1}, {'name': 'Ana Ruiz', 'day': 6}, {'name': 'Ben Cole', 'day': 31}])
        self.assertEqual(body['recent'], body['people'])
        self.assertEqual(body['recentDays'], 60)
        self.assertNotIn('2026-11-26', json.dumps(body))

    def test_the_line_is_on_the_leaders_card_with_its_own_switch(self):
        rn = js('right-now.js')
        self.assertIn("const nh = typeof nhHomeRow === 'function' ? nhHomeRow(sides, sides.length === 1 && sides[0] === 'boh') : null;", rn)
        self.assertIn("if(/^newhires(:|$)/.test(g)) return 'newhires';", rn)
        self.assertIn("newhires: 'New hires on today'", rn)
        self.assertIn("'New hires on today': 'Nuevos hoy'", js('spanish.js'))
        self.assertIn("if(typeof hcTalentFull === 'function' && hcTalentFull()){ launchShowTab('newhires');", rn)


# ----- The training plan on Set Ups (Tim, Dec 3 2026) -----
PLAN_RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const [file, casesJson] = process.argv.slice(1);
const ctx = {today: '2026-12-08', fohRoster: {}, bohRoster: {}, console,
  suDaysBetween: (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000),
  peaPositionsForSlot: (sec, slot) => sec === 'foh' ? [[/omd/i, 'OMD'], [/host/i, 'Host'], [/drinks?\s*2\b/i, 'Drinks 2']].filter(r => r[0].test(slot)).map(r => r[1])
                                                    : [[/primar/i, 'Primary'], [/machines/i, 'Machines']].filter(r => r[0].test(slot)).map(r => r[1]),
  escapeHtml: s => String(s), esText: en => 'ES:' + en, esSpan: t => t ? `<es>${t}</es>` : ''};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(file, 'utf8'), ctx);
const out = JSON.parse(casesJson).map(c => {
  vm.runInContext(`nhRecent = ${JSON.stringify(c.recent || null)}`, ctx);
  return ctx.nhPlanTagHtml(c.side || 'foh', c.date || '2026-12-08', c.name, c.slot, c.where);
});
process.stdout.write(JSON.stringify(out));
"""


def plan_tags(cases):
    out = subprocess.run(['node', '-e', PLAN_RUNNER, os.path.join(ROOT, 'static', 'js', 'new-hires.js'), json.dumps(cases)],
                         capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


class PlanOnSetUps(unittest.TestCase):
    """A lead placing a new hire sees their week's planned position; a row
    says so only when they sit somewhere else. Nothing moves by itself."""
    PLAN = {'asOf': '2026-12-08', 'people': [], 'recent': [], 'plan': [
        {'name': 'Alex Hart', 'side': 'foh', 'weeks': [{'week': 2, 'position': 'OMD', 'from': '2026-12-07'},
                                                       {'week': 3, 'position': 'Host', 'from': '2026-12-14'},
                                                       {'week': 7, 'position': 'Strengthen weakest', 'from': '2027-01-11'}]},
        {'name': 'Bo Lin', 'side': 'boh', 'weeks': [{'week': 1, 'position': 'Primary', 'from': '2026-12-07'}]}]}

    def test_the_picker_always_says_the_plan_and_marks_the_spot_that_is_it(self):
        r = plan_tags([{'name': 'Alex Hart', 'slot': 'OMD 1', 'where': 'pick', 'recent': self.PLAN},
                       {'name': 'Alexander Hart', 'slot': 'Host 1', 'where': 'pick', 'recent': self.PLAN},     # the schedule's spelling
                       {'name': 'Old Hand', 'slot': 'OMD 1', 'where': 'pick', 'recent': self.PLAN},
                       {'name': 'Alex Hart', 'slot': 'OMD 1', 'where': 'pick'}])                               # the list isn't in
        self.assertIn('class="su-row-plan is-fit"', r[0])
        self.assertIn('Plan: OMD', r[0])
        self.assertIn('Training plan, week 2: OMD', r[0])
        self.assertIn('class="su-row-plan"', r[1])
        self.assertIn('Plan: OMD', r[1])
        self.assertEqual(r[2:], ['', ''])

    def test_a_row_speaks_only_when_they_are_off_their_plan(self):
        r = plan_tags([{'name': 'Alex Hart', 'slot': 'OMD 2', 'where': 'row', 'recent': self.PLAN},
                       {'name': 'Alex Hart', 'slot': 'Drinks 2', 'where': 'row', 'recent': self.PLAN},
                       {'name': 'Bo Lin', 'slot': 'Primary/Machines', 'side': 'boh', 'where': 'row', 'recent': self.PLAN},
                       {'name': 'Bo Lin', 'slot': 'OMD 1', 'side': 'foh', 'where': 'row', 'recent': self.PLAN}])   # the other side of the house
        self.assertEqual(r[0], '')
        self.assertIn('class="su-row-plan is-off"', r[1])
        self.assertIn('Plan: OMD', r[1])
        self.assertEqual(r[2], '')
        self.assertIn('Plan: Primary', r[3])

    def test_the_week_follows_the_day_shown_and_the_flex_week_fits_any_spot(self):
        r = plan_tags([{'name': 'Alex Hart', 'slot': 'OMD 1', 'where': 'row', 'date': '2026-12-15', 'recent': self.PLAN},   # week 3: Host
                       {'name': 'Alex Hart', 'slot': 'Host 1', 'where': 'pick', 'date': '2026-12-20', 'recent': self.PLAN},  # Sunday, still week 3
                       {'name': 'Alex Hart', 'slot': 'OMD 1', 'where': 'pick', 'date': '2026-12-22', 'recent': self.PLAN},   # no week planned
                       {'name': 'Alex Hart', 'slot': 'Drinks 2', 'where': 'row', 'date': '2027-01-12', 'recent': self.PLAN},
                       {'name': 'Alex Hart', 'slot': 'Drinks 2', 'where': 'pick', 'date': '2027-01-12', 'recent': self.PLAN}])
        self.assertIn('Plan: Host', r[0])
        self.assertIn('is-fit', r[1])
        self.assertEqual(r[2], '')
        self.assertEqual(r[3], '')
        self.assertIn('Plan: Strengthen weakest', r[4])

    def test_the_server_hands_leads_names_weeks_and_positions_only(self):
        import trainee_hours
        people = [{'name': 'Alex Hart', 'side': 'foh', 'minutes': 600, 'day': 9,
                   'plan': [{'week': 1, 'position': 'Host', 'from': '2026-11-30', 'to': '2026-12-05', 'status': 'done', 'pea': {'avg': 2.9}},
                            {'week': 2, 'position': 'OMD', 'from': '2026-12-07', 'to': '2026-12-12', 'status': 'now', 'shifts': 1}]},
                  {'name': 'Done Now', 'side': 'boh', 'plan': [{'week': 1, 'position': 'Prep', 'from': '2026-11-23', 'to': '2026-11-28'}]}]
        self.assertEqual(trainee_hours.plans_ahead(people, '2026-12-08'),
                         [{'name': 'Alex Hart', 'side': 'foh', 'weeks': [{'week': 2, 'position': 'OMD', 'from': '2026-12-07'}]}])
        # Sunday still belongs to the week that began on Monday.
        self.assertEqual(len(trainee_hours.plans_ahead(people, '2026-12-06')[0]['weeks']), 2)
        self.assertEqual(trainee_hours.plans_ahead(None, '2026-12-08'), [])

    def test_the_endpoint_carries_the_plan_and_survives_without_it(self):
        client = appmod.app.test_client()
        with client.session_transaction() as s:
            s['user'] = {'name': 'Lee Park', 'role': 'lead'}
        ref = mock.Mock()
        ref.get.return_value = Endpoint.PROFILES
        rosters = {'foh': {'2026-12-01': [{'name': 'Ana Ruiz', 'start': '6:00a', 'end': '2:00p'}]}, 'boh': {}}
        with mock.patch.object(appmod.db, 'reference', return_value=ref), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-01'), \
             mock.patch.object(appmod, '_ensure_cache', return_value=True), \
             mock.patch.object(appmod, '_trainee_hours_live', return_value=({}, rosters, {})), \
             mock.patch.object(appmod, '_trainee_hours_kept', return_value={}), \
             mock.patch.object(appmod, '_trainee_plans', return_value={'ana-ruiz': {'name': 'Ana Ruiz', 'side': 'foh', 'weeks': ['Host', 'OMD']}}):
            body = client.get('/api/setups/newhires').get_json()
        ana = next(p for p in body['plan'] if p['name'] == 'Ana Ruiz')
        self.assertEqual(ana['side'], 'foh')
        self.assertEqual([(w['week'], w['position'], w['from']) for w in ana['weeks']], [(1, 'Host', '2026-11-30'), (2, 'OMD', '2026-12-07')])    # hired Thu Nov 26, first shift Tue Dec 1: Week 1 is Dec 1's week (plan_start)
        self.assertNotIn('2026-11-26', json.dumps(body))      # never the hire date
        with mock.patch.object(appmod.db, 'reference', return_value=ref), \
             mock.patch.object(appmod, '_turnover_today', return_value='2026-12-01'), \
             mock.patch.object(appmod, '_ensure_cache', side_effect=RuntimeError('down')):
            body = client.get('/api/setups/newhires').get_json()
        self.assertEqual(body['plan'], [])
        self.assertEqual(len(body['people']), 3)      # by hire date, the first 60 days

    def test_it_is_on_the_row_the_sheet_and_the_picker(self):
        self.assertIn("nhPlanTagHtml(section, date, first, slot, 'row')", js('setups-board.js'))
        sheet = js('setups-sheet.js')
        self.assertIn("${t.planTag || ''}", sheet)
        self.assertIn("nhPlanTagHtml(section, date, n, t.slot, 'pick')", sheet)
        self.assertIn("p.name, currentPosName, 'pick')", js('daypicker-and-positions.js'))
        self.assertIn("'Plan': 'Plan'", js('spanish.js'))


FIRST_WEEKS = [{'name': 'Maria Lopez', 'weeks': [{'side': 'foh', 'position': 'iPOS', 'until': '2026-12-06'},
                                                  {'side': 'foh', 'position': 'Bagging', 'until': '2026-12-13'}]}]
PEA_RULES = "peaPositionsForSlot = (s, slot) => /zone/i.test(slot) ? [] : /ipos/i.test(slot) ? ['iPOS'] : /bagger/i.test(slot) ? ['Bagging'] : [];"


class TrainerOnlyTheFirstWeek(unittest.TestCase):
    """Tim, Dec 18 2026: "once an in training team member moves past their
    first week of training in a position they no longer need to be assigned
    a trainer for that position"."""

    def run_on(self, date, slot, op):
        key = f'foh||{date}||Lunch'
        foh = {date: [{'name': 'Maria Lopez', 'training': True}, {'name': 'Devon Hart'}, {'name': 'Avery Brooks'}]}
        recent = {'asOf': date, 'people': [], 'recent': [], 'off': [], 'plan': [], 'firstWeeks': FIRST_WEEKS}
        return pair([{'foh': foh, 'onShift': ON, 'editor': True, 'roles': {'Devon Hart': 'Trainer'},
                      'pa': {f'{key}||{slot}': 'Maria Lopez'}, 'standingOff': True,
                      'op': PEA_RULES + f"nhRecent = {json.dumps(recent)};" + op.replace('KEY', key).replace('DATE', date).replace('SLOT', slot)}])[0]

    def test_the_row_stops_asking_once_the_week_is_over(self):
        note = "nhPairNoteHtml('foh', 'DATE', 0, 'KEY', ['Maria Lopez'])"
        self.assertIn('Pair a trainer', self.run_on('2026-12-06', 'iPOS 3', note))     # the Sunday ending it: still asked
        self.assertEqual(self.run_on('2026-12-07', 'iPOS 3', note), '')                # past it on iPOS
        self.assertIn('Pair a trainer', self.run_on('2026-12-07', 'FC Bagger', note))   # Bagging's first week still running
        self.assertIn('Pair a trainer', self.run_on('2026-12-07', 'Host', note))        # never worked Host: asked

    def test_the_sheet_folds_the_trainers_behind_one_line(self):
        sheet = "nhPairSheetHtml('foh', 'DATE', 0, 'Maria Lopez', 'SLOT')"
        past = self.run_on('2026-12-07', 'iPOS 3', sheet)
        self.assertIn('Past their first week on iPOS. No trainer needed.', past)
        self.assertIn('Pair a trainer anyway', past)
        self.assertIn('data-nh-pair="Devon Hart"', past)        # still a tap away
        self.assertNotIn('Past their first week', self.run_on('2026-12-05', 'iPOS 3', sheet))

    def test_a_trainer_picked_anyway_still_pairs(self):
        r = self.run_on('2026-12-07', 'iPOS 3', "nhPair('foh', 'DATE', 'Maria Lopez', 'Devon Hart'); JSON.stringify(nhTrainerFor('foh', 'DATE', 0, 'Maria Lopez'))")
        self.assertEqual(json.loads(r)['name'], 'Devon Hart')

    def test_the_server_sends_when_each_first_week_ends(self):
        days = [{'date': '2026-12-02', 'positions': [{'side': 'foh', 'position': 'iPOS'}]},
                {'date': '2026-12-04', 'positions': [{'side': 'foh', 'position': 'OMD'}, {'side': 'foh', 'position': th.NOT_PLACED}]},
                {'date': '2026-12-09', 'positions': [{'side': 'foh', 'position': 'Drinks 1/3'}]}]
        weeks = [{'position': 'iPOS', 'from': '2026-11-30', 'flex': False},
                 {'position': 'Drinks 1/3', 'from': '2026-12-07', 'flex': False},
                 {'position': 'OMD', 'from': '2026-12-14', 'flex': False},       # worked once before its week
                 {'position': th.WEAKEST, 'from': '2026-12-21', 'flex': True}]
        got = {w['position']: w['until'] for w in th.first_weeks('foh', days, weeks)}
        self.assertEqual(got, {'iPOS': '2026-12-06', 'Drinks 1/3': '2026-12-13', 'OMD': '2026-12-20'})
