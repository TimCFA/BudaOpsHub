"""Waste tracker catalog (static/js/waste-catalog.js): every item complete,
ids unique, colors real, and the old Log Waste ids mapped to items that exist.

Run: python3 -m unittest discover tests   (needs Node.js; skipped without it)
"""
import json
import os
import re
import shutil
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
NODE = shutil.which('node')

RUNNER = r"""
const fs = require('fs'), vm = require('vm');
const ctx = {products: []};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const out = vm.runInContext(`({
  items: wasteDefaultProducts(),
  legacy: WASTE_LEGACY_MAP,
  colors: WASTE_COLORS,
  priceFix: WASTE_PRICE_FIX_5,
  itemFix: WASTE_ITEM_FIX_7,
  itemFix8: WASTE_ITEM_FIX_8,
  bohIds: [...WASTE_BOH_ITEMS],
  bothIds: [...WASTE_BOTH_ITEMS],
  shows: [wasteItemShows({side: 'foh'}, 'foh'), wasteItemShows({side: 'foh'}, 'boh'), wasteItemShows({side: 'both'}, 'boh'), wasteItemShows({}, 'boh'), wasteItemShows({side: 'x'}, 'foh')],
  catOrder: WASTE_CAT_ORDER,
  valid: ['#abcdef', '#ABCDEF', 'red', '#abc', 'url(x)', '#abcdeg'].map(wasteValidColor),
  textOn: [wasteTextOn('#ffffff'), wasteTextOn('#000000')],
  weight: ['lb', 'LB', 'lbs', 'pound', 'oz', ' oz ', 'pc', 'box', '', 'portion'].map(u => wasteByWeight({unit: u})),
  rounded: [wasteRound(0.1 + 0.2), wasteRound('1.256'), wasteRound(null), wasteRound(2)],
  weightUnits: WASTE_WEIGHT_UNITS,
  standIn: (products = [{id: 'filet', name: 'Filet', cat: 'Proteins', unit: 'pc', cost: 1}],
            [wasteItemFor({prodId: 'boh5'}).id, wasteItemFor({prodId: 'boh13', name: 'Sauce Container', unit: 'each', unitCost: 0.5}).name])
})`, ctx);
process.stdout.write(JSON.stringify(out));
"""


