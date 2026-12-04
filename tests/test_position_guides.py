"""Training Guides: a page a position (static/js/position-guides.js).

Tim, Dec 3 2026: the store's Positional Excellence Cards and Training Guides
go into the hub typed, not as pictures, a page a position: the card on top
(role description, the five steps in a line each, "You are winning when",
"Ask for boost when") and what the Training Guide says under each step. He
picked "OMD and Primary as a sample"; the other positions show their guide
alone until their cards go in. Everyone can open it. The kitchen's positions
carry Spanish under the English; front of house stays English only. The same
night he asked to "elevate the aesthetic or functionality": a search across
every card and guide, "your position today" from Set Ups, Both / English /
Español on the kitchen's pages, the positions before and after. Looked at
in a headless browser when made (phone and computer, light and dark, back, a
link to a position, typing in the search); this pins the content's shape and
the wiring.

Run: python3 -m unittest discover tests
"""
import json
import os
import re
import subprocess
import sys
import unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
sys.path.insert(0, ROOT)
import app as appmod  # noqa: E402


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def run():
    out = subprocess.run(['node', os.path.join(ROOT, 'tests', 'position_guides_runner.js')], capture_output=True, text=True, check=True)
    return json.loads(out.stdout)


R = run()
CARDS = {c['id']: c for c in R['cards']}
norm = lambda t: re.sub(r'\s+', ' ', t).strip().lower()


class Positions(unittest.TestCase):
    def test_every_guide_is_a_position_once(self):
        keys = [p['key'] for p in R['all']]
        self.assertEqual(len(keys), len(set(keys)))
        self.assertEqual([p['key'] for p in R['all'] if p['side'] == 'foh'],
                         ['host', 'ipos', 'runner', 'omd', 'drinks13', 'drinks2', 'bagging', 'trainer'])
        self.assertEqual([p['key'] for p in R['all'] if p['side'] == 'boh'],
                         ['primary', 'secondary', 'fries', 'machines', 'prep', 'breading', 'kitchen-trainer'])
        self.assertTrue(all(p['steps'] == 5 for p in R['all']))

    def test_the_sample_is_omd_and_primary(self):
        # Tim picked "OMD and Primary as a sample": no other card until he has seen these.
        self.assertEqual(sorted(CARDS), ['omd', 'primary'])
        self.assertEqual([p['key'] for p in R['all'] if p['card']], ['omd', 'primary'])
        self.assertEqual(CARDS['omd']['side'], 'foh')
        self.assertEqual(CARDS['primary']['side'], 'boh')

    def test_kitchen_positions_have_a_spanish_name_and_front_ones_none(self):
        for p in R['all']:
            if p['side'] == 'boh':
                self.assertTrue(p['es'], p['key'])
            else:
                self.assertEqual(p['es'], '', p['key'])
        self.assertEqual(next(p['es'] for p in R['all'] if p['key'] == 'primary'), 'Primaria')

    def test_an_address_that_names_no_position_opens_the_list(self):
        self.assertEqual(R['unknown'], '')


