"""One way to confirm (Tim, Dec 13 2026: "B" of the outside design review's
unified design language, which he said yes to).

Every "Are you sure?" asks on the hub's own sheet (hubConfirm in
static/js/confirm-sheet.js), never the browser's confirm(): it looks the
same on every device, names its action ("Delete", never "OK"), is red when
it can't be undone, and carries the kitchen's Spanish. The sheet's own
behaviour runs in node.
"""
import json
import os
import re
import subprocess
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')
JS = os.path.join(ROOT, 'static', 'js')
PAGE = os.path.join(ROOT, 'cfa-buda-ops-hub-complete.html')


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def code(text):
    # Comments out, so a note that mentions confirm() doesn't count.
    text = re.sub(r'/\*[\s\S]*?\*/', '', text)
    return '\n'.join(line for line in text.split('\n') if not line.lstrip().startswith('//'))


class NoBrowserConfirm(unittest.TestCase):
    def test_no_confirm_left(self):
        found = []
        for name in sorted(os.listdir(JS)):
            if name.endswith('.js'):
                for m in re.finditer(r'(?<![\w.$])(?:window\.)?confirm\s*\(', code(read(os.path.join(JS, name)))):
                    found.append(name)
        page = re.findall(r'(?<![\w.$])confirm\s*\(', code(read(PAGE)))
        self.assertEqual(found + page, [], 'Ask with hubConfirm (confirm-sheet.js)')

    def test_no_browser_box_to_type_in(self):
        # Timers' counter has its own sheet; the one left is the change order's
        # copy, for a browser that won't let the page copy.
        found = [m.group(0) for name in sorted(os.listdir(JS)) if name.endswith('.js')
                 for m in re.finditer(r"(?<![\w.$])(?:window\.)?prompt\s*\([^,)]*", code(read(os.path.join(JS, name))))]
        self.assertEqual(found, ["prompt('Copy the order:'"])

    def test_every_ask_names_its_action(self):
        calls = 0
        for name in sorted(os.listdir(JS)):
            if not name.endswith('.js') or name == 'confirm-sheet.js':
                continue
            for m in re.finditer(r'hubConfirm\(\{([\s\S]*?)\}\)\)', read(os.path.join(JS, name))):
                calls += 1
                self.assertRegex(m.group(1), r"\btitle:", name)
                self.assertRegex(m.group(1), r"\bok:", name)
                self.assertNotRegex(m.group(1), r"\bok: 'OK'", name)
        self.assertGreaterEqual(calls, 36)

    def test_loaded_once(self):
        # With the later scripts: nothing can be changed (so nothing asked)
        # until the rest has run (body.hub-warming).
        page = read(PAGE)
        self.assertEqual(page.count('<script src="/static/js/confirm-sheet.js" defer></script>'), 1)


