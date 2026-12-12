"""Where each request stands, for the team (Tim, Dec 11 2026: "make it plainly
obvious which items have been moved to in-progress, done ... visibility from
our team to know what tasks she is working on and the progress of each one";
"Only repair or supply requests should go on the shared board for now").

forms_api.py keeps the steps (Sent, Seen, Working on it, Waiting on what,
Done); /api/forms/board shows repair and supply requests to everyone signed
in, never who sent them; /api/forms/mine shows a person what they sent.

Run: python3 -m unittest discover tests
"""
import os
import time
import unittest

from test_forms import ADMIN, DIRECTOR, LEAD, MANAGER, MEMBER, TREE, Base, client, png, read
import forms_api

REPAIR = {'store': 'buda', 'name': 'Jordan Testcase', 'kind': 'repair', 'what': 'Walk-in door gasket', 'area': 'kitchen',
          'urgency': 'slowing', 'details': 'Torn'}
SUPPLY = {'store': 'buda', 'name': 'Jordan Testcase', 'kind': 'supplies',
          'items': [{'item': 'Sanitizer buckets', 'qty': '6'}, {'item': 'Gloves', 'qty': '2'}, {'item': 'Towels', 'qty': '1'}]}


class Steps(Base):
    def setUp(self):
        super().setUp()
        self.repair = self.send(client(**MEMBER), 'repair_request', REPAIR, {'photos': [png()]}).get_json()['id']
        self.supply = self.send(client(**LEAD), 'repair_request', dict(SUPPLY, name='Casey Example')).get_json()['id']
        self.hr = self.send(client(**MEMBER), 'ask_hr', {'store': 'buda', 'name': 'Jordan Testcase', 'question': 'Pay stub?'}).get_json()['id']
        self.injury = self.send(client(**MEMBER), 'injury_report', {'store': 'buda', 'name': 'Jordan Testcase'}).get_json()['id']
        self.harass = self.send(client(**MEMBER), 'harassment_report', {'anonymous': True, 'what': 'x'}).get_json()['id']

    def move(self, c, form, sid, **body):
        return c.post(f'/api/forms/submission/{form}/{sid}/status', json=body)

    def test_opening_it_marks_it_seen_once(self):
        sub = client(**ADMIN).get(f'/api/forms/submission/repair_request/{self.repair}').get_json()
        self.assertEqual((sub['status'], sub['history'][-1]['status'], sub['history'][-1]['by'], sub['onBoard']), ('seen', 'seen', 'Avery Office', True))
        client(**ADMIN).get(f'/api/forms/submission/repair_request/{self.repair}')
        self.assertEqual(len(TREE['forms']['subs']['repair_request'][self.repair]['history']), 1)   # not again
        self.assertEqual(forms_api.waiting_count('admin'), 4)    # seen still waits on her: this one, the supply, the HR question, the injury report
        self.assertEqual(client(**LEAD).get(f'/api/forms/submission/repair_request/{self.repair}').status_code, 403)

    def test_moves_and_what_it_waits_on(self):
        c = client(**ADMIN)
        self.assertEqual(self.move(c, 'repair_request', self.repair, status='new').status_code, 400)     # Sent and Seen aren't picked
        self.assertEqual(self.move(c, 'repair_request', self.repair, status='waiting').status_code, 400)  # waiting on what?
        self.assertEqual(self.move(c, 'repair_request', self.repair, status='waiting', waitingOn='moon').status_code, 400)
        self.assertEqual(self.move(c, 'repair_request', self.repair, status='waiting', waitingOn='vendor', note='Hobart Thursday').status_code, 200)
        rec = TREE['forms']['subs']['repair_request'][self.repair]
        self.assertEqual((rec['status'], rec['waitingOn'], rec['history'][-1]['waitingOn']), ('waiting', 'vendor', 'vendor'))
        self.assertEqual(self.move(c, 'repair_request', self.repair, status='done').status_code, 200)
        rec = TREE['forms']['subs']['repair_request'][self.repair]
        self.assertEqual((rec['status'], rec.get('waitingOn')), ('done', None))
        self.assertEqual(self.move(client(**LEAD), 'repair_request', self.supply, status='done').status_code, 403)   # leads don't read the inbox

    def test_the_inbox_lists_open_ones(self):
        self.move(client(**ADMIN), 'ask_hr', self.hr, status='done')
        r = client(**ADMIN).get('/api/forms/submissions?status=active').get_json()['items']
        self.assertEqual(sorted(i['id'] for i in r), sorted([self.repair, self.supply, self.injury]))
        self.assertEqual({i['id']: i['onBoard'] for i in r}[self.repair], True)

    def test_the_board(self):
        self.assertEqual(client().get('/api/forms/board').status_code, 401)
        self.move(client(**ADMIN), 'repair_request', self.repair, status='in_progress', note='Calling Hobart', by='Avery Office')
        for c in (client(**MEMBER), client(**LEAD), client(**MANAGER)):
            r = c.get('/api/forms/board')
            self.assertEqual(r.status_code, 200)
        items = r.get_json()['items']
        # Repairs and supplies only (Tim), never who sent them.
        self.assertEqual(sorted(i['id'] for i in items), sorted([self.repair, self.supply]))
        self.assertNotIn('Jordan', str(items))
        self.assertNotIn('Casey', str(items))
        one = {i['id']: i for i in items}
        self.assertEqual((one[self.repair]['title'], one[self.repair]['status'], one[self.repair]['note'], one[self.repair]['by'], one[self.repair]['area']),
                         ('Walk-in door gasket', 'in_progress', 'Calling Hobart', 'Avery', 'Kitchen'))
        self.assertEqual(one[self.supply]['title'], 'Supplies: Sanitizer buckets, Gloves +1 more')
        # Done stays a week.
        self.move(client(**ADMIN), 'repair_request', self.repair, status='done')
        TREE['forms']['subs']['repair_request'][self.repair]['history'][-1]['at'] -= 8 * 86400000
        forms_api._changed()
        self.assertEqual([i['id'] for i in client(**MEMBER).get('/api/forms/board').get_json()['items']], [self.supply])

    def test_mine(self):
        self.assertEqual(client().get('/api/forms/mine').status_code, 401)
        self.assertEqual(client(**MANAGER).get('/api/forms/mine').status_code, 401)    # the shared PIN has no "me"
        self.move(client(**DIRECTOR), 'injury_report', self.injury, status='in_progress', note='Private detail about the injury')
        self.move(client(**ADMIN), 'ask_hr', self.hr, status='waiting', waitingOn='director', note='Asking Tim')
        items = client(**MEMBER).get('/api/forms/mine').get_json()['items']
        # Their own, the anonymous report never (it has no name), the lead's supply request not.
        self.assertEqual(sorted(i['id'] for i in items), sorted([self.repair, self.hr, self.injury]))
        one = {i['id']: i for i in items}
        self.assertEqual((one[self.hr]['status'], one[self.hr]['waitingOn'], one[self.hr]['note']), ('waiting', 'director', 'Asking Tim'))
        self.assertEqual(one[self.hr]['onBoard'], False)
        # A sensitive form shows its steps, never its notes.
        self.assertEqual(one[self.injury]['status'], 'in_progress')
        self.assertNotIn('Private detail', str(one[self.injury]))
        self.assertEqual([i['id'] for i in client(**LEAD).get('/api/forms/mine').get_json()['items']], [self.supply])

    def test_one_of_your_own_in_full(self):
        url = f'/api/forms/mine/repair_request/{self.repair}'
        self.assertEqual(client().get(url).status_code, 401)
        self.assertEqual(client(**MANAGER).get(url).status_code, 401)
        self.assertEqual(client(**LEAD).get(url).status_code, 404)              # someone else's
        self.assertEqual(client(**MEMBER).get(f'/api/forms/mine/repair_request/{self.supply}').status_code, 404)
        self.assertEqual(client(**MEMBER).get(f'/api/forms/mine/harassment_report/{self.harass}').status_code, 404)
        sub = client(**MEMBER).get(url).get_json()
        self.assertEqual(sub['values']['what'], REPAIR['what'])
        self.assertEqual(sub['files'], {'photos': 1})
        self.assertEqual(client(**MEMBER).get(f'/api/forms/mine/file/repair_request/{self.repair}/photos/0').status_code, 200)
        self.assertEqual(client(**LEAD).get(f'/api/forms/mine/file/repair_request/{self.repair}/photos/0').status_code, 404)
        # Opening your own never marks it Seen (only the inbox does).
        self.assertEqual(sub['status'], 'new')
        # A sensitive form: your answers, its steps, never its notes.
        self.move(client(**DIRECTOR), 'injury_report', self.injury, status='in_progress', note='Private detail')
        inj = client(**MEMBER).get(f'/api/forms/mine/injury_report/{self.injury}').get_json()
        self.assertEqual(inj['history'][-1]['status'], 'in_progress')
        self.assertNotIn('Private detail', str(inj))

    def test_a_kept_read_is_dropped_on_a_change(self):
        reads = []
        real = forms_api.db.reference
        forms_api.db.reference = lambda p: reads.append(p) or real(p)
        client(**MEMBER).get('/api/forms/board'); client(**MEMBER).get('/api/forms/board'); client(**MEMBER).get('/api/forms/mine')
        self.assertEqual(reads.count('forms/subs'), 1)
        self.move(client(**ADMIN), 'repair_request', self.repair, status='in_progress')
        self.assertEqual(client(**MEMBER).get('/api/forms/board').get_json()['items'][0]['status'], 'in_progress')