class Cards(unittest.TestCase):
    def test_a_card_is_whole(self):
        for cid, c in CARDS.items():
            self.assertTrue(c['name'] and len(c['role']) > 80, cid)
            self.assertEqual(len(c['steps']), 5, cid)
            for title, line in c['steps']:
                self.assertTrue(title and len(line) > 30, (cid, title))
            self.assertGreaterEqual(len(c['win']), 3, cid)
            self.assertGreaterEqual(len(c['boost']), 3, cid)

    def test_a_cards_steps_are_its_guides_steps(self):
        # The card's line sits over what the guide says under the same step.
        for cid, c in CARDS.items():
            self.assertEqual([norm(t) for t, _ in c['steps']], [norm(t) for t in c['guide']], cid)

    def test_the_cards_are_the_stores_words(self):
        omd, pri = CARDS['omd'], CARDS['primary']
        self.assertTrue(omd['role'].startswith('The OMD team member delivers meals with accuracy, warmth, and urgency.'))
        self.assertIn('Know your priorities: Mobile first, then Lead Car, then Traditional Drive-Thru.', omd['steps'][1][1])
        self.assertEqual(omd['win'][1], 'Every order is delivered 100% accurate')
        self.assertEqual(omd['boost'], ['More than 4 orders are ready to be delivered', 'Guests needs special attention or recovery',
                                        'You have gift cards or payment on screen'])
        self.assertTrue(pri['role'].startswith('The Primary Team owns the sandwich production side of the centerline.'))
        self.assertEqual(pri['steps'][2], ['Check Quality & Temp Everything', 'Don’t just assemble and go—verify standards every time. Be the gatekeeper of quality.'])
        self.assertEqual(len(pri['win']), 6)
        self.assertEqual(pri['boost'][2], 'You fall behind, or you have more than 4 orders on screen')

    def test_a_kitchen_card_has_its_spanish_line_for_line(self):
        for cid, c in CARDS.items():
            if c['side'] != 'boh':
                self.assertIsNone(c['es'], f'{cid}: front of house stays English only')
                continue
            es = c['es']
            self.assertTrue(es and es['name'] and es['role'], cid)
            self.assertEqual(len(es['steps']), len(c['steps']), cid)
            self.assertEqual(len(es['win']), len(c['win']), cid)
            self.assertEqual(len(es['boost']), len(c['boost']), cid)
            self.assertEqual(len(c['guideEs']), 5, cid)
        es = CARDS['primary']['es']
        self.assertEqual(es['steps'][0][0], 'Ensamblar con precisión')
        self.assertEqual(es['win'][1], 'No más de 4 pedidos en pantalla')
        self.assertEqual(es['boost'][2], 'Te quedas atrás o tienes más de 4 pedidos en pantalla')


