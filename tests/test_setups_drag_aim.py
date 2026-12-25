"""A finger drag on Set Ups lands where the floating name shows it will.

Nov 11 2026 (Tim: dragging "swapped random different positions"): the name
rode above the fingertip and the spot under the fingertip took the drop, a
row off. Dec 19 2026 (Tim: the floating name "gets stuck for a moment and
then is no longer beneath my finger", so names dropped on the wrong spot):
the lift grew with the first 38 px of movement, so the name stood still and
then trailed the finger, and the drop went by the name. Now the floating name
sits beside the fingertip on its row from the first pixel, and the spot on
the fingertip's row takes the drop (read across the middle of the list's
rows, so the pencil or an edge still finds the row; the board's tiles go by
the fingertip). Moves redraw once a frame. A mouse aims with its pointer, as
before.

Run: python3 -m unittest discover tests
"""
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class DragAim(unittest.TestCase):
    def setUp(self):
        with open(os.path.join(ROOT, 'static', 'js', 'setups-board.js'), encoding='utf-8') as f:
            self.js = f.read()

    def test_the_spot_on_the_fingertips_row_takes_the_drop(self):
        target = self.js[self.js.index('function suDragTarget(){'):self.js.index('function suDragStart(){')]
        self.assertIn('if(!d.mouse && d.midX != null) hit = suDragTileAt(d.midX, d.y);', target)
        self.assertIn('if(!hit) hit = suDragTileAt(d.x, d.y);', target)
        self.assertIn("return hit === 'source' ? null : hit;", target)                     # back on its own spot: nothing moves
        self.assertNotIn('getBoundingClientRect', target)                                  # never by where the floating name is
        self.assertIn("return tile.dataset.suTile === suDrag.slot ? 'source' : tile;", self.js)
        self.assertIn("from.closest('.su-sheet-list')", self.js)                            # rows only; tiles by the fingertip

    def test_the_name_moves_with_the_finger_on_its_row(self):
        move = self.js[self.js.index('function suDragMove(){'):self.js.index('// Near the top or bottom of the screen')]
        self.assertNotIn('Math.hypot', move)                                               # no lift that grows as it moves
        self.assertIn('d.x - d.ghostW - 18', move)                                         # beside the fingertip
        self.assertIn('d.y - d.ghostH / 2', move)                                          # on its row
        self.assertIn('d.y - 18 - SU_DRAG_LIFT', move)                                     # a mouse: above, as before

    def test_moves_redraw_once_a_frame(self):
        self.assertIn('if(!d.moveRaf) d.moveRaf = requestAnimationFrame(', self.js)
        self.assertIn('cancelAnimationFrame(d.moveRaf);', self.js)


if __name__ == '__main__':
    unittest.main()