class Wiring(unittest.TestCase):
    def test_the_page(self):
        page, forms, board = read('cfa-buda-ops-hub-complete.html'), read('static', 'js', 'forms.js'), read('static', 'js', 'form-board.js')
        self.assertIn('<script src="/static/js/forms.js" defer></script>\n<script src="/static/js/form-board.js" defer></script>', page)
        self.assertIn('<link rel="stylesheet" href="/static/css/form-board.css">', page)
        self.assertIn('id="formsBoard"', page)
        for tab in ("['board', FM_BOARD_NAME]", "const FM_BOARD_NAME = 'All Tickets';", "['mine', 'Mine']", "'Send a form'", "['inbox', 'Inbox']"):
            self.assertIn(tab, forms)
        self.assertIn('${FM_ENDPOINT}/${which}', board)
        # Send a form comes first and is where Forms opens (Tim, Dec 12 2026).
        self.assertIn("const tabs = [['fill',", forms)
        self.assertIn("? 'inbox' : 'fill';", forms)
        self.assertEqual(forms_api.BOARD_FORMS, ('repair_request',))

    def test_one_tap_in_the_inbox(self):
        eng = read('static', 'forms', 'forms-engine.js')
        for s in ("'Start it'", "'Back on it'", "'Waiting…'", "'Done'", "waitingBox(", "status: 'active'"):
            self.assertIn(s, eng)
        # The engine's and the server's waiting reasons are the same.
        for k in forms_api.WAITING_ON:
            self.assertIn(f"{{ v: '{k}'", eng)
            self.assertIn(f"{k}:", board_js())

    def test_quick_tiles_name_real_forms(self):
        import re
        js = read('static/js/forms.js')
        defs = read('static/forms/form-definitions.js')
        ids = re.findall(r"\{id: '([a-z_]+)'", js.split('const FM_QUICK')[1].split('];')[0])
        self.assertEqual(len(ids), 4)
        for i in ids:
            self.assertIn("id: '%s'" % i, defs.replace('id:"', "id: '").replace("id:'", "id: '"))
        self.assertIn('quick: FM_QUICK', js)
        eng = read('static/forms/forms-engine.js')
        self.assertIn('openForm(def, stageId, record, preset)', eng)

    def test_open_requests_line_over_send(self):
        js = read('static/js/form-board.js')
        self.assertIn('function fbMineLineHtml(items)', js)
        self.assertIn("if(!live.length) return '';", js)          # nothing when none are open
        self.assertIn("await fbLoad('mine');", js)                # Mine's own read, no new one
        self.assertIn('id="formsMineLine"', read('cfa-buda-ops-hub-complete.html'))
        self.assertIn("fmMode === 'fill' && fmCanMine()", read('static/js/forms.js'))

    def test_your_own_request_in_full(self):
        api = read('forms_api.py')
        self.assertIn("@app.route('/api/forms/mine/<form_id>/<sub_id>', methods=['GET'])", api)
        self.assertIn("@app.route('/api/forms/mine/file/<form_id>/<sub_id>/<field>/<int:i>', methods=['GET'])", api)
        self.assertIn("rec.get('anonymous') or who != name", api)   # never an anonymous report, never someone else's
        js = read('static/js/form-board.js')
        self.assertIn('fbAnsEngine.answers(sub)', js)
        self.assertIn('answersOnly: true', js)
        eng = read('static/forms/forms-engine.js')
        self.assertIn('if (!opts.answersOnly) list();', eng)

    def test_computer_tabs_never_overlap(self):
        css = read('static/css/theme-cfa.css')
        self.assertIn('.tabs .tab,.tabs .tab-group{flex:1 1 auto;min-width:max-content;}', css)

    def test_forms_always_a_go_to(self):
        nav = read('static/js/bottom-nav.js')
        self.assertIn("const GOTOS_PINNED = ['forms'];", nav)
        self.assertIn('GOTOS_PINNED.forEach(v => { if(ok(v)', nav)

    def test_no_null_passed_to_append(self):
        # The DOM's own append() writes null as the word "null" (h() skips it,
        # append doesn't): every signed-in person saw "null" under Forms.
        import re
        eng = read('static', 'forms', 'forms-engine.js')
        found = []
        for m in re.finditer(r'\.append\(', eng):
            i, depth = m.end(), 1
            while depth and i < len(eng):
                depth += {'(': 1, ')': -1}.get(eng[i], 0)
                i += 1
            top = eng[m.end():i - 1]
            prev = None
            while prev != top:
                prev, top = top, re.sub(r'\([^()]*\)', '', top)
            if re.search(r'\bnull\b', top):
                found.append(eng.count('\n', 0, m.start()) + 1)
        self.assertEqual(found, [])

    def test_colours_are_tokens(self):
        css = read('static', 'css', 'form-board.css')
        self.assertNotRegex(css.replace('#fff', ''), r'#[0-9A-Fa-f]{3,6}\b')


def board_js():
    return read('static', 'js', 'form-board.js')


if __name__ == '__main__':
    unittest.main()
