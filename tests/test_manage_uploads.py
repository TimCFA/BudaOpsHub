"""Manage's one upload box (Tim, Dec 3 2026: "put the admin section at the top",
and the PIN report "buried" in Settings → Accounts, refused when he dropped it
in the main upload). Admin is first; the drop box is the first thing in
Uploads; it knows the PIN report and hands it to its own card in Uploads,
the owner's only; a file the hub never reads is named for what it is."""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


PAGE = read('cfa-buda-ops-hub-complete.html')
MANAGE = PAGE[PAGE.index('id="manageContent"'):PAGE.index('<script src=')]
DU = read('static', 'js', 'data-uploads.js')
AC = read('static', 'js', 'accounts.js')


def section(key):
    return MANAGE[MANAGE.index(f'data-manage-tab="{key}"'):].split('</section>')[0]


def js_fn(src, name):
    """The source of one top-level function."""
    start = src.index(f'function {name}(')
    end = src.index('\n}\n', start) + 3
    return src[start:end]


def run_node(code):
    out = subprocess.run(['node', '-e', code], capture_output=True, text=True, timeout=30)
    if out.returncode:
        raise AssertionError(out.stderr)
    return json.loads(out.stdout)


class AdminFirst(unittest.TestCase):
    def test_admin_group_is_first(self):
        groups = re.findall(r'<h3 class="hub-h">([^<]+)</h3>', MANAGE)
        self.assertEqual(groups[0], 'Admin')
        first = MANAGE[MANAGE.index('<h3 class="hub-h">Admin</h3>'):]
        first = first[:first.index('</section>')]
        self.assertIn('data-manage-go="uploads"', first)


class PinReportInUploads(unittest.TestCase):
    def test_the_pin_card_is_in_uploads_not_settings(self):
        self.assertIn('id="pinListRoot"', section('uploads'))
        self.assertNotIn('pinListRoot', section('settings'))
        self.assertIn('id="accountsRoot"', section('directors'))   # Google accounts: Team and sign-in
        # The PIN form is drawn into the Uploads card, not into Accounts.
        self.assertIn("pinRoot.innerHTML = acPinCardHtml(A)", AC)
        self.assertIn('id="acPinForm"', js_fn(AC, 'acPinCardHtml'))
        self.assertNotIn('acPinForm', js_fn(AC, 'acRenderSettings'))

    def test_owner_only_still(self):
        render = js_fn(AC, 'acRenderSettings')
        self.assertIn("pinCard.style.display = acOwner ? '' : 'none'", render)
        take = AC[AC.index('async function acTakePinFile('):]
        take = take[:take.index('\n}\n')]
        self.assertIn('if(!acOwner) throw', take)
        self.assertIn('/api/accounts/pins/read', AC)   # the server's owner-only reader, unchanged

    def test_the_drop_box_routes_a_pin_report(self):
        self.assertIn("if(reports.some(r => r.kind === 'pinReport')) return {kind: 'pins', text: ''};",
                      read('static', 'js', 'report-uploads.js'))
        self.assertIn("report.kind === 'pins'", DU)
        self.assertIn("if(duLooksLikePinList(text)) return 'pins';", DU)
        self.assertIn("text = await acTakePinFile(job.file, job.text);", DU)
        # A save from the card ticks the drop's line.
        self.assertIn("duPinSaved(d.added)", AC)

    def test_pin_list_csv_is_told_apart(self):
        fn = js_fn(DU, 'duLooksLikePinList')
        got = run_node(fn + ''';
          console.log(JSON.stringify([
            duLooksLikePinList("Name, PIN, Role\\nJordan Testcase, 123456, Team Member"),
            duLooksLikePinList("Jordan Testcase, 123456, Team Member\\nRiley Sample, 234567, Trainer"),
            duLooksLikePinList("Employee,Mon Shift,Tue Shift\\nJordan,7a-3p,"),
            duLooksLikePinList("Date,Sales\\n2026-12-01,123456"),
          ]));''')
        self.assertEqual(got, [True, True, False, False])


class ServerKnowsThePinReport(unittest.TestCase):
    def test_looks_like_pin_report(self):
        from reports_parser import looks_like_pin_report
        self.assertTrue(looks_like_pin_report('Full Name Employee Group Clock-In PIN\nTestcase, Jordan Team Member 123456'))
        self.assertTrue(looks_like_pin_report('Name PIN\nA 123456\nB 234567\nC 345678'))
        self.assertFalse(looks_like_pin_report('Positional Excellence Ratings PIN 123456 234567 345678'))
        self.assertFalse(looks_like_pin_report('Smart Shop visit 2026'))

    def test_only_that_it_is_one(self):
        src = read('reports_parser.py')
        body = src[src.index('elif looks_like_pin_report('):]
        body = body[:body.index('else:')]
        self.assertIn("return {'kind': 'pinReport', 'file': name}", body)   # no names or PINs sent back


