"""Trials (Tim, Dec 3 2026: "I feel like it's an antiquated ui and structure.
Feel free to start completely over from scratch... The content should still
be based on the trainer and team lead playbooks"; he picked "Build it as
mocked up").

Someone on their way to Trainer (30 days, the Trainer Playbook) or Team Lead
(90 days, the Leadership Playbook's Team Leader 90 Day Trial) has a trial:
the playbook's items in its weeks, each signed off by a leader who watched
it, on the store's own PEA scale (Not yet / On the rise / Crushing it), with
a line on what they saw. On the rise or Crushing it signs an item off; Not
yet keeps it open. Every trial ends with a decision: certify, extend two
weeks, or not yet, and the record is kept.

Who (enforced here):
  Team Leads and up (and the Admin Team, and the manager PIN) see every
  trial and sign items off, never their own trial.
  Directors and the manager PIN start a trial, change its coach, decide
  it, and take one away that was started by mistake.
  The person in a trial sees their own: where they are, what's next, what
  their coach saw, and can say they're ready to be watched.
  Nobody else sees anything.

Storage: one Firebase record per event under trials/events/<id>, written
once and never changed (the Pass's way, pass_api.py), never a saved-state
section, so it never touches /api/state/sync. The rules live here only; the
page (static/js/trials.js) draws what /api/trials sends.

The old trackers (trainer-trial.js, team-lead-trial.js) kept their trials in
the saved `people` section (trainerTrainees, trainerProgress,
teamLeadTrainees, teamLeadProgress). Those keys stay as they are, still
loaded and saved; the first time this runs, each trial in them is carried
over as events with fixed ids (so two servers doing it at once write the
same records), and trials/imported marks it done.

  GET  /api/trials            the trials this person may see, the playbooks
  GET  /api/trials/mine       the signed-in person's own open trial, or none (Home)
  POST /api/trials/events     {type, cid, data}
        start   {kind, name, coach, start}             the talent director (else directors, Talent Leaders)
        mark    {trial, item, grade 1-3, note}          Team Leads and up
        ready   {trial}                                 the person in it (or a leader)
        coach   {trial, coach}                          directors
        decide  {trial, outcome, note}                  directors
        remove  {trial}                                 directors
      The path (Tim, Dec 23 2026; trial_prep.py has the lists and areas):
        prep      {trial, item, done, date, time, note} Team Leads and up; passwords and keys the Admin Team or a director
        begin     {trial}                               whoever may start one, once every item is ready
        book      {trial, date, time, with}             Team Leads and up
        self      {trial, scores, note}                 the person in it
        coachnote {trial, note}                         Team Leads and up
        score     {trial, scores, notes}                Team Leads and up
        preplist  {kind, items}                         whoever may start one
        director  {name}                                a director signed in by name
  GET  /api/trials/check      ?name=&kind=: what the hub knows before a trial starts

One path: getting ready (the pre-work), the trial, the evaluation, the
decision (`stage` on each). A trial started for today or later waits for its
pre-work before Day 1; one whose Day 1 has passed is under way already and
has none. "Our talent director will be the one person who has the
functionality to start someone's ... trial": the `director` event names that
person; until a director has, it is as it was. Certifying needs a finished
evaluation and sends the Certification Review (`certify`, forms_api.py).
"""
import hashlib
import re
import secrets
import threading
import time
from datetime import date as _date, datetime, timedelta, timezone

from flask import jsonify, request

import pea_mine
import trial_prep as path

ROOT = 'trials'
LEADS = ('director', 'manager', 'admin', 'lead')
OWNERS = ('director', 'manager')
EVENT_TYPES = ('start', 'mark', 'ready', 'coach', 'decide', 'remove',
               'prep', 'begin', 'book', 'self', 'coachnote', 'score', 'preplist', 'director')
OUTCOMES = ('certify', 'extend', 'notyet')
GRADES = {1: 'Not yet', 2: 'On the rise', 3: 'Crushing it'}
SIGNED_OFF = 2                   # On the rise or better signs an item off
EXTEND_DAYS = 14
DECIDE_WITHIN = 6                # the decision is due this many days before the end
MAX_BODY = 12_000
NOTE_MAX = 400
IDP_MAX = 800
EVAL_NEAR = 7                    # the evaluation is up this many days before it is due
RESULT_DAYS = 30                 # the person can look back at their result this long
FINISHED_SHOWN = 40
IMPORTED_BY = 'Carried over'


# The two playbooks. Periods are the playbook's weeks (Trainer) and two-week
# blocks (Team Lead), each with its first and last day of the trial.
KINDS = {
    # No playbook of its own: their positions, week by week, are New Hires'.
    'member': {
        'label': 'Team Member', 'days': 30, 'book': 'New Hires',
        'about': '30 days from new hire to Certified Team Member',
        'tracks': {},
        'periods': [{'id': 1, 'label': 'The 30 days', 'short': 'DAYS', 'theme': 'Learning the positions', 'motto': 'Their training plan is on New Hires', 'first': 1, 'last': 30}],
        'sitdowns': [{'item': '', 'day': 30, 'title': 'Certify, extend or not yet', 'about': 'The end of the 30 days'}],
        'items': [],
    },
    'trainer': {
        'label': 'Trainer', 'days': 30, 'book': 'Trainer Playbook',
        'about': '30 days from Certified Team Member to certified Trainer',
        'tracks': {'managerial': 'Managerial', 'leadership': 'Leadership'},
        'periods': [
            {'id': 1, 'label': 'Week 1', 'short': 'WK 1', 'theme': 'Foundation & Mindset', 'motto': 'Lead self first', 'first': 1, 'last': 7},
            {'id': 2, 'label': 'Week 2', 'short': 'WK 2', 'theme': 'Skill Practice & Zone Ownership', 'motto': 'Model the standard', 'first': 8, 'last': 14},
            {'id': 3, 'label': 'Week 3', 'short': 'WK 3', 'theme': 'Coaching & Mentorship', 'motto': 'Lead others with influence', 'first': 15, 'last': 21},
            {'id': 4, 'label': 'Week 4', 'short': 'WK 4', 'theme': 'Ownership & Execution', 'motto': 'Multiply the mission', 'first': 22, 'last': 30},
        ],
        # The sit-downs the playbook names, by the day they fall on.
        'sitdowns': [
            {'item': 'w3-checkpoint', 'day': 21, 'title': 'Mid-trial checkpoint', 'about': 'With a director: Oreo feedback on coaching, PEAs and 3H'},
            {'item': '', 'day': 30, 'title': 'Certify, extend or not yet', 'about': 'Then the 360 toward Certified Pay'},
        ],
    },
    'lead': {
        'label': 'Team Lead', 'days': 90, 'book': 'Leadership Playbook',
        'about': '90 days from Team Member to certified Team Leader',
        'tracks': {'ops': 'Business & Execution', 'leadership': 'Leadership Development'},
        'periods': [
            {'id': 1, 'label': 'Weeks 1–2', 'short': 'WK 1–2', 'theme': 'Business Framework, Vision & Mission', 'motto': 'Month 1 · Foundations', 'first': 1, 'last': 14},
            {'id': 2, 'label': 'Weeks 3–4', 'short': 'WK 3–4', 'theme': 'The Flywheel & Role Clarity', 'motto': 'Month 1 · Foundations', 'first': 15, 'last': 28},
            {'id': 3, 'label': 'Weeks 5–6', 'short': 'WK 5–6', 'theme': 'Winning Hearts Every Day', 'motto': 'Month 2 · Skills & Execution', 'first': 29, 'last': 42},
            {'id': 4, 'label': 'Weeks 7–8', 'short': 'WK 7–8', 'theme': 'Leading Others & Knowing the Numbers', 'motto': 'Month 2 · Skills & Execution', 'first': 43, 'last': 56},
            {'id': 5, 'label': 'Weeks 9–10', 'short': 'WK 9–10', 'theme': 'Managing Costs & Cash', 'motto': 'Month 3 · Application & Assessments', 'first': 57, 'last': 70},
            {'id': 6, 'label': 'Weeks 11–12', 'short': 'WK 11–12', 'theme': 'Assessments & Certification', 'motto': 'Month 3 · Application & Assessments', 'first': 71, 'last': 90},
        ],
        'sitdowns': [
            {'item': 'b6-coaching-eval', 'day': 84, 'title': 'Coaching evaluation', 'about': 'With senior leaders: wins, gaps and readiness'},
            {'item': '', 'day': 90, 'title': 'Certify, extend or not yet', 'about': 'The end of the 90 days'},
        ],
    },
}

