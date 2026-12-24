"""The page's own tidying can't lose or repeat anything (Dec 23 2026 audit).

A device whose date is wrong never clears old days: it counts back from its own
date, so one set weeks ahead took this week's rosters and Set Ups off for
everyone. And the Prep Board adds its starter counts only once the store's own
section is here, or every visit to /prep added them again.

Run: python3 -m unittest discover tests   (the page code runs in node)
"""
import json
import os
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def node(code):
    out = subprocess.run(['node', '-e', code, ROOT], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


class WrongDate(unittest.TestCase):
    def test_only_a_right_date_is_trusted(self):
        src = read('static', 'js', 'storage.js')
        clock = src[src.index('let serverClockOffset'):src.index('// timeoutMs: give up')]
        out = node(clock + r"""
          const day = 864e5, out = {before: deviceDateTrusted()};
          const at = ms => { const t = Date.now(); serverClockNote(t + ms, t, t); return deviceDateTrusted(); };
          out.right = at(0); out.minutes = at(20 * 6e4);
          out.ahead = at(-19 * day); out.behind = at(19 * day); out.yesterday = at(day);
          process.stdout.write(JSON.stringify(out));""")
        self.assertEqual(out, {'before': False, 'right': True, 'minutes': True, 'ahead': False, 'behind': False, 'yesterday': False})

    def test_the_load_clears_nothing_on_a_wrong_date(self):
        src = read('static', 'js', 'storage.js')
        load = src[src.index('async function loadState('):src.index('// Puts saved data into')]
        self.assertRegex(load, r'if\(data && !deviceDateTrusted\(\)\) calcStreak\(\);')
        guard = load.index('!deviceDateTrusted()')
        for job in ('archiveSetupHistory()', 'pruneOldDateData()', 'pruneZoneChecklistData()', 'pruneTrainPairs()', 'fsPruneOldWalkthroughs()'):
            self.assertGreater(load.index(job), guard, job)
        self.assertIn('deviceDateTrusted()) && wastePruneOld()', read('static', 'js', 'waste-dash.js'))


class StarterCounts(unittest.TestCase):
    def test_added_once_and_only_over_the_stores_own_section(self):
        out = node(r"""
const fs = require('fs'), vm = require('vm');
const js = n => fs.readFileSync(process.argv[1] + '/static/js/' + n, 'utf8');
const el = {addEventListener(){}, innerHTML: ''};
const ctx = {console, today: '2026-12-23', entries: [], products: [], stateVersions: {}, saves: 0, document: {getElementById: () => el, querySelectorAll: () => []},
  localStorage: {getItem: () => null, setItem(){}}, toLocalISODate: d => d.toISOString().slice(0, 10), escapeHtml: String,
  getInitials: () => '', ptRenderPage: () => '', prepTimers: []};
ctx.saveState = async () => { ctx.saves++; };
vm.createContext(ctx);
vm.runInContext(js('spanish.js'), ctx);
vm.runInContext(js('prep-board.js').replace(/^let /mg, 'var ').replace(/^const /mg, 'var '), ctx);
(async () => {
  const n = () => [ctx.prepSoldEntries.length > 0, ctx.saves];
  const out = {};
  ctx.renderPrepBoard(); await 0; out.early = n();              // before the saved data is in
  ctx.stateVersions.prep = '?';
  ctx.renderPrepBoard(); await 0; out.noServer = n();           // the server couldn't be reached
  ctx.stateVersions.prep = 'v1'; ctx.prepHistorySeeded = true;
  ctx.renderPrepBoard(); await 0; out.seeded = [ctx.prepSoldEntries.length > 0];
  ctx.prepHistorySeeded = false;
  await ctx.pbSeedHistoryIfNeeded(); const first = ctx.prepSoldEntries.length;
  await ctx.pbSeedHistoryIfNeeded();
  out.fresh = [first > 0, ctx.prepSoldEntries.length === first];
  process.stdout.write(JSON.stringify(out));
})();""")
        self.assertEqual(out, {'early': [False, 0], 'noServer': [False, 0], 'seeded': [False], 'fresh': [True, True]})


if __name__ == '__main__':
    unittest.main()