RUNNER = r"""
const vm = require('vm'), fs = require('fs');
const listeners = {};
function el(tag){
  const e = {tagName: tag, children: [], classList: {add(){}, remove(){}, toggle(){}}, className: '', dataset: {},
    _html: '', set innerHTML(v){ this._html = v; }, get innerHTML(){ return this._html; },
    addEventListener(t, f){ (this._l = this._l || {})[t] = f; },
    remove(){ doc.body.children = doc.body.children.filter(c => c !== this); },
    querySelector(sel){ return {focus(){ focused = sel; }, sel}; },
    querySelectorAll(){ return [{focus(){}}, {focus(){}}]; }, closest(){ return null; }};
  return e;
}
let focused = null;
const doc = {body: el('body'), activeElement: null,
  createElement: el, contains(){ return true; },
  addEventListener(t, f){ listeners[t] = f; }, removeEventListener(t){ delete listeners[t]; }};
doc.body.appendChild = c => doc.body.children.push(c);
const ctx = {document: doc, window: {}, esText: k => ({Cancel: 'Cancelar'})[k] || '', console};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(process.argv[1], 'utf8'), ctx);
const out = {};
(async () => {
  const click = (s, target) => s._l.click({target: target});
  // The action
  let p = ctx.window.hubConfirm({title: 'Delete <b>x</b>?', body: 'Gone.', ok: 'Delete', danger: true});
  let s = doc.body.children[0];
  out.html = s.innerHTML; out.focus = focused; out.open = doc.body.children.length;
  click(s, {closest: sel => sel === '[data-cf]' ? {dataset: {cf: '1'}} : null});
  out.yes = await p; out.closed = doc.body.children.length;
  // A tap outside
  p = ctx.window.hubConfirm('Sure?'); s = doc.body.children[0];
  out.focus2 = focused;
  click(s, s); out.outside = await p;
  // Escape
  p = ctx.window.hubConfirm({title: 'T', ok: 'Go'});
  listeners.keydown({key: 'Escape', preventDefault(){}, stopPropagation(){}});
  out.esc = await p;
  // A second ask answers the first one no
  const first = ctx.window.hubConfirm({title: 'One', ok: 'A'});
  const second = ctx.window.hubConfirm({title: 'Two', ok: 'B'});
  out.first = await first; out.left = doc.body.children.length;
  doc.body.children[0]._l.click({target: {closest: sel => sel === '[data-cf]' ? {dataset: {cf: '0'}} : null}});
  out.second = await second;
  // Spanish: a plain Cancel brings its own; a named one only what's given
  ctx.window.hubConfirm({title: 'T', ok: 'Quitar', es: {title: 'ES-T', ok: 'ES-OK'}});
  out.es = doc.body.children[0].innerHTML;
  ctx.window.hubConfirm({title: 'T', ok: 'Go', cancel: 'Keep timing', es: {title: 'ES-T'}});
  out.es2 = doc.body.children[0].innerHTML;
  ctx.window.hubConfirm({title: 'T', ok: 'Go'});
  out.noEs = doc.body.children[0].innerHTML;
  console.log(JSON.stringify(out));
})();
"""


class TheSheet(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        res = subprocess.run(['node', '-e', RUNNER, os.path.join(JS, 'confirm-sheet.js')], capture_output=True, text=True, check=True)
        cls.r = json.loads(res.stdout)

    def test_says_what_and_names_the_action(self):
        h = self.r['html']
        self.assertIn('Delete &lt;b&gt;x&lt;/b&gt;?', h)     # escaped
        self.assertIn('Gone.', h)
        self.assertIn('>Delete<', h)
        self.assertIn('>Cancel<', h)
        self.assertIn('is-danger', h)
        self.assertIn('role="alertdialog"', h)

    def test_danger_puts_the_focus_on_cancel(self):
        self.assertEqual(self.r['focus'], '.cf-cancel')
        self.assertEqual(self.r['focus2'], '.cf-ok')

    def test_answers(self):
        self.assertEqual(self.r['open'], 1)
        self.assertTrue(self.r['yes'])
        self.assertEqual(self.r['closed'], 0)
        self.assertFalse(self.r['outside'])
        self.assertFalse(self.r['esc'])
        self.assertFalse(self.r['first'])
        self.assertEqual(self.r['left'], 1)
        self.assertFalse(self.r['second'])

    def test_kitchen_spanish(self):
        self.assertIn('ES-T', self.r['es'])
        self.assertIn('ES-OK', self.r['es'])
        self.assertIn('Cancelar', self.r['es'])
        self.assertNotIn('Cancelar', self.r['es2'])
        self.assertNotIn('cf-es', self.r['noEs'])


class TheLook(unittest.TestCase):
    def test_tokens_and_scale(self):
        css = read(os.path.join(ROOT, 'static', 'css', 'theme-cfa.css'))
        block = css[css.index('/* One way to confirm'):css.index('/* Off the roster (roster-off.js')]
        self.assertIn('.cf-sheet.is-danger .cf-ok{border-color:var(--bad);background:var(--bad);color:#FFFFFF;}', block)   # white on red, dark mode too
        self.assertIn('min-height:48px', block)
        self.assertIn('font-size:var(--fs-h2)', block)
        self.assertNotRegex(re.sub(r'rgba\([^)]*\)|color:#FFFFFF', '', block.split('*/', 1)[1]), r'#[0-9a-fA-F]{3,6}\b')


if __name__ == '__main__':
    unittest.main()
