"""The change order (Tim, Oct 20 2026): Aaliyah orders the change fund's
bills and coin from the bank. From the leaders' safe counts: what's on hand
of each bill and roll, a par she sets once, the order (par minus on hand,
rounded up to how the bank sells it), and how long each lasts at the pace
the counts show.

Run: python3 -m unittest discover tests
Runs static/js/safe-order.js in node. Names are made up.
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DAY = 86400000
NOW = 1792512000000          # a fixed "now" for the cases


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const el = {addEventListener(){}, innerHTML: ''};
const ctx = {document: {getElementById: () => el}, console};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const c = JSON.parse(fs.readFileSync(0, 'utf8'));
const m = ctx.soModel(c.counts, c.settings, c.now);
process.stdout.write(JSON.stringify({rows: m.rows.map(r => [r.key, r.onHand, r.perDay === null ? null : Math.round(r.perDay * 10) / 10, r.most, r.order, r.dollars, r.daysLeft === null ? null : Math.round(r.daysLeft * 10) / 10, r.atDelivery, r.buildTo]),
  lead: m.lead,
  total: m.total, latest: m.latest && m.latest.shift, text: ctx.soOrderText(m, 'Tue, Oct 20')}));
"""


def model(counts, settings=None):
    out = subprocess.run(['node', '-e', RUNNER, os.path.join(ROOT, 'static', 'js', 'safe-order.js')],
                         input=json.dumps({'counts': counts, 'settings': settings or {}, 'now': NOW}), capture_output=True, text=True, check=True)
    d = json.loads(out.stdout)
    d['by'] = {r[0]: r[1:] for r in d['rows']}
    return d


def count(days_ago, shift, ones, fives, quarters, twenties=None, hours=0):
    bills = {'1': ones, '5': fives * 5}
    if twenties is not None:
        bills['20'] = twenties * 20
    return {'timestamp': NOW - days_ago * DAY + hours * 3600000, 'shift': shift, 'countedBy': 'Jordan Testcase',
            'bills': bills, 'coinRolls': {'Quarters': quarters}, 'total': 0}


# A week of closing counts: $1s fall 20 a day, then an order of 200 lands on
# day 3 (a rise: not use); $5s fall 4 a day; quarters 1 roll a day.
WEEK = [count(7 - i, 'Closing Count', ones, 80 - 4 * i, 30 - i, twenties=40 + 2 * i)
        for i, ones in enumerate([300, 280, 260, 440, 420, 400, 380, 360])]


class OnHandAndPace(unittest.TestCase):
    def test_on_hand_is_the_latest_count(self):
        d = model(list(reversed(WEEK)))                              # any order in, time order used
        self.assertEqual(d['latest'], 'Closing Count')
        self.assertEqual(d['by']['1'][0], 360)
        self.assertEqual(d['by']['5'][0], 52)                       # $260 in fives
        self.assertEqual(d['by']['Quarters'][0], 23)
        self.assertEqual(d['by']['Nickels'][0], 0)                  # counted, none

    def test_pace_counts_drops_not_orders_coming_in(self):
        d = model(WEEK)
        # $1s: 20 a day (the jump from 260 to 440 is an order, not use).
        self.assertEqual(d['by']['1'][1], 20.0)
        self.assertEqual(d['by']['1'][5], 18.0)                     # 360 on hand ÷ 20 a day
        self.assertEqual(d['by']['5'][1], 4.0)
        self.assertEqual(d['by']['Quarters'][1], 1.0)
        self.assertEqual(d['by']['20'][1], 0.0)                     # twenties only rise: no use, no run-out
        self.assertIsNone(d['by']['20'][5])
        self.assertEqual(d['by']['1'][2], 440)                      # the most held in four weeks: the suggested par

    def test_not_enough_counts_for_a_pace(self):
        d = model(WEEK[-2:])
        self.assertIsNone(d['by']['1'][1])
        self.assertIsNone(d['by']['1'][5])
        # Counts older than four weeks don't set the pace.
        old = [dict(c, timestamp=c['timestamp'] - 40 * DAY) for c in WEEK[:5]]
        self.assertIsNone(model(old + WEEK[-2:])['by']['1'][1])

    def test_older_counts_in_bill_counts(self):
        d = model([{'timestamp': NOW - DAY, 'shift': 'Opening Count', 'denoms': {'1': 150, '10': 12}, 'coinRolls': {'Dimes': 4}}])
        self.assertEqual((d['by']['1'][0], d['by']['10'][0], d['by']['Dimes'][0]), (150, 12, 4))


