"""Forms (Tim, Oct 21 2026): the store's Connecteam forms in the hub, and the
forms directors add. Who may send and read what, files, the vendor log's
check-in and check-out, and the built-in forms' rules kept in step with
their definitions.

Run: python3 -m unittest discover tests
Firebase is a dict. Names are made up.
"""
import base64
import io
import json
import os
import subprocess
import sys
import time
import unittest

from navcats import cat_of, menu_on_computer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
import app as appmod  # noqa: E402
import forms_api  # noqa: E402

TREE = {}


class FakeRef:
    """A nested dict addressed by path, as Firebase is."""
    def __init__(self, path):
        self.parts = [p for p in path.strip('/').split('/') if p]

    def _walk(self, create=False):
        node = TREE
        for p in self.parts[:-1]:
            if not isinstance(node.get(p), dict):
                if not create:
                    return None
                node[p] = {}
            node = node[p]
        return node

    def get(self):
        node = TREE
        for p in self.parts:
            if not isinstance(node, dict) or p not in node:
                return None
            node = node[p]
        return json.loads(json.dumps(node))

    def set(self, value):
        self._walk(True)[self.parts[-1]] = json.loads(json.dumps(value))

    def update(self, changes):
        node = self._walk(True).setdefault(self.parts[-1], {})
        node.update(json.loads(json.dumps(changes)))

    def delete(self):
        node = self._walk()
        if node:
            node.pop(self.parts[-1], None)


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def png(w=40, h=30):
    from PIL import Image
    out = io.BytesIO()
    Image.new('RGB', (w, h), (200, 30, 50)).save(out, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(out.getvalue()).decode()


def client(**sess):
    c = appmod.app.test_client()
    if sess:
        with c.session_transaction() as s:
            s.update(sess)
    return c


TEAM = {}
LEAD = {'user': {'name': 'Casey Example', 'role': 'lead'}, 'teamEnds': int(time.time()) + 3600}
MEMBER = {'user': {'name': 'Jordan Testcase', 'role': 'member'}, 'teamEnds': int(time.time()) + 3600}
ADMIN = {'user': {'name': 'Avery Office', 'role': 'admin'}, 'teamEnds': int(time.time()) + 3600}
MANAGER = {'manager': True}
DIRECTOR = {'manager': True, 'director': True}


class Base(unittest.TestCase):
    def setUp(self):
        TREE.clear()
        forms_api._submits.clear()
        forms_api._access_kept['data'] = None
        appmod.db.reference = lambda path: FakeRef(path)
        forms_api.db.reference = appmod.db.reference

    def send(self, c, form_id, values, files=None, **extra):
        body = dict({'formId': form_id, 'version': 1, 'store': 'buda', 'submittedBy': values.get('name'), 'values': values, 'files': files or {}}, **extra)
        return c.post('/api/forms/submit', json=body)


class Sending(Base):
    def test_a_repair_request_with_a_photo(self):
        r = self.send(client(**MEMBER), 'repair_request', {'store': 'buda', 'name': 'Jordan Testcase', 'kind': 'repair', 'what': 'Fryer 3', 'area': 'kitchen',
                                                   'urgency': 'slowing', 'details': 'Drops to 320F'}, {'photos': [png(), png(3000, 2000)]})
        self.assertEqual(r.status_code, 200, r.get_json())
        sid = r.get_json()['id']
        rec = TREE['forms']['subs']['repair_request'][sid]
        self.assertEqual((rec['status'], rec['store'], rec['submittedBy'], rec['files']), ('new', 'buda', 'Jordan Testcase', {'photos': 2}))
        self.assertEqual(rec['signedIn'], {'name': 'Jordan Testcase', 'role': 'member'})
        # Photos are kept as JPEG no wider than 1600.
        from PIL import Image
        big = TREE['forms']['files'][sid]['photos']['1']
        self.assertEqual(big['t'], 'image/jpeg')
        self.assertEqual(max(Image.open(io.BytesIO(base64.b64decode(big['d']))).size), 1600)

    def test_who_may_send_what(self):
        recon = {'store': 'buda', 'order_no': '123', 'name': 'Casey Example'}
        self.assertEqual(self.send(client(**MEMBER), 'ezcater_recon', recon).status_code, 403)           # leaders only
        self.assertEqual(self.send(client(**LEAD), 'ezcater_recon', recon).status_code, 200)
        bonus = {'store': 'buda', 'name': 'Jordan Testcase', 'type': 'bonus', 'bonus_amount': 50}
        self.assertEqual(self.send(client(**MEMBER), 'payroll_notes', bonus).status_code, 403)           # a leader-only choice
        self.assertEqual(self.send(client(**MANAGER), 'payroll_notes', bonus).status_code, 200)
        self.assertEqual(self.send(client(**MEMBER), 'payroll_notes', dict(bonus, type='hours')).status_code, 200)
        self.assertEqual(self.send(client(**MEMBER), 'nope', {}).status_code, 404)
        self.assertEqual(self.send(client(**MEMBER), '../x', {}).status_code, 404)

    def test_anonymous_report_keeps_no_name(self):
        r = self.send(client(**LEAD), 'harassment_report', {'anonymous': True, 'name': 'Casey Example', 'what': 'x'})
        rec = TREE['forms']['subs']['harassment_report'][r.get_json()['id']]
        self.assertTrue(rec['anonymous'])
        self.assertIsNone(rec.get('submittedBy'))
        self.assertNotIn('signedIn', rec)
        r = self.send(client(**LEAD), 'ask_hr', {'store': 'buda', 'name': 'Casey Example', 'topic': 'payroll', 'question': 'x'})
        self.assertEqual(TREE['forms']['subs']['ask_hr'][r.get_json()['id']]['signedIn'], {'name': 'Casey Example', 'role': 'lead'})

    def test_bad_answers_and_files_are_refused(self):
        self.assertEqual(self.send(client(**MEMBER), 'ask_hr', {'a/b': 1}).status_code, 400)                 # not a field id
        self.assertEqual(self.send(client(**MEMBER), 'ask_hr', {'question': 'x' * 70000}).status_code, 400)
        self.assertEqual(self.send(client(**MEMBER), 'ask_hr', {'question': 'x'}, {'nope': [png()]}).status_code, 400)
        self.assertEqual(self.send(client(**MEMBER), 'ask_hr', {'question': 'x'}, {'attachment': ['data:image/png;base64,AAAA']}).status_code, 400)
        pdf = 'data:application/pdf;base64,' + base64.b64encode(b'%PDF-1.4 x').decode()
        self.assertEqual(self.send(client(**MEMBER), 'ask_hr', {'question': 'x'}, {'attachment': [pdf]}).status_code, 200)   # a file may be a PDF
        self.assertEqual(self.send(client(**MEMBER), 'repair_request', {'what': 'x'}, {'photos': [pdf]}).status_code, 400)  # a photo may not

    def test_too_many_from_one_device(self):
        for _ in range(forms_api.SUBMITS_PER_HOUR):
            self.assertEqual(self.send(client(**MEMBER), 'mileage_log', {'name': 'x'}).status_code, 200)
        self.assertEqual(self.send(client(**MEMBER), 'mileage_log', {'name': 'x'}).status_code, 429)


class VendorLog(Base):
    def test_check_in_then_out(self):
        r = self.send(client(**MEMBER), 'vendor_log', {'store': 'buda', 'name': 'Jordan Testcase', 'vendor': 'Hobart', 'service': 'repair', 'area': 'Dish machine'}, stage='checkin')
        sid = r.get_json()['id']
        items = client().get('/api/forms/open/vendor_log').get_json()['items']
        self.assertEqual([(i['id'], i['summary']) for i in items], [(sid, {'vendor': 'Hobart', 'service': 'repair', 'area': 'Dish machine'})])
        r = client(**MEMBER).post(f'/api/forms/vendor_log/{sid}/stage/checkout', json={'values': {'name': 'Riley Sample', 'result': 'resolved', 'invoice': True},
                                                                               'files': {'invoice_photo': [png()]}, 'submittedBy': 'Riley Sample'})
        self.assertEqual(r.status_code, 200, r.get_json())
        rec = TREE['forms']['subs']['vendor_log'][sid]
        self.assertEqual((rec['status'], rec['stages']['checkout']['submittedBy'], rec['files']), ('new', 'Riley Sample', {'checkout__invoice_photo': 1}))
        self.assertEqual(client().get('/api/forms/open/vendor_log').get_json()['items'], [])
        self.assertEqual(client(**MEMBER).post(f'/api/forms/vendor_log/{sid}/stage/checkout', json={'values': {}}).status_code, 409)   # once


class Inbox(Base):
    def setUp(self):
        super().setUp()
        self.hr = self.send(client(**MEMBER), 'ask_hr', {'store': 'buda', 'name': 'Jordan Testcase', 'topic': 'payroll', 'question': 'Pay stub?'},
                            {'attachment': [png()]}).get_json()['id']
        self.injury = self.send(client(**MEMBER), 'injury_report', {'store': 'west_buda', 'name': 'Riley Sample'}, store='west_buda').get_json()['id']
        self.harass = self.send(client(**MEMBER), 'harassment_report', {'anonymous': True, 'what': 'x'}).get_json()['id']

    def ids(self, c, q=''):
        r = c.get('/api/forms/submissions' + q)
        return r.status_code, [i['id'] for i in (r.get_json() or {}).get('items', [])]

    def test_who_reads_what(self):
        self.assertEqual(self.ids(client())[0], 403)
        self.assertEqual(self.ids(client(**LEAD))[0], 403)
        # Injury reports: directors and the Admin Team (Tim, Oct 22 2026); harassment: directors only.
        self.assertEqual(sorted(self.ids(client(**ADMIN))[1]), sorted([self.hr, self.injury]))
        self.assertEqual(self.ids(client(**MANAGER)), (200, [self.hr]))
        self.assertEqual(sorted(self.ids(client(**DIRECTOR))[1]), sorted([self.hr, self.injury, self.harass]))
        self.assertEqual(client(**ADMIN).get(f'/api/forms/submission/injury_report/{self.injury}').status_code, 200)
        self.assertEqual(client(**ADMIN).get(f'/api/forms/submission/harassment_report/{self.harass}').status_code, 403)
        self.assertEqual(client(**MANAGER).get(f'/api/forms/submission/injury_report/{self.injury}').status_code, 403)
        self.assertEqual(client(**DIRECTOR).get(f'/api/forms/submission/injury_report/{self.injury}').status_code, 200)
        self.assertEqual(self.ids(client(**DIRECTOR), '?store=west_buda'), (200, [self.injury]))

    def test_files_and_follow_up(self):
        url = f'/api/forms/file/ask_hr/{self.hr}/attachment/0'
        self.assertEqual(client().get(url).status_code, 403)
        r = client(**ADMIN).get(url)
        self.assertEqual((r.status_code, r.mimetype, r.headers['Cache-Control']), (200, 'image/jpeg', 'private, no-store'))
        self.assertEqual(client(**ADMIN).get(f'/api/forms/file/ask_hr/{self.hr}/attachment/1').status_code, 404)
        r = client(**ADMIN).post(f'/api/forms/submission/ask_hr/{self.hr}/status', json={'status': 'done', 'note': 'Sent the stub', 'by': 'Avery Office'})
        self.assertEqual(r.status_code, 200)
        sub = client(**ADMIN).get(f'/api/forms/submission/ask_hr/{self.hr}').get_json()
        self.assertEqual((sub['status'], sub['history'][-1]['note'], sub['history'][-1]['by']), ('done', 'Sent the stub', 'Avery Office'))
        self.assertEqual(self.ids(client(**ADMIN), '?status=new'), (200, [self.injury]))   # the HR question is done
        self.assertEqual(client(**ADMIN).post(f'/api/forms/submission/ask_hr/{self.hr}/status', json={'status': 'x'}).status_code, 400)


class AddedForms(Base):
    FORM = {'title': 'Catering Order Check', 'category': 'ops', 'audience': 'all', 'fields': [
        {'type': 'person', 'label': 'Your name'}, {'type': 'choice', 'label': 'Order ready?', 'required': True, 'options': [{'l': 'Yes'}, {'l': 'No'}]},
        {'type': 'photo', 'label': 'Photo'}, {'type': 'script', 'label': 'x'}]}

    def test_managers_add_forms_and_the_team_fills_them_out(self):
        self.assertEqual(client(**LEAD).post('/api/forms/definitions', json=self.FORM).status_code, 403)
        self.assertEqual(client(**MANAGER).post('/api/forms/definitions', json=self.FORM).status_code, 400)   # an unknown kind of answer
        form = dict(self.FORM, fields=self.FORM['fields'][:3])
        r = client(**MANAGER).post('/api/forms/definitions', json=form)
        self.assertEqual(r.status_code, 200, r.get_json())
        d = r.get_json()['form']
        self.assertTrue(d['id'].startswith('c_catering_order_check_'))
        self.assertEqual([f['type'] for f in d['fields']], ['store', 'person', 'choice', 'photo'])
        self.assertEqual(d['fields'][1]['role'], 'submitter')
        self.assertEqual(d['fields'][2]['options'], [{'v': 'o1', 'l': 'Yes'}, {'v': 'o2', 'l': 'No'}])
        self.assertEqual(d['inboxSummary'], ['q1', 'q2'])
        self.assertEqual([x['id'] for x in client().get('/api/forms/definitions').get_json()['forms']], [d['id']])
        r = self.send(client(**MEMBER), d['id'], {'store': 'buda', 'q1': 'Jordan Testcase', 'q2': 'o1'}, {'q3': [png()]})
        self.assertEqual(r.status_code, 200, r.get_json())
        self.assertEqual(self.send(client(**MEMBER), d['id'], {'q1': 'x'}, {'q9': [png()]}).status_code, 400)
        # Hidden: off the Forms tab, closed to new answers; a manager still sees it to bring it back.
        client(**MANAGER).post('/api/forms/definitions', json=dict(d, hidden=True))
        self.assertEqual(client().get('/api/forms/definitions').get_json()['forms'], [])
        self.assertEqual(len(client(**MANAGER).get('/api/forms/definitions').get_json()['forms']), 1)
        self.assertEqual(self.send(client(**MEMBER), d['id'], {'q1': 'x'}).status_code, 404)
        # An added form can't take a built-in form's name or carry anything but plain parts.
        self.assertEqual(client(**MANAGER).post('/api/forms/definitions', json=dict(form, id='ask_hr')).status_code, 400)
        clean, _ = forms_api.clean_definition(dict(form, icon='<svg onload=x>', category='nope', title='<b>Hi</b>  there'))
        self.assertEqual((clean['icon'], clean['category'], clean['title']), ('clipboard', 'ops', '<b>Hi</b> there'))   # text, drawn as text


class InStep(unittest.TestCase):
    def test_server_rules_match_the_definitions(self):
        out = subprocess.run(['node', os.path.join(ROOT, 'tools', 'forms_meta.js')], capture_output=True, text=True, check=True)
        self.assertEqual(json.loads(out.stdout), forms_api.BUILT_IN, 'run: node tools/forms_meta.js > forms_meta.json')
        self.assertEqual(sorted(k for k, m in forms_api.BUILT_IN.items() if m['sensitive']), ['applicant', 'certification', 'harassment_report', 'injury_report', 'termination'])
        self.assertEqual(len(forms_api.BUILT_IN), 19)   # the Applicant Questionnaire and the Certification Review, Dec 17 2026
        # Two Connecteam forms added (Tim, Oct 23 2026): everyone can fill them in.
        for fid in ('clockout_exception', 'time_punch'):
            self.assertEqual((forms_api.BUILT_IN[fid]['audience'], forms_api.BUILT_IN[fid]['sensitive']), ('all', False))

    def test_clock_out_exception_counts_the_minutes_over(self):
        runner = (
            "const vm=require('vm'),fs=require('fs');const c={};c.window=c;vm.createContext(c);"
            "vm.runInContext(fs.readFileSync(process.argv[1]+'/static/forms/form-definitions.js','utf8'),c);"
            "const f=c.OPS_FORM_DEFINITIONS.find(x=>x.id==='clockout_exception').fields.find(x=>x.id==='over');"
            "process.stdout.write(JSON.stringify([f.calc({scheduled_out:'14:00',actual_out:'14:25'}),"
            "f.calc({scheduled_out:'23:50',actual_out:'00:15'}),f.calc({scheduled_out:'14:00'}),f.warnIf(8),f.warnIf(25)]));")
        out = subprocess.run(['node', '-e', runner, ROOT], capture_output=True, text=True, check=True)
        # 25 minutes over, past midnight too; nothing until both times are in;
        # under 10 minutes is flagged (the form is for more than 10).
        self.assertEqual(json.loads(out.stdout), [25, 25, None, True, False])

    def test_page_wiring(self):
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertEqual(cat_of('forms'), 'requests')
        self.assertIn('<div class="view" id="formsView">', page)
        self.assertIn('data-manage-go="forms" data-mg-ic="forms"><span class="mg-lb">Forms</span>', page)
        self.assertIn('<script src="/static/forms/form-definitions.js" defer></script>\n<script src="/static/forms/forms-engine.js" defer></script>\n<script src="/static/js/forms.js" defer></script>', page)
        # On the simplified site too (Tim, Oct 27 2026): the Requests menu is everyone's.
        self.assertTrue(menu_on_computer('requests'))
        self.assertIn("'forms'", read('static', 'js', 'launch-mode.js').split('const LAUNCH_VIEWS')[1].split(';')[0])
        self.assertIn("if(typeof fmSync === 'function') fmSync();", read('static', 'js', 'fohoe-and-safecount.js'))
        self.assertIn('.fm-page .of-root,.of-toast{--of-bg:var(--cfa-bg);', read('static', 'css', 'theme-cfa.css'))


class Attachments(Base):
    """Files added to a ticket from the inbox (Tim, Dec 3 2026): kept for
    good in Firebase, read by whoever reads the ticket."""

    def ticket(self, form_id='repair_request', values=None):
        r = self.send(client(**MEMBER), form_id, values or {'store': 'buda', 'name': 'Jordan Testcase', 'what': 'Fryer 3', 'details': 'x'})
        return r.get_json()['id']

    def attach(self, c, form_id, sid, data, name, **form):
        return c.post(f'/api/forms/submission/{form_id}/{sid}/attach', data=dict(form, file=(io.BytesIO(data), name)),
                      content_type='multipart/form-data')

    def test_an_invoice_is_kept_whole_and_comes_back_the_same(self):
        sid = self.ticket()
        pdf = b'%PDF-1.7\n' + os.urandom(forms_api.ATTACH_CHUNK * 2 + 123)   # more than two chunks
        r = self.attach(client(**ADMIN), 'repair_request', sid, pdf, 'Invoice #4471: Fryer.pdf')
        self.assertEqual(r.status_code, 200, r.get_json())
        a = r.get_json()['attachment']
        self.assertEqual((a['name'], a['kind'], a['size'], a['chunks'], a['by']), ('Invoice 4471 Fryer.pdf', 'pdf', len(pdf), 3, 'Avery Office'))
        import hashlib
        self.assertEqual(a['sha256'], hashlib.sha256(pdf).hexdigest())
        # The bytes are in Firebase apart from the ticket, so the inbox never drags them along.
        self.assertEqual(sorted(TREE['forms']['attach'][a['id']]), ['c0', 'c1', 'c2'])
        self.assertNotIn('"c0":', json.dumps(TREE['forms']['subs']))
        got = client(**DIRECTOR).get(f'/api/forms/attachment/repair_request/{sid}/{a["id"]}')
        self.assertEqual((got.status_code, got.mimetype, got.data), (200, 'application/pdf', pdf))
        self.assertTrue(got.headers['Content-Disposition'].startswith('inline;'))
        self.assertEqual(got.headers['X-Content-Type-Options'], 'nosniff')
        dl = client(**DIRECTOR).get(f'/api/forms/attachment/repair_request/{sid}/{a["id"]}?download=1')
        self.assertTrue(dl.headers['Content-Disposition'].startswith('attachment;'))
        # The ticket lists it; the inbox counts it.
        sub = client(**MANAGER).get(f'/api/forms/submission/repair_request/{sid}').get_json()
        self.assertEqual([x['name'] for x in sub['attachments']], ['Invoice 4471 Fryer.pdf'])
        items = client(**MANAGER).get('/api/forms/submissions').get_json()['items']
        self.assertEqual([i['attachCount'] for i in items if i['id'] == sid], [1])

    def test_only_those_who_read_the_ticket_add_or_open_files(self):
        sid = self.ticket()
        pdf = b'%PDF-1.4 x'
        self.assertEqual(self.attach(client(), 'repair_request', sid, pdf, 'a.pdf').status_code, 403)
        self.assertEqual(self.attach(client(**LEAD), 'repair_request', sid, pdf, 'a.pdf').status_code, 403)
        att = self.attach(client(**MANAGER), 'repair_request', sid, pdf, 'a.pdf').get_json()['attachment']['id']
        url = f'/api/forms/attachment/repair_request/{sid}/{att}'
        self.assertEqual(client().get(url).status_code, 403)
        self.assertEqual(client(**LEAD).get(url).status_code, 403)
        self.assertEqual(client(**ADMIN).get(url).status_code, 200)
        # A sensitive form's files stay with directors.
        sens = self.send(client(**MEMBER), 'harassment_report', {'anonymous': True, 'what': 'x'}).get_json()['id']
        self.assertEqual(self.attach(client(**ADMIN), 'harassment_report', sens, pdf, 'a.pdf').status_code, 403)
        self.assertEqual(self.attach(client(**MANAGER), 'harassment_report', sens, pdf, 'a.pdf').status_code, 403)
        sa = self.attach(client(**DIRECTOR), 'harassment_report', sens, pdf, 'a.pdf').get_json()['attachment']['id']
        self.assertEqual(client(**MANAGER).get(f'/api/forms/attachment/harassment_report/{sens}/{sa}').status_code, 403)
        # A file id from another ticket opens nothing.
        other = self.ticket()
        self.assertEqual(client(**DIRECTOR).get(f'/api/forms/attachment/repair_request/{other}/{att}').status_code, 404)
        self.assertEqual(client(**DIRECTOR).get(f'/api/forms/attachment/repair_request/{sid}/../x').status_code, 404)

    def test_kinds_and_sizes(self):
        sid = self.ticket()
        c = client(**MANAGER)
        jpg = base64.b64decode(png().split(',')[1])   # a PNG named .jpg is kept as what it is
        r = self.attach(c, 'repair_request', sid, jpg, 'IMG_0001.jpg').get_json()['attachment']
        self.assertEqual((r['kind'], r['name']), ('png', 'IMG_0001.png'))
        self.assertEqual(self.attach(c, 'repair_request', sid, b'PK\x03\x04' + b'x' * 50, 'Quote.xlsx').get_json()['attachment']['kind'], 'xlsx')
        self.assertEqual(self.attach(c, 'repair_request', sid, b'Date,Amount\n12/1,40.00\n', 'log.csv').get_json()['attachment']['kind'], 'csv')
        for data, name in ((b'MZ\x90\x00 not a document', 'invoice.pdf'), (b'<html><script>x</script>', 'page.html'),
                           (b'PK\x03\x04 zip', 'files.zip'), (b'\x00\x01binary', 'notes.txt'), (b'', 'empty.pdf')):
            self.assertEqual(self.attach(c, 'repair_request', sid, data, name).status_code, 400, name)
        big = b'%PDF' + b'0' * forms_api.ATTACH_MAX_BYTES
        self.assertEqual(self.attach(c, 'repair_request', sid, big, 'big.pdf').status_code, 413)
        self.assertEqual(c.post(f'/api/forms/submission/repair_request/{sid}/attach').status_code, 400)

    def test_a_check_out_and_a_status_keep_the_files(self):
        r = self.send(client(**MEMBER), 'vendor_log', {'store': 'buda', 'vendor': 'Ecolab', 'service': 'x', 'area': 'kitchen'}, stage='checkin')
        sid = r.get_json()['id']
        att = self.attach(client(**MANAGER), 'vendor_log', sid, b'%PDF-1.4 x', 'Service report.pdf').get_json()['attachment']['id']
        out = client(**MEMBER).post(f'/api/forms/vendor_log/{sid}/stage/checkout', json={'values': {'name': 'x'}, 'files': {}})
        self.assertEqual(out.status_code, 200, out.get_json())
        self.assertIn(att, TREE['forms']['subs']['vendor_log'][sid]['attachments'])
        client(**DIRECTOR).post(f'/api/forms/submission/vendor_log/{sid}/status', json={'status': 'done', 'note': 'paid'})
        self.assertIn(att, TREE['forms']['subs']['vendor_log'][sid]['attachments'])
        for rule in appmod.app.url_map.iter_rules():
            if 'attach' in rule.rule:
                self.assertNotIn('DELETE', rule.methods, rule.rule)

    def test_a_failed_save_lists_nothing(self):
        sid = self.ticket()
        real = FakeRef.get
        FakeRef.get = lambda self: {} if 'attach/' in '/'.join(self.parts) else real(self)
        try:
            r = self.attach(client(**MANAGER), 'repair_request', sid, b'%PDF-1.4 x', 'a.pdf')
        finally:
            FakeRef.get = real
        self.assertEqual(r.status_code, 502)
        self.assertNotIn('attachments', TREE['forms']['subs']['repair_request'][sid])
        self.assertFalse(TREE['forms'].get('attach'))

    def test_nothing_is_ever_erased(self):
        for rule in appmod.app.url_map.iter_rules():
            if 'attach' in rule.rule:
                self.assertNotIn('DELETE', rule.methods, rule.rule)
        src = read('forms_api.py')
        between = src.split('def forms_attach_remove')[1].split('def forms_attachment')[0]
        self.assertNotIn('delete', between)
        self.assertNotIn(f'{{ATTACH}}', between)

    def test_a_director_removes_a_file_behind_a_safety_net(self):
        sid = self.ticket()
        att = self.attach(client(**MANAGER), 'repair_request', sid, b'%PDF-1.4 x', 'Wrong invoice.pdf').get_json()['attachment']['id']
        url = f'/api/forms/submission/repair_request/{sid}/attachment/{att}'
        # Only a director; the manager PIN and the Admin Team read the ticket but can't remove.
        for who in (MANAGER, ADMIN, LEAD, {}):
            self.assertIn(client(**who).post(url + '/remove', json={'reason': 'dup'}).status_code, (403,), who)
        self.assertFalse(client(**MANAGER).get(f'/api/forms/submission/repair_request/{sid}').get_json()['canRemoveFiles'])
        d = client(**dict(DIRECTOR, user={'name': 'Timothy Lane', 'role': 'director'}))
        self.assertTrue(d.get(f'/api/forms/submission/repair_request/{sid}').get_json()['canRemoveFiles'])
        self.assertEqual(d.post(url + '/remove', json={'reason': '  '}).status_code, 400)        # a reason is required
        r = d.post(url + '/remove', json={'reason': 'Belongs to the headset ticket'})
        self.assertEqual(r.status_code, 200, r.get_json())
        gone = r.get_json()['attachments'][0]['removed']
        self.assertEqual((gone['by'], gone['reason']), ('Timothy Lane', 'Belongs to the headset ticket'))
        self.assertEqual(d.post(url + '/remove', json={'reason': 'again'}).status_code, 409)
        # Never erased: the bytes are still there, the line too; the inbox no longer counts it.
        self.assertIn(att, TREE['forms']['attach'])
        self.assertIn(att, TREE['forms']['subs']['repair_request'][sid]['attachments'])
        items = client(**MANAGER).get('/api/forms/submissions').get_json()['items']
        self.assertEqual([i['attachCount'] for i in items if i['id'] == sid], [0])
        # Only a director opens a removed file.
        self.assertEqual(client(**MANAGER).get(f'/api/forms/attachment/repair_request/{sid}/{att}').status_code, 404)
        self.assertEqual(d.get(f'/api/forms/attachment/repair_request/{sid}/{att}').status_code, 200)
        # Put back, with the removal kept on record.
        r = d.post(url + '/restore')
        self.assertEqual(r.status_code, 200, r.get_json())
        a = r.get_json()['attachments'][0]
        self.assertFalse(a.get('removed'))
        self.assertEqual(a['removals'][0]['reason'], 'Belongs to the headset ticket')
        self.assertEqual(client(**MANAGER).get(f'/api/forms/attachment/repair_request/{sid}/{att}').status_code, 200)
        self.assertEqual(d.post(url + '/restore').status_code, 409)
        self.assertEqual(d.post(f'/api/forms/submission/repair_request/{sid}/attachment/anope/remove', json={'reason': 'x'}).status_code, 404)

    def test_the_inbox_page_has_the_attach_block(self):
        eng = read('static', 'forms', 'forms-engine.js')
        self.assertIn("root.append(h('div', { class: 'of-cat' }, 'Attachments'), attachBlock(sub, by));", eng)
        self.assertIn("'/attach'", eng)
        # The safety net: a reason before the button wakes, and the words say it can come back.
        self.assertIn("go.disabled = why.value.trim().length < 3;", eng)
        self.assertIn('never erased', eng)
        self.assertIn('sub.canRemoveFiles', eng)


class SubmittedFileKinds(Base):
    """A form's own file questions take Word, Excel and text too (Tim, Dec 3 2026)."""

    def url(self, mime, data, name=None):
        return f'data:{mime}' + (f';name={name}' if name else '') + ';base64,' + base64.b64encode(data).decode()

    def test_word_excel_and_text_on_a_form(self):
        docx = self.url('application/vnd.openxmlformats-officedocument.wordprocessingml.document', b'PK\x03\x04 word', 'Quote%20%234471.docx')
        csv = self.url('application/vnd.ms-excel', b'Item,Cost\nBelt,40\n', 'parts.csv')      # Windows calls a CSV Excel
        pdf = self.url('application/pdf', b'%PDF-1.4 x')                                           # no name: its type says pdf
        r = self.send(client(**MEMBER), 'repair_request', {'store': 'buda', 'name': 'Jordan Testcase', 'kind': 'repair', 'what': 'x'},
                      {'photos': [png()], 'docs': [docx, csv, pdf]})
        self.assertEqual(r.status_code, 200, r.get_json())
        sid = r.get_json()['id']
        rec = TREE['forms']['subs']['repair_request'][sid]
        self.assertEqual(rec['files'], {'photos': 1, 'docs': 3})
        self.assertEqual(rec['fileKinds'], {'photos': ['jpg'], 'docs': ['docx', 'csv', 'pdf']})
        got = client(**MANAGER).get(f'/api/forms/file/repair_request/{sid}/docs/0')
        self.assertEqual((got.status_code, got.data), (200, b'PK\x03\x04 word'))
        self.assertTrue(got.headers['Content-Disposition'].startswith('attachment;'))
        self.assertNotIn('Content-Disposition', client(**MANAGER).get(f'/api/forms/file/repair_request/{sid}/docs/2').headers)

    def test_what_a_form_still_refuses(self):
        sub = {'store': 'buda', 'name': 'x', 'kind': 'repair', 'what': 'x'}
        for bad in (self.url('application/x-msdownload', b'MZ\x90', 'setup.exe'),
                    self.url('text/html', b'<script>x</script>', 'page.html'),
                    self.url('application/pdf', b'not really a pdf', 'a.pdf'),
                    self.url('application/pdf', b'%PDF' + b'0' * forms_api.PDF_MAX_BYTES, 'big.pdf')):
            self.assertEqual(self.send(client(**MEMBER), 'repair_request', sub, {'docs': [bad]}).status_code, 400)
        # A photo question still takes only photos.
        self.assertEqual(self.send(client(**MEMBER), 'repair_request', sub, {'photos': [self.url('application/pdf', b'%PDF-1.4 x')]}).status_code, 400)


if __name__ == '__main__':
    unittest.main()


class Feedback(Base):
    """Feedback on Ops Hub (Tim, Dec 7 2026: "Can we just make it one of the
    forms?"): one more form, read in Submissions like the rest."""

    def defs(self, js_before=''):
        runner = (
            "const vm=require('vm'),fs=require('fs');const c={};c.window=c;vm.createContext(c);"
            "vm.runInContext(process.argv[2],c);"
            "vm.runInContext(fs.readFileSync(process.argv[1]+'/static/forms/form-definitions.js','utf8'),c);"
            "const d=c.OPS_FORM_DEFINITIONS.find(x=>x.id==='hub_feedback');const F=id=>d.fields.find(f=>f.id===id);"
            "process.stdout.write(JSON.stringify({cat:d.category,cats:c.OPS_FORM_CATEGORIES.map(x=>x.id),"
            "kinds:F('kind').options.map(o=>[o.v,o.l,o.l_es]),req:d.fields.filter(f=>f.required).map(f=>f.id),"
            "page:F('page').default(),"
            "long:F('note').check('x'.repeat(1001)),ok:F('note').check('x'.repeat(1000)),"
            "es:d.fields.filter(f=>f.label&&!f.label_es).map(f=>f.id),noDraft:d.noDraft,"
            "success:[d.successText,d.successText_es]}));")
        out = subprocess.run(['node', '-e', runner, ROOT, js_before], capture_output=True, text=True, check=True)
        return json.loads(out.stdout)

    def test_the_form(self):
        d = self.defs("window.hubFeedbackPage=()=>'Set Ups';")
        self.assertEqual(d['cat'], 'hub')
        self.assertIn('hub', d['cats'])
        self.assertEqual([k[1] for k in d['kinds']], ['Bug', 'Confusing', 'Idea', 'Love it'])
        self.assertTrue(all(k[2] for k in d['kinds']))
        self.assertEqual(sorted(d['req']), ['kind', 'name', 'note'])
        # The page they came from is filled in (the name is, on every form: SignInToSend).
        self.assertEqual(d['page'], 'Set Ups')
        # A note over 1,000 characters is refused, in both languages.
        self.assertTrue(d['long']['en'] and d['long']['es'])
        self.assertIsNone(d['ok'])
        self.assertEqual(d['es'], [])
        self.assertTrue(d['noDraft'])
        self.assertEqual(d['success'][0], 'Thank you. Tim will see this, and it’s how the hub gets better.')
        # Nobody signed in, opened straight from an address: nothing filled in.
        bare = self.defs()
        self.assertEqual(bare['page'], '')

    def test_sent_and_read_like_every_form(self):
        meta = forms_api.BUILT_IN['hub_feedback']
        self.assertEqual((meta['audience'], meta['sensitive']), ('all', False))
        r = self.send(client(**LEAD), 'hub_feedback', {'kind': 'confusing', 'page': 'Set Ups', 'note': "Couldn't find breaks", 'name': 'Casey Example'},
                      {'shot': [png()]})
        self.assertEqual(r.status_code, 200, r.get_json())
        sid = r.get_json()['id']
        rec = TREE['forms']['subs']['hub_feedback'][sid]
        self.assertEqual((rec['status'], rec['values']['page'], rec['files'], rec['signedIn']['role']), ('new', 'Set Ups', {'shot': 1}, 'lead'))
        # Tim (a director), the manager PIN and the Admin Team read it; a lead doesn't.
        for who in (DIRECTOR, MANAGER, ADMIN):
            self.assertIn(sid, [i['id'] for i in client(**who).get('/api/forms/submissions?formId=hub_feedback').get_json()['items']])
        self.assertEqual(client(**LEAD).get('/api/forms/submissions').status_code, 403)
        st = client(**DIRECTOR).post(f'/api/forms/submission/hub_feedback/{sid}/status', json={'status': 'done', 'note': 'Fixed'})
        self.assertEqual(st.status_code, 200)

    def test_wiring(self):
        nav, forms = read('static', 'js', 'bottom-nav.js'), read('static', 'js', 'forms.js')
        # Hub's Feedback tile opens the form; the page before Hub or Forms is remembered.
        self.assertIn('data-hub-feedback', nav)
        self.assertIn("fmOpenForm('hub_feedback')", nav)
        self.assertIn("window.hubFeedbackPage", nav)
        self.assertIn("!['hub', 'forms'].includes(was) && PAGES[was] && Date.now() - viewSince > 1200", nav)
        # /forms#feedback opens it, a link to send the team.
        self.assertIn("{feedback: 'hub_feedback'}", forms)
        self.assertIn('fmFromHash();', forms)
        # The engine asks a function default each time the form opens.
        self.assertIn("typeof f.default === 'function'", read('static', 'forms', 'forms-engine.js'))


class SignInToSend(Base):
    """Tim, Dec 7 2026: "Can you offer an autofill option for names on forms?
    Form completion should require someone to be signed in." Every form."""

    def test_the_server_takes_a_form_only_from_someone_signed_in(self):
        hr = {'store': 'buda', 'name': 'Jordan Testcase', 'topic': 'payroll', 'question': 'x'}
        r = self.send(client(), 'ask_hr', hr)
        self.assertEqual((r.status_code, r.get_json()['error']), (401, 'Sign in to send a form.'))
        self.assertEqual(self.send(client(device='counter'), 'ask_hr', hr).status_code, 401)   # a shared device isn't a person
        self.assertEqual(self.send(client(**MEMBER), 'ask_hr', hr).status_code, 200)
        self.assertEqual(self.send(client(**MANAGER), 'ask_hr', hr).status_code, 200)        # the manager PIN counts
        sid = self.send(client(**MEMBER), 'vendor_log', {'store': 'buda', 'name': 'Riley Sample', 'vendor': 'Acme'}).get_json()['id']
        self.assertEqual(client().post(f'/api/forms/vendor_log/{sid}/stage/checkout', json={'values': {}}).status_code, 401)
        # Anonymous still keeps no name, though only someone signed in can send it.
        r = self.send(client(**MEMBER), 'harassment_report', {'anonymous': True, 'what': 'x'})
        rec = TREE['forms']['subs']['harassment_report'][r.get_json()['id']]
        self.assertNotIn('signedIn', rec)
        self.assertIsNone(rec.get('submittedBy'))

    def engine(self, signed_in):
        """The engine in node with a stub page: what a tap does signed out, and
        the name every "Your name" starts with."""
        runner = r"""
const vm=require('vm'),fs=require('fs');const R=process.argv[1];
function el(tag){return {tag,children:[],attrs:{},classList:{add(){},toggle(){},contains(){return false}},style:{},
  append(...k){k.forEach(x=>{if(x!=null)this.children.push(x)})},appendChild(x){this.children.push(x);return x},
  setAttribute(a,v){this.attrs[a]=v},getAttribute(a){return this.attrs[a]},addEventListener(){},removeEventListener(){},
  querySelector(){return null},querySelectorAll(){return []},scrollIntoView(){},focus(){},set innerHTML(v){this.children=[]},get innerHTML(){return ''},
  set textContent(v){this.children=[String(v)]},get textContent(){return this.children.map(c=>typeof c==='string'?c:c.textContent||'').join('')}};}
const doc={createElement:el,createElementNS:(n,t)=>el(t),createTextNode:t=>String(t),getElementById:()=>null,head:el('head'),body:el('body'),querySelector:()=>null};
const store={};const c={document:doc,localStorage:{getItem:k=>store[k]??null,setItem:(k,v)=>{store[k]=String(v)},removeItem:k=>{delete store[k]}},
  requestAnimationFrame:f=>0,setTimeout:()=>0,clearTimeout(){},console};c.window=c;vm.createContext(c);
vm.runInContext(fs.readFileSync(R+'/static/forms/form-definitions.js','utf8'),c);
vm.runInContext(fs.readFileSync(R+'/static/forms/forms-engine.js','utf8'),c);
const asked=[];const root=el('div');
const app=c.OpsForms.mount(root,{definitions:c.OPS_FORM_DEFINITIONS,stores:[{v:'buda',l:'Buda'}],
  signedIn:()=>SIGNED,me:()=>'Casey Example',needSignIn:d=>asked.push(d?d.id:null)});
const text=n=>typeof n==='string'?n:(n.children||[]).map(text).join(' ');
const banner=text(root).includes('Sign in to fill out a form');
app.open('ask_hr');
const find=(n,id)=>{if(!n||typeof n==='string')return null;if(n.attrs&&n.attrs.id===id)return n;for(const k of n.children||[]){const f=find(k,id);if(f)return f}return null};
const name=find(root,'of-f-name');
process.stdout.write(JSON.stringify({banner,asked,name:name?name.value||null:null}));
""".replace('SIGNED', 'true' if signed_in else 'false')
        out = subprocess.run(['node', '-e', runner, ROOT], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr[-1500:])
        return json.loads(out.stdout)

    def test_signed_out_the_form_asks_for_a_sign_in(self):
        out = self.engine(False)
        self.assertTrue(out['banner'])
        self.assertEqual(out['asked'], ['ask_hr'])      # opens once they sign in (forms.js fmPending)
        self.assertIsNone(out['name'])

    def test_signed_in_the_name_is_filled_in(self):
        out = self.engine(True)
        self.assertFalse(out['banner'])
        self.assertEqual((out['asked'], out['name']), ([], 'Casey Example'))

    def test_wiring(self):
        forms = read('static', 'js', 'forms.js')
        self.assertIn('signedIn: fmSignedIn, me: fmMe, needSignIn: fmNeedSignIn', forms)
        self.assertIn("if(fmPending && fmSignedIn() && fmApp)", forms)
        # A one-store question draws nothing (it used to print "null" on the page).
        self.assertIn('var el = renderField(f); if (el) form.append(el);', read('static', 'forms', 'forms-engine.js'))


class ApplicantQuestionnaire(Base):
    """Tim, Dec 17 2026: the store's Google form "Applicant Questionnaire",
    filled in before the 1:1 interview; he picked its own page with no
    sign-in (/apply). Every other form still takes one."""

    ANSWERS = {'email': 'sam@example.com', 'name': 'Sam Applicant', 'age16': True, 'age18': False, 'phone': '512-555-0100',
               'position': 'foh', 'location': 'either', 'mon': 'Open', 'tue': '3 PM - close', 'wed': 'Open', 'thu': 'Open', 'fri': 'Open',
               'seasonal': 'None', 'hours': '20-25', 'shirt': 'M', 'fit': 'men', 'm_waist': '32', 'agree': 'yes'}

    def test_sent_with_no_sign_in_and_read_by_directors_and_admin(self):
        meta = forms_api.BUILT_IN['applicant']
        self.assertEqual((meta['public'], meta['sensitive'], meta['files']), (True, True, {}))
        r = self.send(client(), 'applicant', self.ANSWERS)
        self.assertEqual(r.status_code, 200, r.get_json())
        sid = r.get_json()['id']
        rec = TREE['forms']['subs']['applicant'][sid]
        self.assertEqual((rec['submittedBy'], rec['values']['position']), ('Sam Applicant', 'foh'))
        self.assertNotIn('signedIn', rec)
        for who in (DIRECTOR, ADMIN):
            self.assertIn(sid, [i['id'] for i in client(**who).get('/api/forms/submissions?formId=applicant').get_json()['items']])
        self.assertNotIn(sid, [i['id'] for i in client(**MANAGER).get('/api/forms/submissions?formId=applicant').get_json()['items']])
        # No files, even if someone tries.
        self.assertEqual(self.send(client(), 'applicant', self.ANSWERS, {'x': [png()]}).status_code, 400)

    def test_with_require_sign_in_on_too(self):
        was = appmod._require_sign_in
        appmod._require_sign_in = lambda: True
        try:
            self.assertEqual(self.send(client(), 'applicant', self.ANSWERS).status_code, 200)
            r = self.send(client(), 'ask_hr', {'store': 'buda', 'name': 'Jordan Testcase', 'topic': 'payroll', 'question': 'x'})
            self.assertEqual(r.status_code, 401)
        finally:
            appmod._require_sign_in = was

    def test_its_own_page(self):
        r = client().get('/apply')
        self.assertEqual(r.status_code, 200)
        page = r.get_data(as_text=True)
        for src in ('/static/forms/form-definitions.js', '/static/forms/forms-engine.js', '/static/js/apply.js', '/static/css/apply.css'):
            self.assertIn(src, page)
        js = read('static', 'js', 'apply.js')
        self.assertIn("d.id === 'applicant'", js)
        self.assertIn('single: true', js)
        # In Forms only leaders see it, and a leader's name never fills the applicant's.
        self.assertIn('!d.public || fmIsLeader()', read('static', 'js', 'forms.js'))
        self.assertIn("opts.me && !def.public", read('static', 'forms', 'forms-engine.js'))

    def test_word_for_word_from_the_google_form(self):
        d = read('static', 'forms', 'form-definitions.js')
        for line in ('Shifts at Chick-fil-A Buda begin as early as 5:30 AM and end as late as 11:30 PM.',
                     'We require Saturdays to be open availability throughout the team to ensure rotations.',
                     'Availability changes are limited to twice per year (Fall and Spring).',
                     'Your initial availability must remain the same for your first 6 months of employment.',
                     'Kitchen team members must be 18 years of age or older.',
                     'drive.google.com/file/d/16uUPx6sDG9q9CfWE3Dxg1o7InZ6lE4kA'):
            self.assertIn(line, d)


class CertificationReview(Base):
    """Tim, Dec 17 2026: a form for certifying team members: their eval's
    score, Pathway done, green on all PEAs, recommended to certify, their IDP,
    and a picture of the paper evaluation. Leaders send it; it moves pay, so
    directors and the Admin Team read it."""

    ANSWERS = {'store': 'buda', 'employee': 'Jordan Testcase', 'level': 'cert_member', 'side': 'front', 'eval_date': '2026-12-17',
               'eval_score': 2.7, 'pathway': True, 'peas': 'yes', 'recommend': 'yes',
               'idp': 'Lead a lunch rush on iPOS.', 'name': 'Lee Lead'}

    def test_leaders_send_it_and_directors_and_admin_read_it(self):
        meta = forms_api.BUILT_IN['certification']
        self.assertEqual((meta['audience'], meta['sensitive']), ('leaders', True))
        self.assertEqual(meta['files'], {'': [['eval_photo', 'file', 4]]})
        self.assertEqual(forms_api.default_access(meta, 'certification'), {'send': 'lead', 'read': 'admin'})
        self.assertEqual(self.send(client(**MEMBER), 'certification', self.ANSWERS).status_code, 403)
        r = self.send(client(**LEAD), 'certification', self.ANSWERS, {'eval_photo': [png()]})
        self.assertEqual(r.status_code, 200, r.get_json())
        sid = r.get_json()['id']
        for who in (DIRECTOR, ADMIN):
            self.assertIn(sid, [i['id'] for i in client(**who).get('/api/forms/submissions?formId=certification').get_json()['items']])
        self.assertNotIn(sid, [i['id'] for i in client(**MANAGER).get('/api/forms/submissions?formId=certification').get_json()['items']])

    def test_the_six_things_on_it(self):
        d = read('static', 'forms', 'form-definitions.js')
        block = d[d.index("id: 'certification'"):d.index("id: 'applicant'")]
        for want in ("id: 'eval_score'", "id: 'pathway', type: 'yesno'", "id: 'peas'", "id: 'recommend'", "id: 'idp'",
                     "id: 'eval_photo', type: 'file'"):
            self.assertIn(want, block)


class CertificationPass(Base):
    """Tim, Dec 17 2026: a review with 2.5 or better, every required item yes
    and ready to proceed tells the Admin Team someone passed and their pay
    rate (and the rest) needs changing."""

    def tearDown(self):
        forms_api._changed()

    def answers(self, **kw):
        return dict(CertificationReview.ANSWERS, **kw)

    def test_the_rule(self):
        r = forms_api.cert_result
        self.assertTrue(r(self.answers())['passed'])
        self.assertTrue(r(self.answers(eval_score=2.5))['passed'])
        self.assertEqual(r(self.answers(eval_score=2.49))['missing'], ['score'])
        self.assertEqual(r(self.answers(eval_score=''))['missing'], ['score'])
        self.assertEqual(r(self.answers(pathway=False))['missing'], ['pathway'])
        self.assertEqual(r(self.answers(peas='unrated', recommend='not_yet'))['missing'], ['peas', 'recommend'])
        # The page says the same before it is sent.
        d = read('static', 'forms', 'form-definitions.js')
        for want in ('s < 2.5', "v.pathway !== true", "v.peas !== 'yes'", "v.recommend !== 'yes'"):
            self.assertIn(want, d)

    def sent(self, **kw):
        r = self.send(client(**LEAD), 'certification', self.answers(**kw))
        self.assertEqual(r.status_code, 200, r.get_json())
        forms_api._changed()
        return r.get_json()['id']

    def test_a_pass_waits_on_the_admin_team_until_every_change_is_made(self):
        sid, no = self.sent(), self.sent(eval_score=2.2)
        self.assertTrue(TREE['forms']['subs']['certification'][sid]['passed'])
        self.assertFalse(TREE['forms']['subs']['certification'][no]['passed'])
        waiting = client(**ADMIN).get('/api/home/lines').get_json().get('certs')
        self.assertEqual([c['id'] for c in waiting], [sid])
        self.assertEqual(waiting[0]['name'], 'Jordan Testcase')
        sub = client(**ADMIN).get(f'/api/forms/submission/certification/{sid}').get_json()
        self.assertTrue(sub['cert']['passed'])
        self.assertEqual([t['key'] for t in sub['cert']['todo']], ['pay', 'tell', 'level', 'cfa', 'announce'])
        self.assertEqual(client(**ADMIN).get(f'/api/forms/submission/certification/{no}').get_json()['cert']['todo'], [])
        url = f'/api/forms/submission/certification/{sid}/todo'
        self.assertEqual(client(**LEAD).post(url, json={'item': 'pay', 'done': True}).status_code, 403)
        self.assertEqual(client(**ADMIN).post(url, json={'item': 'nope', 'done': True}).status_code, 400)
        self.assertEqual(client(**ADMIN).post(f'/api/forms/submission/certification/{no}/todo', json={'item': 'pay', 'done': True}).status_code, 400)
        # The approval waits for the rest.
        self.assertEqual(client(**ADMIN).post(url, json={'item': 'level', 'done': True}).status_code, 400)
        r = client(**ADMIN).post(url, json={'item': 'pay', 'done': True}).get_json()
        self.assertEqual(r['status'], 'seen')
        self.assertEqual(r['todo'][0]['by'], 'Avery Office')
        forms_api._changed()
        self.assertEqual(len(forms_api.certs_waiting('admin')), 1)
        # The announcement waits for the approval.
        self.assertEqual(client(**ADMIN).post(url, json={'item': 'announce', 'done': True}).status_code, 400)
        r = client(**ADMIN).post(url, json={'item': 'level', 'done': True}).get_json()
        self.assertEqual(r['status'], 'seen')
        # Keys are a leader's only.
        self.assertEqual(client(**ADMIN).post(url, json={'item': 'keys', 'done': True}).status_code, 400)
        for k in ('tell', 'cfa'):
            client(**ADMIN).post(url, json={'item': k, 'done': True})
        r = client(**ADMIN).post(url, json={'item': 'announce', 'done': True}).get_json()
        self.assertEqual(r['status'], 'done')
        rec = TREE['forms']['subs']['certification'][sid]
        self.assertEqual(rec['history'][-1]['note'], 'Certification changes made')
        forms_api._changed()
        self.assertEqual(forms_api.certs_waiting('admin'), [])
        self.assertIsNone(client(**LEAD).get('/api/home/lines').get_json().get('certs'))

    def test_the_approval_makes_them_certified_on_the_hub(self):
        """Tim, Dec 18 2026: once the Admin Team confirms, the person is
        switched to the certified version of their position: their level on
        Profiles, which their Next level card and stars read."""
        sid = self.sent()
        key = appmod._profile_key('Jordan Testcase')
        TREE.setdefault('secure', {}).setdefault('teamLevels', {})[key] = {'name': 'Jordan Testcase', 'level': 'member'}
        url = f'/api/forms/submission/certification/{sid}/todo'
        client(**ADMIN).post(url, json={'item': 'pay', 'done': True})
        r = client(**ADMIN).post(url, json={'item': 'level', 'done': True})
        self.assertEqual(r.status_code, 200, r.get_json())
        lv = TREE['secure']['teamLevels'][key]
        self.assertEqual((lv['level'], lv['from'], lv['by']), ('cert_member', 'certification', 'Avery Office'))
        self.assertNotIn('was', json.dumps(r.get_json()))
        # Nothing under it comes off while it's approved.
        self.assertEqual(client(**ADMIN).post(url, json={'item': 'pay', 'done': False}).status_code, 400)
        # Taken back: the level they had, and the ticket open again.
        for k in ('tell', 'cfa', 'announce'):
            client(**ADMIN).post(url, json={'item': k, 'done': True})
        self.assertEqual(TREE['forms']['subs']['certification'][sid]['status'], 'done')
        r = client(**ADMIN).post(url, json={'item': 'level', 'done': False}).get_json()
        self.assertEqual(r['status'], 'in_progress')
        self.assertEqual(TREE['secure']['teamLevels'][key]['level'], 'member')
        # Someone with no level set before goes back to none.
        sid2 = self.sent(employee='Riley Newname', level='cert_trainer')
        url2 = f'/api/forms/submission/certification/{sid2}/todo'
        client(**ADMIN).post(url2, json={'item': 'pay', 'done': True})
        client(**ADMIN).post(url2, json={'item': 'level', 'done': True})
        k2 = appmod._profile_key('Riley Newname')
        self.assertEqual(TREE['secure']['teamLevels'][k2]['level'], 'cert_trainer')
        client(**ADMIN).post(url2, json={'item': 'level', 'done': False})
        self.assertNotIn(k2, TREE['secure']['teamLevels'])

    def test_a_leader_gets_passwords_and_keys(self):
        """Tim, Dec 23 2026: CFA permissions for the new level, and
        passwords and keys for someone becoming a leader."""
        sid = self.sent(employee='Casey Leadname', level='cert_lead')
        sub = client(**ADMIN).get(f'/api/forms/submission/certification/{sid}').get_json()
        self.assertEqual([t['key'] for t in sub['cert']['todo']], ['pay', 'tell', 'level', 'cfa', 'keys', 'announce'])
        url = f'/api/forms/submission/certification/{sid}/todo'
        self.assertEqual(client(**ADMIN).post(url, json={'item': 'keys', 'done': True}).status_code, 400)
        client(**ADMIN).post(url, json={'item': 'pay', 'done': True})
        client(**ADMIN).post(url, json={'item': 'level', 'done': True})
        for k in ('tell', 'cfa', 'announce'):
            r = client(**ADMIN).post(url, json={'item': k, 'done': True}).get_json()
        self.assertNotEqual(r['status'], 'done')
        r = client(**ADMIN).post(url, json={'item': 'keys', 'done': True}).get_json()
        self.assertEqual(r['status'], 'done')

    def test_the_messages_to_send(self):
        """Tim, Dec 23 2026: tell the person when their new pay starts and
        announce it to the team. The pay start comes from their pay rate
        marked Certified (the date only); the hub sends nothing itself."""
        sid = self.sent()
        key = appmod._profile_key('Jordan Testcase')
        TREE.setdefault('secure', {}).setdefault('payRates', {})[key] = {
            'a': {'name': 'Jordan Testcase', 'cents': 1500, 'effective': '2026-11-01', 'reason': 'Hired', 'at': 1},
            'b': {'name': 'Jordan Testcase', 'cents': 1650, 'effective': '2027-01-04', 'reason': 'Certified', 'at': 2}}
        cert = client(**ADMIN).get(f'/api/forms/submission/certification/{sid}').get_json()['cert']
        self.assertEqual(cert['payStarts'], '2027-01-04')
        self.assertNotIn('1650', json.dumps(cert))
        del TREE['secure']['payRates'][key]['b']
        cert = client(**ADMIN).get(f'/api/forms/submission/certification/{sid}').get_json()['cert']
        self.assertEqual(cert['payStarts'], '')
        # The page writes the two messages.
        js = read('static', 'js', 'certification.js')
        out = subprocess.run(['node', '-e', js.replace('window.', 'globalThis.') + """
            const m = crtMessages({employee: 'Jordan Testcase', level: 'cert_member'}, '2027-01-04');
            const n = crtMessages({employee: 'Ava Lee', level: 'cert_trainer'}, '');
            console.log(JSON.stringify([m, n]));"""], capture_output=True, text=True)
        self.assertEqual(out.returncode, 0, out.stderr)
        m, n = json.loads(out.stdout)
        self.assertIn('Hi Jordan! Congratulations on becoming a Certified Team Member.', m['tell'])
        self.assertIn('Monday, January 4', m['tell'])
        self.assertIn('with the next pay period', n['tell'])
        self.assertIn('Please join us in congratulating Jordan Testcase on becoming a Certified Team Member!', m['announce'])
        self.assertNotIn('2.7', m['announce'])

    def test_stars(self):
        js = read('static', 'js', 'certification.js')
        self.assertIn("CRT_STARS = {cert_member: 1, cert_trainer: 2, cert_lead: 3}", js)
        self.assertIn('crtStars(p.level)', read('static', 'js', 'profiles.js'))
        self.assertIn('crtStars(d.level)', read('static', 'js', 'profiles.js'))
        self.assertIn('crtStars(apMine.level)', read('static', 'js', 'me-page.js'))

    def test_wiring(self):
        js = read('static', 'js', 'certification.js')
        self.assertIn('/todo`', js)
        self.assertIn("crtTicketCard(sub)", read('static', 'js', 'forms.js'))
        self.assertIn('crtNeedsYou().forEach(add)', read('static', 'js', 'needs-you.js'))
        self.assertIn("key: 'certifications'", read('static', 'js', 'bottom-nav.js'))
        self.assertIn('open: detail', read('static', 'forms', 'forms-engine.js'))
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('/static/js/certification.js', page)
        self.assertIn('/static/css/certification.css', page)


TRAINER = {'user': {'name': 'Morgan Sample', 'role': 'trainer'}, 'teamEnds': int(time.time()) + 3600}


class FormAccess(Base):
    """Who can send each form and who reads it, set in Manage → Forms (Tim,
    Dec 17 2026: "how do i change access to form to different levels"; he
    picked a setting on every form, built-in ones too)."""
    HR = {'store': 'buda', 'name': 'Jordan Testcase', 'topic': 'payroll', 'question': 'Pay stub?'}

    def tearDown(self):
        forms_api._access_kept['data'] = None

    def access(self, c=None):
        return (c or client(**DIRECTOR)).get('/api/forms/definitions').get_json()

    def change(self, form_id, c=None, **pick):
        return (c or client(**DIRECTOR)).post(f'/api/forms/access/{form_id}', json=pick)

    def test_every_form_starts_as_it_was_built(self):
        data = self.access()
        a = data['access']
        self.assertEqual(set(a), set(forms_api.BUILT_IN))
        self.assertEqual({k: a[k]['send'] for k in ('ask_hr', 'ezcater_recon', 'termination')}, {'ask_hr': 'all', 'ezcater_recon': 'lead', 'termination': 'lead'})
        self.assertEqual({k: a[k]['read'] for k in ('ask_hr', 'injury_report', 'harassment_report')},
                         {'ask_hr': 'inbox', 'injury_report': 'admin', 'harassment_report': 'directors'})
        self.assertTrue(all(v['was'] == {'send': v['send'], 'read': v['read']} for v in a.values()))
        self.assertTrue(data['canChange'])
        self.assertFalse(self.access(client(**MANAGER))['canChange'])
        self.assertFalse(self.access(client(**MEMBER))['canChange'])

    def test_only_a_director_changes_it(self):
        self.assertEqual(self.change('ask_hr', client(**MANAGER), send='lead').status_code, 403)   # the shared PIN
        self.assertEqual(self.change('ask_hr', client(**LEAD), send='lead').status_code, 403)
        self.assertEqual(self.change('ask_hr', client(), send='lead').status_code, 403)
        self.assertEqual(self.change('nope', send='lead').status_code, 404)
        self.assertEqual(self.change('ask_hr', send='owners').status_code, 400)
        self.assertEqual(self.change('ask_hr', read='everyone').status_code, 400)
        self.assertNotIn('access', TREE.get('forms', {}))

    def test_the_applicant_form_stays_open_to_applicants(self):
        """/apply has no sign-in (#507), so who sends the Applicant
        Questionnaire can't narrow; who reads it can (batch review, Dec 17 2026)."""
        a = self.access()['access']['applicant']
        self.assertEqual((a['send'], a['read'], a.get('public')), ('all', 'admin', True))
        self.assertEqual(self.change('applicant', send='lead').status_code, 400)
        TREE.setdefault('forms', {}).setdefault('access', {})['applicant'] = {'send': 'directors', 'read': 'admin'}
        forms_api._access_kept['data'] = None
        self.assertEqual(self.access()['access']['applicant']['send'], 'all')   # a stored narrowing is ignored
        self.assertEqual(self.change('applicant', read='directors').status_code, 200)
        r = self.send(client(), 'applicant', ApplicantQuestionnaire.ANSWERS)
        self.assertEqual(r.status_code, 200, r.get_json())
        sid = r.get_json()['id']
        self.assertNotIn(sid, [i['id'] for i in client(**ADMIN).get('/api/forms/submissions?formId=applicant').get_json()['items']])
        self.assertIn(sid, [i['id'] for i in client(**DIRECTOR).get('/api/forms/submissions?formId=applicant').get_json()['items']])

    def test_who_can_send_it(self):
        for level, yes, no in (('trainer', [TRAINER, LEAD, MANAGER], [MEMBER]),
                               ('lead', [LEAD, ADMIN, MANAGER], [MEMBER, TRAINER]),
                               ('directors', [ADMIN, MANAGER, DIRECTOR], [MEMBER, TRAINER, LEAD]),
                               ('all', [MEMBER, TRAINER], [])):
            self.assertEqual(self.change('ask_hr', send=level).status_code, 200)
            for who in yes:
                self.assertEqual(self.send(client(**who), 'ask_hr', self.HR).status_code, 200, (level, who))
            for who in no:
                self.assertEqual(self.send(client(**who), 'ask_hr', self.HR).status_code, 403, (level, who))
        # A leaders-only form opened to everyone.
        self.assertEqual(self.change('ezcater_recon', send='all').status_code, 200)
        self.assertEqual(self.send(client(**MEMBER), 'ezcater_recon', {'store': 'buda', 'order_no': '1'}).status_code, 200)
        # A leader-only choice stays a leader's.
        self.assertEqual(self.send(client(**MEMBER), 'payroll_notes', {'type': 'bonus', 'bonus_amount': 5}).status_code, 403)

    def test_who_reads_it(self):
        hr = self.send(client(**MEMBER), 'ask_hr', self.HR).get_json()['id']
        harass = self.send(client(**MEMBER), 'harassment_report', {'anonymous': True, 'what': 'x'}).get_json()['id']
        ids = lambda who: [i['id'] for i in client(**who).get('/api/forms/submissions').get_json().get('items', [])]
        self.change('ask_hr', read='directors')
        self.assertEqual((ids(ADMIN), ids(MANAGER)), ([], []))
        self.assertEqual(client(**ADMIN).get(f'/api/forms/submission/ask_hr/{hr}').status_code, 403)
        self.assertIn(hr, ids(DIRECTOR))
        self.change('ask_hr', read='admin')
        self.assertEqual((ids(ADMIN), ids(MANAGER)), ([hr], []))
        self.change('harassment_report', read='admin')
        self.assertEqual(sorted(ids(ADMIN)), sorted([hr, harass]))
        self.change('harassment_report', read='inbox')
        self.assertIn(harass, ids(MANAGER))
        # A read narrower than the inbox's keeps the notes off Mine.
        client(**DIRECTOR).post(f'/api/forms/submission/ask_hr/{hr}/status', json={'status': 'in_progress', 'note': 'On it', 'by': 'Avery'})
        mine = client(**MEMBER).get('/api/forms/mine').get_json()['items']
        self.assertEqual([m['note'] for m in mine if m['id'] == hr], [''])

    def test_back_to_how_it_was_built_keeps_nothing(self):
        self.change('injury_report', send='lead', read='directors')
        self.assertEqual(TREE['forms']['access']['injury_report']['send'], 'lead')
        self.assertEqual(self.access()['access']['injury_report'], {'send': 'lead', 'read': 'directors', 'was': {'send': 'all', 'read': 'admin'}})
        self.change('injury_report', send='all', read='admin')
        self.assertNotIn('injury_report', TREE['forms'].get('access', {}))

    def test_an_added_form_too(self):
        r = client(**MANAGER).post('/api/forms/definitions', json={'title': 'Catering Check', 'fields': [{'type': 'text', 'label': 'Order'}]})
        form_id = r.get_json()['form']['id']
        self.assertEqual(self.access()['access'][form_id]['send'], 'all')
        self.change(form_id, send='trainer')
        self.assertEqual(self.send(client(**MEMBER), form_id, {}).status_code, 403)
        self.assertEqual(self.send(client(**TRAINER), form_id, {}).status_code, 200)

    def test_page_wiring(self):
        js = read('static', 'js', 'forms.js')
        for bit in ('fmAccessHtml', 'data-fm-send', 'data-fm-read', 'data-fm-acc-reset', 'hubConfirm', '/access/',
                    "fmDefs().filter(d => fmLevelOk(d.send))", 'fmLevelKey()'):
            self.assertIn(bit, js)
        self.assertNotIn('data-fm-f="audience"', js)      # one place to set it: the access list
        self.assertNotIn('confirm(', js.replace('hubConfirm(', ''))
        self.assertIn('.fm-acc-opt.is-on', read('static', 'css', 'theme-cfa.css'))