class WrongFiles(unittest.TestCase):
    def test_a_file_the_hub_never_reads_says_what_it_is(self):
        fn = js_fn(DU, 'duNotAReport')
        got = run_node(fn + ''';
          console.log(JSON.stringify(["notes.docx", "Week.numbers", "IMG_1.HEIC", "a.pdf", "b.csv", "c.xlsx", "d.zip", "e.png", "f.exe"]
            .map(name => duNotAReport({name}))));''')
        self.assertIn('Word document', got[0])
        self.assertIn('.numbers', got[1])
        self.assertIn('photo', got[2])
        self.assertEqual(got[3:8], ['', '', '', '', ''])
        self.assertIn('.exe', got[8])

    def test_an_unknown_pdf_is_not_blamed_on_levelset(self):
        self.assertIn('Couldn’t tell which report this PDF is.', DU)
        self.assertNotIn('Didn’t recognize this file. Expected a CEM', DU)

    def test_a_report_that_needs_an_upload_is_one_line(self):
        # Audit, Dec 3 2026: every report is one line until it's tapped open;
        # one waiting on a choice stays open.
        fn = js_fn(DU, 'duMiniHtml')
        got = run_node("""const DU_ICON = {check: 'C', clock: 'K', alert: 'A'};
          const DU_STATUS = {fresh: {label: 'Up to date'}, due: {label: 'Due'}, overdue: {label: 'Overdue'}};
          const escapeHtml = s => String(s);
          const duDueText = () => '';
          """ + fn + """;
          console.log(JSON.stringify(duMiniHtml({key: 'sos', name: 'Speed of service'}, {status: 'overdue', cover: 'Through Nov 30'})));""")
        self.assertIn('class="du-mini is-overdue" data-du-open="sos"', got)
        self.assertIn('Overdue · Through Nov 30', got)
        render = js_fn(DU, 'renderDataUploads')
        self.assertIn('r.pending || duOpenRows.has(r.src.key) ? duRowHtml(r.src, r.st, !r.pending) : duMiniHtml(r.src, r.st)', render)

    def test_the_drop_box_comes_first(self):
        render = js_fn(DU, 'renderDataUploads')
        self.assertLess(render.index('data-du-drop'), render.index('duTodayHtml('))


class AuditLayout(unittest.TestCase):
    """The rest of the audit Tim approved (Dec 3 2026)."""
    def test_sections_where_the_audit_put_them(self):
        self.assertIn('id="signInRoot"', section('directors'))
        self.assertIn('id="accountsRoot"', section('directors'))
        self.assertIn('id="btnExportBackup"', section('health'))
        self.assertNotIn('btnExportBackup', section('settings'))
        people = MANAGE[MANAGE.index('<h3 class="hub-h">People</h3>'):]
        people = people[:people.index('</section>')]
        self.assertIn('data-manage-go="home"', people)

    def test_levelset_one_empty_card(self):
        self.assertIn('id="peaEmptyCard" hidden', section('levelset'))
        self.assertEqual(section('levelset').count('standup-card pea-needs-data'), 5)
        js = read('static', 'js', 'pea-ratings.js')
        self.assertIn("document.querySelectorAll('#manageContent .pea-needs-data').forEach(c => { c.hidden = empty; });", js)

    def test_guest_obsession_folds_behind_edit(self):
        js = read('static', 'js', 'management-views.js')
        self.assertIn('<details class="gx-m-edit" data-gx-edit>', js)
        self.assertIn("fold.open = gxEditOpen === null ? !n : gxEditOpen;", js)
        tx = js[js.index("const eventsListEl"):js.index('// ===== SAVING ONLY WHAT CHANGED')]
        self.assertNotIn('style=', tx)      # TX rows in the theme's classes

    def test_one_intro_style(self):
        self.assertNotRegex(MANAGE, r'<p style="font-size:1[12]px;color:var\(--text-secondary\);margin:0 0')