# Each item, from the old trackers' lists word for word (ids kept, so the
# trials carried over keep their sign-offs).
TRAINER_ITEMS = [
    {'id': 'w1-purpose', 'period': 1, 'track': 'managerial', 'title': 'Vision, Mission & Corporate Purpose', 'desc': 'Know WHED (Winning Hearts Every Day) and the Operational Excellence / 2nd Mile / Attentive & Friendly framework behind it.', 'ref': 'Playbook p.5–6'},
    {'id': 'w1-3h', 'period': 1, 'track': 'leadership', 'title': '3H Values — Hospitality, Hustle, Humility', 'desc': 'Can define all three and give a real example of modeling each one on shift.', 'ref': 'Playbook p.7'},
    {'id': 'w1-role', 'period': 1, 'track': 'managerial', 'title': 'Role of a Trainer', 'desc': 'Understands the 5 pillars: Engage with Energy, Model Excellence, Train with Clarity, Celebrate & Challenge, Grow the Future.', 'ref': 'Playbook p.8–9'},
    {'id': 'w1-dir', 'period': 1, 'track': 'leadership', 'title': 'DIR Method — Demonstrate, Imitate, Repeat', 'desc': "Practices a full DIR cycle on a low-stakes task, including explaining the 'why' during Demonstrate.", 'ref': 'Playbook p.11'},
    {'id': 'w1-requirements', 'period': 1, 'track': 'managerial', 'title': 'Trainer Requirements & Quarterly Goals', 'desc': 'Can restate their own quarterly numbers: 80+ PEAs, 50+ CARES Cash, 90% of new hires in good standing.', 'ref': 'Playbook p.20'},
    {'id': 'w1-mentee', 'period': 1, 'track': 'leadership', 'title': 'Building the Mentee Relationship', 'desc': 'Meets their assigned 3H’er and sets the tone as their first friend, mentor, and coach.', 'ref': 'Playbook p.4'},
    {'id': 'w2-feedback', 'period': 2, 'track': 'leadership', 'title': 'Feedback Framework — What / So What / Now What', 'desc': 'Delivers feedback that names the behavior, the impact, and the clear next step — short, specific, actionable.', 'ref': 'Playbook p.12–13'},
    {'id': 'w2-oreo', 'period': 2, 'track': 'leadership', 'title': 'Oreo Feedback Method', 'desc': 'Structures feedback as Encouragement → Constructive Feedback → Support, without softening the middle.', 'ref': 'Playbook p.14'},
    {'id': 'w2-pec', 'period': 2, 'track': 'managerial', 'title': 'Positional Excellence Cards (PECs)', 'desc': "Knows the Big 5 behaviors for key positions and can read the 'you're winning when / ask for boost when' triggers.", 'ref': 'Playbook p.24'},
    {'id': 'w2-pea-scale', 'period': 2, 'track': 'managerial', 'title': 'PEA Grading Scale', 'desc': 'Grades consistently: Not Yet (1), On the Rise (2), Crushing It (3) — behavior-based, not opinion-based.', 'ref': 'Playbook p.18, 24'},
    {'id': 'w2-realtime', 'period': 2, 'track': 'leadership', 'title': 'Real-Time Coaching', 'desc': 'Celebrates wins and coaches misses in the moment, not saved up for later.', 'ref': 'Playbook p.9'},
    {'id': 'w2-zone', 'period': 2, 'track': 'managerial', 'title': 'Zone Execution Ownership', 'desc': 'Co-leads a zone, closing execution gaps and making staffing calls alongside a certified leader.', 'ref': 'Playbook p.9'},
    {'id': 'w3-esrc', 'period': 3, 'track': 'leadership', 'title': 'ESRC Framework', 'desc': 'Can walk through Expectations, Skills, Resources, and Consequences for a real team member situation.', 'ref': 'Playbook p.15'},
    {'id': 'w3-glec', 'period': 3, 'track': 'leadership', 'title': 'GLEC — Team Member Care Strategy', 'desc': "Understands Genuine Engagement, Love Tough, Expect the Best, Celebrate the Wins as the 'how' behind coaching.", 'ref': 'Playbook p.16'},
    {'id': 'w3-independent', 'period': 3, 'track': 'managerial', 'title': 'Independent Zone Leadership', 'desc': 'Fully leads a zone with only light oversight — huddle, staffing, and coaching all owned by the trainer.', 'ref': 'Playbook p.25'},
    {'id': 'w3-pea-reps', 'period': 3, 'track': 'managerial', 'title': 'PEA Submission Reps', 'desc': 'Completes 3 PEAs with specific, actionable examples attached to each score.', 'ref': 'Playbook p.25'},
    {'id': 'w3-checkpoint', 'period': 3, 'track': 'leadership', 'title': 'Mid-Trial Checkpoint', 'desc': 'Sits down with a Director for Oreo Feedback on coaching quality, PEA quality, and 3H modeling so far.', 'ref': 'Playbook p.25'},
    {'id': 'w4-teach', 'period': 4, 'track': 'leadership', 'title': 'Leading Full Training Moments', 'desc': 'Owns teaching a new skill start to finish with their New Hire, not just coaching an existing one.', 'ref': 'Playbook p.25'},
    {'id': 'w4-peak', 'period': 4, 'track': 'managerial', 'title': 'Peak-Period Partnership', 'desc': 'Stays present, calm, and hospitable with the team during rush dayparts.', 'ref': 'Playbook p.25'},
    {'id': 'w4-pea-fluency', 'period': 4, 'track': 'managerial', 'title': 'PEA Fluency Across Positions', 'desc': 'Practices PEAs across multiple roles so scoring stays consistent no matter the position.', 'ref': 'Playbook p.25'},
    {'id': 'w4-guest', 'period': 4, 'track': 'leadership', 'title': 'Guest Experience Modeling', 'desc': 'Models Core 4 and 2nd Mile moments directly, including at least one guest-recovery example.', 'ref': 'Playbook p.6, 25'},
    {'id': 'w4-3hweek', 'period': 4, 'track': 'managerial', 'title': '3H Week Readiness', 'desc': 'Can run a 3H Week for a new hire: document observations, grade honestly, and recommend to proceed (or not) with reasons why.', 'ref': 'Playbook p.17–18'},
    {'id': 'w4-360', 'period': 4, 'track': 'managerial', 'title': '360 Process & Certification', 'desc': 'Understands all 4 certification steps and what’s required to reach Certified Pay.', 'ref': 'Playbook p.22'},
]
LEAD_ITEMS = [
    {'id': 'b1-purpose', 'period': 1, 'track': 'ops', 'title': 'Our Purpose', 'desc': '"To glorify God by being a faithful steward of all that is entrusted to us. To have a positive influence on all who come in contact with Chick-fil-A." Know it, live it, protect it.', 'ref': 'Playbook p.6'},
    {'id': 'b1-vision-mission', 'period': 1, 'track': 'ops', 'title': 'Vision & Mission', 'desc': 'Vision: "To be the most caring brand in Buda." Mission: "To Win Hearts Everyday." Every interaction is a chance to win a heart.', 'ref': 'Playbook p.7'},
    {'id': 'b1-core-strategy', 'period': 1, 'track': 'ops', 'title': 'Core Strategy: GX, TX & LX', 'desc': 'The triple win — obsess over the Guest Experience, strengthen the Team Member Experience, and execute your own Leadership Experience. Every decision should support all three.', 'ref': 'Playbook p.10'},
    {'id': 'b1-5csf', 'period': 1, 'track': 'ops', 'title': '5 Critical Success Factors', 'desc': 'Leadership, Talent, Customer Experience, Sales & Brand Growth, and Financial Stewardship — the five things that determine whether the restaurant thrives.', 'ref': 'Playbook p.9'},
    {'id': 'b1-capacity', 'period': 1, 'track': 'leadership', 'title': 'Leadership Capacity Traits', 'desc': 'Self-aware & seeks feedback, a Team vs "I" mindset, healthy conflict capacity, committed to self-development, intentional with time, decisive, and executes systems to uphold standards.', 'ref': 'Playbook p.8'},
    {'id': 'b1-heart', 'period': 1, 'track': 'leadership', 'title': 'Heart of Leadership & Working Genius', 'desc': 'Complete the Working Genius Assessment and email results to chickfila@cfabuda.com. Reflect on Simon Sinek’s "Most Leaders Don’t Know" — what game are you actually in?', 'ref': 'Playbook p.14–15'},
    {'id': 'b2-flywheel', 'period': 2, 'track': 'ops', 'title': 'The Flywheel — How We Build Momentum', 'desc': 'Six components drive the business forward: Develop Exceptional Leaders, Build & Retain a High-Performing Team, Deliver Operational Excellence Every Day, Create Meaningful Guest Connections, Grow Sales Through Care, Steward Resources with Excellence.', 'ref': 'Playbook p.12'},
    {'id': 'b2-6es', 'period': 2, 'track': 'ops', 'title': 'The 6E’s: Our Shared Challenge', 'desc': 'To enthusiastically expect excellence in execution by everyone, every day. No one is exempt — every role, every shift, every person matters.', 'ref': 'Playbook p.11'},
    {'id': 'b2-foundational-role', 'period': 2, 'track': 'ops', 'title': 'The Foundational Role of a Leader', 'desc': 'Master the five core responsibilities before specializing: Lead the Zone, Engage the Team, Champion Guest Experience, Hold the Standards, Lead Yourself First.', 'ref': 'Playbook p.13'},
    {'id': 'b2-pea-intro', 'period': 2, 'track': 'ops', 'title': 'Positional Excellence Assessments (PEAs)', 'desc': 'Submit at least 1 PEA per daypart worked and maintain 2.75+ team member PEA performance. PEAs are how you coach with facts, not feelings.', 'ref': 'Playbook p.13'},
    {'id': 'b2-responsibility', 'period': 2, 'track': 'leadership', 'title': 'Andy Stanley: Responsibility vs. Authority', 'desc': 'You don’t need a title to lead — you need to take responsibility. Reflect on where you’re already leading without waiting for permission.', 'ref': 'Playbook p.17'},
    {'id': 'b2-better-before-bigger', 'period': 2, 'track': 'leadership', 'title': 'Andy Stanley: Better Before Bigger', 'desc': 'Before taking on more scope, get better at what’s already in front of you. What does "better" look like in your current zone?', 'ref': 'Playbook p.18'},
    {'id': 'b3-oe', 'period': 3, 'track': 'ops', 'title': 'Operational Excellence Components', 'desc': 'Craveable Food, Fast & Accurate Service, and a Welcoming Environment are the three things guests say build the most trust and loyalty in the brand.', 'ref': 'Playbook p.20'},
    {'id': 'b3-2nd-mile', 'period': 3, 'track': 'ops', 'title': '2nd Mile Service', 'desc': 'Personal, Generous, and Proactive — going beyond what’s expected to turn ordinary moments into remarkable ones (Matthew 5:41).', 'ref': 'Playbook p.21'},
    {'id': 'b3-attentive', 'period': 3, 'track': 'ops', 'title': 'Attentive & Friendly Team Members', 'desc': 'The bridge between Operational Excellence and 2nd Mile Service — paying attention to details, delivering the Core 4, and recovering quickly when something goes wrong.', 'ref': 'Playbook p.20–21'},
    {'id': 'b3-esrc', 'period': 3, 'track': 'leadership', 'title': 'Delivering Feedback & ESRC', 'desc': 'Coach team members through direct, care-filled feedback that names what happened and what needs to change next.', 'ref': 'Playbook p.19'},
    {'id': 'b3-unreasonable', 'period': 3, 'track': 'leadership', 'title': 'Unreasonable Hospitality & Winning Hearts', 'desc': 'Dan Cathy on Winning Hearts Every Day, and what it looks like to go further for a guest than they expect.', 'ref': 'Playbook p.19 (Leadership Development)'},
    {'id': 'b4-glec', 'period': 4, 'track': 'ops', 'title': 'GLEC — Leading Others', 'desc': 'The team member CARE strategy behind coaching: genuine engagement, love tough, expect the best, celebrate the wins.', 'ref': 'Playbook p.19'},
    {'id': 'b4-zone-captain', 'period': 4, 'track': 'ops', 'title': 'Zone Captaining & Huddles', 'desc': 'Own the flow of your zone, run a huddle that sets the tone for the shift, and hand off transitions cleanly to the next leader.', 'ref': 'Playbook p.19'},
    {'id': 'b4-knownumbers', 'period': 4, 'track': 'ops', 'title': 'Know the #’s', 'desc': 'Pull CEM, Speed of Service, and labor reports regularly. Use the Leader App to monitor speed, sales, and labor in real time — then adjust proactively during the shift.', 'ref': 'Playbook p.50'},
    {'id': 'b4-worldclass', 'period': 4, 'track': 'leadership', 'title': 'Andy Stanley: World Class Service (Parts 1 & 2)', 'desc': 'What separates good service from world class — and how a leader sets that standard for a whole team.', 'ref': 'Playbook p.46 (Leadership Development)'},
    {'id': 'b4-highperf', 'period': 4, 'track': 'leadership', 'title': 'Creating High-Performance Teams (Parts 1 & 2)', 'desc': 'What actually makes a team high-performing, and the leader’s role in building it.', 'ref': 'Playbook p.47 (Leadership Development)'},
    {'id': 'b5-bigpicture', 'period': 5, 'track': 'ops', 'title': 'Why Manage Costs — The Big Financial Picture', 'desc': 'Food Cost, Labor Cost, Other Costs, and Profit together make up 100% of every dollar in net sales. Food and labor are nearly half of it — the two biggest levers on profit.', 'ref': 'Playbook p.49'},
    {'id': 'b5-foodcost', 'period': 5, 'track': 'ops', 'title': 'Food Cost & the DRIP Method', 'desc': 'Food Cost = Beginning Inventory + Purchases & Transfers − Ending Inventory. Keep the Food Cost Gap at 0.25% or less by watching Deliveries, Registers, Inventory, and Prep.', 'ref': 'Playbook p.52–53'},
    {'id': 'b5-labor', 'period': 5, 'track': 'ops', 'title': 'Labor Report & Productivity', 'desc': 'Productivity is sales dollars — or transactions — per labor hour worked. Small shifts in average ticket or transaction speed move it more than people expect.', 'ref': 'Playbook p.54'},
    {'id': 'b5-cash', 'period': 5, 'track': 'ops', 'title': 'Cash Management', 'desc': 'The Change Fund must always total $4,500. Count every pouch the same way, every time, using the Cashmaster — no shortcuts.', 'ref': 'Playbook p.51'},
    {'id': 'b5-inform', 'period': 5, 'track': 'ops', 'title': 'InFORM Daily Workflow', 'desc': 'Change Fund → Sales → Cashier Settlement → Deposits → Finalize Day. The goal is never more than +/– $3.00 variance.', 'ref': 'Playbook p.55'},
    {'id': 'b6-dysfunctions', 'period': 6, 'track': 'leadership', 'title': '5 Dysfunctions of a Team Workshop', 'desc': 'Identify which of the five dysfunctions — absence of trust, fear of conflict, lack of commitment, avoidance of accountability, inattention to results — shows up most on your shifts.', 'ref': 'Playbook p.4'},
    {'id': 'b6-pea-allzones', 'period': 6, 'track': 'ops', 'title': 'PEAs in All Zones + LX PEAs', 'desc': 'Be evaluated in every zone, not just your strongest one, plus a Leadership Experience PEA on how you lead — not just what you execute.', 'ref': 'Playbook p.4'},
    {'id': 'b6-shiftcaptain', 'period': 6, 'track': 'ops', 'title': 'Shift Captain Rotations', 'desc': 'Lead a full Open/Breakfast, Afternoon, and Dinner/Close rotation independently — proving you can run any part of the day, not just your favorite one.', 'ref': 'Playbook p.4'},
    {'id': 'b6-coaching-eval', 'period': 6, 'track': 'ops', 'title': 'Coaching Evaluation', 'desc': 'Sit down with senior leaders to review wins, identify gaps, and assess readiness for certification — the final checkpoint of the 90-day trial.', 'ref': 'Playbook p.4'},
    {'id': 'b6-trust', 'period': 6, 'track': 'leadership', 'title': 'Trust vs. Suspicion / The Power of Teams', 'desc': 'Andy Stanley on trust vs. suspicion and the power of teams (Parts 1–3) — what it takes to lead a team that actually trusts you.', 'ref': 'Playbook p.57, 60'},
]
KINDS['trainer']['items'] = TRAINER_ITEMS
KINDS['lead']['items'] = LEAD_ITEMS
CERT_LEVEL = {'member': 'cert_member', 'trainer': 'cert_trainer', 'lead': 'cert_lead'}
ITEM_OF = {k: {i['id']: i for i in v['items']} for k, v in KINDS.items()}