class Page(unittest.TestCase):
    def test_the_list_has_both_sides_and_says_which_have_a_card(self):
        html = R['list']
        self.assertIn('Training Guides', html)
        self.assertLess(html.index('Front of house'), html.index('Kitchen'))   # front first off the kitchen's floor
        self.assertEqual(R['sidesFoh'], ['foh', 'boh'])
        self.assertEqual(html.count('data-pg-open='), 15)
        self.assertEqual(html.count('class="pg-pill"'), 2)                 # OMD and Primary have a card
        self.assertIn('The OMD team member delivers meals with accuracy, warmth, and urgency.</span>', html)   # what the position is, in a line
        self.assertIn('Smile &amp; Shine · Greet &amp; Seat', html)                  # no card yet: its five steps
        self.assertIn('id="pgFind"', html)
        self.assertNotIn('pg-today', html)                                 # nobody signed in
        self.assertIn('data-pg-open="kitchen-trainer"', html)
        self.assertIn('<span class="es" lang="es">Primaria</span>', html)

    def test_a_card_page_is_role_steps_winning_boost(self):
        html = R['omd']
        order = [html.index(t) for t in ('Positional Excellence Card', 'Role description', 'The five steps', 'You are winning when', 'Ask for boost when')]
        self.assertEqual(order, sorted(order))
        self.assertIn('pg-banner', html)
        self.assertEqual(html.count('data-pg-step='), 5)
        self.assertIn('Wave high, greet warmly', html)
        self.assertEqual(html.count('aria-expanded="false"'), 5)          # the card's line is the quick read
        self.assertNotIn('pg-detail', html)
        self.assertIn('is-win', html)
        self.assertIn('is-boost', html)

    def test_a_step_opens_what_the_guide_says(self):
        html = R['omdOpen']
        self.assertEqual(html.count('aria-expanded="true"'), 5)
        self.assertEqual(html.count('pg-detail'), 5)
        self.assertIn('From the Training Guide', html)
        self.assertIn('Welcome every guest by name with a wave and a warm, confident smile.', html)
        self.assertIn('data-pg-all="close"', html)
        self.assertIn('(food &amp; drinks)', html)                           # the guide's text is escaped

    def test_front_of_house_is_english_only(self):
        for key in ('list', 'omd', 'omdOpen', 'host'):
            html = R[key] if key != 'list' else R['list'].split('Kitchen')[0]
            self.assertNotIn('lang="es"', html, key)

    def test_the_kitchen_carries_spanish_under_the_english(self):
        html = R['primaryOpen']
        for es in ('Primaria', 'Descripción del rol', 'El Equipo Primario se encarga', 'Los cinco pasos', 'Ensamblar con precisión',
                   'Ensamble y etiquete cada sándwich', 'De la Guía de Entrenamiento', 'Priorizar pedidos móviles o solicitudes desde FOH.',
                   'Estás ganando cuando', 'No más de 4 pedidos en pantalla', 'Pide refuerzo cuando', 'Tarjeta de Excelencia Posicional', 'Cerrar todo'):
            self.assertIn(es, html, es)
        # every English bullet of the guide has its Spanish line
        self.assertEqual(html.count('<li>'), html.count('</span></li>'))
        fries = R['fries']
        for es in ('Papas Fritas', 'Guía de Entrenamiento', 'Los cinco pasos'):
            self.assertIn(es, fries, es)

    def test_a_position_with_no_card_shows_its_guide_open(self):
        html = R['host']
        self.assertIn('Training Guide', html)
        self.assertNotIn('pg-banner', html)
        self.assertNotIn('You are winning when', html)
        self.assertEqual(html.count('aria-expanded="true"'), 5)
        self.assertIn('Smile &amp; Shine', html)

    def test_nothing_draws_undefined(self):
        for key in ('list', 'omd', 'omdOpen', 'primary', 'primaryOpen', 'host', 'fries'):
            self.assertNotIn('undefined', R[key], key)
            self.assertNotIn('null', R[key], key)

    def test_every_label_is_in_the_glossary(self):
        self.assertEqual([k for k, es in R['labels'] if not es], [])


class Find(unittest.TestCase):
    """Find in the guides: every line of every card and guide."""

    def test_it_waits_for_two_letters(self):
        self.assertIsNone(R['search']['a'])
        self.assertIsNone(R['search']['  '])
        self.assertEqual(R['search']['zzzz'], [])

    def test_a_line_is_found_with_its_position_and_step(self):
        hits = R['search']['lead car']
        self.assertIn({'key': 'omd', 'step': 1, 'where': 'Grab & Go', 'isName': False, 'inEs': False,
                       'shown': 'Hustle out ready to go orders and deliver with urgency. Know your priorities: Mobile first, then Lead Car, then Traditional Drive-Thru. Stay efficient!'}, hits)
        self.assertEqual([h['key'] for h in hits][:2], ['omd', 'omd'])       # the lines that say "lead car" together come first
        self.assertEqual(hits[-1]['key'], 'host')                           # "take the lead ... with care" has both words, apart
        # more than one position says "mobile", each under its own step
        keys = {h['key'] for h in R['search']['mobile']}
        self.assertLessEqual({'omd', 'runner', 'primary'}, keys)

    def test_a_position_is_found_by_its_name_first(self):
        hits = R['search']['omd']
        self.assertEqual((hits[0]['key'], hits[0]['isName'], hits[0]['where']), ('omd', True, 'Card and guide'))
        self.assertFalse(any(h['isName'] for h in hits[1:]))

    def test_accents_and_capitals_do_not_count(self):
        hits = R['search']['MAQUINAS']
        self.assertEqual((hits[0]['key'], hits[0]['isName']), ('machines', True))          # "Máquinas", its Spanish name
        es = R['search']['pedidos moviles']
        self.assertTrue(es and all(h['inEs'] for h in es))
        self.assertIn('Priorizar pedidos móviles o solicitudes desde FOH.', [h['shown'] for h in es])
        self.assertTrue(all(next(p['side'] for p in R['all'] if p['key'] == h['key']) == 'boh' for h in es))   # the front has no Spanish to find

    def test_what_was_typed_is_marked_and_escaped(self):
        self.assertEqual(R['marked'], '<mark>Mobile</mark> first, then &lt;<mark>Lead</mark> Car&gt;')
        html = R['found']
        self.assertIn('then <mark>Lead</mark> <mark>Car</mark>, then', html)
        self.assertIn('value="Lead Car"', html)                             # the box keeps what was typed
        self.assertIn('data-pg-open="omd" data-pg-at="1"', html)            # a result opens its own step
        self.assertNotIn('Front of house', html)                            # the results stand in for the list
        self.assertIn('Nothing in the guides says', R['foundNone'])
        self.assertIn('zzzz', R['foundNone'])
        self.assertEqual(R['listAgain'].count('data-pg-open='), 15)         # cleared: the list again

    def test_a_result_opens_its_step_alone(self):
        self.assertEqual(R['stepFromSearch'], [1])

    def test_typing_redraws_under_the_box_never_the_box(self):
        js = read('static', 'js', 'position-guides.js')
        fn = js[js.index('function pgRenderList()'):js.index("document.addEventListener('input'")]
        self.assertIn("document.getElementById('pgListBody')", fn)
        self.assertIn('body.innerHTML = pgListBodyHtml();', fn)
        self.assertIn("pgQuery = e.target.value;\n  pgRenderList();", js)