class TheOrder(unittest.TestCase):
    def test_par_minus_on_hand_rounded_to_how_the_bank_sells_it(self):
        # An older par (a count, not dollars), ordered the day it arrives.
        d = model(WEEK, {'par': {'1': 500, '5': 100, 'Quarters': 40, '20': 30}, 'step': {'1': 100, 'Quarters': 10}, 'leadDays': 0})
        self.assertEqual(d['by']['1'][3:5], [200, 200])             # need 140 → straps of 100 → 200 bills, $200
        self.assertEqual(d['by']['5'][3:5], [48, 240])              # need 48 fives, $240
        self.assertEqual(d['by']['Quarters'][3:5], [20, 200])       # need 17 rolls → boxes of 10 → 20 rolls, $200
        self.assertEqual(d['by']['20'][3:5], [0, 0])                # 54 on hand, over par
        self.assertEqual(d['total'], 640)
        # The order in dollars only (Tim: no bundles).
        self.assertEqual(d['text'], 'Change order, Chick-fil-A Buda, Tue, Oct 20\n$1: $200\n$5: $240\nQuarters: $200\nTotal: $640')

    def test_build_to_in_dollars_counting_what_goes_out_before_delivery(self):
        """Tim, Oct 20 2026: order back up to the build-to, taking into account
        how fast the bills go out between ordering and delivery."""
        d = model(WEEK, {'buildTo': {'1': 500, '5': 500, 'Quarters': 400, '20': 600}, 'step': {'1': 100, 'Quarters': 10}, 'leadDays': 3})
        self.assertEqual(d['lead'], 3)
        # $1s: 360 on hand, 20 a day for 3 days → 300 left at delivery; build to 500 → 200, in straps of 100.
        self.assertEqual(d['by']['1'][6:8], [300, 500])
        self.assertEqual(d['by']['1'][3:5], [200, 200])
        # $5s: 52 on hand, 4 a day → 40 at delivery; $500 = 100 bills → 60 bills, $300.
        self.assertEqual(d['by']['5'][6:8], [40, 500])
        self.assertEqual(d['by']['5'][3:5], [60, 300])
        # Quarters: 23 rolls, 1 a day → 20; $400 = 40 rolls → 20 rolls in boxes of 10.
        self.assertEqual(d['by']['Quarters'][3:5], [20, 200])
        # $20s don't run down: 54 on hand, build to $600 = 30 → nothing.
        self.assertEqual(d['by']['20'][3:5], [0, 0])
        self.assertEqual(d['total'], 700)
        # The store's two days from ordering to delivery (Tim) until another is saved. Never below zero at delivery.
        d = model(WEEK, {'buildTo': {'1': 500}})
        self.assertEqual((d['lead'], d['by']['1'][6]), (2, 320))
        d = model(WEEK, {'buildTo': {'1': 500}, 'leadDays': 30})
        self.assertEqual((d['by']['1'][6], d['by']['1'][3]), (0, 500))

    def test_the_stores_build_tos_until_others_are_saved(self):
        """Tim's sheet (Oct 20 2026): $5 $1,000 · $1 $520 · quarters $300 ·
        dimes $200 · nickels $80 · pennies $0."""
        d = model(WEEK)
        self.assertEqual({k: v[7] for k, v in d['by'].items() if v[7]}, {'5': 1000, '1': 520, 'Quarters': 300, 'Dimes': 200, 'Nickels': 80})
        # $1s: 360 on hand, 20 a day for the 2 days to delivery → 320; 520 − 320 = 200 bills.
        self.assertEqual(d['by']['1'][3:5], [200, 200])
        self.assertEqual(d['by']['5'][3:5], [156, 780])           # 52 on hand − 8 by delivery = 44; 200 − 44
        self.assertEqual(d['by']['10'][3:5], [0, 0])              # no $10s or $20s on the sheet
        # How the bank sells them: $1s in bundles of 100, $5s and coin in any amount.
        d = model([dict(WEEK[-1], bills={'1': 300, '5': 260})], {})
        self.assertEqual(d['by']['1'][3], 300)                    # need 220 → 3 bundles
        self.assertEqual(d['by']['5'][3], 148)                    # 200 − 52, not rounded
        self.assertEqual(d['by']['Quarters'][3], 7)               # 30 − 23 rolls
        self.assertIn('$1: $300\n$5: $740\nNickels: $80\nDimes: $200\nQuarters: $70\n', d['text'])   # smallest first
        # Saved build-tos replace the sheet's.
        d = model(WEEK, {'buildTo': {'1': 400}})
        self.assertEqual({k: v[7] for k, v in d['by'].items() if v[7]}, {'1': 400})

    def test_no_counts_no_order(self):
        d = model([])
        self.assertEqual(d['total'], 0)
        self.assertEqual(d['text'], '')

    def test_no_counts(self):
        d = model([], {'par': {'1': 500}})
        self.assertIsNone(d['latest'])
        self.assertEqual(d['by']['1'][0], None)
        self.assertEqual(d['total'], 0)


