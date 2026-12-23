"""The bottom tab bar and the Nov 2026 refresh (Tim, Nov 12 2026).

On a touch screen (phones and every tablet) four places chosen for the role,
then Hub, sit at the bottom (Nov 23 2026); a computer keeps the tab row at
the top. Decided by touch, not width. Every page opens the one way
(launchShowTab), so the bar and the top row never disagree. Hub is a page
(/hub): a search, your go-tos, and five groups by when a page is used, each page
only for those who can open it. Measured in a headless browser when made;
this pins the rules.

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

ROOT = os.path.join(os.path.dirname(__file__), '..')


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def touch_block(css):
    """What a stylesheet says inside its last touch-screen media query."""
    start = css.rindex('@media (hover:none) and (pointer:coarse){')
    depth, i = 0, css.index('{', start)
    for j in range(i, len(css)):
        depth += {'{': 1, '}': -1}.get(css[j], 0)
        if depth == 0:
            return css[i + 1:j]
    raise AssertionError('the touch block never closes')


class BottomNav(unittest.TestCase):
    def setUp(self):
        self.css = read('static', 'css', 'theme-cfa.css')
        self.js = read('static', 'js', 'bottom-nav.js')
        self.page = read('cfa-buda-ops-hub-complete.html')

    def test_touch_screens_get_the_bar_and_computers_keep_the_tabs(self):
        touch = touch_block(self.css)
        self.assertIn('.tabs-wrap{display:none;}', touch)
        self.assertIn('.bnav{display:flex;', touch)
        # Off a touch screen the bar and its sheet are never drawn, and the tab row is untouched.
        before = self.css[:self.css.rindex('@media (hover:none) and (pointer:coarse){')]
        self.assertIn('.bnav{display:none;}', before)
        self.assertNotIn('.tabs-wrap{display:none', before)

    def test_what_is_pinned_to_the_bottom_sits_above_the_bar(self):
        touch = touch_block(self.css)
        self.assertIn(':root{--bnav-h:0px;}', self.css)
        for rule in ('.toast{bottom:calc(24px + var(--bnav-h));}',
                     '.update-banner{bottom:calc(16px + var(--bnav-h));}', '.app{padding-bottom:calc(60px + var(--bnav-h));}'):
            self.assertIn(rule, touch)
        # Pop-ups cover the bar (.overlay is 50); the Timers full screen hides it.
        self.assertIn('z-index:45;', touch)
        self.assertIn('body.tm-full .bnav{display:none;}', touch)
        # Set Ups' Coach tools live on the game plan card: no second bar (Nov 30 2026).
        self.assertNotIn('.su-toolbar', self.css)

    def test_the_home_screen_app_instead_of_chrome_guesswork(self):
        # Chrome for iPhone's toolbar floats over the page and tells it nothing; five
        # rounds of guessing (#356-#361) left it covered or a white strip. Tim, Dec 3
        # 2026, picked "Home screen app": no browser-specific room, a one-time tip.
        self.assertIn('viewport-fit=cover', self.page)
        utils = read('static', 'js', 'state-and-utils.js')
        for text in (self.page, self.css, utils):
            self.assertNotIn('crios', text)
            self.assertNotIn('--browser-bar', text)
        touch = touch_block(self.css)
        self.assertIn('--bnav-h:calc(var(--bnav-tile) + 8px + var(--bnav-gap) + var(--vv-gap,0px));', touch)
        self.assertIn('<script src="/static/js/install-tip.js" defer></script>', self.page)
        tip = read('static', 'js', 'install-tip.js')
        self.assertIn("if(!/iPhone|iPod/.test(u)) return false;", tip)
        self.assertIn("if(navigator.standalone === true) return false;", tip)
        self.assertIn("(display-mode: standalone)", tip)
        self.assertIn("localStorage.setItem(KEY", tip)
        self.assertIn("setTimeout(itShow, 4000)", tip)   # after Home's first seconds
        self.assertIn('.itip{position:fixed;left:12px;right:12px;bottom:calc(12px + var(--bnav-h));z-index:46;', self.css)
        # In the app: no bounce dragging the bar, nothing lifting it (Tim's phone, Dec 3 2026).
        self.assertIn('html.is-standalone, html.is-standalone body{overscroll-behavior-y:none;}', self.css)
        self.assertIn('html.is-standalone{--vv-gap:0px !important;}', self.css)
        manifest = read('static', 'manifest.json')
        self.assertIn('"display": "standalone"', manifest)
        self.assertNotIn('F6F1E8', manifest)   # no tan (theme)
        self.assertNotIn('content="#F6F1E8"', self.page)

    def test_one_bar_at_the_bottom_on_tasks(self):
        touch = touch_block(read('static', 'css', 'pass.css'))
        self.assertIn('.ps-nav{position:static;', touch)
        self.assertIn('.ps-fab{bottom:calc(16px + var(--bnav-h,0px));}', touch)

    def test_every_page_opens_the_one_way(self):
        self.assertIn("if(typeof launchShowTab === 'function') launchShowTab(view);", self.js)
        # It opens no page itself: the only activateView here is the wrapper that keeps the bar in step.
        self.assertEqual(re.findall(r'activateView\((?!view\)\{)', self.js), [])

    def test_a_bar_for_each_role(self):
        # One bar for every level (Tim, Dec 8 2026: "I do think we want the bottom bar to be the
        # same for all levels"; he picked Home, Set Ups, Lists, Waste, Hub on Dec 9).
        self.assertIn("const BAR = ['home', 'positions', 'zonereset', 'wastelog'];", self.js)
        self.assertIn("if(who === 'locked') return ['home', 'ourwhy', 'guides'];", self.js)
        self.assertIn("return BAR;", self.js)
        self.assertNotIn("who === 'director') return [", self.js)
        self.assertNotIn("who === 'kitchen') return [", self.js)
        self.assertIn("items.concat('hub')", self.js)
        # Lists opens the list last used on the device; a kitchen iPad starts on its Prep Board.
        self.assertIn("const LAST_LIST_KEY = 'cfaBudaLastList';", self.js)
        self.assertIn("v = role() === 'kitchen' && can('prepboard') ? 'prepboard' : 'zonereset';", self.js)
        self.assertIn("rnDeviceSide() === 'boh') return 'kitchen';", self.js)
        # The bar redraws when who's holding the device changes.
        for hook in ("'siRender', 'rnSetDeviceSide'", 'launchSetManager = async function'):
            self.assertIn(hook, self.js)

    def test_hub_is_a_page_with_its_own_address(self):
        self.assertIn('<div class="view" id="hubView"><div id="hubRoot" class="hub"></div></div>', self.page)
        self.assertIn("hub: '/hub'", read('static', 'js', 'page-links.js'))
        self.assertIn("'hub'", read('static', 'js', 'launch-mode.js').split('const LAUNCH_VIEWS')[1].split(';')[0])

    def test_hub_shows_a_page_only_to_those_who_can_open_it(self):
        # The same rules activateView keeps (navigation.js).
        for rule in ("case 'huddle': case 'safecount': return lead();", "case 'pea': return typeof siTrainerOrUp === 'function' && siTrainerOrUp();", "case 'knownumbers': return typeof knPageShown === 'function' ? knPageShown() : false;",
                     "case 'headcount': return typeof pfAllowed === 'function' && pfAllowed();", "case 'newhires': return typeof hcTalentFull === 'function' && hcTalentFull();", "case 'roles': return typeof rlShown === 'function' && rlShown() && !(typeof offForNow === 'function' && offForNow('roles'));",
                     "case 'directors': return typeof launchManager !== 'undefined' && !!launchManager;", "!LAUNCH_VIEWS.includes(view)) return false;"):
            self.assertIn(rule, self.js)

    def test_every_page_has_one_name_in_hub(self):
        views = set(re.findall(r'class="view[^"]*" id="(\w+)View"', self.page))
        names = set(re.findall(r"^    (\w+): \{label: '", self.js, re.M))
        self.assertEqual(views, names)
        # The top row's menus are filled from the same names (menus(): PAGES[v].label), never typed twice.
        self.assertIn('aria-expanded="false">Lists <', self.page)
        self.assertIn('>Waste <', self.page)
        self.assertIn('${esc(p.label)}', self.js[self.js.index('function menus('):])

    def test_hub_text_is_escaped(self):
        self.assertIn('${esc(query.trim())}', self.js)
        self.assertNotIn('${query', self.js)

    def test_it_loads_with_the_first_group(self):
        # Straight after early-paint.js, so a phone has its tabs as soon as Home
        # shows; after navigation.js and launch-mode.js, which it leans on.
        scripts = re.findall(r'<script src="/static/js/([^"]+)\.js" defer></script>', self.page)
        at = scripts.index('bottom-nav')
        self.assertEqual(scripts[at - 1], 'early-paint')
        for needs in ('navigation', 'launch-mode'):
            self.assertLess(scripts.index(needs), at, needs)

    def test_only_home_and_set_ups_take_a_tap_while_the_rest_loads(self):
        touch = touch_block(self.css)
        self.assertIn('body.hub-warming .bnav-btn:not([data-bnav="home"]):not([data-bnav="positions"]){pointer-events:none;opacity:.45;}', touch)
        self.assertIn('body.hub-warming::after{bottom:calc(14px + var(--bnav-h));}', touch)

    def test_dark_mode_moves_into_hub_on_touch(self):
        self.assertIn('.hdr .hdr-theme{display:none;}', touch_block(self.css))
        self.assertIn("document.getElementById('hdrTheme')", self.js)

    def test_no_emoji_in_the_bar(self):
        self.assertEqual(re.findall('[\U0001F300-\U0001FAFF☀-➿]', self.js), [])


class Refresh(unittest.TestCase):
    def setUp(self):
        self.css = read('static', 'css', 'theme-cfa.css')

    def test_the_header_has_no_clock_but_keeps_its_element(self):
        self.assertIn('.clock{display:none;}', self.css)
        self.assertIn('id="clock"', read('cfa-buda-ops-hub-complete.html'))   # storage.js still writes the time into it

    def test_selected_is_ink_on_set_ups(self):
        self.assertIn('.su-strip .day-pill.active{background:var(--text-primary);border-color:var(--text-primary);}', self.css)
        self.assertIn('.su-strip .day-pill.is-today{border-color:var(--cfa-red);}', self.css)   # today keeps its red outline

    def test_positions_and_zones_are_rows_in_one_card(self):
        self.assertIn('#allDayparts .su-sheet-list .su-rowwrap{background:transparent;border:0;border-radius:0;}', self.css)
        self.assertIn('#allDayparts .su-sheet-list .su-row{box-shadow:none;', self.css)        # no stripe down the left edge
        self.assertIn('color-mix(in srgb,var(--zc) 22%,var(--cfa-white))', self.css)            # the zone colour is on the number
        # Zone Resets left this for tiles on Nov 23 2026 (tests/test_zone_reset_flow.py), and the Leader Transition List came off the hub.
        self.assertIn('#allDayparts .su-dp.is-open{border-radius:16px;box-shadow:0 6px 18px rgba(20,23,28,0.07);}', self.css)

    def test_waste_keeps_its_navy_pills(self):
        # Only the Lists pills became the one-row ink switch; Waste's are as they were.
        self.assertIn('.launch-pill.active{background:var(--cfa-navy);border-color:var(--cfa-navy);color:#F4F7FA;}', self.css)
        self.assertIn('.launch-subnav[aria-label="Lists"] .launch-pill.active{background:var(--text-primary);color:#F4F7FA;}', self.css)

    def test_selected_text_stays_readable_in_the_dark(self):
        dark = read('static', 'css', 'dark.css')
        for sel in ('.su-strip .day-pill.active b', '.su-side-opt.is-on'):
            self.assertIn(f'html[data-theme="dark"] {sel}', dark)


class PageDescriptions(unittest.TestCase):
    """Every page says what it is for, in Hub, on Talent and in the computer's
    menus (Tim, Dec 6 2026: mini descriptors, from Levelset's menu)."""
    def setUp(self):
        self.js = read('static', 'js', 'bottom-nav.js')
        self.css = read('static', 'css', 'theme-cfa.css')
        self.page = read('cfa-buda-ops-hub-complete.html')
        start = self.js.index('const PAGES = {')
        self.pages = self.js[start:self.js.index('\n  };', start)]

    def test_every_page_has_a_line(self):
        rows = re.findall(r"\n    (\w+): \{label: [^\n]*\}", self.pages)
        self.assertGreater(len(rows), 25)
        for row in re.findall(r"\n    \w+: \{label: [^\n]*\}", self.pages):
            m = re.search(r'about: "([^"]+)"', row)
            self.assertTrue(m, row)
            self.assertLessEqual(len(m.group(1)), 48, row)

    def test_hub_talent_and_menus_show_it(self):
        self.assertIn('${full && p.about ? `<span class="hub-about">${esc(p.about)}</span>` : \'\'}', self.js)
        self.assertIn("t.about || PAGES[t.key].about", self.js)
        self.assertIn("(PAGES[v].about || '')", self.js)   # search finds a page by what it's for
        self.assertIn(".tab-dropdown-item[data-view]", self.js)
        self.assertIn('.tab-dropdown-item .tab-about{', self.css)
        for view in re.findall(r'class="tab-dropdown-item[^"]*"[^>]*data-view="(\w+)"', self.page):
            self.assertIn(f"\n    {view}: {{label:", self.pages, view)


if __name__ == '__main__':
    unittest.main()


class HubLayout(unittest.TestCase):
    """Hub reorganized (Tim, Dec 8 2026: "it still feels a little difficult
    to navigate"; the mock-up was "Better"): Find a page, Your go-tos, five
    groups by when a page is used, three columns on an iPad, a small foot."""
    def setUp(self):
        self.js = read('static', 'js', 'bottom-nav.js')
        self.css = read('static', 'css', 'theme-cfa.css')
        start = self.js.index('const PAGES = {')
        self.pages = re.findall(r"^    (\w+): \{label: '", self.js[start:self.js.index('\n  };', start)], re.M)

    def groups(self):
        body = self.js[self.js.index('const CATS = ['):]
        body = body[:body.index('\n  ];')]
        return {k: re.findall(r"'(\w+)'", v) for k, v in re.findall(r"\{key: '(\w+)'.*?views: \[([^\]]*)\]", body)}

    def test_six_groups_by_when_a_page_is_used(self):
        g = self.groups()
        # One name each everywhere (Tim, Dec 8 2026: "segmenting the website more clearly");
        # Plan and order split into Plan and Requests (Tim, Dec 9 2026); Leaderboards its own (Dec 11 2026).
        # Admin last (Tim, Dec 12 2026: "create an admin page for stuff like this"), only for those who can open it.
        self.assertEqual(list(g), ['lists', 'scoreboards', 'leaderboards', 'talent', 'plan', 'requests', 'culture', 'admin'])
        for label in ("label: 'Lists', es: 'Listas'", "label: 'Scoreboards', es: 'Tableros'", "label: 'Plan', es: 'Planear'", "label: 'Requests', es: 'Solicitudes'", "label: 'Culture', es: 'Cultura'", "label: 'Leaderboards', es: 'Clasificaciones'"):
            self.assertIn(label, self.js)
        self.assertNotIn("label: 'Plan and order'", self.js)

    def test_plan_and_requests(self):
        # Tim, Dec 9 2026: Plan is the schedule, the calendar and the like; Requests is the forms,
        # the orders and task delegation (Tasks stays switched off, launch-mode.js).
        g = self.groups()
        self.assertEqual(g['plan'], ['schedule', 'builder', 'calendar', 'forecast', 'roles'])
        self.assertEqual(g['requests'], ['forms', 'vendors', 'hospitality', 'tasks'])
        self.assertIn("admin: 'requests'", self.js)   # a later admin page lands in Requests
        self.assertIn('const TASKS_SHOWN = false;', read('static', 'js', 'launch-mode.js'))
        # The computer's menu takes its name from CATS, so the name is one place.
        self.assertIn("lb.innerHTML !== name) lb.innerHTML = name;", self.js)

    def test_every_page_has_one_place(self):
        g = self.groups()
        placed = [v for vs in g.values() for v in vs]
        self.assertEqual(len(placed), len(set(placed)))
        # The bar's own pages, the Talent page (its pages are rows) and Manage (the foot) aren't rows.
        foot = ['home', 'positions', 'wastelog', 'hub', 'talent', 'manage', 'needsyou']
        self.assertIn("const HUB_FOOT = ['home', 'positions', 'wastelog', 'hub', 'talent', 'manage', 'needsyou'];", self.js)
        # Every scoreboard in Scoreboards, and only there.
        self.assertEqual(g['scoreboards'], ['scoreboard', 'knownumbers', 'cem'])
        self.assertEqual(sorted(set(self.pages) - set(foot)), sorted(placed))
        # A page added later still lands in a group by its PAGES group.
        self.assertIn("HUB_OF[PAGES[v].group] === g.key", self.js)

    def test_go_tos(self):
        self.assertIn("Your go-tos${es ? ' <i>Lo de siempre</i>' : ''}", self.js)
        self.assertIn('const GOTOS_LEARN = true;', self.js)   # Tim's call, asked Dec 8 2026
        self.assertIn("const VISITS_KEY = 'cfaBudaVisits';", self.js)
        self.assertIn('if(now !== was) noteVisit(now);', self.js)
        # Never a page that's on the bar, and only what the person can open.
        self.assertIn("ok = v => PAGES[v] && can(v) && !mine.includes(v)", self.js)
        g = self.groups()
        placed = set(v for vs in g.values() for v in vs)
        for role, views in re.findall(r"^    (\w+): \[([^\]]*)\],?$", self.js[self.js.index('const GOTOS = {'):self.js.index('const GOTO_N')], re.M):
            for v in re.findall(r"'(\w+)'", views):
                self.assertIn(v, placed, (role, v))

    def test_four_columns_on_an_ipad_one_on_a_phone(self):
        # Tim, Dec 19 2026, A of the mock-ups: groups in one fixed order, never moved to even out columns.
        self.assertIn("const HUB_COLS = [['lists', 'scoreboards'], ['plan', 'requests', 'leaderboards'], ['talent'], ['culture', 'admin']];", self.js)
        self.assertIn('function hubColumns(groups)', self.js)
        self.assertIn('.hub-col{display:contents;}', self.css)
        self.assertIn('.hub-cols{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));', self.css)
        self.assertIn('.hub-cols .hub-card{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));}', self.css)   # a phone: two across

    def test_one_line_a_page(self):
        # The name alone; what it is for only on a search's results; Spanish only on the kitchen's side.
        self.assertIn('es = full || kitchenSide()', self.js)
        self.assertIn('hits.map(v => row(v, true))', self.js)
        self.assertIn('.hub-row:not(.is-full){min-height:44px;', self.css)
        self.assertIn('style="order:${i}"', self.js)   # a phone reads the groups in their order
        self.assertIn('@media (min-width:900px){.hub{max-width:1180px;}}', self.css)

    def test_the_foot(self):
        # Needs you, Feedback, dark mode; Manage went up to the go-tos (Tim, Dec 19 2026).
        for bit in ('foot += nyHubFoot()', 'data-hub-feedback', 'data-hub-theme role="switch"'):
            self.assertIn(bit, self.js)
        self.assertNotIn('hub-recent', self.css)


class FloatingBar(unittest.TestCase):
    """The phone's bar as one frosted capsule (Tim, Dec 15 2026: option A, every name kept, with the
    floating pill's look; ChatGPT's four additions): the open tab an ink tile that slides, Spanish only
    where the screen is the kitchen's, Posiciones for Set Ups, out of the way under the keyboard, and
    each tab back where it was left."""
    def setUp(self):
        self.css = read('static', 'css', 'theme-cfa.css')
        self.touch = touch_block(self.css)
        self.js = read('static', 'js', 'bottom-nav.js')

    def test_capsule_and_ink_tile(self):
        self.assertIn('border-radius:999px;background:rgba(255,255,255,.82);-webkit-backdrop-filter:blur(20px)', self.touch)
        self.assertIn('.bnav-pill{position:absolute;', self.touch)
        self.assertIn('background:var(--text-primary);', self.touch.split('.bnav-pill{', 1)[1].split('}', 1)[0])
        self.assertIn('.bnav-btn.active .bnav-lb{font-weight:700;color:var(--cfa-white);}', self.touch)
        self.assertNotIn('#FBE3E4', self.touch)   # red is "needs someone", never "selected"
        self.assertIn("pill.style.transform = `translateX(${on.offsetLeft}px)`;", self.js)

    def test_slide_only_when_wanted(self):
        motion = self.touch.split('@media (prefers-reduced-motion:no-preference){', 1)[1]
        self.assertIn('.bnav-pill.is-sliding{transition:transform .18s', motion)

    def test_spanish_on_the_kitchen_side_only(self):
        self.assertIn('.bnav-es{display:none;', self.touch)
        self.assertIn('html.bnav-has-es .bnav-es{display:block;}', self.touch)
        self.assertIn("document.documentElement.classList.toggle('bnav-has-es', role() !== 'locked' && kitchenSide());", self.js)
        self.assertIn("barEs: 'Posiciones'", self.js)

    def test_keyboard_and_scroll(self):
        self.assertIn('html.kb-open .bnav{display:none;}', self.touch)
        self.assertIn('scrolledTo[from] = window.scrollY;', self.js)