class Languages(unittest.TestCase):
    """Both / English / Español on the kitchen's pages, remembered on the device."""

    def test_both_is_the_start_and_is_not_stored(self):
        L = R['lang']
        self.assertEqual(L['start'], 'both')
        self.assertEqual(L['esStored'], 'es')
        self.assertIsNone(L['bothStored'])
        self.assertEqual(L['both'], 'both')
        self.assertIn('data-pg-lang="both"', R['primary'])
        self.assertIn('data-pg-lang="es"', R['primary'])
        self.assertIn('Los dos', R['primary'])

    def test_espanol_is_the_spanish_alone(self):
        html = R['lang']['es']
        for en in ('Role description', 'The five steps', 'You are winning when', 'Ask for boost when', 'From the Training Guide',
                   'The Primary Team owns', 'Assemble with Accuracy', 'No more than 4 orders on screen', 'Close all'):
            self.assertNotIn(en, html, en)
        for es in ('Descripción del rol', 'Los cinco pasos', 'Estás ganando cuando', 'Pide refuerzo cuando', 'De la Guía de Entrenamiento',
                   'El Equipo Primario se encarga', 'Ensamblar con precisión', 'No más de 4 pedidos en pantalla', 'Priorizar pedidos móviles'):
            self.assertIn(es, html, es)
        self.assertIn('class="pg-seg-b is-on" data-pg-lang="es" aria-pressed="true"', html)
        self.assertNotIn('undefined', html)

    def test_english_is_the_english_alone(self):
        html = R['lang']['en']
        self.assertIn('The Primary Team owns the sandwich production side of the centerline.', html)
        for es in ('Primaria', 'Descripción del rol', 'Estás ganando cuando', 'Ensamblar con precisión', 'Priorizar pedidos móviles'):
            self.assertNotIn(es, html, es)

    def test_the_front_has_no_switch_and_stays_english_whatever_the_device_says(self):
        self.assertNotIn('data-pg-lang', R['omd'])
        self.assertNotIn('lang="es"', R['lang']['omdEs'])
        self.assertIn('You are winning when', R['lang']['omdEs'])


