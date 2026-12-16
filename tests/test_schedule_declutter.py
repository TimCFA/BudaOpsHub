"""The Schedule Builder shows the schedule first (Tim, Dec 15 2026: "first
thing i want to see is the actual schedule"; computers "need quick access to
things like numbers, rules, copy last week"). He picked "One toolbar", and for
a phone "week grid, tap a day for list" (no bar for a shift).

Run: python3 -m unittest discover tests
"""
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def fn(js, name):
    body = js[js.index(f'function {name}('):]
    return body[:body.index('\n}\n')]


JS = read('static', 'js', 'schedule-builder.js')
CSS = read('static', 'css', 'schedule-builder.css')


class OneToolbar(unittest.TestCase):
    def test_every_tool_is_one_row_under_the_head(self):
        tools = fn(JS, 'sdToolsList')
        for attr in ('data-sn-open', 'data-sd-copy', 'data-sd-bring', 'data-sd-rules', 'data-sd-requests'):
            self.assertIn(attr, tools)
        head = fn(JS, 'sdHeadHtml')
        self.assertIn('class="sd-tools" role="toolbar"', head)
        self.assertIn('sdToolsList()', head)
        self.assertIn('data-sd-tools', head)          # a phone's one button for them
        self.assertIn('sdStatsHtml()', head)

    def test_the_big_tiles_are_gone_from_over_the_week(self):
        screen = fn(JS, 'sdWeekScreen')
        self.assertNotIn('sdTilesHtml', JS)
        self.assertNotIn('sd-tiles', screen)
        self.assertLess(screen.index('sd-main'), screen.index('sd-rail'))

    def test_a_phone_hides_the_title_the_tools_row_and_the_banner(self):
        phone = CSS[CSS.index('/* A phone opens on the schedule'):]
        phone = phone[:phone.index('\n}\n')]
        self.assertIn('.sd-top-l,.sd-stats,.sd-tools,.sd-rail .sd-banner{display:none;}', phone)
        self.assertIn('.sd-tools-b{display:inline-flex;}', phone)
        self.assertIn('.sd-glance{display:flex;', phone)

    def test_the_tools_sheet_closes_before_a_tool_opens(self):
        self.assertIn("if(s.type === 'tools')", JS)
        self.assertIn("if(inSheet && sdSheet && sdSheet.type === 'tools' && q('.sd-tool')) sdCloseSheet();", JS)
        self.assertIn("if(q('[data-sd-tools]')){ sdSheet = {type: 'tools'", JS)
        self.assertIn("if(q('[data-sd-check]'))", JS)

    def test_an_empty_week_holds_its_ways_to_start(self):
        empty = fn(JS, 'sdEmptyHtml')
        for attr in ('data-sd-copy', 'data-sd-bring', 'data-sd-add', 'data-sd-from-setups'):
            self.assertIn(attr, empty)
        self.assertNotIn('No shifts yet', fn(JS, 'sdRailHtml'))
        self.assertIn('sdEmptyHtml()', fn(JS, 'sdWeekScreen'))


class PhoneWeek(unittest.TestCase):
    def test_a_phone_opens_on_the_week_drawn_small(self):
        self.assertEqual(JS.count("if(!sdMode) sdMode = 'week';"), 2)
        self.assertNotIn("SD_ROOM.matches ? 'week' : 'day'", JS)
        self.assertIn('if(!SD_ROOM.matches) return sdPhoneWeekHtml();', fn(JS, 'sdGridHtml'))
        week = fn(JS, 'sdPhoneWeekHtml')
        self.assertIn('data-sd-day=', week)            # a day's name opens the day
        self.assertIn('data-sd-shift=', week)
        self.assertIn('data-sd-add data-sd-name=', week)
        self.assertNotIn('sd-track', week)
        self.assertIn("SD_ROOM.addEventListener('change'", JS)

    def test_a_day_on_a_phone_is_a_time_list_before_the_numbers(self):
        day = fn(JS, 'sdDayHtml')
        phone = day[day.index('if(!SD_ROOM.matches){'):]
        phone = phone[:phone.index('\n  }\n')]
        self.assertLess(phone.index('sdTimeListHtml(shifts)'), phone.index('flags.map'))
        self.assertLess(phone.index('flags.map'), phone.index('numbers ||'))
        self.assertNotIn('sd-track', fn(JS, 'sdTimeRow'))

    def test_opening_mid_and_closing(self):
        self.assertIn("const SD_PARTS = [['open', 'Opening'], ['mid', 'Mid'], ['close', 'Closing']];", JS)
        part = JS[JS.index('const sdPartOf'):].split('\n')[0]
        self.assertIn('21 * 60', part)
        self.assertIn('10 * 60 + 30', part)

    def test_the_phone_week_fits_without_scrolling_sideways(self):
        rule = re.search(r'\.sd-pw-h,\.sd-pw-r\{[^}]*\}', CSS).group(0)
        self.assertIn('repeat(6,minmax(0,1fr))', rule)
        self.assertNotIn('min-width:', rule)
        self.assertRegex(CSS, r'\.sd-pw-c\{[^}]*min-height:44px')


if __name__ == '__main__':
    unittest.main()
