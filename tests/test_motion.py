"""Motion stays quick and smooth (Dec 14 2026 motion audit; Tim: "It's
starting to feel a little choppy and slow")."""
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*p):
    with open(os.path.join(ROOT, *p), encoding='utf-8') as f:
        return f.read()


class Motion(unittest.TestCase):
    def test_page_change_is_a_short_fade_and_only_when_wanted(self):
        css = read('static', 'css', 'main.css')
        self.assertIn('.view.active{display:block;}', css)
        self.assertIn('@media (prefers-reduced-motion:no-preference){ .view.active{animation:fadein .12s ease-out;} }', css)
        self.assertIn('@keyframes fadein{from{opacity:0;}to{opacity:1;}}', css)

    def test_no_transition_on_all(self):
        # "all" animates padding, width and borders too: name what moves.
        for f in os.listdir(os.path.join(ROOT, 'static', 'css')):
            if f.endswith('.css') and not f.endswith('.gen.css'):
                self.assertNotRegex(read('static', 'css', f), r'transition\s*:\s*all\b', f)

    def test_home_and_lists_settle_inside_half_a_second(self):
        css = read('static', 'css', 'theme-cfa.css')
        for name in ('rnRise', 'rnFill'):
            for dur, delay in re.findall(name + r' (\.\d+)s(?: (\.\d+)s)?', css):
                self.assertLessEqual(float(dur) + float(delay or 0), 0.55, name)
        for d in re.findall(r'\.(?:rn|zr)-enter [^{]*\{animation-delay:(\.\d+)s;\}', css):
            self.assertLessEqual(float(d), 0.12)

    def test_the_now_pulse_never_redraws_a_shadow(self):
        css = read('static', 'css', 'theme-cfa.css')
        frames = re.search(r'@keyframes rnNow\{(.*?)\}\}', css).group(1)
        self.assertNotIn('box-shadow', frames)
        self.assertIn('.rn-sec-cal .rn-pill.is-bad::after{', css)

    def test_saved_data_waits_for_a_scroll_to_stop(self):
        js = read('static', 'js', 'storage.js')
        self.assertIn("if(stateMoving()){ stateRerenderPending = true; stateWhenStill(); return; }", js)
        self.assertIn("return now - stateScrollAt < 400 || (stateTouchAt > 0 && now - stateTouchAt < 10000);", js)

    def test_the_hidden_clock_does_not_tick(self):
        js = read('static', 'js', 'storage.js')
        self.assertIn("if(!el || getComputedStyle(el).display === 'none') return;", js)


if __name__ == '__main__':
    unittest.main()