class Today(unittest.TestCase):
    """Your position today: the spots Set Ups has the person on, as guides to open."""

    def test_only_someone_signed_in_and_placed(self):
        self.assertEqual(R['today']['signedOut'], [])
        self.assertEqual(R['today']['nobody'], [])

    def test_a_spot_becomes_its_position_once_with_its_dayparts(self):
        # a zone and Lead Captain have no guide; two dayparts on OMD are one row
        self.assertEqual(R['today']['maya'], [{'key': 'omd', 'name': 'OMD', 'side': 'foh', 'dayparts': ['Lunch', 'Transition']}])
        html = R['today']['mayaHtml']
        self.assertIn('Your position today', html)
        self.assertIn('Lunch, Transition', html)
        self.assertLess(html.index('pg-today'), html.index('Front of house'))
        self.assertEqual(html.count('data-pg-open="omd"'), 2)               # the banner and its row in the list
        self.assertNotIn('lang="es"', html.split('Front of house')[0])       # a front position: English only

    def test_the_kitchen_gets_each_position_and_its_spanish(self):
        self.assertEqual([(t['key'], t['dayparts']) for t in R['today']['diego']], [('primary', ['Lunch']), ('fries', ['Mid'])])
        html = R['today']['diegoHtml']
        for t in ('Your positions today', 'Tus posiciones hoy', 'Abrir la guía', 'data-pg-open="primary"', 'data-pg-open="fries"'):
            self.assertIn(t, html, t)

    def test_positions_are_the_peas_positions(self):
        # Set Ups' spots go to positions the way the PEAs' do; every one of those has a guide.
        js = read('static', 'js', 'position-guides.js')
        pea = read('static', 'js', 'pea-ratings.js')
        rules = pea[pea.index('const PEA_SLOT_RULES'):pea.index('];', pea.index('const PEA_SLOT_RULES'))]
        names = re.findall(r"/i, '([^']+)'\]", rules)
        self.assertEqual(len(names), 13)
        table = js[js.index('const PG_OF_POSITION'):js.index('function pgToday()')]
        keys = {p['key'] for p in R['all']}
        for n in names:
            m = re.search(re.escape("'" + n + "': '") + r"([a-z0-9]+)'", table)
            self.assertTrue(m, n)
            self.assertIn(m.group(1), keys, n)


class Around(unittest.TestCase):
    def test_a_position_points_to_the_ones_beside_it_on_its_side(self):
        self.assertIn('class="pg-nav is-prev" data-pg-open="runner"', R['omd'])
        self.assertIn('class="pg-nav is-next" data-pg-open="drinks13"', R['omd'])
        self.assertNotIn('is-prev', R['host'])                              # the first on its side
        self.assertIn('class="pg-nav is-next" data-pg-open="ipos"', R['host'])
        self.assertIn('class="pg-nav is-next" data-pg-open="secondary"', R['primary'])   # never across to the front
        self.assertIn('Siguiente', R['primary'])

    def test_a_redraw_keeps_what_is_open(self):
        # Saved data coming in redraws the open page (storage.js stateRerender): the steps stay as they were.
        self.assertEqual(R['redraw'], {'open': 'omd', 'steps': [2]})
        self.assertEqual(R['arrive'], {'open': '', 'steps': []})            # an arrival goes by the address
        nav = read('static', 'js', 'navigation.js')
        self.assertIn("const opened = !was || was.id !== view + 'View';", nav)

    def test_the_role_leads_with_its_first_sentence(self):
        html = R['omd']
        self.assertIn('<p class="pg-banner-big">The OMD team member delivers meals with accuracy, warmth, and urgency.</p>', html)
        self.assertIn('<p class="pg-banner-t">This role ensures orders are verified', html)

    def test_the_cards_rise_in_only_for_those_who_have_not_asked_for_less_motion(self):
        css = read('static', 'css', 'position-guides.css')
        at = css.index('@media (prefers-reduced-motion:no-preference)')
        self.assertEqual(css.count('animation:'), css[at:css.index('}\n}', at)].count('animation:'))
        js = read('static', 'js', 'position-guides.js')
        self.assertIn("root.classList.toggle('is-rise', pgRise);", js)