class Unavailable(Exception):
    pass


class Refused(Exception):
    def __init__(self, msg, status=400):
        super().__init__(msg)
        self.status = status


def _text(v, cap):
    return re.sub(r'\s+', ' ', str(v)).strip()[:cap] if isinstance(v, (str, int, float)) and not isinstance(v, bool) else ''


def _iso(v):
    v = str(v or '')
    if not re.fullmatch(r'\d{4}-\d{2}-\d{2}', v):
        return ''
    try:
        _date.fromisoformat(v)
    except ValueError:
        return ''
    return v


def key(name):
    return re.sub(r'\s+', ' ', str(name or '')).strip().lower()


def same_person(a, b):
    """The same person by name: the same words, or the matching rules the
    PEA scores use ("Alex" for "Alexander", one letter off)."""
    if not a or not b:
        return False
    return key(a) == key(b) or pea_mine.name_matches(a, b) or pea_mine.name_matches(b, a)


# ----- The rules -----

def _new_eval():
    return {'book': None, 'self': None, 'coachNote': None, 'scores': {}, 'notes': {}, 'by': [], 'at': 0}


def settings(events):
    """{director: the talent director's name or '', lists: {kind: pre-work}}."""
    out = {'director': '', 'lists': {}}
    for e in sorted(events, key=lambda e: e['id']):
        d = e.get('data') or {}
        if e.get('type') == 'director':
            out['director'] = d.get('name') or ''
        elif e.get('type') == 'preplist':
            out['lists'][d['kind']] = d['items']
    return out