class BirthdaySheetGoesToProfiles(unittest.TestCase):
    """Tim, Dec 3 2026: a spreadsheet of the team's birthdays dropped here is
    handed to Profiles' import, which shows every change before it saves."""

    def test_a_birthday_sheet_is_told_apart(self):
        fn = js_fn(DU, 'duLooksLikeTeamDates')
        got = run_node(fn + ''';
          console.log(JSON.stringify([
            duLooksLikeTeamDates("Employee Name,Date of Birth\\nLeo Park,5/4/2008"),
            duLooksLikeTeamDates("First Name,Last Name,Birthday\\nLeo,Park,5/4/2008"),
            duLooksLikeTeamDates("Team Member,DOB,Hire Date"),
            duLooksLikeTeamDates("Employee,Mon Shift,Tue Shift\\nJordan,7a-3p,"),
            duLooksLikeTeamDates("Name, PIN, Role\\nJordan Testcase, 123456, Team Member"),
          ]));''')
        self.assertEqual(got, [True, True, True, False, False])

    def test_it_opens_in_profiles_for_those_who_can(self):
        detect = js_fn(DU, 'duDetect')
        self.assertIn("return 'teamDates'", detect)
        self.assertLess(detect.index("'roster'"), detect.index("'teamDates'"))   # a roster is never taken for one
        self.assertIn("job.kind === 'teamDates'", DU)
        self.assertIn('hcAllowed()', DU[DU.index("job.kind === 'teamDates'"):][:600])
        opener = DU[DU.index('async function duOpenTeamDates'):][:900]
        self.assertIn("launchShowTab('headcount')", opener)
        self.assertIn('hcReadSheet(file)', opener)
        self.assertLess(opener.index('hcLoad()'), opener.index('hcReadSheet(file)'))   # names match the PIN list
        self.assertIn('data-du-team-dates', DU)


class RosterFromTheScheduleBuilder(unittest.TestCase):
    """Tim, Dec 4 2026: a schedule published in the Schedule Builder fills the
    week's rosters by itself, so nobody uploads it a second time in Manage.
    Publishing already did; the roster row here now says so."""

    DATES = DU[DU.index('function duStartOfDay'):DU.index('function duPeriods')]
    STATE = ('const RP_KEYS = []; const duFreq = () => "weekly"; const duLastLog = () => null; let fohRoster = {}, bohRoster = {};'
             + DATES + js_fn(DU, 'duBuilds') + js_fn(DU, 'duRosterWeekLoaded') + js_fn(DU, 'duAutoState'))

    def state(self, builder, rosters, now):
        return run_node(self.STATE + ';' + ('const sdShown = () => true;' if builder else '')
                        + f'fohRoster = {json.dumps(rosters)}; const st = duAutoState({{key: "roster"}}, new Date("{now}"));'
                        + 'console.log(JSON.stringify([st.status, st.cover, st.note]));')

    def test_a_published_week_counts_with_no_upload(self):
        # Friday Dec 4: this week is in, next week came from the builder's publish (the same rosters).
        both = {'2026-12-02': [{'name': 'Leo Park'}], '2026-12-08': [{'name': 'Leo Park', 'source': 'import'}]}
        status, cover, note = self.state(True, both, '2026-12-04T15:00:00')
        self.assertEqual(status, 'fresh')
        self.assertIn('next week ✓', cover)
        self.assertEqual(note, '')

    def test_the_row_points_its_builders_to_the_schedule_builder(self):
        this_week = {'2026-12-02': [{'name': 'Leo Park'}]}
        status, _cover, note = self.state(True, this_week, '2026-12-04T15:00:00')
        self.assertEqual(status, 'due')
        self.assertEqual(note, 'Upload next week’s roster before Monday, or publish it in the Schedule Builder.')
        status, _cover, note = self.state(True, {}, '2026-12-04T15:00:00')
        self.assertEqual(status, 'overdue')
        self.assertIn('publish the week in the Schedule Builder', note)
        # Someone who can't open the builder is never sent there.
        _status, _cover, note = self.state(False, this_week, '2026-12-04T15:00:00')
        self.assertEqual(note, 'Upload next week’s roster before Monday.')

    def test_the_row_opens_the_builder_and_says_where_the_roster_came_from(self):
        row = js_fn(DU, 'duRowHtml')
        self.assertIn('data-sd-open>Open the Schedule Builder</button>', row)
        self.assertIn("src.key === 'roster' && duBuilds()", row)
        self.assertIn("log.file === 'Schedule Builder'", row)
        self.assertIn('published from the Schedule Builder', row)
        sb = read('static', 'js', 'schedule-builder.js')
        self.assertIn("e.target.closest('[data-sd-open]')", sb)                      # the builder's own way in, from any page
        send = js_fn(sb, 'sdSendToSetUps')
        self.assertIn("duRecord('roster', {file: 'Schedule Builder'", send)          # the name the row looks for
        self.assertIn('wriApplyDay(iso, sdData.roster.days[iso])', send)             # the road the Manage upload takes
        self.assertIn('await saveState()', send)
        publish = js_fn(sb, 'sdDoPublish')
        self.assertIn('await sdSendToSetUps()', publish)                             # Publish does it; no second step
        how = next(x for x in re.findall(r"how: '([^']+)'", DU) if 'Weekly Roster CSV' in x)
        self.assertIn('A week published in the Schedule Builder fills these rosters on its own', how)


if __name__ == '__main__':
    unittest.main()