class Wiring(unittest.TestCase):
    def test_the_page_has_an_address_and_opens_like_the_rest(self):
        html = read('cfa-buda-ops-hub-complete.html')
        self.assertIn('<div class="view" id="guidesView">', html)
        self.assertIn('id="guidesRoot"', html)
        self.assertIn('<link rel="stylesheet" href="/static/css/position-guides.css">', html)
        self.assertIn('<script src="/static/js/position-guides.js" defer></script>', html)
        self.assertLess(html.index('/static/js/training-guides.js'), html.index('/static/js/position-guides.js'))
        self.assertIn("guides: '/talent/guides',", read('static', 'js', 'page-links.js'))
        self.assertIn('/talent/guides', appmod.PAGE_PATHS)
        self.assertIn("if(view === 'guides' && typeof pgActivate === 'function') pgActivate(opened);", read('static', 'js', 'navigation.js'))
        c = appmod.app.test_client()
        self.assertEqual(c.get('/talent/guides').get_data(), c.get('/').get_data())

    def test_everyone_can_open_it(self):
        # Team Members too: the guides sat on TX, which the team's site never showed.
        self.assertIn("'guides'", read('static', 'js', 'launch-mode.js').split('const LAUNCH_VIEWS')[1].split(';')[0])
        bn = read('static', 'js', 'bottom-nav.js')
        can = bn[bn.index('function can(view)'):bn.index('function badge(view)')]
        self.assertNotIn("'guides'", can)
        nav = read('static', 'js', 'navigation.js')
        self.assertNotRegex(nav, r"view === 'guides' && !?\(?typeof \w+ === 'function' && !?\w+\(\)\)? ?\)? view = ")

    def test_it_sits_under_talent_by_one_name(self):
        bn = read('static', 'js', 'bottom-nav.js')
        self.assertIn("guides: {label: 'Training Guides', es: 'Guías', group: 'talent'", bn)
        self.assertIn("{key: 'guides', about: 'What good looks like at every position: its card and its guide'}", bn)
        self.assertRegex(bn, r"\n    guides: '<path")                      # a line icon, never emoji
        self.assertNotIn("key: 'training'", bn)
        self.assertIn('data-view="talent" data-views="newhires trials guides"', read('cfa-buda-ops-hub-complete.html'))

    def test_a_position_has_its_own_link_and_back_undoes_it(self):
        js = read('static', 'js', 'position-guides.js')
        self.assertIn("history[how === 'push' ? 'pushState' : 'replaceState']({view: 'guides'}, '', location.pathname + location.search + hash);", js)
        self.assertIn("window.addEventListener('popstate', () => { if(pgOnPage()){ pgFromAddress(); pgRise = true; pgRender(); } });", js)
        self.assertIn("if(location.hash && history.state && history.state.view === 'guides') history.back();", js)

    def test_typed_never_pictures(self):
        js = read('static', 'js', 'position-guides.js')
        self.assertNotRegex(js, r'<img|\.png|\.jpg')
        self.assertLess(len(js.encode('utf-8')), 40 * 1024)

    def test_the_look_uses_the_themes_tokens(self):
        css = read('static', 'css', 'position-guides.css')
        css = re.sub(r'/\*.*?\*/', '', css, flags=re.S)
        self.assertEqual(set(re.findall(r'#[0-9a-fA-F]{3,8}\b', css)), {'#fff'})   # white on the navy banner only
        for token in ('var(--cfa-navy)', 'var(--card-shadow)', 'var(--eyebrow)', 'var(--good-fill)', 'var(--good-line)', 'var(--bad-fill)',
                      'var(--bad-line)', 'var(--warn-fill)', 'var(--inset-track)', 'var(--font-display)'):
            self.assertIn(token, css)


if __name__ == '__main__':
    unittest.main()