def fold(events):
    """Every trial ({id: trial}) from its events, oldest first."""
    trials = {}
    for e in sorted(events, key=lambda e: e['id']):
        t, d = e.get('type'), e.get('data') or {}
        if t == 'start':
            trials[e['id']] = {'id': e['id'], 'kind': d['kind'], 'name': d['name'], 'coach': d.get('coach') or '',
                               'start': d['start'], 'startedBy': e.get('byName') or '', 'at': e.get('at') or 0,
                               'marks': {}, 'extended': 0, 'decision': None, 'ready': None, 'removed': False, 'decisions': [],
                               'prepList': d.get('prep') or [], 'prep': {}, 'begun': not d.get('prep'), 'path': bool(d.get('path')),
                               'eval': _new_eval(), 'evals': []}
            continue
        tr = trials.get(d.get('trial'))
        if not tr:
            continue
        if t == 'mark':
            it = d['item']
            m = {'grade': d['grade'], 'note': d.get('note') or '', 'by': e.get('byName') or '', 'at': e.get('at') or 0}
            prev = tr['marks'].get(it)
            m['history'] = ((prev or {}).get('history') or []) + ([{k: prev[k] for k in ('grade', 'note', 'by', 'at')}] if prev else [])
            tr['marks'][it] = m
            tr['ready'] = None                         # someone came and watched
        elif t == 'ready':
            tr['ready'] = {'at': e.get('at') or 0, 'by': e.get('byName') or ''}
        elif t == 'coach':
            tr['coach'] = d.get('coach') or ''
        elif t == 'decide':
            rec = {'outcome': d['outcome'], 'note': d.get('note') or '', 'by': e.get('byName') or '', 'at': e.get('at') or 0}
            rec.update({k: d[k] for k in ('idp', 'pathway', 'peas', 'score', 'review') if k in d})
            tr['decisions'].append(rec)
            if d['outcome'] == 'extend':
                tr['extended'] += 1
                if tr['eval']['scores'] or tr['eval']['book']:
                    tr['evals'].append(tr['eval'])
                    tr['eval'] = _new_eval()           # another evaluation at the end of the two weeks
            else:
                tr['decision'] = rec
        elif t == 'prep':
            tr['prep'][d['item']] = {'done': bool(d.get('done')), 'date': d.get('date') or '', 'time': d.get('time') or '',
                                     'note': d.get('note') or '', 'by': e.get('byName') or '', 'at': e.get('at') or 0}
        elif t == 'begin':
            tr['begun'], tr['start'] = True, d['start']
        elif t == 'book':
            tr['eval']['book'] = {'date': d['date'], 'time': d.get('time') or '', 'with': d.get('with') or '', 'by': e.get('byName') or ''}
        elif t == 'self':
            tr['eval']['self'] = {'scores': d['scores'], 'note': d.get('note') or '', 'at': e.get('at') or 0}
        elif t == 'coachnote':
            tr['eval']['coachNote'] = {'note': d['note'], 'by': e.get('byName') or '', 'at': e.get('at') or 0}
        elif t == 'score':
            ev = tr['eval']
            ev['scores'].update(d['scores'])           # two leaders can each score their part
            ev['notes'].update(d.get('notes') or {})
            ev['at'] = e.get('at') or 0
            if e.get('byName') and e['byName'] not in ev['by']:
                ev['by'].append(e['byName'])
        elif t == 'remove':
            tr['removed'] = True
    return trials


def day_of(trial, today_iso):
    try:
        return (_date.fromisoformat(today_iso) - _date.fromisoformat(trial['start'])).days + 1
    except ValueError:
        return 1


def state_of(mark):
    if not mark:
        return 'open'
    return 'done' if mark['grade'] >= SIGNED_OFF else 'notyet'


def prep_rows(trial):
    """The pre-work as the page draws it: each item and where it stands."""
    out = []
    for it in trial['prepList']:
        st = trial['prep'].get(it['id']) or {}
        row = {k: it.get(k) or '' for k in ('id', 'group', 'how', 'who', 'label', 'about')}
        row.update(day=it.get('day') or 0, done=bool(st.get('done')), date=st.get('date', ''), time=st.get('time', ''),
                   note=st.get('note', ''), by=st.get('by', ''), at=st.get('at', 0))
        if it['how'] == 'coach':
            row['done'], row['note'] = bool(trial['coach']), trial['coach']
        elif it['how'] == 'eval':
            b = trial['eval']['book'] or {}
            row.update(done=bool(b), date=b.get('date', ''), time=b.get('time', ''), by=b.get('by', ''))
        out.append(row)
    return out


