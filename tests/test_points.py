"""Admin → Points (TIM-70 phase 1; Directors → Points until Dec 12 2026): the punch report in, attendance
events out, a leader's call on the ones that need it, and the quarter's
scoreboard. The scoring is the artifact's own engine (points-engine.js).

Run: python3 -m unittest discover tests   (needs Node.js; skipped without it)
"""
import json
import os
import re
import shutil
import subprocess
import unittest

import app as appmod

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNNER = os.path.join(ROOT, 'tests', 'points_runner.js')
NODE = shutil.which('node')

with open(os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html'), encoding='utf-8') as f:
    PAGE = f.read()


def run(op):
    out = subprocess.run([NODE, RUNNER], input=json.dumps({'cases': [{'op': op}]}), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)[0]


class Data(unittest.TestCase):
    def test_points_are_private_and_manager_only(self):
        self.assertIn('points', appmod.PRIVATE_SECTIONS)
        for key in ('pointsRecords', 'pointsUploads', 'pointsSettings', 'pointsTeam', 'pointsMemos'):
            self.assertEqual(appmod.SECTION_OF_KEY[key], 'points')
            self.assertIn(key, appmod.MANAGER_ONLY_KEYS)

    def test_page_loads_engine_before_points(self):
        self.assertLess(PAGE.index('/static/js/points-engine.js'), PAGE.index('/static/js/points.js'))
        self.assertLess(PAGE.index('/static/js/directors.js'), PAGE.index('/static/js/points.js'))


@unittest.skipUnless(NODE, 'Node.js not installed')
class Report(unittest.TestCase):
    def test_report_read(self):
        got = run("c => { const p = APS.parseReport(REPORT); return {range: p.range, runDate: p.runDate, location: p.location, n: p.shifts.length}; }")
        self.assertEqual(got, {'range': ['2026-10-05', '2026-10-11'], 'runDate': '2026-10-12', 'location': 'Chick-fil-A Buda (04066)', 'n': 6})

    def test_prepare(self):
        got = run("c => ptPrepare(APS.parseReport(REPORT))")
        # Maya: tardy (8 min) and a 40-minute break; Ana: no punches (review);
        # Ben: worked with nothing scheduled (review). The Sept 30 shift is
        # before the quarter; Aurora is a leader, not scored.
        self.assertEqual(got['byType'], {'tardy': 1, 'latebreak': 1, 'absence': 1, 'unscheduled': 1})
        self.assertEqual(got['skipped'], ['Aurora Diaz'])
        self.assertEqual(got['dup'], 0)
        self.assertEqual(got['coversTo'], '2026-10-08')
        self.assertEqual({e['type']: e['status'] for e in got['fresh']},
                         {'tardy': 'confirmed', 'latebreak': 'confirmed', 'absence': 'review', 'unscheduled': 'review'})

    def test_buda_only(self):
        got = run("""c => [ptIsOtherStore(APS.parseReport(REPORT)), ptIsOtherStore({location: 'Chick-fil-A West Buda (05508)'}), ptIsOtherStore({location: null})]""")
        self.assertEqual(got, [False, True, False])

    def test_overlapping_report_adds_nothing_twice(self):
        got = run("""c => { const p = APS.parseReport(REPORT);
          const first = ptCommit(ptPrepare(p), 'a.pdf'); const again = ptPrepare(p);
          return {first, fresh: again.fresh.length, dup: again.dup, uploads: pointsUploads.map(u => [u.file, u.added, u.quarter, u.by])}; }""")
        self.assertEqual(got, {'first': 4, 'fresh': 0, 'dup': 4, 'uploads': [['a.pdf', 4, '2026-Q4', 'TL']]})

    def test_review_and_scores(self):
        got = run("""c => { ptCommit(ptPrepare(APS.parseReport(REPORT)), 'a.pdf');
          const before = ptReviewItems().map(e => e.type);
          const ana = ptReviewItems().find(e => e.tm === 'ruiz-ana'), ben = ptReviewItems().find(e => e.tm === 'cole-ben');
          const ok = [ptResolve(ana.tm, ana.id, 'ncns'), ptResolve(ben.tm, ben.id, 'pickup'), ptResolve(ana.tm, ana.id, 'timeoff'), ptResolve('x', 'y', 'ncns')];
          const sc = ptScored();
          return {before, ok, after: ptReviewItems().length, totals: Object.fromEntries(Object.entries(sc).map(([k, v]) => [k, v.score.total])),
                  ana: pointsRecords['2026-Q4']['ruiz-ana'].events[0].detail}; }""")
        self.assertEqual(got['before'], ['absence', 'unscheduled'])
        # A call made once can't be made again from an old screen.
        self.assertEqual(got['ok'], [True, True, False, False])
        self.assertEqual(got['after'], 0)
        # Maya 5 + 5; Ana no-call/no-show 50; Ben's credit can't take him below 0.
        self.assertEqual(got['totals'], {'torres-maya': 10, 'ruiz-ana': 50, 'cole-ben': 0})
        self.assertEqual(got['ana'], 'No-call/no-show for the 5:00 PM shift')

    def test_dismiss(self):
        got = run("""c => { ptCommit(ptPrepare(APS.parseReport(REPORT)), 'a.pdf');
          const ana = ptReviewItems().find(e => e.tm === 'ruiz-ana'); ptResolve(ana.tm, ana.id, 'dismiss');
          return [pointsRecords['2026-Q4']['ruiz-ana'].events[0].status, ptScored()['ruiz-ana'].score.total]; }""")
        self.assertEqual(got, ['dismissed', 0])

    def test_leader_listed_later_drops_off_the_board(self):
        got = run("""c => { ptCommit(ptPrepare(APS.parseReport(REPORT)), 'a.pdf');
          leaderListed = n => /aurora|maya/i.test(n); return Object.keys(ptScored()).sort(); }""")
        self.assertEqual(got, ['cole-ben', 'ruiz-ana'])

    def test_board_and_detail(self):
        got = run("""c => { ptCommit(ptPrepare(APS.parseReport(REPORT)), 'a.pdf');
          pointsRecords['2026-Q4']['x-y'] = {tm: 'x-y', tmName: '<b>Evil</b>, Name', events: [{id: 'z', date: '2026-10-09', type: 'uniform', status: 'confirmed', detail: '<i>x</i>'}]};
          ptPane = 'everyone'; const board = ptBoardHtml(); ptPane = 'todo'; const todo = ptBoardHtml();
          ptDetail = 'torres-maya'; const detail = ptBoardHtml(); ptDetail = 'ruiz-ana'; const call = ptBoardHtml();
          return {board, todo, detail, call, head: ptHeadHtml()}; }""")
        board = got['board']
        self.assertLess(board.index('Maya Torres'), board.index('Name &lt;b&gt;Evil&lt;/b&gt;'))
        self.assertNotIn('<b>Evil</b>', board)
        self.assertIn('Find someone', board)
        self.assertIn('To do · 4', got['todo'])
        self.assertIn('Decide 1 missed shift', got['todo'])
        self.assertIn('Late from break #2', got['detail'])
        self.assertIn('+5', got['detail'])
        self.assertIn('To do, in order', got['call'])
        self.assertIn('aria-label="No-call/no-show (+50)"', got['call'])
        self.assertIn('</svg>Admin</button>', got['head'])
    def test_upload_preview(self):
        got = run("""c => { ptPending = Object.assign(ptPrepare(APS.parseReport(REPORT)), {file: 'Actual <x>.pdf'}); ptPane = 'upload'; return ptBodyHtml(); }""")
        self.assertIn('Add 4 events', got)
        self.assertIn('Actual &lt;x&gt;.pdf', got)
        self.assertIn('Not scored (on the leader list): Aurora Diaz', got)



@unittest.skipUnless(NODE, 'Node.js not installed')
class Messages(unittest.TestCase):
    def test_one_card_per_person_since_their_last_message(self):
        got = run("""c => { setup(); const cards = ptMessageCards();
          const before = cards.map(x => [x.tm, x.total, x.ids.length, x.lang]);
          const maya = cards.find(x => x.tm === 'torres-maya');
          const sent = [ptMarkSent('torres-maya', maya.ids, 'Hi Maya'), ptMarkSent('torres-maya', maya.ids, 'again')];
          return {before, text: maya.text, sent, after: ptMessageCards().map(x => x.tm), kept: pointsRecords['2026-Q4']['torres-maya'].messages}; }""")
        self.assertEqual(got['before'], [['ruiz-ana', 50, 1, 'en'], ['torres-maya', 10, 2, 'en'], ['cole-ben', 0, 1, 'en']])
        self.assertIn('Maya', got['text'])
        self.assertIn('Chick-fil-A Buda Leadership', got['text'])
        self.assertEqual(got['sent'], [True, False])
        self.assertEqual(got['after'], ['ruiz-ana', 'cole-ben'])
        self.assertEqual(len(got['kept']), 1)
        self.assertEqual(got['kept'][0]['text'], 'Hi Maya')

    def test_spanish_per_person(self):
        got = run("""c => { setup(); const en = ptMessageCards().find(x => x.tm === 'ruiz-ana').text; ptSetLang('ruiz-ana', 'es');
          const es = ptMessageCards().find(x => x.tm === 'ruiz-ana'); return {en, es: es.text, lang: es.lang, other: ptMessageCards().find(x => x.tm === 'torres-maya').lang}; }""")
        self.assertNotEqual(got['en'], got['es'])
        self.assertEqual(got['lang'], 'es')
        self.assertEqual(got['other'], 'en')
        self.assertIn('no llamaste ni te presentaste', got['es'])

    def test_remove_an_event(self):
        got = run("""c => { setup(); const ev = pointsRecords['2026-Q4']['torres-maya'].events.find(e => e.type === 'tardy');
          return [ptRemoveEvent('torres-maya', ev.id, ''), ptRemoveEvent('torres-maya', ev.id, 'Clock was down'), ptRemoveEvent('torres-maya', ev.id, 'again'),
                  ptScored()['torres-maya'].score.total, ev.status, ev.removedWhy, ev.removedBy, ev.removedPts]; }""")
        # A reason is needed; once removed it can't be removed again. The late
        # break is now the first punctuality event: 5 points.
        self.assertEqual(got, [False, True, False, 5, 'removed', 'Clock was down', 'Paige Holloway', 5])

    def test_doctors_note(self):
        got = run("""c => { ptCommit(ptPrepare(APS.parseReport(REPORT)), 'a.pdf');
          const ana = ptReviewItems().find(e => e.tm === 'ruiz-ana'); ptResolve(ana.tm, ana.id, 'callout_lt24_note');
          const ev = pointsRecords['2026-Q4']['ruiz-ana'].events[0]; const promised = [ev.type, ev.notePending, ptScored()['ruiz-ana'].score.total, ev.detail];
          ptMarkSent('ruiz-ana', [ev.id], 'x');
          const got = ptNoteReceived('ruiz-ana', ev.id);
          return {promised, got, after: [ev.type, ev.notePending, ptScored()['ruiz-ana'].score.total], waiting: ptMessageCards().some(x => x.tm === 'ruiz-ana'), again: ptNoteReceived('ruiz-ana', ev.id)}; }""")
        self.assertEqual(got['promised'][:3], ['callout_lt24', True, 25])
        self.assertIn('doctor’s note promised', got['promised'][3])
        self.assertEqual(got['after'], ['callout_doc', False, 10])
        self.assertTrue(got['waiting'])   # the thank-you message
        self.assertEqual((got['got'], got['again']), (True, False))

    def test_messages_view(self):
        got = run("""c => { setup(); pointsRecords['2026-Q4']['ruiz-ana'].tmName = 'Ruiz, <b>Ana</b>'; ptPane = 'todo';
          const list = ptBoardHtml(); ptDetail = 'torres-maya'; return {list, html: ptBoardHtml()}; }""")
        self.assertIn('Copy message', got['html'])
        self.assertIn('/ 1000', got['html'])
        self.assertIn('Send message', got['list'])
        self.assertNotIn('<b>Ana</b>', got['list'])
        self.assertIn('To do · 3', got['list'])

@unittest.skipUnless(NODE, 'Node.js not installed')
class TasksAndMemos(unittest.TestCase):
    def test_tasks_owed_and_assigned(self):
        got = run("""c => { setup(); const t0 = ptTasks().map(t => [t.tm, t.at, t.leader]);
          const word0 = ptNextWord(ptStepsOf('ruiz-ana'));
          ptAssign('ruiz-ana', 50, 'Kianna Ramos');
          return {t0, t1: ptTasks().map(t => [t.at, t.leader]), leaders: ptLeaders(), word0, steps: ptStepsOf('ruiz-ana').map(x => x.kind)}; }""")
        # 50 points reaches 20, 30 and 50; most serious first.
        self.assertEqual(got['t0'], [['ruiz-ana', 50, ''], ['ruiz-ana', 30, ''], ['ruiz-ana', 20, '']])
        self.assertEqual(got['t1'], [[50, 'Kianna Ramos'], [30, ''], [20, '']])
        self.assertEqual(got['leaders'], ['Timothy Lane', 'Kianna Ramos'])
        self.assertEqual(got['word0'], {'tone': 'is-amber', 'text': 'Write-up at 50: who has it?'})
        # A person's steps go in order: the talks owed, then their message.
        self.assertEqual(got['steps'][-1], 'message')
    def test_to_do_reads_the_lists_once(self):
        # Tim, Dec 15 2026: Needs you was the slowest page; To do worked out
        # every list again for every person. Its steps match a person's own.
        got = run("""c => { setup(); ptAssign('ruiz-ana', 50, 'Kianna Ramos');
          let calls = 0; const real = ptTasks; ptTasks = sc => { calls++; return real(sc); };
          const todo = ptTodoList(); const n = calls; ptTasks = real;
          const own = todo.map(x => JSON.stringify(ptStepsOf(x.tm).map(s => s.kind)));
          const listed = todo.map(x => JSON.stringify((x.steps || ptStepsOf(x.tm)).map(s => s.kind)));
          return {n, people: todo.length, same: JSON.stringify(own) === JSON.stringify(listed)}; }""")
        self.assertGreater(got['people'], 0)
        self.assertLessEqual(got['n'], 1)
        self.assertTrue(got['same'])
    def test_memo_closes_its_task(self):
        got = run("""c => { setup(); ptAssign('ruiz-ana', 20, 'Kianna Ramos'); ptOpenMemo('ruiz-ana', 20);
          const prefilled = Object.assign({}, ptMemoDraft.fields);
          ptMemoDraft.fields.leader = ''; const e1 = ptSaveMemo();
          ptMemoDraft.fields.leader = 'Kianna Ramos'; const e2 = ptSaveMemo();
          Object.assign(ptMemoDraft.fields, {notes: 'Talked about <the> schedule', ack: 'signed', date: '2026-10-12'}); const e3 = ptSaveMemo();
          const id = 'ruiz-ana__2026-Q4__20', m = pointsMemos[id];
          return {prefilled, errs: [e1, e2, e3], draft: ptMemoDraft, tasks: ptTasks().map(t => t.at), ack: pointsRecords['2026-Q4']['ruiz-ana'].acks[20],
                  memo: {title: m.title, total: m.total, leader: m.leader, n: m.events.length}, doc: ptMemoDoc(m), list: ptMemosHtml()}; }""")
        self.assertEqual(got['prefilled']['leader'], 'Kianna Ramos')
        self.assertIn('clocked in at the scheduled minute', got['prefilled']['plan'])
        self.assertEqual(got['errs'], ['Pick the leader who held the conversation.', 'Add a few lines about what was discussed.', ''])
        self.assertIsNone(got['draft'])
        self.assertEqual(got['tasks'], [50, 30])
        self.assertEqual(got['ack']['memo'], 'ruiz-ana__2026-Q4__20')
        self.assertEqual(got['memo'], {'title': 'Leader Conversation Record', 'total': 50, 'leader': 'Kianna Ramos', 'n': 1})
        self.assertIn('Talked about &lt;the&gt; schedule', got['doc'])
        self.assertIn('Team member signed', got['doc'])
        self.assertIn('Chick-fil-A Buda #04066', got['doc'])
        self.assertNotIn('West', got['doc'])
        self.assertIn('Download for HR', got['list'])

    def test_editing_a_memo_keeps_it_closed(self):
        got = run("""c => { setup(); ptOpenMemo('ruiz-ana', 50); Object.assign(ptMemoDraft.fields, {leader: 'Timothy Lane', notes: 'First'}); ptSaveMemo();
          const id = 'ruiz-ana__2026-Q4__50', created = pointsMemos[id].createdAt;
          ptOpenMemo('ruiz-ana', 50, id); const existing = ptMemoDraft.existing; ptMemoDraft.fields.notes = 'Second'; ptSaveMemo();
          return [existing, pointsMemos[id].notes, pointsMemos[id].createdAt === created, ptTasks().map(t => t.at)]; }""")
        self.assertEqual(got, [True, 'Second', True, [30, 20]])

    def test_suspension_dates_on_step_75(self):
        got = run("""c => { setup(); const r = pointsRecords['2026-Q4']['ruiz-ana']; r.events.push({id: 'v', date: '2026-10-09', type: 'insubord', status: 'confirmed', detail: ''});
          ptOpenMemo('ruiz-ana', 75); const form = ptMemoFormHtml();
          Object.assign(ptMemoDraft.fields, {leader: 'Timothy Lane', notes: 'x', susStart: '2026-10-20', susEnd: '2026-10-26'}); ptSaveMemo();
          return [form.includes('Suspension start'), pointsMemos['ruiz-ana__2026-Q4__75'].susStart, ptMemoDoc(pointsMemos['ruiz-ana__2026-Q4__75']).includes('Suspension: 2026-10-20 to 2026-10-26')]; }""")
        self.assertEqual(got, [True, '2026-10-20', True])

    def test_history_download(self):
        got = run("""c => { setup(); const m = ptMessageCards().find(x => x.tm === 'torres-maya'); ptMarkSent('torres-maya', m.ids, 'Hi <Maya>');
          ptDetail = 'torres-maya'; return {doc: ptHistoryDoc('torres-maya'), detail: ptBoardHtml()}; }""")
        self.assertIn('Accountability Points — Maya Torres', got['doc'])
        self.assertIn('Late from break #2', got['doc'])
        self.assertIn('Hi &lt;Maya&gt;', got['doc'])
        self.assertIn('Download history', got['detail'])
        self.assertIn('messaged', got['detail'])


@unittest.skipUnless(NODE, 'Node.js not installed')
class AddPointsAndSettings(unittest.TestCase):
    def test_add_points_by_hand(self):
        got = run("""c => { setup();
          const errs = [ptAddPoints('', '2026-10-12', 'uniform'), ptAddPoints('Maya Torres', 'x', 'uniform'), ptAddPoints('Maya Torres', '2026-10-12', 'tardy'), ptAddPoints('Aurora Diaz', '2026-10-12', 'uniform')];
          const ok = [ptAddPoints('Maya Torres', '2026-10-12', 'uniform', 'No hat'), ptAddPoints('Jo Ann Smith', '2026-10-12', 'theft'), ptAddPoints('Cole, Ben', '2026-10-12', 'aboveb')];
          const r = pointsRecords['2026-Q4']; const maya = r['torres-maya'].events.slice(-1)[0];
          return {errs, ok, maya: [maya.type, maya.note, maya.source, maya.by], jo: r['ann-smith-jo'] && r['ann-smith-jo'].tmName, theft: r['ann-smith-jo'].events[0].detail,
                  totals: Object.fromEntries(Object.entries(ptScored()).map(([k, v]) => [k, v.score.total])), waiting: ptMessageCards().some(x => x.tm === 'torres-maya')}; }""")
        self.assertEqual(got['errs'][:3], ['Pick a team member and a date.', 'Pick a team member and a date.', 'Pick what happened.'])
        self.assertIn('isn’t scored', got['errs'][3])
        self.assertEqual(got['ok'], ['', '', ''])
        # A known name either way round finds the record; a new one is turned round like the report.
        self.assertEqual(got['maya'], ['uniform', 'No hat', 'manual', 'TL'])
        self.assertEqual(got['jo'], 'Ann Smith, Jo')
        self.assertIn('send home immediately and message HR', got['theft'])
        self.assertEqual(got['totals']['torres-maya'], 15)
        self.assertEqual(got['totals']['cole-ben'], 0)
        self.assertTrue(got['waiting'])

    def test_rules(self):
        got = run("""c => { ptSaveRules({breakMinutes: '35', graceMinutes: '2', clockGraceMinutes: '-4', extendedHours: '', signature: ' ', leader: 'Kianna'});
          const s = ptSettings(); return [s.breakMinutes, s.graceMinutes, s.clockGraceMinutes, s.extendedHours, s.signature, s.leader, s.quarter]; }""")
        self.assertEqual(got, [35, 2, 0, 3, 'Chick-fil-A Buda Leadership', 'Kianna', '2026-Q4'])

    def test_roster_scored_and_active(self):
        got = run("""c => { setup(); ptSetTeam('cole-ben', {excluded: true}); ptSetTeam('ruiz-ana', {active: false});
          const r1 = ptRoster().map(x => [x.tm, x.active, x.excluded]); const scored1 = Object.keys(ptScored()).sort();
          pointsTeam['diaz-aurora'] = {name: 'Diaz, Aurora', excluded: false};
          return {r1, scored1, auroraScored: !ptExcluded('Diaz, Aurora'), html: ptSettingsHtml()}; }""")
        self.assertEqual(sorted(got['r1']), [['cole-ben', True, True], ['ruiz-ana', False, False], ['torres-maya', True, False]])
        self.assertEqual(got['scored1'], ['ruiz-ana', 'torres-maya'])
        self.assertTrue(got['auroraScored'])   # a leader ticked back in
        self.assertIn('Rules the system applies', got['html'])
        self.assertIn('Start a test run', got['html'])

    def test_test_run_is_a_sandbox(self):
        got = run("""c => { setup(); const real = JSON.stringify(pointsRecords['2026-Q4']);
          ptStartTest(); const q = ptQ(), start = ptQStart();
          const old = page([['Actual Vs. Scheduled', 200, 790], ['Chick-fil-A Buda', 200, 780], ['06/01/2026 - 06/07/2026', 200, 770], ['06/08/2026 3:00:00 AM', 400, 760],
            ['Torres, Maya', 10, 700], ['06/02/2026', 150, 690], ['06:20 AM', 200, 690], ['06:00 AM', 260, 690], ['02:00 PM', 200, 681], ['02:00 PM', 260, 681]]);
          const added = ptCommit(ptPrepare(APS.parseReport(old)), 'old.pdf');
          const during = {score: ptScored()['torres-maya'].score.total, sub: ptHeadSub(), banner: ptBodyHtml().includes('Test run.')};
          ptOpenMemo('torres-maya', 20);
          ptEndTest();
          return {q, start, added, during, after: [ptQ(), JSON.stringify(pointsRecords['2026-Q4']) === real, 'TEST' in pointsRecords, pointsUploads.map(u => u.quarter)]}; }""")
        self.assertEqual((got['q'], got['start'], got['added']), ('TEST', '2000-01-01', 1))
        self.assertEqual(got['during']['score'], 5)
        self.assertIn('TEST RUN', got['during']['sub'])
        self.assertTrue(got['during']['banner'])
        self.assertEqual(got['after'], ['2026-Q4', True, False, ['2026-Q4']])

    def test_quarter_close(self):
        got = run("""c => { setup(); ptAddPoints('Torres, Maya', '2026-10-12', 'insubord');
          ptSetTeam('ruiz-ana', {active: false});
          const preview = ptCarryList();
          const ok = ptCloseQuarter();
          const s = ptSettings(), q1 = pointsRecords['2027-Q1'];
          const scored = Object.fromEntries(Object.entries(ptScored()).map(([k, v]) => [k, v.score.total])), noMessage = ptMessageCards().length;
          const again = ptCloseQuarter();
          return {preview, ok, q: [s.quarter, s.quarterStartDate], carried: Object.fromEntries(Object.entries(q1).map(([k, r]) => [k, [r.carryIn, r.events[0].type, r.events[0].points, r.events[0].detail]])),
                  scored, noMessage, again, q2: ptSettings().quarter, q2carry: pointsRecords['2027-Q2']['torres-maya'].carryIn}; }""")
        # Maya: 5 + 5 + 50 = 60 → carries 20 (capped). Ana is inactive. Ben is at 0.
        self.assertEqual(got['preview'], [{'tm': 'torres-maya', 'tmName': 'Torres, Maya', 'total': 60, 'carry': 20}])
        self.assertTrue(got['ok'])
        self.assertEqual(got['q'], ['2027-Q1', '2027-01-01'])
        self.assertEqual(got['carried'], {'torres-maya': [20, 'carryover', 20, '50% of 60 from Q4 2026, capped at 20']})
        self.assertEqual(got['scored'], {'torres-maya': 20})
        self.assertEqual(got['noMessage'], 0)     # carryover isn't messaged
        self.assertTrue(got['again'])
        self.assertEqual(got['q2'], '2027-Q2')
        self.assertEqual(got['q2carry'], 10)

    def test_no_close_during_a_test_run(self):
        got = run("""c => { ptStartTest(); return [ptCloseQuarter(), ptSettings().quarter, ptSettingsHtml().includes('Quarter close is off during a test run.')]; }""")
        self.assertEqual(got, [False, '2026-Q4', True])

    def test_add_view(self):
        got = run("""c => { setup(); fohRoster = {'2026-10-12': [{name: 'Zed <Q>'}]}; bohRoster = {}; ptPane = 'add'; const html = ptBodyHtml();
          ptAddForm.find = 'zed'; const rows = ptAddWhoRows(); ptAddForm.find = ''; ptAddForm.name = 'Maya Torres';
          acUser = {name: 'Paige Holloway', role: 'admin'}; ptPane = 'todo'; const foot = ptBoardHtml(); acUser = null;
          return {html, rows, picked: ptAddHtml(), foot}; }""")
        self.assertIn('What happened', got['html'])
        self.assertIn('</svg>Points</button>', got['html'])
        self.assertIn('data-pt-add-type="ncns"><span>No-call/no-show</span><b>+50</b>', got['html'])
        self.assertIn('data-pt-add-type="pickup"><span>Picked up a shift</span><b>−10</b>', got['html'])
        self.assertIn('Zed &lt;Q&gt;', got['rows'])      # the schedule's names are found by typing
        self.assertIn('data-pt-add-go disabled', got['html'])   # nobody picked yet
        self.assertIn('Add +5 for Maya', got['picked'])
        self.assertIn('Add points by hand', got['foot'])
        self.assertIn('Settings', got['foot'])

@unittest.skipUnless(NODE, 'Node.js not installed')
class ImportedIsHandled(unittest.TestCase):
    """Tim, Dec 13 2026: "consider imported history as handled already"."""

    def test_imported_needs_no_message_or_talk(self):
        got = run("""c => { pointsRecords['2026-Q4'] = {'lane-kai': {tm: 'lane-kai', tmName: 'Lane, Kai', events: [
            {id: 'i1', tm: 'lane-kai', date: '2026-10-02', type: 'ncns', status: 'confirmed', imported: true}]}};
          const before = {msgs: ptMessageCards().map(x => x.tm), tasks: ptTasks().map(t => t.at), todo: ptTodoList().map(x => x.tm)};
          ptDetail = 'lane-kai'; const page = ptBoardHtml(); ptDetail = null;
          pointsRecords['2026-Q4']['lane-kai'].events.push({id: 'n1', tm: 'lane-kai', date: '2026-10-09', type: 'callout_lt24', status: 'confirmed'});
          const after = {msgs: ptMessageCards().map(x => x.ids), tasks: ptTasks().map(t => t.at)};
          return {before, after, page}; }""")
        self.assertEqual(got['before'], {'msgs': [], 'tasks': [], 'todo': []})
        self.assertIn('Handled before the import', got['page'])
        # Only what comes after: the new call-out's message, and the step it reaches (75), not 20 / 30 / 50.
        self.assertEqual(got['after']['msgs'], [['n1']])
        self.assertEqual(got['after']['tasks'], [75])

@unittest.skipUnless(NODE, 'Node.js not installed')
class RemovingPoints(unittest.TestCase):
    """Tim, Dec 8 2026: "an ability to remove points if you have admin
    permissions". A director or the Admin Team signed in by name, never the
    shared PIN or View as; every removal kept with who, when and why."""

    def test_who_may_remove(self):
        # Points is the Admin Team's (Tim, Dec 12 2026): the owner and the
        # Admin Team by name keep it; a director by name reads it.
        got = run("""c => { const out = [];
          const as = (u, owner, va) => { acUser = u; acOwner = !!owner; vaActive = () => !!va; out.push([ptIsAdmin(), ptCanSee()]); };
          as(null); as({name: '', role: 'director'}); as({name: 'Timothy Lane', role: 'director'}); as({name: 'Paige Holloway', role: 'admin'});
          as({name: 'Leo Park', role: 'lead'}); as(null, true); as({name: 'Paige Holloway', role: 'admin'}, false, true);
          return out; }""")
        self.assertEqual(got, [[False, False], [False, False], [False, True], [True, True], [False, False], [True, True], [False, True]])
    def test_remove_buttons_only_for_admin(self):
        got = run("""c => { setup(); ptDetail = 'torres-maya';
          acUser = {name: 'Timothy Lane', role: 'director'}; const dir = ptBodyHtml();
          acUser = {name: 'Paige Holloway', role: 'admin'}; const adm = ptBoardHtml(); acUser = null;
          return {dir: [dir.includes('data-pt-remove'), dir.includes('data-pt-takeoff'), dir.includes('The Admin Team keeps Points')],
                  adm: [adm.includes('data-pt-remove'), adm.includes('data-pt-takeoff')]}; }""")
        self.assertEqual(got['dir'], [False, False, True])
        self.assertEqual(got['adm'], [True, True])
    def test_view_as_the_admin_team_draws_their_page(self):
        # Tim, Dec 19 2026: "I as the website architect need to see what
        # admin is seeing". Every button shows; nothing tapped writes.
        got = run("""c => { setup(); ptDetail = 'torres-maya'; let toast = '';
          showToast = m => { toast = m; };
          acUser = {name: 'Paige Holloway', role: 'admin'}; vaActive = () => true;
          const page = ptBodyHtml(); ptDetail = ''; const foot = ptBoardHtml();
          const looks = [ptIsAdmin(), ptLooksAdmin(), ptLookOnly(), toast];
          acUser = {name: 'Leo Park', role: 'lead'}; const lead = [ptLooksAdmin(), ptLookOnly()];
          vaActive = () => false; acUser = {name: 'Paige Holloway', role: 'admin'}; const own = [ptLooksAdmin(), ptLookOnly()];
          return {btns: [page.includes('data-pt-remove'), page.includes('data-pt-takeoff'), foot.includes('Add points by hand'), page.includes('View as the Admin Team')],
                  looks, lead, own}; }""")
        self.assertEqual(got['btns'], [True, True, True, True])
        self.assertEqual(got['looks'], [False, True, True, 'View as: a look only. Nothing changes.'])
        self.assertEqual(got['lead'], [False, False])
        self.assertEqual(got['own'], [True, False])

    def test_put_back(self):
        got = run("""c => { setup(); acUser = {name: 'Timothy Lane', role: 'director'};
          const ev = pointsRecords['2026-Q4']['ruiz-ana'].events.find(e => e.type === 'ncns');
          ptRemoveEvent('ruiz-ana', ev.id, 'Wrong person'); const off = ptScored()['ruiz-ana'].score.total;
          const back = ptRestoreEvent('ruiz-ana', ev.id);
          return {off, back, total: ptScored()['ruiz-ana'].score.total, status: ev.status, log: ev.log.map(l => [l.did, l.by, l.why || '']), why: ev.removedWhy || null}; }""")
        self.assertEqual(got['off'], 0)
        self.assertTrue(got['back'])
        self.assertEqual(got['total'], 50)
        self.assertEqual(got['status'], 'confirmed')
        self.assertEqual(got['log'], [['removed', 'Timothy Lane', 'Wrong person'], ['put back', 'Timothy Lane', '']])
        self.assertIsNone(got['why'])

    def test_removal_undoes_the_ladder_step_it_triggered(self):
        got = run("""c => { setup(); acUser = {name: 'Timothy Lane', role: 'director'};
          const before = ptTasks().filter(t => t.tm === 'ruiz-ana').map(t => t.at);
          const ev = pointsRecords['2026-Q4']['ruiz-ana'].events.find(e => e.type === 'ncns');
          const effect = ptEffect('ruiz-ana', {remove: ev.id});
          ptRemoveEvent('ruiz-ana', ev.id, 'Wrong person');
          return {before, effect: [effect.before, effect.after, effect.gone.map(l => l.at)], after: ptTasks().filter(t => t.tm === 'ruiz-ana').map(t => t.at)}; }""")
        self.assertEqual(got['before'], [50, 30, 20])
        self.assertEqual(got['effect'], [50, 0, [20, 30, 50]])
        self.assertEqual(got['after'], [])

    def test_a_closed_step_keeps_its_memo(self):
        got = run("""c => { setup(); acUser = {name: 'Timothy Lane', role: 'director'};
          const r = pointsRecords['2026-Q4']['ruiz-ana']; r.acks = {20: {at: '2026-10-10T12:00:00Z', leader: 'Kianna Ramos'}};
          const ev = r.events.find(e => e.type === 'ncns'); const f = ptEffect('ruiz-ana', {remove: ev.id});
          ptRemoveEvent('ruiz-ana', ev.id, 'Wrong person');
          return {kept: f.kept.map(l => l.at), gone: f.gone.map(l => l.at)}; }""")
        self.assertEqual(got['kept'], [20])
        self.assertEqual(got['gone'], [30, 50])

    def test_told_already_means_a_correction_line(self):
        got = run("""c => { setup(); acUser = {name: 'Timothy Lane', role: 'director'};
          const maya = ptMessageCards().find(x => x.tm === 'torres-maya'); ptMarkSent('torres-maya', maya.ids, 'sent');
          const ev = pointsRecords['2026-Q4']['torres-maya'].events.find(e => e.type === 'tardy');
          ptRemoveEvent('torres-maya', ev.id, 'Clock was down');
          const card = ptMessageCards().find(x => x.tm === 'torres-maya');
          ptSetLang('torres-maya', 'es'); const es = ptMessageCards().find(x => x.tm === 'torres-maya').text;
          const sent = ptMarkSent('torres-maya', card.ids, card.text);
          return {ids: card.ids, text: card.text, es, sent, after: !!ptMessageCards().find(x => x.tm === 'torres-maya'), corrected: !!ev.correctedAt}; }""")
        self.assertEqual(len(got['ids']), 1)
        self.assertTrue(got['ids'][0].startswith('fix:'))
        self.assertIn('Taken off your record (Tardy) (-5)', got['text'])
        self.assertIn('Quitado de tu registro (Tardanza)', got['es'])
        self.assertTrue(got['sent'])
        self.assertFalse(got['after'])
        self.assertTrue(got['corrected'])

    def test_not_told_yet_just_drops_out(self):
        got = run("""c => { setup(); acUser = {name: 'Timothy Lane', role: 'director'};
          const ev = pointsRecords['2026-Q4']['torres-maya'].events.find(e => e.type === 'tardy');
          ptRemoveEvent('torres-maya', ev.id, 'Clock was down');
          const card = ptMessageCards().find(x => x.tm === 'torres-maya');
          return {ids: card.ids.map(i => i.startsWith('fix:')), types: card.events.map(e => e.type)}; }""")
        self.assertEqual(got['ids'], [False])
        self.assertEqual(got['types'], ['latebreak'])

    def test_take_points_off(self):
        got = run("""c => { setup(); acUser = {name: 'Paige Holloway', role: 'admin'};
          const errs = [ptTakeOff('ruiz-ana', 0, 'x'), ptTakeOff('ruiz-ana', 10, ' '), ptTakeOff('nobody', 10, 'x')];
          const f = ptEffect('ruiz-ana', {n: 25});
          const ok = ptTakeOff('ruiz-ana', 25, 'Covered three closes in a week', '2026-10-12');
          const e = pointsRecords['2026-Q4']['ruiz-ana'].events.find(x => x.type === 'adjust');
          const card = ptMessageCards().find(x => x.tm === 'ruiz-ana');
          ptDetail = 'ruiz-ana';
          return {errs, effect: [f.before, f.after, f.gone.map(l => l.at)], ok, total: ptScored()['ruiz-ana'].score.total,
                  e: [e.points, e.why, e.by, e.status], line: card.text, detail: ptBoardHtml(), tasks: ptTasks().filter(t => t.tm === 'ruiz-ana').map(t => t.at)}; }""")
        self.assertEqual(got['errs'], ['Pick how many points come off.', 'Say why. It stays on their record.', 'Pick a team member.'])
        self.assertEqual(got['effect'], [50, 25, [30, 50]])
        self.assertEqual(got['ok'], '')
        self.assertEqual(got['total'], 25)
        self.assertEqual(got['e'], [-25, 'Covered three closes in a week', 'Paige Holloway', 'confirmed'])
        self.assertIn('Points taken off (-25)', got['line'])
        self.assertIn('Points taken off', got['detail'])
        self.assertIn('Covered three closes in a week', got['detail'])
        self.assertEqual(got['tasks'], [20])

    def test_engine_untouched(self):
        # The rules stay the artifact's: points.js adds its two labels at load, never a rule.
        with open(os.path.join(ROOT, 'static', 'js', 'points-engine.js'), encoding='utf-8') as f:
            eng = f.read()
        self.assertNotIn('adjust', eng)
        got = run("c => [APS.TYPES.adjust.pts, APS.TYPES.fix.pts, APS.ES.labels.adjust, APS.scoreTM([{id: 'a', date: '2026-10-01', type: 'ncns', status: 'confirmed'}, {id: 'b', date: '2026-10-02', type: 'adjust', points: -60, status: 'confirmed'}]).total]")
        self.assertEqual(got, [None, None, 'Puntos quitados', 0])


@unittest.skipUnless(NODE, 'Node.js not installed')
class LeftTheTeam(unittest.TestCase):
    """Tim, Dec 8 2026: people taken off the PIN list were still on Points;
    he picked "Hide them, keep records"."""

    def test_nobody_hidden_before_the_pin_list(self):
        got = run("""c => { setup(); return [ptGone('ruiz-ana'), ptGone('cole-ben'), ptBoardHtml().includes('Left the team')]; }""")
        self.assertEqual(got, [False, False, False])

    def test_off_the_pin_list_leaves_the_board_and_inbox(self):
        got = run("""c => { setup(); const before = {msgs: ptMessageCards().map(x => x.tm).sort(), tasks: ptTasks().map(x => x.tm)};
          tmPinNames = [{name: 'Ana Ruiz'}, {name: 'Maya Torres'}]; ptPane = 'everyone';
          const board = ptBoardHtml(), after = {msgs: ptMessageCards().map(x => x.tm).sort(), tasks: ptTasks().map(x => x.tm), review: ptReviewItems().map(e => e.tm)};
          const kept = pointsRecords['2026-Q4']['cole-ben'].events.length;
          pointsTeam['cole-ben'] = {name: 'Cole, Ben', onTeam: true}; const back = !ptGone('cole-ben');
          delete pointsTeam['cole-ben']; pointsTeam['torres-maya'] = {name: 'Torres, Maya', active: false}; const inactive = ptGone('torres-maya');
          tmPinNames = undefined; return {before, after, left: board.includes('Left the team'), coleRow: board.includes('data-pt-open="cole-ben"'), kept, back, inactive}; }""")
        self.assertIn('cole-ben', got['before']['msgs'])
        self.assertNotIn('cole-ben', got['after']['msgs'])
        self.assertNotIn('cole-ben', got['after']['review'])
        self.assertIn('ruiz-ana', got['after']['msgs'])
        self.assertTrue(got['left'])
        self.assertTrue(got['coleRow'])        # still there, folded, to open
        self.assertGreater(got['kept'], 0)     # nothing deleted
        self.assertTrue(got['back'])
        self.assertTrue(got['inactive'])

    def test_gone_from_settings_carryover_notes_and_add(self):
        # Tim, Dec 23 2026: someone who left was "still in our points system".
        got = run("""c => { setup();
          const e = {id: 'cole-ben-x', tm: 'cole-ben', tmName: 'Cole, Ben', date: '2026-10-05', type: 'ncns', status: 'confirmed'};
          pointsRecords['2026-Q4']['cole-ben'].events.push(e);
          ptNoteState.notes = [{id: 'n1', tm: 'cole-ben', quarter: ptQ(), text: 'hi', at: 1, date: '2026-10-05'}];
          const look = () => { const h = ptSettingsHtml(), cut = h.indexOf('Left the team <span');
            return {carry: ptCarryList().map(x => x.tm).includes('cole-ben'), todo: ptTodoList().map(x => x.tm).includes('cole-ben'),
                    add: ptAddNames().includes('Ben Cole'), main: (cut < 0 ? h : h.slice(0, cut)).includes('Ben Cole'), fold: cut > 0 && h.slice(cut).includes('Ben Cole')}; };
          tmPinNames = [{name: 'Ana Ruiz'}, {name: 'Maya Torres'}, {name: 'Ben Cole'}]; const on = look();
          tmPinNames = [{name: 'Ana Ruiz'}, {name: 'Maya Torres'}]; const off = look();
          const kept = pointsRecords['2026-Q4']['cole-ben'].events.length;
          tmPinNames = undefined; ptNoteState.notes = []; return {on, off, kept}; }""")
        self.assertEqual(got['on'], {'carry': True, 'todo': True, 'add': True, 'main': True, 'fold': False})
        self.assertEqual(got['off'], {'carry': False, 'todo': False, 'add': False, 'main': False, 'fold': True})
        self.assertGreater(got['kept'], 0)

    def test_memos_of_who_left_are_filed_away(self):
        got = run("""c => { setup(); const was = pointsMemos;
          const memo = (id, tm, tmName) => ({id, tm, tmName, quarter: ptQ(), at: 20, title: 'Leader Conversation Record', date: '2026-10-05'});
          pointsMemos = {a: memo('a', 'ruiz-ana', 'Ruiz, Ana'), b: memo('b', 'cole-ben', 'Cole, Ben')};
          const look = () => { const h = ptMemosHtml(), cut = h.indexOf('<details'); return {main: cut < 0 ? h : h.slice(0, cut), fold: cut < 0 ? '' : h.slice(cut)}; };
          tmPinNames = [{name: 'Ana Ruiz'}, {name: 'Maya Torres'}]; const off = look();
          ptMemoSearch = 'ben'; const found = look(); ptMemoSearch = '';
          tmPinNames = [{name: 'Ana Ruiz'}, {name: 'Ben Cole'}]; const on = look();
          const kept = Object.keys(pointsMemos).length; tmPinNames = undefined; pointsMemos = was; return {off, found, on, kept}; }""")
        self.assertIn('Ana Ruiz', got['off']['main'])
        self.assertNotIn('Ben Cole', got['off']['main'])
        self.assertIn('Ben Cole', got['off']['fold'])
        self.assertIn('data-pt-memo-dl="b"', got['off']['fold'])
        self.assertNotIn(' open>', got['off']['fold'].split('<summary')[0])
        self.assertIn(' open>', got['found']['fold'].split('<summary')[0])
        self.assertEqual(got['on']['fold'], '')
        self.assertEqual(got['kept'], 2)

    def test_report_spelling_and_nicknames_pair(self):
        got = run("""c => { tmPinNames = [{name: 'Kenzi Layne'}, {name: 'Nathan Ortiz'}];
          const r = [ptOnTeam('x', 'Layne, Makenzi (Kenzi)'), ptOnTeam('y', 'Ortiz, Nathan'), ptOnTeam('z', 'Ortiz, Nate')];
          tmPinNames = undefined; return r; }""")
        self.assertEqual(got, [True, True, False])


class TheLook(unittest.TestCase):
    def test_board_rows_and_banner(self):
        got = run("""c => { setup(); ptPane = 'everyone'; const ev = ptBoardHtml(); ptPane = 'todo'; return {ev, todo: ptBoardHtml()}; }""")
        self.assertIn('class="tr-ini"', got['todo'])
        self.assertIn('acp-next', got['todo'])
        self.assertIn('data-pt-pane="everyone"', got['todo'])
        self.assertIn('Find someone', got['ev'])
        self.assertIn('How points work', got['ev'])
    def test_review_choices_as_rows(self):
        got = run("""c => { ptCommit(ptPrepare(APS.parseReport(REPORT)), 'a.pdf'); ptDetail = 'ruiz-ana'; return ptBoardHtml(); }""")
        self.assertIn('Under 24 hrs, note promised<small>Drops to +10 with note</small>', got)
        self.assertIn('acp-choice', got)
    def test_leader_picker_is_rows_not_a_drop_down(self):
        got = run("""c => { setup(); acUser = {name: 'Paige Holloway', role: 'admin'}; ptDetail = 'ruiz-ana'; const h = ptBoardHtml(); acUser = null; return h; }""")
        self.assertIn('data-pt-pick=', got)
        self.assertNotIn('<select', got)
    def test_more_has_no_drop_downs_or_bare_dates(self):
        got = run("""c => { setup(); const out = [];
          ptOpenMemo('ruiz-ana', 75); out.push(ptMemoFormHtml()); ptMemoDraft = null;
          out.push(ptAddHtml(), ptSettingsHtml(), ptUploadHtml(), ptMemosHtml()); return out; }""")
        for html in got:
            self.assertNotIn('<select', html)
            self.assertNotIn('<datalist', html)
            self.assertNotIn('type="radio"', html)
            for m in re.finditer(r'<input type="date"', html):
                self.assertIn('acp-date', html[max(0, m.start() - 400):m.start()])   # every date sits in its labelled box
        memo = got[0]
        self.assertIn('Suspension start', memo)
        self.assertIn('Pick the first day', memo)       # an empty date says so
        self.assertIn('data-pt-mf-pick="leader"', memo)
        self.assertIn('data-pt-mf-pick="ack"', memo)
        self.assertIn('data-pt-team-lang=', got[2])

    def test_picking_on_the_memo(self):
        got = run("""c => { setup(); ptOpenMemo('ruiz-ana', 20);
          ptMemoDraft.fields.leader = 'Kianna Ramos'; return [ptMemoFormHtml().includes('aria-checked="true" class="acp-opt is-sel" data-pt-mf-pick="leader" data-v="Kianna Ramos"'), ptMemoDraft.fields.leader]; }""")
        self.assertEqual(got, [True, 'Kianna Ramos'])

    def test_to_do_is_one_row_a_person(self):
        got = run("""c => { setup(); const q = pointsRecords['2026-Q4'];
          for(let i = 0; i < 25; i++){ const tm = 'p' + i; q[tm] = {tm, tmName: 'Person, N' + i, events: [{id: tm + 'x', tm, date: '2026-10-05', type: 'uniform', status: 'confirmed'}]}; }
          const list = ptTodoList().map(x => x.tm); return [list.length, new Set(list).size]; }""")
        self.assertEqual(got[0], got[1])
        self.assertGreater(got[0], 25)
    def test_css_on_the_page(self):
        self.assertIn('/static/css/points.css', PAGE)


if __name__ == '__main__':
    unittest.main()
