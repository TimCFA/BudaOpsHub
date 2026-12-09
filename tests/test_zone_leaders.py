"""Zone reset leaders (Tim, Dec 8 2026: "Leaderboard for zone resets, who is
the best at completing them"; zone-page.js zrLeaderboard / zrLeadersHtml).

The rules: a person's resets are the zones they owned at each handoff (their
Set Ups position, a zone handed to them, Final Check for the Lead Captain) on
the period's open days, today's only once its hour is over. The score is the
share of those zones' items ticked, whoever ticked them, so working more
shifts is no head start; three resets at least (ZR_LB_MIN) to be on the
board, and a 0% is nobody's place on a board. Ties go to more zones finished,
then more resets. Leaders see everyone; the team sees the top five and their
own week, worded as what's next. Nothing new is saved.

Runs zone-page.js in node (tests/zone_page_runner.js); who owns a zone is
stubbed the same every day. Names are made up.
Run: python3 -m unittest discover tests
"""
import json
import os
import unittest

from test_zone_reset_flow import run, read, B_L, CLOSE

# Wednesday Nov 25 2026, 12:20 PM: Monday and Tuesday count whole, Wednesday
# only Breakfast to Lunch (its hour ended 11:30).
WED = '2026-11-25T12:20:00-06:00'
HELP = """
  const tickOn = (day, h, z, n) => { zoneChecklistState[day] = zoneChecklistState[day] || {}; zoneChecklistState[day][h] = zoneChecklistState[day][h] || {};
    const b = zoneChecklistState[day][h][z] = {}; getZoneItems(z).slice(0, n === undefined ? 99 : n).forEach(it => { b[it] = {initials: 'TL', ts: 1}; }); };
  const own = (h, z, names) => { owners[h + '|' + z] = names; };
"""
BL, CL = json.dumps(B_L), json.dumps(CLOSE)
SETUP = f"""
  own({BL}, 'Dining Room', ['Ana Diaz']);          // 3 resets: Mon all, Tue half, Wed none -> 50%
  tickOn('2026-11-23', {BL}, 'Dining Room'); tickOn('2026-11-24', {BL}, 'Dining Room', 5);
  own({BL}, 'Front Counter', ['Cara Moss']);       // 3 resets: Mon all -> 33%
  tickOn('2026-11-23', {BL}, 'Front Counter');
  own({CL}, 'Restrooms', ['Ben Ito']);             // Close: Mon and Tue only (Wed's is still to come) -> 2 resets, 100%
  tickOn('2026-11-23', {CL}, 'Restrooms'); tickOn('2026-11-24', {CL}, 'Restrooms');
  own({BL}, 'Outside', ['Dee Park']);              // 3 resets, nothing ticked
  tickOn('2026-11-25', {CL}, 'Outside');           // not hers, and not over yet: counts for nobody
"""


def case(op, at=WED):
    return {'op': f"c => {{ {HELP} {SETUP} {op} }}", 'at': at}


class TheRules(unittest.TestCase):
    def test_a_share_of_the_zones_they_owned_on_finished_handoffs(self):
        got = run(case("return zrLeaderboard('week', 12 * 60 + 20).map(r => [r.name, r.resets, r.finished, r.n + '/' + r.d, r.pct]);"))[0]
        self.assertEqual(got, [['Ben Ito', 2, 2, '16/16', 100], ['Ana Diaz', 3, 1, '15/30', 50],
                               ['Cara Moss', 3, 1, '10/30', 33], ['Dee Park', 3, 0, '0/24', 0]])

    def test_the_weeks(self):
        got = run(case("return [zrLbRange('week', today), zrLbRange('last', today)].map(r => [r.from, r.to, r.days.length]);"))[0]
        self.assertEqual(got, [['2026-11-23', '2026-11-25', 3], ['2026-11-16', '2026-11-22', 6]])   # Sunday is closed

    def test_ties_go_to_zones_finished_then_resets(self):
        got = run(case(f"""own({BL}, 'The Spot', ['Eve Lund']); tickOn('2026-11-23', {BL}, 'The Spot', 1); tickOn('2026-11-24', {BL}, 'The Spot', 1); tickOn('2026-11-25', {BL}, 'The Spot', 1);
          own({BL}, 'Final Check', ['Fay Ross']); tickOn('2026-11-23', {BL}, 'Final Check'); tickOn('2026-11-24', {BL}, 'Final Check', 0);
          return zrLeaderboard('week', 12 * 60 + 20).filter(r => r.pct === 33).map(r => [r.name, r.finished]);"""))[0]
        self.assertEqual(got, [['Cara Moss', 1], ['Fay Ross', 1], ['Eve Lund', 0]])