def needs_eval(trial):
    """Certified only after an evaluation: every trial started on the path,
    and an older one somebody has begun to score."""
    return trial['path'] or bool(trial['eval']['scores'])


def _days_to(iso, today_iso):
    try:
        return (_date.fromisoformat(iso) - _date.fromisoformat(today_iso)).days
    except (TypeError, ValueError):
        return None


def view(trial, today_iso):
    """What the page draws for one trial: where they are, each item's
    state, what's behind, what's next, and how it stands."""
    kind = KINDS[trial['kind']]
    base = kind['days']
    length = base + EXTEND_DAYS * trial['extended']
    day = day_of(trial, today_iso)
    started = day >= 1
    on = min(max(day, 1), base)
    period = next(p for p in kind['periods'] if p['first'] <= on <= p['last'])
    items, done, behind, now = [], 0, [], []
    expected = 0.0
    for p in kind['periods']:
        span = p['last'] - p['first'] + 1
        share = 1.0 if day > p['last'] else max(0.0, min(1.0, (day - p['first'] + 1) / span))
        for it in kind['items']:
            if it['period'] != p['id']:
                continue
            m = trial['marks'].get(it['id'])
            st = state_of(m)
            row = {'id': it['id'], 'period': p['id'], 'state': st, 'grade': m['grade'] if m else 0,
                   'note': m['note'] if m else '', 'by': m['by'] if m else '', 'at': m['at'] if m else 0,
                   'history': m['history'] if m else []}
            items.append(row)
            expected += share
            if st == 'done':
                done += 1
            elif p['last'] < day:
                behind.append(it['id'])
            if p['id'] == period['id'] or (st != 'done' and p['last'] < day):
                now.append(it['id'])
    total = len(kind['items'])
    late_first = [i for i in now if i in behind] + [i for i in now if i not in behind]
    nxt = next((i for i in late_first if state_of(trial['marks'].get(i)) != 'done'), '')
    prep, ev = prep_rows(trial), trial['eval']
    score = path.average(ev['scores'], trial['kind'])
    book = ev['book']
    left = _days_to(book['date'], today_iso) if book else None
    if trial['decision']:
        status = 'certified' if trial['decision']['outcome'] == 'certify' else 'notyet'
    elif not trial['begun']:
        status = 'prep'
    elif not started:
        status = 'soon'
    elif day >= length - DECIDE_WITHIN:
        status = 'decide'
    elif behind:
        status = 'behind'
    else:
        status = 'ontrack'
    try:
        ends = (_date.fromisoformat(trial['start']) + timedelta(days=length - 1)).isoformat()
    except ValueError:
        ends = ''
    if trial['decision'] or score is not None:
        stage = 'decision'
    elif not trial['begun'] or not started:
        stage = 'ready'
    elif ev['scores'] or day >= length - DECIDE_WITHIN or (left is not None and left <= EVAL_NEAR):
        stage = 'evaluation'
    else:
        stage = 'trial'
    return {
        'stage': stage, 'begun': trial['begun'], 'prep': prep, 'prepDone': sum(1 for p in prep if p['done']),
        'evaluation': {'date': book['date'], 'time': book['time']} if book else None,
        'eval': dict(ev, score=score, self=dict(ev['self'], score=path.average(ev['self']['scores'], trial['kind'])) if ev['self'] else None),
        'evals': [{'date': (x['book'] or {}).get('date', ''), 'score': path.average(x['scores'], trial['kind'])} for x in trial['evals']],
        'needsEval': needs_eval(trial),
        'id': trial['id'], 'kind': trial['kind'], 'name': trial['name'], 'coach': trial['coach'],
        'start': trial['start'], 'ends': ends, 'startedBy': trial['startedBy'],
        'day': day, 'length': length, 'base': base, 'extended': trial['extended'],
        'period': period['id'], 'items': items, 'done': done, 'total': total,
        'expected': round(min(total, expected)), 'behind': behind, 'now': late_first, 'next': nxt,
        'status': status, 'ready': trial['ready'], 'decision': trial['decision'], 'decisions': trial['decisions'],
    }


STATUS_RANK = {'decide': 0, 'behind': 1, 'prep': 2, 'soon': 4, 'ontrack': 3}


def board(trials, today_iso):
    """Open trials, those that need someone first; and the finished ones."""
    open_, finished = [], []
    for tr in trials.values():
        if tr['removed']:
            continue
        v = view(tr, today_iso)
        (finished if tr['decision'] else open_).append(v)
    open_.sort(key=lambda v: (STATUS_RANK.get(v['status'], 9), 0 if v['ready'] else 1, -v['day'], v['name'].lower()))
    finished.sort(key=lambda v: v['decision']['at'], reverse=True)
    return open_, finished[:FINISHED_SHOWN]


def mine(trials, name, today_iso, now_ms=None):
    """The person's own open trial (the newest), else the one decided in the
    last RESULT_DAYS so they can look back at it, or None."""
    now_ms = now_ms or int(time.time() * 1000)
    own = [t for t in trials.values() if not t['removed'] and same_person(t['name'], name)
           and (not t['decision'] or now_ms - t['decision']['at'] < RESULT_DAYS * 86400000)]
    if not own:
        return None
    own.sort(key=lambda t: (not t['decision'], t['id']))
    return private(view(own[-1], today_iso))


def private(v):
    """A trial as the person in it gets it: what leaders write for each other
    before a decision stays with leaders; after it they see how each area
    went and their next steps, never the notes on the decision."""
    v = dict(v, own=True, eval=dict(v['eval'], coachNote=None, notes={}))
    if not v['decision']:
        v['eval'].update(scores={}, score=None, by=[])
        if v['stage'] == 'decision':
            v['stage'] = 'evaluation'                  # scored, not decided: theirs to hear in person
    keep = lambda d: {k: d[k] for k in ('outcome', 'idp', 'at', 'score') if k in d}
    v['decision'] = keep(v['decision']) if v['decision'] else None
    v['decisions'] = [keep(d) for d in v['decisions']]
    v['evals'] = [dict(x, score=None) for x in v['evals']]
    return v


def may_start(me, role, sets, talent=False):
    """Who starts a trial: the talent director alone, once one is named;
    until then a director, the manager PIN or a Talent Leader, as before."""
    if sets.get('director'):
        return key(me.get('name')) == key(sets['director'])
    return role in OWNERS or bool(talent)


def waiting(trials, today_iso, me, role, sets, talent=False):
    """What waits on this person, for Needs you: [{id, what, name, kind, ...}]."""
    out, runs = [], me.get('id') != 'director' and may_start(me, role, sets, talent)
    for tr in trials.values():
        if tr['removed'] or tr['decision']:
            continue
        own = me.get('id') != 'director' and same_person(tr['name'], me['name'])
        v = view(tr, today_iso)
        row = {'id': tr['id'], 'name': tr['name'], 'kind': KINDS[tr['kind']]['label'], 'date': (v['evaluation'] or {}).get('date', '')}
        left = _days_to(row['date'], today_iso)
        if own:
            if tr['begun'] and not v['eval']['self'] and not v['eval']['scores'] and left is not None and 0 <= left <= EVAL_NEAR:
                out.append(dict(row, what='self'))
            continue
        if not tr['begun']:
            todo = [p for p in v['prep'] if not p['done']]
            admin = [p['label'] for p in todo if p['who'] == 'admin']
            if role == 'admin' and admin:
                out.append(dict(row, what='access', items=admin))
            elif runs and not todo:
                out.append(dict(row, what='begin'))
            continue
        with_me = any(same_person(n.strip(), me['name']) for n in ((v['eval']['book'] or {}).get('with') or '').split(',') if n.strip())
        if with_me and v['eval']['score'] is None and left is not None and left <= 0:
            out.append(dict(row, what='score'))
        elif role == 'director' and (v['eval']['score'] is not None or v['day'] >= v['length']):
            out.append(dict(row, what='decide'))
        elif runs and tr['path'] and not v['evaluation'] and v['day'] >= v['length'] - 2 * EVAL_NEAR:
            out.append(dict(row, what='book'))
    return out


