"""View as "keeps causing a freeze of the app" (Tim, Dec 13 2026). Three
things that held the page up while viewing as someone, each run here in
node with the page's own code:

- a save put back while viewing opened the sign-in sheet over the page (its
  Sign out signed the viewer out for real): under View as it is a line
  instead (sign-in.js siOpen);
- the viewer's own change still saving as the view started was put back by
  the next save: the sheet lets it finish first, a few seconds at most
  (view-as.js vaGo);
- Scoreboards → Waste, a team member's first tab, asked for the waste rows
  again on every draw when the read failed, dozens of times a second: a
  failed read waits a minute (waste-period.js wpFetch).

Run: python3 -m unittest discover tests
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


def fn(src, name):
    """One top-level function of a page file, as written."""
    m = re.search(r'^(async )?function ' + name + r'\(.*?^}\n', src, re.S | re.M)
    assert m, name
    return m.group(0)


def node(script):
    out = subprocess.run(['node', '-e', script], capture_output=True, text=True, check=True, timeout=30)
    return json.loads(out.stdout.strip().splitlines()[-1])


class NoSignInSheetWhileViewing(unittest.TestCase):
    def test_a_line_not_the_sheet(self):
        src = fn(read('static', 'js', 'sign-in.js'), 'siOpen')
        got = node("""
          let viewing = true, toasts = [], opened = 0, siReason = '', siIdentity = {required: false};
          const vaActive = () => viewing;
          const showToast = m => toasts.push(m);
          const siDraw = () => {};
          const sheet = {classList: {add: () => { opened++; }}};
          const document = {getElementById: id => id === 'siSheet' ? sheet : null};
          const siSignedIn = () => true;
          """ + src + """
          siOpen('You’re viewing as someone else, so changes aren’t saved.');
          siOpen();
          const whileOn = {opened, toasts: toasts.slice()};
          viewing = false;
          siOpen('Sign in first.');
          console.log(JSON.stringify({whileOn, after: opened}));
        """)
        self.assertEqual(got['whileOn']['opened'], 0)
        self.assertEqual(got['whileOn']['toasts'], ['You’re viewing as someone else, so changes aren’t saved.'])
        self.assertEqual(got['after'], 1)      # signed in as themselves, the sheet as before


class OwnChangesGoOutFirst(unittest.TestCase):
    SRC = read('static', 'js', 'view-as.js')

    def run_go(self, unsent, save_ms):
        go = re.search(r'let vaGoing = false;.*?\nconst VA_SAVE_WAIT_MS = \d+;\n', self.SRC, re.S).group(0)
        return node("""
          let vaAs = null, log = [], unsent = %s;
          const stateHasUnsent = () => unsent;
          const saveState = () => { log.push('save'); return new Promise(r => setTimeout(() => { unsent = false; log.push('saved'); r(); }, %d)); };
          const vaStart = (role, name) => log.push('start ' + role + ' ' + name);
          %s
          const t0 = Date.now();
          vaGo('member', 'Ana Ruiz'); if(unsent) vaGo('member', 'Ana Ruiz');   // a second tap while it waits does nothing
          setTimeout(() => { console.log(JSON.stringify({log, ms: Date.now() - t0})); process.exit(0); }, 4600);
        """ % ('true' if unsent else 'false', save_ms, go))

    def test_waits_for_the_save(self):
        got = self.run_go(True, 300)
        self.assertEqual(got['log'], ['save', 'saved', 'start member Ana Ruiz'])

    def test_nothing_to_send_starts_at_once(self):
        got = self.run_go(False, 300)
        self.assertEqual(got['log'], ['start member Ana Ruiz'])

    def test_a_save_that_hangs_waits_a_few_seconds_only(self):
        got = self.run_go(True, 60000)
        self.assertEqual(got['log'], ['save', 'start member Ana Ruiz'])

    def test_the_sheet_uses_it(self):
        self.assertEqual(self.SRC.count('vaGo(vaPick.role, vaPick.name);'), 2)
        self.assertNotIn('vaStart(vaPick.role, vaPick.name);', self.SRC)


class WasteRowsWaitAfterAFailure(unittest.TestCase):
    def test_one_read_a_minute_when_it_fails(self):
        src = read('static', 'js', 'waste-period.js')
        head = re.search(r'^let wpServer = null.*?^const WP_RETRY_MS = .*?;\n', src, re.S | re.M).group(0)
        ttl = re.search(r'^const WP_TTL = .*?;\n', src, re.M).group(0)
        got = node("""
          let reads = 0, ok = false, drawn = 0;
          const API_BASE = '', launchManager = false;
          const hubLockedOut = () => false;
          const fetch = async () => { reads++; return ok ? {ok: true, json: async () => ({rows: [['2026-12-01']], from: '2026-09-14'})} : {ok: false}; };
          const renderWastePeriod = () => { drawn++; };
          const document = {getElementById: () => ({classList: {contains: () => true}})};
          """ + ttl + head + fn(src, 'wpWholeLog') + fn(src, 'wpFetch') + """
          (async () => {
            await wpFetch(); await wpFetch(); await wpFetch();     // a draw after each answer
            const failed = reads;
            await wpFetch(true);                                   // a tap on its own asks again
            const forced = reads;
            ok = true; wpFailedAt = Date.now() - WP_RETRY_MS - 1;  // a minute later it works
            await wpFetch(); await wpFetch();
            console.log(JSON.stringify({failed, forced, after: reads, rows: wpServer.length}));
          })();
        """)
        self.assertEqual(got['failed'], 1)
        self.assertEqual(got['forced'], 2)
        self.assertEqual(got['after'], 3)
        self.assertEqual(got['rows'], 1)


class TeamListAsksOnce(unittest.TestCase):
    def test_a_reply_without_the_list_is_not_asked_again(self):
        src = read('static', 'js', 'team-list.js')
        self.assertIn("if(!loaded && !(typeof hcData !== 'undefined' && hcData) && typeof hcLoad === 'function') hcLoad();", src)


if __name__ == '__main__':
    unittest.main()