@unittest.skipUnless(NODE, 'Node.js not installed')
class WasteCatalogTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        done = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js', 'waste-catalog.js')],
                              capture_output=True, text=True, check=True)
        cls.data = json.loads(done.stdout)

    def test_items_complete(self):
        items = self.data['items']
        self.assertGreater(len(items), 90)
        for p in items:
            self.assertTrue(p['name'] and p['es'] and p['cat'] and p['unit'], p)
            self.assertIsInstance(p['cost'], (int, float))
            self.assertGreaterEqual(p['cost'], 0)
            self.assertIn(p['cat'], self.data['catOrder'], p['name'])
            self.assertTrue(p['color'] == '' or re.fullmatch(r'#[0-9a-f]{6}', p['color']), p)
            self.assertEqual(p['ceil'], 0)
            self.assertTrue(p['active'])

    def test_ids_unique_and_stable(self):
        ids = [p['id'] for p in self.data['items']]
        self.assertEqual(len(ids), len(set(ids)))
        self.assertIn('5-count-nugget', ids)
        self.assertIn('cfa-sandwich', ids)

    def test_legacy_map_points_at_real_items(self):
        ids = {p['id'] for p in self.data['items']}
        for old, new in self.data['legacy'].items():
            self.assertIn(new, ids, f'{old} → {new}')

    def test_price_fix_matches_catalog(self):
        # Every fixed price names a real item and lands on the catalog's current cost.
        cost = {p['id']: p['cost'] for p in self.data['items']}
        fix = self.data['priceFix']
        self.assertGreater(len(fix), 70)
        for pid, (old, new) in fix.items():
            self.assertIn(pid, cost, pid)
            self.assertAlmostEqual(cost[pid], new, places=2, msg=pid)
            self.assertNotAlmostEqual(old, new, places=2, msg=pid)
        self.assertEqual(fix['medium-waffle-fry'], [6.02, 0.57])
        self.assertEqual(fix['spicy-sandwich'], [0, 1.49])
        self.assertEqual(fix['lemonade'], [0, 1.33])
        # Judgment calls left alone.
        for pid in ('buttered-biscuit', 'egg-whites-2', 'yellow-egg-2', 'coke', 'bacon', 'brioche-bun', 'mini-bread'):
            self.assertNotIn(pid, fix, pid)

    def test_audit_fixes(self):
        # TIM-18: tidy names, Raw Breakfast Filet with the raw product, wraps by the portion.
        items = {p['id']: p for p in self.data['items']}
        self.assertEqual(items['egg-whites']['name'], 'Egg Whites')
        self.assertEqual(items['yellow-egg-2']['name'], 'Yellow Egg (2)')
        # Renamed, but the ids saved data and entries use are kept.
        self.assertEqual(items['icecream-cone']['name'], 'Ice Cream Cone')
        self.assertEqual(items['icecream-cup']['name'], 'Ice Cream Cup')
        self.assertNotIn('ice-cream-cone', items)
        self.assertEqual(items['raw-breakfast-filet']['cat'], 'Raw')
        self.assertEqual(items['raw-breakfast-filet']['ord'], 1000)
        self.assertEqual(items['spicy-wrap']['unit'], items['cool-wrap']['unit'])
        # Every fix lands on the catalog's current value.
        for pid, fields in self.data['itemFix'].items():
            self.assertIn(pid, items, pid)
            for field, (old, new) in fields.items():
                self.assertEqual(items[pid][field], new, f'{pid}.{field}')
                self.assertNotEqual(old, new, f'{pid}.{field}')

    def test_sides(self):
        items = {p['id']: p for p in self.data['items']}
        for pid in self.data['bohIds']:
            self.assertIn(pid, items, pid)
        sides = {p['side'] for p in items.values()}
        self.assertEqual(sides, {'foh', 'boh', 'both'})
        self.assertEqual(sum(1 for p in items.values() if p['side'] == 'boh'), len(self.data['bohIds']))
        self.assertEqual(sorted(p['id'] for p in items.values() if p['side'] == 'both'), sorted(self.data['bothIds']))
        for pid in ('raw-filet', 'filet', 'white-bun', 'yellow-egg', 'waffle-bkfst'):
            self.assertEqual(items[pid]['side'], 'boh', pid)
        for pid in ('cfa-sandwich', 'cobb-salad', 'medium-waffle-fry', 'lemonade', 'bec-biscuit', '8-count-nugget', 'vanilla-milkshake'):
            self.assertEqual(items[pid]['side'], 'foh', pid)
        # Items with no side (or a bad one) show on both sides.
        self.assertEqual(self.data['shows'], [True, False, True, True, True])

    def test_nugget_fix(self):
        # Oct 14 2026: FOH logged loose nuggets as 5 Count Nuggets — the single
        # nuggets weren't on its screen and the boxes read "pc".
        items = {p['id']: p for p in self.data['items']}
        for pid in ('nugget', 'grilled-nugget'):
            self.assertEqual(items[pid]['side'], 'both', pid)
            self.assertEqual(items[pid]['unit'], 'pc', pid)
            self.assertEqual(items[pid]['cat'], 'Proteins', pid)     # BOH's layout unchanged
        boxes = [p for p in items.values() if p['cat'] == 'Nuggets']
        self.assertEqual(len(boxes), 6)
        for p in boxes:
            self.assertEqual(p['unit'], 'box', p['id'])
            self.assertEqual(p['side'], 'foh', p['id'])
        for pid, fields in self.data['itemFix8'].items():
            self.assertIn(pid, items, pid)
            for field, (old, new) in fields.items():
                self.assertEqual(items[pid][field], new, f'{pid}.{field}')
                self.assertNotEqual(old, new, f'{pid}.{field}')

    def test_color_guard(self):
        self.assertEqual(self.data['valid'], ['#abcdef', '#abcdef', '', '', '', ''])
        self.assertEqual(self.data['textOn'], ['#1b2420', '#ffffff'])

    def test_entries_resolve(self):
        # An old id maps to its catalog item; an unmapped one keeps what the entry recorded.
        self.assertEqual(self.data['standIn'], ['filet', 'Sauce Container'])

    def test_page_loads_catalog_before_it_is_used(self):
        with open(os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html'), encoding='utf-8') as f:
            html = f.read()
        self.assertLess(html.index('/static/js/waste-catalog.js'), html.index('/static/js/zone-reset.js'))
        self.assertNotIn('id="logModal"', html)


if __name__ == '__main__':
    unittest.main()


@unittest.skipUnless(NODE, 'Node.js not installed')
class WasteByWeightTest(unittest.TestCase):
    """Tim, Dec 11 2026: weight as a unit option (nuggets by the pound)."""

    @classmethod
    def setUpClass(cls):
        done = subprocess.run([NODE, '-e', RUNNER, os.path.join(ROOT, 'static', 'js', 'waste-catalog.js')],
                              capture_output=True, text=True, check=True)
        cls.data = json.loads(done.stdout)

    def read(self, *parts):
        with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
            return f.read()

    def test_weight_units_known(self):
        self.assertEqual(self.data['weight'], [True, True, True, True, True, True, False, False, False, False])
        self.assertEqual(self.data['rounded'], [0.3, 1.26, 0, 2])

    def test_manage_offers_weight_units(self):
        js = self.read('static', 'js', 'manage-and-import.js')
        lst = re.search(r'<datalist id="wiUnitList">(.*?)</datalist>', js).group(1)
        for u in self.data['weightUnits']:
            self.assertIn(f'<option value="{u}">', lst)

    def test_weight_is_typed_not_tapped(self):
        js = self.read('static', 'js', 'waste-log.js')
        self.assertIn("if(wasteByWeight(item)){ wasteCountModal(item.id); return; }", js)
        self.assertIn("${weight ? '' : `<button type=\"button\" class=\"wt-minus\"".replace('\\"', '"'), js)
        self.assertIn("input.step = weight ? '0.01' : '1';", js)
        self.assertIn('wasteRound(e.qty + qty)', js)
        dash = self.read('static', 'js', 'waste-dash.js')
        self.assertIn('wasteByWeight(p) ? wasteRound(typed) : Math.floor(typed)', dash)