def _when(d, today_iso):
    """(date, time) of something booked, or Refused."""
    day, at = _iso(d.get('date')), str(d.get('time') or '')
    if not day:
        raise Refused('Pick the day.')
    if at and not re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', at):
        raise Refused('Pick the time.')
    if _date.fromisoformat(day).weekday() == 6:
        raise Refused('We’re closed on Sundays. Pick another day.')
    if abs(_days_to(day, today_iso)) > 400:
        raise Refused('Check the date.')
    return day, at


def clean(typ, d, trials, me, role, today_iso, talent=False, sets=None):
    """The event's data as it's kept, or Refused. `talent`: a Talent
    Leader (Tim, Dec 11 2026), who starts a trial and changes its coach as a
    director does; deciding and removing one stay with directors. `sets`:
    the talent director and the pre-work lists (settings)."""
    if not isinstance(d, dict):
        raise Refused('Too much at once.')
    sets = sets or settings([])
    starts = may_start(me, role, sets, talent)
    who_starts = f'{sets["director"]} starts trials.' if sets['director'] else 'Directors and Talent Leaders start a trial.'
    if typ == 'director':
        if role != 'director':
            raise Refused('A director signed in by name picks the talent director.', 403)
        return {'name': _text(d.get('name'), 80)}
    if typ == 'preplist':
        if not starts:
            raise Refused(who_starts, 403)
        if d.get('kind') not in KINDS:
            raise Refused('Which trial’s list?')
        items = path.clean_list(d['kind'], d.get('items'))
        if items is None:
            raise Refused('The coach and the evaluation stay on every list, 20 items at most.')
        return {'kind': d['kind'], 'items': items}
    if typ == 'start':
        if not starts:
            raise Refused(who_starts, 403)
        kind, name = d.get('kind'), _text(d.get('name'), 80)
        if kind not in KINDS:
            raise Refused('A Team Member, Trainer or Team Lead trial?')
        if not name:
            raise Refused('Who is starting a trial?')
        if me['id'] != 'director' and same_person(name, me['name']):
            raise Refused('Someone else starts your own trial.', 403)
        start = _iso(d.get('start')) or today_iso
        if abs((_date.fromisoformat(start) - _date.fromisoformat(today_iso)).days) > 120:
            raise Refused('Pick a start date within the last few months.')
        if any(not t['removed'] and not t['decision'] and t['kind'] == kind and same_person(t['name'], name) for t in trials.values()):
            raise Refused(f'{name} is already in a {KINDS[kind]["label"]} trial.', 409)
        out = {'kind': kind, 'name': name, 'coach': _text(d.get('coach'), 80), 'start': start, 'path': True}
        if start >= today_iso:                          # not begun yet: its pre-work first, the list as it is today
            out['prep'] = path.list_for(kind, sets['lists'])
        return out
    tr = trials.get(_text(d.get('trial'), 40))
    if not tr or tr['removed']:
        raise Refused('That trial isn’t here any more.', 404)
    own = same_person(tr['name'], me['name'])
    leader = role in LEADS
    if typ == 'ready':
        if not (own or leader):
            raise Refused('Only the person in the trial.', 403)
        if tr['decision']:
            raise Refused('This trial is finished.', 409)
        if not tr['begun']:
            raise Refused('The trial hasn’t begun yet.', 409)
        return {'trial': tr['id']}
    if typ == 'self':
        if not own:
            raise Refused('Only the person in the trial rates themselves.', 403)
        if tr['decision'] or tr['eval']['scores']:
            raise Refused('Your evaluation is already being scored.', 409)
        if not tr['begun']:
            raise Refused('The trial hasn’t begun yet.', 409)
        scores = path.clean_scores(tr['kind'], d.get('scores'))
        if not scores or path.average(scores, tr['kind']) is None:
            raise Refused('Rate yourself in every area.')
        return {'trial': tr['id'], 'scores': scores, 'note': _text(d.get('note'), NOTE_MAX)}
    if typ in ('prep', 'begin', 'book', 'coachnote', 'score'):
        if not leader:
            raise Refused('Team Leads and up do that.', 403)
        if own:
            raise Refused('Someone else does that on your own trial.', 403)
        if tr['decision']:
            raise Refused('This trial is finished.', 409)
        if typ == 'prep':
            it = next((i for i in tr['prepList'] if i['id'] == d.get('item')), None)
            if tr['begun'] or not it or it['how'] not in ('tick', 'book'):
                raise Refused('That isn’t on this trial’s checklist.')
            if it.get('who') == 'admin' and role not in ('admin', 'director', 'manager'):
                raise Refused('The Admin Team or a director ticks that.', 403)
            done = d.get('done') is True
            day, at = _when(d, today_iso) if done and it['how'] == 'book' else ('', '')
            return {'trial': tr['id'], 'item': it['id'], 'done': done, 'date': day, 'time': at, 'note': _text(d.get('note'), 120)}
        if typ == 'book':
            day, at = _when(d, today_iso)
            if day < max(today_iso, tr['start']):
                raise Refused('Pick a day still to come, after Day 1.')
            return {'trial': tr['id'], 'date': day, 'time': at, 'with': _text(d.get('with'), 160)}
        if typ == 'begin':
            if not starts:
                raise Refused(who_starts, 403)
            if tr['begun']:
                raise Refused('This trial has begun.', 409)
            left = [p['label'] for p in prep_rows(tr) if not p['done']]
            if left:
                raise Refused('Still to do: ' + ', '.join(left) + '.', 409)
            return {'trial': tr['id'], 'start': max(tr['start'], today_iso)}
        if not tr['begun']:
            raise Refused('The trial hasn’t begun yet.', 409)
        if typ == 'coachnote':
            return {'trial': tr['id'], 'note': _text(d.get('note'), IDP_MAX)}
        scores = path.clean_scores(tr['kind'], d.get('scores'))
        if not scores:
            raise Refused('Pick how each area went.')
        raw = d.get('notes') if isinstance(d.get('notes'), dict) else {}
        notes = {a['id']: _text(raw.get(a['id']), NOTE_MAX) for a in path.AREAS[tr['kind']] if a['id'] in raw}
        for a in path.AREAS[tr['kind']]:
            if scores.get(a['id']) == 1 and not notes.get(a['id'], tr['eval']['notes'].get(a['id'])):
                raise Refused(f'Say what was missing for {a["title"]}.')
        return {'trial': tr['id'], 'scores': scores, 'notes': notes}
    if typ == 'mark':
        if not leader:
            raise Refused('Team Leads and up sign items off.', 403)
        if own:
            raise Refused('Someone else signs off your own trial.', 403)
        if tr['decision']:
            raise Refused('This trial is finished.', 409)
        if not tr['begun']:
            raise Refused('The trial hasn’t begun yet.', 409)
        item = _text(d.get('item'), 40)
        if item not in ITEM_OF[tr['kind']]:
            raise Refused('That item isn’t in this playbook.')
        try:
            grade = int(d.get('grade'))
        except (TypeError, ValueError):
            grade = 0
        if grade not in GRADES:
            raise Refused('Pick how it went.')
        note = _text(d.get('note'), NOTE_MAX)
        if grade < SIGNED_OFF and not note:
            raise Refused('Say what to work on before next time.')
        return {'trial': tr['id'], 'item': item, 'grade': grade, 'note': note}
    if role not in OWNERS and not (typ == 'coach' and (talent or starts)):
        raise Refused('Directors do that.', 403)
    if own:
        raise Refused('Someone else decides your own trial.', 403)
    if typ == 'coach':
        return {'trial': tr['id'], 'coach': _text(d.get('coach'), 80)}
    if typ == 'decide':
        if tr['decision']:
            raise Refused('This trial is already decided.', 409)
        outcome = d.get('outcome')
        if outcome not in OUTCOMES:
            raise Refused('Certify, extend or not yet?')
        note = _text(d.get('note'), NOTE_MAX)
        if outcome != 'certify' and not note:
            raise Refused('Say why, in a sentence or two.')
        out = {'trial': tr['id'], 'outcome': outcome, 'note': note}
        idp = _text(d.get('idp'), IDP_MAX)
        if idp:
            out['idp'] = idp
        if outcome == 'extend':
            return out
        if not tr['begun']:
            raise Refused('The trial hasn’t begun yet.', 409)
        score = path.average(tr['eval']['scores'], tr['kind'])
        if score is not None:
            out['score'] = score
        if outcome == 'certify' and needs_eval(tr):
            if score is None:
                raise Refused('Finish the evaluation first.', 409)
            if score < path.PASS_SCORE:
                raise Refused(f'The evaluation came to {score:g}. It passes at 2.5.', 409)
            if d.get('pathway') is not True:
                raise Refused('Pathway has to be finished first.')
            if d.get('peas') is not True:
                raise Refused('Every PEA has to be Crushing It first.')
            if not idp:
                raise Refused('Write their next steps (IDP).')
            out.update(pathway=True, peas=True)
        return out
    return {'trial': tr['id']}                        # remove