class Wiring(unittest.TestCase):
    def test_saved_and_shown_to_directors_only(self):
        app = read('app.py')
        self.assertRegex(app, r"'manager': \[[^\]]*'safeOrderSettings'")
        self.assertRegex(read('static', 'js', 'storage.js'), r"manager: \[[^\]]*'safeOrderSettings'")
        manager_only = app.split('MANAGER_ONLY_KEYS = {')[1].split('}')[0]
        self.assertIn("'safeOrderSettings'", manager_only)                  # only a manager session changes the pars
        js = read('static', 'js', 'safe-order.js')
        self.assertIn("if(typeof launchManager === 'undefined' || !launchManager){ root.innerHTML = ''; return; }", js)
        page = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('<div id="safeOrderRoot"></div>', page)
        self.assertIn('<script src="/static/js/fohoe-and-safecount.js" defer></script>\n<script src="/static/js/safe-order.js" defer></script>', page)
        self.assertIn("if(typeof renderSafeOrder === 'function') renderSafeOrder();", read('static', 'js', 'fohoe-and-safecount.js'))
        css = read('static', 'css', 'theme-cfa.css')
        self.assertIn('#safeOrderRoot:empty{display:none;}', css)
        # The count form and its log list bills smallest first (Tim, Oct 21 2026).
        grid = page.split('id="denomGrid"')[1].split('class="scf-total"')[0]
        self.assertEqual(re.findall(r'class="denom-input" data-value="(\d+)"', grid), ['1', '5', '10', '20', '50', '100'])
        self.assertIn("Object.entries(entry.bills).sort((a, b) => a[0] - b[0])", read('static', 'js', 'fohoe-and-safecount.js'))
        coins = page.split('id="coinGrid"')[1].split('id="denomGrid"')[0]
        self.assertEqual(re.findall(r'<label for="\w+">(\w+)</label>', coins), ['Nickels', 'Dimes', 'Quarters'])
        self.assertIn("const SC_ROLL_ORDER = ['Nickels', 'Dimes', 'Quarters'];", read('static', 'js', 'fohoe-and-safecount.js'))
        self.assertFalse(re.search(r'[\U0001F300-\U0001FAFF]', js))          # line icons, never emoji


if __name__ == '__main__':
    unittest.main()


LESS_OPEN = r"""
const fs = require('fs'), vm = require('vm');
const el = {addEventListener(){}, innerHTML: ''};
const ctx = {document: {getElementById: () => el}, console, today: '2026-10-23', escapeHtml: s => String(s), toLocalISODate: d => d.toISOString().slice(0, 10)};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const c = JSON.parse(fs.readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify(vm.runInContext('(' + c.op + ')', ctx)(c)));
"""


