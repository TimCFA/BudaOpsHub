"""One short encouraging line where someone just finished something (Tim,
Dec 8 2026: "incorporate encouraging and inspirational language, keeping it
simple, finding appropriate places to add it"). Never on a screen used
mid-rush (Set Ups, Timers, the Waste logger, the Prep Board), never the
Home banner. The kitchen's lines carry Spanish from the glossary."""
import os
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


class EncouragingLines(unittest.TestCase):
    def test_a_handoff_reset_thanks_the_team(self):
        self.assertIn('every zone reset ✓ Guests walk into that. Thank you.', read('static', 'js', 'zone-page.js'))

    def test_a_food_safety_walkthrough_says_why_it_matters_in_both_languages(self):
        js = read('static', 'js', 'food-safety.js')
        self.assertIn('Safe food is how we care for every guest.', js)
        self.assertIn("esText('Walkthrough done. Safe food is how we care for every guest.')", js)

    def test_a_form_sent_says_thank_you(self):
        eng = read('static', 'forms', 'forms-engine.js')
        self.assertIn("successSub: 'Thank you for speaking up.'", eng)
        self.assertIn("successSub: 'Gracias por hablar.'", eng)
        self.assertIn("it’s how the hub gets better.", read('static', 'forms', 'form-definitions.js'))

    def test_a_new_hire_hears_it_on_day_one_and_on_their_last_day_of_the_card(self):
        js = read('static', 'js', 'right-now.js')
        self.assertIn('Everyone here started on Day 1. Ask anything, anytime.', js)
        self.assertIn('Look how far you’ve come.', js)
        self.assertIn("We’re glad you’re here. Ask anything, anytime.", js)    # every other day, as before

    def test_a_waste_streak_says_keep_it_going(self):
        js = read('static', 'js', 'waste-period.js')
        self.assertIn("streak >= 2 ? `<em class=\"wp-cheer\">Keep it going${wpEs('Keep it going')}</em>`", js)
        self.assertIn("'Keep it going': '¡Sigue así!'", read('static', 'js', 'spanish.js'))

    def test_crushing_it_on_a_trial_says_so_by_name(self):
        self.assertIn('`Signed off. Crushing it${who ? `, ${who}` : \'\'}.`', read('static', 'js', 'trials.js'))


if __name__ == '__main__':
    unittest.main()