# ----- The old trackers, carried over once -----

LEGACY = (('trainer', 'trainerTrainees', 'trainerProgress'), ('lead', 'teamLeadTrainees', 'teamLeadProgress'))
LEGACY_GRADE = {'mastered': 3, 'excelled': 3, 'struggled': 1, 'in_progress': 1}


def _fixed_id(step, *parts):
    """A record id that sorts before every live one (a trial's start before
    its sign-offs: step 0, then 1) and is the same on every server, so
    carrying over twice writes the same records."""
    return f'0000000000000-imp{step}' + hashlib.sha256('|'.join(map(str, parts)).encode()).hexdigest()[:10]


def _ms(iso):
    try:
        return int(datetime.fromisoformat(iso).replace(tzinfo=timezone.utc).timestamp() * 1000) + 18 * 3600 * 1000
    except ValueError:
        return 0


def legacy_events(people):
    """The old trackers' trials as events. In progress with no note isn't a
    sign-off yet, so it isn't carried; a struggle, or in progress with a
    note, is Not yet with its note; excelled and mastered are Crushing it."""
    out = []
    people = people if isinstance(people, dict) else {}
    for kind, list_key, prog_key in LEGACY:
        trainees = people.get(list_key) if isinstance(people.get(list_key), list) else []
        progress = people.get(prog_key) if isinstance(people.get(prog_key), dict) else {}
        for t in trainees:
            if not isinstance(t, dict) or not _text(t.get('name'), 80) or not t.get('id'):
                continue
            start = _iso(t.get('startDate'))
            if not start:
                continue
            sid = _fixed_id(0, kind, t['id'])
            at = _ms(start)
            out.append({'id': sid, 'at': at, 'type': 'start', 'by': 'imported', 'byName': IMPORTED_BY, 'cid': 'imp-' + sid[-10:],
                        'data': {'kind': kind, 'name': _text(t['name'], 80), 'coach': _text(t.get('coach'), 80), 'start': start}})
            prog = progress.get(t['id']) if isinstance(progress.get(t['id']), dict) else {}
            for item_id, entry in prog.items():
                if item_id not in ITEM_OF[kind] or not isinstance(entry, dict):
                    continue
                note = _text(entry.get('notes'), NOTE_MAX)
                grade = LEGACY_GRADE.get(entry.get('status'))
                if entry.get('status') == 'in_progress' and not note:
                    grade = None
                if not grade:
                    continue
                mid = _fixed_id(1, kind, t['id'], item_id)
                out.append({'id': mid, 'at': at, 'type': 'mark', 'by': 'imported', 'byName': IMPORTED_BY, 'cid': 'imp-' + mid[-10:],
                            'data': {'trial': sid, 'item': item_id, 'grade': grade, 'note': note}})
    return out


# ----- Firebase -----

class Store:
    """Every event in memory, read once from Firebase and written through;
    another server's events are picked up every SYNC_SECONDS."""
    SYNC_SECONDS = 60
    OVERLAP_MS = 10 * 60 * 1000         # how far back each sync looks for another server's events

    def __init__(self, ref):
        self.ref = ref
        self.lock = threading.RLock()
        self.reset()

    def reset(self):
        self.events, self.loaded, self.synced, self.last_at, self.imported = {}, False, 0, 0, False

    def ensure(self, force=False):
        if self.loaded and not force and time.time() - self.synced < self.SYNC_SECONDS:
            return
        with self.lock:
            if self.loaded and not force and time.time() - self.synced < self.SYNC_SECONDS:
                return
            try:
                ref = self.ref(f'{ROOT}/events')
                if self.loaded and hasattr(ref, 'order_by_key'):
                    # Only what's new since the last read (Dec 3 2026: every
                    # minute this read the whole list again, a database
                    # download each time). Ids start with their time.
                    raw = ref.order_by_key().start_at(f'{max(0, self.last_at - self.OVERLAP_MS):013d}').get()
                else:
                    raw = ref.get()
            except Exception as e:
                print(f'[TRIALS] not read: {type(e).__name__}')
                if self.loaded:
                    return
                raise Unavailable()
            for k, v in (raw or {}).items():
                if isinstance(v, dict) and v.get('id') == k and v.get('type') in EVENT_TYPES and isinstance(v.get('data'), dict):
                    self.events.setdefault(k, v)
                    self.last_at = max(self.last_at, v.get('at') or 0)
            self.loaded, self.synced = True, time.time()

    def carry_over(self, legacy):
        """The old trackers' trials, once (see legacy_events)."""
        if self.imported:
            return
        with self.lock:
            if self.imported:
                return
            try:
                if self.ref(f'{ROOT}/imported').get():
                    self.imported = True
                    return
                people = legacy()
            except Exception as e:
                print(f'[TRIALS] old trackers not read: {type(e).__name__}')
                return                                  # try again next time
            evs = legacy_events(people)
            try:
                for ev in evs:
                    if ev['id'] not in self.events:
                        self.ref(f'{ROOT}/events/{ev["id"]}').set(ev)
                        self.events[ev['id']] = ev
                self.ref(f'{ROOT}/imported').set({'at': int(time.time() * 1000), 'events': len(evs)})
            except Exception as e:
                print(f'[TRIALS] carry-over not written: {type(e).__name__}')
                return
            self.imported = True
            print(f'[TRIALS] carried over {len(evs)} events from the old trackers')

    def by_cid(self, cid):
        return next((e for e in self.events.values() if cid and e.get('cid') == cid), None)

    def next_id(self):
        at = max(int(time.time() * 1000), self.last_at + 1)
        self.last_at = at
        return at, f'{at:013d}-{secrets.token_hex(3)}'

    def append(self, ev):
        try:
            self.ref(f'{ROOT}/events/{ev["id"]}').set(ev)
        except Exception as e:
            print(f'[TRIALS] event not written: {type(e).__name__}')
            raise Unavailable()
        self.events[ev['id']] = ev


def playbooks():
    """The playbooks as the page needs them, item text included."""
    return {k: {'label': v['label'], 'days': v['days'], 'book': v['book'], 'about': v['about'], 'tracks': v['tracks'],
                'periods': v['periods'], 'sitdowns': v['sitdowns'], 'items': v['items']} for k, v in KINDS.items()}