def js(op, **extra):
    out = subprocess.run(['node', '-e', LESS_OPEN, os.path.join(ROOT, 'static', 'js', 'safe-order.js')],
                         input=json.dumps(dict(extra, op=op)), capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


class OnItsWay(unittest.TestCase):
    """Tim, Oct 23 2026: the change order on its way, and what it means for the next one."""

    def test_the_next_order_counts_what_is_coming(self):
        got = js("""c => { const m = {total: 1300, rows: [{key: '5', value: 5, step: 1, order: 200, dollars: 1000}, {key: '1', value: 1, step: 100, order: 300, dollars: 300}, {key: 'Dimes', value: 5, step: 1, order: 0, dollars: 0}]};
            return soLessOpen(m, {lines: {'5': 800, '1': 250}}); }""")
        self.assertEqual(got['total'], 200 + 100)                    # $5s: 1000 - 800; $1s: 300 - 250 = 50, up to a bundle of 100
        self.assertEqual([(r['order'], r['dollars']) for r in got['rows']], [(40, 200), (100, 100), (0, 0)])

    def test_latest_and_open(self):
        got = js("""c => { const list = [{id: 'a', placedAt: '2026-10-14T15:00:00Z', status: 'received'}, {id: 'b', placedAt: '2026-10-21T15:00:00Z', status: 'ordered'}];
            return [soLatestOrder(list).id, soOpenOrder(list).id, soOpenOrder([list[0]])]; }""")
        self.assertEqual(got, ['b', 'b', None])

    def test_the_banner(self):
        got = js("""c => [soStatusHtml({id: 'b', placedAt: '2026-10-21T15:00:00Z', by: 'Avery Example', lines: {'5': 800}, total: 800, expected: '2026-10-24', note: 'With the morning drop', status: 'ordered'}, true),
                           soStatusHtml({id: 'b', placedAt: '2026-10-20T15:00:00Z', total: 800, expected: '2026-10-22', status: 'ordered'}, false)]""")
        on, late = got
        self.assertIn('Change order on its way: arriving Sat, Oct 24', on)
        self.assertIn('$800 ordered Wed, Oct 21 by Avery Example', on)
        self.assertIn('With the morning drop', on)
        self.assertIn('data-so-arrived="b"', on)
        self.assertIn('not marked arrived yet', late)                 # past its expected day
        self.assertNotIn('data-so-arrived', late)


    def test_the_safe_count_shows_it_as_one_row(self):
        """Tim, Dec 24 2026: the card "takes up most of the screen"."""
        got = js("""c => { const o = x => Object.assign({id: 'b', placedAt: '2026-10-21T15:00:00Z', by: 'Avery Example', lines: {'5': 105, '1': 200, Quarters: 50}, total: 355, expected: '2026-10-24', status: 'ordered'}, x);
            return [soRowHtml(o()), soRowHtml(o({expected: '2026-10-20'})),
                    soRowHtml(o({status: 'received', receivedAt: Date.parse('2026-10-22T15:00:00Z'), receivedLines: {'5': 105, '1': 100, Quarters: 50}})), soRowHtml(null)]; }""")
        on, late, short, none = got
        self.assertIn('<b>Change arriving Sat, Oct 24</b><small>$200 in $1s, $105 in $5s, $50 in quarters</small></summary><small>$355 ordered Wed, Oct 21 by Avery Example</small>', on)
        self.assertIn('data-so-arrived="b"', on)
        self.assertIn('is-late', late)
        self.assertIn('Change was due Tue, Oct 20', late)
        self.assertIn('is-short', short)
        self.assertIn('not as ordered', short)
        self.assertNotIn('data-so-arrived', short)
        self.assertEqual(none, '')


class OrdererAmounts(unittest.TestCase):
    """Tim, Dec 4 2026: "allow the orderer to change the amount ordered if
    they decide to order a different amount than what is listed"."""
    ROWS = """[{key: '1', label: '$1', unit: 'bill', value: 1, step: 100, suggested: 500},
               {key: '5', label: '$5', unit: 'bill', value: 5, step: 1, suggested: 665},
               {key: 'Quarters', label: 'Quarters', unit: 'roll', value: 10, step: 1, suggested: 300},
               {key: 'Dimes', label: 'Dimes', unit: 'roll', value: 5, step: 1, suggested: 0}]"""

    def test_untouched_is_the_suggestion(self):
        got = js("c => { const r = " + self.ROWS + "; return [soPlaceOrder(r, {}), soPlaceSumText(r, {})]; }")
        order, text = got
        self.assertEqual(order['lines'], {'1': 500, '5': 665, 'Quarters': 300})
        self.assertEqual((order['total'], order['changed']), (1465, False))
        self.assertEqual(text, '$1,465, as suggested')

    def test_typed_amounts_are_what_is_ordered(self):
        got = js("c => { const r = " + self.ROWS + "; const a = {'5': '600', Quarters: '', Dimes: '50'}; return [soPlaceOrder(r, a), soPlaceSumText(r, a), soPlaceCopyModel(r, a).total]; }")
        order, text, copy_total = got
        self.assertEqual(order['lines'], {'1': 500, '5': 600, 'Dimes': 50})     # a cleared line is nothing; a line with no suggestion can be ordered
        self.assertEqual((order['total'], order['changed']), (1150, True))
        self.assertEqual(order['suggested'], {'lines': {'1': 500, '5': 665, 'Quarters': 300}, 'total': 1465})
        self.assertEqual(text, '$1,150: $315 less than the $1,465 suggested')
        self.assertEqual(copy_total, 1150)                                     # Copy order copies what's typed

    def test_how_the_bank_sells_it_is_a_hint_not_a_block(self):
        got = js("c => { const r = " + self.ROWS + "; return [soPlaceUnevenText(r[0], 550), soPlaceUnevenText(r[0], 600), soPlaceUnevenText(r[2], 25), soPlaceOrder(r, {'1': '550'}).lines['1']]; }")
        self.assertEqual(got, ['$1 come in bundles of 100 ($100)', '', 'Quarters come in $10 rolls', 550])

    def test_the_banner_says_what_was_suggested(self):
        got = js("""c => [soStatusHtml({id: 'b', placedAt: '2026-10-21T15:00:00Z', by: 'Avery Example', lines: {'5': 600, '1': 500}, total: 1100,
                        suggested: {lines: {'5': 665, '1': 500, 'Quarters': 300}, total: 1465}, expected: '2026-10-24', status: 'ordered'}, true),
                     soStatusHtml({id: 'c', placedAt: '2026-10-21T15:00:00Z', lines: {'5': 600}, total: 600, expected: '2026-10-24', status: 'ordered'}, true)]""")
        changed, plain = got
        self.assertIn('$1,100 ordered Wed, Oct 21 by Avery Example · $1,465 was suggested', changed)
        self.assertIn('$600 <small>suggested $665</small>', changed)
        self.assertIn('<span>Quarters</span><b>$0 <small>suggested $300</small></b>', changed)   # a suggested line left out
        self.assertNotIn('suggested $500', changed)                         # an unchanged line says nothing
        self.assertNotIn('suggested', plain)                                # an order placed as suggested, or before this

    def test_the_form_and_the_server(self):
        js_src = read('static', 'js', 'safe-order.js')
        self.assertIn('changed ? {suggested} : {}', js_src)                 # only kept when it differs
        self.assertNotIn("'suggested'", read('app.py').split('SAFE_ORDER_SHOWN = (')[1].split(')')[0])   # the leads' copy never carries it


class TillsAlwaysSetTest(unittest.TestCase):
    """The cashier tills are always $2,400 (Tim, Dec 15 2026): shown, never typed."""

    def test_tills_fixed(self):
        page = read('cfa-buda-ops-hub-complete.html')
        js = read('static', 'js', 'fohoe-and-safecount.js')
        self.assertIn('$2,400 in tills included', page)
        self.assertNotIn('id="safeCountTills"', page)                  # said beside the total, no box to type in
        self.assertIn('const SC_TILLS = 2400;', js)
        self.assertIn('total += SC_TILLS;', js)
        self.assertIn('tills: SC_TILLS,', js)
        self.assertNotIn("getElementById('safeCountTills').value", js)