class WhoSeesWhat(unittest.TestCase):
    def test_leaders_see_the_whole_board(self):
        html = run(case("return zrLeadersHtml(12 * 60 + 20);"))[0]
        self.assertIn('Zone reset leaders', html)
        self.assertLess(html.index('<b>Ana</b>'), html.index('<b>Cara</b>'))
        self.assertIn('Ana</b> is leading the way: 50% of their zones done.', html)
        self.assertIn('Under 3 resets so far: Ben 100%', html)              # one perfect night doesn't top it
        self.assertIn('Still to start on their zones: 1</summary>Dee', html)
        self.assertNotIn('<b>Dee</b>', html)                                # 0% is nobody's place on the board
        self.assertIn('data-zr-lb="last"', html)

    def test_the_team_sees_the_top_five_and_whats_next_for_them(self):
        more = ''.join(f"own({BL}, {json.dumps(z)}, [{json.dumps(n)}]); tickOn('2026-11-23', {BL}, {json.dumps(z)}, 1);"
                       for z, n in (('Restrooms', 'Gus Hill'), ('Bagging Station', 'Hal Ng'), ('Drinks Zone', 'Jo Sun'), ('The Spot', 'Ida Cho')))
        got = run(case(more + "acUser = {name: 'Jo Sun', role: 'member'}; return zrLeadersHtml(12 * 60 + 20);"),
                  case("acUser = {name: 'Dee Park', role: 'member'}; return zrLeadersHtml(12 * 60 + 20);"),
                  case("acUser = {name: 'Ana Diaz', role: 'member'}; return zrLeadersHtml(12 * 60 + 20);"),
                  case("acUser = {name: 'Ben Ito', role: 'trainer'}; return zrLeadersHtml(12 * 60 + 20);"))
        jo, dee, ana, ben = got
        self.assertEqual(jo.count('class="zr-lb-row'), 6)                    # the top five, then their own row
        self.assertIn('<ol class="zr-lb-list zr-lb-mine" start="6">', jo)
        self.assertIn('1% more of your zones puts you in the top five.', jo)
        self.assertIn('Tick your zone’s list at the next handoff to get on the board.', dee)
        self.assertIn('You</b> are leading the way: 50% of your zones done.', ana)
        self.assertIn('You’re leading the way. Keep it going!', ana)
        self.assertIn('1 more zone reset puts you on the board.', ben)
        for html in got:                                                     # no lists of who hasn't started
            self.assertNotIn('Still to start', html)
            self.assertNotIn('Under 3 resets', html)

    def test_an_empty_week_says_so_kindly(self):
        html = run({'op': "c => zrLeadersHtml(600)", 'at': '2026-11-23T10:00:00-06:00'})[0]
        self.assertIn('Nobody’s on the board yet this week. Reset your zone to be the first.', html)


class Wiring(unittest.TestCase):
    def test_on_the_day_beside_the_last_six_days(self):
        zp = read('static', 'js', 'zone-page.js')
        # The board lives in Scoreboards → Zones (Dec 8 2026); Zone Resets keeps one line to it.
        self.assertIn('${zrHistoryHtml()}${zrLeadersLinkHtml()}${leader ? zrRecentHtml() : \'\'}', zp)
        self.assertIn('zrLeadersHtml(', zp.split('function sbRenderZones(')[1].split('\n}')[0])
        self.assertIn("const lb = e.target.closest('[data-zr-lb]');", zp)
        css = read('static', 'css', 'theme-cfa.css')
        self.assertIn('.zr-lb{margin-top:14px;', css)
        self.assertNotIn('#', css[css.index('.zr-lb{'):css.index('.zr-lb-how{')])   # tokens only, no new hex


if __name__ == '__main__':
    unittest.main()