def register(app, me, ref, legacy, today, numbers=None, people=None, seen=None, talent=None, facts=None, certify=None):
    """Add /api/trials to the app. `me()` is the signed-in person ({id, name,
    role}) or None; `ref(path)` a Firebase reference; `legacy()` the saved
    `people` section (the old trackers); `today()` the store's date;
    `numbers(view)` the tiles the hub already keeps for a trial (a list,
    never fails); `people()` the names a trial can be started for;
    `talent()` a Talent Leader signed in (they start trials and change
    coaches); `facts(name, kind)` what the hub knows about someone's level and
    PEAs; `certify(review)` sends a Certification Review and returns its id
    (the same trial asked twice is the same review)."""
    store = Store(ref)
    app.extensions['trials_store'] = store
    is_talent = lambda: bool(talent and talent())

    def who():
        p = me()
        if not p:
            raise Refused('Sign in to see trials.', 401)
        return p

    def loaded():
        store.ensure()
        store.carry_over(legacy)
        with store.lock:
            return fold(list(store.events.values()))

    def sets():
        with store.lock:
            return settings(list(store.events.values()))

    def starts(p):
        return may_start(p, p['role'], sets(), p['role'] == 'lead' and is_talent())

    def store_may_start():
        """Whether whoever is signed in may start a trial (the Talent page asks)."""
        p = me()
        store.ensure()
        return bool(p) and starts(p)
    store.may_start = store_may_start

    def store_waiting(p, talented=False):
        """What waits on `p`, for Needs you (home_lines.py)."""
        trials = loaded()
        return waiting(trials, today(), p, p['role'], sets(), talented)
    store.waiting_on = store_waiting

    def known(v):
        if not facts:
            return None
        try:
            return facts(v['name'], v['kind'])
        except Exception as e:
            print(f'[TRIALS] level and PEAs not read: {type(e).__name__}')
            return None

    def tiles(v):
        if not numbers:
            return []
        try:
            return numbers(v) or []
        except Exception as e:
            print(f'[TRIALS] numbers not worked out: {type(e).__name__}')
            return []

    @app.after_request
    def _trials_never_cached(resp):
        if request.path.startswith('/api/trials'):
            resp.headers['Cache-Control'] = 'no-store'
        return resp

    @app.errorhandler(Refused)
    def _trials_refused(err):
        return jsonify({'error': str(err)}), err.status

    @app.errorhandler(Unavailable)
    def _trials_unavailable(err):
        return jsonify({'error': 'Couldn’t reach the server. It’s kept on this phone and will send itself.'}), 503

    @app.route('/api/trials')
    def trials_list():
        p = who()
        trials, day = loaded(), today()
        leader = p['role'] in LEADS
        if leader:
            open_, finished = board(trials, day)
            is_me = lambda v: p['id'] != 'director' and same_person(v['name'], p['name'])
            open_, finished = [[private(v) if is_me(v) else v for v in vs] for vs in (open_, finished)]
            for v in open_:
                v['numbers'] = tiles(v)
                if not v.get('own'):
                    v['facts'] = known(v)
        else:
            own = mine(trials, p['name'], day) if p['id'] != 'director' else None
            if not own:
                raise Refused('Trials are for Team Leads and up, and the person in one.', 403)
            own['numbers'] = tiles(own)
            open_, finished = [own], []
        may, cur = leader and starts(p), sets()
        names = []
        if leader and people:
            try:
                names = sorted({x['name'] for x in people() if x.get('name')}, key=str.lower)
            except Exception as e:
                print(f'[TRIALS] names not read: {type(e).__name__}')
        return jsonify({'today': day, 'trials': open_, 'finished': finished, 'playbooks': playbooks(), 'grades': GRADES,
                        'me': {'name': p['name'], 'role': p['role']}, 'names': names, 'areas': path.AREAS,
                        'pass': path.PASS_SCORE, 'director': cur['director'] if leader else '',
                        'lists': {k: path.list_for(k, cur['lists']) for k in KINDS} if may else {},
                        'may': {'mark': leader, 'start': may, 'coach': may or p['role'] in OWNERS, 'decide': p['role'] in OWNERS,
                                'access': p['role'] in ('admin', 'director', 'manager'), 'director': p['role'] == 'director'}})

    @app.route('/api/trials/check')
    def trials_check():
        p = who()
        store.ensure()
        if p['role'] not in LEADS or not starts(p):
            raise Refused('Only whoever starts trials.', 403)
        name, kind = _text(request.args.get('name'), 80), request.args.get('kind')
        if not name or kind not in KINDS:
            raise Refused('Who, and which trial?')
        return jsonify({'facts': known({'name': name, 'kind': kind})})

    @app.route('/api/trials/mine')
    def trials_mine():
        p = (seen or me)()                 # View as: the person Tim is looking as (app.py _seen_me)
        if not p or p['id'] == 'director':
            return jsonify({'trial': None})
        try:
            trials = loaded()
        except Unavailable:
            return jsonify({'trial': None})
        own = mine(trials, p['name'], today())
        if not own:
            return jsonify({'trial': None})
        kind = KINDS[own['kind']]
        nxt = ITEM_OF[own['kind']].get(own['next'])
        return jsonify({'trial': {'id': own['id'], 'kind': own['kind'], 'label': kind['label'], 'day': own['day'],
                                  'length': own['length'], 'done': own['done'], 'total': own['total'],
                                  'next': nxt['title'] if nxt else '', 'behind': len(own['behind']),
                                  'stage': own['stage'], 'begun': own['begun'], 'start': own['start'], 'coach': own['coach'],
                                  'evaluation': own['evaluation'], 'rated': bool(own['eval']['self']), 'decided': bool(own['decision'])}})

    @app.route('/api/trials/events', methods=['POST'])
    def trials_event():
        if (request.content_length or 0) > MAX_BODY:
            raise Refused('Too much at once.', 413)
        p = who()
        body = request.get_json(silent=True) or {}
        typ, cid = body.get('type'), _text(body.get('cid'), 40)
        if typ not in EVENT_TYPES:
            raise Refused('Unknown step.')
        store.ensure()
        store.carry_over(legacy)
        with store.lock:
            same = store.by_cid(cid)
            if same:                                    # sent again after losing signal: already kept
                return jsonify({'ok': True, 'id': same['id'], 'again': True})
            trials = fold(list(store.events.values()))
            data = body.get('data')
            if typ != 'start' and isinstance(data, dict) and _text(data.get('trial'), 40) not in trials:
                store.ensure(force=True)                # started on the other server a moment ago?
                trials = fold(list(store.events.values()))
            role = p['role']
            data = clean(typ, data, trials, p, role, today(), talent=role == 'lead' and is_talent(), sets=settings(list(store.events.values())))
            if typ == 'decide' and data['outcome'] == 'certify' and 'peas' in data and certify:
                tr = trials[data['trial']]
                try:                                    # the review first: a decision is only kept once it is sent
                    data['review'] = certify({'trial': tr['id'], 'name': tr['name'], 'level': CERT_LEVEL[tr['kind']], 'score': data['score'],
                                              'date': (tr['eval']['book'] or {}).get('date') or today(), 'idp': data['idp'], 'by': p})
                except Exception as e:
                    print(f'[TRIALS] certification review not sent: {type(e).__name__}')
                    raise Unavailable()
            at, eid = store.next_id()
            ev = {'id': eid, 'at': at, 'type': typ, 'by': p['id'], 'byName': p['name'], 'data': data}
            if cid:
                ev['cid'] = cid
            store.append(ev)
            trials = fold(list(store.events.values()))
        if typ in ('preplist', 'director'):
            return jsonify({'ok': True, 'id': eid})
        tid = eid if typ == 'start' else data['trial']
        v = view(trials[tid], today())
        if p['id'] != 'director' and same_person(v['name'], p['name']):
            v = private(v)
        else:
            v['facts'] = known(v)
        v['numbers'] = tiles(v)
        return jsonify({'ok': True, 'id': eid, 'trial': v})
